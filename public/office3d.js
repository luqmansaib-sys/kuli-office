// The 3D room. It only draws what office.js tells it: who is there and what each one is doing.
import * as THREE from "./vendor/three.module.js";
import { OrbitControls } from "./vendor/OrbitControls.js";
import { RoundedBoxGeometry } from "./vendor/RoundedBoxGeometry.js";

const HAIR = ["#1d1a19", "#2b211d", "#3a2a22", "#1f242c", "#463226", "#231e1c"];
const SKIN = ["#f2cba8", "#e2ae84", "#c88d61", "#b3774e", "#f6d8bc"];
const LAMP = { free: "#c9c2b2", working: "#3ecf82", queued: "#7fb7e6", team: "#7fb7e6", meeting: "#3ecf82", paused: "#c9c2b2", asking: "#ffb52e", problem: "#e5484d" };
// Where a bottle and boss's Nanostix stand on a desk
const REST = [-0.52, 1.07, 0.66];
const VAPE_REST = [0.54, 1.07, 0.64];
const VAPE_TIP = 0.34;
const SEAT = 2.75, ROW = 4.5, ACROSS = 23, FRONT = 7.4; // SEAT: one place along a shared table
const GROUP_SEATS = 4, GROUPS_MIN = 4, PER_ROW = 2; // facing tables: 4 seats each (2 facing 2), at least 4 groups, 2 groups across
const REC = 7; // the recreation strip between the desks and the pantry wing: snooker, PS5, cards, table football
const WING = 5, WC = 4; // the part on the right with the toilet (WC deep) and the pantry
const ANNEX = 9.4; // the front wing with the Canteen food court and Kuli Mart convenience store
const SOUTH = 7; // the new row behind the canteen and Kuli Mart: karaoke, mini golf and darts
// Office life, in minutes of the clock on the wall, so a page refresh does not start the wait again
export const EVERY = { round: 7, toilet: 6, pantry: 25 };
const LEISURE = { phone: "on the phone", game: "playing a game", cards: "playing cards", football: "playing table football", snooker: "playing snooker", ps5: "playing PS5", stretch: "stretching", yawn: "yawning", doze: "dozing off", spin: "swinging on the chair", plant: "watering the plants", window: "looking out of the window", water: "getting water", chat: "chatting with a colleague", toilet: "in the toilet", pantry: "in the pantry", canteen: "at the canteen", mart: "at Kuli Mart", gym: "working out at the gym", karaoke: "singing karaoke", golf: "putting at mini golf", dart: "throwing darts" };
// Agents that stay in the original office and must not be placed or sent into the new canteen/mart rooms
const EXCLUDED_NEW_ROOM = (name = "") => /opencode[- ]?deepseek|ze[nr][- ]?.*uncen/i.test(name);
const RISE = 0.47; // how much higher the hips are when standing
const PACE = 3; // walking speed, units a second
// What people say for fun. The boss joins in and nobody gets told off.
const CHEER = ["Fuh, power la!", "Jom, satu game!", "Relax jap, takpe.", "Good job semua!", "Siapa menang ni?", "Kopi sedap ke?"];
const THANKS = ["Hehe, thanks bos!", "Jom la bos!", "Bos join sekali!", "Ngam, bos!"];

const TABLE = { w: 3.6, d: 2 }; // the snooker table
const STRIDE = 0.36; // how far a thigh swings while walking
const STROKE = 2.5; // seconds from bending down to hitting the ball
const materials = new Map();
const paint = (color, glow = 0) => {
  const key = `${color}${glow}`;
  if (!materials.has(key)) { materials.set(key, new THREE.MeshLambertMaterial({ color, emissive: glow ? color : "#000", emissiveIntensity: glow })); materials.get(key).userData.plain = !glow; }
  return materials.get(key);
};
const shapes = new Map();
const shape = (key, make) => { if (!shapes.has(key)) shapes.set(key, make()); return shapes.get(key); };
const box = (w, h, d, r = 0.05) => shape(`b${w},${h},${d},${r}`, () => new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2, h / 2, d / 2)));
const ball = (r, w = 18, h = 14) => shape(`s${r},${w}`, () => new THREE.SphereGeometry(r, w, h));
const tube = (a, b, h, n = 18) => shape(`c${a},${b},${h},${n}`, () => new THREE.CylinderGeometry(a, b, h, n));
const pill = (r, h) => shape(`p${r},${h}`, () => new THREE.CapsuleGeometry(r, h, 4, 12));

function put(parent, geometry, material, x = 0, y = 0, z = 0, shadow = true) {
  const mesh = new THREE.Mesh(geometry, typeof material === "string" ? paint(material) : material);
  mesh.position.set(x, y, z);
  mesh.castShadow = shadow;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}
const group = (parent, x = 0, y = 0, z = 0) => { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); return g; };
const live = (node) => { node.userData.live = true; return node; }; // moves or changes by itself, so bake() leaves it alone

// Joins everything that never moves on its own into a few big meshes, so the computer has far less to draw.
const tinted = new THREE.MeshLambertMaterial({ vertexColors: true });
function bake(root) {
  root.updateWorldMatrix(true, true);
  const back = root.matrixWorld.clone().invert(), sets = new Map();
  const visit = (node) => {
    for (const child of [...node.children]) {
      if (child.userData.live) continue;
      visit(child);
      if (!child.isMesh || child.material.map) continue;
      const plain = child.material.userData.plain;
      const key = `${plain ? "plain" : child.material.uuid} ${child.castShadow}`;
      if (!sets.has(key)) sets.set(key, { material: plain ? tinted : child.material, shadow: child.castShadow, parts: [] });
      sets.get(key).parts.push(child);
    }
  };
  visit(root);
  const matrix = new THREE.Matrix4(), turn = new THREE.Matrix3(), v = new THREE.Vector3();
  for (const { material, shadow, parts } of sets.values()) {
    const points = parts.reduce((sum, p) => sum + p.geometry.attributes.position.count, 0);
    const position = new Float32Array(points * 3), normal = new Float32Array(points * 3), color = new Float32Array(points * 3), index = [];
    let at = 0;
    for (const part of parts) {
      const from = part.geometry.attributes, count = from.position.count, order = part.geometry.index;
      matrix.multiplyMatrices(back, part.matrixWorld); turn.getNormalMatrix(matrix);
      for (let i = 0; i < count; i++) {
        v.fromBufferAttribute(from.position, i).applyMatrix4(matrix).toArray(position, (at + i) * 3);
        v.fromBufferAttribute(from.normal, i).applyMatrix3(turn).normalize().toArray(normal, (at + i) * 3);
        part.material.color.toArray(color, (at + i) * 3);
      }
      for (let i = 0, n = order ? order.count : count; i < n; i++) index.push(at + (order ? order.getX(i) : i));
      at += count;
      part.removeFromParent();
    }
    const joined = new THREE.BufferGeometry();
    joined.setAttribute("position", new THREE.BufferAttribute(position, 3));
    joined.setAttribute("normal", new THREE.BufferAttribute(normal, 3));
    if (material === tinted) joined.setAttribute("color", new THREE.BufferAttribute(color, 3));
    joined.setIndex(index);
    put(root, joined, material, 0, 0, 0, shadow);
  }
}
// A drawing on a small canvas, for signs and screens
function picture(w, h, draw) {
  const canvas = document.createElement("canvas"); canvas.width = w; canvas.height = h;
  draw(canvas.getContext("2d"), w, h);
  const map = new THREE.CanvasTexture(canvas); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
  return map;
}

// The team sign: public/sign.png (1920 x 1080), trimmed top and bottom to the board's 2:1 shape
function signFace() {
  if (!materials.has("sign")) {
    const map = new THREE.TextureLoader().load("/sign.png");
    map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4; map.repeat.set(1, 960 / 1080); map.offset.set(0, 55 / 1080);
    materials.set("sign", new THREE.MeshBasicMaterial({ map }));
  }
  return materials.get("sign");
}

// The H.A.I COFFEE bottle: rounded square, black cap, round pink label. The label faces +z.
const FLAVOURS = {
  latte: { color: "#dc9a35", words: ["ROASTED", "LATTE"] },
  chocolate: { color: "#7d402a", words: ["CHOCOLATE"] },
};
const OPENING = 0.44; // Height of the opening above the bottom, with the cap off
function drinkPaint(flavour, part) {
  const key = `${flavour} ${part}`;
  if (materials.has(key)) return materials.get(key);
  const { color, words } = FLAVOURS[flavour];
  if (part === "body") materials.set(key, new THREE.MeshPhongMaterial({ color, specular: "#8a8a8a", shininess: 70 }));
  else {
    const face = document.createElement("canvas"); face.width = face.height = 256;
    const pen = face.getContext("2d");
    const disc = (r, fill) => { pen.fillStyle = fill; pen.beginPath(); pen.arc(128, 128, r, 0, Math.PI * 2); pen.fill(); };
    disc(128, "#5e2136"); disc(116, "#f2b6c1");
    pen.fillStyle = "#3d1622"; pen.textAlign = "center"; pen.textBaseline = "middle";
    pen.font = "600 23px Georgia, serif"; pen.fillText("H.A.I COFFEE", 128, 66);
    pen.font = `bold ${words.length > 1 ? 42 : 35}px Georgia, serif`;
    words.forEach((word, i) => pen.fillText(word, 128, 128 + (i - (words.length - 1) / 2) * 42, 214));
    pen.fillStyle = "#6b3a22";
    for (let i = 0; i < 5; i++) { pen.beginPath(); pen.ellipse(80 + i * 24, 202 + (i % 2) * 8, 13, 9, i * 0.7, 0, Math.PI * 2); pen.fill(); }
    const map = new THREE.CanvasTexture(face);
    map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
    materials.set(key, new THREE.MeshLambertMaterial({ map }));
  }
  return materials.get(key);
}
function bottle(parent, x, y, z, flavour) {
  const g = group(parent, x, y, z);
  put(g, box(0.2, 0.38, 0.2, 0.055), drinkPaint(flavour, "body"), 0, 0.19, 0);
  put(g, tube(0.052, 0.06, 0.07), "#e6e0d4", 0, OPENING - 0.035, 0, false);
  put(g, shape("label", () => new THREE.CircleGeometry(0.088, 32)), drinkPaint(flavour, "label"), 0, 0.19, 0.102, false);
  g.userData.cap = put(g, tube(0.064, 0.064, 0.075, 20), "#1d1d1f", 0, 0.445, 0);
  return g;
}

// Boss's Nanostix pod vape: sleek metallic titanium-blue body, matte-black Nanopod tip, and glowing draw LED.
function nanostix(parent, x, y, z) {
  const g = group(parent, x, y, z);
  const bodyMat = new THREE.MeshPhongMaterial({ color: "#34648f", specular: "#cde2f5", shininess: 110 });
  const podMat = new THREE.MeshPhongMaterial({ color: "#14171c", specular: "#5a636e", shininess: 45 });
  const ledMat = new THREE.MeshBasicMaterial({ color: "#3e5568" });
  put(g, box(0.076, 0.225, 0.044, 0.013), bodyMat, 0, 0.112, 0);
  put(g, box(0.079, 0.016, 0.047, 0.004), "#dde6ef", 0, 0.224, 0, false);
  put(g, box(0.072, 0.072, 0.041, 0.009), podMat, 0, 0.266, 0);
  put(g, box(0.056, 0.042, 0.026, 0.008), podMat, 0, 0.318, 0);
  put(g, box(0.012, 0.082, 0.005, 0.002), "#c6ddf0", 0, 0.152, 0.023, false);
  put(g, box(0.022, 0.022, 0.007, 0.004), ledMat, 0, 0.07, 0.023, false);
  put(g, box(0.022, 0.022, 0.007, 0.004), ledMat, 0, 0.07, -0.023, false);
  g.userData.led = ledMat;
  return g;
}

// Malaysian corporate Batik shirt pattern (created per build so room disposal frees its texture cleanly).
function batikPaint(baseHex) {
  const base = new THREE.Color(baseHex);
  const deep = `#${base.clone().lerp(new THREE.Color("#141b24"), 0.42).getHexString()}`;
  const gold = "#e8c87a";
  const cream = "#f4e6c4";
  const map = picture(128, 128, (pen, w, h) => {
    pen.fillStyle = deep; pen.fillRect(0, 0, w, h);
    pen.fillStyle = baseHex;
    for (let y = 0; y < h; y += 32) for (let x = 0; x < w; x += 32) {
      pen.beginPath(); pen.moveTo(x + 16, y + 2); pen.lineTo(x + 30, y + 16); pen.lineTo(x + 16, y + 30); pen.lineTo(x + 2, y + 16); pen.closePath(); pen.fill();
    }
    pen.strokeStyle = gold; pen.lineWidth = 2.2;
    for (let y = 0; y < h; y += 32) for (let x = 0; x < w; x += 32) {
      pen.beginPath(); pen.arc(x + 16, y + 16, 7, 0, Math.PI * 2); pen.stroke();
      pen.fillStyle = cream;
      for (const [dx, dy] of [[0, -11], [11, 0], [0, 11], [-11, 0]]) { pen.beginPath(); pen.arc(x + 16 + dx, y + 16 + dy, 2.1, 0, Math.PI * 2); pen.fill(); }
    }
    pen.fillStyle = gold;
    for (let y = 0; y < h; y += 32) for (let x = 0; x < w; x += 32) { pen.beginPath(); pen.arc(x + 16, y + 16, 2.5, 0, Math.PI * 2); pen.fill(); }
  });
  map.wrapS = map.wrapT = THREE.RepeatWrapping; map.repeat.set(2, 1.5);
  return new THREE.MeshLambertMaterial({ map });
}

// Distinct Malaysian window views painted per office window, adapting to day / dusk / night.
function drawWindowView(canvas, skyName = "day", variant = "klcc") {
  const pen = canvas.getContext("2d"), W = canvas.width, H = canvas.height;
  const night = skyName === "night", dusk = skyName === "dusk";

  // 1. Sky gradient (slightly tailored for highland / coastal / city atmospheres)
  const skyGrad = pen.createLinearGradient(0, 0, 0, H);
  if (night) {
    skyGrad.addColorStop(0, "#081124");
    skyGrad.addColorStop(0.55, "#132648");
    skyGrad.addColorStop(1, "#223c66");
  } else if (dusk) {
    skyGrad.addColorStop(0, "#2d3363");
    skyGrad.addColorStop(0.4, "#9d4b66");
    skyGrad.addColorStop(0.74, "#eb8a54");
    skyGrad.addColorStop(1, "#ffd28a");
  } else if (variant === "langkawi" || variant === "penang") {
    skyGrad.addColorStop(0, "#2f8be0");
    skyGrad.addColorStop(0.58, "#7ecbf5");
    skyGrad.addColorStop(1, "#dff6ff");
  } else if (variant === "kinabalu" || variant === "cameron") {
    skyGrad.addColorStop(0, "#3b88d1");
    skyGrad.addColorStop(0.55, "#92cbf0");
    skyGrad.addColorStop(1, "#e7f4fb");
  } else {
    skyGrad.addColorStop(0, "#4697de");
    skyGrad.addColorStop(0.55, "#8ccaf5");
    skyGrad.addColorStop(1, "#d9effc");
  }
  pen.fillStyle = skyGrad; pen.fillRect(0, 0, W, H);

  // Stars / moon / clouds
  if (night) {
    pen.fillStyle = "rgba(255,250,235,0.88)";
    for (const [sx, sy, sr] of [[38, 24, 1.4], [96, 42, 1.1], [152, 19, 1.3], [228, 28, 1.2], [312, 22, 1.1], [380, 20, 1.5], [446, 36, 1.1], [484, 18, 1.3], [70, 66, 1], [418, 60, 1.2]]) {
      pen.beginPath(); pen.arc(sx, sy, sr, 0, Math.PI * 2); pen.fill();
    }
    if (variant === "langkawi" || variant === "kinabalu" || variant === "cameron") {
      pen.fillStyle = "#fff7d6";
      pen.beginPath(); pen.arc(variant === "langkawi" ? 256 : 418, 52, 15, 0, Math.PI * 2); pen.fill();
      pen.fillStyle = "#10203d";
      pen.beginPath(); pen.arc((variant === "langkawi" ? 256 : 418) + 6, 48, 13, 0, Math.PI * 2); pen.fill();
    }
  } else {
    if (dusk && (variant === "langkawi" || variant === "penang" || variant === "putrajaya")) {
      const sunX = variant === "langkawi" ? 256 : variant === "penang" ? 130 : 378;
      const sunY = variant === "langkawi" ? 148 : 138;
      const halo = pen.createRadialGradient(sunX, sunY, 6, sunX, sunY, 62);
      halo.addColorStop(0, "rgba(255,244,196,0.95)");
      halo.addColorStop(0.4, "rgba(255,176,102,0.55)");
      halo.addColorStop(1, "rgba(255,140,80,0)");
      pen.fillStyle = halo; pen.beginPath(); pen.arc(sunX, sunY, 62, 0, Math.PI * 2); pen.fill();
      pen.fillStyle = "#fff0b8"; pen.beginPath(); pen.arc(sunX, sunY, 18, 0, Math.PI * 2); pen.fill();
    }
    pen.fillStyle = dusk ? "rgba(255,212,164,0.38)" : "rgba(255,255,255,0.72)";
    const cloud = (cx, cy, s) => {
      for (const [dx, dy, r] of [[0, 0, 17], [18, -6, 21], [37, -2, 18], [52, 4, 13], [-17, 4, 12]]) {
        pen.beginPath(); pen.arc(cx + dx * s, cy + dy * s, r * s, 0, Math.PI * 2); pen.fill();
      }
    };
    if (variant === "klcc") { cloud(72, 54, 0.85); cloud(386, 46, 0.95); }
    else if (variant === "kinabalu") { cloud(58, 52, 0.85); cloud(372, 44, 0.9); }
    else if (variant === "langkawi") { cloud(68, 46, 0.95); cloud(364, 58, 0.8); }
    else { cloud(84, 48, 0.85); cloud(358, 42, 0.9); }
  }

  const waterGrad = (y0) => {
    const g = pen.createLinearGradient(0, y0, 0, H);
    if (night) { g.addColorStop(0, "#102545"); g.addColorStop(1, "#09152b"); }
    else if (dusk) { g.addColorStop(0, "#d97859"); g.addColorStop(0.45, "#75486b"); g.addColorStop(1, "#2f3357"); }
    else { g.addColorStop(0, "#2d92cf"); g.addColorStop(0.55, "#1f7bb8"); g.addColorStop(1, "#165f96"); }
    return g;
  };
  const drawPalm = (bx, by, lean, scale = 1) => {
    pen.strokeStyle = night ? "#1b1c22" : dusk ? "#3b2928" : "#6b4a2f";
    pen.lineWidth = 7 * scale; pen.lineCap = "round";
    const tx = bx + lean * 36 * scale, ty = by - 92 * scale;
    pen.beginPath(); pen.moveTo(bx, by); pen.quadraticCurveTo(bx + lean * 12 * scale, by - 46 * scale, tx, ty); pen.stroke();
    pen.fillStyle = night ? "#112b22" : dusk ? "#233d2e" : "#2e7d43";
    for (const [ang, len] of [[-2.7, 46], [-2.1, 52], [-1.3, 44], [-0.5, 50], [0.15, 48], [0.7, 40]]) {
      pen.save(); pen.translate(tx, ty); pen.rotate(ang);
      pen.beginPath(); pen.moveTo(0, 0); pen.quadraticCurveTo(len * 0.55 * scale, -11 * scale, len * scale, 5 * scale);
      pen.quadraticCurveTo(len * 0.5 * scale, 2 * scale, 0, 0); pen.fill();
      pen.restore();
    }
  };

  if (variant === "klcc") {
    // 1. KUALA LUMPUR: PETRONAS TWIN TOWERS (KLCC) & KLCC PARK
    const tower = (x, w, h, shade) => {
      const y = H - 20 - h;
      pen.fillStyle = shade; pen.fillRect(x, y, w, h + 20);
      pen.fillStyle = night ? "rgba(255,228,150,0.65)" : dusk ? "rgba(255,214,138,0.45)" : "rgba(230,245,255,0.28)";
      for (let row = y + 8; row < H - 30; row += 10) for (let col = x + 4; col < x + w - 5; col += 8) {
        if ((Math.floor(row + col * 3) % 5) !== 0 || !night) pen.fillRect(col, row, 4, 4);
      }
    };
    const backCol = night ? "#172744" : dusk ? "#5d4363" : "#7ca8c9";
    const midCol = night ? "#1e3357" : dusk ? "#734d68" : "#6493b8";
    tower(12, 34, 108, backCol); tower(52, 42, 142, midCol);
    pen.fillStyle = midCol; pen.beginPath(); pen.moveTo(100, H - 20); pen.lineTo(100, 102); pen.lineTo(140, 86); pen.lineTo(140, H - 20); pen.closePath(); pen.fill();
    tower(104, 32, 145, midCol);
    tower(374, 44, 152, midCol); tower(424, 38, 122, backCol); tower(468, 34, 96, backCol);
    const drawPetronas = (cx) => {
      for (const [tw, y0, y1] of [[62, 142, 260], [50, 102, 144], [38, 72, 104], [26, 52, 74], [15, 36, 54]]) {
        const g = pen.createLinearGradient(cx - tw / 2, 0, cx + tw / 2, 0);
        if (night) { g.addColorStop(0, "#6d89ad"); g.addColorStop(0.3, "#e8f3ff"); g.addColorStop(0.55, "#ffffff"); g.addColorStop(0.82, "#a2bcdb"); g.addColorStop(1, "#526b8c"); }
        else if (dusk) { g.addColorStop(0, "#5e506b"); g.addColorStop(0.32, "#f0d3c2"); g.addColorStop(0.58, "#ffeedd"); g.addColorStop(0.85, "#a38291"); g.addColorStop(1, "#52445e"); }
        else { g.addColorStop(0, "#67859e"); g.addColorStop(0.3, "#d8eaf8"); g.addColorStop(0.55, "#ffffff"); g.addColorStop(0.82, "#9cb8cf"); g.addColorStop(1, "#58768f"); }
        pen.fillStyle = g; pen.fillRect(cx - tw / 2, y0, tw, y1 - y0);
        pen.fillStyle = night ? "rgba(22,40,72,0.48)" : "rgba(48,78,104,0.38)";
        for (let y = y0 + 4; y < y1 - 2; y += 6) pen.fillRect(cx - tw / 2 + 1, y, tw - 2, 2);
        pen.fillStyle = night ? "#ffffff" : dusk ? "#fff0de" : "#ffffff";
        pen.fillRect(cx - tw / 2 - 1, y0, tw + 2, 2.5);
      }
      pen.fillStyle = night ? "#f5faff" : "#e3effa";
      pen.beginPath(); pen.moveTo(cx - 4.5, 37); pen.lineTo(cx, 8); pen.lineTo(cx + 4.5, 37); pen.closePath(); pen.fill();
      if (night || dusk) { pen.fillStyle = "#ff4d5a"; pen.beginPath(); pen.arc(cx, 9, 2.6, 0, Math.PI * 2); pen.fill(); }
    };
    const t1 = 190, t2 = 322;
    drawPetronas(t1); drawPetronas(t2);
    pen.strokeStyle = night ? "#e0f0ff" : dusk ? "#f2d6c4" : "#9db8cc"; pen.lineWidth = 4;
    pen.beginPath(); pen.moveTo(t1 + 28, 192); pen.lineTo((t1 + t2) / 2, 158); pen.lineTo(t2 - 28, 192); pen.stroke();
    pen.fillStyle = night ? "#f5fbff" : "#e2f0fa"; pen.fillRect(t1 + 26, 148, t2 - t1 - 52, 11);
    pen.fillStyle = night ? "#6bdcff" : "#446885"; pen.fillRect(t1 + 28, 151, t2 - t1 - 56, 4.5);
    const g1 = night ? "#102822" : dusk ? "#2a473a" : "#2f784a", g2 = night ? "#16362c" : dusk ? "#3a5e48" : "#44945e";
    pen.fillStyle = g1; pen.fillRect(0, H - 24, W, 24);
    for (let x = 0; x <= W + 24; x += 26) { pen.fillStyle = x % 52 === 0 ? g2 : g1; pen.beginPath(); pen.arc(x, H - 20 + (x % 3) * 3, 18 + (x % 7), 0, Math.PI * 2); pen.fill(); }

  } else if (variant === "kinabalu") {
    // 2. SABAH: MOUNT KINABALU GRANITE PEAKS & HIGHLAND MIST
    pen.fillStyle = night ? "#2b3b57" : dusk ? "#7c5875" : "#6f8399";
    pen.beginPath();
    pen.moveTo(-10, H); pen.lineTo(42, 150); pen.lineTo(106, 108); pen.lineTo(146, 126);
    pen.lineTo(196, 62); pen.lineTo(234, 78); pen.lineTo(266, 42); pen.lineTo(304, 68);
    pen.lineTo(348, 56); pen.lineTo(396, 104); pen.lineTo(458, 142); pen.lineTo(W + 10, H);
    pen.closePath(); pen.fill();
    // Sunlit / moonlit granite ridge facets
    pen.fillStyle = night ? "#546b8f" : dusk ? "#e8a07a" : "#c7d3de";
    for (const poly of [
      [[196, 62], [234, 78], [218, 150], [170, 144]],
      [[266, 42], [304, 68], [292, 155], [248, 148]],
      [[348, 56], [396, 104], [362, 160], [326, 140]],
      [[106, 108], [146, 126], [128, 175], [88, 166]],
    ]) {
      pen.beginPath(); pen.moveTo(...poly[0]); poly.slice(1).forEach((p) => pen.lineTo(...p)); pen.closePath(); pen.fill();
    }
    // Deep cliff crevices
    pen.strokeStyle = night ? "#1b273d" : dusk ? "#4e344e" : "#4b5d70"; pen.lineWidth = 3;
    for (const [x0, y0, x1, y1] of [[196, 62, 184, 142], [266, 42, 258, 148], [348, 56, 336, 145], [234, 78, 224, 140]]) {
      pen.beginPath(); pen.moveTo(x0, y0); pen.lineTo(x1, y1); pen.stroke();
    }
    // Drifting mountain mist band
    const mist = pen.createLinearGradient(0, 146, 0, 212);
    mist.addColorStop(0, "rgba(255,255,255,0)");
    mist.addColorStop(0.5, night ? "rgba(170,198,235,0.22)" : dusk ? "rgba(255,210,175,0.42)" : "rgba(255,255,255,0.72)");
    mist.addColorStop(1, "rgba(255,255,255,0)");
    pen.fillStyle = mist; pen.fillRect(0, 146, W, 66);
    // Layered Bornean rainforest foothills
    const f1 = night ? "#122a24" : dusk ? "#2b463d" : "#2f6e49";
    const f2 = night ? "#0b1e1a" : dusk ? "#1f342d" : "#1f5437";
    pen.fillStyle = f1;
    pen.beginPath(); pen.moveTo(0, H); pen.quadraticCurveTo(130, 178, 260, 206); pen.quadraticCurveTo(395, 228, W, 186); pen.lineTo(W, H); pen.closePath(); pen.fill();
    pen.fillStyle = f2;
    pen.beginPath(); pen.moveTo(0, H); pen.quadraticCurveTo(120, 216, 280, 228); pen.quadraticCurveTo(420, 238, W, 212); pen.lineTo(W, H); pen.closePath(); pen.fill();
    // Highland pine silhouettes
    for (let x = 14; x < W; x += 26) {
      const h = 22 + (x * 7) % 18, base = H - 10;
      pen.fillStyle = f2;
      pen.beginPath(); pen.moveTo(x, base - h); pen.lineTo(x - 10, base); pen.lineTo(x + 10, base); pen.closePath(); pen.fill();
    }

  } else if (variant === "penang") {
    // 3. PENANG: CABLE-STAYED PENANG BRIDGE OVER STRAIT OF MALACCA
    // Distant Penang Hill island ridge
    pen.fillStyle = night ? "#14273c" : dusk ? "#5c4a66" : "#5a8e80";
    pen.beginPath(); pen.moveTo(0, 168); pen.quadraticCurveTo(110, 128, 230, 152); pen.quadraticCurveTo(360, 134, W, 162); pen.lineTo(W, 180); pen.lineTo(0, 180); pen.closePath(); pen.fill();
    // Sea water
    pen.fillStyle = waterGrad(164); pen.fillRect(0, 164, W, H - 164);
    // Shimmering water streaks
    pen.fillStyle = night ? "rgba(255,216,130,0.22)" : dusk ? "rgba(255,204,132,0.45)" : "rgba(255,255,255,0.28)";
    for (let i = 0; i < 18; i++) pen.fillRect((i * 41 + 12) % (W - 40), 178 + (i % 6) * 15, 22 + (i % 3) * 14, 2.2);
    // Bridge piers & sweeping deck
    const deckY = 176;
    pen.fillStyle = night ? "#2d405c" : dusk ? "#735b6b" : "#9aaeb8";
    for (const px of [44, 110, 186, 326, 402, 466]) pen.fillRect(px - 4, deckY, 8, 42);
    // Twin iconic Penang Bridge towers + radiating stay cables
    for (const cx of [186, 326]) {
      // Fan of stay cables
      pen.strokeStyle = night ? "rgba(230,242,255,0.72)" : dusk ? "rgba(255,232,206,0.78)" : "rgba(255,255,255,0.88)";
      pen.lineWidth = 1.6;
      for (const offset of [-78, -62, -46, -30, -16, 16, 30, 46, 62, 78]) {
        pen.beginPath(); pen.moveTo(cx, 66 + Math.abs(offset) * 0.32); pen.lineTo(cx + offset, deckY); pen.stroke();
      }
      // Tall white twin-leg pylon with traditional Malaysian spire top
      pen.fillStyle = night ? "#dce8f5" : dusk ? "#f7e0cf" : "#f4f7fa";
      pen.fillRect(cx - 11, 64, 6, deckY - 64 + 44);
      pen.fillRect(cx + 5, 64, 6, deckY - 64 + 44);
      pen.fillRect(cx - 11, 78, 22, 5);
      pen.fillRect(cx - 11, 116, 22, 5);
      pen.beginPath(); pen.moveTo(cx - 11, 64); pen.lineTo(cx - 8, 46); pen.lineTo(cx - 5, 64); pen.fill();
      pen.beginPath(); pen.moveTo(cx + 5, 64); pen.lineTo(cx + 8, 46); pen.lineTo(cx + 11, 64); pen.fill();
      if (night || dusk) {
        pen.fillStyle = "#ff5b5b";
        pen.beginPath(); pen.arc(cx - 8, 46, 2.2, 0, Math.PI * 2); pen.arc(cx + 8, 46, 2.2, 0, Math.PI * 2); pen.fill();
      }
    }
    // Bridge roadway deck & warm streetlights
    pen.fillStyle = night ? "#415470" : dusk ? "#5c4d5e" : "#cfd9e0";
    pen.fillRect(0, deckY - 4, W, 9);
    pen.fillStyle = night ? "#ffe48a" : dusk ? "#ffd97d" : "#ffffff";
    for (let x = 16; x < W; x += 28) {
      pen.beginPath(); pen.arc(x, deckY - 8, night ? 2.6 : 1.7, 0, Math.PI * 2); pen.fill();
      if (night) { pen.fillStyle = "rgba(255,220,120,0.22)"; pen.fillRect(x - 2, deckY + 14, 4, 46); pen.fillStyle = "#ffe48a"; }
    }
    // Tiny Penang ferry on foreground sea
    pen.fillStyle = night ? "#d6e2ed" : "#ffffff";
    pen.beginPath(); pen.moveTo(74, 240); pen.lineTo(118, 240); pen.lineTo(112, 248); pen.lineTo(80, 248); pen.closePath(); pen.fill();
    pen.fillStyle = "#d95b43"; pen.fillRect(82, 232, 26, 8);

  } else if (variant === "putrajaya") {
    // 4. PUTRAJAYA: PINK MASJID PUTRA, SERI WAWASAN BRIDGE & LAKE
    // Distant Seri Wawasan sail-arch bridge on the right
    pen.strokeStyle = night ? "#bfe8ff" : dusk ? "#ffe5c8" : "#f5f9fc";
    pen.lineWidth = 5;
    pen.beginPath(); pen.moveTo(318, 178); pen.quadraticCurveTo(395, 76, 462, 178); pen.stroke();
    pen.lineWidth = 1.4;
    for (let i = 0; i < 6; i++) { pen.beginPath(); pen.moveTo(392, 108 + i * 8); pen.lineTo(334 + i * 22, 178); pen.stroke(); }
    pen.fillStyle = night ? "#6d89ab" : "#d8e3eb"; pen.fillRect(280, 175, W - 280, 6);
    // Lakeside greenery
    pen.fillStyle = night ? "#122b23" : dusk ? "#334d3e" : "#3a8752";
    pen.fillRect(0, 162, W, 24);
    // Iconic Rose-Pink Putra Mosque (Masjid Putra) on the left-center
    const mx = 178, baseY = 180;
    const domeCol = night ? "#d67a90" : dusk ? "#f09098" : "#e37e93";
    const domeHi = night ? "#f5b5c5" : dusk ? "#ffccd0" : "#f7b5c4";
    const wallCol = night ? "#c78b99" : dusk ? "#f2b8b3" : "#f2c6ce";
    // Mosque hall & arches
    pen.fillStyle = wallCol; pen.fillRect(mx - 88, baseY - 38, 176, 38);
    pen.fillStyle = night ? "#ffdf9e" : "#734252";
    for (let i = -3; i <= 3; i++) { pen.beginPath(); pen.arc(mx + i * 22, baseY - 14, 7, Math.PI, 0); pen.lineTo(mx + i * 22 + 7, baseY); pen.lineTo(mx + i * 22 - 7, baseY); pen.fill(); }
    // Side domes
    for (const dx of [-58, 58]) {
      pen.fillStyle = domeCol; pen.beginPath(); pen.arc(mx + dx, baseY - 38, 22, Math.PI, 0); pen.fill();
      pen.fillStyle = "#f2c86b"; pen.fillRect(mx + dx - 1.5, baseY - 68, 3, 10);
    }
    // Main grand rose-pink dome
    const dg = pen.createLinearGradient(mx - 48, 0, mx + 48, 0);
    dg.addColorStop(0, domeCol); dg.addColorStop(0.42, domeHi); dg.addColorStop(1, "#b85a72");
    pen.fillStyle = dg;
    pen.beginPath(); pen.arc(mx, baseY - 40, 48, Math.PI, 0); pen.fill();
    pen.beginPath(); pen.moveTo(mx - 14, baseY - 82); pen.lineTo(mx, baseY - 102); pen.lineTo(mx + 14, baseY - 82); pen.closePath(); pen.fill();
    pen.fillStyle = "#f5d073"; pen.fillRect(mx - 2, baseY - 116, 4, 18);
    // Tall slender Putra Minaret
    const minX = mx + 92;
    pen.fillStyle = wallCol; pen.fillRect(minX - 9, baseY - 122, 18, 122);
    pen.fillStyle = domeCol; pen.fillRect(minX - 13, baseY - 94, 26, 7); pen.fillRect(minX - 11, baseY - 122, 22, 7);
    pen.beginPath(); pen.moveTo(minX - 8, baseY - 122); pen.lineTo(minX, baseY - 148); pen.lineTo(minX + 8, baseY - 122); pen.closePath(); pen.fill();
    // Calm Putrajaya Lake + shimmering pink reflection
    pen.fillStyle = waterGrad(baseY); pen.fillRect(0, baseY, W, H - baseY);
    pen.fillStyle = night ? "rgba(240,150,170,0.28)" : dusk ? "rgba(255,180,155,0.4)" : "rgba(242,145,168,0.32)";
    for (let r = 0; r < 9; r++) pen.fillRect(mx - 46 + r * 3, baseY + 8 + r * 9, 92 - r * 6, 4);
    pen.fillStyle = night ? "rgba(255,220,130,0.3)" : "rgba(255,255,255,0.25)";
    for (let r = 0; r < 7; r++) pen.fillRect(minX - 8, baseY + 10 + r * 11, 16, 3);
    drawPalm(28, H - 10, 0.5, 0.85);

  } else if (variant === "langkawi") {
    // 5. LANGKAWI / PERHENTIAN: TURQUOISE BEACH, KARST ISLANDS & PALMS
    // Distant limestone karst islands
    pen.fillStyle = night ? "#122436" : dusk ? "#594863" : "#3b7d6e";
    pen.beginPath(); pen.moveTo(40, 162); pen.lineTo(72, 126); pen.lineTo(118, 122); pen.lineTo(156, 144); pen.lineTo(176, 162); pen.closePath(); pen.fill();
    pen.fillStyle = night ? "#172d40" : dusk ? "#6d526b" : "#4b9178";
    pen.beginPath(); pen.moveTo(310, 162); pen.lineTo(352, 118); pen.lineTo(396, 112); pen.lineTo(440, 134); pen.lineTo(476, 162); pen.closePath(); pen.fill();
    // Crystal turquoise sea
    const sea = pen.createLinearGradient(0, 160, 0, 238);
    if (night) { sea.addColorStop(0, "#102744"); sea.addColorStop(1, "#0c354f"); }
    else if (dusk) { sea.addColorStop(0, "#e3825b"); sea.addColorStop(0.55, "#6b5578"); sea.addColorStop(1, "#2a4e6b"); }
    else { sea.addColorStop(0, "#1a8bc7"); sea.addColorStop(0.55, "#24b5c9"); sea.addColorStop(1, "#6ce0db"); }
    pen.fillStyle = sea; pen.fillRect(0, 160, W, 86);
    // Sun / moon shimmer on sea
    pen.fillStyle = night ? "rgba(255,248,210,0.45)" : dusk ? "rgba(255,214,132,0.65)" : "rgba(255,255,255,0.42)";
    for (let i = 0; i < 8; i++) pen.fillRect(228 + (i % 2) * 8 - i * 2, 168 + i * 8, 56 + i * 4, 2.5);
    // Golden sandy beach curve & white surf foam
    pen.fillStyle = night ? "#5c5346" : dusk ? "#c9966b" : "#f2d69b";
    pen.beginPath(); pen.moveTo(0, 230); pen.quadraticCurveTo(220, 206, W, 240); pen.lineTo(W, H); pen.lineTo(0, H); pen.closePath(); pen.fill();
    pen.strokeStyle = night ? "rgba(180,215,235,0.35)" : "rgba(255,255,255,0.82)"; pen.lineWidth = 4;
    pen.beginPath(); pen.moveTo(0, 230); pen.quadraticCurveTo(220, 206, W, 240); pen.stroke();
    // Small wooden Malaysian fishing boat (sampan)
    pen.fillStyle = night ? "#2b3747" : "#c74838";
    pen.beginPath(); pen.moveTo(298, 198); pen.lineTo(354, 198); pen.lineTo(344, 208); pen.lineTo(308, 208); pen.closePath(); pen.fill();
    pen.fillStyle = "#fff5e4"; pen.fillRect(318, 191, 16, 7);
    // Framing swaying coconut palms
    drawPalm(24, H + 6, 0.9, 1.15);
    drawPalm(486, H + 8, -0.85, 1.1);

  } else if (variant === "melaka") {
    // 6. MELAKA: MELAKA RIVER, RED STADTHUYS & HERITAGE SHOPHOUSES
    // Distant greenery
    pen.fillStyle = night ? "#122922" : dusk ? "#2d4a3a" : "#3a804d";
    pen.fillRect(0, 134, W, 48);
    // Iconic Terracotta-Red Dutch Stadthuys & Clock Tower (left)
    const redWall = night ? "#6e2b2b" : dusk ? "#a8443e" : "#bf433b";
    const redRoof = night ? "#471b1c" : dusk ? "#732c28" : "#872c26";
    pen.fillStyle = redWall; pen.fillRect(18, 114, 146, 74);
    pen.fillStyle = redRoof; pen.beginPath(); pen.moveTo(12, 114); pen.lineTo(91, 86); pen.lineTo(170, 114); pen.closePath(); pen.fill();
    // Stadthuys Clock Tower
    pen.fillStyle = redWall; pen.fillRect(142, 66, 36, 122);
    pen.fillStyle = redRoof; pen.beginPath(); pen.moveTo(138, 66); pen.lineTo(160, 42); pen.lineTo(182, 66); pen.closePath(); pen.fill();
    pen.fillStyle = "#fff7e6"; pen.beginPath(); pen.arc(160, 88, 9, 0, Math.PI * 2); pen.fill();
    pen.strokeStyle = "#2b2522"; pen.lineWidth = 1.6; pen.beginPath(); pen.moveTo(160, 88); pen.lineTo(160, 82); pen.moveTo(160, 88); pen.lineTo(165, 88); pen.stroke();
    // White louvered windows on Stadthuys
    pen.fillStyle = night ? "#ffe094" : "#f7efe4";
    for (let c = 0; c < 4; c++) { pen.fillRect(30 + c * 28, 126, 14, 20); pen.fillRect(30 + c * 28, 156, 14, 20); }
    // Colourful Jonker / Riverside Heritage Shophouses (right)
    const shops = [
      [204, 58, 68, night ? "#6e5c35" : "#e3b859"],
      [264, 58, 76, night ? "#29545c" : "#4ea3a8"],
      [324, 62, 70, night ? "#75483a" : "#e0896b"],
      [388, 56, 74, night ? "#6e6552" : "#ebe0c7"],
      [446, 62, 64, night ? "#5c3b4c" : "#c7748b"],
    ];
    for (const [sx, sw, sh, col] of shops) {
      pen.fillStyle = col; pen.fillRect(sx, 188 - sh, sw, sh);
      pen.fillStyle = redRoof; pen.fillRect(sx - 2, 184 - sh, sw + 4, 8);
      pen.fillStyle = night ? "#ffe296" : "#42332a";
      for (let w = sx + 10; w < sx + sw - 14; w += 20) pen.fillRect(w, 198 - sh, 10, 18);
    }
    // Melaka River & Stone Promenade
    pen.fillStyle = night ? "#3c434d" : "#9c9488"; pen.fillRect(0, 184, W, 10);
    pen.fillStyle = waterGrad(194); pen.fillRect(0, 194, W, H - 194);
    // Warm lantern string & river reflections
    if (night || dusk) {
      pen.fillStyle = "#ff6852";
      for (let x = 24; x < W; x += 36) {
        pen.beginPath(); pen.arc(x, 182, 4, 0, Math.PI * 2); pen.fill();
        pen.fillStyle = "rgba(255,175,90,0.28)"; pen.fillRect(x - 3, 204, 6, 36); pen.fillStyle = "#ff6852";
      }
    }
    // Melaka River Cruise boat
    pen.fillStyle = "#ffffff";
    pen.beginPath(); pen.moveTo(212, 238); pen.lineTo(312, 238); pen.lineTo(302, 250); pen.lineTo(222, 250); pen.closePath(); pen.fill();
    pen.fillStyle = "#1f6fb2"; pen.fillRect(226, 228, 70, 10);

  } else {
    // 7. CAMERON HIGHLANDS: ROLLING EMERALD TEA PLANTATION HILLS & MIST
    // Distant misty highland ranges
    pen.fillStyle = night ? "#1b2e47" : dusk ? "#6d5575" : "#6c9cb5";
    pen.beginPath(); pen.moveTo(0, 146); pen.quadraticCurveTo(140, 82, 286, 126); pen.quadraticCurveTo(410, 92, W, 134); pen.lineTo(W, H); pen.lineTo(0, H); pen.closePath(); pen.fill();
    // Rolling layered tea hills
    const hills = [
      { y: 158, c1: [110, 108, 250, 154], c2: [385, 118, W, 156], col: night ? "#173d2c" : dusk ? "#3b6142" : "#3b8c4a" },
      { y: 192, c1: [140, 146, 290, 192], c2: [410, 152, W, 188], col: night ? "#1d4f38" : dusk ? "#4e7a48" : "#52ab52" },
      { y: 228, c1: [120, 196, 270, 232], c2: [405, 194, W, 226], col: night ? "#236142" : dusk ? "#618c4a" : "#6fc458" },
    ];
    for (const h of hills) {
      pen.fillStyle = h.col;
      pen.beginPath(); pen.moveTo(0, h.y); pen.quadraticCurveTo(...h.c1); pen.quadraticCurveTo(...h.c2); pen.lineTo(W, H); pen.lineTo(0, H); pen.closePath(); pen.fill();
      // Terraced tea row contour lines
      pen.strokeStyle = night ? "rgba(120,210,160,0.14)" : dusk ? "rgba(245,220,145,0.22)" : "rgba(225,255,180,0.34)";
      pen.lineWidth = 2.2;
      for (let off = 10; off <= 30; off += 10) {
        pen.beginPath(); pen.moveTo(0, h.y + off); pen.quadraticCurveTo(h.c1[0], h.c1[1] + off, h.c1[2], h.c1[3] + off);
        pen.quadraticCurveTo(h.c2[0], h.c2[1] + off, h.c2[2], h.c2[3] + off); pen.stroke();
      }
    }
    // Charming highland tea house perched on the ridge
    const tx = 356, ty = 152;
    pen.fillStyle = night ? "#c9c4b5" : "#fff7ea"; pen.fillRect(tx - 24, ty, 48, 22);
    pen.fillStyle = night ? "#542a2a" : "#a84438";
    pen.beginPath(); pen.moveTo(tx - 30, ty + 2); pen.lineTo(tx, ty - 14); pen.lineTo(tx + 30, ty + 2); pen.closePath(); pen.fill();
    pen.fillStyle = night ? "#ffdf85" : "#4b6978";
    pen.fillRect(tx - 16, ty + 6, 12, 10); pen.fillRect(tx + 4, ty + 6, 12, 10);
  }

  // Subtle diagonal window glass sheen
  pen.fillStyle = "rgba(255,255,255,0.08)";
  pen.beginPath(); pen.moveTo(W * 0.14, 0); pen.lineTo(W * 0.24, 0); pen.lineTo(W * 0.08, H); pen.lineTo(0, H); pen.closePath(); pen.fill();
  pen.beginPath(); pen.moveTo(W * 0.68, 0); pen.lineTo(W * 0.74, 0); pen.lineTo(W * 0.58, H); pen.lineTo(W * 0.52, H); pen.closePath(); pen.fill();
}

const TUDUNG = ["#223b5e", "#7d354c", "#1e5952", "#4c3563", "#8a463b", "#2a4c40", "#3a496b"];

// The upper body: a rounded block that is narrower at the waist than at the shoulders
const torso = () => shape("torso", () => {
  const made = new RoundedBoxGeometry(0.5, 0.62, 0.32, 3, 0.09), at = made.attributes.position;
  for (let i = 0; i < at.count; i++) at.setX(i, at.getX(i) * THREE.MathUtils.lerp(0.82, 1.04, (at.getY(i) + 0.31) / 0.62));
  made.computeVertexNormals();
  return made;
});

function person(parent, { shirt, index, trousers = "#252e3a", boss = false }) {
  const g = live(group(parent));
  const skin = SKIN[index % SKIN.length], hair = HAIR[(index * 5 + 1) % HAIR.length];
  const skinShade = `#${new THREE.Color(skin).lerp(new THREE.Color("#7a462c"), 0.18).getHexString()}`;
  // Authentic Malaysian corporate office attire:
  // 0: Men's long-sleeve dress shirt (kemeja) + team tie + slacks
  // 1: Women's Baju Kurung Moden (tunic + songket hem + modest kain) + contrasting tudung
  // 2: Men's Malaysian Batik long-sleeve shirt + slacks
  // 3: Women's corporate blazer + team blouse + slacks (tudung or neat corporate bun)
  const outfit = boss ? -1 : index % 4;
  const isKurung = outfit === 1;
  const isBatik = outfit === 2;
  const isBlazer = outfit === 3;
  const isFemale = isKurung || isBlazer;
  const hasTudung = isKurung || (isBlazer && index % 8 === 3);

  const teamCol = new THREE.Color(shirt);
  const pastelShirt = `#${teamCol.clone().lerp(new THREE.Color("#f7f9fc"), 0.72).getHexString()}`;
  const deepTeam = `#${teamCol.clone().lerp(new THREE.Color("#1b2633"), 0.48).getHexString()}`;
  const tudungCol = TUDUNG[index % TUDUNG.length];
  const blazerCol = index % 8 === 7 ? "#2c3440" : "#222e3d";
  const legCol = boss ? "#192434" : isKurung ? deepTeam : outfit === 2 ? "#252a32" : "#232c38";
  const shoeCol = boss ? "#171a1f" : isBatik ? "#3b261b" : "#1d2026";
  const topCol = boss ? "#1e2c40" : isBlazer ? blazerCol : outfit === 0 ? pastelShirt : shirt;
  const sleeveCol = boss ? "#1e2c40" : isBlazer ? blazerCol : outfit === 0 ? pastelShirt : shirt;
  const cuffCol = boss || isBlazer ? "#ffffff" : isKurung ? "#e8c87a" : sleeveCol;
  const lipCol = isFemale ? "#ba6660" : "#a36557";

  const legs = [-1, 1].map((side) => {
    const hip = live(group(g, side * (isKurung ? 0.11 : 0.13), 0.56, -0.01));
    put(hip, box(isKurung ? 0.21 : 0.18, 0.55, 0.18, isKurung ? 0.05 : 0.07), legCol, 0, -0.23, 0);
    const knee = live(group(hip, 0, -0.48, 0));
    put(knee, box(isKurung ? 0.19 : 0.155, 0.48, 0.165, isKurung ? 0.04 : 0.06), legCol, 0, -0.22, 0);
    // Polished Malaysian office leather shoes / court shoes
    put(knee, box(0.16, 0.10, 0.27, 0.04), shoeCol, 0, -0.49, 0.055);
    bake(knee); bake(hip);
    return { side, hip, knee };
  });

  // Tailored human torso & shoulders (front surface at z = +0.16)
  const body = live(group(g, 0, 0.55, 0));
  if (isBatik) {
    const bMat = batikPaint(shirt);
    put(body, torso(), bMat, 0, 0.38, 0);
    put(body, new RoundedBoxGeometry(0.54, 0.16, 0.30, 2, 0.07), bMat, 0, 0.60, 0);
  } else {
    put(body, torso(), topCol, 0, 0.38, 0);
    put(body, box(0.54, 0.16, 0.30, 0.07), topCol, 0, 0.60, 0);
  }
  put(body, tube(0.082, 0.098, 0.14, 14), hasTudung ? tudungCol : skin, 0, 0.75, 0);

  if (boss) {
    // Executive navy suit jacket, crisp white collared shirt, red silk tie, gold clip, pocket square & lapels
    put(body, box(0.20, 0.39, 0.04, 0.012), "#ffffff", 0, 0.49, 0.155, false);
    put(body, box(0.066, 0.34, 0.025, 0.008), "#a6222a", 0, 0.46, 0.174, false);
    put(body, box(0.085, 0.062, 0.032, 0.01), "#a6222a", 0, 0.64, 0.172, false);
    put(body, box(0.07, 0.02, 0.028, 0.004), "#e2be67", 0, 0.48, 0.178, false); // gold tie clip
    put(body, box(0.072, 0.032, 0.02, 0.004), "#ffffff", 0.14, 0.55, 0.165, false); // pocket square
    for (const side of [-1, 1]) {
      put(body, box(0.07, 0.42, 0.036, 0.012), "#182334", side * 0.118, 0.49, 0.166, false).rotation.z = side * -0.18;
      put(body, box(0.078, 0.048, 0.03, 0.008), "#ffffff", side * 0.07, 0.68, 0.155, false).rotation.z = side * -0.32;
    }
    put(body, box(0.43, 0.052, 0.33, 0.018), "#171a1f", 0, 0.10, 0.005, false); // dress belt
  } else if (outfit === 0) {
    // Men's formal kemeja + crisp collar + team-coloured tie + leather belt & buckle
    put(body, box(0.062, 0.33, 0.024, 0.008), shirt, 0, 0.46, 0.168, false);
    put(body, box(0.082, 0.06, 0.03, 0.01), shirt, 0, 0.64, 0.166, false);
    for (const side of [-1, 1]) put(body, box(0.082, 0.05, 0.03, 0.008), "#ffffff", side * 0.072, 0.67, 0.152, false).rotation.z = side * -0.32;
    put(body, box(0.43, 0.052, 0.33, 0.018), "#1a1d22", 0, 0.10, 0.005, false);
    put(body, box(0.066, 0.046, 0.028, 0.006), "#cfd6dc", 0, 0.10, 0.168, false);
  } else if (isKurung) {
    // Women's Baju Kurung Moden: tailored longer tunic over hips + gold songket hem border
    put(body, box(0.46, 0.34, 0.35, 0.09), shirt, 0, 0.06, 0);
    put(body, box(0.47, 0.048, 0.36, 0.018), "#e8c87a", 0, -0.09, 0, false); // songket hem trim
  } else if (isBatik) {
    // Men's Malaysian Batik collar + placket + belt
    put(body, box(0.036, 0.35, 0.02, 0.005), deepTeam, 0, 0.47, 0.166, false);
    for (const side of [-1, 1]) put(body, box(0.08, 0.05, 0.03, 0.008), deepTeam, side * 0.07, 0.67, 0.152, false).rotation.z = side * -0.32;
    put(body, box(0.43, 0.052, 0.33, 0.018), "#2f1e15", 0, 0.10, 0.005, false);
    put(body, box(0.066, 0.046, 0.028, 0.006), "#e0b85c", 0, 0.10, 0.168, false);
  } else if (isBlazer) {
    // Women's corporate blazer + crisp team-coloured blouse inside + lapels
    put(body, box(0.20, 0.39, 0.04, 0.012), shirt, 0, 0.49, 0.155, false);
    for (const side of [-1, 1]) put(body, box(0.07, 0.42, 0.036, 0.012), blazerCol, side * 0.118, 0.49, 0.166, false).rotation.z = side * -0.18;
  }

  // Smooth draped tudung shawl over upper chest & shoulders (fits neatly inside arms)
  if (hasTudung) {
    const neckWrap = put(body, tube(0.13, 0.21, 0.20, 18), tudungCol, 0, 0.72, -0.01, false);
    neckWrap.scale.set(1.02, 1, 0.92);
    const shawl = put(body, shape("shawlDrape", () => new THREE.SphereGeometry(0.275, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.56)), tudungCol, 0, 0.53, 0.005, false);
    shawl.scale.set(1.02, 0.95, 0.72);
    const fold = `#${new THREE.Color(tudungCol).multiplyScalar(0.62).getHexString()}`;
    put(body, box(0.27, 0.03, 0.02, 0.008), fold, -0.02, 0.555, 0.19, false).rotation.z = 0.55;
    put(body, ball(0.024, 10, 8), "#e8c87a", 0.075, 0.62, 0.2, false); // gold kerongsang brooch
  }

  // Staff ID lanyard worn neatly over the front
  if (!boss) {
    const lz = hasTudung ? 0.192 : 0.172;
    for (const side of [-1, 1]) put(body, box(0.018, 0.26, 0.014, 0.005), shirt, side * 0.046, 0.49, lz, false).rotation.z = side * -0.32;
    put(body, box(0.105, 0.135, 0.018, 0.008), "#fffdf7", 0, 0.30, lz + 0.012, false);
    put(body, box(0.105, 0.028, 0.02, 0.004), shirt, 0, 0.352, lz + 0.013, false);
  }

  // Properly proportioned human head: smooth oval cranium, human eyes/brows/nose/flat lips/ears, hair or smooth tudung
  const head = live(group(body, 0, 0.97, 0));
  head.scale.set(0.64, 0.68, 0.66); // about two thirds of the shoulders, like a grown-up
  const cranium = put(head, ball(0.28, 24, 18), skin);
  cranium.scale.set(0.90, 1.08, 0.92);

  // A soft rounded sweep of hair above the forehead
  const fringe = (wide, x, y, tilt) => {
    const sweep = put(head, ball(0.1, 18, 12), hair, x, y, 0.085);
    sweep.scale.set(wide * 5, 0.55, 0.95); sweep.rotation.z = tilt;
  };
  if (hasTudung) {
    // Inner dark snowcap / anak tudung band across upper forehead
    const inner = put(head, ball(0.286, 20, 14), "#1f2329", 0, 0.055, -0.045);
    inner.scale.set(0.91, 0.96, 0.89);
    // Smooth continuous tudung hood framing the oval face (no boxy side flaps!)
    const hood = put(head, ball(0.302, 24, 18), tudungCol, 0, 0.022, -0.072);
    hood.scale.set(0.95, 1.07, 0.88);
    // Sleek folded awning arc over the forehead
    const awning = put(head, shape("tudungAwning", () => new THREE.TorusGeometry(0.228, 0.036, 10, 24, Math.PI * 0.92)), tudungCol, 0, 0.065, 0.092);
    awning.rotation.z = Math.PI * 0.04;
    awning.rotation.x = -0.32;
    awning.scale.set(1.06, 1.08, 1.15);
    // Soft chin-to-neck scarf tuck
    const chinWrap = put(head, tube(0.145, 0.175, 0.14, 18), tudungCol, 0, -0.25, -0.025, false);
    chinWrap.scale.set(1.05, 1, 0.92);
  } else {
    // Human ears flush against the sides of the head
    for (const side of [-1, 1]) {
      const ear = put(head, ball(0.052, 10, 8), skin, side * 0.246, -0.015, -0.01);
      ear.scale.set(0.38, 1.15, 0.62);
      ear.rotation.y = side * -0.15;
    }
    // Full smooth hair shell covering crown + back of skull (leaves oval face clear)
    const hairShell = put(head, ball(0.288, 22, 16), hair, 0, 0.032, -0.052);
    hairShell.scale.set(0.92, 1.04, 0.88);
    if (boss) {
      // Distinguished executive side-part sweep + neat sideburns
      fringe(0.38, 0.04, 0.265, -0.16);
      for (const side of [-1, 1]) put(head, box(0.036, 0.095, 0.06, 0.015), hair, side * 0.232, 0.035, 0.05);
    } else if (isBlazer) {
      // Sleek women's corporate hairstyle: parted side-swept bangs + smooth back hair + low chignon bun
      fringe(0.26, 0.09, 0.235, -0.28);
      fringe(0.24, -0.1, 0.235, 0.28);
      put(head, box(0.45, 0.26, 0.18, 0.08), hair, 0, -0.10, -0.17);
      put(head, ball(0.115, 14, 10), hair, 0, -0.08, -0.285);
    } else {
      // Neat men's corporate cuts + sideburns
      for (const side of [-1, 1]) put(head, box(0.034, 0.09, 0.058, 0.014), hair, side * 0.232, 0.035, 0.05);
      const style = index % 3;
      if (style === 0) fringe(0.38, 0.045, 0.262, -0.16);
      if (style === 1) fringe(0.38, -0.045, 0.265, 0.16);
      if (style === 2) fringe(0.4, 0, 0.272, 0);
    }
  }

  // Human eyes (white sclera + dark iris + catchlight + lash line), grouped for blinking
  const eyes = live(group(head, 0, 0.03, 0));
  for (const side of [-1, 1]) {
    const sclera = put(eyes, ball(0.045, 12, 8), "#ffffff", side * 0.094, 0, 0.246, false);
    sclera.scale.set(1.16, 0.55, 0.26); sclera.rotation.y = side * 0.24;
    const iris = put(eyes, ball(0.02, 10, 8), "#1f1916", side * 0.095, 0, 0.256, false);
    iris.scale.set(1, 1, 0.28); iris.rotation.y = side * 0.24;
    const glint = put(eyes, ball(0.008, 8, 6), "#ffffff", side * 0.095 + 0.007, 0.005, 0.262, false);
    glint.scale.set(1, 1, 0.25);
    const lid = put(eyes, box(0.092, 0.014, 0.014, 0.005), "#1b1614", side * 0.094, 0.023, 0.252, false);
    lid.rotation.y = side * 0.24; lid.rotation.z = side * -0.07;
  }
  // Eyebrows
  for (const side of [-1, 1]) {
    const brow = put(head, box(0.10, 0.018, 0.015, 0.006), hair, side * 0.096, 0.098, 0.245, false);
    brow.rotation.y = side * 0.24; brow.rotation.z = side * -0.07;
  }
  // Subtle sculpted human nose (no muzzle/snout)
  const bridge = put(head, box(0.030, 0.076, 0.036, 0.013), skinShade, 0, -0.032, 0.257, false);
  bridge.rotation.x = -0.15;
  const noseTip = put(head, ball(0.019, 10, 8), skinShade, 0, -0.068, 0.264, false);
  noseTip.scale.set(1.02, 0.76, 0.68);
  // Small flat human mouth (natural lips, no protruding torus)
  put(head, box(0.082, 0.014, 0.012, 0.005), lipCol, 0, -0.132, 0.236, false);
  put(head, box(0.064, 0.013, 0.012, 0.005), lipCol, 0, -0.143, 0.235, false);
  for (const side of [-1, 1]) {
    const corner = put(head, box(0.018, 0.011, 0.01, 0.004), lipCol, side * 0.042, -0.128, 0.232, false);
    corner.rotation.z = side * 0.26; corner.rotation.y = side * 0.22;
  }
  // Neat corporate spectacles for some staff
  if (index % 5 === 2) {
    for (const side of [-1, 1]) {
      const frame = put(head, shape("glasses", () => new THREE.TorusGeometry(0.064, 0.006, 6, 18)), "#262a30", side * 0.095, 0.03, 0.278, false);
      frame.scale.set(1.12, 0.84, 1);
      put(head, box(0.01, 0.01, 0.24, 0.003), "#262a30", side * 0.175, 0.034, 0.155, false);
    }
    put(head, box(0.052, 0.01, 0.01, 0.003), "#262a30", 0, 0.036, 0.278, false);
  }

  // Proper tailored long sleeves with office cuffs & human-proportioned hands
  const arm = (side) => {
    const shoulder = live(group(body, side * 0.285, 0.56, 0));
    put(shoulder, pill(0.068, 0.20), sleeveCol, 0, -0.14, 0);
    const elbow = live(group(shoulder, 0, -0.29, 0));
    put(elbow, pill(0.058, 0.16), sleeveCol, 0, -0.11, 0);
    put(elbow, tube(0.060, 0.060, 0.042, 12), cuffCol, 0, -0.205, 0, false);
    put(elbow, box(0.065, 0.145, 0.095, 0.03), skin, 0, -0.275, 0); // palm and fingers
    const thumb = put(elbow, ball(0.022, 10, 8), skin, -side * 0.035, -0.27, 0.033);
    thumb.scale.set(1, 1.8, 1); thumb.rotation.x = -0.4;
    bake(elbow); bake(shoulder);
    return { shoulder, elbow };
  };
  let skirt = null;
  if (isKurung) {
    skirt = live(put(g, shape("kain", () => new THREE.CylinderGeometry(0.23, 0.27, 0.88, 20)), legCol, 0, 0.58, -0.005));
    skirt.scale.z = 0.68;
  }
  const made = { g, body, head, eyes, legs, skirt, left: arm(-1), right: arm(1) };
  bake(eyes); bake(head); bake(body);
  legsTo(made, 0);
  return made;
}
// 0 sits, 1 stands. "swing" is the step while walking.
function legsTo({ body, legs, skirt }, stand, swing = 0) {
  const rise = RISE * stand + (swing ? 0.015 * Math.max(0, 1 - Math.abs(swing) / STRIDE) : 0); // highest as the legs pass
  body.position.y = 0.55 + rise;
  const covered = Boolean(skirt) && stand > 0.75; // sitting, the knees must not poke through the kain
  if (skirt) { skirt.visible = covered; skirt.position.y = body.position.y - 0.44; }
  for (const { side, hip, knee } of legs) {
    const s = swing * side * (covered ? 0.45 : 1); // small steps in a kain
    hip.position.y = 0.56 + rise;
    hip.rotation.x = (-Math.PI / 2) * (1 - stand) + s;
    knee.rotation.x = (Math.PI / 2) * (1 - stand) + Math.max(0, s) * 0.9;
  }
}

// Low-poly uniformed service staff for the Canteen food stalls and Kuli Mart convenience store.
function npcStaff(parent, { x, z, face = 0, skinIndex = 0, shirt = "#f5f5f2", apron = null, hat = "cap", hatColor = "#2c3540", tudung = null, martVest = false, trousers = "#232a34", role = "serve", phase = 0 }) {
  const g = live(group(parent, x, 0, z));
  g.rotation.y = face;
  const skin = SKIN[skinIndex % SKIN.length], hair = HAIR[(skinIndex * 3 + 2) % HAIR.length];
  const skinShade = `#${new THREE.Color(skin).lerp(new THREE.Color("#7a462c"), 0.18).getHexString()}`;
  const isFemale = Boolean(tudung) || hat === "baker";

  const legs = [-1, 1].map((side) => {
    const hip = live(group(g, side * 0.13, 0.56, -0.01));
    put(hip, box(0.18, 0.55, 0.18, 0.07), trousers, 0, -0.23, 0);
    const knee = live(group(hip, 0, -0.48, 0));
    put(knee, box(0.155, 0.48, 0.165, 0.06), trousers, 0, -0.22, 0);
    put(knee, box(0.16, 0.10, 0.27, 0.04), "#1a1d22", 0, -0.49, 0.055);
    bake(knee); bake(hip);
    return { side, hip, knee };
  });

  const body = live(group(g, 0, 0.55, 0));
  put(body, torso(), shirt, 0, 0.38, 0);
  put(body, box(0.54, 0.16, 0.30, 0.07), shirt, 0, 0.60, 0);
  put(body, tube(0.082, 0.098, 0.14, 14), tudung || skin, 0, 0.75, 0);
  // Crisp collar
  for (const side of [-1, 1]) put(body, box(0.08, 0.045, 0.03, 0.008), "#ffffff", side * 0.07, 0.67, 0.152, false).rotation.z = side * -0.3;

  if (martVest) {
    // Generic blue/green striped convenience-store clerk vest (no trademarks or copied logos)
    put(body, box(0.49, 0.54, 0.34, 0.05), "#f2f6f9", 0, 0.37, 0);
    put(body, box(0.505, 0.11, 0.352, 0.02), "#00a651", 0, 0.49, 0, false); // vivid green stripe
    put(body, box(0.508, 0.05, 0.354, 0.01), "#ffffff", 0, 0.41, 0, false); // crisp white divider
    put(body, box(0.505, 0.11, 0.352, 0.02), "#0095d9", 0, 0.33, 0, false); // sky-blue stripe
    put(body, box(0.024, 0.53, 0.02, 0.005), "#1d3a54", 0, 0.37, 0.175, false); // vest zipper placket
    put(body, box(0.11, 0.06, 0.018, 0.006), "#ffd479", 0.13, 0.53, 0.182, false); // clerk name badge
  } else if (apron) {
    // Food-court bib apron with neck loop, waist band and front pocket
    put(body, box(0.38, 0.50, 0.045, 0.015), apron, 0, 0.34, 0.165, false);
    put(body, box(0.47, 0.30, 0.35, 0.05), apron, 0, 0.06, 0.01);
    for (const side of [-1, 1]) put(body, box(0.026, 0.19, 0.02, 0.006), apron, side * 0.12, 0.61, 0.15, false).rotation.z = side * 0.25;
    put(body, box(0.20, 0.12, 0.025, 0.008), `#${new THREE.Color(apron).multiplyScalar(0.82).getHexString()}`, 0, 0.20, 0.188, false);
    put(body, box(0.10, 0.05, 0.016, 0.005), "#fffdf7", 0.11, 0.49, 0.19, false); // staff badge
  }

  if (tudung) {
    const neckWrap = put(body, tube(0.13, 0.21, 0.20, 16), tudung, 0, 0.72, -0.01, false);
    neckWrap.scale.set(1.02, 1, 0.92);
    const shawl = put(body, shape("shawlDrape", () => new THREE.SphereGeometry(0.275, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.56)), tudung, 0, 0.53, 0.005, false);
    shawl.scale.set(1.02, 0.95, 0.72);
  }

  const head = live(group(body, 0, 0.97, 0));
  head.scale.set(0.64, 0.68, 0.66);
  const cranium = put(head, ball(0.28, 20, 14), skin);
  cranium.scale.set(0.90, 1.08, 0.92);

  if (tudung) {
    const inner = put(head, ball(0.286, 18, 12), "#1f2329", 0, 0.055, -0.045);
    inner.scale.set(0.91, 0.96, 0.89);
    const hood = put(head, ball(0.302, 20, 14), tudung, 0, 0.022, -0.072);
    hood.scale.set(0.95, 1.07, 0.88);
    const awning = put(head, shape("tudungAwning", () => new THREE.TorusGeometry(0.228, 0.036, 10, 24, Math.PI * 0.92)), tudung, 0, 0.065, 0.092);
    awning.rotation.z = Math.PI * 0.04; awning.rotation.x = -0.32; awning.scale.set(1.06, 1.08, 1.15);
  } else {
    for (const side of [-1, 1]) {
      const ear = put(head, ball(0.05, 8, 6), skin, side * 0.246, -0.015, -0.01);
      ear.scale.set(0.38, 1.15, 0.62);
    }
    const hairShell = put(head, ball(0.288, 18, 14), hair, 0, 0.032, -0.052);
    hairShell.scale.set(0.92, 1.04, 0.88);
  }

  // Headgear: white pleated chef/baker toque, service cap, or blue/green convenience-store cap
  if (hat === "toque" || hat === "baker") {
    put(head, tube(0.24, 0.25, 0.14, 16), "#ffffff", 0, 0.27, -0.01);
    const puff = put(head, ball(0.275, 16, 12), "#ffffff", 0, 0.42, -0.01);
    puff.scale.set(1.05, hat === "toque" ? 0.82 : 0.65, 1.05);
    put(head, tube(0.255, 0.255, 0.035, 16), apron || "#c94538", 0, 0.21, -0.01, false);
  } else if (hat === "cap" || hat === "mart") {
    const capCol = hat === "mart" ? "#0095d9" : hatColor;
    const crown = put(head, ball(0.295, 18, 12), capCol, 0, 0.15, -0.02);
    crown.scale.set(0.96, 0.72, 0.98);
    if (hat === "mart") {
      const band = put(head, tube(0.275, 0.285, 0.055, 16), "#00a651", 0, 0.15, -0.01, false);
      band.scale.set(0.97, 1, 0.98);
    }
    const brim = put(head, box(0.32, 0.032, 0.24, 0.012), hat === "mart" ? "#007bb5" : capCol, 0, 0.115, 0.23, false);
    brim.rotation.x = 0.16;
  }

  const eyes = live(group(head, 0, 0.03, 0));
  for (const side of [-1, 1]) {
    const sclera = put(eyes, ball(0.044, 10, 8), "#ffffff", side * 0.094, 0, 0.246, false);
    sclera.scale.set(1.14, 0.55, 0.26); sclera.rotation.y = side * 0.24;
    const iris = put(eyes, ball(0.02, 8, 6), "#1f1916", side * 0.095, 0, 0.256, false);
    iris.scale.set(1, 1, 0.28); iris.rotation.y = side * 0.24;
    put(head, box(0.096, 0.017, 0.014, 0.005), hair, side * 0.096, 0.096, 0.245, false).rotation.y = side * 0.24;
  }
  put(head, box(0.028, 0.072, 0.034, 0.012), skinShade, 0, -0.034, 0.256, false).rotation.x = -0.15;
  put(head, box(0.08, 0.015, 0.012, 0.005), isFemale ? "#ba6660" : "#a36557", 0, -0.132, 0.236, false);

  const arm = (side) => {
    const shoulder = live(group(body, side * 0.285, 0.56, 0));
    put(shoulder, pill(0.066, 0.19), shirt, 0, -0.135, 0);
    const elbow = live(group(shoulder, 0, -0.28, 0));
    put(elbow, pill(0.056, 0.15), skin, 0, -0.105, 0); // rolled-up service sleeves
    put(elbow, box(0.064, 0.14, 0.092, 0.03), skin, 0, -0.265, 0);
    bake(elbow); bake(shoulder);
    return { shoulder, elbow };
  };
  const made = { g, body, head, eyes, legs, skirt: null, left: arm(-1), right: arm(1), x, z, face, role, phase };
  bake(eyes); bake(head); bake(body);
  legsTo(made, 1, 0);
  return made;
}

function chair(parent, color) {
  const g = live(group(parent)), metal = "#3a3f44";
  put(g, box(0.76, 0.12, 0.7, 0.06), color, 0, 0.43, -0.02);
  put(g, box(0.68, 0.72, 0.1, 0.05), color, 0, 0.94, -0.42);
  put(g, box(0.1, 0.34, 0.07, 0.03), metal, 0, 0.56, -0.46);
  for (const side of [-1, 1]) { put(g, box(0.07, 0.05, 0.4, 0.02), metal, side * 0.42, 0.72, -0.1); put(g, box(0.05, 0.28, 0.06, 0.02), metal, side * 0.42, 0.58, -0.16); }
  put(g, tube(0.04, 0.04, 0.3, 8), metal, 0, 0.24, 0);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2, foot = put(g, box(0.36, 0.04, 0.06, 0.02), metal, Math.cos(a) * 0.18, 0.1, Math.sin(a) * 0.18);
    foot.rotation.y = -a;
    put(g, ball(0.045, 8, 6), "#22262a", Math.cos(a) * 0.35, 0.05, Math.sin(a) * 0.35);
  }
  bake(g);
  return g;
}

function plant(parent, x, z, size = 1) {
  const g = group(parent, x, 0, z);
  put(g, tube(0.29, 0.22, 0.5), "#f4f1ea", 0, 0.25, 0);
  for (let i = 0; i < 9; i++) {
    const leaf = put(g, ball(0.2, 10, 8), i % 2 ? "#4f8f60" : "#6aa876", Math.cos(i * 0.9) * 0.2, 0.8 + (i % 3) * 0.26, Math.sin(i * 0.9) * 0.2);
    leaf.scale.set(0.5, 1.8, 0.5);
    leaf.rotation.set(Math.sin(i * 0.9) * 0.6, 0, -Math.cos(i * 0.9) * 0.6);
  }
  g.scale.setScalar(size);
}

// A snooker cue held by a person. It lives in the room, so that it can lie along the shot.
function stick(parent) {
  const g = live(group(parent)); g.visible = false;
  put(g, tube(0.017, 0.026, 0.55, 10), "#2b1a12", 0, -0.575, 0, false); // ebony butt
  put(g, tube(0.009, 0.017, 1.15, 10), "#d9b383", 0, 0.275, 0, false); // ash shaft
  put(g, tube(0.009, 0.009, 0.025, 10), "#efe9da", 0, 0.855, 0, false); put(g, tube(0.009, 0.009, 0.014, 10), "#2f6d9c", 0, 0.874, 0, false);
  return g;
}
// A DualSense-style PS5 controller built from simple shapes.
function controller(parent, ledColor = "#33a8ff") {
  const g = live(group(parent));
  put(g, box(0.16, 0.042, 0.105, 0.016), "#f3f6fa", 0, 0, 0, false);
  put(g, box(0.078, 0.044, 0.056, 0.008), "#1c2026", 0, 0.004, -0.012, false); // touchpad
  put(g, box(0.086, 0.012, 0.012, 0.004), paint(ledColor, 0.85), 0, 0.022, -0.036, false); // lightbar
  for (const side of [-1, 1]) {
    const grip = put(g, box(0.052, 0.046, 0.115, 0.018), "#f3f6fa", side * 0.088, -0.008, 0.044, false);
    grip.rotation.y = side * -0.26;
    const tip = put(g, box(0.044, 0.042, 0.048, 0.014), "#1d2128", side * 0.099, -0.012, 0.086, false);
    tip.rotation.y = side * -0.26;
    put(g, tube(0.014, 0.014, 0.02, 10), "#1c2026", side * 0.034, 0.026, 0.024, false); // analog stick
  }
  bake(g);
  return g;
}
// Draws the PS5 TV screen: calm blue home screen when idle, lively 2-player football match when playing.
function drawPs5Screen(canvas, active, t = 0) {
  const pen = canvas.getContext("2d"), W = canvas.width, H = canvas.height;
  if (!active) {
    const bg = pen.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, "#07152e"); bg.addColorStop(0.55, "#0d2859"); bg.addColorStop(1, "#071733");
    pen.fillStyle = bg; pen.fillRect(0, 0, W, H);
    pen.strokeStyle = "rgba(85, 185, 255, 0.35)"; pen.lineWidth = 4;
    pen.beginPath(); pen.moveTo(0, H * 0.72); pen.bezierCurveTo(W * 0.3, H * 0.45, W * 0.7, H * 0.88, W, H * 0.56); pen.stroke();
    pen.fillStyle = "#e8f4ff"; pen.font = "bold 36px 'Segoe UI', sans-serif"; pen.textAlign = "center"; pen.textBaseline = "middle";
    pen.fillText("PS5", W / 2, H * 0.44);
    pen.fillStyle = "#7ec8ff"; pen.font = "600 13px 'Segoe UI', sans-serif";
    pen.fillText("PRESS TO PLAY", W / 2, H * 0.67);
    return;
  }
  // Live 2-player football match on screen
  pen.fillStyle = "#1b7a3f"; pen.fillRect(0, 0, W, H);
  pen.fillStyle = "#228b49";
  for (let i = 0; i < 8; i += 2) pen.fillRect(i * (W / 8), 22, W / 8, H - 22);
  pen.strokeStyle = "rgba(255,255,255,0.75)"; pen.lineWidth = 2;
  pen.strokeRect(10, 26, W - 20, H - 34);
  pen.beginPath(); pen.moveTo(W / 2, 26); pen.lineTo(W / 2, H - 8); pen.stroke();
  pen.beginPath(); pen.arc(W / 2, 26 + (H - 34) / 2, 18, 0, Math.PI * 2); pen.stroke();
  pen.strokeRect(10, 56, 22, H - 94); pen.strokeRect(W - 32, 56, 22, H - 94);
  // Top match HUD bar
  pen.fillStyle = "#101826"; pen.fillRect(0, 0, W, 22);
  const p1 = Math.floor(t / 11) % 5, p2 = Math.floor((t + 4.5) / 13) % 5;
  pen.font = "bold 12px 'Segoe UI', sans-serif"; pen.textBaseline = "middle";
  pen.fillStyle = "#59b8ff"; pen.textAlign = "left"; pen.fillText(`P1  ${p1}`, 12, 11);
  pen.fillStyle = "#ffffff"; pen.textAlign = "center"; pen.fillText("PS5 LIVE", W / 2, 11);
  pen.fillStyle = "#ff7866"; pen.textAlign = "right"; pen.fillText(`${p2}  P2`, W - 12, 11);
  // Moving players (blue team vs red team) + zooming ball
  const cy = 26 + (H - 34) / 2;
  const bx = W / 2 + Math.sin(t * 2.1) * (W * 0.34) + Math.sin(t * 4.7) * 14;
  const by = cy + Math.cos(t * 2.6) * (H * 0.28);
  const drawMan = (x, y, col) => {
    pen.fillStyle = "rgba(0,0,0,0.3)"; pen.beginPath(); pen.ellipse(x, y + 7, 6, 3, 0, 0, Math.PI * 2); pen.fill();
    pen.fillStyle = col; pen.beginPath(); pen.arc(x, y, 6.5, 0, Math.PI * 2); pen.fill();
    pen.strokeStyle = "#ffffff"; pen.lineWidth = 1.5; pen.stroke();
  };
  for (let i = 0; i < 3; i++) {
    drawMan(42 + i * 54 + Math.sin(t * 2.3 + i * 1.7) * 26, cy + Math.sin(t * 1.9 + i * 2.1) * 32, "#2f95ff");
    drawMan(W - 42 - i * 54 + Math.cos(t * 2.5 + i * 1.5) * 26, cy + Math.cos(t * 2.1 + i * 1.8) * 32, "#ff5544");
  }
  pen.fillStyle = "rgba(255,255,255,0.45)"; pen.beginPath(); pen.arc(bx - Math.cos(t * 2.1) * 9, by + Math.sin(t * 2.6) * 7, 3.2, 0, Math.PI * 2); pen.fill();
  pen.fillStyle = "#ffffff"; pen.beginPath(); pen.arc(bx, by, 4.8, 0, Math.PI * 2); pen.fill();
  pen.strokeStyle = "#182026"; pen.lineWidth = 1.2; pen.stroke();
  if (Math.abs(bx - W / 2) > W * 0.36 && (t % 3.5) < 0.7) {
    pen.fillStyle = "rgba(16, 24, 38, 0.82)"; pen.fillRect(W / 2 - 54, cy - 16, 108, 32);
    pen.fillStyle = "#ffd452"; pen.font = "bold 20px 'Segoe UI', sans-serif"; pen.textAlign = "center"; pen.fillText("GOAL!", W / 2, cy + 1);
  }
}
// The ball physics, in places on the table: x along it, z across, 0 in the middle
const R = 0.043, SLOW = 0.55, HX = TABLE.w / 2 - 0.17, HZ = TABLE.d / 2 - 0.17;
const POCKETS = [-1, 0, 1].flatMap((x) => [-1, 1].map((z) => [x * HX, z * HZ]));
// Moves the balls for "dt" seconds: cloth slows them, cushions and other balls bounce them, pockets take them.
export function rollBalls(balls, dt) {
  const potted = [], steps = Math.max(1, Math.ceil(dt / 0.006)), h = dt / steps;
  for (let n = 0; n < steps; n++) {
    for (const b of balls) {
      const speed = Math.hypot(b.vx, b.vz);
      if (!b.on || !speed) continue;
      const keep = Math.max(0, speed - (SLOW + speed * 0.25) * h) / speed;
      b.vx *= keep; b.vz *= keep; b.x += b.vx * h; b.z += b.vz * h;
      if (POCKETS.some(([x, z]) => Math.hypot(b.x - x, b.z - z) < 0.105)) { b.on = false; b.vx = b.vz = 0; potted.push(b); continue; }
      if (Math.abs(b.x) > HX - R) { b.x = Math.sign(b.x) * (HX - R); b.vx *= -0.75; b.vz *= 0.95; }
      if (Math.abs(b.z) > HZ - R) { b.z = Math.sign(b.z) * (HZ - R); b.vz *= -0.75; b.vx *= 0.95; }
    }
    for (let i = 0; i < balls.length; i++) for (let j = i + 1; j < balls.length; j++) {
      const a = balls[i], b = balls[j];
      if (!a.on || !b.on) continue;
      const dx = b.x - a.x, dz = b.z - a.z, far = Math.hypot(dx, dz);
      if (far >= R * 2 || !far) continue;
      const ux = dx / far, uz = dz / far, apart = (R * 2 - far) / 2, push = ((a.vx - b.vx) * ux + (a.vz - b.vz) * uz) * 0.975;
      a.x -= ux * apart; a.z -= uz * apart; b.x += ux * apart; b.z += uz * apart;
      if (push > 0) { a.vx -= push * ux; a.vz -= push * uz; b.vx += push * ux; b.vz += push * uz; }
    }
  }
  return potted;
}
// Which way to send the white ball (the first one): the easiest pot, not always hit cleanly
export function chooseShot(balls, colour, random = Math.random) {
  const white = balls[0], reds = balls.filter((b) => b.on && b.value === 1), list = !colour && reds.length ? reds : balls.filter((b) => b.on && b.value > 1);
  let best = null;
  for (const target of list) for (const [px, pz] of POCKETS) {
    const out = Math.hypot(px - target.x, pz - target.z) || 1, ox = (px - target.x) / out, oz = (pz - target.z) / out;
    const gx = target.x - ox * R * 2, gz = target.z - oz * R * 2, way = Math.hypot(gx - white.x, gz - white.z) || 1;
    const ux = (gx - white.x) / way, uz = (gz - white.z) / way, cut = ux * ox + uz * oz;
    if (cut < 0.3) continue;
    const worth = cut * 1.5 - (way + out) * 0.25 + random() * 0.5 + (colour ? target.value * 0.05 : 0);
    if (!best || worth > best.worth) best = { worth, ux, uz, value: target.value, speed: Math.sqrt((1 + 2 * 0.9 * out) / (cut * cut) + 2 * 0.9 * way) };
  }
  if (!best) { // no clear pot: roll to the nearest ball
    const near = [...list].sort((a, b) => Math.hypot(a.x - white.x, a.z - white.z) - Math.hypot(b.x - white.x, b.z - white.z))[0] || { x: 0, z: 0 };
    const way = Math.hypot(near.x - white.x, near.z - white.z) || 1;
    best = { ux: (near.x - white.x) / way, uz: (near.z - white.z) / way, speed: 1.4 + way * 0.5, value: near.value };
  }
  const off = (random() - 0.5) * 0.03, c = Math.cos(off), n = Math.sin(off);
  return { ux: best.ux * c - best.uz * n, uz: best.ux * n + best.uz * c, value: best.value, speed: Math.min(3.8, Math.max(0.8, best.speed * (0.95 + random() * 0.2))) };
}
// White first, then six reds (1 point) and the colours (their points)
const BALLS = [["#f7f4ea", 0, -0.9, 0.15], ...[[0, 0], [1, -0.5], [1, 0.5], [2, -1], [2, 0], [2, 1]].map(([row, at]) => ["#c3102f", 1, 0.62 + row * 0.078, at * 0.088]),
  ["#f2c522", 2, -0.8, -0.35], ["#13713c", 3, -0.8, 0.45], ["#75451f", 4, -0.8, 0.05], ["#1c4fb5", 5, 0, 0], ["#e887ad", 6, 0.48, 0], ["#0e1012", 7, 1.28, 0]].map(([color, value, x, z]) => ({ color, value, at: [x, z] }));

// Teams go in rows next to each other. In front of them: the user's own room, the lead, the meeting corner and the games corner.
// On the right: the toilet at the back and the pantry at the front. "mid" is the middle of the part without those two.
export function layout(agents, leadId, teamOf, order) {
  const lead = agents.find((a) => a.id === leadId) || null;
  const teams = new Map();
  for (const agent of agents) if (agent !== lead) teams.set(teamOf(agent.name), [...(teams.get(teamOf(agent.name)) || []), agent]);
  const blocks = [...teams].sort((a, b) => order(a[0]) - order(b[0]))
    .flatMap(([name, list]) => Array.from({ length: Math.ceil(list.length / 7) }, (_, i) => ({ name, list: list.slice(i * 7, i * 7 + 7) })));
  // Facing tables: each group is one table with 2 seats on the north side facing 2 on the south side. Groups fill the front first;
  // seats nobody has stay empty for free seating.
  const flat = blocks.flatMap((block) => block.list.map((agent) => ({ agent, name: block.name })));
  const groups = Math.max(GROUPS_MIN, Math.ceil(flat.length / GROUP_SEATS)), rows = Math.ceil(groups / PER_ROW);
  const width = ACROSS + 2 + REC + WING, mid = -WING / 2;
  const baseDepth = rows * ROW + FRONT, depth = baseDepth + ANNEX + SOUTH;
  const northEdge = -depth / 2, mainSouth = northEdge + baseDepth;
  const seats = new Map(), rugs = [], tables = [], free = [], slots = [];
  // Everybody has a table of their own (bigger than a desk). The two rows of a group face each other, so the tables do not touch.
  const x0 = -width / 2 + 1.2, FACING = 3, TABLE = { w: 2.3, d: 1.2 }, GROUP_W = 2 * SEAT;
  for (let g = 0; g < groups; g++) {
    const gx = x0 + (g % PER_ROW) * (GROUP_W + 2.5), gz = northEdge + 1.9 + Math.floor(g / PER_ROW) * ROW;
    const four = [{ x: gx + SEAT * 0.5, z: gz, face: 0 }, { x: gx + SEAT * 1.5, z: gz, face: 0 }, { x: gx + SEAT * 0.5, z: gz + FACING, face: Math.PI }, { x: gx + SEAT * 1.5, z: gz + FACING, face: Math.PI }];
    slots.push(...four);
    for (const s of four) tables.push({ x: s.x, z: s.z + (s.face === 0 ? 0.85 : -0.85), w: TABLE.w, d: TABLE.d });
    const first = flat[g * GROUP_SEATS];
    if (first) rugs.push({ name: first.name, x: gx + SEAT, z: gz + FACING / 2, w: GROUP_W + 1.2, d: FACING + 1.6 });
  }
  flat.forEach(({ agent }, i) => seats.set(agent.id, { ...slots[i], table: true }));
  free.push(...slots.slice(flat.length));
  const front = mainSouth - FRONT / 2 + 0.1;
  if (lead) seats.set(lead.id, { x: mid - 3.1, z: front - 0.5, face: 0.4 });
  const room = { w: 5.9, d: 5.2, x: -width / 2 + 2.95, z: mainSouth - 2.6, door: [mainSouth - 2.2, mainSouth - 0.7] };
  // The user's desk leaves a way out along the front edge of the floor: test/route.test.mjs checks it
  const long = Math.min(6.6, baseDepth - WC - 1.6), px = width / 2 - WING / 2;
  const toilet = { w: WING, d: WC, x: px, z: northEdge + WC / 2, door: [px - 0.2, px + 1.2], stalls: [-0.37, 0.8, 1.97].map((dx) => px + dx) };
  const pantry = { w: WING, d: long, x: px, z: mainSouth - long / 2, door: [mainSouth - 2.6, mainSouth - 1.1] };
  const zone = width / 2 - WING - REC / 2;
  // PS5 corner moved to the east side of the boss room (the room is no longer used as a meeting spot there)
  const ps5 = { x: room.x + room.w / 2 + 2.1, z: room.z - 1.2 };
  const games = { snooker: { x: zone, z: northEdge + 3.4 }, cards: { x: zone, z: front - 1.6 }, football: { x: zone, z: front + 1.7 }, ps5 };
  // Front wing (south of mainSouth + 1.4 corridor): Canteen food court on the left-center, Kuli Mart convenience store on the right
  const cn = mainSouth + 1.4;
  const canteen = {
    x: -2.85, z: cn + 4.0, w: 19.0, d: 8.0, door: [-12.1, -9.5],
    stalls: [
      { id: "noodles", name: "NOODLES", sub: "Laksa · Mee Goreng", x: -7.8, color: "#c94538", apron: "#b8352b", hat: "toque" },
      { id: "rice", name: "RICE", sub: "Nasi Lemak · Chicken", x: -4.7, color: "#d98b26", apron: "#c47818", hat: "tudung" },
      { id: "drinks", name: "DRINKS", sub: "Teh Tarik · Milo Ais", x: -1.6, color: "#1f8587", apron: "#187073", hat: "cap" },
      { id: "bakery", name: "BAKERY", sub: "Croissant · Buns", x: 1.5, color: "#b3586b", apron: "#6e4332", hat: "baker" },
      { id: "coffee", name: "COFFEE", sub: "Kopi O · Latte", x: 4.6, color: "#215a43", apron: "#1c4d39", hat: "cap" },
    ],
    tables: [-8.4, -4.0, 0.4, 4.4].map((x) => ({ x, z: cn + 5.35 })),
  };
  const mart = {
    x: 12.65, z: cn + 4.0, w: 11.7, d: 8.0, door: [9.2, 11.4],
    checkout: { x: 8.2, z: cn + 5.45 },
    gondolas: [
      { x: 13.6, z: cn + 3.7, w: 3.2, d: 0.85, label: "CUP NOODLES" },
      { x: 13.6, z: cn + 6.1, w: 3.2, d: 0.85, label: "SNACKS & DAILY" },
    ],
  };
  // Fun: the gym takes the garden at the west end of the corridor; karaoke, mini golf and darts share the new row (three zones, 12.3 wide each)
  const fz0 = mainSouth + ANNEX, fz1 = fz0 + SOUTH, bay = width / 3;
  // Gym: beside the snooker table in the recreation strip (south of the table, same strip width as the games)
  const gz = northEdge + 5.4, gxm = zone;
  const fun = {
    gym: { x: gxm, z: gz + 3, w: REC - 0.4, d: 6,
      solid: [[gxm - 2.2, gz + 1.2, 0.9, 1.9], [gxm + 0.6, gz + 2.6, 1.3, 0.6], [gxm - 2.0, gz + 4.4, 1.1, 0.7], [gxm + 2.4, gz + 4.2, 0.4, 1.6]],
      spots: [{ x: gxm - 2.2, z: gz + 3.1, look: { x: gxm - 2.2, z: gz + 1.2 } }, { x: gxm + 0.6, z: gz + 3.6, look: { x: gxm + 0.6, z: gz + 2.6 } }, { x: gxm - 2.0, z: gz + 5.6, look: { x: gxm - 2.0, z: gz + 4.4 } }] },
    karaoke: { x: -bay, z: fz0 + SOUTH / 2, w: bay, d: SOUTH,
      solid: [[-bay / 2, fz0 + 3.5, 0.12, SOUTH], [-bay, fz1 - 0.6, 3, 0.5]],
      spots: [{ x: -bay - 1.3, z: fz0 + 3, look: { x: -bay, z: fz1 - 0.6 } }, { x: -bay + 1.3, z: fz0 + 3, look: { x: -bay, z: fz1 - 0.6 } }] },
    golf: { x: 0, z: fz0 + SOUTH / 2, w: bay, d: SOUTH, hole: { x: 3.2, z: fz0 + 1.4 },
      solid: [[-2.2, fz0 + 2.6, 1.6, 0.3], [2.6, fz0 + 4.6, 0.3, 1.8]],
      spots: [{ x: -3.6, z: fz1 - 1, look: { x: 3.2, z: fz0 + 1.4 } }, { x: 1.2, z: fz1 - 1, look: { x: 3.2, z: fz0 + 1.4 } }] },
    dart: { x: bay, z: fz0 + SOUTH / 2, w: bay, d: SOUTH,
      solid: [[bay, fz0 + 1.2, 4, 0.8]],
      spots: [{ x: bay - 1.8, z: fz0 + 4.6, look: { x: bay, z: fz1 - 0.1 } }, { x: bay + 1.8, z: fz0 + 4.6, look: { x: bay, z: fz1 - 0.1 } }] },
  };
  return { width, depth, baseDepth, mainSouth, mid, seats, free, tables, rugs, lead, front, room, toilet, pantry, games, canteen, mart, fun, you: { x: room.x - 1.6, z: room.z + 0.25, face: Math.PI / 2 }, meets: [{ x: mid + 4, z: front + 0.45, rx: 2.35, rz: 1.55 }, { x: mid - 2.6, z: front + 2.45, rx: 1, rz: 0.85 }] };
}
// Where people stand or sit in their free time. "sit" ones have a stool, sofa or toilet under them.
export function places({ toilet, pantry, games, canteen, mart, fun }) {
  const round = ({ x, z }, far) => [[0, -1], [0, 1], [-1, 0], [1, 0]].map(([dx, dz]) => ({ x: x + dx * far, z: z + dz * far, look: { x, z }, sit: true }));
  const back = toilet.z - toilet.d / 2, north = pantry.z - pantry.d / 2, table = pantryTable(pantry);
  const cn = canteen.z - canteen.d / 2, mn = mart.z - mart.d / 2;
  return {
    stalls: toilet.stalls.map((x) => ({ x, z: back + 0.6, look: { x, z: back + 9 }, sit: true })),
    sink: { x: toilet.x - 1.55, z: back + 2.05, look: { x: toilet.x - 9, z: back + 2.05 } },
    counter: [-1.55, -0.95, -0.35, 0.25].map((dx) => ({ x: pantry.x + dx, z: north + 1.45, look: { x: pantry.x + dx, z: north } })),
    pantry: round(table, 0.98), cards: round(games.cards, 0.98), gym: fun.gym.spots, karaoke: fun.karaoke.spots, golf: fun.golf.spots, dart: fun.dart.spots,
    snooker: [-1, 1].map((side) => ({ x: games.snooker.x + side * 2.4, z: games.snooker.z, look: games.snooker })),
    football: [-1, 1].map((side) => ({ x: games.football.x, z: games.football.z + side * 0.78, look: games.football })),
    ps5: [-0.44, 0.44].map((dx, seat) => ({ x: games.ps5.x + dx, z: games.ps5.z + 0.54, look: { x: games.ps5.x + dx, z: games.ps5.z - 1.05 }, sit: true, seat })),
    canteenOrder: canteen.stalls.map((s) => ({ x: s.x, z: cn + 2.45, look: { x: s.x, z: cn + 0.7 }, stall: s.id })),
    canteenSeat: canteen.tables.flatMap((t) => [-1, 1].map((side) => ({ x: t.x, z: t.z + side * 0.96, look: { x: t.x, z: t.z }, sit: true }))),
    martBrowse: [
      { x: 13.7, z: mn + 1.58, look: { x: 13.7, z: mn + 0.4 } },
      { x: 16.8, z: mn + 1.58, look: { x: 16.8, z: mn + 0.4 } },
      { x: 13.6, z: mn + 2.72, look: { x: 13.6, z: mn + 3.7 } },
      { x: 13.6, z: mn + 4.90, look: { x: 13.6, z: mn + 6.1 } },
    ],
    martCheckout: [
      { x: 9.45, z: mn + 4.95, look: { x: 7.35, z: mn + 4.95 } },
      { x: 9.45, z: mn + 5.95, look: { x: 7.35, z: mn + 5.95 } },
    ],
  };
}
// Where the boss stands to watch a group: next to it, never in the way of the furniture
export function lookouts({ pantry, games: { snooker, cards, football, ps5 }, canteen, mart }) {
  const table = pantryTable(pantry), near = (look, dx, dz) => ({ x: look.x + dx, z: look.z + dz, look });
  const cn = canteen.z - canteen.d / 2, mn = mart.z - mart.d / 2;
  return {
    snooker: near(snooker, 0, 1.75), cards: near(cards, -1.95, 0), football: near(football, -1.45, 0), ps5: near(ps5, 1.65, -0.2), pantry: near(table, -1.85, 0.2),
    canteen: { x: -10.4, z: cn + 3.4, look: { x: -4.0, z: cn + 5.35 } },
    mart: { x: 10.6, z: mn + 3.2, look: { x: 13.6, z: mn + 1.2 } },
  };
}
const pantryTable = ({ x, z, d }) => ({ x: x + 0.7, z: z - d / 2 + 3.55 });

// Everything on the floor that people walk around: walls, the open glass door, desks and other furniture. "slow" ones (chairs)
// only when there is no other way. build() draws the same things at the same places: change both together.
export function furniture(plan) {
  const { depth, mainSouth, seats, room, you, meets, toilet, pantry, games, canteen, mart } = plan;
  const solid = [], block = (x, z, bw, bd, face = 0, slow = false) => solid.push({ x, z, w: bw, d: bd, face, slow });
  const desk = ({ x, z, face }, wide, deep, ahead) => {
    block(x + ahead * Math.sin(face), z + ahead * Math.cos(face), wide, deep, face);
    block(x - 0.1 * Math.sin(face), z - 0.1 * Math.cos(face), 0.8, 0.9, face, true);
  };
  // Row tables: the lead keeps a desk of its own; every seat keeps its chair, used or empty
  const chairAt = (s) => block(s.x - 0.1 * Math.sin(s.face), s.z - 0.1 * Math.cos(s.face), 0.8, 0.9, s.face, true);
  for (const seat of seats.values()) if (seat.table) chairAt(seat); else desk(seat, 1.9, 0.98, 0.98);
  for (const t of plan.tables) block(t.x, t.z, t.w, t.d);
  for (const seat of plan.free) chairAt(seat);
  // The user's room: back glass, east glass with open door, south glass separating the decorative courtyard, desk, files, sofa
  const west = room.x - room.w / 2, east = room.x + room.w / 2, north = room.z - room.d / 2, south = room.z + room.d / 2, [doorFrom, doorTo] = room.door;
  block(room.x, north, room.w, 0.12);
  block(room.x, mainSouth + 0.12, room.w, 0.12);
  block(east, (north + doorFrom) / 2, 0.12, doorFrom - north); block(east, (doorTo + south) / 2, 0.12, south - doorTo);
  block(east - 0.7, doorTo + 0.02, 1.3, 0.05);
  desk(you, 2.7, 1, 0.95);
  block(west + 1.41, north + 0.45, 2, 0.7); block(east - 1.45, north + 0.72, 2.2, 1);
  // Decorative garden courtyard south of the boss's room (keeps agents on the main hallway/canteen side)
  for (const zone of [plan.fun.gym, plan.fun.karaoke, plan.fun.golf, plan.fun.dart]) for (const [x, z, bw, bd] of zone.solid) block(x, z, bw, bd);
  // Meeting corner: table, glass wall, whiteboard
  const { x: mx, z: mz } = meets[0], wallZ = mz - 2.55;
  block(mx, mz, 2.5, 1.1); block(mx, wallZ, 5.6, 0.1); block(mx - 0.4, wallZ + 0.35, 2.5, 0.3);
  // Printer, plants
  block(east + 0.62, north + 0.75, 0.8, 0.9);
  for (const [x, z] of plants(plan)) block(x, z, 0.5, 0.5);
  // Toilet: glass on the left and in front, its open door, the cubicle walls, the wash basins. The cubicle doors open for whoever comes.
  const tw = toilet.x - toilet.w / 2, te = tw + toilet.w, tn = toilet.z - toilet.d / 2, ts = tn + toilet.d, [inFrom, inTo] = toilet.door;
  block(tw, toilet.z, 0.12, toilet.d); block((tw + inFrom) / 2, ts, inFrom - tw, 0.12); block((inTo + te) / 2, ts, te - inTo, 0.12);
  block(inTo + 0.02, ts - 0.65, 0.05, 1.2);
  for (const x of [...toilet.stalls.map((s) => s - 0.585), toilet.stalls.at(-1) + 0.585]) block(x, tn + 0.8, 0.06, 1.6);
  for (const x of toilet.stalls) block(x, tn + 0.45, 0.5, 0.8, 0, true);
  block(tw + 0.33, tn + 2.05, 0.55, 1.9);
  // Pantry: glass at the back, on the left (with open door) and on the south edge, counter with fridge, water, table with stools
  const pw = pantry.x - pantry.w / 2, pn = pantry.z - pantry.d / 2, ps = pn + pantry.d, [upFrom, upTo] = pantry.door;
  block(pantry.x, pn, pantry.w, 0.12); block(pantry.x, mainSouth + 0.12, pantry.w, 0.12);
  block(pw, (pn + upFrom) / 2, 0.12, upFrom - pn); block(pw, (upTo + ps) / 2, 0.12, ps - upTo);
  block(pw + 0.65, upTo + 0.02, 1.2, 0.05);
  block(pantry.x, pn + 0.6, 4, 0.95); block(pantry.x + 2.15, pn + 2, 0.5, 0.5);
  // Games corner
  for (const { x, z } of [pantryTable(pantry), games.cards]) block(x, z, 1.1, 1.1);
  const { pantry: chairs, cards, canteenSeat } = places(plan);
  for (const { x, z } of [...chairs, ...cards, ...canteenSeat]) block(x, z, 0.44, 0.44, 0, true);
  block(games.snooker.x, games.snooker.z, TABLE.w, TABLE.d);
  block(games.football.x, games.football.z, 1.6, 0.86);
  // PS5 corner: TV cabinet solid; sofa backrest and armrests form a solid barrier, seat cushions are slow so players sit cleanly
  const { x: p5x, z: p5z } = games.ps5;
  block(p5x, p5z - 1.05, 1.94, 0.48);
  block(p5x, p5z + 1.02, 2.16, 0.26);
  block(p5x - 0.98, p5z + 0.72, 0.2, 0.78);
  block(p5x + 0.98, p5z + 0.72, 0.2, 0.78);
  block(p5x, p5z + 0.62, 1.76, 0.56, 0, true);
  // Canteen food court: west glass wall, stall bank + counters, tray return, dining tables, east partition wall
  const cn = canteen.z - canteen.d / 2, cw = canteen.x - canteen.w / 2, ce = canteen.x + canteen.w / 2;
  block(cw, canteen.z, 0.12, canteen.d);
  block(-1.4, cn + 0.9, 15.9, 1.8); // 5 food stalls + behind-counter staff strip
  block(cw + 0.58, cn + 4.4, 0.72, 1.1); // tray return station
  for (const t of canteen.tables) block(t.x, t.z, 1.5, 0.95);
  block(ce + 0.07, canteen.z, 0.16, canteen.d); // dividing wall between Canteen and Kuli Mart
  // Kuli Mart convenience store: north glass storefront with wide entrance, checkout counter + clerk area, chillers, gondolas, hot-water station
  const mn = mart.z - mart.d / 2, mw = mart.x - mart.w / 2, me = mart.x + mart.w / 2, [mFrom, mTo] = mart.door;
  block((mw + mFrom) / 2, mn, mFrom - mw, 0.12);
  block((mTo + me) / 2, mn, me - mTo, 0.12);
  block(7.71, mn + 5.45, 1.82, 3.3); // checkout counter + staff area behind it
  block(15.05, mn + 0.54, 6.5, 0.88); // cold-drinks chiller + open onigiri/bento chiller
  for (const g of mart.gondolas) block(g.x, g.z, g.w, g.d);
  block(18.0, mn + 2.7, 0.7, 1.0); // cup-noodle hot water & coffee station
  return solid;
}
const plants = ({ width: w, depth: d, mainSouth, mid, front, meets: [{ x: mx, z: mz }], pantry }) => [[mid + ACROSS / 2 + 0.2, -d / 2 + 0.8, 1.25], [mid - 0.2, front + 2.9, 0.85], [mx - 3.2, mz - 2.45, 1], [mx + 3.2, mz - 2.45, 1], [-w / 2 + 0.6, mainSouth - 0.6, 1],
  ...(pantry.d > 6.5 ? [[w / 2 - 0.6, pantry.z - pantry.d / 2 - 0.6, 1.1]] : [])];

// Finds a way around the "blocks". The result is a list of points that ends exactly at "to", or null when there is no way:
// never a line through a wall. route.place(point) gives the nearest place where someone can stand and walk to.
export function paths(width, depth, blocks) {
  const STEP = 0.3, EDGE = 0.28, TIGHT = 0.14, nx = Math.floor((width - 0.8) / STEP) + 1, nz = Math.floor((depth - 0.8) / STEP) + 1;
  const point = (c) => ({ x: -width / 2 + 0.4 + (c % nx) * STEP, z: -depth / 2 + 0.4 + Math.floor(c / nx) * STEP });
  const boxes = blocks.map(({ x, z, w, d, face = 0, slow = false }) => ({ x, z, w: w / 2, d: d / 2, c: Math.cos(face), s: Math.sin(face), slow }));
  const solid = boxes.filter((b) => !b.slow);
  // Does the line from a to b stay "edge" away from every box?
  const clear = (a, b, edge, list) => list.every((o) => {
    const ax = (a.x - o.x) * o.c - (a.z - o.z) * o.s, az = (a.x - o.x) * o.s + (a.z - o.z) * o.c;
    const bx = (b.x - o.x) * o.c - (b.z - o.z) * o.s, bz = (b.x - o.x) * o.s + (b.z - o.z) * o.c;
    let from = 0, to = 1;
    for (const [p, q, half] of [[ax, bx - ax, o.w + edge], [az, bz - az, o.d + edge]]) {
      if (Math.abs(q) < 1e-9) { if (Math.abs(p) >= half) return true; continue; }
      const one = (-half - p) / q, two = (half - p) / q;
      from = Math.max(from, Math.min(one, two)); to = Math.min(to, Math.max(one, two));
    }
    return from >= to;
  });
  const inside = (p) => Math.abs(p.x) <= width / 2 - 0.25 && Math.abs(p.z) <= depth / 2 - 0.25;
  const cost = Uint8Array.from({ length: nx * nz }, (_, c) => { const p = point(c); return !clear(p, p, EDGE, solid) ? 0 : clear(p, p, EDGE, boxes) ? 1 : 6; });
  function* around(c) {
    const i = c % nx, k = (c - i) / nx;
    for (let dk = -1; dk <= 1; dk++) for (let di = -1; di <= 1; di++) {
      const a = i + di, b = k + dk;
      if ((!di && !dk) || a < 0 || b < 0 || a >= nx || b >= nz || !cost[b * nx + a]) continue;
      if (di && dk && (!cost[k * nx + a] || !cost[b * nx + i])) continue; // no cutting of corners
      yield [b * nx + a, di && dk ? 1.414 : 1];
    }
  }
  // Which places belong together. The biggest area is the office itself; closed-off corners are not a place to go.
  const area = new Int32Array(nx * nz), sizes = [0];
  for (let c = 0; c < area.length; c++) if (cost[c] && !area[c]) {
    const list = [c]; area[c] = sizes.length;
    for (const now of list) for (const [next] of around(now)) if (!area[next]) { area[next] = sizes.length; list.push(next); }
    sizes.push(list.length);
  }
  const office = sizes.indexOf(Math.max(...sizes.slice(1)));
  // The grid places next to a point, without anything solid in between
  const near = (p) => {
    const list = [];
    if (inside(p)) for (let c = 0; c < cost.length; c++) if (cost[c]) { const q = point(c), far = Math.hypot(p.x - q.x, p.z - q.z); if (far < STEP * 2 && clear(p, q, TIGHT, solid)) list.push([c, far / STEP]); }
    return list;
  };
  const route = (from, to) => {
    const ends = new Map(near(to)), starts = near(from).filter(([c]) => [...ends.keys()].some((e) => area[e] === area[c]));
    if (!starts.length) return null;
    const far = new Float32Array(cost.length).fill(Infinity), via = new Int32Array(cost.length).fill(-1), edge = new Set(), done = new Uint8Array(cost.length);
    const guess = (c) => { const p = point(c); return Math.hypot(p.x - to.x, p.z - to.z) / STEP; };
    for (const [c, way] of starts) { far[c] = way * cost[c]; edge.add(c); }
    let end = -1, whole = Infinity;
    while (edge.size) {
      let now = -1, least = Infinity;
      for (const c of edge) { const total = far[c] + guess(c); if (total < least) { least = total; now = c; } }
      if (least >= whole) break;
      if (ends.has(now) && far[now] + ends.get(now) < whole) { whole = far[now] + ends.get(now); end = now; }
      edge.delete(now); done[now] = 1;
      for (const [next, long] of around(now)) {
        const total = far[now] + long * cost[next];
        if (!done[next] && total < far[next]) { far[next] = total; via[next] = now; edge.add(next); }
      }
    }
    if (end < 0) return null;
    const line = [{ x: to.x, z: to.z }];
    for (let c = end; c !== -1; c = via[c]) line.unshift(point(c));
    line.unshift({ x: from.x, z: from.z });
    // Straight lines instead of steps where nothing is in the way
    const way = [];
    for (let i = 0; i < line.length - 1;) {
      let j = line.length - 1;
      while (j > i + 1 && !clear(line[i], line[j], EDGE - 0.01, boxes)) j--;
      way.push(line[j]); i = j;
    }
    return way;
  };
  route.place = ({ x, z }) => {
    const p = { x, z };
    if (inside(p) && clear(p, p, EDGE - 0.03, solid) && near(p).some(([c]) => area[c] === office)) return p;
    let best = null, least = Infinity;
    for (let c = 0; c < cost.length; c++) if (cost[c] === 1 && area[c] === office) {
      const q = point(c), far = Math.hypot(x - q.x, z - q.z) + (clear(p, q, 0, solid) ? 0 : 100); // this side of the wall first
      if (far < least) { least = far; best = q; }
    }
    return best || p;
  };
  return route;
}

const FUN = { phone: "\u{1F4F1}", game: "\u{1F3AE}", cards: "\u{1F0CF}", football: "\u26BD", snooker: "\u{1F3B1}", ps5: "PS5", stretch: "\u{1F646}", yawn: "\u{1F971}", doze: "\u{1F4A4}", spin: "\u{1F300}", plant: "\u{1FAB4}", window: "\u{1F324}\uFE0F", water: "\u{1F4A7}", chat: "\u{1F4AC}", toilet: "\u{1F6BD}", pantry: "\u2615", canteen: "\u{1F35C}", mart: "\u{1F359}", gym: "\u{1F4AA}", karaoke: "\u{1F3A4}", golf: "\u26F3", dart: "\u{1F3AF}" };
const GLYPHS = ["</>", "{ }", "✓", "Aa"];
function glyph(kind) {
  return shape(`glyph ${kind}`, () => picture(128, 96, (pen) => {
    const fun = FUN[kind], talk = kind === "talk" || fun;
    pen.fillStyle = talk ? "#ffffff" : "#205c3c";
    pen.beginPath(); pen.roundRect(6, 8, 116, 64, talk ? 30 : 18); pen.fill();
    if (talk) { pen.beginPath(); pen.moveTo(34, 64); pen.lineTo(30, 92); pen.lineTo(62, 68); pen.fill(); }
    pen.fillStyle = kind === "ps5" ? "#1d5fd6" : talk ? "#26332f" : "#ffffff";
    if (kind === "ps5") { pen.font = "bold 32px 'Segoe UI', 'Segoe UI Emoji', sans-serif"; pen.textAlign = "center"; pen.textBaseline = "middle"; pen.fillText("\u{1F3AE} PS5", 64, 42); }
    else if (fun) { pen.font = "42px 'Segoe UI Emoji', 'Apple Color Emoji', 'Noto Color Emoji', sans-serif"; pen.textAlign = "center"; pen.textBaseline = "middle"; pen.fillText(fun, 64, 43); }
    else if (talk) for (const x of [38, 64, 90]) { pen.beginPath(); pen.arc(x, 40, 8, 0, 7); pen.fill(); }
    else { pen.font = "bold 40px Consolas, monospace"; pen.textAlign = "center"; pen.textBaseline = "middle"; pen.fillText(kind, 64, 42); }
  }));
}
function sprite(parent, kind, size) {
  const s = live(new THREE.Sprite(new THREE.SpriteMaterial({ map: glyph(kind), transparent: true, depthWrite: false })));
  s.scale.set(size, size * 0.75, 1); s.visible = false;
  parent.add(s);
  return s;
}

export function createOffice(stage, { onPick, teamOf, teamColour, teamOrder, safeInsets }) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "low-power" });
  // Light mode (set from the header button): no shadows, which is the heaviest drawing work.
  let lightMode = false;
  try { lightMode = JSON.parse(localStorage.getItem("office-light")) === true; } catch { /* default: shadows on */ }
  renderer.shadowMap.enabled = !lightMode;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const canvas = renderer.domElement;
  canvas.setAttribute("aria-hidden", "true");
  const labels = document.createElement("div");
  labels.className = "labels";
  stage.replaceChildren(canvas, labels);

  const DEFAULT_POS = new THREE.Vector3(30, 27, 30);
  const DEFAULT_TARGET = new THREE.Vector3(0, 0.6, 0);
  const DEFAULT_ZOOM = 1, FOCUS_ZOOM = 2.5, GLIDE_MS = 550;
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 120);
  camera.position.copy(DEFAULT_POS);
  const controls = new OrbitControls(camera, canvas);
  Object.assign(controls, { enableDamping: false, zoomToCursor: true, minAzimuthAngle: 0.25, maxAzimuthAngle: 1.32, minPolarAngle: 0.6, maxPolarAngle: 1.25, minZoom: 0.8, maxZoom: 5 });

  // Floating info card that follows the clicked agent (name, status, and real task text from doingOf()).
  const card = document.createElement("div");
  card.className = "agent-card";
  card.hidden = true;
  card.setAttribute("aria-live", "polite");
  const cardHead = document.createElement("div");
  cardHead.className = "agent-card-head";
  const cardDot = document.createElement("i");
  const cardName = document.createElement("b");
  const cardStatus = document.createElement("span");
  cardHead.append(cardDot, cardName, cardStatus);
  const cardDoing = document.createElement("p");
  card.append(cardHead, cardDoing);
  let selectedId = null, cardDirty = false, savedView = null, glide = null;
  const sun = new THREE.DirectionalLight("#fff4e2", 1.8);
  sun.position.set(9, 17, 12);
  sun.castShadow = !lightMode;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.normalBias = 0.04;
  Object.assign(sun.shadow.camera, { left: -24, right: 24, top: 24, bottom: -24, near: 1, far: 70 });
  scene.add(new THREE.HemisphereLight("#ffffff", "#d9d3c8", 2.1), sun);

  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  const glass = new THREE.MeshBasicMaterial({ color: "#b5dfec" }), city = new THREE.MeshBasicMaterial({ color: "#8fb9c9" });
  const clearGlass = new THREE.MeshLambertMaterial({ color: "#bfe0e2", transparent: true, opacity: 0.3, depthWrite: false });
  let taskWall = null;
  let room = null, key = "", desks = new Map(), you = null, flights = [], span = 20, route = null, meets = [], board = null, boardText = "", skyName = "day", windowViews = [];
  let spots = null, posts = null, stalls = [], football = null, ps5 = null, nextPlay = 0, matches = [];
  let snooker = null, score = null, scoreText = "", nextWander = 0, nextBoss = 0;
  let staffNpc = [], nextCanteen = 0, nextMart = 0, roomCenters = {};
  // EVERY is the average. Each time is rolled anew, and kept so that a page refresh does not start the wait again.
  const later = (name) => Date.now() + EVERY[name] * 60000 * (0.5 + Math.random());
  const read = (name) => { try { return JSON.parse(localStorage.getItem(name)) || {}; } catch { return {}; } };
  const write = (name, value) => { try { localStorage.setItem(name, JSON.stringify(value)); } catch { /* private window */ } };
  const stored = read("office-next"), wins = read("office-snooker");
  const next = Object.fromEntries(Object.keys(EVERY).map((name) => [name, stored[name] > 0 && stored[name] < Date.now() + EVERY[name] * 90000 ? stored[name] : later(name)]));
  const due = (name) => Date.now() >= next[name], done = (name) => { next[name] = later(name); write("office-next", next); };
  write("office-next", next);

  // Frees the graphics memory of everything inside. Shared shapes load again by themselves when they are used next.
  function free(part) {
    part.traverse(({ geometry, material }) => { geometry?.dispose(); material?.map?.dispose(); material?.dispose(); });
  }
  function drawBoard(counts) {
    const text = JSON.stringify(counts);
    if (!board || text === boardText) return;
    boardText = text;
    const pen = board.map.image.getContext("2d");
    pen.fillStyle = "#15262b"; pen.fillRect(0, 0, 512, 256);
    pen.fillStyle = "#ffffff"; pen.font = "600 34px 'Segoe UI', sans-serif"; pen.textAlign = "left"; pen.fillText("Office now", 28, 52);
    counts.forEach(([label, count, color], i) => {
      pen.textAlign = "center"; pen.fillStyle = color; pen.font = "bold 92px 'Segoe UI', sans-serif"; pen.fillText(count, 98 + i * 158, 162);
      pen.fillStyle = "#cfdcdc"; pen.font = "28px 'Segoe UI', sans-serif"; pen.fillText(label, 98 + i * 158, 212);
    });
    board.map.needsUpdate = true;
  }
  function build(agents, leadId) {
    if (room) { free(room); scene.remove(room); labels.replaceChildren(); for (const f of flights) scene.remove(f.mesh); flights = []; }
    labels.append(card);
    card.hidden = true; savedView = null; glide = null;
    desks = new Map(); boardText = ""; scoreText = ""; windowViews = []; staffNpc = []; roomCenters = {};
    room = group(scene);
    const plan = layout(agents, leadId, teamOf, teamOrder), { width: w, depth: d, mid } = plan, main = w - WING; // what stands on the floor is also in furniture()
    // Floor: wood, with office carpet under the teams
    put(room, box(w + 0.6, 0.5, d + 0.6, 0.12), "#e4e0d8", 0, -0.27, 0);
    const wood = picture(256, 256, (pen) => {
      for (let i = 0; i < 8; i++) {
        pen.fillStyle = ["#d9c4a5", "#d2bb9a", "#d6c09f", "#cfb795"][i % 4]; pen.fillRect(0, i * 32, 256, 32);
        pen.fillStyle = "#bfa684"; pen.fillRect(0, i * 32 + 31, 256, 1); pen.fillRect((i * 97) % 256, i * 32, 1.5, 32);
      }
    });
    wood.wrapS = wood.wrapT = THREE.RepeatWrapping; wood.repeat.set(w / 5, d / 5);
    put(room, new THREE.PlaneGeometry(w, d), new THREE.MeshLambertMaterial({ map: wood }), 0, 0, 0, false).rotation.x = -Math.PI / 2;
    const carpet = picture(128, 128, (pen) => {
      for (const [x, y] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        pen.fillStyle = (x + y) % 2 ? "#aab3b5" : "#b4bcbd"; pen.fillRect(x * 64, y * 64, 64, 64);
        pen.fillStyle = "#9fa9ab"; for (let i = 0; i < 8; i++) (x + y) % 2 ? pen.fillRect(x * 64 + i * 8, y * 64, 1, 64) : pen.fillRect(x * 64, y * 64 + i * 8, 64, 1);
      }
    });
    const cd = plan.baseDepth - FRONT + 0.2;
    carpet.wrapS = carpet.wrapT = THREE.RepeatWrapping; carpet.repeat.set(main / 2, cd / 2);
    put(room, new THREE.PlaneGeometry(main, cd), new THREE.MeshLambertMaterial({ map: carpet }), mid, 0.012, -d / 2 + cd / 2, false).rotation.x = -Math.PI / 2;
    for (const r of plan.rugs) put(room, box(r.w, 0.03, r.d, 0.01), `#${new THREE.Color(teamColour(r.name)).lerp(new THREE.Color("#c9cfcf"), 0.68).getHexString()}`, r.x, 0.02, r.z, false);

    // Two walls with windows, a brand sign, a live board, a door and air conditioners
    const tall = 3.9;
    put(room, box(w + 0.6, tall, 0.3, 0.06), "#f4f3ef", 0, tall / 2, -d / 2 - 0.15);
    put(room, box(0.3, tall, d + 0.6, 0.06), "#e9e9e4", -w / 2 - 0.15, tall / 2, 0);
    put(room, box(w, 0.2, 0.06, 0.02), "#7d868a", 0, 0.1, -d / 2 + 0.03, false);
    put(room, box(0.06, 0.2, d, 0.02), "#7d868a", -w / 2 + 0.03, 0.1, 0, false);
    const onWall = (left, along, y) => { const g = group(room, left ? -w / 2 : mid + along, y, left ? along : -d / 2); g.rotation.y = left ? Math.PI / 2 : 0; return g; };
    const windowAt = (left, along, wide, variant = "klcc") => {
      const g = onWall(left, along, 2.25), frame = "#4a5459";
      put(g, box(wide, 1.9, 0.1, 0.03), frame, 0, 0, 0.03, false);
      const map = picture(512, 280, () => {});
      drawWindowView(map.image, skyName, variant);
      map.needsUpdate = true;
      windowViews.push({ map, variant });
      put(g, new THREE.PlaneGeometry(wide - 0.14, 1.76), new THREE.MeshBasicMaterial({ map }), 0, 0, 0.088, false);
      for (const x of [-wide * 0.32, wide * 0.32]) put(g, box(0.04, 1.76, 0.06, 0.01), frame, x, 0, 0.095, false);
      put(g, box(wide + 0.1, 0.3, 0.14, 0.03), "#fbfaf6", 0, 0.92, 0.1, false); // a rolled-up blind
      put(g, box(wide + 0.1, 0.07, 0.26, 0.02), "#fbfaf6", 0, -0.98, 0.12, false);
    };
    const cooler = (left, along) => { const g = onWall(left, along, 3.52); put(g, box(1.3, 0.4, 0.34, 0.08), "#ffffff", 0, 0, 0.18); put(g, box(1.1, 0.05, 0.04, 0.01), "#8d979b", 0, -0.13, 0.35, false); };
    const part = main / 6;
    const backViews = { 0: "kinabalu", 1: "penang", 4: "putrajaya" };
    const mount = onWall(false, -main / 2 + part * 0.5, 2.27);
    put(mount, box(4.08, 2.46, 0.1, 0.04), "#253c3d", 0, 0, 0.06);
    const map = picture(1200, 720, () => {});
    taskWall = live(put(mount, new THREE.PlaneGeometry(4, 2.4), new THREE.MeshBasicMaterial({ map }), 0, 0, 0.12, false));
    window.dispatchEvent(new CustomEvent("office:wall", { detail: map }));
    for (const i of [1, 4]) windowAt(false, -main / 2 + part * (i + 0.5), 3.4, backViews[i]);
    cooler(false, -main / 2 + part); cooler(false, main / 2 - part);
    const tv = onWall(false, -part / 2, 2.4);
    put(tv, box(3.3, 1.75, 0.1, 0.04), "#1a1f22", 0, 0, 0.06);
    board = new THREE.MeshBasicMaterial({ map: picture(512, 256, () => {}) });
    put(tv, new THREE.PlaneGeometry(3.12, 1.56), board, 0, 0, 0.12, false);
    const wall = onWall(false, plan.games.snooker.x - mid, 2.3);
    put(wall, box(3.7, 1.95, 0.1, 0.04), "#6d4029", 0, 0, 0.06);
    score = new THREE.MeshBasicMaterial({ map: picture(512, 264, () => {}) });
    put(wall, new THREE.PlaneGeometry(3.52, 1.8), score, 0, 0, 0.12, false);
    const sign = onWall(false, part / 2, 2.4);
    put(sign, box(3.5, 1.75, 0.08, 0.03), "#08171c", 0, 0, 0.05);
    put(sign, new THREE.PlaneGeometry(3.4, 1.7), signFace(), 0, 0, 0.1, false); // the lamp-tube logo, lit by itself
    windowAt(true, -d / 2 + 2.6, 3.2, "melaka"); if (plan.baseDepth > 14) windowAt(true, -d / 2 + 6.6, 3.2, "cameron"); cooler(true, -d / 2 + 4.6);
    windowAt(true, plan.room.z + 0.5, 3.2, "klcc"); // KLCC hero view in the boss's room
    const door = onWall(true, plan.room.z - plan.room.d / 2 - 1, 0);
    put(door, box(1.5, 2.75, 0.1, 0.03), "#4a5459", 0, 1.37, 0.03, false); put(door, box(1.3, 2.62, 0.1, 0.02), "#b98d62", 0, 1.32, 0.05, false);
    put(door, box(0.3, 1.5, 0.04, 0.01), glass, -0.3, 1.7, 0.1, false); put(door, box(0.06, 0.3, 0.08, 0.02), "#d5d9da", 0.5, 1.25, 0.13, false);
    put(door, box(0.8, 0.26, 0.08, 0.02), paint("#2f9e5b", 0.5), 0, 3.05, 0.06, false);

    // Shared row tables, one per row of 8 seats, and chairs on the seats nobody has yet
    for (const t of plan.tables) {
      put(room, box(t.w, 0.08, t.d, 0.025), "#e7e2d8", t.x, 1.03, t.z);
      for (const dx of [-t.w / 2 + 0.15, t.w / 2 - 0.15]) for (const lz of [-t.d / 2 + 0.15, t.d / 2 - 0.15]) put(room, tube(0.05, 0.05, 0.98, 10), "#4a5157", t.x + dx, 0.5, t.z + lz);
    }
    // Empty seats: the chair turns to its table like the others
    for (const s of plan.free) { const fc = group(room, s.x, 0, s.z); fc.rotation.y = s.face; chair(fc, "#4a5157"); }

    agents.forEach((agent, index) => {
      const seat = plan.seats.get(agent.id), color = teamColour(teamOf(agent.name)), isLead = agent === plan.lead;
      const g = group(room, seat.x, 0, seat.z);
      g.rotation.y = seat.face;
      if (isLead) { put(g, tube(2.2, 2.2, 0.03, 48), "#e6c066", 0, 0.02, 0.4, false); put(g, tube(2.08, 2.08, 0.04, 48), "#f5ead0", 0, 0.02, 0.4, false); }
      const seatChair = chair(g, isLead ? "#6d4a2f" : "#4a5157");
      const body = person(room, { shirt: color, index });
      body.g.position.set(seat.x, 0, seat.z); body.g.rotation.y = seat.face;
      // Desk with metal legs, drawers, a screen in the team's colour, laptop, bottle, papers and status lamp
      // A row table draws the top and legs for its seats; only the lead keeps a desk of its own
      if (!seat.table) put(g, box(1.9, 0.08, 0.9, 0.025), isLead ? "#a87448" : "#f6f4ef", 0, 1.03, 0.95);
      if (!seat.table) for (const x of [-0.88, 0.88]) { put(g, box(0.06, 0.98, 0.06, 0.01), "#4a5157", x, 0.5, 0.6); put(g, box(0.06, 0.98, 0.06, 0.01), "#4a5157", x, 0.5, 1.3); put(g, box(0.06, 0.05, 0.76, 0.01), "#4a5157", x, 0.05, 0.95); }
      put(g, box(0.4, 0.66, 0.6, 0.03), "#d5d9da", 0.6, 0.36, 0.98);
      for (const y of [0.2, 0.42, 0.6]) put(g, box(0.14, 0.03, 0.03, 0.01), "#6f787c", 0.6, y, 1.29, false);
      put(g, box(1.86, 0.62, 0.05, 0.02), `#${new THREE.Color(color).lerp(new THREE.Color("#8b9498"), 0.35).getHexString()}`, 0, 0.92, 1.43);
      put(g, box(0.74, 0.03, 0.46, 0.014), "#aeb5b8", 0, 1.085, 0.86);
      const lid = group(g, 0, 1.09, 1.1); lid.rotation.x = 0.32;
      put(lid, box(0.74, 0.44, 0.03, 0.014), "#aeb5b8", 0, 0.22, 0);
      const screen = new THREE.MeshBasicMaterial({ color: "#3b4446" }), logo = new THREE.MeshBasicMaterial({ color: "#8f989b" });
      put(lid, box(0.66, 0.37, 0.01, 0.004), screen, 0, 0.22, -0.02, false);
      put(lid, tube(0.06, 0.06, 0.012, 16), logo, 0, 0.23, 0.018, false).rotation.x = Math.PI / 2;
      const cup = live(bottle(g, ...REST, index % 2 ? "chocolate" : "latte"));
      const lamp = new THREE.MeshBasicMaterial({ color: LAMP.free });
      put(g, tube(0.08, 0.1, 0.05), "#4a5157", 0.8, 1.095, 1.22); put(g, tube(0.018, 0.018, 0.22, 6), "#4a5157", 0.8, 1.2, 1.22, false);
      put(g, ball(0.09, 14, 10), lamp, 0.8, 1.36, 1.22, false);
      const pile = live(group(g, 0.6, 1.07, 0.78));
      for (let i = 0; i < 4; i++) put(pile, box(0.3, 0.02, 0.38, 0.005), i % 2 ? "#ffffff" : "#e9edf0", (i % 2) * 0.02, 0.012 + i * 0.024, 0, i === 3).rotation.y = (i - 1.5) * 0.07;
      bake(pile);
      if (index % 3 === 0) { put(g, tube(0.07, 0.055, 0.1, 12), "#f4f1ea", -0.76, 1.12, 1.18); put(g, ball(0.1, 8, 6), "#5f9e6e", -0.76, 1.24, 1.18); }
      if (index % 3 === 1) { put(g, box(0.2, 0.24, 0.03, 0.01), "#a87448", -0.72, 1.19, 1.24).rotation.x = -0.15; put(g, box(0.15, 0.19, 0.03, 0.005), "#f2c9a0", -0.72, 1.19, 1.225, false).rotation.x = -0.15; }
      if (index % 3 === 2) for (let i = 0; i < 3; i++) put(g, box(0.05 + (i % 2) * 0.02, 0.26, 0.2, 0.01), ["#6f8fb8", "#d9806a", "#e7c15f"][i], -0.82 + i * 0.075, 1.2, 1.2);
      put(g, tube(0.15, 0.12, 0.32, 12), "#5c666b", -1.12, 0.16, 1.05); // bin
      const target = live(put(g, shape("hit", () => new THREE.BoxGeometry(2.2, 2.6, 2)), new THREE.MeshBasicMaterial({ visible: false }), 0, 1.2, 0.4, false));
      target.receiveShadow = false;
      target.userData.id = agent.id;
      const personTarget = live(put(body.g, shape("personHit", () => new THREE.BoxGeometry(1.1, 2.2, 1.1)), new THREE.MeshBasicMaterial({ visible: false }), 0, 1.15, 0, false));
      personTarget.receiveShadow = false;
      personTarget.userData.id = agent.id;

      // Things in the hands, shown only when they are used
      const doc = live(group(body.body, 0, 0.42, 0.44)); doc.rotation.x = -0.9; doc.visible = false;
      put(doc, box(0.36, 0.46, 0.02, 0.008), "#ffffff"); put(doc, box(0.38, 0.1, 0.025, 0.008), color, 0, 0.19, 0, false);
      const phone = live(put(body.left.elbow, box(0.08, 0.05, 0.24, 0.02), "#22262a", 0, -0.33, 0, false)); phone.visible = false;
      const gadget = live(group(body.body, 0, 0.42, 0.4)); gadget.rotation.x = 1.15; gadget.visible = false;
      put(gadget, box(0.15, 0.27, 0.025, 0.01), "#22262a", 0, 0, 0, false); put(gadget, box(0.125, 0.23, 0.01, 0.004), paint("#8fd8ff", 0.8), 0, 0, -0.014, false);
      const fan = live(group(body.body, -0.06, 0.52, 0.42)); fan.visible = false; // playing cards in the hand
      for (let i = 0; i < 5; i++) { const card = group(fan, 0, -0.1, i * 0.006); card.rotation.z = (2 - i) * 0.24; put(card, box(0.12, 0.2, 0.005, 0.002), i % 2 ? "#ffffff" : "#c8323c", 0, 0.14, 0, false); }
      bake(fan);
      const mug = live(group(body.body)); mug.visible = false;
      put(mug, tube(0.075, 0.06, 0.15, 14), ["#d9694a", "#e7c15f", "#5b78c9", "#f4f1ea"][index % 4]); put(mug, tube(0.062, 0.062, 0.01, 12), "#4a2c1b", 0, 0.072, 0, false); bake(mug);
      const pad = live(controller(body.body, index % 2 ? "#ff5e4d" : "#33a8ff")); pad.visible = false;
      const mood = sprite(room, "phone", 0.7);
      const notes = [0, 1, 2].map((i) => sprite(g, GLYPHS[(index + i) % GLYPHS.length], 0.52)), talk = sprite(room, "talk", 0.8);

      const label = document.createElement("button");
      label.type = "button";
      label.className = `tag${isLead ? " lead" : ""}`;
      label.style.setProperty("--team", color);
      const dot = document.createElement("i"), name = document.createElement("b"), status = document.createElement("span");
      // Small screens drop the team part of the name. The colour already shows the team.
      const cut = agent.name.indexOf("-") + 1, prefix = document.createElement("em");
      prefix.textContent = agent.name.slice(0, cut);
      // Two agents can share a short name (OpenCode-Deepseek, Zer-Deepseek): those keep the first part.
      prefix.className = agents.some((a) => a !== agent && a.name.slice(a.name.indexOf("-") + 1) === agent.name.slice(cut)) ? "keep" : "";
      name.append(prefix, agent.name.slice(cut));
      label.append(dot, name, status);
      label.ariaLabel = agent.name;
      label.onclick = () => onPick(agent.id);
      const bubble = document.createElement("div");
      bubble.className = "bubble"; bubble.hidden = true;
      labels.append(label, bubble);
      const hash = [...agent.name].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7);
      const cue = stick(room);
      desks.set(agent.id, {
        name: agent.name, color, cue, pace: 0.8 + (hash % 9) * 0.05, habit: ["phone", "game", "doze", "stretch", "spin", "yawn"][hash % 6], hobby: ["plant", "window", "water", "chat"][(hash >>> 3) % 4],
        id: agent.id, g, body, cup, screen, logo, lamp, target, personTarget, label, status, bubble, doc, phone, notes, talk, pile, chair: seatChair, state: "free", phase: index * 1.7, bubbleUntil: 0,
        seat, at: { x: seat.x, z: seat.z }, face: seat.face, stand: 0, stride: 0, speed: 0, trips: [], meet: null, goal: seat, path: null, act: 0, gadget, fan, mug, pad, mood, life: null, idle: null, idleUntil: performance.now() + 2000 + Math.random() * 9000, top: new THREE.Vector3(seat.x, 2.45, seat.z), baseStatus: "Free",
      });
    });

    // The user's own room in the front corner: glass walls, a big desk, files and a sofa for guests
    const { x: bx, z: bz, w: bw, d: bd } = plan.room, east = bx + bw / 2, north = bz - bd / 2, south = bz + bd / 2, HIGH = 2.5;
    put(room, box(bw, 0.03, bd, 0.01), "#46575c", bx, 0.02, bz, false);
    put(room, box(3.7, 0.03, 3.1, 0.01), "#b9654a", bx - 0.5, 0.04, bz + 0.3, false); put(room, box(3.45, 0.03, 2.85, 0.01), "#d8a083", bx - 0.5, 0.045, bz + 0.3, false);
    const pane = (x, z, long, across) => {
      const g = group(room, x, 0, z); g.rotation.y = across ? 0 : Math.PI / 2;
      for (const y of [0.05, HIGH]) put(g, box(long, 0.08, 0.08, 0.01), "#2c3a3d", 0, y, 0);
      const parts = Math.max(1, Math.round(long / 1.5));
      for (let i = 0; i <= parts; i++) put(g, box(0.07, HIGH, 0.07, 0.01), "#2c3a3d", -long / 2 + (i * long) / parts, HIGH / 2, 0);
      put(g, box(long, HIGH - 0.1, 0.03, 0.005), clearGlass, 0, HIGH / 2, 0, false);
    };
    const [doorFrom, doorTo] = plan.room.door;
    pane(bx, north, bw, true); pane(bx, plan.mainSouth + 0.12, bw, true); pane(east, (north + doorFrom) / 2, doorFrom - north, false); pane(east, (doorTo + south) / 2, south - doorTo, false);
    put(room, box(0.1, 0.42, doorTo - doorFrom + 0.1, 0.02), "#214e4a", east, HIGH + 0.17, (doorFrom + doorTo) / 2);
    const plate = put(room, new THREE.PlaneGeometry(1.5, 0.36), new THREE.MeshLambertMaterial({ map: picture(384, 92, (pen) => {
      pen.fillStyle = "#214e4a"; pen.fillRect(0, 0, 384, 92); pen.textAlign = "center"; pen.fillStyle = "#ffd479"; pen.font = "bold 66px Bahnschrift, 'Segoe UI', sans-serif"; pen.fillText("BOSS", 192, 70);
    }) }), east + 0.06, HIGH + 0.17, (doorFrom + doorTo) / 2, false);
    plate.rotation.y = Math.PI / 2;
    // The glass door stands open, inside the room
    put(room, box(1.3, HIGH - 0.2, 0.05, 0.01), clearGlass, east - 0.7, HIGH / 2, doorTo + 0.02, false); put(room, box(0.06, 0.4, 0.12, 0.02), "#d5d9da", east - 1.2, 1.15, doorTo + 0.02, false);

    const spot = group(room, plan.you.x, 0, plan.you.z);
    spot.rotation.y = plan.you.face;
    const throne = chair(spot, "#5a2f22");
    put(throne, box(0.8, 0.5, 0.13, 0.06), "#5a2f22", 0, 1.3, -0.43); // a high back
    put(spot, box(2.7, 0.1, 1, 0.03), "#6d4029", 0, 1.02, 0.95); put(spot, box(2.5, 0.86, 0.06, 0.02), "#7d4b31", 0, 0.52, 1.36);
    for (const side of [-1, 1]) { put(spot, box(0.5, 0.94, 0.86, 0.03), "#5c3522", side * 1.06, 0.5, 0.95); put(spot, box(0.16, 0.03, 0.03, 0.01), "#e0b85c", side * 1.06, 0.75, 0.5, false); }
    put(spot, box(2.1, 0.04, 0.02, 0.005), "#e0b85c", 0, 0.86, 1.4, false);
    put(spot, box(0.78, 0.03, 0.48, 0.014), "#3a4145", 0, 1.085, 0.86);
    const cover = group(spot, 0, 1.09, 1.1); cover.rotation.x = 0.32; put(cover, box(0.78, 0.46, 0.03, 0.014), "#3a4145", 0, 0.23, 0); put(cover, box(0.7, 0.39, 0.01, 0.004), new THREE.MeshBasicMaterial({ color: "#bff3e4" }), 0, 0.23, -0.02, false);
    put(spot, box(0.36, 0.05, 0.44, 0.01), "#33393d", 0.92, 1.1, 0.95); put(spot, box(0.3, 0.02, 0.38, 0.005), "#ffffff", 0.92, 1.135, 0.95, false); // the tray where agents leave their results
    put(spot, tube(0.13, 0.15, 0.04), "#e0b85c", -1.05, 1.09, 1.1); put(spot, tube(0.02, 0.02, 0.42, 8), "#e0b85c", -1.05, 1.3, 1.1); put(spot, tube(0.1, 0.2, 0.2), paint("#f5d58c", 0.35), -1.05, 1.56, 1.1, false);
    const me = person(room, { shirt: "#1e2c40", index: 7, trousers: "#192434", boss: true });
    const drink = live(bottle(spot, ...REST, "latte"));
    // Boss's Nanostix dock + pod vape + wispy vapor puff pool
    put(spot, tube(0.052, 0.058, 0.016, 16), "#1b2026", VAPE_REST[0], VAPE_REST[1] + 0.008, VAPE_REST[2], false);
    const vape = live(nanostix(spot, ...VAPE_REST));
    const puffTex = picture(64, 64, (pen) => {
      const grad = pen.createRadialGradient(32, 32, 3, 32, 32, 30);
      grad.addColorStop(0, "rgba(255,255,255,0.92)");
      grad.addColorStop(0.5, "rgba(235,244,248,0.52)");
      grad.addColorStop(1, "rgba(235,244,248,0)");
      pen.fillStyle = grad; pen.fillRect(0, 0, 64, 64);
    });
    const puffs = Array.from({ length: 8 }, () => {
      const p = live(new THREE.Sprite(new THREE.SpriteMaterial({ map: puffTex, transparent: true, depthWrite: false, opacity: 0 })));
      p.visible = false; spot.add(p); return p;
    });
    const face = plan.you.face;
    const myCue = stick(room), myMug = live(group(me.body)), myTalk = sprite(room, "talk", 0.8), myPad = live(controller(me.body, "#ff5e4d"));
    put(myMug, tube(0.075, 0.06, 0.15, 14), "#e0b85c"); myMug.visible = false; myTalk.visible = false; myPad.visible = false;

    // Along its back glass: files, then the sofa
    for (let i = 0; i < 3; i++) {
      const x = bx - bw / 2 + 0.75 + i * 0.66;
      put(room, box(0.62, 1.3, 0.6, 0.03), "#aeb8bb", x, 0.65, north + 0.45);
      for (let k = 0; k < 3; k++) { put(room, box(0.54, 0.36, 0.02, 0.005), "#c3cbce", x, 0.26 + k * 0.41, north + 0.76, false); put(room, box(0.18, 0.03, 0.03, 0.005), "#5c666b", x, 0.34 + k * 0.41, north + 0.78, false); }
    }
    ["#6f8fb8", "#d9806a", "#e7c15f", "#7fb08a", "#6f8fb8"].forEach((c, i) => put(room, box(0.1, 0.36, 0.34, 0.01), c, bx - bw / 2 + 0.6 + i * 0.12, 1.48, north + 0.45));
    put(room, tube(0.07, 0.1, 0.1), "#6d4029", bx - bw / 2 + 1.8, 1.35, north + 0.45); put(room, tube(0.14, 0.05, 0.24), "#e0b85c", bx - bw / 2 + 1.8, 1.52, north + 0.45); // a trophy
    const sofa = group(room, east - 1.45, 0, north + 0.72);
    put(sofa, box(2, 0.42, 0.85, 0.14), "#2f6d67", 0, 0.28, 0); put(sofa, box(2, 0.9, 0.28, 0.13), "#2f6d67", 0, 0.65, -0.38);
    for (const side of [-1, 1]) { put(sofa, box(0.24, 0.6, 0.9, 0.11), "#27605a", side * 1.02, 0.42, 0); put(sofa, box(0.4, 0.36, 0.14, 0.06), "#f2c57c", side * 0.55, 0.66, -0.16).rotation.x = -0.25; }

    const youTag = document.createElement("span");
    youTag.className = "tag you"; youTag.textContent = "You, the boss";
    const youBubble = document.createElement("div");
    youBubble.className = "bubble"; youBubble.hidden = true;
    labels.append(youTag, youBubble);
    you = {
      id: "boss", name: "Boss", cue: myCue, mug: myMug, pad: myPad, talk: myTalk, state: "free", life: null, phase: 0, pace: 1,
      body: me, drink, vape, puffs, label: youTag, bubble: youBubble, bubbleUntil: 0, g: spot, chair: throne, seat: plan.you, at: { x: plan.you.x, z: plan.you.z }, face, stand: 0, stride: 0, speed: 0, trips: [], meet: null, goal: plan.you, path: null, act: 0,
      top: new THREE.Vector3(plan.you.x, 2.45, plan.you.z), seen: [],
    };

    // Meeting corner: a standing table, a whiteboard and a glass wall
    meets = plan.meets;
    const { x: mx, z: mz } = meets[0];
    put(room, box(5.6, 0.03, 4.7, 0.01), "#93a3a8", mx, 0.02, mz - 0.05, false);
    put(room, box(2.5, 0.09, 1.1, 0.04), "#a87448", mx, 1.32, mz);
    for (const side of [-1, 1]) { put(room, box(0.12, 1.26, 0.5, 0.03), "#4a5157", mx + side * 0.9, 0.66, mz); put(room, box(0.5, 0.05, 0.8, 0.02), "#4a5157", mx + side * 0.9, 0.05, mz); }
    put(room, box(0.6, 0.02, 0.42, 0.006), "#ffffff", mx - 0.5, 1.375, mz + 0.1, false).rotation.y = 0.3; put(room, box(0.5, 0.03, 0.34, 0.01), "#33414f", mx + 0.45, 1.38, mz - 0.1, false).rotation.y = -0.2;
    const wallZ = mz - 2.55;
    put(room, box(5.6, 0.07, 0.07, 0.01), "#4a5157", mx, 2.3, wallZ); put(room, box(5.6, 0.07, 0.07, 0.01), "#4a5157", mx, 0.05, wallZ);
    for (let i = 0; i < 5; i++) put(room, box(0.06, 2.3, 0.06, 0.01), "#4a5157", mx - 2.8 + i * 1.4, 1.17, wallZ);
    put(room, box(5.6, 2.2, 0.03, 0.005), clearGlass, mx, 1.17, wallZ, false);
    const easel = group(room, mx - 0.4, 0, wallZ + 0.35);
    put(easel, box(2.5, 1.35, 0.06, 0.02), "#d5d9da", 0, 1.65, 0);
    put(easel, new THREE.PlaneGeometry(2.36, 1.22), new THREE.MeshLambertMaterial({ map: picture(512, 264, (pen) => {
      pen.fillStyle = "#ffffff"; pen.fillRect(0, 0, 512, 264); pen.lineWidth = 6; pen.lineCap = "round"; pen.font = "bold 34px 'Segoe Print', 'Segoe UI', sans-serif"; pen.fillStyle = "#26332f"; pen.fillText("Plan", 30, 50);
      ["#d9773f", "#3f8f8a", "#5b78c9"].forEach((c, i) => { pen.strokeStyle = c; pen.strokeRect(34 + i * 160, 90, 110, 62); if (i < 2) { pen.beginPath(); pen.moveTo(150 + i * 160, 121); pen.lineTo(186 + i * 160, 121); pen.stroke(); } });
      pen.strokeStyle = "#98a4a4"; for (let i = 0; i < 3; i++) { pen.beginPath(); pen.moveTo(36, 190 + i * 24); pen.lineTo(300 - i * 50, 190 + i * 24); pen.stroke(); }
      pen.fillStyle = "#ffd75e"; pen.fillRect(390, 176, 60, 60); pen.fillStyle = "#f5a3b0"; pen.fillRect(430, 30, 52, 46);
    }) }), 0, 1.65, 0.035, false);
    for (const side of [-1, 1]) { put(easel, box(0.05, 1.7, 0.05, 0.01), "#4a5157", side * 1.1, 0.88, -0.05); put(easel, box(0.06, 0.05, 0.5, 0.02), "#4a5157", side * 1.1, 0.05, 0); }

    // A sign on a glass wall. "side" turns it to the right instead of to the front.
    const nameplate = (x, y, z, wide, text, side) => {
      const p = put(room, new THREE.PlaneGeometry(wide, 0.36), new THREE.MeshLambertMaterial({ map: picture(384, 92, (pen) => {
        pen.fillStyle = "#214e4a"; pen.fillRect(0, 0, 384, 92); pen.textAlign = "center"; pen.fillStyle = "#ffd479"; pen.font = "bold 60px Bahnschrift, 'Segoe UI', sans-serif"; pen.fillText(text, 192, 68);
      }) }), x, y, z, false);
      p.rotation.y = side ? Math.PI / 2 : 0;
    };
    const stool = (x, z, color) => { put(room, tube(0.22, 0.22, 0.08, 20), color, x, 0.45, z); put(room, tube(0.035, 0.035, 0.4, 8), "#4a5157", x, 0.22, z); put(room, tube(0.18, 0.2, 0.03, 16), "#4a5157", x, 0.03, z); };
    const roundTable = ({ x, z }, color) => { put(room, tube(0.62, 0.62, 0.06, 32), color, x, 0.93, z); put(room, tube(0.06, 0.06, 0.9, 10), "#4a5157", x, 0.46, z); put(room, tube(0.32, 0.36, 0.04, 20), "#4a5157", x, 0.04, z); };
    const at = places(plan), { toilet, pantry, games } = plan;

    // Pantry: glass room with a counter (fridge, coffee machine, bottles, fruit), water and a table
    const pw = pantry.x - WING / 2, pn = pantry.z - pantry.d / 2, ps = pn + pantry.d, [upFrom, upTo] = pantry.door;
    put(room, box(WING, 0.03, pantry.d, 0.01), "#efe3cf", pantry.x, 0.02, pantry.z, false);
    for (let i = 0; i < 5; i++) for (let k = i % 2; k < Math.floor(pantry.d); k += 2) put(room, box(1, 0.01, 1, 0.002), "#dcc7a4", pw + i + 0.5, 0.036, pn + k + 0.5, false);
    pane(pantry.x, pn, WING, true); pane(pantry.x, plan.mainSouth + 0.12, WING, true); pane(pw, (pn + upFrom) / 2, upFrom - pn, false); pane(pw, (upTo + ps) / 2, ps - upTo, false);
    put(room, box(0.1, 0.42, upTo - upFrom + 0.1, 0.02), "#214e4a", pw, HIGH + 0.17, (upFrom + upTo) / 2);
    nameplate(pw + 0.06, HIGH + 0.17, (upFrom + upTo) / 2, 1.5, "PANTRY", true);
    put(room, box(1.2, HIGH - 0.2, 0.05, 0.01), clearGlass, pw + 0.65, HIGH / 2, upTo + 0.02, false); put(room, box(0.06, 0.4, 0.12, 0.02), "#d5d9da", pw + 1.15, 1.15, upTo + 0.02, false);
    const bar = group(room, pantry.x - 0.5, 0, pn + 0.6); bar.rotation.y = -Math.PI / 2;
    put(bar, box(0.85, 0.95, 2.9, 0.04), "#f6f4ef", 0, 0.48, 0); put(bar, box(0.95, 0.08, 3, 0.02), "#a87448", 0, 0.99, 0);
    for (const z of [-0.95, 0, 0.95]) put(bar, box(0.03, 0.04, 0.4, 0.01), "#6f787c", 0.44, 0.75, z, false);
    put(bar, box(0.5, 0.7, 0.55, 0.06), "#33393d", 0, 1.38, -0.95); put(bar, box(0.1, 0.1, 0.3, 0.02), "#d9694a", 0.27, 1.5, -0.95, false);
    [-0.25, 0.1, 0.45, 0.8].forEach((z, i) => { bottle(bar, 0.1, 1.035, z, i % 2 ? "chocolate" : "latte").rotation.y = Math.PI / 2; });
    put(bar, box(0.3, 0.05, 0.3, 0.02), "#d5d9da", 0, 1.05, 1.2); put(bar, ball(0.1, 10, 8), "#d9694a", -0.05, 1.14, 1.2); put(bar, ball(0.1, 10, 8), "#e7c15f", 0.09, 1.14, 1.15);
    put(bar, box(0.85, 1.95, 0.9, 0.06), "#cfd6d8", 0, 0.98, -2.05); put(bar, box(0.03, 0.03, 0.86, 0.005), "#8d979b", 0.42, 1.25, -2.05, false); put(bar, box(0.05, 0.5, 0.05, 0.01), "#6f787c", 0.45, 1.55, -1.75, false);
    const water = group(room, pantry.x + 2.15, 0, pn + 2); water.rotation.y = -Math.PI / 2;
    put(water, box(0.5, 1.05, 0.5, 0.05), "#ffffff", 0, 0.53, 0); put(water, tube(0.2, 0.2, 0.42), clearGlass, 0, 1.3, 0, false); put(water, tube(0.19, 0.19, 0.28), "#8cc7e6", 0, 1.23, 0, false);
    put(water, box(0.03, 0.06, 0.06, 0.01), "#5b78c9", 0.26, 0.85, -0.1, false); put(water, box(0.03, 0.06, 0.06, 0.01), "#d9694a", 0.26, 0.85, 0.1, false);
    const eat = pantryTable(pantry);
    roundTable(eat, "#a87448"); for (const p of at.pantry) stool(p.x, p.z, "#d9773f");
    put(room, tube(0.2, 0.14, 0.05, 20), "#ffffff", eat.x, 0.985, eat.z); for (let i = 0; i < 5; i++) put(room, box(0.1, 0.05, 0.07, 0.02), i % 2 ? "#e7c15f" : "#c98d4a", eat.x + Math.cos(i * 1.26) * 0.1, 1.03, eat.z + Math.sin(i * 1.26) * 0.1, false).rotation.y = i;

    // Toilet: frosted glass, three cubicles with doors that open for whoever comes, wash basins with a mirror
    const tw = toilet.x - WING / 2, te = tw + WING, tn = toilet.z - WC / 2, ts = tn + WC, [inFrom, inTo] = toilet.door;
    const frost = new THREE.MeshLambertMaterial({ color: "#e3f0f2", transparent: true, opacity: 0.42, depthWrite: false });
    const milky = (x, z, long, across) => {
      const g = group(room, x, 0, z); g.rotation.y = across ? 0 : Math.PI / 2;
      for (const y of [0.05, HIGH]) put(g, box(long, 0.08, 0.08, 0.01), "#2c3a3d", 0, y, 0);
      for (const side of [-1, 1]) put(g, box(0.07, HIGH, 0.07, 0.01), "#2c3a3d", (side * long) / 2, HIGH / 2, 0);
      put(g, box(long, HIGH - 0.1, 0.03, 0.005), frost, 0, HIGH / 2, 0, false);
    };
    put(room, box(WING, 0.03, WC, 0.01), "#dbe7ea", toilet.x, 0.02, toilet.z, false);
    for (let i = 0; i < 10; i++) for (let k = i % 2; k < WC * 2; k += 2) put(room, box(0.5, 0.01, 0.5, 0.002), "#c3d6db", tw + i * 0.5 + 0.25, 0.036, tn + k * 0.5 + 0.25, false);
    put(room, box(WING, 2.3, 0.03, 0.005), "#cfe3e6", toilet.x, 1.15, tn + 0.02, false); // tiles on the back wall
    milky(tw, toilet.z, WC, false); milky((tw + inFrom) / 2, ts, inFrom - tw, true); milky((inTo + te) / 2, ts, te - inTo, true);
    put(room, box(inTo - inFrom + 0.1, 0.42, 0.1, 0.02), "#214e4a", (inFrom + inTo) / 2, HIGH + 0.17, ts);
    nameplate((inFrom + inTo) / 2, HIGH + 0.17, ts + 0.06, 1.4, "TOILET", false);
    put(room, box(0.05, HIGH - 0.2, 1.2, 0.01), frost, inTo + 0.02, HIGH / 2, ts - 0.65, false); put(room, box(0.12, 0.4, 0.06, 0.02), "#d5d9da", inTo + 0.02, 1.15, ts - 1.15, false);
    const partition = "#7fa9a6";
    for (const x of [...toilet.stalls.map((c) => c - 0.585), toilet.stalls.at(-1) + 0.585]) put(room, box(0.06, 1.85, 1.6, 0.01), partition, x, 1.03, tn + 0.8);
    stalls = toilet.stalls.map((x) => {
      put(room, box(0.42, 0.42, 0.2, 0.05), "#ffffff", x, 0.72, tn + 0.14); put(room, tube(0.2, 0.15, 0.4, 20), "#ffffff", x, 0.22, tn + 0.5); put(room, tube(0.22, 0.22, 0.05, 20), "#eef3f4", x, 0.44, tn + 0.5);
      const door = live(group(room, x - 0.54, 0, tn + 1.6)), light = new THREE.MeshBasicMaterial({ color: "#3ecf82" });
      put(door, box(1.06, 1.7, 0.045, 0.01), "#9cc3bf", 0.54, 1, 0); put(door, box(0.06, 0.14, 0.05, 0.02), "#d5d9da", 0.95, 1, 0.04, false); put(door, ball(0.05, 10, 8), light, 0.95, 1.25, 0.03, false);
      return { x, z: tn + 0.6, door, light, open: 0 };
    });
    put(room, box(0.55, 0.12, 1.9, 0.03), "#f6f4ef", tw + 0.33, 0.95, tn + 2.05); put(room, box(0.45, 0.85, 1.8, 0.03), partition, tw + 0.3, 0.45, tn + 2.05);
    for (const dz of [-0.45, 0.45]) { put(room, tube(0.19, 0.13, 0.04, 20), "#c6dde2", tw + 0.36, 1.01, tn + 2.05 + dz, false); put(room, box(0.18, 0.04, 0.04, 0.01), "#9aa5a9", tw + 0.2, 1.17, tn + 2.05 + dz, false); }
    put(room, box(0.03, 0.9, 1.7, 0.01), "#d8eef3", tw + 0.08, 1.75, tn + 2.05, false);

    // Games corner: a card table and table football
    const { x: gx, z: gz } = games.cards, { x: fx, z: fz } = games.football;
    put(room, box(4.2, 0.03, 6.7, 0.01), "#6d6a91", gx, 0.02, (gz + fz) / 2 - 0.05, false); put(room, box(3.95, 0.03, 6.45, 0.01), "#8a86b0", gx, 0.025, (gz + fz) / 2 - 0.05, false);
    roundTable(games.cards, "#2f7d5b"); for (const p of at.cards) stool(p.x, p.z, "#4a4570");
    put(room, box(0.13, 0.05, 0.19, 0.005), "#c8323c", gx - 0.1, 0.985, gz, false); for (let i = 0; i < 3; i++) put(room, box(0.12, 0.008, 0.18, 0.002), "#ffffff", gx + 0.14 + i * 0.03, 0.966 + i * 0.008, gz + i * 0.03, false).rotation.y = 0.3 + i * 0.5;
    put(room, box(1.6, 0.3, 0.86, 0.03), "#7d4b31", fx, 0.8, fz); put(room, box(1.46, 0.02, 0.72, 0.004), "#3f9b5a", fx, 0.952, fz, false); put(room, box(0.02, 0.01, 0.72, 0.002), "#ffffff", fx, 0.966, fz, false);
    for (const x of [-0.7, 0.7]) for (const z of [-0.33, 0.33]) put(room, box(0.1, 0.68, 0.1, 0.02), "#5c3522", fx + x, 0.34, fz + z);
    [-0.52, -0.18, 0.18, 0.52].forEach((x, i) => {
      put(room, tube(0.014, 0.014, 1.2, 8), "#c9d0d3", fx + x, 1.06, fz, false).rotation.x = Math.PI / 2;
      put(room, tube(0.028, 0.028, 0.12, 8), "#1d1d1f", fx + x, 1.06, fz + (i % 2 ? 0.58 : -0.58), false).rotation.x = Math.PI / 2;
      for (const z of [-0.2, 0, 0.2]) put(room, box(0.05, 0.14, 0.05, 0.015), i % 2 ? "#d9694a" : "#5b78c9", fx + x, 1.04, fz + z, false);
    });
    football = { x: fx, z: fz, ball: live(put(room, ball(0.035, 10, 8), "#ffffff", fx, 0.99, fz, false)) };

    // PS5 corner: modern rug, media cabinet, animated TV, upright white PS5 console, 2 resting controllers, 2-seat sofa
    const { x: p5x, z: p5z } = games.ps5;
    put(room, box(2.75, 0.028, 2.85, 0.01), "#283a5c", p5x, 0.018, p5z - 0.05, false);
    put(room, box(2.55, 0.03, 2.65, 0.01), "#364f7c", p5x, 0.023, p5z - 0.05, false);
    // Media console cabinet + big flat-screen TV + upright white PS5 console (facing +z toward the sofa)
    const tvUnit = group(room, p5x, 0, p5z - 1.05);
    put(tvUnit, box(1.9, 0.38, 0.44, 0.03), "#2c3238", 0, 0.3, 0);
    put(tvUnit, box(1.94, 0.05, 0.46, 0.02), "#a87448", 0, 0.515, 0);
    for (const lx of [-0.82, 0.82]) for (const lz of [-0.15, 0.15]) put(tvUnit, box(0.06, 0.12, 0.06, 0.01), "#1f2428", lx, 0.06, lz);
    for (const dx of [-0.5, 0.42]) put(tvUnit, box(0.24, 0.025, 0.025, 0.008), "#c8b282", dx, 0.34, 0.225, false);
    // TV stand, bezel and live screen
    put(tvUnit, box(0.42, 0.03, 0.22, 0.01), "#1b1f24", -0.22, 0.555, -0.02);
    put(tvUnit, box(0.1, 0.22, 0.06, 0.015), "#22272e", -0.22, 0.67, -0.04);
    put(tvUnit, box(1.46, 0.86, 0.06, 0.022), "#15191e", -0.22, 1.18, -0.02);
    const ps5Screen = new THREE.MeshBasicMaterial({ map: picture(256, 144, () => {}) });
    drawPs5Screen(ps5Screen.map.image, false, 0); ps5Screen.map.needsUpdate = true;
    live(put(tvUnit, new THREE.PlaneGeometry(1.36, 0.77), ps5Screen, -0.22, 1.18, 0.016, false));
    // Upright white PS5 console beside the TV
    const consoleG = group(tvUnit, 0.72, 0.54, 0.02);
    put(consoleG, tube(0.11, 0.12, 0.024, 18), "#15181d", 0, 0.012, 0); // circular base
    put(consoleG, box(0.088, 0.41, 0.23, 0.018), "#14181f", 0, 0.23, 0); // glossy black center core
    for (const side of [-1, 1]) {
      const plate = put(consoleG, box(0.026, 0.44, 0.255, 0.012), "#f5f7fb", side * 0.056, 0.245, 0);
      plate.rotation.z = side * -0.07; // iconic flared white PS5 side plates
    }
    const ps5Led = new THREE.MeshBasicMaterial({ color: "#ff9e2c" });
    for (const side of [-1, 1]) live(put(consoleG, box(0.012, 0.29, 0.016, 0.004), ps5Led, side * 0.044, 0.29, 0.116, false));
    // Two resting DualSense controllers on the console (hide when picked up by players)
    const restPad0 = live(controller(tvUnit, "#33a8ff")); restPad0.position.set(-0.56, 0.565, 0.13); restPad0.rotation.y = 0.28;
    const restPad1 = live(controller(tvUnit, "#ff5e4d")); restPad1.position.set(0.24, 0.565, 0.13); restPad1.rotation.y = -0.32;
    ps5 = { screen: ps5Screen, led: ps5Led, pads: [restPad0, restPad1], active: false, drawnAt: 0 };
    // 2-seat sofa facing the TV (-z)
    const couch = group(room, p5x, 0, p5z + 0.72);
    for (const lx of [-0.94, 0.94]) for (const lz of [-0.28, 0.28]) put(couch, box(0.08, 0.12, 0.08, 0.015), "#5c3522", lx, 0.06, lz);
    put(couch, box(2.04, 0.22, 0.76, 0.06), "#344454", 0, 0.21, 0); // lower base
    for (const side of [-1, 1]) {
      put(couch, box(0.88, 0.18, 0.62, 0.07), "#44576b", side * 0.45, 0.38, -0.05); // 2 distinct seat cushions (top y = 0.47)
      put(couch, box(0.86, 0.48, 0.18, 0.07), "#44576b", side * 0.45, 0.68, 0.22); // 2 back cushions
      put(couch, box(0.2, 0.54, 0.78, 0.08), "#2c3a48", side * 0.98, 0.39, 0); // armrests
      put(couch, box(0.3, 0.26, 0.1, 0.045), side < 0 ? "#3b7ddd" : "#e5b961", side * 0.72, 0.59, 0.08).rotation.set(0.22, side * -0.4, side * 0.18); // throw pillows
    }
    put(couch, box(2.06, 0.78, 0.22, 0.09), "#344454", 0, 0.56, 0.3); // backrest frame

    // Snooker: cloth, cushions, six pockets and the balls
    const { x: sx, z: sz } = games.snooker, { w: tw2, d: td2 } = TABLE;
    put(room, box(6.4, 0.03, 5, 0.01), "#7a3f45", sx, 0.018, sz, false); put(room, box(6.15, 0.03, 4.75, 0.01), "#94545a", sx, 0.024, sz, false);
    const oak = "#4a2414", rail = "#5e2f19", cloth = "#14653c", cushion = "#0f5431", brass = paint("#c9a24e", 0.15);
    put(room, box(tw2 - 0.08, 0.17, td2 - 0.08, 0.02), oak, sx, 0.79, sz); put(room, box(tw2 - 0.34, 0.04, td2 - 0.34, 0.004), cloth, sx, 0.88, sz, false);
    for (const side of [-1, 1]) {
      put(room, box(tw2, 0.07, 0.12, 0.025), rail, sx, 0.925, sz + side * (td2 / 2 - 0.06)); put(room, box(0.12, 0.07, td2, 0.025), rail, sx + side * (tw2 / 2 - 0.06), 0.925, sz);
      for (const half of [-1, 1]) put(room, box(HX - 0.17, 0.045, 0.05, 0.012), cushion, sx + (half * HX) / 2, 0.922, sz + side * (HZ + 0.025), false);
      put(room, box(0.05, 0.045, HZ * 2 - 0.2, 0.012), cushion, sx + side * (HX + 0.025), 0.922, sz, false);
    }
    for (const x of [-1, 0, 1]) for (const z of [-1, 1]) { // turned legs
      const lx = sx + x * (tw2 / 2 - 0.22), lz = sz + z * (td2 / 2 - 0.2);
      put(room, tube(0.1, 0.075, 0.16, 14), oak, lx, 0.63, lz); put(room, tube(0.055, 0.085, 0.34, 14), oak, lx, 0.39, lz); put(room, tube(0.09, 0.055, 0.18, 14), oak, lx, 0.13, lz); put(room, tube(0.075, 0.085, 0.05, 14), brass, lx, 0.03, lz);
    }
    for (const [x, z] of POCKETS) { // pocket, brass collar and net
      put(room, tube(0.082, 0.082, 0.012, 18), "#050706", sx + x, 0.903, sz + z, false);
      put(room, shape("pocket", () => new THREE.TorusGeometry(0.09, 0.017, 8, 24)), brass, sx + x, 0.962, sz + z, false).rotation.x = Math.PI / 2;
      put(room, tube(0.075, 0.035, 0.17, 10), "#2a201a", sx + x * 1.04, 0.68, sz + z * 1.06, false);
    }
    // The long lamp over the table
    put(room, box(2.3, 0.035, 0.035, 0.008), brass, sx, 2.36, sz, false);
    for (const x of [-0.85, 0, 0.85]) { put(room, tube(0.07, 0.19, 0.14, 18), "#1d5b44", sx + x, 2.27, sz, false); put(room, ball(0.055, 10, 8), paint("#fff2c4", 0.95), sx + x, 2.2, sz, false); }
    for (const x of [-1.15, 1.15]) put(room, tube(0.008, 0.008, 0.6, 6), brass, sx + x, 2.66, sz, false);
    snooker = { x: sx, z: sz, balls: BALLS.map((b) => ({ ...b, x: b.at[0], z: b.at[1], vx: 0, vz: 0, on: true, mesh: live(put(room, ball(R, 18, 14), new THREE.MeshStandardMaterial({ color: b.color, roughness: 0.16 }), sx + b.at[0], 0.9 + R, sz + b.at[1], false)) })) };
    drawScore();

    // The printer, outside the user's room
    const printer = group(room, east + 0.62, 0, north + 0.75);
    put(printer, box(0.8, 0.95, 0.9, 0.05), "#e5e8e8", 0, 0.48, 0); put(printer, box(0.82, 0.18, 0.92, 0.04), "#4a5157", 0, 1.03, 0); put(printer, box(0.3, 0.05, 0.3, 0.01), paint("#7fd6c0", 0.4), 0.2, 1.13, 0.22, false); put(printer, box(0.3, 0.03, 0.4, 0.01), "#ffffff", 0.45, 0.72, 0);
    for (const [x, z, size] of plants(plan)) plant(room, x, z, size);

    // ---- FUN ROOMS. The gym replaces the old garden at the west end of the corridor. Karaoke, mini golf and darts share the new row behind the canteen.
    {
    const { gym, karaoke, golf, dart } = plan.fun, fz0 = plan.mainSouth + ANNEX, fz1 = fz0 + SOUTH;
    const roomSign = (text, color, x, y, z, w) => put(room, new THREE.PlaneGeometry(w, 0.42), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, map: picture(512, 96, (pen, W, H) => {
      pen.fillStyle = color; pen.fillRect(0, 0, W, H);
      pen.strokeStyle = "#ffffff"; pen.lineWidth = 4; pen.strokeRect(6, 6, W - 12, H - 12);
      pen.fillStyle = "#ffffff"; pen.font = "bold 44px 'Segoe UI', sans-serif"; pen.textAlign = "center"; pen.textBaseline = "middle"; pen.fillText(text, W / 2, H / 2 + 2);
    }) }), x, y, z, false);
    // Gym: rubber floor, treadmill, bench press, cross trainer and a weights rack
    put(room, box(gym.w - 0.1, 0.03, gym.d - 0.1, 0.01), "#2e3338", gym.x, 0.02, gym.z, false);
    const [tx, tz] = gym.solid[0];
    put(room, box(0.9, 0.14, 1.9, 0.04), "#3a3f46", tx, 0.16, tz); put(room, box(0.9, 0.3, 0.14, 0.04), "#1f2328", tx, 0.4, tz - 0.9);
    for (const sx of [-0.38, 0.38]) put(room, tube(0.025, 0.025, 1.0, 8), "#c9ced6", tx + sx, 0.7, tz - 0.9);
    const [bx2, bz2] = gym.solid[1];
    put(room, box(1.3, 0.12, 0.5, 0.04), "#8c2f2f", bx2, 0.5, bz2);
    for (const sx of [-0.55, 0.55]) put(room, box(0.12, 0.92, 0.12, 0.02), "#4a5057", bx2 + sx, 0.46, bz2 - 0.35);
    const bar = put(room, tube(0.03, 0.03, 1.5, 8), "#c9ced6", bx2, 1.0, bz2 - 0.35); bar.rotation.z = Math.PI / 2;
    const [cx, cz] = gym.solid[2];
    put(room, box(1.1, 1.2, 0.7, 0.08), "#44505c", cx, 0.6, cz); put(room, box(0.7, 0.3, 0.1, 0.03), "#00a651", cx, 1.3, cz + 0.3);
    const [wx, wz] = gym.solid[3];
    put(room, box(0.4, 1.4, 1.6, 0.03), "#2b3036", wx, 0.7, wz);
    for (let i = 0; i < 4; i++) put(room, box(0.2, 0.1, 0.2, 0.02), i % 2 ? "#d9773f" : "#3b4246", wx - 0.02, 0.3 + i * 0.32, wz);
    roomSign("GYM", "#1d4a6b", gym.x, 1.9, gym.z - gym.d / 2 + 0.02, 2.6);
    // Karaoke room: purple carpet, TV on the south wall, a small stage
    put(room, box(karaoke.w - 0.2, 0.03, karaoke.d - 0.2, 0.01), "#4a2a6b", karaoke.x, 0.02, karaoke.z, false);
    put(room, box(karaoke.w - 0.6, 0.12, 2.2, 0.03), "#5b3a8a", karaoke.x, 0.06, fz0 + 3, false);
    put(room, box(3, 0.5, 0.5, 0.03), "#1f2328", karaoke.x, 0.25, fz1 - 0.6);
    const tvMap = picture(512, 280, (pen, W, H) => {
      pen.fillStyle = "#2b0f4a"; pen.fillRect(0, 0, W, H);
      pen.fillStyle = "#ff6fb1"; pen.font = "bold 64px 'Segoe UI', sans-serif"; pen.textAlign = "center"; pen.textBaseline = "middle"; pen.fillText("KARAOKE", W / 2, H * 0.42);
      pen.fillStyle = "#ffffff"; pen.font = "36px 'Segoe UI', sans-serif"; pen.fillText("Sing along, bos!", W / 2, H * 0.7);
    });
    const tv = put(room, new THREE.PlaneGeometry(2.6, 1.4), new THREE.MeshBasicMaterial({ map: tvMap }), karaoke.x, 1.5, fz1 - 0.32, false); tv.rotation.y = Math.PI;
    for (const sp of karaoke.spots) put(room, tube(0.02, 0.02, 1.1, 8), "#c9ced6", sp.x + 0.5, 0.55, sp.z);
    // Mini golf: green carpet, bumpers, a hole with a flag
    put(room, box(golf.w - 0.2, 0.03, golf.d - 0.2, 0.01), "#2f8f4e", golf.x, 0.02, golf.z, false);
    for (const [x, z, w, d] of golf.solid) put(room, box(w, 0.35, d, 0.08), "#e3b04b", x, 0.18, z);
    put(room, tube(0.2, 0.2, 0.02, 18), "#111111", golf.hole.x, 0.045, golf.hole.z, false);
    put(room, tube(0.015, 0.015, 1.3, 6), "#f5f5f5", golf.hole.x, 0.7, golf.hole.z);
    put(room, box(0.36, 0.2, 0.01), "#e5484d", golf.hole.x + 0.2, 1.2, golf.hole.z);
    roomSign("MINI GOLF", "#2f8f4e", golf.x, 2, fz1 - 0.05, 2.6);
    // Darts: wooden floor, a board on the south wall, a throwing line and a bench
    put(room, box(dart.w - 0.2, 0.03, dart.d - 0.2, 0.01), "#6b4a2e", dart.x, 0.02, dart.z, false);
    const board = put(room, new THREE.CylinderGeometry(0.42, 0.42, 0.05, 28), "#1d1d1d", dart.x, 1.45, fz1 - 0.06, false); board.rotation.x = Math.PI / 2;
    const ring = put(room, new THREE.CylinderGeometry(0.3, 0.3, 0.02, 28), "#e5484d", dart.x, 1.45, fz1 - 0.1, false); ring.rotation.x = Math.PI / 2;
    put(room, box(4, 0.01, 0.06, 0.002), "#f2efe6", dart.x, 0.035, fz0 + 4.6, false);
    const [dx, dz, dw, dd] = dart.solid[0];
    put(room, box(dw, 0.4, dd, 0.1), "#8a6a4f", dx, 0.3, dz);
    roomSign("DARTS", "#7a2e2e", dart.x, 2.2, fz1 - 0.05, 2.6);
    }

    // West annex: a small garden with a lawn, two planters and a bench. Visual only, people can walk on the lawn.
    {
      const gz0 = plan.mainSouth + 0.2, gz1 = plan.mainSouth + ANNEX, gx0 = plan.room.x, gzMid = (gz0 + gz1) / 2, gLen = gz1 - gz0;
      put(room, box(plan.room.w - 0.1, 0.03, gLen - 0.1, 0.01), "#7fb86a", gx0, 0.02, gzMid, false);
      for (const pz of [gz0 + 1.2, gz1 - 1.2]) { put(room, box(1.0, 0.3, 0.5, 0.03), "#8a5a3c", gx0, 0.15, pz); put(room, new THREE.SphereGeometry(0.4, 10, 8), "#3f8f3a", gx0, 0.6, pz); }
      put(room, box(0.5, 0.12, 1.6, 0.03), "#9c7a4d", gx0 + 1.4, 0.45, gzMid);
    }

    // ---- (a) CANTEEN FOOD COURT ----
    const { canteen, mart } = plan;
    const cn = canteen.z - canteen.d / 2, cw = canteen.x - canteen.w / 2, ce = canteen.x + canteen.w / 2;
    roomCenters.canteen = { x: canteen.x, y: 1.0, z: canteen.z };
    // Warm food-court ceramic floor tiles
    put(room, box(canteen.w, 0.03, canteen.d, 0.01), "#f3e8d6", canteen.x, 0.02, canteen.z, false);
    for (let i = 0; i < 19; i++) for (let k = i % 2; k < 8; k += 2) put(room, box(1.0, 0.01, 1.0, 0.002), "#e5d5bc", cw + i + 0.5, 0.036, cn + k + 0.5, false);
    // West glass wall facing courtyard + east dividing wall separating Canteen and Kuli Mart
    pane(cw, canteen.z, canteen.d, false);
    put(room, box(0.16, HIGH + 0.2, canteen.d, 0.02), "#e9e6de", ce + 0.07, (HIGH + 0.2) / 2, canteen.z);
    // Overhead archway header above the wide Canteen entrance (x: -12.1..-9.5)
    const [cdFrom, cdTo] = canteen.door, cdMid = (cdFrom + cdTo) / 2;
    put(room, box(cdTo - cdFrom + 0.2, 0.48, 0.16, 0.03), "#1d4440", cdMid, HIGH + 0.15, cn);
    put(room, new THREE.PlaneGeometry(cdTo - cdFrom + 0.05, 0.40), new THREE.MeshBasicMaterial({ map: picture(512, 96, (pen, W, H) => {
      pen.fillStyle = "#1d4440"; pen.fillRect(0, 0, W, H);
      pen.strokeStyle = "#ffd479"; pen.lineWidth = 4; pen.strokeRect(6, 6, W - 12, H - 12);
      pen.fillStyle = "#ffd479"; pen.font = "bold 40px Bahnschrift, 'Segoe UI', sans-serif"; pen.textAlign = "center"; pen.textBaseline = "middle";
      pen.fillText("FOOD COURT · CANTEEN", W / 2, H / 2 + 2);
    }) }), cdMid, HIGH + 0.15, cn + 0.09, false);
    // Back kitchen wall behind the 5 stalls (x: -9.35..6.55) — open-top diorama so all 5 uniformed stall staff are clearly visible
    put(room, box(15.9, HIGH + 0.35, 0.14, 0.02), "#f2eee6", -1.4, (HIGH + 0.35) / 2, cn + 0.07);
    put(room, box(15.9, 1.35, 0.03, 0.005), "#e2dfd7", -1.4, 0.85, cn + 0.15, false); // tiled backsplash
    put(room, box(15.9, 0.18, 0.24, 0.02), "#2c383d", -1.4, HIGH + 0.34, cn + 0.14); // slim top architectural beam

    // 5 Food Court Stalls: Noodles, Rice, Drinks, Bakery, Coffee
    const STALL_HATS = { noodles: "toque", rice: "tudung", drinks: "cap", bakery: "baker", coffee: "cap" };
    const STALL_SHIRTS = { noodles: "#ffffff", rice: "#f7eedd", drinks: "#e8f6f6", bakery: "#fff5e8", coffee: "#262b30" };
    canteen.stalls.forEach((s, idx) => {
      const sg = group(room, s.x, 0, cn);
      // Low stall side divider walls (open top so staff uniforms/hats stay completely unobstructed)
      for (const side of [-1, 1]) put(sg, box(0.08, 1.55, 1.66, 0.015), "#d8d3c8", side * 1.52, 0.78, 0.86);
      // Back-wall illuminated stall menu signboard (shines cleanly above each staff member's head!)
      put(sg, box(2.94, 0.56, 0.12, 0.025), s.color, 0, HIGH - 0.02, 0.20);
      put(sg, new THREE.PlaneGeometry(2.84, 0.48), new THREE.MeshBasicMaterial({ map: picture(320, 96, (pen, W, H) => {
        pen.fillStyle = s.color; pen.fillRect(0, 0, W, H);
        pen.fillStyle = "rgba(0,0,0,0.22)"; pen.fillRect(0, H - 30, W, 30);
        pen.fillStyle = "#fff9ec"; pen.font = "bold 40px Bahnschrift, 'Segoe UI', sans-serif"; pen.textAlign = "center"; pen.textBaseline = "middle";
        pen.fillText(s.name, W / 2, 34);
        pen.fillStyle = "#ffe5a3"; pen.font = "600 19px 'Segoe UI', sans-serif";
        pen.fillText(s.sub, W / 2, 78);
      }) }), 0, HIGH - 0.02, 0.27, false);
      // Back prep shelf below menu board
      put(sg, box(2.4, 0.06, 0.30, 0.01), "#b8956a", 0, 1.48, 0.29);
      // Front service counter (z = 1.48, d = 0.62 -> south edge at 1.79)
      put(sg, box(2.92, 0.94, 0.58, 0.03), "#f7f4ee", 0, 0.47, 1.48);
      put(sg, box(2.94, 0.18, 0.60, 0.015), s.color, 0, 0.14, 1.49, false); // coloured counter kickband
      put(sg, box(2.98, 0.07, 0.68, 0.02), "#cfd6d9", 0, 0.97, 1.48); // stainless counter top

      // Stall-specific realistic low-poly props
      if (s.id === "noodles") {
        // Steaming soup pot, ladle, stacked ceramic bowls, chili & soy bottles
        put(sg, tube(0.24, 0.22, 0.34, 16), "#b5bec2", -0.82, 1.18, 1.44);
        put(sg, tube(0.21, 0.21, 0.03, 16), "#d97a2b", -0.82, 1.35, 1.44, false); // rich curry/laksa broth
        for (let b = 0; b < 4; b++) put(sg, tube(0.11, 0.07, 0.08, 12), "#fff9f0", 0.72, 1.04 + b * 0.07, 1.46);
        put(sg, tube(0.08, 0.07, 0.14, 10), "#7d4b31", 1.05, 1.08, 1.46); // chopstick jar
        put(sg, tube(0.04, 0.04, 0.18, 10), "#c8322b", 0.34, 1.10, 1.56); // chili sauce
        put(sg, tube(0.04, 0.04, 0.18, 10), "#2e221b", 0.46, 1.10, 1.56); // soy sauce
        put(sg, box(0.72, 0.48, 0.34, 0.02), clearGlass, -0.06, 1.25, 1.50, false); // noodle sneeze guard
        put(sg, tube(0.14, 0.09, 0.09, 12), "#ffffff", -0.06, 1.06, 1.50);
        put(sg, tube(0.12, 0.12, 0.03, 12), "#f2c652", -0.06, 1.11, 1.50, false); // yellow noodles
      } else if (s.id === "rice") {
        // Glass lauk/nasi campur showcase with 4 colorful food trays + electric rice cooker
        put(sg, box(1.55, 0.42, 0.46, 0.02), clearGlass, -0.32, 1.22, 1.48, false);
        put(sg, box(1.58, 0.04, 0.48, 0.01), "#9aa5a9", -0.32, 1.43, 1.48);
        ["#d98b26", "#3d8c4a", "#c93b2b", "#d9a441"].forEach((col, j) => {
          put(sg, box(0.32, 0.07, 0.34, 0.015), "#cfd6d9", -0.88 + j * 0.37, 1.05, 1.48);
          put(sg, box(0.27, 0.05, 0.28, 0.015), col, -0.88 + j * 0.37, 1.09, 1.48, false);
        });
        put(sg, tube(0.23, 0.25, 0.30, 16), "#e8ecee", 0.92, 1.16, 1.42); // rice cooker
        put(sg, tube(0.22, 0.22, 0.05, 16), "#4a5157", 0.92, 1.32, 1.42);
      } else if (s.id === "drinks") {
        // Twin transparent juice dispensers (mango + pandan/lime), teh tarik jug, cup stacks
        for (const [dx, col] of [[-0.86, "#f59e2d"], [-0.34, "#4bc46c"]]) {
          put(sg, box(0.34, 0.16, 0.34, 0.02), "#3a4146", dx, 1.08, 1.44);
          put(sg, box(0.30, 0.44, 0.30, 0.02), clearGlass, dx, 1.38, 1.44, false);
          put(sg, box(0.26, 0.34, 0.26, 0.02), col, dx, 1.34, 1.44, false);
          put(sg, box(0.32, 0.05, 0.32, 0.015), "#2c3238", dx, 1.62, 1.44);
        }
        put(sg, tube(0.09, 0.11, 0.24, 12), "#cfd6d9", 0.36, 1.12, 1.46); // teh tarik pitcher
        for (let c = 0; c < 3; c++) put(sg, tube(0.06, 0.045, 0.26, 10), "#ffffff", 0.82 + c * 0.16, 1.14, 1.46);
      } else if (s.id === "bakery") {
        // Tiered glass pastry display case with croissants, buns & cakes + bread rack behind
        put(sg, box(1.78, 0.56, 0.48, 0.02), clearGlass, -0.15, 1.29, 1.48, false);
        put(sg, box(1.80, 0.04, 0.50, 0.01), "#7d4b31", -0.15, 1.58, 1.48);
        put(sg, box(1.66, 0.03, 0.38, 0.008), "#f5ead6", -0.15, 1.28, 1.48, false); // middle shelf
        for (let p = 0; p < 5; p++) {
          put(sg, box(0.18, 0.08, 0.12, 0.035), "#d9923b", -0.78 + p * 0.31, 1.06, 1.48, false).rotation.y = 0.2;
          put(sg, ball(0.08, 10, 8), p % 2 ? "#f2b6c1" : "#6e3d28", -0.75 + p * 0.31, 1.35, 1.48, false);
        }
        put(sg, box(0.42, 0.18, 0.36, 0.03), "#b3814f", 1.02, 1.10, 1.46); // bread basket
      } else if (s.id === "coffee") {
        // Espresso machine, grinder, muffin dome, takeaway cups
        put(sg, box(0.76, 0.50, 0.46, 0.04), "#2c343a", -0.74, 1.26, 1.44);
        put(sg, box(0.72, 0.06, 0.42, 0.015), "#cfd6d9", -0.74, 1.52, 1.44); // cup warmer top
        put(sg, box(0.68, 0.08, 0.16, 0.015), "#9aa5a9", -0.74, 1.04, 1.60, false); // drip tray
        put(sg, tube(0.08, 0.10, 0.34, 12), "#1f2428", -0.14, 1.18, 1.44); // bean grinder
        put(sg, tube(0.11, 0.04, 0.16, 12), clearGlass, -0.14, 1.42, 1.44, false);
        put(sg, tube(0.18, 0.18, 0.04, 16), "#a87448", 0.46, 1.03, 1.48); // pastry stand
        put(sg, ball(0.16, 12, 10), clearGlass, 0.46, 1.12, 1.48, false);
        for (let c = 0; c < 3; c++) put(sg, tube(0.055, 0.04, 0.24, 10), c === 1 ? "#245e46" : "#fffaf0", 0.92 + c * 0.14, 1.13, 1.48);
      }

      // Uniformed food-court staff member standing behind this stall counter (facing +z)
      staffNpc.push(npcStaff(room, {
        x: s.x, z: cn + 0.96, face: 0, skinIndex: idx + 1,
        shirt: STALL_SHIRTS[s.id], apron: s.apron,
        hat: STALL_HATS[s.id] === "tudung" ? "none" : STALL_HATS[s.id],
        hatColor: s.color, tudung: STALL_HATS[s.id] === "tudung" ? "#6e3d28" : null,
        role: s.id, phase: idx * 1.37,
      }));
    });

    // Food court Tray Return Station & bin near west wall
    const trayRack = group(room, cw + 0.58, 0, cn + 4.4);
    put(trayRack, box(0.64, 1.15, 0.98, 0.03), "#4a5459", 0, 0.58, 0);
    put(trayRack, box(0.68, 0.06, 1.02, 0.02), "#cfd6d9", 0, 1.17, 0);
    for (let t = 0; t < 4; t++) put(trayRack, box(0.42, 0.025, 0.30, 0.008), t % 2 ? "#c94538" : "#245e46", 0.02, 1.21 + t * 0.03, -0.22, false);

    // 4 Food Court Dining Tables + 8 Chairs + Colorful Trays with Meals & Drinks
    const CHAIR_COLS = ["#c95642", "#d99b38", "#2d8385", "#4c8a5b"];
    const TRAY_COLS = ["#c94538", "#238a8c", "#d98b26", "#245e46"];
    const diningChair = (cx, cz, faceY, col) => {
      const ch = group(room, cx, 0, cz); ch.rotation.y = faceY;
      put(ch, box(0.44, 0.06, 0.44, 0.025), col, 0, 0.45, 0);
      put(ch, box(0.42, 0.40, 0.06, 0.025), col, 0, 0.68, -0.19);
      for (const lx of [-0.17, 0.17]) for (const lz of [-0.17, 0.17]) put(ch, tube(0.02, 0.02, 0.44, 6), "#3a4046", lx, 0.22, lz);
    };
    const foodTray = (tx, ty, tz, rotY, trayCol, mealCol) => {
      const tr = group(room, tx, ty, tz); tr.rotation.y = rotY;
      put(tr, box(0.44, 0.024, 0.32, 0.008), trayCol, 0, 0.012, 0, false);
      put(tr, tube(0.11, 0.08, 0.06, 12), "#ffffff", -0.07, 0.05, 0, false); // bowl/plate
      put(tr, tube(0.09, 0.09, 0.02, 12), mealCol, -0.07, 0.08, 0, false); // food inside
      put(tr, tube(0.045, 0.036, 0.11, 10), "#f5f7f8", 0.12, 0.075, -0.04, false); // drink cup
      put(tr, tube(0.038, 0.038, 0.015, 10), "#c97b32", 0.12, 0.132, -0.04, false); // teh/kopi
    };
    canteen.tables.forEach((t, ti) => {
      put(room, box(1.5, 0.07, 0.95, 0.03), "#d9b382", t.x, 0.88, t.z);
      put(room, box(1.36, 0.05, 0.82, 0.02), "#b88f5c", t.x, 0.83, t.z, false);
      for (const sx of [-0.52, 0.52]) {
        put(room, tube(0.05, 0.05, 0.82, 10), "#3b4246", t.x + sx, 0.42, t.z);
        put(room, box(0.28, 0.04, 0.62, 0.015), "#3b4246", t.x + sx, 0.03, t.z);
      }
      diningChair(t.x, t.z - 0.96, 0, CHAIR_COLS[ti % CHAIR_COLS.length]);
      diningChair(t.x, t.z + 0.96, Math.PI, CHAIR_COLS[(ti + 1) % CHAIR_COLS.length]);
      // Two trays + central napkin box on each table
      foodTray(t.x - 0.34, 0.915, t.z - 0.14, 0.08, TRAY_COLS[ti % TRAY_COLS.length], "#e09b38");
      foodTray(t.x + 0.34, 0.915, t.z + 0.14, Math.PI - 0.1, TRAY_COLS[(ti + 2) % TRAY_COLS.length], "#c94538");
      put(room, box(0.14, 0.09, 0.10, 0.015), "#ffffff", t.x, 0.96, t.z, false);
    });

    // ---- (b) KULI MART CONVENIENCE STORE (generic blue/green convenience-store style, no copied trademarks) ----
    const mn = mart.z - mart.d / 2, mw = mart.x - mart.w / 2, mEast = mart.x + mart.w / 2, [mFrom, mTo] = mart.door;
    roomCenters.mart = { x: mart.x, y: 1.0, z: mart.z };
    // Bright polished convenience-store tiled floor
    put(room, box(mart.w, 0.03, mart.d, 0.01), "#eef4f6", mart.x, 0.02, mart.z, false);
    for (let i = 0; i < 11; i++) for (let k = i % 2; k < 8; k += 2) put(room, box(1.0, 0.01, 1.0, 0.002), "#e0eaee", mw + i + 0.5, 0.036, mn + k + 0.5, false);
    // Glass storefront wall along north edge (left & right of the 2.2-unit automatic sliding entrance)
    pane((mw + mFrom) / 2, mn, mFrom - mw, true);
    pane((mTo + mEast) / 2, mn, mEast - mTo, true);
    // Iconic horizontal green/white/blue window accent band across storefront glass
    for (const [segX, segW] of [[(mw + mFrom) / 2, mFrom - mw - 0.1], [(mTo + mEast) / 2, mEast - mTo - 0.1]]) {
      put(room, box(segW, 0.09, 0.045, 0.005), "#00a651", segX, 1.18, mn, false);
      put(room, box(segW, 0.04, 0.045, 0.005), "#ffffff", segX, 1.115, mn, false);
      put(room, box(segW, 0.09, 0.045, 0.005), "#0095d9", segX, 1.05, mn, false);
    }
    // Welcome mat inside the automatic sliding glass entrance
    put(room, box(1.9, 0.025, 0.85, 0.01), "#1d4f73", (mFrom + mTo) / 2, 0.04, mn + 0.55, false);
    // Full-width illuminated convenience-store fascia canopy (green / white / sky-blue generic style, "KULI MART")
    put(room, box(mart.w + 0.1, 0.62, 0.24, 0.03), "#ffffff", mart.x, HIGH + 0.24, mn);
    put(room, box(mart.w + 0.12, 0.15, 0.26, 0.01), "#00a651", mart.x, HIGH + 0.49, mn, false); // top green band
    put(room, box(mart.w + 0.12, 0.15, 0.26, 0.01), "#0095d9", mart.x, HIGH - 0.01, mn, false); // bottom blue band
    const martSignMap = picture(512, 112, (pen, W, H) => {
      pen.fillStyle = "#00a651"; pen.fillRect(0, 0, W, 24);
      pen.fillStyle = "#ffffff"; pen.fillRect(0, 24, W, 64);
      pen.fillStyle = "#0095d9"; pen.fillRect(0, 88, W, 24);
      pen.fillStyle = "#0e3c66"; pen.font = "bold 44px Bahnschrift, 'Segoe UI', sans-serif"; pen.textAlign = "center"; pen.textBaseline = "middle";
      pen.fillText("KULI MART", W / 2, 50);
      pen.fillStyle = "#008744"; pen.font = "bold 16px 'Segoe UI', sans-serif";
      pen.fillText("24H CONVENIENCE STORE", W / 2, 76);
    });
    const martSignMat = new THREE.MeshBasicMaterial({ map: martSignMap });
    put(room, new THREE.PlaneGeometry(5.2, 0.58), martSignMat, mart.x, HIGH + 0.24, mn + 0.135, false);
    const martSignNorth = put(room, new THREE.PlaneGeometry(5.2, 0.58), martSignMat, mart.x, HIGH + 0.24, mn - 0.135, false);
    martSignNorth.rotation.y = Math.PI;
    // Matching green/blue interior accent stripe along the west dividing wall
    put(room, box(0.03, 0.12, mart.d - 0.2, 0.005), "#00a651", mw + 0.02, HIGH - 0.06, mart.z, false);
    put(room, box(0.03, 0.12, mart.d - 0.2, 0.005), "#0095d9", mw + 0.02, HIGH - 0.20, mart.z, false);

    // 1. Back Wall Chiller Bank (x: 11.9..18.2, z: mn + 0.54, facing +z) — open-front recessed cavities so drinks & onigiri shine through!
    // 1a. 3-Door Illuminated Cold Drinks Chiller (x: 12.0..15.4)
    const chiller = group(room, 13.7, 0, mn + 0.52);
    put(chiller, box(3.4, 2.22, 0.12, 0.02), "#cfdbe0", 0, 1.11, -0.34); // back shell
    put(chiller, box(3.4, 0.34, 0.80, 0.03), "#dfe8ec", 0, 0.17, 0); // lower compressor plinth
    for (const side of [-1, 1]) put(chiller, box(0.10, 2.22, 0.80, 0.02), "#dfe8ec", side * 1.65, 1.11, 0); // side walls
    put(chiller, box(3.22, 1.66, 0.04, 0.008), paint("#e6f7ff", 0.65), 0, 1.14, -0.26, false); // glowing lit chiller interior
    put(chiller, box(3.42, 0.26, 0.82, 0.02), "#0095d9", 0, 2.12, 0.01); // blue chiller header
    put(chiller, new THREE.PlaneGeometry(2.8, 0.20), new THREE.MeshBasicMaterial({ map: picture(256, 48, (pen, W, H) => {
      pen.fillStyle = "#0095d9"; pen.fillRect(0, 0, W, H);
      pen.fillStyle = "#ffffff"; pen.font = "bold 26px Bahnschrift, 'Segoe UI', sans-serif"; pen.textAlign = "center"; pen.textBaseline = "middle";
      pen.fillText("COLD DRINKS", W / 2, H / 2 + 1);
    }) }), 0, 2.12, 0.43, false);
    const DRINK_COLS = ["#2ea852", "#d9382e", "#2b7fd9", "#f0b429", "#78442a", "#48b8c9", "#ffffff"];
    for (let row = 0; row < 4; row++) {
      const sy = 0.42 + row * 0.39;
      put(chiller, box(3.18, 0.03, 0.54, 0.006), "#c7d6dc", 0, sy, 0.04, false);
      for (let col = 0; col < 11; col++) {
        const dc = DRINK_COLS[(row * 5 + col) % DRINK_COLS.length];
        put(chiller, tube(0.058, 0.058, 0.23, 8), dc, -1.35 + col * 0.27, sy + 0.135, 0.16, false);
        put(chiller, tube(0.035, 0.04, 0.045, 8), "#ffffff", -1.35 + col * 0.27, sy + 0.26, 0.16, false); // bottle cap
      }
    }
    // 3 transparent glass chiller doors with slim frames & handles
    for (const dx of [-1.06, 0, 1.06]) {
      put(chiller, box(1.00, 1.64, 0.025, 0.006), clearGlass, dx, 1.16, 0.39, false);
      put(chiller, box(0.03, 1.64, 0.03, 0.006), "#9cb0b8", dx - 0.50, 1.16, 0.39, false);
      put(chiller, box(0.032, 0.46, 0.04, 0.01), "#55646b", dx + 0.41, 1.16, 0.42, false);
    }

    // 1b. Open-Front Onigiri, Sandwich & Bento Chiller (x: 15.7..18.2)
    const onigiriCase = group(room, 16.95, 0, mn + 0.52);
    put(onigiriCase, box(2.5, 2.15, 0.12, 0.02), "#dce6e8", 0, 1.08, -0.34); // back shell
    put(onigiriCase, box(2.5, 0.52, 0.80, 0.03), "#edf3f5", 0, 0.26, 0); // lower base
    put(onigiriCase, box(2.52, 0.10, 0.04, 0.005), "#00a651", 0, 0.42, 0.40, false); // green lower trim
    for (const side of [-1, 1]) put(onigiriCase, box(0.09, 2.15, 0.80, 0.02), "#edf3f5", side * 1.20, 1.08, 0); // side panels
    put(onigiriCase, box(2.34, 1.48, 0.04, 0.008), paint("#f2fff7", 0.55), 0, 1.24, -0.26, false); // lit fresh interior
    put(onigiriCase, box(2.52, 0.26, 0.82, 0.02), "#00a651", 0, 2.08, 0.01); // green fresh-food header
    put(onigiriCase, new THREE.PlaneGeometry(2.3, 0.20), new THREE.MeshBasicMaterial({ map: picture(256, 48, (pen, W, H) => {
      pen.fillStyle = "#00a651"; pen.fillRect(0, 0, W, H);
      pen.fillStyle = "#ffffff"; pen.font = "bold 24px Bahnschrift, 'Segoe UI', sans-serif"; pen.textAlign = "center"; pen.textBaseline = "middle";
      pen.fillText("ONIGIRI & FRESH", W / 2, H / 2 + 1);
    }) }), 0, 2.08, 0.43, false);
    // Top & mid shelves: classic triangular nori-wrapped Onigiri!
    const triGeo = shape("onigiri", () => new THREE.CylinderGeometry(0.10, 0.10, 0.07, 3));
    for (const sy of [1.46, 1.06]) {
      put(onigiriCase, box(2.30, 0.03, 0.54, 0.008), "#c9d9d2", 0, sy, 0.06, false);
      for (let i = 0; i < 8; i++) {
        const ox = -0.96 + i * 0.27;
        const tri = put(onigiriCase, triGeo, "#ffffff", ox, sy + 0.10, 0.22, false);
        tri.rotation.x = Math.PI / 2;
        put(onigiriCase, box(0.10, 0.085, 0.076, 0.006), "#1c2b21", ox, sy + 0.065, 0.22, false); // crisp dark-green nori wrapper
        put(onigiriCase, box(0.04, 0.035, 0.08, 0.004), i % 2 ? "#e04838" : "#f0a830", ox, sy + 0.085, 0.225, false); // flavor sticker
      }
    }
    // Bottom shelf: colorful Bento meal boxes & sandwiches
    put(onigiriCase, box(2.30, 0.03, 0.56, 0.008), "#c9d9d2", 0, 0.62, 0.06, false);
    for (let i = 0; i < 5; i++) {
      put(onigiriCase, box(0.36, 0.09, 0.30, 0.015), "#22262b", -0.84 + i * 0.42, 0.68, 0.18, false);
      put(onigiriCase, box(0.31, 0.035, 0.25, 0.008), ["#f2c14e", "#d95b43", "#58a862", "#f5ead6", "#d98236"][i], -0.84 + i * 0.42, 0.735, 0.18, false);
    }

    // 2. Cup-Noodle Hot Water & Self-Serve Coffee Corner (x: 18.0, z: mn + 2.7)
    const hotBar = group(room, 18.0, 0, mn + 2.7);
    put(hotBar, box(0.64, 0.94, 0.96, 0.03), "#eef4f6", 0, 0.47, 0);
    put(hotBar, box(0.68, 0.06, 1.0, 0.02), "#00a651", 0, 0.97, 0);
    put(hotBar, box(0.36, 0.44, 0.34, 0.03), "#2c343a", 0, 1.22, -0.22); // hot water boiler
    put(hotBar, box(0.34, 0.42, 0.34, 0.03), "#38424a", 0, 1.21, 0.24); // self-serve coffee dispenser

    // 3. Two Stocked Double-Sided Gondola Shelves (Gondola 1: Cup Noodles, Gondola 2: Snacks & Daily Goods)
    const NOODLE_COLS = ["#d9382e", "#f2b830", "#e86f2c", "#2b82c9", "#3ca358", "#8f4ca6"];
    const SNACK_COLS = ["#f0544f", "#3fa34d", "#3b8beb", "#f5b82e", "#e87ea1", "#7c5cbf"];
    mart.gondolas.forEach((gd, gi) => {
      const gg = group(room, gd.x, 0, gd.z);
      put(gg, box(gd.w, 1.48, 0.08, 0.015), "#dfe6ea", 0, 0.74, 0); // center spine
      for (const side of [-1, 1]) put(gg, box(0.06, 1.48, gd.d, 0.015), "#cfd9de", side * (gd.w / 2 - 0.03), 0.74, 0);
      put(gg, box(gd.w, 0.16, gd.d, 0.02), "#2f3d47", 0, 0.08, 0); // plinth
      // Category header sign on top of gondola
      const hCol = gi === 0 ? "#00a651" : "#0095d9";
      put(gg, box(2.1, 0.22, 0.08, 0.015), hCol, 0, 1.62, 0);
      const hMap = picture(256, 48, (pen, W, H) => {
        pen.fillStyle = hCol; pen.fillRect(0, 0, W, H);
        pen.fillStyle = "#ffffff"; pen.font = "bold 24px Bahnschrift, 'Segoe UI', sans-serif"; pen.textAlign = "center"; pen.textBaseline = "middle";
        pen.fillText(gd.label, W / 2, H / 2 + 1);
      });
      const hMat = new THREE.MeshBasicMaterial({ map: hMap });
      put(gg, new THREE.PlaneGeometry(2.0, 0.18), hMat, 0, 1.62, 0.048, false);
      const hBack = put(gg, new THREE.PlaneGeometry(2.0, 0.18), hMat, 0, 1.62, -0.048, false);
      hBack.rotation.y = Math.PI;
      // 3 tiers of stocked items on BOTH faces
      for (let tier = 0; tier < 3; tier++) {
        const ty = 0.42 + tier * 0.36;
        put(gg, box(gd.w - 0.12, 0.035, gd.d - 0.04, 0.008), "#f5f8fa", 0, ty, 0, false);
        put(gg, box(gd.w - 0.14, 0.03, 0.02, 0.004), hCol, 0, ty - 0.01, gd.d / 2 - 0.01, false); // price strip
        put(gg, box(gd.w - 0.14, 0.03, 0.02, 0.004), hCol, 0, ty - 0.01, -gd.d / 2 + 0.01, false);
        for (const faceZ of [-0.22, 0.22]) {
          for (let item = 0; item < 9; item++) {
            const ix = -1.28 + item * 0.32;
            if (gi === 0) {
              // Tapered Cup Noodles with bright lids!
              put(gg, tube(0.082, 0.062, 0.16, 10), NOODLE_COLS[(tier * 3 + item) % NOODLE_COLS.length], ix, ty + 0.10, faceZ, false);
              put(gg, tube(0.085, 0.085, 0.018, 10), "#ffffff", ix, ty + 0.185, faceZ, false);
            } else {
              // Colorful snack boxes & chip bags
              put(gg, box(0.20, 0.22, 0.13, 0.025), SNACK_COLS[(tier * 4 + item) % SNACK_COLS.length], ix, ty + 0.13, faceZ, false);
            }
          }
        }
      }
    });

    // 4. Checkout Counter with POS Till, Hot Oden/Pau Steamer & Uniformed Store Clerk
    const chk = group(room, mart.checkout.x, 0, mart.checkout.z);
    put(chk, box(0.76, 0.96, 3.10, 0.03), "#f7fafc", 0, 0.48, 0);
    put(chk, box(0.84, 0.07, 3.18, 0.02), "#ffffff", 0, 0.99, 0); // counter top
    // Blue/green convenience-store stripe along the front (+x) of the checkout counter
    put(chk, box(0.03, 0.14, 3.06, 0.005), "#00a651", 0.39, 0.72, 0, false);
    put(chk, box(0.03, 0.14, 3.06, 0.005), "#0095d9", 0.39, 0.56, 0, false);
    // Cash register / POS till with glowing touchscreen & cash drawer
    put(chk, box(0.38, 0.12, 0.44, 0.015), "#262c32", 0.02, 1.08, -0.35); // cash drawer
    put(chk, box(0.08, 0.24, 0.08, 0.01), "#2c333a", -0.02, 1.24, -0.35);
    const tillScr = put(chk, box(0.05, 0.28, 0.36, 0.015), "#1d2228", 0.02, 1.38, -0.35);
    tillScr.rotation.z = -0.22;
    const tillFace = put(chk, box(0.015, 0.22, 0.30, 0.005), paint("#79d8ff", 0.75), 0.048, 1.38, -0.35, false);
    tillFace.rotation.z = -0.22;
    put(chk, box(0.14, 0.06, 0.18, 0.01), "#1f2428", 0.22, 1.05, 0.10, false); // card terminal
    // Hot Oden / Steamed Bun Glass Warmer on south end of counter (classic convenience store touch!)
    put(chk, box(0.46, 0.12, 0.52, 0.02), "#cfd6d9", 0.02, 1.08, 0.92);
    put(chk, box(0.44, 0.42, 0.48, 0.02), clearGlass, 0.02, 1.35, 0.92, false);
    put(chk, box(0.40, 0.04, 0.44, 0.01), paint("#ffe394", 0.55), 0.02, 1.54, 0.92, false); // warm food lamp
    for (const bz of [0.80, 1.04]) for (const bx of [-0.08, 0.12]) put(chk, ball(0.065, 8, 6), "#fff6e5", bx, 1.19, bz, false); // steamed buns
    // Shopping basket stack beside counter
    for (let b = 0; b < 4; b++) put(chk, box(0.44, 0.12, 0.34, 0.02), "#00a651", 0.04, 0.10 + b * 0.11, -1.85);

    // Uniformed Kuli Mart Clerk standing behind the checkout counter (facing +x toward customers & camera!)
    staffNpc.push(npcStaff(room, {
      x: mart.checkout.x - 0.85, z: mart.checkout.z - 0.15, face: Math.PI / 2, skinIndex: 4,
      shirt: "#ffffff", martVest: true, hat: "mart", trousers: "#212b38",
      role: "clerk", phase: 2.4,
    }));

    bake(room);

    route = paths(w, d, furniture(plan));
    const spot3 = (p) => ({ ...stop(p, p.look), sit: Boolean(p.sit), ...(p.seat !== undefined ? { seat: p.seat } : {}), ...(p.stall ? { stall: p.stall } : {}) });
    spots = Object.fromEntries(Object.entries(at).map(([name, p]) => [name, Array.isArray(p) ? p.map(spot3) : spot3(p)]));
    const look = (x, z, lx, lz) => stop({ x, z }, { x: lx, z: lz });
    spots.plant = plants(plan).map(([x, z]) => look(x + (x > mid ? -0.7 : 0.7), z + (z < 0 ? 0.35 : -0.35), x, z));
    spots.window = [-d / 2 + 2.6, -d / 2 + 6.6, plan.room.z - plan.room.d / 2 - 2.6].map((z) => look(-w / 2 + 0.55, z, -w, z));
    spots.water = [look(pantry.x + 1.4, pantry.z - pantry.d / 2 + 2, pantry.x + 3, pantry.z - pantry.d / 2 + 2)];
    posts = Object.fromEntries(Object.entries(lookouts(plan)).map(([name, p]) => [name, stop(p, p.look)]));
    matches = []; nextPlay = performance.now() + 4000; nextWander = performance.now() + 2500; nextBoss = performance.now() + 20000;
    nextCanteen = performance.now() + 5000 + Math.random() * 5000;
    nextMart = performance.now() + 8000 + Math.random() * 6000;
    drawScore();
    span = (w + d) * 0.7071;
    controls.target.set(0, 0.6, 0);
    resize();
  }

  const mix = THREE.MathUtils.lerp, ramp = THREE.MathUtils.smoothstep;
  // Walking. An agent goes to the first of: a hand-over, the meeting, a free-time place, the own desk.
  const beside = ({ x, z, face }, dx, dz) => {
    const at = { x: x + dx * Math.cos(face) + dz * Math.sin(face), z: z - dx * Math.sin(face) + dz * Math.cos(face) };
    return stop(at, { x, z });
  };
  // A place to stand, free of walls and furniture, looking at something
  const stop = (at, look) => { const p = route.place(at); return { ...p, face: Math.atan2(look.x - p.x, look.z - p.z) }; };
  function turn(desk, face, dt) {
    const off = Math.atan2(Math.sin(face - desk.face), Math.cos(face - desk.face));
    desk.face += Math.sign(off) * Math.min(Math.abs(off), dt * 7);
    return Math.abs(off) < 0.05;
  }
  function given(desk, trip) {
    trip.given = true;
    if (trip.text) say(desk, trip.text);
    if (desk === you) { // looking at the staff: the boss asks, the agent answers with its real work
      if (trip.ask) say(you, trip.ask, 1500);
      const staff = desks.get(trip.visit);
      if (staff && staff.goal === staff.seat) staff.answer = performance.now() + (calm.matches ? 0 : 1500);
      return;
    }
    const to = trip.toId ? desks.get(trip.toId)?.g : you.g;
    if (calm.matches || !to) return;
    const mesh = sheet.clone(); mesh.visible = false; scene.add(mesh);
    const end = trip.toId ? new THREE.Vector3(0.6, 1.15, 0.78) : new THREE.Vector3(0.92, 1.16, 0.95);
    flights.push({ mesh, from: new THREE.Vector3(desk.at.x + Math.sin(desk.face) * 0.5, 1.5, desk.at.z + Math.cos(desk.face) * 0.5), to: to.localToWorld(end), start: performance.now(), time: 650, high: 0.35 });
  }
  function step(desk, dt) {
    if (calm.matches) { // no walking: just be there
      for (const trip of desk.trips.splice(0)) given(desk, trip);
      desk.life = null;
      const goal = desk.goal = desk.report || desk.meet || desk.seat;
      Object.assign(desk, { at: { x: goal.x, z: goal.z }, face: goal.face, stand: goal === desk.seat ? 0 : 1, speed: 0, path: null });
      return;
    }
    const trip = desk.trips[0], life = !trip && !desk.report && !desk.meet && desk.life && desk.life.from < performance.now() ? desk.life : null, goal = trip || desk.report || desk.meet || life?.steps[life.i] || desk.seat;
    if (goal !== desk.goal) Object.assign(desk, { goal, path: null, act: 0 });
    desk.speed = 0;
    if (Math.hypot(goal.x - desk.at.x, goal.z - desk.at.z) > 0.01) {
      if (desk.stand < 1) { desk.stand = Math.min(1, desk.stand + dt * 2.6); return; }
      if (!desk.path) {
        desk.path = route(desk.at, goal);
        // No way to get there: never through a wall. A paper stays undelivered, else wait here for the next plan.
        if (!desk.path) { if (trip) { desk.trips.shift(); if (trip.text) say(desk, trip.text); } else if (life) desk.life = null; else desk.path = []; return; }
      }
      if (!desk.path.length) return;
      let left = PACE * desk.pace * dt;
      while (left > 0 && desk.path.length) {
        const [next] = desk.path, dx = next.x - desk.at.x, dz = next.z - desk.at.z, far = Math.hypot(dx, dz);
        if (far > 0.05) turn(desk, Math.atan2(dx, dz), dt);
        const go = Math.min(far, left);
        if (far > 0) { desk.at.x += (dx / far) * go; desk.at.z += (dz / far) * go; }
        left -= go;
        if (go === far) desk.path.shift();
      }
      desk.speed = 1; desk.stride += dt * PACE * desk.pace * ((Math.PI * 2) / 1.35); // two steps every 1.35 units, so feet do not slide
      return;
    }
    const faced = turn(desk, goal.face, dt);
    if (trip) {
      desk.act += dt;
      if (desk.act > 0.5 && !trip.given) given(desk, trip);
      if (desk.act > (trip.stay || 1.3)) desk.trips.shift();
    } else if (life) {
      desk.act += dt;
      if (goal.sit && faced) desk.stand = Math.max(0, desk.stand - dt * 2.6);
      if (desk.act > goal.stay && ++life.i === life.steps.length) desk.life = null;
    } else if (goal === desk.seat && faced) {
      desk.stand = Math.max(0, desk.stand - dt * 2.6);
    }
  }
  // Whoever needs the boss gets up and waits in front of the boss's desk until answered. Three fit; more wait at their desks.
  function queueForBoss() {
    const all = [...desks.values()];
    for (const desk of all) if (desk.state !== "asking") desk.report = null;
    for (const desk of all) {
      if (desk.state !== "asking" || desk.report) continue;
      const slot = [0, 1, 2].find((n) => !all.some((d) => d.report?.slot === n));
      if (slot !== undefined) desk.report = { ...beside(you.seat, [0.5, -0.4, -1.2][slot], 2.1), slot };
    }
  }
  // Puts everyone of a discussion around a table. Two discussions fit; more stay at their desks.
  function gather(groups) {
    const places = new Map();
    groups.slice(0, meets.length).forEach((ids, n) => {
      const here = ids.filter((id) => desks.has(id)), { x, z, rx, rz } = meets[n];
      here.forEach((id, i) => {
        const a = -0.4 + (i / here.length) * Math.PI * 2;
        places.set(id, { ...stop({ x: x + Math.cos(a) * rx, z: z + Math.sin(a) * rz }, { x, z }), group: here, turn: i, table: n });
      });
    });
    for (const [id, desk] of desks) {
      const next = places.get(id) || null;
      if (JSON.stringify(next) !== JSON.stringify(desk.meet)) desk.meet = next;
    }
  }

  // Office life: only agents without work do it, and it is only drawing. Work, papers and meetings end it at once.
  const out = (desk) => desk.life !== null || desk.goal !== desk.seat;
  const expects = (desk) => you.trips.some((trip) => trip.visit === desk.id) || [...desks.values()].some((d) => d.trips.some((trip) => trip.toId === desk.id && !trip.given));
  const settled = (desk) => { const goal = desk.life?.steps[desk.life.i]; return Boolean(goal) && goal === desk.goal && !desk.speed && desk.act > 0; };
  const one = (list) => list[Math.floor(Math.random() * list.length)];
  function pick(count) { // random free agents, first those at their desk, else those who play
    const free = [...desks.values()].filter((d) => d.state === "free" && !d.trips.length && !d.meet && !expects(d)).map((d) => [Math.random(), d]).sort((a, b) => a[0] - b[0]).map(([, d]) => d);
    const home = free.filter((d) => !out(d));
    return (home.length ? home : free.filter((d) => d.life?.match && d.life.kind !== "snooker")).slice(0, count);
  }
  const shuffled = (list) => list.map((p) => [Math.random(), p]).sort((a, b) => a[0] - b[0]).map(([, p]) => p);
  const send = (crew, kind, steps, match = null) => crew.forEach((desk, i) => { desk.life = { kind, steps: steps(i), i: 0, from: performance.now() + i * 700, crew: crew.map((d) => d.id), match }; });
  const idleBoss = () => you && !you.life && !you.trips.length && you.goal === you.seat && !you.stand;

  // What a free agent does at the desk, for a while. Everybody has a favourite.
  function fidget(desk, now) {
    const kinds = [null, null, "phone", "game", "stretch", "yawn", "doze", "spin", desk.habit, desk.habit, desk.hobby, desk.hobby, "chat", "window"];
    desk.idle = one(kinds);
    const [from, to] = { stretch: [3, 6], yawn: [3, 5], spin: [4, 8], doze: [10, 25], phone: [12, 40], game: [15, 45] }[desk.idle] || [5, 30];
    desk.idleUntil = now + (from + Math.random() * (to - from)) * 1000;
  }
  // A short walk for no big reason: a plant, a window, some water or a chat at somebody's desk
  function wander(desk) {
    const kind = Math.random() < 0.4 ? desk.hobby : one(["plant", "window", "water", "chat", "gym", "karaoke", "golf", "dart"]);
    if (kind === "chat") {
      const friend = one([...desks.values()].filter((d) => d !== desk && !out(d) && !d.meet));
      if (friend) { send([desk], kind, () => [{ ...beside(friend.seat, -1.45, -0.4), stay: 8 + Math.random() * 12 }]); desk.life.friend = friend.id; }
      return;
    }
    const taken = [...desks.values()].filter((d) => d.life?.kind === kind).map((d) => d.life.steps[0].spot), free = spots[kind].map((p, spot) => ({ ...p, spot })).filter((p) => !taken.includes(p.spot));
    if (free.length) send([desk], kind, () => [{ ...one(free), stay: 6 + Math.random() * 10 }]);
  }
  // Now and then the boss leaves the desk to join in: a kopi, a visit to canteen/mart, or a look at a game with a friendly word
  function bossJoins() {
    const match = one(matches.filter((m) => m.kind !== "snooker"));
    if (match && Math.random() < 0.55) {
      you.life = { kind: "watch", steps: [{ ...posts[match.kind], cheer: true, stay: 10 + Math.random() * 10 }], i: 0, from: performance.now(), crew: ["boss"] };
      return;
    }
    const pickRoom = one(["pantry", "canteen", "mart", "gym", "karaoke", "golf", "dart"]);
    if (pickRoom === "canteen") {
      you.life = { kind: "canteen", steps: [{ ...one(spots.canteenOrder), stay: 4.5 }, { ...posts.canteen, stay: 9 + Math.random() * 8 }], i: 0, from: performance.now(), crew: ["boss"] };
    } else if (pickRoom === "mart") {
      you.life = { kind: "mart", steps: [{ ...one(spots.martBrowse), stay: 5.5 }, { ...spots.martCheckout[0], stay: 4.5 }], i: 0, from: performance.now(), crew: ["boss"] };
    } else if (pickRoom === "pantry") {
      you.life = { kind: "pantry", steps: [{ ...spots.counter[3], stay: 10 + Math.random() * 10 }], i: 0, from: performance.now(), crew: ["boss"] };
    } else {
      you.life = { kind: pickRoom, steps: [{ ...one(spots[pickRoom]), stay: 8 + Math.random() * 10 }], i: 0, from: performance.now(), crew: ["boss"] };
    }
  }

  // ---- snooker: the players walk around the table, aim and shoot. The scores are just for fun.
  function startSnooker(crew) {
    const match = { kind: "snooker", least: 2, left: Infinity, players: crew.map((d) => d.id), names: crew.map((d) => d.name), score: [0, 0], turn: Math.floor(Math.random() * 2), phase: "walk", t: 0, shot: null, colour: false, over: false };
    snooker.balls.forEach(spot); showBalls();
    match.shots = 0;
    matches.push(match);
    send(crew, "snooker", (i) => [{ ...spots.snooker[i], stay: Infinity }], match);
  }
  const showBalls = () => { for (const b of snooker.balls) { b.mesh.visible = b.on; b.mesh.position.set(snooker.x + b.x, 0.9 + R, snooker.z + b.z); } };
  // Back on its own spot, or a little further along when another ball is there
  function spot(b) {
    let [x] = b.at; const z = b.at[1];
    while (x > -HX + R && snooker.balls.some((o) => o !== b && o.on && Math.hypot(o.x - x, o.z - z) < R * 2.1)) x -= 0.1;
    Object.assign(b, { x, z, vx: 0, vz: 0, on: true });
  }
  function aimShot(m, shooter, other) {
    const white = snooker.balls[0], shot = chooseShot(snooker.balls, m.colour), { ux, uz } = shot;
    const x = snooker.x + white.x, z = snooker.z + white.z;
    // Behind the white ball, just off the table, with the cue under the right shoulder
    const edge = (p, u, half) => (Math.abs(u) < 1e-3 ? Infinity : (half + u * p) / Math.abs(u));
    const back = Math.max(0.6, Math.min(edge(white.x, ux, TABLE.w / 2 + 0.24), edge(white.z, uz, TABLE.d / 2 + 0.24)));
    const stand = route.place({ x: x - ux * back - uz * 0.17, z: z - uz * back + ux * 0.17 });
    shooter.life.steps[0] = { ...stand, face: Math.atan2(ux, uz), stay: Infinity };
    const side = other === you ? 1 : -1, wait = spots.snooker[stand.x < snooker.x ? 1 : 0];
    other.life.steps[0] = { ...wait, z: wait.z + side * 0.3, stay: Infinity };
    m.shot = { ...shot, x, z, potted: [] };
  }
  function playSnooker(m, players, dt) {
    const crew = m.players.map((id) => players.find((d) => d.id === id)), shooter = crew[m.turn], other = crew[1 - m.turn];
    if (m.over) { m.t += dt; if (m.t > 5) m.left = 0; return; }
    if (!m.shot) { m.phase = "walk"; aimShot(m, shooter, other); return; }
    if (m.phase === "walk") { if (settled(shooter)) { m.phase = "aim"; m.t = 0; } return; }
    m.t += dt;
    const white = snooker.balls[0];
    if (m.phase === "aim") { if (m.t > STROKE) { m.phase = "roll"; m.t = 0; white.vx = m.shot.ux * m.shot.speed; white.vz = m.shot.uz * m.shot.speed; } return; }
    m.shot.potted.push(...rollBalls(snooker.balls, Math.min(dt, 0.1)));
    showBalls();
    if (m.t < 1.3 || snooker.balls.some((b) => b.on && (b.vx || b.vz))) return;
    // Real rule: a foul scores nothing for the shooter, the opponent gets the penalty: at least 4, or the value of the ball aimed at if higher. The shooter keeps their own score.
    const { potted, value: aimed } = m.shot, foul = potted.includes(white), good = foul ? [] : potted.filter((b) => (m.colour ? b.value > 1 : b.value === 1));
    const penalty = Math.max(4, aimed || 0);
    const points = m.colour ? good[0]?.value || 0 : good.length;
    m.score[m.turn] += points;
    if (foul) m.score[1 - m.turn] += penalty;
    // Callouts: a visit is one player's run of pots with no miss. Break and run = a visit that reaches 10 points.
    m.visit = points ? (m.visit || 0) + points : 0;
    m.maxBehind ??= [0, 0];
    for (const i of [0, 1]) m.maxBehind[i] = Math.max(m.maxBehind[i], m.score[1 - i] - m.score[i]);
    if (m.visit >= 10 && m.visit - points < 10) say(shooter, "Break and run!", 3000);
    for (const b of potted) if (b.value !== 1) spot(b); // the white and the colours come back
    showBalls();
    if (good.some((b) => b.value >= 5)) say(shooter, one(["Fuh! Masuk!", "Tengok tu!", "Cun!"]), 2500);
    else if (foul) say(other, "Foul! Putih masuk.", 2500);
    else if (!points && Math.random() < 0.2) say(other, one(["Haha, lari!", "Giliran saya!", "Sikit lagi tu."]), 2500);
    m.colour = points > 0 && !m.colour;
    if (!points) m.turn = 1 - m.turn;
    m.shot = null;
    if ((!m.colour && !snooker.balls.some((b) => b.on && b.value === 1)) || ++m.shots >= 40) { // the frame is over
      if (m.score[0] === m.score[1]) m.score[m.turn] += 7; // the black decides
      const best = m.score[0] > m.score[1] ? 0 : 1;
      m.over = true; m.t = 0; wins[m.names[best]] = (wins[m.names[best]] || 0) + 1; write("office-snooker", wins);
      // Dish: the winner leads by 20 or more at the end. Reverse dish: the winner was 10 or more behind at some point and still won. Run out: the winner's last visit was unbroken to the end.
      const lines = [];
      if ((m.maxBehind?.[best] ?? 0) >= 10) lines.push("Reverse dish!");
      if (m.score[best] - m.score[1 - best] >= 20) lines.push("Dish!");
      if (m.visit > 0 && m.turn === best) lines.push("Run out!");
      say(crew[best], [...lines, "Menang! \u{1F3C6}"].join(" "), 4000);
    }
  }
  function drawScore() {
    const m = matches.find((x) => x.kind === "snooker");
    const top = Object.entries(wins).sort((a, b) => b[1] - a[1]).slice(0, 3);
    const text = JSON.stringify([m?.names, m?.score, m?.turn, m?.over, top]);
    if (!score || text === scoreText) return;
    scoreText = text;
    const pen = score.map.image.getContext("2d"), write3 = (words, x, y, size, color, align = "center") => { pen.font = `bold ${size}px 'Segoe UI', sans-serif`; pen.fillStyle = color; pen.textAlign = align; pen.fillText(words, x, y, 240); };
    pen.fillStyle = "#12302a"; pen.fillRect(0, 0, 512, 264);
    write3("\u{1F3B1} SNOOKER", 256, 42, 34, "#ffd479");
    if (m) {
      m.names.forEach((name, i) => {
        const x = 130 + i * 252, short = name.length > 13 ? name.slice(name.indexOf("-") + 1) : name;
        write3(short, x, 90, 32, !m.over && m.turn === i ? "#7be0ad" : "#ffffff"); write3(String(m.score[i]), x, 186, 92, "#ffffff"); write3(`Wins ${wins[name] || 0}`, x, 236, 28, "#cfdcdc");
      });
      write3("vs", 256, 160, 28, "#cfdcdc");
    } else {
      write3(top.length ? "Top players" : "Table is free", 256, 90, 30, "#ffffff");
      top.forEach(([name, n], i) => { write3(name, 70, 138 + i * 44, 30, "#ffffff", "left"); write3(`${n} win${n > 1 ? "s" : ""}`, 444, 138 + i * 44, 30, "#7be0ad", "right"); });
    }
    score.map.needsUpdate = true;
  }

  function life(dt) {
    const now = performance.now(), all = [...desks.values()], crowd = [...all, you];
    for (const d of all) {
      if (d.life && (d.state !== "free" || d.trips.length || d.meet || expects(d))) {
        if (d.life.kind === "ps5" && d.bubble.textContent === "playing PS5") { d.bubble.hidden = true; d.bubbleUntil = 0; }
        d.life = null;
      }
      if (now > d.idleUntil) fidget(d, now);
      const pastime = d.state === "free" && !calm.matches && LEISURE[d.life?.kind || d.idle];
      const nextText = pastime ? `${d.baseStatus || "Free"}, ${pastime}` : (d.baseStatus || "Free");
      if (d.status.textContent !== nextText && d.label.dataset.state !== "new") {
        d.status.textContent = nextText;
        d.label.ariaLabel = `${d.name}, ${nextText}`;
        if (d.id === selectedId) syncCard();
      }
    }
    if (you.life && you.trips.length) you.life = null;
    // A match ends when its time is over or when nobody is left to play with
    matches = matches.filter((m) => {
      const players = crowd.filter((d) => d.life?.match === m);
      if (players.length >= m.least) { if (m.kind === "snooker") playSnooker(m, players, dt); else if (players.every(settled)) m.left -= dt; }
      if (players.length >= m.least && m.left > 0) return true;
      for (const d of players) d.life = null;
      return false;
    });
    drawScore();
    if (due("round") && (you.trips.length || round())) done("round");
    if (due("toilet")) {
      const crew = pick(1), busy = all.filter((d) => d.life?.kind === "toilet").map((d) => d.life.steps[0].place), [free] = shuffled(spots.stalls.filter((p) => !busy.includes(p)));
      if (crew.length && free) { send(crew, "toilet", () => [{ ...free, place: free, stay: 9 + Math.random() * 12 }, { ...spots.sink, stay: 4 }]); done("toilet"); }
    }
    if (due("pantry") && !all.some((d) => d.life?.kind === "pantry")) { // alone, or with two to four
      const crew = pick(Math.random() < 0.4 ? 1 : 2 + Math.floor(Math.random() * 3)), seats = shuffled(spots.pantry);
      if (crew.length) { send(crew, "pantry", (i) => [{ ...spots.counter[i], stay: 4 }, { ...seats[i], stay: 30 + Math.random() * 30 }]); done("pantry"); }
    }
    const free = all.filter((d) => d.state === "free"), room = Math.ceil(free.length / 2) - free.filter(out).length; // at least half stay at their desks
    if (now > nextWander) {
      nextWander = now + 3000 + Math.random() * 11000;
      const [desk] = room > 0 ? pick(1) : [];
      if (desk && !out(desk)) wander(desk);
    }
    // Canteen food-court visit loop: order at a stall counter, then sit at a dining table (excluding Opencode-Deepseek & Zen/Zer-Uncen)
    if (now > nextCanteen && room > 0) {
      nextCanteen = now + 20000 + Math.random() * 24000;
      const visitors = all.filter((d) => d.life?.kind === "canteen");
      if (visitors.length < 3) {
        const eligible = pick(Math.min(2, room)).filter((d) => !out(d) && !EXCLUDED_NEW_ROOM(d.name));
        const usedSeats = new Set(visitors.map((d) => d.life.steps[1]?.seatIdx));
        const freeSeats = shuffled(spots.canteenSeat.map((p, seatIdx) => ({ ...p, seatIdx })).filter((p) => !usedSeats.has(p.seatIdx)));
        const freeStalls = shuffled(spots.canteenOrder);
        if (eligible.length && freeSeats.length >= eligible.length) {
          send(eligible, "canteen", (i) => [
            { ...freeStalls[i % freeStalls.length], stay: 4 + Math.random() * 2.5 },
            { ...freeSeats[i], stay: 18 + Math.random() * 16 },
          ]);
        }
      }
    }
    // Kuli Mart convenience-store visit loop: browse chiller/shelves, then pay at checkout counter with clerk (excluding Opencode-Deepseek & Zen/Zer-Uncen)
    if (now > nextMart && room > 0) {
      nextMart = now + 22000 + Math.random() * 26000;
      const shoppers = all.filter((d) => d.life?.kind === "mart");
      if (shoppers.length < 2) {
        const [shopper] = pick(1).filter((d) => !out(d) && !EXCLUDED_NEW_ROOM(d.name));
        if (shopper) {
          const browse = one(spots.martBrowse), pay = spots.martCheckout[shoppers.length % spots.martCheckout.length];
          send([shopper], "mart", () => [
            { ...browse, stay: 5 + Math.random() * 4 },
            { ...pay, stay: 4 + Math.random() * 2.5 },
          ]);
        }
      }
    }
    if (now > nextPlay) {
      nextPlay = now + 6000 + Math.random() * 14000;
      const canSnooker = !matches.some((m) => m.kind === "snooker"), canPs5 = !matches.some((m) => m.kind === "ps5");
      // Snooker and PS5: agent against agent, or against the boss
      if (canPs5 && (!canSnooker || Math.random() < 0.5) && Math.random() < 0.7) {
        const boss = idleBoss() && Math.random() < 0.45, crew = pick(boss ? 1 : 2).filter((d) => !out(d));
        if (boss) crew.push(you);
        if (crew.length === 2) {
          const match = { kind: "ps5", least: 2, left: 35 + Math.random() * 55 };
          matches.push(match);
          send(crew, "ps5", (i) => [{ ...spots.ps5[i], stay: Infinity }], match);
          if (boss) say(you, "Jom PS5!", 3000);
        }
      } else if (canSnooker && Math.random() < 0.65) {
        const boss = idleBoss() && Math.random() < 0.5, crew = pick(boss ? 1 : 2).filter((d) => !out(d));
        if (boss) crew.push(you);
        if (crew.length === 2) { startSnooker(crew); if (boss) say(you, "Jom snooker!", 3000); }
      } else {
        const open = shuffled([["cards", 2, 4], ["football", 2, 2], ["ps5", 2, 2]]).filter(([kind, least]) => least <= room && !matches.some((m) => m.kind === kind))[0];
        if (open) {
          const [kind, least, most] = open, crew = pick(Math.min(room, least + Math.floor(Math.random() * (most - least + 1))));
          if (crew.length >= least && !crew.some(out)) { const match = { kind, least, left: 30 + Math.random() * 60 }, at = spots[kind]; matches.push(match); send(crew, kind, (i) => [{ ...at[i], stay: Infinity }], match); }
        }
      }
    }
    if (now > nextBoss) { nextBoss = now + 25000 + Math.random() * 45000; if (idleBoss()) bossJoins(); }
    // A cubicle door opens inwards for someone who comes or goes, and closes behind whoever is in
    for (const s of stalls) {
      const here = all.filter((d) => Math.abs(d.at.x - s.x) < 0.5 && d.at.z < s.z + 2.1), taken = here.some((d) => settled(d) && d.life.kind === "toilet" && d.life.i === 0), want = here.length && !taken ? 1 : 0;
      s.open += Math.sign(want - s.open) * Math.min(Math.abs(want - s.open), dt * 4);
      s.door.rotation.y = s.open * 1.5; s.light.color.set(taken ? "#e5484d" : "#3ecf82");
    }
    const playing = all.some((d) => d.life?.kind === "football" && settled(d)), u = now / 1000;
    if (playing) football.ball.position.set(football.x + Math.sin(u * 3.1) * 0.5 + Math.sin(u * 7.3) * 0.15, 0.99, football.z + Math.sin(u * 4.7) * 0.28);
    // PS5 corner: update resting controllers, console LED, animated TV screen and playing PS5 bubble/status
    if (ps5) {
      const ps5Players = crowd.filter((d) => d.life?.kind === "ps5" && settled(d));
      for (const d of ps5Players) {
        const cur = d.life.steps[d.life.i];
        if (!cur.announced) { cur.announced = true; say(d, "playing PS5", 5000); }
      }
      const takenSeats = new Set(ps5Players.map((d) => d.life.steps[d.life.i].seat));
      ps5.pads.forEach((pad, i) => { pad.visible = !takenSeats.has(i); });
      const active = ps5Players.length > 0;
      ps5.led.color.set(active ? "#33a8ff" : "#ff9e2c");
      if (active) {
        if (!ps5.active || now - ps5.drawnAt > 80) {
          ps5.active = true; ps5.drawnAt = now;
          drawPs5Screen(ps5.screen.map.image, true, u);
          ps5.screen.map.needsUpdate = true;
        }
      } else if (ps5.active) {
        ps5.active = false;
        drawPs5Screen(ps5.screen.map.image, false, 0);
        ps5.screen.map.needsUpdate = true;
      }
      const bossTag = you.life?.kind === "ps5" ? "You, the boss · playing PS5" : "You, the boss";
      if (you.label.textContent !== bossTag) you.label.textContent = bossTag;
    }
  }
  // Puts a hand on a point in the room: bends the elbow to the right length, then turns the shoulder to it
  const UPPER = 0.29, FORE = 0.275, point = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
  function reach(body, arm, target, share) {
    const to = body.worldToLocal(point.copy(target)).sub(arm.shoulder.position), far = Math.min(UPPER + FORE - 0.005, Math.max(0.16, to.length()));
    const bend = Math.acos(Math.max(-1, Math.min(1, (far * far - UPPER * UPPER - FORE * FORE) / (2 * UPPER * FORE))));
    const have = new THREE.Vector3(0, -UPPER - FORE * Math.cos(bend), FORE * Math.sin(bend)).normalize();
    arm.shoulder.quaternion.slerp(new THREE.Quaternion().setFromUnitVectors(have, to.normalize()), share);
    arm.elbow.rotation.set(mix(arm.elbow.rotation.x, -bend, share), 0, 0);
  }
  // The cue: upright at the side while waiting or walking. To shoot, the player bends down slowly, takes a
  // few practice strokes, draws back, follows through and stands up again.
  function holdCue(desk, t) {
    const m = desk.life?.match, { body, cue } = desk;
    cue.visible = desk.life?.kind === "snooker";
    if (!cue.visible) return;
    const mine = m.players[m.turn] === desk.id && settled(desk) && !m.over && m.shot;
    const down = !mine ? 0 : m.phase === "aim" ? ramp(m.t, 0, 0.8) : m.phase === "roll" ? 1 - ramp(m.t, 0.7, 1.3) : 0;
    const face = body.g.rotation.y, at = (x, y, z) => new THREE.Vector3(desk.at.x + x * Math.cos(face) + z * Math.sin(face), y, desk.at.z - x * Math.sin(face) + z * Math.cos(face));
    const upright = at(-0.42, 0.9, 0.18);
    if (!down) {
      if (!desk.speed) arms(body, -0.45, -0.6, -0.1, -0.15, 0.08);
      cue.position.copy(upright); cue.quaternion.identity();
      if (m.over && m.score[m.players.indexOf(desk.id)] === Math.max(...m.score)) arms(body, -0.4, -0.2, -2.8, -0.2, 0.3);
      return;
    }
    const { x, z, ux, uz } = m.shot;
    // How far the tip is behind the white ball
    let gap = 0.07;
    if (m.phase === "aim") {
      if (m.t < 1.9) gap += Math.max(0, Math.sin((m.t - 0.8) * 8)) * 0.16 * ramp(m.t, 0.8, 1);
      else if (m.t < 2.35) gap += 0.24 * ramp(m.t, 1.9, 2.25);
      else gap = mix(0.31, -0.03, ramp(m.t, 2.35, STROKE));
    } else gap = mix(-0.03, -0.2, ramp(m.t, 0, 0.25));
    const tip = new THREE.Vector3(x - ux * (R + gap), 0.9 + R, z - uz * (R + gap)), along = new THREE.Vector3(ux, -0.11, uz).normalize();
    cue.position.copy(tip).addScaledVector(along, -0.88).lerp(upright, 1 - down);
    cue.quaternion.setFromUnitVectors(UP, along).slerp(new THREE.Quaternion(), 1 - down);
    body.body.rotation.set(0.95 * down, 0, 0); body.head.rotation.set(-0.75 * down, 0, 0);
    body.body.updateWorldMatrix(true, false);
    // One hand bridges near the ball, the other holds the butt and moves with the stroke
    const feet = Math.max(0.3, (x - desk.at.x) * ux + (z - desk.at.z) * uz), grip = Math.min(1.55, Math.max(0.6, feet - 0.1)), bridge = Math.max(0.2, grip - 0.6);
    const onCue = (far) => new THREE.Vector3(x - ux * far, 0.9 + R + 0.11 * far, z - uz * far);
    reach(body.body, body.left, onCue(bridge), down);
    reach(body.body, body.right, onCue(grip + gap), down);
  }
  // What someone does with the hands at a free-time place
  function leisure(desk, t, p) {
    const { body, life } = desk, { left, right, head } = body, s = Math.sin, { kind } = life;
    if (kind === "toilet" && life.i === 0) { arms(body, -0.72, -1.25, -0.72 + s(p * 3) * 0.05, -1.25, -0.2); desk.gadget.visible = true; head.rotation.x = 0.3; }
    else if (kind === "toilet") { arms(body, -0.85 + s(p * 9) * 0.1, -0.45, -0.85 - s(p * 9) * 0.1, -0.45, -0.28); head.rotation.x = 0.22; }
    else if (kind === "pantry" && life.i === 0) { arms(body, -0.6, -0.6, -1.15 + s(p * 3) * 0.15, -0.4, 0.05); head.rotation.x = 0.12; }
    else if (kind === "pantry") {
      const lift = drinking((p % 9) / 4)[1], talkers = life.crew.filter((id) => { const d = desks.get(id); return d?.life?.kind === "pantry" && d.life.i === 1 && settled(d); });
      arms(body, -0.55, -0.95, -0.55, -0.95, 0.1); aim(right, 1, 1, lift);
      desk.mug.visible = true; desk.mug.position.set(mix(0.5, 0.03, lift), mix(0.5, 0.9, lift), mix(0.6, 0.36, lift)); desk.mug.rotation.x = -0.9 * lift;
      if (talkers.length > 1 && talkers[Math.floor(t / 3) % talkers.length] === desk.id && !lift) {
        left.shoulder.rotation.x = -0.85 + s(p * 5) * 0.28; left.elbow.rotation.x = -0.9 + s(p * 4) * 0.3; head.rotation.set(s(p * 6) * 0.05, s(p * 1.4) * 0.4, 0);
        desk.talk.visible = true; desk.talk.position.set(desk.at.x + 0.4, 2.1 + s(p * 5) * 0.03, desk.at.z - 0.4);
      } else head.rotation.set(-0.12 * lift, s(p * 0.7) * 0.3 * (1 - lift), 0);
    } else if (kind === "cards") {
      const play = ramp(p % 6, 0.2, 0.7) * (1 - ramp(p % 6, 1, 1.6)); // puts a card on the table now and then
      arms(body, -0.95, -0.95, mix(-0.8, -1.35, play), mix(-1.1, -0.25, play), -0.2); desk.fan.visible = true;
      head.rotation.set(0.16 - 0.1 * play, s(p * 0.8) * 0.45, 0);
    } else if (kind === "snooker") { // holdCue() does it
    } else if (kind === "window") {
      arms(body, 0.55, -0.55, 0.55, -0.55, 0.4); head.rotation.set(-0.1, s(p * 0.5) * 0.5, 0);
    } else if (kind === "plant") {
      arms(body, -0.1, -0.2, -0.95 + s(p * 1.6) * 0.12, -0.45, -0.05); body.body.rotation.x = 0.16; head.rotation.x = 0.25;
      desk.mug.visible = true; desk.mug.position.set(0.3, 0.3, 0.55); desk.mug.rotation.set(0.9 + s(p * 1.6) * 0.2, 0, 0);
    } else if (kind === "water") {
      const lift = drinking((p % 6) / 4)[1];
      arms(body, -0.1, -0.2, -0.55, -0.95, 0.05); aim(right, 1, 1, lift);
      desk.mug.visible = true; desk.mug.position.set(mix(0.5, 0.03, lift), mix(0.5, 0.9, lift), mix(0.6, 0.36, lift)); desk.mug.rotation.set(-0.9 * lift, 0, 0);
    } else if (kind === "chat" || kind === "watch") {
      const speak = Math.floor((t + (desk.phase || 0)) / 3) % 2 === 0;
      if (speak) { arms(body, -0.75 + s(p * 5) * 0.3, -1.05 + s(p * 4) * 0.3, -0.1, -0.3, -0.05); head.rotation.set(s(p * 6) * 0.06, s(p * 1.4) * 0.25, 0); desk.talk.visible = true; desk.talk.position.set(desk.at.x + 0.45, 2.15 + s(p * 5) * 0.03, desk.at.z - 0.45); }
      else if (kind === "watch" && p % 8 < 2) { arms(body, -1.2, -1.5 + s(p * 16) * 0.2, -1.2, -1.5 - s(p * 16) * 0.2, -0.25); head.rotation.x = -0.1; } // claps
      else { arms(body, -0.55, -1.75, -0.6, -1.6, 0.5); head.rotation.x = Math.max(0, s(p * 2.6)) * 0.14; }
    } else if (kind === "football") {
      const fast = 8;
      arms(body, -0.72 + s(p * fast) * 0.12, -0.55 + s(p * fast * 0.7) * 0.2, -0.72 + s(p * fast * 0.8 + 2) * 0.12, -0.55 + s(p * fast * 0.9) * 0.2, 0.06);
      body.body.rotation.set(0.14, s(p * 2.1) * 0.12, s(p * 2.7) * 0.05); head.rotation.x = 0.28;
    } else if (kind === "ps5") {
      const fast = 7.5;
      arms(body, -0.76 + s(p * fast) * 0.06, -1.08 + s(p * fast * 1.1) * 0.08, -0.76 + s(p * fast + 1.4) * 0.06, -1.08 + s(p * fast * 0.9 + 1) * 0.08, -0.18);
      body.body.rotation.set(0.14 + s(p * 2.2) * 0.04, s(p * 1.8) * 0.07, s(p * 2.9) * 0.06);
      head.rotation.set(0.08 + s(p * 3.1) * 0.05, s(p * 1.9) * 0.14, s(p * 2.5) * 0.05);
      desk.pad.visible = true;
      desk.pad.position.set(s(p * 2.9) * 0.02, 0.42 + s(p * 6.5) * 0.015, 0.42);
      desk.pad.rotation.set(0.45 + s(p * 5) * 0.08, s(p * 2.6) * 0.12, s(p * 3.4) * 0.14);
    } else if (kind === "gym") {
      // Three stations: treadmill (0), bench press (1), cross trainer (2)
      const station = life.steps[0].spot;
      if (station === 1) { const press = (1 + s(p * 2.4)) / 2; arms(body, mix(-0.9, -1.5, press), mix(-1.5, -0.2, press), mix(-0.9, -1.5, press), mix(-1.5, -0.2, press), 0.1); head.rotation.set(-0.1, 0, 0); }
      else if (station === 2) { arms(body, -0.7 + s(p * 2.4) * 0.5, -0.7, -0.7 - s(p * 2.4) * 0.5, -0.7, 0.1); body.body.rotation.x = 0.2; head.rotation.x = 0.25; }
      else { arms(body, -0.5 + s(p * 4) * 0.4, -0.9, -0.5 - s(p * 4) * 0.4, -0.9, 0.12); body.body.rotation.x = 0.08 + Math.abs(s(p * 4)) * 0.03; head.rotation.set(0.1, 0, 0); }
    } else if (kind === "karaoke") {
      // Singing into a hand mic, swaying with the beat
      arms(body, -0.25 + s(p * 1.6) * 0.08, -0.5, -1.05 + s(p * 1.2) * 0.05, -1.5, 0.15);
      body.body.rotation.z = s(p * 1.3) * 0.06; head.rotation.set(-0.15, s(p * 0.9) * 0.3, 0);
    } else if (kind === "golf") {
      // Putting: a short swing of the right arm while looking down at the ball
      arms(body, -0.6, -0.9, -0.55 + s(p * 1.4) * 0.45, -1.0, 0.1); body.body.rotation.x = 0.3; head.rotation.x = 0.45;
    } else if (kind === "dart") {
      // Throwing: a snap of the arm every few seconds
      const throwing = ramp(p % 4, 0.3, 0.6) * (1 - ramp(p % 4, 0.9, 1.4));
      arms(body, -0.6, -0.9, mix(-0.5, -1.9, throwing), mix(-1.2, -0.1, throwing), 0.1); body.body.rotation.x = 0.12; head.rotation.x = 0.1;
    } else if (kind === "canteen" && life.i === 0) {
      // Ordering at a food-court stall counter: looks up at menu board and gestures to stall staff
      arms(body, -0.45, -0.8, -1.05 + s(p * 3.2) * 0.18, -0.45, 0.08);
      head.rotation.set(-0.18 + s(p * 1.4) * 0.08, s(p * 1.1) * 0.25, 0);
    } else if (kind === "canteen") {
      // Sitting at a food-court table enjoying food/drinks and chatting
      const lift = drinking((p % 8) / 4)[1];
      arms(body, -0.62 + s(p * 2.6) * 0.08, -0.95, -0.62, -0.95, 0.08); aim(right, 1, 1, lift);
      if (desk.mug) { desk.mug.visible = true; desk.mug.position.set(mix(0.44, 0.03, lift), mix(0.48, 0.9, lift), mix(0.56, 0.36, lift)); desk.mug.rotation.x = -0.9 * lift; }
      head.rotation.set(0.1 - 0.16 * lift, s(p * 0.9) * 0.32 * (1 - lift), 0);
    } else if (kind === "mart" && life.i === 0) {
      // Browsing Kuli Mart chiller, onigiri or cup-noodle shelves
      arms(body, -0.35, -0.7, -0.95 + s(p * 2.2) * 0.2, -0.55 + s(p * 2.2) * 0.15, 0.06);
      head.rotation.set(s(p * 1.3) * 0.12, s(p * 0.9) * 0.36, 0);
    } else if (kind === "mart") {
      // Checking out at Kuli Mart counter with the clerk
      arms(body, -0.45, -0.85, -1.0 + s(p * 3.6) * 0.15, -0.45, 0.06);
      head.rotation.set(0.05 + Math.max(0, s(p * 2.8)) * 0.1, s(p * 1.2) * 0.15, 0);
    }
  }

  // Gentle idle loop for Canteen stall staff and Kuli Mart clerk (stirring, serving, scanning, greeting nearby visitors)
  // Each person has a slow idle pose, turns the head to a visitor who comes close, and every 11 seconds does a short flourish
  // (a tray presented, a scan at the till, a taste from the pot). The timing differs for each person through its phase.
  const blend = (a, b, k) => a + (b - a) * k;
  function poseStaff(t) {
    const s = Math.sin;
    for (const st of staffNpc) {
      const p = t + st.phase;
      let near = null, best = 5.5;
      for (const d of [...desks.values(), ...(you ? [you] : [])]) { const dist = Math.hypot(d.at.x - st.x, d.at.z - st.z); if (dist < best) { best = dist; near = d; } }
      const nearby = best < 2.3;
      let aim = near ? Math.atan2(near.at.x - st.x, near.at.z - st.z) - st.face : 0;
      while (aim > Math.PI) aim -= 2 * Math.PI;
      while (aim < -Math.PI) aim += 2 * Math.PI;
      st.look = (st.look ?? 0) + (Math.max(-1.1, Math.min(1.1, aim)) - (st.look ?? 0)) * 0.08; // smooth turn towards the visitor
      const k = (t + st.phase * 6) % 11, flo = k < 2.4 ? Math.sin(Math.PI * k / 2.4) : 0; // 0 to 1 and back, over 2.4 seconds
      let l, le, r, re, hx, hy;
      if (st.role === "clerk") {
        // Kuli Mart clerk: scans items at the till when a shopper arrives, else tidies the counter calmly
        const speed = nearby ? 5.2 : 1.8;
        l = -0.62 + s(p * speed) * 0.16; le = -0.85 + s(p * speed) * 0.15;
        r = blend(-0.75 + s(p * speed + 1.2) * 0.22, -1.25 + s(p * 9) * 0.12, flo); re = blend(-0.78, -1.35, flo); // flourish: scan, wrist bobbing
        hx = nearby ? 0.04 : 0.12; hy = s(p * 0.8) * 0.28;
      } else if (st.role === "noodles") {
        // Stirring the noodle soup pot; now and then a taste from the spoon, held to the mouth
        l = -0.5; le = -0.8;
        r = blend(-0.95 + s(p * 3.8) * 0.16, -1.7, flo); re = blend(-0.65 + Math.cos(p * 3.8) * 0.18, -2.15, flo);
        hx = (nearby ? -0.02 : 0.14) - 0.12 * flo; hy = s(p * 0.7) * 0.22;
      } else {
        // Serving food and coffee behind the counter; now and then presents a tray across the counter
        const rate = nearby ? 4.4 : 2.1;
        l = blend(-0.65 + s(p * rate) * 0.14, -1.0, flo); le = blend(-0.85, -1.25, flo);
        r = blend(-0.78 + s(p * rate + 1.6) * 0.18, -1.0, flo); re = blend(-0.72, -1.25, flo);
        hx = nearby ? 0.02 : 0.1; hy = s(p * 0.9) * 0.26;
      }
      arms(st, l, le, r, re, 0.08);
      st.head.rotation.set(hx, best < 4.5 ? st.look : hy, 0);
      st.body.rotation.set(0.04 + flo * 0.07, s(p * 0.6) * 0.05, 0); // a small bow during the flourish
      st.eyes.scale.y = t && p % 4.7 < 0.13 ? 0.1 : 1;
    }
  }

  // Drinking takes 4 seconds: reach for the bottle, lift it to the mouth, put it back. "u" goes from 0 to 1.
  const drinking = (u) => (u < 1 ? [ramp(u, 0, 0.18) * (1 - ramp(u, 0.84, 1)), ramp(u, 0.18, 0.4) * (1 - ramp(u, 0.64, 0.84))] : [0, 0]);
  function aim({ shoulder, elbow }, side, reach, lift) {
    const turn = shoulder.rotation;
    turn.x = mix(mix(turn.x, -1.84, reach), -2.2, lift);
    turn.z = mix(mix(turn.z, side * 0.31, reach), side * -0.35, lift);
    elbow.rotation.x = mix(mix(elbow.rotation.x, 0, reach), 0, lift);
  }
  // Moves the bottle from its resting place until its opening is at the mouth. The cap is off while it moves.
  function carry(drink, [x, y, z], mouth, lift) {
    const tilt = -1.7 * lift;
    drink.position.set(mix(x, 0, lift), mix(y, 1.43 - OPENING * Math.cos(-1.7), lift), mix(z, mouth + OPENING * Math.sin(1.7), lift));
    drink.rotation.set(tilt, 0.5 * (1 - lift), 0);
    drink.userData.cap.visible = lift < 0.02;
  }
  const arms = ({ left, right }, l, le, r, re, out = 0.08) => {
    left.shoulder.rotation.set(l, 0, out); right.shoulder.rotation.set(r, 0, -out);
    left.elbow.rotation.set(le, 0, 0); right.elbow.rotation.set(re, 0, 0);
  };

  // Poses. "t" is the time in seconds, 0 when the user prefers no motion.
  function pose(desk, t) {
    const { body, state, goal } = desk, s = Math.sin, p = t + desk.phase;
    const { left, right, head } = body, trip = desk.trips[0], away = desk.stand > 0 || goal !== desk.seat;
    let reach = 0, lift = 0;
    const swing = desk.speed ? s(desk.stride) * STRIDE : 0;
    body.g.position.set(desk.at.x, 0, desk.at.z); body.g.rotation.y = desk.face;
    body.body.rotation.set(0, 0, 0); head.rotation.set(0, 0, 0);
    legsTo(body, desk.stand, swing);
    const atSeat = Math.hypot(desk.at.x - desk.seat.x, desk.at.z - desk.seat.z) < 0.02, funny = !away && state === "free" && t ? desk.idle : null;
    desk.chair.position.z = -0.45 * (atSeat ? Math.min(1, desk.stand * 1.5) : 1); // pushed back when its owner gets up
    desk.doc.visible = Boolean(trip && !trip.given); desk.doc.position.z = 0.44;
    desk.phone.visible = desk.talk.visible = desk.gadget.visible = desk.fan.visible = desk.mug.visible = desk.pad.visible = false;
    desk.chair.rotation.y = 0; desk.mug.rotation.set(0, 0, 0);
    const busy = state === "working" && !away;
    if (away) {
      if (trip && desk.act) { // hands the paper over
        const out = ramp(desk.act, 0.1, 0.45) * (1 - ramp(desk.act, 0.7, 1.1));
        arms(body, mix(-0.55, -1.25, out), mix(-0.95, -0.2, out), mix(-0.55, -1.25, out), mix(-0.95, -0.2, out), 0.18);
        desk.doc.position.z = 0.44 + 0.16 * out; head.rotation.x = 0.12 * out;
      } else if (desk.doc.visible) arms(body, -0.55 + swing * 0.08, -0.95, -0.55 - swing * 0.08, -0.95, 0.18);
      else if (desk.speed) arms(body, swing * 0.67, -0.22, -swing * 0.67, -0.22, -0.06);
      else arms(body, -0.05, -0.2, -0.05, -0.2, -0.06);
      if (desk.speed) body.body.rotation.x = 0.06;
      if (settled(desk)) leisure(desk, t, p);
      if (desk.report && goal === desk.report && !desk.speed) { // pressing the boss for an answer: hops and waves, then points and leans in
        if (p % 6 < 4) {
          arms(body, -0.55, -0.9, -2.95, -0.1, 0.1); right.shoulder.rotation.z = 0.12 + s(p * 10) * 0.38; head.rotation.x = -0.12;
          body.g.position.y = Math.abs(s(p * 7)) * 0.1;
        } else {
          arms(body, -0.3, -1.5, -1.35 + s(p * 12) * 0.22, -0.25, 0.3); body.body.rotation.x = 0.16; head.rotation.set(0.05, s(p * 9) * 0.16, 0);
        }
      }
      if (goal === desk.meet && !desk.speed && desk.stand === 1) {
        // Everyone gets a turn to talk, the others look at the speaker and nod.
        const talking = desk.meet.group[Math.floor(t / 3) % desk.meet.group.length], speaker = desks.get(talking);
        if (talking === desk.id) {
          arms(body, -0.75 + s(p * 5) * 0.3, -1.05 + s(p * 4 + 1) * 0.35, -0.75 + s(p * 5 + 2.2) * 0.3, -1.05 + s(p * 4 + 3) * 0.35, -0.12);
          head.rotation.set(s(p * 6) * 0.06, s(p * 1.4) * 0.4, 0); body.body.rotation.y = s(p * 1.4) * 0.12;
          desk.talk.visible = true; desk.talk.position.set(desk.at.x + 0.45, 2.15 + s(p * 5) * 0.03, desk.at.z - 0.45);
        } else {
          arms(body, -0.55, -1.75, -0.6, -1.6, 0.5); // arms folded
          const look = Math.atan2(speaker.at.x - desk.at.x, speaker.at.z - desk.at.z) - desk.face;
          head.rotation.y = Math.max(-0.7, Math.min(0.7, Math.atan2(s(look), Math.cos(look)))); head.rotation.x = Math.max(0, s(p * 2.6)) * 0.12;
        }
      }
    } else if (busy) {
      // Busy: types fast, goes through papers, types again, takes a call while typing.
      const part = p % 15, paper = t ? ramp(part, 5.5, 6) * (1 - ramp(part, 7.8, 8.3)) : 0, call = t ? ramp(part, 11, 11.5) * (1 - ramp(part, 14.2, 14.7)) : 0;
      arms(body, -0.78 + s(p * 19) * 0.07, -0.75 + s(p * 19) * 0.2, -0.78 + s(p * 19 + 2.6) * 0.07, -0.75 + s(p * 19 + 2.6) * 0.2, 0.12);
      right.shoulder.rotation.x = mix(right.shoulder.rotation.x, -1.15 + s(p * 7) * 0.22, paper); right.shoulder.rotation.z = mix(-0.12, 0.42, paper); right.elbow.rotation.x = mix(right.elbow.rotation.x, -0.35 + s(p * 7 + 1) * 0.25, paper);
      left.shoulder.rotation.x = mix(left.shoulder.rotation.x, -1.9, call); left.shoulder.rotation.z = mix(0.12, -0.35, call); left.elbow.rotation.x = mix(left.elbow.rotation.x, -1.5, call);
      desk.phone.visible = call > 0.5;
      head.rotation.set(0.17 + s(p * 9) * 0.025, s(p * 2.3) * 0.17 * (1 - paper) + 0.5 * paper, -0.12 * call);
      body.body.rotation.set(0.11 + s(p * 4.5) * 0.02, 0.14 * paper, s(p * 3) * 0.015);
      desk.pile.scale.y = 1 + (1 - ((p * 0.07) % 1)) * 1.8; // work gets done, then more comes in
    } else if (state === "asking") {
      arms(body, -0.7, -0.8, -2.95, -0.1, 0.1);
      right.shoulder.rotation.z = 0.12 + s(p * 5) * 0.16;
      head.rotation.x = -0.08;
    } else if (funny === "phone") {
      arms(body, -0.78, -1.15, -0.78 + s(p * 4) * 0.06, -1.15 + s(p * 8) * 0.05, -0.2); desk.gadget.visible = true;
      head.rotation.set(0.32, s(p * 0.5) * 0.08, 0); body.body.rotation.x = -0.06;
      if (p % 11 < 1.6) head.rotation.x = 0.1 + Math.abs(s(p * 9)) * 0.08; // laughs at something
    } else if (funny === "stretch") {
      arms(body, -2.95, -0.15, -2.95, -0.15, 0.4 + s(p * 1.5) * 0.15); body.body.rotation.set(-0.2, 0, s(p * 1.2) * 0.12); head.rotation.x = -0.25;
    } else if (funny === "yawn") {
      arms(body, -0.5, -1, -1.45, -2.1, -0.12); head.rotation.x = -0.2 - Math.max(0, s(p * 1.6)) * 0.2; body.body.rotation.x = -0.12;
    } else if (funny === "doze") {
      arms(body, -0.3, -0.55, -0.3, -0.55, 0.05); body.body.rotation.set(0.14 + s(p * 1.1) * 0.03, 0, 0.06);
      head.rotation.set(0.42 + (p % 7 < 6 ? (p % 7) * 0.035 : 0), 0, 0.18); // the head sinks, then jerks up
    } else if (funny === "spin") {
      const swing = s(p * 2.1) * 1.15;
      arms(body, -0.35, -0.6, -0.35, -0.6, 0.45); body.g.rotation.y = desk.face + swing; desk.chair.rotation.y = swing; head.rotation.x = -0.15;
    } else if (funny === "game") {
      arms(body, -0.8 + s(p * 13) * 0.05, -0.75 + s(p * 15) * 0.12, -0.8 + s(p * 5) * 0.08, -0.75, 0.12);
      body.body.rotation.set(0.12, 0, s(p * 2.4) * 0.1); head.rotation.set(0.08, 0, s(p * 2.4) * 0.12);
      if (p % 13 > 11.8) arms(body, -2.7, -0.3, -2.7, -0.3, 0.3); // wins
    } else {
      // Free or waiting: looks around, and the free ones drink from their bottle now and then.
      arms(body, -0.5, -1, -0.5, -1);
      if (state === "free" && t) [reach, lift] = drinking((p % 14) / 4);
      head.rotation.y = s(p * 0.45) * 0.32 * (1 - reach); head.rotation.x = -0.12 * lift;
      body.body.rotation.x = -0.05 + s(p * 1.3) * 0.012;
      aim(left, -1, reach, lift);
    }
    holdCue(desk, t);
    const visitor = !away && state === "free" && [...desks.values()].find((d) => d.life?.friend === desk.id && settled(d));
    if (visitor) { // turns to whoever came for a chat
      const look = Math.atan2(visitor.at.x - desk.at.x, visitor.at.z - desk.at.z) - desk.face;
      head.rotation.set(Math.max(0, s(p * 2.6)) * 0.1, Math.max(-1.1, Math.min(1.1, Math.atan2(s(look), Math.cos(look)))), 0);
    }
    if (!busy) desk.pile.scale.y = 1;
    if (funny === "game") { desk.screen.color.setHSL((p * 0.23) % 1, 0.75, 0.62); desk.logo.color.copy(desk.screen.color); desk.gaming = true; }
    else if (desk.gaming) { desk.gaming = false; desk.screen.color.set(state === "working" ? "#bff3e4" : "#3b4446"); desk.logo.color.set(state === "working" ? "#ffffff" : "#8f989b"); }
    // A small picture above the head, now and then, tells what it is
    const kind = funny || (state === "free" && settled(desk) && desk.life.kind);
    desk.mood.visible = Boolean(kind) && t > 0 && p % 9 < 4 && !desk.talk.visible && desk.bubble.hidden && desk.id !== selectedId;
    if (desk.mood.visible) { desk.mood.material.map = glyph(kind); desk.mood.position.set(desk.at.x + 0.42, 2.05 + RISE * desk.stand + s(p * 2) * 0.04, desk.at.z - 0.42); }
    if (!away && you?.act && !you.speed && you.trips[0]?.visit === desk.id) { // looks up at the boss
      const look = Math.atan2(you.at.x - desk.at.x, you.at.z - desk.at.z) - desk.face;
      head.rotation.set(-0.12, Math.max(-1.1, Math.min(1.1, Math.atan2(s(look), Math.cos(look)))) * ramp(you.act, 0.4, 0.9), 0);
    }
    desk.notes.forEach((note, i) => { // small signs rise from the laptop while the agent works
      const u = (p * 0.36 + i / 3) % 1;
      note.visible = busy && (t > 0 || i === 0);
      note.position.set(-0.3 + s(p + i * 2) * 0.08, 1.45 + u * 1.2, 1.1); note.material.opacity = t ? Math.min(1, s(u * Math.PI) * 1.6) : 1;
    });
    carry(desk.cup, REST, 0.17, lift);
    body.eyes.scale.y = (funny === "doze") || (t && p % 4.3 < 0.13) ? 0.1 : 1;
  }
  function poseYou(t) {
    const s = Math.sin, { body: b, seat, goal } = you, { left, right, head } = b, trip = you.trips[0], away = you.stand > 0 || goal !== seat;
    // Boss alternates between a Nanostix puff (right hand) and H.A.I COFFEE sip (left hand) while at the desk
    const cycle = t % 11.5;
    const v = !away && t && cycle >= 0.3 && cycle < 6.8 ? (cycle - 0.3) / 6.5 : 0;
    const reachV = v ? ramp(v, 0, 0.12) * (1 - ramp(v, 0.54, 0.66)) : 0;
    const liftV = v ? ramp(v, 0.12, 0.25) * (1 - ramp(v, 0.44, 0.56)) : 0;
    const inhale = v ? ramp(v, 0.22, 0.28) * (1 - ramp(v, 0.43, 0.48)) : 0;
    const exhale = v > 0.44 ? (v - 0.44) / 0.56 : 0;
    const [reach, lift] = !away && t && cycle >= 7.2 ? drinking((cycle - 7.2) / 4) : [0, 0];
    const swing = you.speed ? s(you.stride) * STRIDE : 0;
    b.g.position.set(you.at.x, 0, you.at.z); b.g.rotation.y = you.face;
    b.body.rotation.set(0, 0, 0); head.rotation.set(0, 0, 0);
    legsTo(b, you.stand, swing);
    const atSeat = Math.hypot(you.at.x - seat.x, you.at.z - seat.z) < 0.02;
    you.chair.position.z = -0.45 * (atSeat ? Math.min(1, you.stand * 1.5) : 1);
    you.mug.visible = you.talk.visible = you.pad.visible = false; you.mug.rotation.set(0, 0, 0);
    if (away) {
      arms(b, 0.62, -0.5, 0.62, -0.5, 0.42); // hands behind the back
      b.body.rotation.x = -0.04;
      if (you.speed) head.rotation.y = s(t * 1.3) * 0.45; // looks around on the way
      else if (trip && you.act) {
        const point = t ? ramp(you.act, 1, 1.4) * (1 - ramp(you.act, 2.6, 3)) : 0;
        right.shoulder.rotation.x = mix(0.62, -1.15 + s(t * 7) * 0.12, point); right.shoulder.rotation.z = mix(-0.42, 0.1, point); right.elbow.rotation.x = mix(-0.5, -0.25, point);
        head.rotation.x = 0.14 + Math.max(0, s(t * 5)) * 0.12 * ramp(you.act, 3, 3.4);
      }
    } else {
      // At the desk: types calmly, puffs Nanostix with right hand, or sips coffee with left hand.
      arms(b, -0.74 + s(t * 6) * 0.04, -0.8 + s(t * 6) * 0.08, -0.74 + s(t * 6 + 2) * 0.04, -0.8 + s(t * 6 + 2) * 0.08, 0.12);
      aim(left, -1, reach, lift);
      aim(right, 1, reachV, liftV);
      const calmHead = 1 - Math.max(reach, reachV);
      const tiltBack = exhale ? Math.sin(Math.min(1, exhale * 1.5) * Math.PI) * 0.16 : 0;
      head.rotation.set(0.1 * calmHead - 0.12 * lift - 0.08 * liftV - tiltBack, s(t * 0.5) * 0.3 * calmHead, 0);
    }
    if (you.life && settled(you)) {
      if (you.life.kind === "pantry") { // a kopi and a chat at the counter
        const up = drinking((t % 7) / 4)[1];
        arms(b, -0.6, -0.8, -0.55, -0.95, 0.05); aim(right, 1, 1, up);
        you.mug.visible = true; you.mug.position.set(mix(0.5, 0.03, up), mix(0.5, 0.9, up), mix(0.6, 0.36, up)); you.mug.rotation.x = -0.9 * up;
      } else leisure(you, t, t);
    }
    holdCue(you, t);
    carry(you.drink, REST, 0.17, lift);
    // Nanostix pose + glowing draw LED + rising wispy vapor puffs
    const tiltV = -1.25 * liftV;
    you.vape.position.set(mix(VAPE_REST[0], 0.02, liftV), mix(VAPE_REST[1], 1.44 - VAPE_TIP * Math.cos(tiltV), liftV), mix(VAPE_REST[2], 0.21 + VAPE_TIP * Math.sin(-tiltV), liftV));
    you.vape.rotation.set(tiltV, -0.35 * (1 - liftV * 0.4), 0.14 * liftV);
    you.vape.userData.led.color.set(inhale > 0.2 ? "#5efce8" : "#3e5568");
    you.puffs.forEach((p, i) => {
      const u = exhale ? (exhale - i * 0.055) / 0.58 : 0;
      if (u <= 0 || u >= 1 || away || !t) { p.visible = false; return; }
      p.visible = true;
      p.position.set(Math.sin(u * 4.5 + i * 1.4) * (0.04 + u * 0.18), 1.48 + u * 1.15 + i * 0.025, 0.27 + u * 0.78);
      const sc = 0.22 + u * 0.58 + (i % 3) * 0.06;
      p.scale.set(sc, sc, 1);
      p.material.opacity = Math.sin(u * Math.PI) * 0.85;
    });
    b.eyes.scale.y = t && t % 5 < 0.13 ? 0.1 : 1;
  }
  const HELLO = ["How's it going?", "What are you on now?", "All good here?", "Show me the progress."];
  // The boss leaves the room to look at the staff: a running discussion first, then three or four desks, busy ones first.
  function round() {
    if (!you || you.trips.length) return false;
    you.life = null; // the game can wait
    const home = [...desks.values()].filter((d) => !out(d) && !d.trips.length && !d.meet);
    const score = (d) => (["working", "asking"].includes(d.state) ? 0 : 20) + (you.seen.includes(d.id) ? 10 : 0) + Math.random();
    const picked = home.map((d) => [score(d), d]).sort((a, b) => a[0] - b[0]).slice(0, 4).map(([, d]) => d);
    you.seen = [...picked.map((d) => d.id), ...you.seen].slice(0, Math.max(4, desks.size - 4));
    // The shortest way through the room, not back and forth
    const stops = []; let at = you.at;
    while (picked.length) { picked.sort((a, b) => Math.hypot(a.seat.x - at.x, a.seat.z - at.z) - Math.hypot(b.seat.x - at.x, b.seat.z - at.z)); at = picked[0].seat; stops.push(picked.shift()); }
    if ([...desks.values()].some((d) => d.meet?.table === 0)) { const { x, z, rx } = meets[0]; you.trips.push({ ...stop({ x: x - rx - 1.25, z: z + 1.3 }, { x, z }), stay: 4.5, visit: null }); }
    stops.forEach((d, i) => you.trips.push({ ...beside(d.seat, 0.95, -0.85), stay: 4.6, visit: d.id, ask: HELLO[(i + you.seen.length) % HELLO.length] }));
    if (!you.trips.length) { const { x, z } = spots.cards[2]; you.trips.push({ ...stop({ x: x - 1, z }, { x: x + 1, z }), stay: 4.6, visit: null }); } // nobody at a desk: a look at the games corner
    return true;
  }

  const spotV = new THREE.Vector3();
  const easeInOut = (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
  function syncCard() {
    const desk = selectedId ? desks.get(selectedId) : null;
    if (!desk) { card.hidden = true; return; }
    card.hidden = false;
    card.style.setProperty("--team", desk.color);
    card.dataset.state = desk.label.dataset.state || desk.state || "free";
    if (cardName.textContent !== desk.name) cardName.textContent = desk.name;
    const statusText = desk.status.textContent || desk.baseStatus || "Free";
    if (cardStatus.textContent !== statusText) cardStatus.textContent = statusText;
    const doingText = desk.doing || statusText;
    if (cardDoing.textContent !== doingText) cardDoing.textContent = doingText;
    cardDirty = true;
  }
  function place(node, top, up = 0) {
    spotV.copy(top).project(camera);
    node.style.transform = `translate(-50%,-100%) translate(${Math.round((spotV.x + 1) / 2 * size.w)}px,${Math.round((1 - spotV.y) / 2 * size.h - up)}px)`;
  }
  const insets = () => (safeInsets ? safeInsets() : { left: 10, right: 10, top: 10, bottom: 10 });
  function focusTargetFor(desk, toZoom, offset) {
    const target = new THREE.Vector3(desk.at.x, 1.55 + RISE * desk.stand, desk.at.z);
    const ins = insets(), usableW = size.w - ins.left - ins.right;
    const worldPerPx = (camera.right - camera.left) / Math.max(1, size.w * toZoom);
    const forward = offset.clone().negate().normalize();
    const right = new THREE.Vector3().crossVectors(forward, UP).normalize();
    const camUp = new THREE.Vector3().crossVectors(right, forward).normalize();
    if (usableW >= 260) {
      const dxPx = (ins.left + (size.w - ins.right)) / 2 - size.w / 2;
      target.addScaledVector(right, -dxPx * worldPerPx);
    }
    if (ins.top > 40) target.addScaledVector(camUp, 20 * worldPerPx);
    return target;
  }
  function placeCard(desk) {
    if (!desk || card.hidden) return;
    spotV.copy(desk.top).project(camera);
    const off = spotV.x < -1.15 || spotV.x > 1.15 || spotV.y < -1.15 || spotV.y > 1.15;
    card.style.visibility = off ? "hidden" : "";
    if (off) return;
    const rawX = Math.round(((spotV.x + 1) / 2) * size.w);
    const rawY = Math.round(((1 - spotV.y) / 2) * size.h - 10);
    const halfW = (card.offsetWidth || 180) / 2;
    const cardH = card.offsetHeight || 58;
    const ins = insets();
    const fitSafe = size.w - ins.left - ins.right >= halfW * 2 + 12;
    const minX = (fitSafe ? ins.left : 10) + halfW;
    const maxX = Math.max(minX, size.w - (fitSafe ? ins.right : 10) - halfW);
    const x = Math.max(minX, Math.min(maxX, rawX));
    const minY = Math.max(cardH + 10, ins.top + cardH);
    const maxY = Math.max(minY, size.h - Math.max(10, ins.bottom));
    const y = Math.max(minY, Math.min(maxY, rawY));
    card.style.transform = `translate(-50%,-100%) translate(${x}px,${y}px)`;
    card.style.setProperty("--arrow", `${Math.max(-halfW + 16, Math.min(halfW - 16, rawX - x))}px`);
  }
  function startGlide({ toPos, toTarget, toZoom, followId = null, offset = null, clearSaved = false }) {
    const nextPos = toPos.clone(), nextTarget = toTarget.clone();
    const nextZoom = Math.max(controls.minZoom, Math.min(controls.maxZoom, toZoom));
    if (calm.matches) {
      glide = null;
      if (clearSaved) savedView = null;
      camera.position.copy(nextPos);
      controls.target.copy(nextTarget);
      camera.zoom = nextZoom;
      camera.updateProjectionMatrix();
      controls.update();
      dirty = true;
      return;
    }
    glide = {
      start: performance.now(), duration: GLIDE_MS,
      fromPos: camera.position.clone(), fromTarget: controls.target.clone(), fromZoom: camera.zoom,
      toPos: nextPos, toTarget: nextTarget, toZoom: nextZoom,
      followId, offset: offset ? offset.clone() : null, clearSaved,
    };
    dirty = true;
  }
  let size = { w: 1, h: 1 }, dirty = true;
  const BAR = 48; // pixels kept free at the top
  function resize() {
    size = { w: Math.max(1, stage.clientWidth), h: Math.max(1, stage.clientHeight) };
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    renderer.setSize(size.w, size.h);
    // Fit the whole room: it is wide as a diamond and a bit lower than it is wide.
    const high = span * 0.56 + 6.5, half = Math.max(span / 2 + 0.4, (high / 2) * (size.w / Math.max(1, size.h - BAR))), unit = half / size.w;
    Object.assign(camera, { left: -half, right: half, top: unit * (size.h + BAR), bottom: unit * (BAR - size.h) }); // a bit lower, under the quota bar
    camera.updateProjectionMatrix();
    dirty = true;
    renderer.render(scene, camera); // A new size clears the picture.
  }
  controls.addEventListener("start", () => { if (glide?.clearSaved) savedView = null; glide = null; });
  controls.addEventListener("change", () => { dirty = true; });
  const watch = new ResizeObserver(resize);
  watch.observe(stage);

  function greet() {
    const goal = you.life?.steps[you.life.i];
    if (!goal?.cheer || goal.said || !settled(you)) return;
    goal.said = true; say(you, one(CHEER), 4000);
    const players = shuffled([...desks.values()].filter((d) => d.life?.match && settled(d)));
    if (players[0]) setTimeout(() => say(players[0], one(THANKS), 3000), 1500);
  }
  function frame(t, dt) {
    const now = performance.now();
    if (you) {
      if (t) { life(dt); greet(); }
      step(you, dt);
    }
    for (const desk of desks.values()) step(desk, dt);
    if (glide) {
      const k = Math.min(1, (now - glide.start) / glide.duration), e = easeInOut(k);
      if (glide.followId) {
        const d = desks.get(glide.followId);
        if (d) {
          glide.toTarget.copy(focusTargetFor(d, glide.toZoom, glide.offset));
          glide.toPos.copy(glide.toTarget).add(glide.offset);
        }
      }
      camera.position.lerpVectors(glide.fromPos, glide.toPos, e);
      controls.target.lerpVectors(glide.fromTarget, glide.toTarget, e);
      camera.zoom = mix(glide.fromZoom, glide.toZoom, e);
      camera.updateProjectionMatrix();
      dirty = true;
      if (k >= 1) { if (glide.clearSaved) savedView = null; glide = null; }
    }
    controls.update();
    for (const desk of desks.values()) pose(desk, t);
    if (you) poseYou(t);
    if (staffNpc.length) {
      poseStaff(t);
      // Random look-around on top of the staff pose: each person has its own slow rhythm, so they glance at the floor now and then
      for (const st of staffNpc) if (st.head) st.head.rotation.y += Math.sin(t * 0.21 + st.phase * 3) * 0.3 * Math.max(0, Math.sin(t * 0.05 + st.phase));
    }
    flights = flights.filter((f) => {
      const k = Math.min(1, (now - f.start) / f.time);
      if (k < 0) { f.mesh.visible = false; return true; }
      if (k === 1) { scene.remove(f.mesh); return false; }
      f.mesh.visible = true;
      const ease = k * k * (3 - 2 * k), last = f.mesh.position.clone();
      f.mesh.position.lerpVectors(f.from, f.to, ease); f.mesh.position.y += Math.sin(ease * Math.PI) * f.high;
      if (f.high > 1) f.mesh.lookAt(f.mesh.position.clone().multiplyScalar(2).sub(last));
      return true;
    });
    if (dirty) {
      const scale = (size.w / (camera.right - camera.left)) * camera.zoom;
      labels.classList.toggle("small", scale < 36); labels.classList.toggle("tiny", scale < 15);
    }
    for (const desk of you ? [...desks.values(), you] : []) { // names stay with their people
      const { x, y, z } = desk.top;
      desk.top.set(desk.at.x, 2.45 + RISE * desk.stand, desk.at.z);
      const moved = x !== desk.top.x || y !== desk.top.y || z !== desk.top.z;
      const isSelected = desk.id && desk.id === selectedId && !card.hidden;
      if (dirty || moved || (isSelected && cardDirty)) {
        place(desk.label, desk.top);
        if (isSelected) { placeCard(desk); cardDirty = false; }
        place(desk.bubble, desk.top, isSelected ? (card.offsetHeight || 58) + 22 : 30);
      }
      if (desk.answer && now > desk.answer) { desk.answer = 0; say(desk, desk.doing || desk.status.textContent, 5000); }
      if (desk.id && desk.state === "asking") { // keeps asking until answered
        const ask = "\u270B Boss! Need approval!";
        if (desk.bubble.hidden || desk.bubble.textContent !== ask) { desk.bubble.classList.add("urgent"); say(desk, ask); }
        desk.bubbleUntil = performance.now() + 1000;
      } else if (desk.bubble.classList.contains("urgent")) { desk.bubble.classList.remove("urgent"); desk.bubble.hidden = true; desk.bubbleUntil = 0; dirty = true; }
      if (desk.bubbleUntil && now > desk.bubbleUntil) { desk.bubble.hidden = true; desk.bubbleUntil = 0; }
    }
    if (dirty || flights.length || t) renderer.render(scene, camera);
    dirty = false;
  }
  // About 30 pictures a second is smooth enough here and keeps the laptop cool.
  let handle = 0, last = 0, stopped = false;
  function loop(now) {
    handle = requestAnimationFrame(loop);
    if (now - last < 31) return;
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (!stage.clientWidth) return; // hidden, so there is nothing to draw
    frame(calm.matches ? 0 : now / 1000, dt);
  }
  handle = requestAnimationFrame(loop);

  // A click picks a desk or 3D figure, a drag turns the room.
  const ray = new THREE.Raycaster(), mouse = new THREE.Vector2();
  const hit = (event) => {
    const area = canvas.getBoundingClientRect();
    mouse.set(((event.clientX - area.left) / area.width) * 2 - 1, 1 - ((event.clientY - area.top) / area.height) * 2);
    ray.setFromCamera(mouse, camera);
    if (taskWall && ray.intersectObject(taskWall, false).length) return taskWall;
    return ray.intersectObjects([...desks.values()].flatMap((d) => [d.personTarget, d.target]))[0]?.object.userData.id;
  };
  let down = null;
  canvas.addEventListener("pointerdown", (e) => { down = { x: e.clientX, y: e.clientY }; });
  canvas.addEventListener("pointerup", (e) => {
    if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 6) { const id = hit(e); if (id === taskWall && id) window.dispatchEvent(new Event("office:board")); else if (id) onPick(id); }
    down = null;
  });
  canvas.addEventListener("pointermove", (e) => { if (!e.buttons) canvas.style.cursor = hit(e) ? "pointer" : "grab"; });

  const onFocusRoom = (e) => {
    const name = e.detail?.name, c = roomCenters[name];
    if (!c) return;
    const zoom = e.detail?.zoom || 2.8, offset = camera.position.clone().sub(controls.target);
    const toTarget = new THREE.Vector3(c.x, c.y, c.z);
    if (e.detail?.instant) {
      glide = null;
      camera.position.copy(toTarget).add(offset);
      controls.target.copy(toTarget);
      camera.zoom = Math.max(controls.minZoom, Math.min(controls.maxZoom, zoom));
      camera.updateProjectionMatrix();
      controls.update();
      dirty = true;
      renderer.render(scene, camera);
    } else startGlide({ toPos: toTarget.clone().add(offset), toTarget, toZoom: zoom });
  };
  window.addEventListener("office:focus-room", onFocusRoom);

  const paper = new THREE.Group();
  const plane = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.75, 3), paint("#ffffff", 0.35));
  plane.rotation.x = Math.PI / 2; plane.scale.set(1, 1, 0.35);
  paper.add(plane);
  const sheet = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.02, 0.46), paint("#ffffff", 0.2));
  function say(desk, text, time = 9000) { desk.bubble.textContent = text; desk.bubble.hidden = false; desk.bubbleUntil = performance.now() + time; dirty = true; }

  return {
    // agents: [{ id, name, state, status, fresh, doing }]. doing: what the agent tells the boss. meetings: a list of agent ids for each discussion.
    update(agents, leadId, selected, meetings = []) {
      const next = JSON.stringify([agents.map((a) => [a.id, a.name]), leadId]);
      if (next !== key) { key = next; build(agents, leadId); }
      selectedId = selected && desks.has(selected) ? selected : null;
      for (const agent of agents) {
        const desk = desks.get(agent.id);
        desk.state = agent.state; desk.doing = agent.doing; desk.baseStatus = agent.status;
        const pastime = agent.state === "free" && !agent.fresh && !calm.matches && LEISURE[desk.life?.kind || desk.idle];
        desk.status.textContent = pastime ? `${agent.status}, ${pastime}` : agent.status;
        desk.label.ariaLabel = `${agent.name}, ${desk.status.textContent}`;
        desk.label.dataset.state = agent.fresh ? "new" : agent.state;
        desk.label.setAttribute("aria-pressed", agent.id === selectedId);
        desk.label.classList.toggle("picked", agent.id === selectedId);
        desk.lamp.color.set(LAMP[agent.state] || LAMP.free);
        desk.screen.color.set(agent.state === "working" ? "#bff3e4" : "#3b4446");
        desk.logo.color.set(agent.state === "working" ? "#ffffff" : "#8f989b");
      }
      syncCard();
      gather(meetings);
      queueForBoss();
      const count = (...states) => agents.filter((a) => states.includes(a.state)).length;
      drawBoard([["Working", count("working"), "#7be0ad"], ["Meeting", count("meeting"), "#ffd479"], ["Others", count("free", "queued", "team", "paused", "asking", "problem"), "#ffffff"]]);
      dirty = true;
    },
    // A paper plane from the user to a desk
    fly(toId) {
      const to = desks.get(toId)?.g;
      if (!to || !you || calm.matches) return;
      const mesh = paper.clone(); mesh.visible = false;
      const at = (p) => new THREE.Vector3(p.x, 1.6, p.z);
      mesh.position.copy(at(you.at)); scene.add(mesh);
      flights.push({ mesh, from: at(you.at), to: at(to.position), start: performance.now(), time: 1500, high: 2.6 });
    },
    // An agent gets up and brings a paper to another agent's desk, or to the user when there is no toId.
    walk(fromId, toId, text = "") {
      const desk = desks.get(fromId), to = toId ? desks.get(toId) : null;
      if (!desk || (toId && !to) || fromId === toId) return;
      const waiting = [...desks.values()].filter((d) => d.trips.some((trip) => trip.toId === (toId || null))).length;
      const spot = to ? beside(to.seat, -1.45, 0.35 - 0.75 * (waiting % 3)) : beside(you.seat, [0.5, -0.4, -1.2][waiting % 3], 2.1);
      if (desk.trips.length > 2) desk.trips.splice(1, 1); // a long queue would show old news
      desk.trips.push({ ...spot, toId: toId || null, text });
    },
    // The user goes to look at the staff now. False when already on the way.
    inspect: () => round(),
    say(id, text) { const desk = desks.get(id); if (desk) say(desk, text); },
    sky(name) {
      skyName = name || "day";
      glass.color.set({ day: "#b5dfec", dusk: "#f3b27a", night: "#2c3f68" }[skyName] || "#b5dfec");
      city.color.set({ day: "#8fb9c9", dusk: "#b9785a", night: "#6f7fa8" }[skyName] || "#8fb9c9");
      for (const view of windowViews) { drawWindowView(view.map.image, skyName, view.variant); view.map.needsUpdate = true; }
      sun.intensity = skyName === "day" ? 1.8 : 1.5;
      sun.color.set(skyName === "dusk" ? "#ffd2a0" : "#fff4e2");
      dirty = true;
    },
    zoomTo(id) {
      const desk = desks.get(id);
      if (!desk) return;
      if (!savedView) savedView = { pos: camera.position.clone(), target: controls.target.clone(), zoom: camera.zoom };
      const offset = camera.position.clone().sub(controls.target);
      const toZoom = Math.max(FOCUS_ZOOM, Math.min(3.2, camera.zoom));
      const toTarget = focusTargetFor(desk, toZoom, offset);
      startGlide({ toPos: toTarget.clone().add(offset), toTarget, toZoom, followId: id, offset });
    },
    nudge() { cardDirty = true; dirty = true; },
    restore() {
      if (!savedView) return;
      const back = savedView;
      startGlide({ toPos: back.pos, toTarget: back.target, toZoom: back.zoom, clearSaved: true });
    },
    reset() {
      savedView = null;
      startGlide({ toPos: DEFAULT_POS, toTarget: DEFAULT_TARGET, toZoom: DEFAULT_ZOOM });
    },
    focus(id) { desks.get(id)?.label.focus(); },
    dispose() {
      if (stopped) return;
      stopped = true;
      cancelAnimationFrame(handle); watch.disconnect(); window.removeEventListener("office:focus-room", onFocusRoom); controls.dispose(); free(scene); free(paper); free(sheet); sun.dispose(); renderer.dispose(); renderer.forceContextLoss(); stage.replaceChildren();
    },
    stats: () => ({ calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures }),
    where: () => [...desks.values()].map(({ id, at, stand, trips, goal, seat }) => ({ id, x: at.x, z: at.z, stand, trips: trips.length, home: goal === seat })),
    leisure: () => [...desks.values()].map((d) => ({ id: d.id, state: d.state, kind: d.life?.kind || null, step: d.life?.i ?? null, there: settled(d), idle: d.idle, meet: Boolean(d.meet) })),
    boss: () => you && { ...you.at, stand: you.stand, trips: you.trips.length, home: you.goal === you.seat, doing: you.life?.kind || null },
    snooker: () => ({ match: matches.filter((m) => m.kind === "snooker").map((m) => ({ names: m.names, score: m.score, turn: m.turn, phase: m.phase, over: m.over }))[0] || null, wins }),
    focusRoom(name, zoom = 2.6) {
      const c = roomCenters[name];
      if (!c) return false;
      const offset = camera.position.clone().sub(controls.target);
      const toTarget = new THREE.Vector3(c.x, c.y, c.z);
      startGlide({ toPos: toTarget.clone().add(offset), toTarget, toZoom: zoom });
      return true;
    },
    rooms: () => ({ ...roomCenters, staff: staffNpc.map(({ x, z, role }) => ({ x, z, role })) }),
  };
}
