// Shared model for the clickable wall texture and the keyboard-accessible dialog.
const lanes = [
  ["waiting", "Waiting", "#b66414"],
  ["working", "In progress", "#3860b3"],
  ["done", "Done", "#14765c"]
];
const element = (tag, text) => {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  return node;
};
const trigger = element("button", "Task board");
trigger.type = "button";
trigger.setAttribute("aria-haspopup", "dialog");
document.getElementById("tools").prepend(trigger);
const panel = element("dialog");
panel.id = "task-board";
panel.setAttribute("aria-labelledby", "task-heading");
const heading = element("h2", "Task board");
heading.id = "task-heading";
const close = element("button", "Close");
const top = element("div");
top.append(heading, close);
const grid = element("div");
panel.append(top, element("p", "Channel and direct tasks \u00b7 Completions today (Malaysia)"), grid);
document.body.append(panel);
function openBoard() {
  if (!panel.open) panel.showModal();
}
trigger.onclick = openBoard;
close.onclick = () => panel.close();
window.addEventListener("office:board", openBoard);
window.addEventListener("keydown", event => {
  if (panel.open && event.key === "Escape") {
    event.preventDefault();
    event.stopPropagation();
    panel.close();
  }
}, true);

let wall, signature, columns = lanes.map(() => []);
function paintWall() {
  if (!wall) return;
  const ctx = wall.image.getContext("2d");
  function rect(x,y,w,h,color) {
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.roundRect(x,y,w,h,16); ctx.fill();
  }
  function line(text, x, y, width, size, color) {
    ctx.font = "600 " + size + "px Segoe UI, sans-serif";
    ctx.fillStyle = color;
    let out = text;
    while (out.length && ctx.measureText(out + (out === text ? "" : "\u2026")).width > width) out = out.slice(0,-1);
    ctx.fillText(out === text ? text : out + "\u2026", x,y);
  }
  ctx.fillStyle = "#103b3d"; ctx.fillRect(0,0,1200,720);
  line("Task board", 36,74,850,58,"white");
  line("Open  \u2197", 1005,68,180,36,"#9ff1cb");
  lanes.forEach(([,label,color], i) => {
    const x = 22 + 392*i, items = columns[i];
    rect(x,108,372,586,"#eaf2ee");
    rect(x,108,372,86,color);
    line(label, x+18,164,270,40,"white");
    line(String(items.length),x+302,164,64,40,"white");
    if (!items.length) line("No tasks",x+26,269,310,33,"#586e6c");
    items.slice(0,3).forEach(({name,title,needsYou},j) => {
      const y = 212+j*142;
      rect(x+12,y,348,128,needsYou ? "#fff0d9" : "white");
      line(name,x+24,y+49,322,34,color);
      line(title,x+24,y+97,322,30,"#1c373a");
    });
    if (items.length > 3) line("+" + (items.length-3) + " more",x+22,673,310,28,color);
  });
  wall.needsUpdate = true;
}
window.addEventListener("office:wall", e => { wall = e.detail; paintWall(); });
window.addEventListener("office:state", ({detail}) => {
  const names = new Map(detail.agents.map(a => [a.id,a.name]));
  const tasks = (detail.taskList || []).map(t => ({
    name: names.get(t.agentId) || "Agent unavailable", title: t.title || "Title unavailable",
    state: t.state, needsYou: t.needsYou
  }));
  const key = JSON.stringify(tasks);
  if (key === signature) return;
  signature = key;
  columns = lanes.map(([state]) => tasks.filter(t => t.state === state));
  grid.replaceChildren(...lanes.map(([,label,color], i) => {
    const lane = element("section"), items = columns[i];
    lane.style.setProperty("--lane",color);
    const title = element("h3",label);
    title.append(element("span",String(items.length)));
    lane.append(title);
    if (!items.length) lane.append(element("p","No tasks"));
    for (const item of items) {
      const card = element("article");
      card.append(element("strong",item.name));
      if (item.needsYou) card.append(element("small","Needs you"));
      card.append(element("p",item.title));
      lane.append(card);
    }
    return lane;
  }));
  paintWall();
});
