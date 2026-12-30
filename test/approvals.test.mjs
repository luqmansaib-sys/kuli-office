// Codex and OpenBot logs, as they are written while an agent waits for an approval.
import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { createServer, get, request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { answered, approvalWatch, readLine, session } from "../approvals.mjs";

const A = "agent-00000000-0000-4000-8000-000000000001", B = "agent-00000000-0000-4000-8000-000000000002";
const T = Date.now() - 60000;
const line = (type, payload, at = T) => JSON.stringify({ timestamp: new Date(at).toISOString(), type, payload });
const meta = (id) => line("session_meta", { cwd: `C:\\Users\\x\\OpenBot\\Agents\\${id}` });
const turn = (policy = "on-request", sandbox = "workspace-write") => line("turn_context", { approval_policy: policy, sandbox_policy: { type: sandbox } });
const ask = (id, at) => line("response_item", { type: "custom_tool_call", name: "exec", call_id: id, input: 'await tools.exec_command({cmd:"secret-text", sandbox_permissions:"require_escalated"})' }, at);
const out = (id, text, at) => line("response_item", { type: "custom_tool_call_output", call_id: id, output: [{ type: "input_text", text }] }, at);
const wait = (id, cell) => line("response_item", { type: "function_call", name: "wait", call_id: id, arguments: `{"cell_id":"${cell}","yield_time_ms":1000}` });
const waited = (id, output) => line("response_item", { type: "function_call_output", call_id: id, output });
const play = (...lines) => { const s = session(); for (const l of [meta(A), turn(), ...lines]) readLine(s, l); return s; };

test("a command that needs approval waits until its output", () => {
  assert.equal(play(ask("c1")).open.size, 1); assert.equal(play(ask("c1")).agentId, A);
  assert.equal(play(ask("c1"), out("c1", "Script completed")).open.size, 0);
  assert.equal(play(ask("c1"), out("other", "Script completed")).open.size, 1, "another command does not end it");
  assert.equal(play(ask("c1"), line("event_msg", { type: "turn_aborted" })).open.size, 0);
  assert.equal(play(ask("c1"), line("event_msg", { type: "task_complete" })).open.size, 0);
});
test("a command in the background still waits until that command ends", () => {
  const s = play(ask("c1"), out("c1", "Script running with cell ID 6\nWall time 0.0 seconds"));
  assert.equal(s.open.size, 1);
  for (const l of [wait("w1", 7), waited("w1", "Script completed"), wait("w2", 6), waited("w2", "Script running with cell ID 6")]) readLine(s, l);
  assert.equal(s.open.size, 1);
  readLine(s, wait("w3", 6)); readLine(s, waited("w3", "Script completed")); assert.equal(s.open.size, 0);
});
test("agents that never ask, plain commands and broken lines are no approval", () => {
  for (const l of [turn("never"), turn("on-request", "danger-full-access")]) assert.equal(play(l, ask("c1")).open.size, 0);
  assert.equal(play(line("response_item", { type: "custom_tool_call", name: "exec", call_id: "c", input: "ls" })).open.size, 0);
  assert.equal(play('{"type":"response_item","payload":{"type":"custom_tool_call"', "null", line("response_item", null)).open.size, 0);
});
test("the user's answer ends the wait, and with two open it takes two answers", () => {
  const one = play(ask("c1")); answered([one], T - 1); assert.equal(one.open.size, 1, "an older answer"); answered([one], T + 1); assert.equal(one.open.size, 0);
  const a = play(ask("c1")), b = play(ask("c2")), count = { extra: 0 };
  answered([a, b], T + 1, count); assert.equal(a.open.size + b.open.size, 2);
  answered([a, b], T + 2, count); assert.equal(a.open.size + b.open.size, 0);
});

const data = mkdtempSync(join(tmpdir(), "office-approvals-")), day = join(data, "codex", "2026", "12", "30");
const trace = join(data, "trace.ndjson"), started = join(data, "started"), log = join(day, "rollout-a.jsonl");
mkdirSync(day, { recursive: true });
const answer = (at = Date.now(), outcome = "ok") => appendFileSync(trace, JSON.stringify({ at: new Date(at).toISOString(), kind: "ipc", name: "agent:respond-to-approval", durationMs: 3, outcome }) + "\n");
const watch = () => approvalWatch({ sessions: join(data, "codex"), trace, started });
let office, fake;
after(() => { office?.kill(); fake?.closeAllConnections(); fake?.close(); setTimeout(() => rmSync(data, { recursive: true, force: true }), 300); });

test("follows the files while they grow", async () => {
  assert.equal((await approvalWatch({ sessions: join(data, "none"), trace: join(data, "none"), started: join(data, "none") })()).size, 0, "no logs, no wait");
  writeFileSync(log, [meta(A), turn(), ""].join("\n")); writeFileSync(join(day, "rollout-b.jsonl"), [line("session_meta", { cwd: "C:\\code" }), turn(), ask("x"), ""].join("\n"));
  const look = watch(); assert.equal((await look()).size, 0);
  const text = ask("c1"); appendFileSync(log, text.slice(0, 50)); assert.equal((await look()).size, 0, "half a line");
  appendFileSync(log, text.slice(50) + "\n"); assert.deepEqual([...await look()], [[A, T]]);
  answer(Date.now(), "error"); assert.equal((await look()).size, 1, "an answer that failed");
  answer(); assert.equal((await look()).size, 0);
  assert.equal((await watch()()).size, 0, "the same after a restart of the office");
  appendFileSync(log, ask("c2", Date.now()) + "\n"); assert.equal((await look()).size, 0, "too short to be a question");
  appendFileSync(log, out("c2", "Script completed") + "\n" + ask("c3", Date.now() - 5000) + "\n");
  assert.equal((await look()).size, 1);
  writeFileSync(started, ""); assert.equal((await look()).size, 0, "OpenBot restarted since");
  utimesSync(started, new Date(T), new Date(T)); assert.equal((await look()).size, 1);
});

test("the office shows the waiting agent and marks its task, without any text from the log", async () => {
  const KEY = "a".repeat(43), MCP = 24338, PORT = 24337, CHANNEL = { id: "channel-1", name: "General", title: "", members: [{ agentId: A }, { agentId: B }], leadAgentId: B };
  const roomTasks = [{ id: "t1", ownerAgentId: A, state: "running", title: "Before", createdAt: new Date(T - 5000).toISOString() }, { id: "t2", ownerAgentId: A, state: "running", title: "After", createdAt: new Date().toISOString() }, { id: "t3", ownerAgentId: B, state: "running", title: "Other", createdAt: new Date(T - 5000).toISOString() }];
  fake = createServer(async (req, res) => {
    let body = ""; for await (const c of req) body += c;
    const { id, params: { name } } = JSON.parse(body);
    const value = { list_agents: { agents: [A, B].map((id) => ({ id, name: id.slice(-1), busy: true })) }, list_channels: { channels: [CHANNEL] }, read_channel: { messages: [], tasks: roomTasks }, get_usage: {} }[name];
    res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify({ jsonrpc: "2.0", id, result: { structuredContent: value } }));
  });
  await new Promise((r) => fake.listen(MCP, "127.0.0.1", r));
  office = spawn(process.execPath, [join(import.meta.dirname, "../server.mjs")], { env: { ...process.env, APPDATA: data, OFFICE_PORT: PORT, OFFICE_DATA_DIR: join(data, "office"), OFFICE_CODEX_DIR: join(data, "codex"), OFFICE_TRACE_FILE: trace, OFFICE_STARTED_FILE: started, OFFICE_TEST_MCP_PORT: MCP, OFFICE_QUOTA_FILE: join(data, "none") } });
  await new Promise((r) => office.stdout.once("data", r));
  const connect = () => new Promise((resolve, reject) => { const req = request({ host: "127.0.0.1", port: PORT, path: "/api/connect", method: "POST", headers: { "content-type": "application/json", "x-office": "1" } }, (res) => { res.resume(); res.on("end", () => resolve(res.statusCode)); }); req.on("error", reject); req.end(JSON.stringify({ key: KEY, connectionId: "demo" })); });
  const read = () => new Promise((resolve, reject) => get({ host: "127.0.0.1", port: PORT, path: "/api/state" }, (res) => { let t = ""; res.on("data", (c) => (t += c)); res.on("end", () => resolve(t)); }).on("error", reject));
  assert.equal(await connect(), 200);
  const text = await read(), s = JSON.parse(text);
  assert.deepEqual(s.approvalsWaiting, {count: 1, names: ['1']});
  assert.deepEqual(s.agents.map((a) => a.waiting), [true, false]);
  const needs = (list) => Object.fromEntries(list.map((t) => [t.title, t.needsYou]));
  // c3 was asked a few seconds ago, after "Before" and before "After".
  assert.deepEqual(needs(s.taskList), { Before: true, After: false, Other: false });
  assert.ok(!text.includes("secret-text") && !text.includes("codex"));
  answer();
  const next = JSON.parse(await read());
  assert.deepEqual(next.approvalsWaiting, {count: 0, names: []});
  assert.deepEqual(next.agents.map((a) => a.waiting), [false, false]); assert.equal(needs(next.taskList).Before, false);
});
