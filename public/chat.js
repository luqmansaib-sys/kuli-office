// Draws chat text the way OpenBot does: headings, lists, tables, links, code, charts and files.
// Messages are untrusted text. Everything here is built from elements and text nodes, never from HTML,
// and only http, https and mailto links can be opened.
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};
const SVG = "http://www.w3.org/2000/svg";
const svg = (tag, attributes) => {
  const node = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  return node;
};

// Files that the office added to a message stand at its end: "Attached local files:" and one line for each file.
export function splitFiles(value) {
  const text = String(value || ""), at = text.lastIndexOf("Attached local files:\n");
  if (at < 0 || (at > 0 && text.slice(at - 2, at) !== "\n\n")) return { text, files: [] };
  const files = text.slice(at).split("\n").slice(1).map((line) => line.match(/^- (.+?): (.+)$/)).filter(Boolean)
    .map(([, name, path]) => ({ name, id: path.match(/[\\/]Transfers[\\/]office[\\/]([0-9a-f-]{36})[\\/]/i)?.[1] ?? null }));
  return files.length ? { text: text.slice(0, at).trim(), files } : { text, files: [] };
}
// The same text without marks, for one-line places such as a bubble or a quote.
export function bare(value) {
  const { text, files } = splitFiles(value);
  const words = text.replace(/[@!]?\[([^\]\n]{0,300})\]\((?:<[^>\n]*>|[^)\n]*)\)/g, "$1").replace(/[*`#>|]/g, "").replace(/\s+/g, " ").trim();
  return words || files.map((f) => f.name).join(", ");
}

const isPicture = (name) => /\.(png|jpe?g|gif|webp)$/i.test(name);
const sizeText = (size) => !Number.isFinite(size) ? "" : size < 1024 ? `${size} B` : size < 1048576 ? `${Math.round(size / 1024)} KB` : `${(size / 1048576).toFixed(1)} MB`;
// A file: a picture shows itself, another file is a download. Without an address it is only a name.
export function fileChip({ name, size, url, note }) {
  if (!url) return el("span", { className: "file" }, el("b", { textContent: name }), el("small", { textContent: note || sizeText(size) }));
  const link = el("a", { className: isPicture(name) ? "picture" : "file", href: url, target: "_blank", rel: "noopener noreferrer", title: name });
  if (isPicture(name)) {
    const image = el("img", { src: url, alt: name });
    image.onerror = () => { link.className = "file"; link.replaceChildren(el("b", { textContent: name }), el("small", { textContent: "Can't be shown" })); };
    link.append(image);
  } else { link.download = name; link.append(el("b", { textContent: name }), el("small", { textContent: sizeText(size) || "Download" })); }
  return link;
}
export const ownFiles = (files) => el("div", { className: "files" }, ...files.map((f) => fileChip({ ...f, url: f.id && `/api/file?id=${encodeURIComponent(f.id)}`, note: "On this computer" })));

const webAddress = (value) => { try { const url = new URL(value); return ["http:", "https:", "mailto:"].includes(url.protocol) ? url.href : null; } catch { return null; } };
function linkTo(label, address, deep) {
  const href = webAddress(address);
  // A path on this computer can't be opened from a page. Its name stays, and the path shows on hover.
  const node = href ? el("a", { href, target: "_blank", rel: "noopener noreferrer", title: href }) : el("span", { className: "path", title: address });
  if (deep < 0) node.append(label); else inline(node, label, deep + 1, true);
  return node;
}

const MARKS = new RegExp([
  "(`+)([^\\n]*?[^`\\n])\\1(?!`)", // 1, 2 code
  "([@!]?)\\[([^\\]\\n]{0,500})\\]\\((<[^>\\n]{1,2000}>|[^()\\s]{1,2000}(?:\\([^()\\s]{0,500}\\)[^()\\s]{0,500})?)\\)", // 3, 4, 5 link or file
  "(https?:\\/\\/[^\\s<>\"`]{1,2000})", // 6 address
  "\\*\\*(?!\\s)([^\\n]{1,2000}?[^\\s])\\*\\*|\\*\\*([^\\s*])\\*\\*", // 7, 8 bold
  "~~(?!\\s)([^~\\n]{1,1000})~~", // 9 struck out
  "(?<![\\w*])\\*(?![\\s*])([^*\\n]{1,1000}?)(?<!\\s)\\*(?![\\w*])", // 10 slanted
  "(?<![\\w_])_(?![\\s_])([^_\\n]{1,1000}?)(?<!\\s)_(?![\\w_])", // 11 slanted
  "\\\\([\\\\`*_{}\\[\\]()#+.!|~>-])", // 12 a mark that is meant as text
].join("|"), "g");
export function inline(parent, text, deep = 0, inLink = false) {
  let from = 0;
  if (deep < 5) for (const m of text.matchAll(MARKS)) {
    let node, end = m.index + m[0].length;
    if (m[2]) node = el("code", { textContent: m[2] });
    else if (m[5]) {
      const address = m[5].replace(/^<|>$/g, "");
      if (address.startsWith("attachment:")) node = fileChip({ name: m[4] || "File", note: "Open in OpenBot" });
      else if (inLink) continue;
      else if (/^([a-z]:[\\/]|\/)/i.test(address) && isPicture(address)) node = fileChip({ name: isPicture(m[4]) ? m[4] : address.split(/[\\/]/).pop(), url: `/api/picture?path=${encodeURIComponent(address)}` });
      else node = linkTo(m[4] || address, address, deep);
    } else if (m[6]) {
      if (inLink) continue;
      let address = m[6].replace(/[.,;:!?'*_~\]]+$/, "");
      if (address.endsWith(")") && !address.includes("(")) address = address.slice(0, -1);
      end = m.index + address.length;
      node = linkTo(address, address, -1);
    } else if (m[12]) node = m[12];
    else node = inline(el(m[7] || m[8] ? "b" : m[9] ? "s" : "em"), m[7] || m[8] || m[9] || m[10] || m[11], deep + 1, inLink);
    parent.append(text.slice(from, m.index), node);
    from = end;
  }
  parent.append(text.slice(from));
  return parent;
}
// What a person wrote stays as written. Only files, addresses and names of agents stand out.
export function personText(parent, text, names = []) {
  const people = names.map((n) => n.replace(/[^\w-]/g, "\\$&")).sort((a, b) => b.length - a.length).join("|");
  const find = new RegExp(`@\\[([^\\]\\n]{0,300})\\]\\(attachment:[^)\\n]{0,300}\\)|(https?:\\/\\/[^\\s<>"]{1,2000})${people ? `|(@(?:${people}))(?![\\w-])` : ""}`, "g");
  let from = 0;
  for (const m of text.matchAll(find)) {
    parent.append(text.slice(from, m.index), m[1] !== undefined ? fileChip({ name: m[1] || "File", note: "Open in OpenBot" }) : m[2] ? linkTo(m[2], m[2], -1) : el("b", { className: "at", textContent: m[3] }));
    from = m.index + m[0].length;
  }
  parent.append(text.slice(from));
  return parent;
}

export function copyButton(text, label = "Copy") {
  const button = el("button", { type: "button", textContent: label });
  button.onclick = async () => {
    try { await navigator.clipboard.writeText(text); button.textContent = "Copied"; } catch { button.textContent = "Can't copy"; }
    setTimeout(() => { button.textContent = label; }, 1500);
  };
  return button;
}
const codeBlock = (code, language) => el("div", { className: "code" }, el("div", { className: "code-head" }, el("small", { textContent: language === "mermaid" ? "diagram (mermaid)" : language || "code" }), copyButton(code)), el("pre", { tabIndex: 0 }, el("code", { textContent: code })));

const cells = (line) => line.trim().replace(/^\||(?<!\\)\|$/g, "").split(/(?<!\\)\|/).map((c) => c.trim().replaceAll("\\|", "|"));
function table(head, rows, sides = []) {
  const line = (tag, list) => el("tr", {}, ...head.map((_, i) => { const cell = inline(el(tag), list[i] ?? ""); if (sides[i]) cell.style.textAlign = sides[i]; return cell; }));
  return el("div", { className: "table", tabIndex: 0 }, el("table", {}, el("thead", {}, line("th", head)), el("tbody", {}, ...rows.map((r) => line("td", r)))));
}

const TONES = ["#2d7a78", "#d9773f", "#5b78c9", "#8a6bb1", "#b58a1c", "#b65778", "#5f8f4a", "#4b86a8"];
// The chart block of OpenBot: options, an empty line or not, then comma separated data. Kinds that are not drawn here show as a table.
function chart(source) {
  const lines = source.split("\n").map((l) => l.trim()).filter(Boolean), options = {};
  while (lines.length && /^[a-zA-Z]+:\s*\S/.test(lines[0]) && !lines[0].split(":")[0].includes(",")) { const [, name, value] = lines.shift().match(/^(\w+):\s*(.*)$/); options[name.toLowerCase()] = value; }
  const [head, ...rows] = lines.map((l) => l.split(",").map((c) => c.trim()));
  if (!head || !rows.length || rows.length > 400) return codeBlock(source, "chart");
  const type = options.type || "bar", names = head.slice(1, 9), values = rows.map((r) => names.map((_, i) => r[i + 1] === undefined || r[i + 1] === "" ? NaN : Number(r[i + 1])));
  const all = values.flat().filter(Number.isFinite), box = el("figure", { className: "chart" });
  if (options.title) box.append(el("figcaption", { textContent: options.title }));
  const known = all.length > 0 && names.length > 0;
  if (names.length > 1 && known && ["bar", "line", "area"].includes(type)) box.append(el("p", { className: "legend" }, ...names.map((name, i) => { const dot = el("i"); dot.style.background = TONES[i]; return el("span", {}, dot, name); })));
  if (known && ["bar", "pie", "funnel"].includes(type) && Math.min(...all) >= 0 && rows.length <= 40) {
    const max = Math.max(...all) || 1;
    box.append(el("div", { className: "bars" }, ...rows.flatMap((r, n) => names.map((_, i) => {
      const bar = el("i"), value = values[n][i];
      bar.style.width = `${Number.isFinite(value) ? value / max * 100 : 0}%`; bar.style.background = TONES[i];
      return el("div", {}, el("span", { textContent: i ? "" : r[0] }), el("div", {}, bar), el("b", { textContent: Number.isFinite(value) ? value.toLocaleString() : "no data" }));
    }))));
  } else if (known && ["line", "area"].includes(type) && rows.length > 1) {
    const low = Math.min(0, ...all), high = Math.max(...all), span = high - low || 1, x = (n) => n / (rows.length - 1) * 300, y = (v) => 100 - (v - low) / span * 94;
    const drawing = svg("svg", { viewBox: "0 0 300 104", role: "img", "aria-label": `${type} chart: ${names.join(", ")}` });
    names.forEach((_, i) => {
      const points = values.map((v, n) => [x(n), v[i]]).filter(([, v]) => Number.isFinite(v)).map(([a, v]) => `${a.toFixed(1)},${y(v).toFixed(1)}`);
      if (points.length) drawing.append(svg("polyline", { points: points.join(" "), fill: "none", stroke: TONES[i], "stroke-width": 2, "stroke-linejoin": "round" }));
    });
    box.append(drawing, el("p", { className: "ends" }, el("span", { textContent: rows[0][0] }), el("span", { textContent: `${low.toLocaleString()} to ${high.toLocaleString()}` }), el("span", { textContent: rows.at(-1)[0] })), el("details", {}, el("summary", { textContent: "Show the numbers" }), table(head, rows)));
  } else box.append(table(head, rows));
  return box;
}

const FENCE = /^\s{0,3}(`{3,}|~{3,})\s*([^\s`]*)[^`]*$/, ITEM = /^(\s*)([-*+]|\d{1,9}[.)])(\s+)(.*)$/, HEAD = /^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/, RULE = /^\s{0,3}([-*_])(\s*\1){2,}\s*$/;
const isTable = (lines, i) => lines[i].includes("|") && /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(lines[i + 1] ?? "") && lines[i + 1].includes("-") && cells(lines[i]).length === cells(lines[i + 1]).length;
const starts = (lines, i) => FENCE.test(lines[i]) || HEAD.test(lines[i]) || RULE.test(lines[i]) || ITEM.test(lines[i]) || /^\s{0,3}>/.test(lines[i]) || isTable(lines, i);

function draw(parent, lines, deep) {
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    const fence = line.match(FENCE), head = line.match(HEAD), item = line.match(ITEM);
    if (fence) {
      const code = [];
      for (i++; i < lines.length && !(lines[i].trim().startsWith(fence[1]) && !lines[i].trim().replaceAll(fence[1][0], "")); i++) code.push(lines[i]);
      i++;
      const text = code.join("\n"), language = fence[2].toLowerCase();
      parent.append(language === "chart" ? chart(text) : codeBlock(text, language));
    } else if (head) { parent.append(inline(el(`h${Math.min(6, head[1].length + 2)}`), head[2])); i++; }
    else if (RULE.test(line)) { parent.append(el("hr")); i++; }
    else if (/^\s{0,3}>/.test(line)) {
      const quote = [];
      for (; i < lines.length && /^\s{0,3}>/.test(lines[i]); i++) quote.push(lines[i].replace(/^\s{0,3}> ?/, ""));
      const box = el("blockquote");
      if (deep < 6) draw(box, quote, deep + 1); else box.append(quote.join("\n"));
      parent.append(box);
    } else if (isTable(lines, i)) {
      const sides = cells(lines[i + 1]).map((c) => c.endsWith(":") ? c.startsWith(":") ? "center" : "right" : ""), rows = [], top = cells(line);
      for (i += 2; i < lines.length && lines[i].includes("|") && lines[i].trim(); i++) rows.push(cells(lines[i]));
      parent.append(table(top, rows, sides));
    } else if (item && deep < 8) {
      const depth = item[1].length, numbered = /\d/.test(item[2]), list = el(numbered ? "ol" : "ul");
      if (numbered) list.start = parseInt(item[2], 10);
      while (i < lines.length) {
        const next = lines[i].match(ITEM);
        if (!next || next[1].length > depth + 1 || next[1].length < depth || /\d/.test(next[2]) !== numbered || RULE.test(lines[i])) break;
        const inner = depth + next[2].length + Math.min(next[3].length, 4), own = [next[4]];
        for (i++; i < lines.length; i++) {
          if (!lines[i].trim()) { if (/^\s/.test(lines[i + 1] ?? "") && lines[i + 1].search(/\S/) > depth) own.push(""); else break; }
          else if (lines[i].search(/\S/) > depth + (ITEM.test(lines[i]) ? 1 : 0)) own.push(lines[i].slice(Math.min(inner, lines[i].search(/\S/))));
          else break;
        }
        const row = el("li"), task = own[0].match(/^\[([ xX])\]\s+(.*)$/);
        if (task) { own[0] = task[2]; row.className = "task"; row.append(el("input", { type: "checkbox", checked: task[1] !== " ", disabled: true })); }
        draw(row, own, deep + 1);
        list.append(row);
        let ahead = i;
        while (ahead < lines.length && !lines[ahead].trim()) ahead++;
        if (ahead > i && ITEM.test(lines[ahead] ?? "")) i = ahead; // an empty line between two items
      }
      parent.append(list);
    } else {
      const words = [line];
      for (i++; i < lines.length && lines[i].trim() && !starts(lines, i); i++) words.push(lines[i]);
      parent.append(inline(el("p"), words.map((w) => w.trim()).join("\n")));
    }
  }
}
export function markdown(parent, value) {
  const { text, files } = splitFiles(value);
  draw(parent, text.replaceAll("\r\n", "\n").replaceAll("\t", "    ").split("\n"), 0);
  if (files.length) parent.append(ownFiles(files));
  return parent;
}
