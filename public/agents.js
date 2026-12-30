// Agents list ("☰ Agents") and connected MCP apps ("☰ Apps") buttons and glass drawers.
// Uses only real server data via the shared "office:state" event.

const TEAM_COLOURS = { Claude: "#d9773f", Codex: "#3f8f8a", Gemini: "#5b78c9", OpenCode: "#8a6bb1", Zer: "#b58a1c" };
const SPARE = ["#5f8f4a", "#b65778", "#4b86a8", "#96683f"];
const FINAL = new Set(["completed", "interrupted", "cancelled", "failed"]);
const WORK_TEXT = {
  free: "Free",
  meeting: "In a meeting",
  working: "Working",
  asking: "Needs you",
  problem: "Reply can't be read",
  team: "Waiting for teammates",
  retry: "Trying again soon",
  queued: "Next in line",
  paused: "Paused",
};

const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

const teamOf = (name) => (name && name.includes("-") ? name.split("-")[0] : name || "Other");
const teamColour = (group) => TEAM_COLOURS[group] || SPARE[[...group].reduce((sum, c) => sum + c.charCodeAt(0), 0) % SPARE.length];
const teamOrder = (group) => (Object.keys(TEAM_COLOURS).indexOf(group) + 1) || 99;

function fallbackAgentMeta(state, agent) {
  const threads = (state?.threads || []).filter((t) => t.agentId === agent.id);
  const work = state?.channel?.work?.[agent.id];
  let now = work || "free";
  if (agent.waiting || work === "asking") now = "asking";
  else if (threads.some((t) => (t.messages || []).some((m) => m.problem && !FINAL.has(m.state)))) now = "problem";
  else if (state?.channel?.meetings?.some((ids) => ids.includes(agent.id))) now = "meeting";
  else if (agent.busy || work === "running" || threads.some((t) => (t.messages || []).some((m) => m.state === "running"))) now = "working";
  return {
    state: now,
    status: WORK_TEXT[now] || now,
    lead: agent.id === state?.channel?.leadId,
    selected: false,
  };
}

function agentMeta(state, agent) {
  if (typeof window.__officeAgentStatus === "function") {
    try { return window.__officeAgentStatus(agent); } catch { /* fall back below */ }
  }
  return fallbackAgentMeta(state, agent);
}

function normalizeAppStatus(raw) {
  const text = typeof raw === "string" ? raw.trim() : "";
  if (!text) return { label: "Unknown", tone: "other" };
  if (/^enabled$/i.test(text)) return { label: "Enabled", tone: "connected" };
  if (/^(connected|ready|ok|active|online)$/i.test(text)) return { label: "Connected", tone: "connected" };
  if (/sign[- ]?in|auth|login|unauth/i.test(text)) {
    const label = /^needs[_ ]?sign[- ]?in$/i.test(text) ? "Needs sign-in" : text[0].toUpperCase() + text.slice(1);
    return { label, tone: "needs" };
  }
  if (/^disabled$/i.test(text)) return { label: "Disabled", tone: "other" };
  if (/error|fail|broken|offline|disconnect/i.test(text)) {
    return { label: text[0].toUpperCase() + text.slice(1), tone: "error" };
  }
  return { label: text[0].toUpperCase() + text.slice(1), tone: "other" };
}

let latestState = window.__officeState || null;
let openDrawer = null; // "agents" | "apps" | null

// Build the two glass pill buttons matching "☰ Channels".
const agentsBtn = el("button", {
  id: "agents-toggle",
  type: "button",
  textContent: "☰ Agents",
  title: "Show agents",
});
agentsBtn.setAttribute("aria-controls", "agents-panel");
agentsBtn.setAttribute("aria-expanded", "false");

const appsDot = el("span", { className: "apps-alert-dot", hidden: true });
appsDot.setAttribute("aria-hidden", "true");
const appsBtn = el(
  "button",
  {
    id: "apps-toggle",
    type: "button",
    title: "Show connected MCP apps",
  },
  el("span", { textContent: "☰ Apps" }),
  appsDot,
);
appsBtn.setAttribute("aria-controls", "apps-panel");
appsBtn.setAttribute("aria-expanded", "false");

const pillsWrap = el("div", { id: "agents-pills" }, agentsBtn, appsBtn);

// Build the Agents glass drawer.
const agentsCountEl = el("span", { className: "drawer-count", hidden: true });
const agentsSubEl = el("p", { className: "drawer-sub", textContent: "Click an agent to zoom to their desk" });
const agentsCloseBtn = el("button", {
  id: "agents-close",
  className: "drawer-close",
  type: "button",
  textContent: "×",
  title: "Close (Esc)",
});
agentsCloseBtn.setAttribute("aria-label", "Close agents panel");
const agentsBody = el("div", { className: "drawer-body" });
const agentsPanel = el(
  "aside",
  { id: "agents-panel", className: "glass-drawer", hidden: true, tabIndex: -1 },
  el(
    "div",
    { className: "drawer-head" },
    el("div", { className: "drawer-head-text" }, el("div", { className: "drawer-title-row" }, el("h2", { id: "agents-title", textContent: "Agents" }), agentsCountEl), agentsSubEl),
    agentsCloseBtn,
  ),
  agentsBody,
);
agentsPanel.setAttribute("aria-labelledby", "agents-title");

// Build the Apps glass drawer.
const appsCountEl = el("span", { className: "drawer-count", hidden: true });
const appsSubEl = el("p", { className: "drawer-sub", textContent: "MCP apps connected to OpenBot" });
const appsCloseBtn = el("button", {
  id: "apps-close",
  className: "drawer-close",
  type: "button",
  textContent: "×",
  title: "Close (Esc)",
});
appsCloseBtn.setAttribute("aria-label", "Close apps panel");
const appsBody = el("div", { className: "drawer-body" });
const appsFoot = el("p", {
  className: "drawer-foot",
  textContent: "Read-only status from OpenBot. Sign-in and setup stay inside OpenBot.",
});
const appsPanel = el(
  "aside",
  { id: "apps-panel", className: "glass-drawer", hidden: true, tabIndex: -1 },
  el(
    "div",
    { className: "drawer-head" },
    el("div", { className: "drawer-head-text" }, el("div", { className: "drawer-title-row" }, el("h2", { id: "apps-title", textContent: "Apps" }), appsCountEl), appsSubEl),
    appsCloseBtn,
  ),
  appsBody,
  appsFoot,
);
appsPanel.setAttribute("aria-labelledby", "apps-title");

// Insert pills and drawers into .layout right after #today-toggle (or #rail-toggle).
const layout = document.querySelector(".layout");
const railToggle = document.getElementById("rail-toggle");
const todayToggle = document.getElementById("today-toggle");
const anchorAfter = todayToggle || railToggle;
if (anchorAfter && anchorAfter.parentNode) {
  anchorAfter.insertAdjacentElement("afterend", pillsWrap);
  pillsWrap.insertAdjacentElement("afterend", agentsPanel);
  agentsPanel.insertAdjacentElement("afterend", appsPanel);
} else if (layout) {
  layout.prepend(pillsWrap, agentsPanel, appsPanel);
}

// Keep the pill buttons aligned next to Today without ever overlapping the quota bar or top-right tools.
function placePills() {
  if (!layout || window.innerWidth <= 820) {
    pillsWrap.style.left = "";
    pillsWrap.style.top = "";
    if (document.body.classList.contains("top-pills-wrap")) {
      document.body.classList.remove("top-pills-wrap");
      window.dispatchEvent(new CustomEvent("office:layout"));
    }
    return;
  }

  const today = document.getElementById("today-toggle");
  const rail = document.getElementById("rail-toggle");
  const prev = (today && today.offsetWidth ? today : null) || (rail && rail.offsetWidth ? rail : null);
  const row1Left = prev ? prev.offsetLeft + prev.offsetWidth + 8 : 14;
  const pillsWidth = pillsWrap.offsetWidth || 184;

  const layoutRect = layout.getBoundingClientRect();
  const quota = document.getElementById("quota");
  const quotaRow = document.getElementById("quota-row");
  const tools = document.getElementById("tools");

  let limit = layoutRect.width - 14;
  if (quota && quotaRow && !quota.classList.contains("moved") && quotaRow.offsetWidth) {
    const qLeft = quotaRow.getBoundingClientRect().left - layoutRect.left;
    if (qLeft > 0) limit = Math.min(limit, qLeft - 12);
  } else if (tools && !tools.hidden && tools.offsetWidth) {
    const tLeft = tools.getBoundingClientRect().left - layoutRect.left;
    if (tLeft > 0) limit = Math.min(limit, tLeft - 12);
  }

  const fitsRow1 = row1Left + pillsWidth <= limit;
  if (fitsRow1) {
    pillsWrap.style.left = `${row1Left}px`;
    pillsWrap.style.top = "12px";
  } else {
    pillsWrap.style.left = "14px";
    pillsWrap.style.top = "52px";
  }

  const wrapped = !fitsRow1;
  if (document.body.classList.contains("top-pills-wrap") !== wrapped) {
    document.body.classList.toggle("top-pills-wrap", wrapped);
    window.dispatchEvent(new CustomEvent("office:layout"));
  }
}

if (typeof ResizeObserver === "function") {
  const ro = new ResizeObserver(() => requestAnimationFrame(placePills));
  if (layout) ro.observe(layout);
  if (railToggle) ro.observe(railToggle);
  if (todayToggle) ro.observe(todayToggle);
  const quotaRow = document.getElementById("quota-row");
  if (quotaRow) ro.observe(quotaRow);
}
if (todayToggle && typeof MutationObserver === "function") {
  new MutationObserver(() => requestAnimationFrame(placePills)).observe(todayToggle, {
    attributes: true,
    attributeFilter: ["style", "class"],
  });
}
window.addEventListener("resize", () => requestAnimationFrame(placePills));
requestAnimationFrame(() => requestAnimationFrame(placePills));

function renderAgents() {
  if (openDrawer !== "agents") return;
  const scrollTop = agentsBody.scrollTop;

  if (!latestState) {
    agentsCountEl.hidden = true;
    agentsSubEl.textContent = "Waiting for office data…";
    agentsBody.replaceChildren(el("p", { className: "drawer-empty", textContent: "Waiting for the office agent list…" }));
    return;
  }

  const agents = Array.isArray(latestState.agents) ? latestState.agents : [];
  agentsCountEl.hidden = agents.length === 0;
  agentsCountEl.textContent = String(agents.length);

  if (!agents.length) {
    agentsSubEl.textContent = "No agents connected";
    agentsBody.replaceChildren(el("p", { className: "drawer-empty", textContent: "No agents to show yet." }));
    return;
  }

  const enriched = agents.map((agent) => {
    const team = teamOf(agent.name);
    const meta = agentMeta(latestState, agent);
    return { agent, team, colour: teamColour(team), meta };
  });

  const busyCount = enriched.filter((x) => ["working", "meeting"].includes(x.meta.state)).length;
  const needsCount = enriched.filter((x) => x.meta.state === "asking" || x.meta.state === "problem").length;
  const parts = [`${busyCount} active`];
  if (needsCount) parts.push(`${needsCount} needs you`);
  parts.push("click to zoom");
  agentsSubEl.textContent = parts.join(" · ");

  const groups = new Map();
  for (const item of enriched) {
    if (!groups.has(item.team)) groups.set(item.team, []);
    groups.get(item.team).push(item);
  }

  const sortedTeams = [...groups.entries()].sort((a, b) => teamOrder(a[0]) - teamOrder(b[0]) || a[0].localeCompare(b[0]));

  agentsBody.replaceChildren(
    ...sortedTeams.map(([teamName, items]) => {
      const colour = teamColour(teamName);
      const sec = el(
        "section",
        { className: "agent-group" },
        el(
          "h3",
          { className: "agent-group-head" },
          el("i", { className: "agent-dot" }),
          teamName,
          el("small", { textContent: String(items.length) }),
        ),
        ...items.map(({ agent, meta }) => {
          const nameRow = el("div", { className: "agent-row-name" }, el("span", { textContent: agent.name }));
          if (meta.lead) nameRow.append(el("em", { className: "agent-lead", textContent: "Lead" }));

          const statusPill = el("span", { className: "agent-status", textContent: meta.status });
          statusPill.dataset.state = meta.state;

          const row = el(
            "button",
            {
              type: "button",
              className: "agent-row",
              title: `Zoom to ${agent.name}`,
              onclick: () => {
                if (window.innerWidth <= 820) setOpen(null, false);
                window.dispatchEvent(new CustomEvent("office:pick-agent", { detail: { id: agent.id } }));
              },
            },
            el("div", { className: "agent-row-main" }, nameRow, el("span", { className: "agent-row-team", textContent: teamName })),
            statusPill,
          );
          row.style.setProperty("--team", colour);
          row.setAttribute("aria-pressed", String(Boolean(meta.selected)));
          return row;
        }),
      );
      sec.style.setProperty("--team", colour);
      return sec;
    }),
  );

  agentsBody.scrollTop = scrollTop;
}

function validApps(state) {
  if (!state || !Array.isArray(state.mcpApps)) return null;
  return state.mcpApps
    .filter((item) => item && typeof item === "object" && typeof item.name === "string" && item.name.trim())
    .map((item) => ({ name: item.name.trim(), ...normalizeAppStatus(item.status) }));
}

function updateAppsIndicator() {
  const apps = validApps(latestState);
  const needsSignIn = Boolean(apps && apps.some((a) => a.tone === "needs"));
  appsDot.hidden = !needsSignIn;
  appsBtn.setAttribute("aria-label", needsSignIn ? "Apps, some need sign-in" : "Apps");
}

function renderApps() {
  if (openDrawer !== "apps") return;
  const scrollTop = appsBody.scrollTop;

  if (!latestState) {
    appsCountEl.hidden = true;
    appsSubEl.textContent = "Waiting for office data…";
    appsBody.replaceChildren(el("p", { className: "drawer-empty", textContent: "Waiting for office data…" }));
    return;
  }

  const apps = validApps(latestState);
  if (apps === null) {
    appsCountEl.hidden = true;
    appsSubEl.textContent = "MCP apps connected to OpenBot";
    appsBody.replaceChildren(
      el("p", {
        className: "drawer-empty",
        textContent: "The MCP apps list is not available from the office server yet. Once the server sends state.mcpApps, connected apps will appear here.",
      }),
    );
    return;
  }

  appsCountEl.hidden = apps.length === 0;
  appsCountEl.textContent = String(apps.length);

  if (!apps.length) {
    appsSubEl.textContent = "0 apps";
    appsBody.replaceChildren(el("p", { className: "drawer-empty", textContent: "No MCP apps are connected to OpenBot." }));
    return;
  }

  const counts = new Map();
  for (const app of apps) {
    const key = app.label.toLowerCase();
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  const summaryOrder = ["connected", "enabled", "needs sign-in", "disabled"];
  const orderedKeys = [
    ...summaryOrder.filter((k) => counts.has(k)),
    ...[...counts.keys()].filter((k) => !summaryOrder.includes(k)),
  ];
  appsSubEl.textContent = orderedKeys.map((k) => `${counts.get(k)} ${k}`).join(" · ");

  appsBody.replaceChildren(
    el(
      "ul",
      { className: "apps-list" },
      ...apps.map((app) =>
        el(
          "li",
          { className: "app-row" },
          el("div", { className: "app-row-left" }, el("i", { className: `app-dot ${app.tone}` }), el("span", { className: "app-row-name", textContent: app.name, title: app.name })),
          el("span", { className: `app-status ${app.tone}`, textContent: app.label }),
        ),
      ),
    ),
  );

  appsBody.scrollTop = scrollTop;
}

function setOpen(which, restoreFocus = true) {
  const prev = openDrawer;
  openDrawer = which === openDrawer ? null : which;

  if (openDrawer) window.dispatchEvent(new CustomEvent("office:close-rail"));

  const agentsOn = openDrawer === "agents";
  const appsOn = openDrawer === "apps";

  agentsPanel.hidden = !agentsOn;
  appsPanel.hidden = !appsOn;
  agentsBtn.setAttribute("aria-expanded", String(agentsOn));
  appsBtn.setAttribute("aria-expanded", String(appsOn));
  agentsBtn.title = agentsOn ? "Hide agents (Esc)" : "Show agents";
  appsBtn.title = appsOn ? "Hide connected MCP apps (Esc)" : "Show connected MCP apps";
  document.body.classList.toggle("agents-open", agentsOn);
  document.body.classList.toggle("apps-open", appsOn);

  if (agentsOn) {
    renderAgents();
    agentsPanel.focus({ preventScroll: true });
  } else if (appsOn) {
    renderApps();
    appsPanel.focus({ preventScroll: true });
  } else if (restoreFocus && prev) {
    (prev === "agents" ? agentsBtn : appsBtn).focus({ preventScroll: true });
  }

  window.dispatchEvent(new CustomEvent("office:layout"));
  requestAnimationFrame(placePills);
}

agentsBtn.addEventListener("click", () => setOpen("agents"));
appsBtn.addEventListener("click", () => setOpen("apps"));
agentsCloseBtn.addEventListener("click", () => setOpen(null));
appsCloseBtn.addEventListener("click", () => setOpen(null));

window.addEventListener("office:rail-opened", () => {
  if (openDrawer) setOpen(null, false);
});

window.addEventListener("office:selected", () => {
  if (openDrawer === "agents") renderAgents();
});

// Close active drawer on Escape without closing chat/modals underneath, and let top modals close first.
document.addEventListener(
  "keydown",
  (event) => {
    if (!openDrawer || event.key !== "Escape" || event.isComposing || event.defaultPrevented) return;
    const setup = document.getElementById("setup");
    const board = document.getElementById("task-board");
    const todayBackdrop = document.getElementById("today-backdrop");
    if (setup?.open || board?.open || (todayBackdrop && !todayBackdrop.hidden)) return;
    event.preventDefault();
    event.stopPropagation();
    setOpen(null, true);
  },
  true,
);

function handleState(state) {
  latestState = state;
  updateAppsIndicator();
  if (openDrawer === "agents") renderAgents();
  if (openDrawer === "apps") renderApps();
  requestAnimationFrame(placePills);
}

window.addEventListener("office:state", (event) => handleState(event.detail));
if (latestState) handleState(latestState);
