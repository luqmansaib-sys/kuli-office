// Finds Codex agents that wait for the user's approval of a command.
// OpenBot's MCP access does not report this wait for Codex agents, so the office reads the logs Codex and OpenBot keep on this computer.
// It only reads. It keeps agent ids, call ids and times, never any text, and it can't answer an approval.
import { open, readdir, stat } from "node:fs/promises";
import { join } from "node:path";

const AGENT = /[\\/](agent-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})[\\/]?$/;
const ASKS = /sandbox_permissions\W{1,12}require_escalated/;
const CELL = /Script running with cell ID (\d+)/;
const FIRST_READ = 16 * 1024 * 1024, RECENT = 3 * 86400000, SETTLE = 3000;

// One session log. `open` holds the approvals it still waits for: call id -> { at, cell }.
export function session() {
  return { agentId: null, asks: true, open: new Map(), waits: new Map() };
}
export function readLine(s, line) {
  if (!/_call|turn_context|session_meta|"task_|turn_aborted/.test(line)) return;
  let entry;
  try { entry = JSON.parse(line); } catch { return; }
  const p = entry?.payload, at = Date.parse(entry?.timestamp);
  if (!p) return;
  if (entry.type === "session_meta") { s.agentId ??= AGENT.exec(p.cwd || "")?.[1] ?? null; return; }
  if (entry.type === "turn_context") { s.asks = p.approval_policy !== "never" && p.sandbox_policy?.type !== "danger-full-access"; return; }
  if (entry.type === "event_msg") {
    if (["task_started", "task_complete", "turn_aborted"].includes(p.type)) { s.open.clear(); s.waits.clear(); }
    return;
  }
  if (entry.type !== "response_item") return;
  if (["custom_tool_call", "function_call"].includes(p.type)) {
    const input = String(p.input ?? p.arguments ?? "");
    if (p.name === "wait") { const cell = /"cell_id"\s*:\s*"?(\d+)/.exec(input)?.[1]; if (cell) s.waits.set(p.call_id, cell); }
    else if (s.asks && Number.isFinite(at) && ASKS.test(input)) s.open.set(p.call_id, { at, cell: null });
  } else if (["custom_tool_call_output", "function_call_output"].includes(p.type)) {
    // "Script running" means the command went to the background, still waiting. A later "wait" on that cell shows its end.
    const running = CELL.exec((typeof p.output === "string" ? p.output : JSON.stringify(p.output ?? "")).slice(0, 400))?.[1];
    const call = s.open.get(p.call_id);
    if (call) { if (running) call.cell = running; else s.open.delete(p.call_id); }
    const cell = s.waits.get(p.call_id);
    if (cell) { s.waits.delete(p.call_id); if (!running) for (const [id, c] of s.open) if (c.cell === cell) s.open.delete(id); }
  }
}
// OpenBot logs when the user answers an approval, not which one. With several open, they count as answered once there is an answer for each.
export function answered(sessions, at, count = { extra: 0 }) {
  const waiting = sessions.flatMap((s) => [...s.open].filter(([, c]) => c.at < at).map(([id]) => [s, id]));
  if (!waiting.length) { count.extra = 0; return; }
  if (++count.extra < waiting.length) return;
  for (const [s, id] of waiting) s.open.delete(id);
  count.extra = 0;
}

// Reads what was added to a file since the last time, whole lines only.
async function added(file, path) {
  const handle = await open(path, "r");
  try {
    const { size } = await handle.stat();
    if (file.offset === undefined || size < file.offset) {
      file.restarted = file.offset !== undefined;
      file.offset = Math.max(0, size - FIRST_READ);
      file.rest = Buffer.alloc(0);
      file.partial = file.offset > 0;
    }
    if (size === file.offset) return [];
    const chunk = Buffer.alloc(size - file.offset), { bytesRead } = await handle.read(chunk, 0, chunk.length, file.offset);
    file.offset += bytesRead;
    const all = Buffer.concat([file.rest, chunk.subarray(0, bytesRead)]), end = all.lastIndexOf(10) + 1;
    file.rest = Buffer.from(all.subarray(end));
    const lines = all.subarray(0, end).toString("utf8").split("\n").filter(Boolean);
    if (file.partial && end) { file.partial = false; lines.shift(); }
    return lines;
  } finally { await handle.close(); }
}
async function firstLine(path) {
  const handle = await open(path, "r");
  try {
    const chunk = Buffer.alloc(1024 * 1024), { bytesRead } = await handle.read(chunk, 0, chunk.length, 0), end = chunk.subarray(0, bytesRead).indexOf(10);
    return end < 0 ? "" : chunk.toString("utf8", 0, end);
  } finally { await handle.close(); }
}

// Returns a function that gives the ids of the agents that wait now: agent id -> since when.
export function approvalWatch({ sessions: folder, trace, started }) {
  const files = new Map(), answers = {}, count = { extra: 0 };
  let scanned = 0, busy = null, result = new Map();
  async function scan() {
    const names = await readdir(folder, { recursive: true });
    const seen = new Set();
    for (const name of names) if (/rollout-[^\\/]*\.jsonl$/.test(name)) {
      const path = join(folder, name), info = await stat(path).catch(() => null);
      if (!info || Date.now() - info.mtimeMs > RECENT) continue;
      seen.add(path);
      if (!files.has(path)) files.set(path, { session: session() });
    }
    for (const path of files.keys()) if (!seen.has(path)) files.delete(path);
  }
  async function look() {
    if (Date.now() - scanned > 6000) { await scan().catch(() => files.clear()); scanned = Date.now(); }
    for (const [path, file] of files) try {
      if (!file.ready) { readLine(file.session, await firstLine(path)); file.ready = true; }
      if (!file.session.agentId) continue; // not a session of an OpenBot agent
      const lines = await added(file, path);
      if (file.restarted) { file.restarted = false; file.session.open.clear(); file.session.waits.clear(); }
      for (const line of lines) readLine(file.session, line);
    } catch { /* gone or locked: the next look tries again */ }
    const all = [...files.values()].map((f) => f.session);
    try {
      for (const line of await added(answers, trace)) if (line.includes('"agent:respond-to-approval"')) {
        let at; try { const entry = JSON.parse(line); at = entry.outcome === "ok" ? Date.parse(entry.at) : NaN; } catch { continue; }
        if (Number.isFinite(at)) answered(all, at, count);
      }
    } catch { /* no log: an approval then ends with its command */ }
    // OpenBot makes this file when it starts. An approval from before that is gone, even if its log has no end.
    const since = (await stat(started).catch(() => null))?.mtimeMs ?? 0;
    result = new Map();
    // A command that needs no question ends or goes on at once, so a wait only counts after a few seconds.
    for (const s of all) for (const { at } of s.open.values())
      if (at > since && Date.now() - at >= SETTLE) result.set(s.agentId, Math.min(at, result.get(s.agentId) ?? at));
    return result;
  }
  return () => (busy ??= look().catch(() => result).finally(() => { busy = null; }));
}
