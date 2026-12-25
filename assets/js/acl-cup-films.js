// Cardio Rescue Cup films: the cinematic draw and the opening of the final. Everything is drawn on a canvas and
// the music is synthesised here, so the films carry the real names of the day and need no video file.
const W = 1920, H = 1080, BEAT = .5, BAR = 2;
const C = ["#e4002b", "#ff6a13", "#ffc72c", "#00a651", "#00b5e2", "#2f3bff", "#9b26d9"], INK = ["#fff", "#14060a", "#1c1400", "#fff", "#00131a", "#fff", "#fff"];
const GOLD = "#ffd23f", HEAD = 'Impact,Haettenschweiler,"Arial Narrow Bold","Roboto Condensed","Arial Black",sans-serif', BODY = '"Segoe UI",Inter,system-ui,sans-serif';
const colour = (pot) => C[pot - 1] || "#c9a227", ink = (pot) => INK[pot - 1] || "#1c1400";
let g; // the canvas being painted
const cl = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), P = (t, a, d) => cl((t - a) / d), out = (x) => 1 - Math.pow(1 - x, 3), io = (x) => x * x * (3 - 2 * x), mix = (a, b, k) => a + (b - a) * k;
const back = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : 1 + 2.1 * Math.pow(x - 1, 3) + 1.1 * Math.pow(x - 1, 2));
const pulse = (t) => Math.exp(-((t % BEAT) / BEAT) * 5), rnd = (i, k = 12.9898) => { const v = Math.sin((i + 1) * k) * 43758.5453; return v - Math.floor(v); };
const at = (x, y, s, r, fn) => { g.save(); g.translate(x, y); g.rotate(r); g.scale(s, s); fn(); g.restore(); };
const fade = (a, fn) => { if (a <= 0) return; g.save(); g.globalAlpha *= cl(a); fn(); g.restore(); };
const R = (x, y, w, h, r, c) => { g.beginPath(); g.roundRect(x, y, w, h, r); if (c) { g.fillStyle = c; g.fill(); } };
const O = (x, y, rx, ry, c, r = 0) => { g.beginPath(); g.ellipse(x, y, rx, ry, r, 0, 7); g.fillStyle = c; g.fill(); };
const shape = (c, pts) => { g.beginPath(); pts.forEach((p, i) => (i ? (p.length === 2 ? g.lineTo(...p) : p.length === 4 ? g.quadraticCurveTo(...p) : g.bezierCurveTo(...p)) : g.moveTo(...p))); g.closePath(); if (c) { g.fillStyle = c; g.fill(); } };
const stroke = (c, w, pts) => { g.beginPath(); pts.forEach((p, i) => (i ? (p.length === 2 ? g.lineTo(...p) : p.length === 4 ? g.quadraticCurveTo(...p) : g.bezierCurveTo(...p)) : g.moveTo(...p))); g.strokeStyle = c; g.lineWidth = w; g.lineCap = "round"; g.lineJoin = "round"; g.stroke(); };
const lin = (x0, y0, x1, y1, ...stops) => { const l = g.createLinearGradient(x0, y0, x1, y1); stops.forEach(([o, c]) => l.addColorStop(o, c)); return l; };
const rad = (x, y, r0, r1, ...stops) => { const l = g.createRadialGradient(x, y, r0, x, y, r1); stops.forEach(([o, c]) => l.addColorStop(o, c)); return l; };
function text(s, x, y, size, { f = HEAD, c = "#fff", a = "center", w = "400", max = 0, sp = 0 } = {}) {
  s = String(s ?? ""); g.font = `${w} ${size}px ${f}`; g.letterSpacing = sp + "px";
  const m = g.measureText(s).width; if (max && m > max) { g.font = `${w} ${(size * max) / m}px ${f}`; g.letterSpacing = (sp * max) / m + "px"; }
  g.textAlign = a; g.textBaseline = "alphabetic"; g.fillStyle = c; g.fillText(s, x, y); g.letterSpacing = "0px";
}
// Still parts are painted once and reused.
const layers = new Map();
function layer(key, w, h, fn) {
  let l = layers.get(key);
  if (!l) { l = document.createElement("canvas"); l.width = w; l.height = h; const keep = g; g = l.getContext("2d"); fn(); g = keep; layers.set(key, l); }
  return l;
}

/* ================= people ================= */
// The host: drawn after Dr. Mohamed Alaa. Origin = middle of the face, about 700 units tall to the waist.
const SKIN = "#e6b18d", SKIN2 = "#cc936f", HAIR = "#2b2019", COAT = "#2d3240", COAT2 = "#171a24", RIM = "rgba(170,185,235,.5)";
function hand(x, y, r, open) {
  at(x, y, 1, r, () => { O(0, 0, 25, 28, SKIN); if (open) for (let i = 0; i < 4; i++) stroke(SKIN, 13, [[-16 + i * 11, -14], [-22 + i * 15, -46 + Math.abs(i - 1.5) * 5]]); else for (let i = 0; i < 4; i++) stroke(i ? SKIN2 : SKIN, 2.5, [[-14 + i * 9, -18], [-13 + i * 9, 4]]); stroke(SKIN, 13, [[18, 2], [33, -14]]); });
}
function arm(sx, sy, ex, ey, hx, hy, watch) {
  stroke(COAT2, 86, [[sx, sy], [ex, ey]]); stroke(COAT2, 66, [[ex, ey], [hx, hy]]); stroke(COAT, 76, [[sx, sy], [ex, ey]]); stroke(COAT, 56, [[ex, ey], [hx, hy]]);
  { const x = mix(ex, hx, .93), y = mix(ey, hy, .93); stroke("#f7f8fc", 48, [[x, y], [mix(ex, hx, .99), mix(ey, hy, .99)]]); }
  if (watch) { const k = .8, x = mix(ex, hx, k), y = mix(ey, hy, k), r = Math.atan2(hy - ey, hx - ex); at(x, y, 1, r, () => { R(-9, -25, 18, 50, 4, "#15151c"); R(-13, -14, 26, 28, 6, "#0b0b10"); R(-9, -10, 18, 20, 4, "#3ad1a0"); }); }
}
function doctor(x, y, s, { t = 0, pose = "crossed", mood = 1, look = 0, lift = 0 } = {}) {
  at(x, y + Math.sin(t * 2) * 2 * s, s, 0, () => {
    // body
    shape(lin(0, 130, 0, 640, [0, "#353b4b"], [1, COAT2]), [[-66, 132], [-120, 152, -176, 176], [-226, 200, -214, 300], [-190, 640], [190, 640], [214, 300], [226, 200, 176, 176], [120, 152, 66, 132], [0, 250]]);
    stroke(RIM, 3, [[-70, 136], [-120, 154, -176, 178], [-222, 204, -212, 296]]); stroke(RIM, 3, [[70, 136], [120, 154, 176, 178], [222, 204, 212, 296]]);
    shape(SKIN2, [[-50, 70], [-54, 150], [0, 190], [54, 150], [50, 70]]); shape("rgba(90,45,25,.3)", [[-50, 88], [0, 150, 50, 88], [50, 112], [0, 172, -50, 112]]);
    shape("#fbfcff", [[-56, 124], [0, 178], [56, 124], [74, 168], [30, 330], [-30, 330], [-74, 168]]); shape("#e3e7f2", [[-56, 124], [-74, 170], [-34, 214], [0, 178]]); shape("#eef1f8", [[56, 124], [74, 170], [34, 214], [0, 178]]);
    shape("#1d2a4d", [[-17, 180], [17, 180], [12, 208], [-12, 208]]); shape("#223260", [[-12, 208], [12, 208], [25, 318], [0, 344], [-25, 318]]); for (let i = 0; i < 4; i++) stroke("rgba(255,255,255,.16)", 4, [[-16 - i * 2, 240 + i * 24], [14 + i * 2, 226 + i * 24]]);
    shape("#3a4153", [[-62, 122], [-84, 134], [-96, 196], [-34, 372], [-22, 330], [-70, 172]]); shape("#3a4153", [[62, 122], [84, 134], [96, 196], [34, 372], [22, 330], [70, 172]]);
    stroke("#0d0f16", 5, [[0, 344], [0, 640]]); stroke("#7a3fb5", 13, [[-78, 142], [-66, 260, -10, 398]]); stroke("#7a3fb5", 13, [[78, 142], [66, 260, 10, 398]]);
    if (pose !== "crossed") { R(-34, 396, 68, 90, 7, "#f4f6fb"); R(-34, 396, 68, 20, [7, 7, 0, 0], "#7a3fb5"); R(-24, 426, 22, 28, 3, "#c5cbdc"); R(4, 430, 22, 5, 2, "#8e97b0"); R(4, 442, 22, 5, 2, "#8e97b0"); R(-24, 464, 48, 6, 2, "#8e97b0"); }
    // head
    O(-80, 4, 14, 25, SKIN2); O(80, 4, 14, 25, SKIN2); O(-79, 4, 8, 16, "#b97a57"); O(79, 4, 8, 16, "#b97a57");
    shape(lin(-80, 0, 80, 0, [0, "#d59c77"], [.3, "#ecb994"], [.72, "#e6b08a"], [1, "#cd926d"]), [[-78, -40], [-82, 20, -66, 62], [-46, 104, 0, 114], [46, 104, 66, 62], [82, 20, 78, -40], [74, -118, 0, -122], [-74, -118, -78, -40]]);
    // clean-shaven: cheeks, chin and the smile lines
    fade(.5, () => { O(-46, 26, 24, 18, rad(-46, 26, 2, 24, [0, "rgba(232,140,112,.42)"], [1, "rgba(232,140,112,0)"])); O(46, 26, 24, 18, rad(46, 26, 2, 24, [0, "rgba(232,140,112,.42)"], [1, "rgba(232,140,112,0)"])); });
    stroke("rgba(140,85,58,.3)", 3, [[-13, 97], [0, 102, 13, 97]]); shape("rgba(120,70,45,.13)", [[-76, 24], [-66, 62], [-46, 104, 0, 114], [46, 104, 66, 62], [76, 24], [58, 74], [30, 98, 0, 100], [-30, 98, -58, 74]]);
    // mouth: a warm smile, or tension
    if (mood > .4) { shape("#7c2f2b", [[-33, 48], [0, 58, 33, 48], [24, 76, 0, 78], [-24, 76, -33, 48]]); shape("#fff", [[-28, 51], [0, 59, 28, 51], [23, 65, 0, 66], [-23, 65, -28, 51]]); stroke("rgba(196,110,92,.9)", 4, [[-24, 74], [0, 84, 24, 74]]); stroke("rgba(130,78,54,.55)", 3, [[-25, 20], [-44, 30, -46, 52]]); stroke("rgba(130,78,54,.55)", 3, [[25, 20], [44, 30, 46, 52]]); }
    else { stroke("#8d4a3e", 6, [[-20, 58], [0, 55, 20, 58]]); }
    // nose
    stroke("rgba(150,92,62,.55)", 4, [[-9, -24], [-14, 6, -17, 14], [-14, 24, 0, 23], [14, 24, 17, 14]]); O(4, 2, 5, 17, "rgba(255,226,200,.4)"); O(-10, 17, 4, 3, "rgba(110,60,40,.6)"); O(10, 17, 4, 3, "rgba(110,60,40,.6)");
    // eyes
    const shut = t % 3.7 > 3.58;
    for (const d of [-1, 1]) {
      const ex = d * 32; O(ex, -20, 20, 12, "rgba(150,95,68,.28)");
      if (shut) stroke("#4a2f24", 4, [[ex - 14, -20], [ex, -15, ex + 14, -20]]);
      else { shape("#fff", [[ex - 16, -19], [ex, -33, ex + 16, -19], [ex, mood > .4 ? -11 : -8, ex - 16, -19]]); O(ex + look * 5, -21, 7.6, 7.8, "#5a3a22"); O(ex + look * 5, -21, 3.8, 3.8, "#120b07"); O(ex + look * 5 + 2.5, -24, 2, 2, "#fff"); stroke("#2b1b14", 3.6, [[ex - 17, -19], [ex, -34, ex + 17, -19]]); }
      stroke("rgba(140,85,58,.45)", 2.4, [[d * 54, -18], [d * 62, -22]]); stroke("rgba(140,85,58,.45)", 2.4, [[d * 54, -13], [d * 62, -11]]);
      stroke(HAIR, 10.5, [[d * 13, -43 - (mood > .4 ? 0 : -3)], [d * 32, -53, d * 54, -42]]);
    }
    stroke("rgba(150,95,68,.35)", 2.6, [[-34, -74], [0, -79, 34, -74]]);
    // short hair, a little back at the temples
    const hair = [[-81, -14], [-92, -70, -72, -108], [-46, -143, 4, -142], [54, -142, 76, -106], [92, -70, 81, -14], [73, -22], [74, -58, 62, -78], [52, -98, 34, -93], [10, -104, -12, -99], [-34, -104, -46, -91], [-62, -82, -72, -56], [-73, -36, -73, -22]];
    shape(lin(0, -140, 0, -30, [0, "#43322a"], [1, HAIR]), hair); g.save(); shape(null, hair); g.clip();
    for (let i = 0; i < 46; i++) { const a = -Math.PI * (.1 + .8 * rnd(i, 4.1)), r0 = 100 + rnd(i, 9.3) * 22; stroke(i % 7 ? "rgba(98,76,62,.5)" : "rgba(176,166,158,.55)", 2, [[Math.cos(a) * r0 * .78, Math.sin(a) * r0], [Math.cos(a) * r0 * .78 + 8, Math.sin(a) * (r0 + 12)]]); } g.restore();
    // arms
    if (pose === "crossed") {
      for (const d of [-1, 1]) { stroke(COAT2, 90, [[d * 178, 226], [d * 186, 372]]); stroke(COAT, 80, [[d * 178, 226], [d * 186, 368]]); }
      stroke(COAT2, 74, [[186, 412], [-70, 402]]); stroke("#363c4d", 64, [[186, 410], [-70, 400]]); stroke("#f7f8fc", 56, [[-74, 400], [-88, 400]]); hand(-118, 394, -1.5, false);
      stroke(COAT2, 74, [[-186, 414], [60, 440], [92, 424]]); stroke("#3a4153", 64, [[-186, 412], [60, 437], [92, 422]]); stroke("#f7f8fc", 56, [[94, 420], [106, 412]]); hand(134, 398, .9, false);
    } else if (pose === "ball") { // lifts the ball up in front of the shoulder
      const hy = mix(330, 60, io(lift)), hx = mix(190, 232, io(lift)); arm(178, 222, 262, 352, hx, hy, false); hand(hx, hy - 16, -.1, false); arm(-178, 222, -250, 366, -150, 440, true); hand(-136, 446, 1.2, false);
    } else { // presents the screen
      const w = Math.sin(t * 3) * 8; arm(-178, 222, -296, 300, -392, 172 + w, true); hand(-406, 152 + w, -.9, true); arm(178, 222, 238, 372, 150, 452, false); hand(136, 458, -1.2, false);
    }
  });
}
// The guests: everyone different, all invented.
const TONES = ["#f0c6a2", "#e0a97f", "#c98a5e", "#a96d44", "#8a5636"], CLOTH = ["#e4002b", "#ff6a13", "#ffc72c", "#00a651", "#00b5e2", "#2f3bff", "#9b26d9", "#f2f4fa", "#24606b", "#8c1d40"], LOCKS = ["#1b1410", "#2e1f17", "#4a2f1f", "#0e0e12", "#6b4a2e"];
function guest(i, t, mood) { // mood 0 = suspense, 1 = joy
  const skin = TONES[Math.floor(rnd(i, 3.31) * 5)], wear = CLOTH[Math.floor(rnd(i, 7.7) * 10)], hair = LOCKS[Math.floor(rnd(i, 5.9) * 5)], kind = Math.floor(rnd(i, 11.3) * 5), scarf = CLOTH[Math.floor(rnd(i, 17.1) * 10)];
  const hop = mood * Math.abs(Math.sin(t * 5 + i * 1.7)) * 16, sway = Math.sin(t * 1.4 + i) * 3;
  g.save(); g.translate(sway, -hop);
  if (kind === 0 || kind === 1) shape(scarf, [[-52, -18], [-60, 70, -80, 104], [80, 104], [60, 70, 52, -18], [48, -72, 0, -74], [-48, -72, -52, -18]]);
  shape(wear, [[-92, 210], [-96, 104, -44, 84], [0, 104, 44, 84], [96, 104, 92, 210]]); if (i % 4 === 0) { shape("#fff", [[-92, 210], [-96, 104, -44, 84], [-14, 210]]); shape("#fff", [[92, 210], [96, 104, 44, 84], [14, 210]]); }
  R(-15, 40, 30, 54, 12, skin); O(0, 0, 41, 50, skin);
  if (kind === 0 || kind === 1) { g.beginPath(); g.ellipse(0, -4, 55, 64, 0, 0, 7); g.ellipse(0, 6, 36, 43, 0, 0, 7, true); g.fillStyle = scarf; g.fill("evenodd"); shape(scarf, [[-44, 32], [0, 74, 44, 32], [62, 104], [0, 126, -62, 104]]); stroke("rgba(0,0,0,.16)", 4, [[-38, 46], [0, 84, 44, 66]]); }
  else if (kind === 2) { shape(hair, [[-45, 8], [-54, -58, 0, -62], [54, -58, 45, 8], [40, -22, 14, -28], [-20, -26, -40, -10]]); }
  else if (kind === 3) { shape(hair, [[-46, 70], [-62, -60, 0, -64], [62, -60, 46, 70], [30, 74], [44, -8, 12, -30], [-30, -26, -34, 4], [-30, 74]]); }
  else { shape(hair, [[-43, -2], [-46, -58, 0, -60], [46, -58, 43, -2], [36, -26, 0, -30], [-36, -26, -43, -2]]); fade(.75, () => shape(hair, [[-40, 14], [-34, 56, 0, 58], [34, 56, 40, 14], [26, 26, 0, 24], [-26, 26, -40, 14]])); }
  const wide = 1 - mood; for (const d of [-1, 1]) { O(d * 15, -4, 6 + wide, 6.5 + wide * 2.5, "#fff"); O(d * 15, -3, 3.4, 3.8, "#1b120c"); stroke(hair, 3.6, [[d * 7, -18 - wide * 5], [d * 16, -22 - wide * 7, d * 25, -17 - wide * 4]]); }
  if (i % 5 === 2) for (const d of [-1, 1]) { g.beginPath(); g.arc(d * 15, -4, 12, 0, 7); g.strokeStyle = "#15151c"; g.lineWidth = 2.6; g.stroke(); }
  if (mood > .5) { shape("#7c2f2b", [[-16, 18], [0, 24, 16, 18], [10, 37, 0, 37], [-10, 37, -16, 18]]); shape("#fff", [[-13, 20], [0, 25, 13, 20], [8, 28, -8, 28]]); } else O(0, 26, 5, 6.5, "#7c2f2b");
  if (mood > .5) { // clapping, some arms up
    const c = Math.abs(Math.sin(t * 9 + i)) * 13; if (i % 3) { for (const d of [-1, 1]) { stroke(wear, 26, [[d * 74, 150], [d * 52, 142]]); stroke(skin, 19, [[d * 46, 142], [d * (7 + c), 112]]); O(d * (7 + c), 104, 12, 16, skin, d * .2); } }
    else for (const d of [-1, 1]) { stroke(wear, 28, [[d * 74, 126], [d * 96, 44]]); stroke(skin, 20, [[d * 97, 30], [d * (88 + c * .6), -52]]); O(d * (88 + c * .6), -64, 14, 17, skin); }
  } else if (i % 3 === 1) { for (const d of [-1, 1]) { stroke(wear, 24, [[d * 70, 168], [d * 40, 146]]); stroke(skin, 18, [[d * 36, 142], [d * 12, 76]]); } O(0, 62, 19, 14, skin); }
  g.restore();
}
function audience(t, mood, seed = 0) { // facing us
  g.fillStyle = lin(0, 0, 0, H, [0, "#070712"], [1, "#1b1636"]); g.fillRect(0, 0, W, H);
  for (let i = 0; i < 5; i++) fade(.12, () => shape(C[(i * 2 + seed) % 7], [[300 + i * 340, -20], [100 + i * 340 + Math.sin(t + i) * 160, H], [430 + i * 340 + Math.sin(t + i) * 160, H], [340 + i * 340, -20]]));
  for (let row = 0; row < 3; row++) { const s = 1.02 + row * .42, n = [12, 9, 7][row], y = [300, 520, 830][row]; for (let i = 0; i < n; i++) at((W / (n - 1)) * i + (row % 2 ? 60 : 0) - 30, y, s, 0, () => guest(seed * 31 + row * 13 + i, t + rnd(i) * 2, mood)); if (row < 2) { g.fillStyle = `rgba(6,6,18,${.42 - row * .2})`; g.fillRect(0, 0, W, H); } }
}
// The same crowd from behind, dark against the stage.
const backs = () => layer("backs", W + 200, 420, () => { for (let row = 0; row < 3; row++) for (let i = 0; i < 17 - row * 2; i++) { const s = .9 + row * .32, x = i * (138 + row * 22) - 30 + row * 40, y = 120 + row * 92, c = ["#1a1938", "#121129", "#090914"][row], k = Math.floor(rnd(i + row * 20, 6.1) * 3); at(x, y, s, 0, () => { O(0, 0, 40, k === 1 ? 58 : 48, c); if (k === 1) shape(c, [[-46, 0], [-60, 90], [60, 90], [46, 0]]); shape(c, [[-88, 300], [-90, 78, -30, 66], [30, 66], [90, 78, 88, 300]]); g.beginPath(); g.arc(0, 0, k === 1 ? 50 : 44, -2.6, -.5); g.strokeStyle = "rgba(150,165,255,.35)"; g.lineWidth = 3; g.stroke(); }); } });

/* ================= places and things ================= */
function trophy(x, y, s, t = 0) { at(x, y, s, 0, () => {
  O(0, -20, 260, 260, rad(0, -20, 10, 260, [0, "rgba(255,214,90,.42)"], [1, "rgba(255,214,90,0)"]));
  const G = lin(-100, 0, 100, 0, [0, "#a86c00"], [.3, "#fff0a8"], [.55, GOLD], [1, "#9c6200"]);
  for (const d of [-1, 1]) stroke(G, 17, [[d * 78, -120], [d * 165, -135, d * 150, -10, d * 55, -14]]);
  shape(G, [[-100, -160], [100, -160], [98, -20, 60, 24, 18, 34], [18, 82], [62, 112], [-62, 112], [-18, 82], [-18, 34], [-60, 24, -98, -20, -100, -160]]); R(-108, -174, 216, 22, 9, G); R(-80, 112, 160, 48, 7, "#15151f"); R(-80, 112, 160, 9, 4, G);
  stroke("#e4002b", 9, [[-72, -88], [-34, -88], [-20, -116], [2, -48], [20, -104], [32, -88], [72, -88]]);
  const k = (t % 2.4) / 2.4; if (k < .35) { const a = Math.sin((k / .35) * Math.PI); at(-58, -142, a, k * 5, () => shape("#fff", [[0, -46], [7, -7], [46, 0], [7, 7], [0, 46], [-7, 7], [-46, 0], [-7, -7]])); }
}); }
function confetti(t, n = 130) { for (let i = 0; i < n; i++) { const p = (t * (.2 + rnd(i) * .28) + rnd(i, 78.2)) % 1; at(rnd(i, 3.7) * W + Math.sin(t * 2 + i) * 50, mix(-60, H + 60, p), 1, t * 3 + i, () => { g.fillStyle = C[i % 7]; g.fillRect(-10, -16, 20, 32); }); } }
const beams = (t, x0, x1, y, a = .16, n = 7) => { g.save(); g.globalCompositeOperation = "lighter"; for (let i = 0; i < n; i++) { const x = mix(x0, x1, i / (n - 1)), to = x + Math.sin(t * .9 + i * 1.3) * 330; fade(a, () => shape(lin(0, y, 0, H, [0, C[i % 7]], [1, "rgba(0,0,0,0)"]), [[x - 9, y], [x + 9, y], [to + 150, H], [to - 150, H]])); } g.restore(); };
const pattern = (x, y, w, h, t = 0) => { g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); const off = (t * 40) % (h * 7); for (let i = -7; i < w / h + 1; i++) { const px = x + i * h + off, k = (i + 70) % 4; g.fillStyle = C[(i + 70) % 7]; g.fillRect(px - .5, y, h + 1, h); g.fillStyle = C[(i + 73) % 7]; g.beginPath(); if (k === 0) { g.arc(px + h, y + h, h, Math.PI, Math.PI * 1.5); g.lineTo(px + h, y + h); } else if (k === 1) g.arc(px + h / 2, y + h / 2, h * .34, 0, 7); else if (k === 2) { g.arc(px + h, y, h, Math.PI / 2, Math.PI); g.lineTo(px + h, y); } else g.arc(px, y + h / 2, h / 2, -Math.PI / 2, Math.PI / 2); g.fill(); } g.restore(); };
// The draw hall: stage, curtain of light, floor with reflections.
const hall = () => layer("hall", W, H, () => {
  g.fillStyle = lin(0, 0, 0, 820, [0, "#05050f"], [1, "#1a1450"]); g.fillRect(0, 0, W, H);
  for (let i = 0; i < 33; i++) { g.fillStyle = lin(i * 60, 0, i * 60 + 60, 0, [0, "rgba(120,110,255,.02)"], [.5, "rgba(120,110,255,.13)"], [1, "rgba(120,110,255,.02)"]); g.fillRect(i * 60, 0, 60, 830); }
  shape(lin(0, 800, 0, H, [0, "#2c2670"], [1, "#0a0918"]), [[0, 860], [960, 800, W, 860], [W, H], [0, H]]); stroke("rgba(170,180,255,.7)", 4, [[0, 860], [960, 800, W, 860]]);
  R(0, 0, W, 46, 0, "#030308"); for (let i = 0; i < 24; i++) { R(30 + i * 81, 32, 28, 26, 5, "#15151f"); O(44 + i * 81, 58, 11, 6, "rgba(255,255,255,.85)"); }
});
function bowls(y, active, t) { C.concat("#c9a227").forEach((c, i) => { const x = 250 + i * 203, on = i === active; at(x, y, on ? 1.12 : 1, 0, () => { if (on) O(0, 0, 130, 130, rad(0, 0, 10, 130, [0, "rgba(255,255,255,.4)"], [1, "rgba(255,255,255,0)"])); for (let k = 0; k < 7; k++) O(-44 + (k % 4) * 29 + (k > 3 ? 14 : 0), -4 - (k > 3 ? 24 : 0) + (on ? Math.sin(t * 9 + k * 2) * 4 : 0), 17, 17, c); g.beginPath(); g.arc(0, -8, 74, .12, Math.PI - .12); g.closePath(); g.fillStyle = "rgba(200,215,255,.2)"; g.fill(); g.strokeStyle = "rgba(230,238,255,.85)"; g.lineWidth = 4; g.stroke(); R(-30, 64, 60, 13, 4, c); }); }); }
function ball(x, y, s, c, open, label, inkC) { // opens in two halves around a paper
  at(x, y, s, 0, () => { const o = io(open); if (o > .02) { const w = 300 * o; R(-w / 2, -52, w, 104, 8, "#fff"); if (o > .55) fade((o - .55) / .45, () => text(label, 0, 25, 70, { c: "#0a0a12", max: 262 })); }
    for (const d of [-1, 1]) at(d * 178 * o, 0, 1, d * o * .5, () => { g.beginPath(); g.arc(0, 0, 62, d < 0 ? Math.PI / 2 : -Math.PI / 2, d < 0 ? Math.PI * 1.5 : Math.PI / 2); g.closePath(); g.fillStyle = rad(-20, -24, 4, 84, [0, "#fff"], [.25, c], [1, "#0a0a12"]); g.fill(); g.strokeStyle = inkC; g.globalAlpha *= .5; g.lineWidth = 3; g.stroke(); }); });
}
function plate(p, x, y, w, h, k, from) { // one competitor: name, and the year small under it
  if (k <= 0) return; const dx = (1 - back(k)) * from;
  g.save(); g.beginPath(); g.rect(x, y - 4, w, h + 8); g.clip(); g.translate(dx, 0);
  if (!p) { R(x, y, w, h, 12, "#2a2a3c"); text("GOES THROUGH", x + w / 2, y + h * .6, h * .26, { c: "#aab0c6" }); }
  else { R(x, y, w, h, 12, colour(p.pot)); fade(.16, () => shape("#000", [[x + w * .62, y], [x + w, y], [x + w, y + h], [x + w * .44, y + h]])); text(p.name, x + w / 2, y + h * .54, h * .34, { c: ink(p.pot), max: w - 44, f: `"Segoe UI Black",${BODY}`, w: "900" }); text(p.year.toUpperCase(), x + w / 2, y + h * .84, h * .19, { c: ink(p.pot), sp: 4, f: BODY, w: "800" }); }
  g.restore();
}
function vs(x, y, k, s = 1) { if (k > 0) at(x, y, back(k) * s, 0, () => { O(0, 0, 54, 54, "#0a0a12"); g.strokeStyle = GOLD; g.lineWidth = 5; g.beginPath(); g.arc(0, 0, 51, 0, 7); g.stroke(); text("VS", 0, 17, 46, { c: GOLD }); }); }
const flash = (a, c = "#fff") => fade(a, () => { g.fillStyle = c; g.fillRect(0, 0, W, H); });
const bars = () => { g.fillStyle = "#000"; g.fillRect(0, 0, W, 54); g.fillRect(0, H - 54, W, 54); };
const vignette = () => { g.fillStyle = rad(W / 2, H / 2, 500, 1180, [0, "rgba(0,0,0,0)"], [1, "rgba(0,0,8,.72)"]); g.fillRect(0, 0, W, H); };
function lower(k, title, sub) { if (k > 0) { const x = mix(-900, 90, out(k)); R(x, 850, 780, 128, 12, "rgba(5,5,14,.92)"); R(x, 850, 14, 128, [12, 0, 0, 12], GOLD); text(title, x + 44, 912, 54, { a: "left", max: 700 }); text(sub, x + 44, 955, 28, { a: "left", f: BODY, w: "700", c: "#cdd3ea", max: 700 }); } }
const beat = (u, line, sub, c = "#fff") => { const k = back(P(u, 0, .32)), z = 1 + u * .045; at(W / 2, H / 2, k * z, 0, () => { text(line, 0, 60, 230, { c, max: 1500 }); if (sub) text(sub, 0, 150, 52, { f: BODY, w: "800", c: "#cdd3ea", sp: 6 }); }); };

/* ================= film 1: the draw ================= */
const INTRO = 6 * BAR, EACH = 3 * BAR, OUTRO = 5 * BAR;
// After the first draw, the later rounds get a short film: a title, one ball for each match, and off we go.
const cutOf = (d) => (d.short ? { intro: 2 * BAR, each: 2 * BAR, outro: 2 * BAR } : { intro: INTRO, each: EACH, outro: OUTRO });
const drawLength = (d) => { const c = cutOf(d); return c.intro + d.groups.length * c.each + c.outro; };
function screenBoard(gr, u, t) { // the LED wall with the two matches of a group
  const x = 260, y = 92, w = 1400, h = 640, one = gr.matches.length === 1; R(x - 14, y - 14, w + 28, h + 28, 16, "#0a0a14"); g.save(); R(x, y, w, h, 8); g.clip();
  g.fillStyle = lin(x, y, x + w, y + h, [0, "#0f1030"], [1, "#221a63"]); g.fillRect(x, y, w, h); pattern(x, y, w, 34, t); pattern(x, y + h - 34, w, 34, -t + 200);
  R(x, y + 34, w, 96, 0, colour(gr.pot)); text(gr.head || (gr.pot ? gr.name.toUpperCase() : "THE PLAY-OFF FOUR"), x + w / 2, y + 108, 74, { c: ink(gr.pot), max: w - 80 });
  gr.matches.forEach((m, i) => { const at0 = one ? .1 : i * BAR * .78 + .05, yy = one ? y + 250 : y + 162 + i * 212, hh = 176; plate(m[0], x + 40, yy, 610, hh, P(u, at0, .45), -660); plate(m[1], x + w - 650, yy, 610, hh, P(u, at0 + BEAT, .45), 660); vs(x + w / 2, yy + hh / 2, P(u, at0 + BEAT * .5, .3)); });
  g.restore();
}
function hallShot(t, zoom, dx, fn) { at(W / 2 + dx, H / 2, zoom, 0, () => { g.translate(-W / 2, -H / 2); g.drawImage(hall(), 0, 0); beams(t, 100, 1820, 50); fn(); }); g.drawImage(backs(), -100 + dx * 1.6 + Math.sin(t * .4) * 8, H - 300); }
function drawScene(t, d) {
  const G = d.groups, C1 = cutOf(d), end = C1.intro + G.length * C1.each, players = G.reduce((s, x) => s + x.matches.flat().filter(Boolean).length, 0);
  g.fillStyle = "#04040a"; g.fillRect(0, 0, W, H);
  if (d.short && t < C1.intro) {
    if (t < BAR) { g.fillStyle = rad(W / 2, H / 2, 40, 900, [0, "#33260a"], [1, "#04040a"]); g.fillRect(0, 0, W, H); beams(t, 200, 1720, -20, .1); beat(t, d.title.toUpperCase(), d.sub || "", GOLD); }
    else { const u = t - BAR; hallShot(t, 1.05 + u * .02, 0, () => { R(400, 110, 1120, 420, 14, "#0a0a14"); R(412, 122, 1096, 396, 8, "#15123f"); pattern(412, 122, 1096, 46, t); pattern(412, 472, 1096, 46, -t + 99); text("THE DRAW", 960, 280, 80, { sp: 14, c: "#cdd3ea" }); text(d.title.toUpperCase(), 960, 430, 130, { c: GOLD, max: 1000 }); trophy(1330, 720, .8, t); doctor(940, 645, .6, { t, pose: "present" }); }); }
  } else if (d.short && t >= end) {
    const u = t - end; if (u < .8 * BAR) audience(t, 1, 5); else hallShot(t, 1.06, 0, () => { R(300, 100, 1320, 430, 14, "#15123f"); pattern(300, 100, 1320, 44, t); text(d.title.toUpperCase(), 960, 390, 170, { c: GOLD, max: 1240 }); doctor(960, 640, .7, { t, pose: "crossed" }); trophy(1330, 700, .8, t); });
    confetti(t, 80); fade(P(u, 2 * BAR - .5, .5), () => { g.fillStyle = "#000"; g.fillRect(0, 0, W, H); });
  } else if (t < 3 * BAR && !d.short) { // three beats in the dark
    const i = Math.floor(t / BAR), u = t % BAR; g.fillStyle = rad(W / 2, H / 2, 40, 900, [0, ["#2a0a16", "#0a1a3a", "#33260a"][i]], [1, "#04040a"]); g.fillRect(0, 0, W, H); beams(t, 200, 1720, -20, .08);
    const x = (t / (3 * BAR)) * W * 1.05; g.save(); g.beginPath(); g.rect(0, 0, x, H); g.clip(); fade(.4, () => stroke("#e4002b", 7, Array.from({ length: 65 }, (_, k) => { const q = k % 8; return [k * 32, 850 + [0, 0, -18, 0, 16, -190, 70, 0][q]]; }))); g.restore();
    beat(u, [`${players} PLAYERS`, `${G.length} GROUPS`, "1 CHAMPION"][i], ["they fought for it", "one road", "now we find the road"][i], [undefined, undefined, GOLD][i]);
  } else if (!d.short && t < 4 * BAR) audience(t, 0, 1), fade(P(t - 3 * BAR, .2, .4), () => { R(0, 900, W, 110, 0, "rgba(4,4,12,.72)"); text("THE HALL HOLDS ITS BREATH", W / 2, 976, 66, { sp: 8 }); });
  else if (!d.short && t < INTRO) { // the host walks on
    const u = t - 4 * BAR, z = mix(1, 1.13, io(P(u, 0, 4)));
    hallShot(t, z, 0, () => { R(400, 110, 1120, 420, 14, "#0a0a14"); g.save(); R(412, 122, 1096, 396, 8); g.clip(); g.fillStyle = "#15123f"; g.fillRect(412, 122, 1096, 396); pattern(412, 122, 1096, 46, t); pattern(412, 472, 1096, 46, -t + 99); text("CARDIO RESCUE", 960, 268, 62, { sp: 14, c: "#cdd3ea" }); text("THE DRAW", 960, 420, 168, { c: GOLD }); g.restore(); trophy(1330, 720, .8, t); const k = io(P(u, 0, 1.4)); doctor(mix(300, 940, k), 645 - Math.abs(Math.sin(k * 14)) * 9 * (1 - k), .6, { t, pose: k < 1 ? "crossed" : "present", look: k < 1 ? 1 : 0 }); });
    lower(P(u, 1.5, .5) * (1 - P(u, 3.7, .3)), "Dr. Mohamed Alaa", "Host of the draw · Cardio Rescue Cup 26");
  } else if (t < end) {
    const i = Math.floor((t - C1.intro) / C1.each), u = (t - C1.intro) % C1.each, gr = G[i], c = colour(gr.pot);
    if (u < BAR) {
      if (i % 3 === 2 && u < BEAT * 1.6) audience(t, 0, i + 2);
      else { // the host picks the ball and opens it
        const v = P(u, 0, BAR), lift = P(u, .15, .75), open = P(u, 1.2, .5);
        g.fillStyle = rad(W / 2, 420, 60, 1100, [0, "#322a86"], [1, "#07071a"]); g.fillRect(0, 0, W, H); beams(t, 60, 1860, -10, .13); for (let k = 0; k < 40; k++) O(rnd(k) * W, rnd(k, 5.5) * 620, 8 + rnd(k, 8.8) * 26, 8 + rnd(k, 8.8) * 26, `rgba(190,200,255,${.03 + rnd(k, 2.2) * .07})`);
        at(W / 2, H / 2, 1 + v * .06, 0, () => { g.translate(-W / 2, -H / 2); doctor(700, 400, 1.22, { t, pose: "ball", lift, mood: open > .3 ? 1 : 0, look: lift > .3 ? 1 : .4 });
          R(0, 930, W, 160, 0, "#12102e"); stroke("rgba(170,180,255,.8)", 4, [[0, 930], [W, 930]]); bowls(890, gr.pot ? gr.pot - 1 : 7, t);
          const x = mix(932, 1000, io(lift)), y = mix(790, 420, io(lift)), m = io(open); ball(mix(x, 1330, m), mix(y, 400, m), 1 + m * .75, c, open, gr.ball || (gr.pot ? gr.name.toUpperCase() : "PLAY-OFF"), ink(gr.pot)); });
      }
    } else { const v = u - BAR; hallShot(t, 1.03 + v * .008, 0, () => { screenBoard(gr, v, t); }); if (v < .3) flash((.3 - v) * 1.1, c); }
    // progress of the evening
    G.forEach((x, k) => R(W / 2 - G.length * 34 + k * 68, 26, 56, 10, 5, k < i || (k === i && u >= BAR) ? colour(x.pot) : "rgba(255,255,255,.18)"));
  } else { // the whole road, then the hall celebrates
    const u = t - end;
    if (u < 3 * BAR) {
      g.fillStyle = lin(0, 0, W, H, [0, "#0b0b24"], [1, "#241a5e"]); g.fillRect(0, 0, W, H); pattern(0, 54, W, 40, t); text("THE ROAD TO THE FINAL", W / 2, 196, 92, { c: GOLD });
      G.forEach((x, k) => { const left = k < Math.ceil(G.length / 2), row = left ? k : k - Math.ceil(G.length / 2), px = left ? 70 : W - 70 - 620, py = 232 + row * 192, s = back(P(u, .08 * k, .4)); if (s <= 0) return;
        fade(s, () => { R(px, py, 620, 178, 12, "rgba(5,5,18,.72)"); R(left ? px : px + 602, py, 18, 178, 6, colour(x.pot)); text(x.name.toUpperCase(), left ? px + 34 : px + 586, py + 30, 24, { a: left ? "left" : "right", c: "#cdd3ea", sp: 2 });
          x.matches.forEach((m, r) => { const yy = py + 42 + r * 66; [m[0], m[1]].forEach((p, q) => { const xx = px + (left ? 32 : 14) + q * 290; R(xx, yy, 276, 58, 7, p ? colour(p.pot) : "#2a2a3c"); text(p ? short(p.name) : "–", xx + 138, yy + 31, 25, { c: p ? ink(p.pot) : "#aab0c6", f: BODY, w: "900", max: 256 }); if (p) text(p.year, xx + 138, yy + 50, 15, { c: ink(p.pot), f: BODY, w: "700" }); }); });
          stroke("rgba(255,210,63,.75)", 4, left ? [[px + 620, py + 89], [770, py + 89], [840, 580]] : [[px, py + 89], [1150, py + 89], [1080, 580]]); }); });
      trophy(W / 2, 470, 1.05 + pulse(t) * .03, t); doctor(W / 2, 800, .58, { t, pose: "crossed" });
    } else { const v = u - 3 * BAR; if (v < BAR) audience(t, 1, 5); else { hallShot(t, 1.06, 0, () => { R(300, 100, 1320, 430, 14, "#15123f"); pattern(300, 100, 1320, 44, t); text("LET THE CUP BEGIN", 960, 380, 160, { c: GOLD, max: 1240 }); doctor(960, 640, .7, { t, pose: "crossed" }); trophy(1330, 700, .8, t); }); } confetti(t); fade(P(u, 5 * BAR - .6, .6), () => { g.fillStyle = "#000"; g.fillRect(0, 0, W, H); }); }
    if (u < .35) flash(.9 - u * 2.6);
  }
  vignette(); bars();
}
const short = (n) => { const w = String(n).trim().split(/\s+/); return w.length > 2 ? w[0] + " " + w[w.length - 1] : w.join(" "); };

/* ================= film 2: the final ================= */
const FINAL = 25 * BAR;
function stadium(t, lights, zoom = 1) {
  g.fillStyle = lin(0, 0, 0, 640, [0, "#03040f"], [1, "#101b4d"]); g.fillRect(0, 0, W, H);
  at(W / 2, 560, zoom, 0, () => { g.translate(-W / 2, -560);
    const stand = layer("stand", 2400, 420, () => { for (let row = 0; row < 15; row++) for (let i = 0; i < 150; i++) { const y = 20 + row * 25, k = rnd(i + row * 151, 7.3); O(i * 16 + (row % 2) * 8, y + rnd(i, 2.2) * 5, 7, 8.5, k < .62 ? `hsl(${Math.floor(k * 900) % 360} 62% ${30 + row}%)` : `rgba(18,20,50,.95)`); } });
    g.drawImage(stand, -240, 250 + pulse(t) * 3); for (let i = 0; i < 46; i++) { const k = (t * 1.6 + rnd(i) * 9) % 3; if (k < .16) O(rnd(i, 4.4) * W, 275 + rnd(i, 9.1) * 320, 9, 9, "#fff"); }
    shape("#0b1033", [[-300, 262], [960, 190, W + 300, 262], [W + 300, 236], [960, 150, -300, 236]]); pattern(-200, 622, W + 400, 30, t);
    shape(lin(0, 650, 0, H, [0, "#0d7a3a"], [1, "#064a22"]), [[-300, 652], [W + 300, 652], [W + 300, H + 200], [-300, H + 200]]); for (let i = -7; i < 8; i += 2) fade(.1, () => shape("#fff", [[960 + i * 118, 652], [960 + (i + 1) * 118, 652], [960 + (i + 1) * 330, H + 200], [960 + i * 330, H + 200]]));
    g.strokeStyle = "rgba(255,255,255,.75)"; g.lineWidth = 5; g.beginPath(); g.ellipse(960, 842, 330, 82, 0, 0, 7); g.stroke(); stroke("rgba(255,255,255,.75)", 5, [[-300, 842], [W + 300, 842]]);
    [120, 520, 1400, 1800].forEach((x, i) => { const on = cl(lights - i); R(x - 8, 130, 16, 150, 3, "#1a2150"); R(x - 82, 104, 164, 62, 8, "#1a2150"); for (let k = 0; k < 10; k++) O(x - 64 + (k % 5) * 32, 120 + Math.floor(k / 5) * 28, 11, 11, on > .05 ? "#fff" : "#39406e"); if (on > .05) { g.save(); g.globalCompositeOperation = "lighter"; O(x, 134, 420, 420, rad(x, 134, 10, 420, [0, `rgba(190,210,255,${.55 * on})`], [1, "rgba(120,150,255,0)"])); g.restore(); } });
  });
}
function player(p, x, y, s, t, walk) { // seen from behind: name and year on the shirt
  const c = colour(p.pot), k = Math.sin(t * 6.3) * walk, i = ink(p.pot);
  at(x, y + Math.abs(k) * -8 * s, s, k * .012, () => {
    O(0, 690, 190, 24, "rgba(0,0,0,.4)"); for (const d of [-1, 1]) { const f = k * d; stroke("#14152a", 74, [[d * 48, 330], [d * 54, 520 - Math.max(0, f) * 26]]); stroke("#fff", 46, [[d * 54, 530 - Math.max(0, f) * 26], [d * 56, 645 - Math.max(0, f) * 42]]); O(d * 60, 672 - Math.max(0, f) * 42, 38, 19, "#0b0b14"); }
    for (const d of [-1, 1]) { stroke(c, 72, [[d * 138, 60], [d * 168, 150]]); stroke("#c99a78", 42, [[d * 172, 176], [d * (178 + k * d * 12), 316]]); O(d * (178 + k * d * 12), 332, 24, 29, "#c99a78"); stroke("#fff", 9, [[d * 134, 172], [d * 206, 156]]); }
    shape(lin(-150, 0, 150, 0, [0, c], [.5, c], [1, c]), [[-54, 6], [-150, 34], [-134, 356], [134, 356], [150, 34], [54, 6], [0, 26, -54, 6]]); fade(.18, () => shape("#000", [[60, 8], [150, 34], [134, 356], [70, 356]])); stroke("#fff", 6, [[-54, 6], [0, 26, 54, 6]]);
    text(short(p.name), 0, 92, 42, { c: i, max: 234, f: `"Segoe UI Black",${BODY}`, w: "900" }); text(p.pot > 5 ? "I" + (p.pot - 5) : p.pot || "P", 0, 272, 178, { c: i }); text("CARDIO RESCUE", 0, 326, 20, { c: i, sp: 4 });
    R(-28, -46, 56, 60, 18, "#b98965"); O(0, -98, 62, 72, "#17171f"); shape("#17171f", [[-58, -90], [-66, -20, -44, -16], [44, -16], [66, -20, 58, -90]]); // a hood keeps it anyone
  });
}
function finalScene(t, d) {
  const b = t / BAR; g.fillStyle = "#03030a"; g.fillRect(0, 0, W, H);
  if (b < 4) { const on = [2, 3, 4, 5].reduce((n, k) => n + out(P(t, k, .25)), 0); stadium(t, on, mix(1.25, 1, io(P(t, 0, 8)))); if (on < .1) flash(.55, "#000"); if (b > 3) fade(P(t, 6, .4), () => { flash(.35, "#000"); at(W / 2, H / 2, mix(1.5, 1, out(P(t, 6, .5))), 0, () => { text("THE FINAL", 0, 60, 290, { c: GOLD }); text("CARDIO RESCUE CUP 26", 0, 150, 58, { sp: 14 }); }); }); }
  else if (b < 6) { const q = Math.floor(t - 8), [n, label] = d.steps[q] || d.steps.at(-1), u = (t - 8) % 1; g.fillStyle = C[[0, 5, 3, 6][q]]; g.fillRect(0, 0, W, H); at(W / 2, H / 2, 1 + u * .12, 0, () => { text(n, 0, 210, 640, { max: 1500 }); }); text(label, W / 2, 940, 70, { sp: 6, max: 1700 }); }
  else if (b < 7) { g.fillStyle = "#000"; g.fillRect(0, 0, W, H); beat(t - 12, "ONLY TWO REMAIN", "", GOLD); }
  else if (b < 13) { // each finalist walks out of the tunnel
    const i = b < 10 ? 0 : 1, p = [d.a, d.b][i], u = t - (i ? 20 : 14), c = colour(p.pot), k = P(u, 0, 6);
    g.fillStyle = "#06060f"; g.fillRect(0, 0, W, H); const L = [830, 400]; for (let q = 9; q >= 0; q--) { const z = Math.pow((q + 1 - (t * 1.1) % 1) / 9.5, 1.7), w = mix(220, 2500, z), h = mix(170, 1600, z); R(960 - w / 2, L[1] + 80 - h * .55, w, h, 8, q % 2 ? "#101026" : "#0a0a1a"); fade(.75 * z, () => { R(960 - w / 2, L[1] + 80 - h * .55, w * .018, h, 0, c); R(960 + w / 2 - w * .018, L[1] + 80 - h * .55, w * .018, h, 0, c); }); }
    O(960, 480, 560, 420, rad(960, 480, 20, 560, [0, "rgba(255,255,255,.95)"], [.25, "rgba(200,215,255,.55)"], [1, "rgba(120,150,255,0)"])); shape("rgba(255,255,255,.08)", [[850, 560], [1070, 560], [1700, H], [220, H]]);
    player(p, 960, mix(330, 372, k), mix(1.12, .86, k), t, 1); const L2 = P(u, .5, .5) * (1 - P(u, 5.7, .3)); if (L2 > 0) { const x = i ? mix(W + 50, 1130, out(L2)) : mix(-800, 70, out(L2)); R(x, 742, 720, 220, 14, "rgba(5,5,14,.93)"); R(x, 742, 720, 12, [14, 14, 0, 0], c); text(p.name, x + 360, 832, 60, { max: 670, f: `"Segoe UI Black",${BODY}`, w: "900" }); text(p.year.toUpperCase(), x + 360, 876, 32, { sp: 6, c: "#cdd3ea", f: BODY, w: "800" }); if (p.title) text("👑 " + p.title, x + 360, 932, 34, { c: GOLD, max: 660, f: BODY, w: "800" }); }
  } else if (b < 16) { const u = t - 26; stadium(t, 4, 1 + u * .02); beams(t, 100, 1820, 60, .1); for (let i = 0; i < 26; i++) { const x = 40 + i * 74, wv = Math.sin(t * 5 + i) * 10; stroke("#ddd", 5, [[x, 610], [x, 500]]); shape(C[i % 7], [[x, 500], [x + 30, 490 + wv, x + 62, 504 + wv], [x + 62, 546 + wv], [x + 30, 534 + wv, x, 544]]); } trophy(960, 720, 1.05, t); const k = out(P(u, 0, 5)); player(d.a, mix(480, 640, k), 520, .72, t, 1 - P(u, 4.6, .4)); player(d.b, mix(1440, 1280, k), 520, .72, t + .25, 1 - P(u, 4.6, .4)); confetti(t, 60); }
  else if (b < 19) { // face to face
    const u = t - 32, k = out(P(u, 0, .45)); for (const [p, s] of [[d.a, -1], [d.b, 1]]) { g.save(); g.translate(s * (1 - k) * 1100, 0); shape(colour(p.pot), s < 0 ? [[0, 0], [1080, 0], [840, H], [0, H]] : [[1080, 0], [W, 0], [W, H], [840, H]]); fade(.13, () => { g.beginPath(); g.arc(s < 0 ? 330 : 1590, 420, 360 + pulse(t) * 14, 0, 7); g.fillStyle = "#000"; g.fill(); }); const x = s < 0 ? 410 : 1510; text(p.name, x, 520, 96, { c: ink(p.pot), max: 690, f: `"Segoe UI Black",${BODY}`, w: "900" }); text(p.year.toUpperCase(), x, 600, 54, { c: ink(p.pot), sp: 8, f: BODY, w: "800" }); if (p.title) text("👑 " + p.title, x, 672, 38, { c: ink(p.pot), max: 690, f: BODY, w: "800" }); g.restore(); }
    stroke("#fff", 14, [[1080, 0], [840, H]]); vs(960, 540, P(u, .4, .3), 2.5 + pulse(t) * .12); if (u < .5) flash(0); if (u > .4 && u < .75) flash((.75 - u) * 2.2); }
  else if (b < 21.5) { const u = t - 38; g.fillStyle = rad(960, 500, 40, 1000, [0, "#4a3a0c"], [1, "#05050c"]); g.fillRect(0, 0, W, H); beams(t, 200, 1720, -20, .14); trophy(1290, 520, 1.9 + u * .03, t); doctor(520, 420, 1.1, { t, pose: "crossed", mood: u > 2.6 ? 1 : 0, look: .7 }); fade(P(u, .5, .4), () => text(u < 2.5 ? "ONE MATCH" : "ONE CHAMPION", 1290, 980, 112, { c: u < 2.5 ? "#fff" : GOLD, sp: 6 })); }
  else { const u = t - 43, n = 3 - Math.floor(u); if (u < 3) { g.fillStyle = "#05050c"; g.fillRect(0, 0, W, H); const x = (u % 1) * W * 1.15; g.save(); g.beginPath(); g.rect(x - 900, 0, 900, H); g.clip(); stroke("#e4002b", 10, Array.from({ length: 61 }, (_, k) => [k * 32, 560 + [0, 0, -24, 0, 22, -330, 120, 0][k % 8]])); g.restore(); at(960, 540, mix(1.6, 1, out(P(u % 1, 0, .3))), 0, () => text(n, 0, 200, 580, { c: "#fff" })); }
    else { stadium(t, 4, 1.1); flash(.3, "#000"); at(960, 560, back(P(u, 3, .3)), 0, () => { text("KICK OFF!", 0, 90, 330, { c: GOLD }); text(`${short(d.a.name)}  –  ${short(d.b.name)}`, 0, 200, 66, { max: 1500, f: BODY, w: "900" }); }); confetti(t); if (u < 3.4) flash((3.4 - u) * 2.2); fade(P(t, FINAL - .7, .7), () => { g.fillStyle = "#000"; g.fillRect(0, 0, W, H); }); } }
  vignette(); if (b < 16 || b > 19) bars();
}

/* ================= music: original, made here ================= */
function orchestra(ac, dest) {
  const bus = ac.createDynamicsCompressor(); bus.threshold.value = -13; bus.ratio.value = 5; bus.attack.value = .004; bus.release.value = .16;
  const master = ac.createGain(); master.gain.value = .55; bus.connect(master); master.connect(dest);
  let seed = 7; const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647, SR = ac.sampleRate;
  const noise = ac.createBuffer(1, SR * 3, SR); { const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = r() * 2 - 1; }
  const ir = ac.createBuffer(2, SR * 2.6, SR); for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < d.length; i++) d[i] = (r() * 2 - 1) * Math.pow(1 - i / d.length, 3); }
  const verb = ac.createConvolver(); verb.buffer = ir; const wet = ac.createGain(); wet.gain.value = .42; verb.connect(wet); wet.connect(bus);
  const f = (m) => 440 * Math.pow(2, (m - 69) / 12), to = (n, rev = 1) => { n.connect(bus); if (rev) n.connect(verb); };
  const env = (t, a, v, d, s = 0, len = 0) => { const x = ac.createGain(); x.gain.setValueAtTime(.0001, t); x.gain.linearRampToValueAtTime(v, t + a); if (len) { x.gain.setTargetAtTime(v * s, t + a, d); x.gain.setTargetAtTime(.0001, t + len, .07); } else x.gain.exponentialRampToValueAtTime(.0001, t + a + d); return x; };
  const filt = (type, fr, q = .7) => { const x = ac.createBiquadFilter(); x.type = type; x.frequency.value = fr; x.Q.value = q; return x; };
  const osc = (type, m, t, len, dest2, det = 0) => { const o = ac.createOscillator(); o.type = type; o.frequency.value = f(m); o.detune.value = det; o.connect(dest2); o.start(t); o.stop(t + len); return o; };
  const wind = (t, len, type, f0, f1, v, shapeUp) => { const s = ac.createBufferSource(); s.buffer = noise; s.loop = true; const x = filt(type, f0, 1), a = ac.createGain(); x.frequency.setValueAtTime(f0, t); x.frequency.exponentialRampToValueAtTime(f1, t + len); a.gain.setValueAtTime(.0001, t); if (shapeUp) { a.gain.exponentialRampToValueAtTime(v, t + len * .97); a.gain.linearRampToValueAtTime(.0001, t + len); } else { a.gain.linearRampToValueAtTime(v, t + len * .2); a.gain.linearRampToValueAtTime(.0001, t + len); } s.connect(x); x.connect(a); to(a); s.start(t); s.stop(t + len); };
  const hit = (t, type, fr, v, d) => { const s = ac.createBufferSource(); s.buffer = noise; const x = filt(type, fr, .8), a = env(t, .001, v, d); s.connect(x); x.connect(a); to(a); s.start(t, r() * 2); s.stop(t + d + .05); };
  return { master,
    drum: (t, v = 1, m = 33) => { const a = env(t, .002, v, .55), o = ac.createOscillator(); o.frequency.setValueAtTime(f(m) * 2.6, t); o.frequency.exponentialRampToValueAtTime(f(m), t + .13); o.connect(a); to(a); o.start(t); o.stop(t + .65); hit(t, "lowpass", 900, v * .5, .09); },
    tick: (t, v = .1) => hit(t, "highpass", 6500, v, .03), snare: (t, v = .3) => { hit(t, "bandpass", 1900, v, .16); hit(t, "highpass", 4000, v * .5, .1); }, crash: (t, v = .34) => hit(t, "highpass", 4000, v, 2.2),
    riser: (t, len, v = .28) => wind(t, len, "bandpass", 280, 7000, v, true), crowd: (t, len, v = .16) => wind(t, len, "bandpass", 700, 1100, v, false),
    claps: (t, len, v = .1) => { for (let k = 0; k < len * 15; k++) hit(t + r() * len, "bandpass", 1100 + r() * 1400, v * (.3 + r() * .7), .04); },
    low: (t, m, len, v = .16) => { const a = env(t, .5, v, .8, .85, len), x = filt("lowpass", 260, 1); x.connect(a); to(a); for (const [k, d] of [[0, -6], [0, 6], [-12, 0]]) osc("sawtooth", m + k, t, len + .6, x, d); },
    string: (t, m, len = .2, v = .1, cut = 1700) => { const a = env(t, .008, v, .1, .5, len), x = filt("lowpass", cut, .9); x.connect(a); to(a); osc("sawtooth", m, t, len + .4, x, -7); osc("sawtooth", m, t, len + .4, x, 7); },
    pad: (t, m, len, v = .05) => { const a = env(t, .3, v, .5, .9, len), x = filt("lowpass", 1900, .5); x.connect(a); to(a); for (const d of [-9, 0, 9]) osc("sawtooth", m, t, len + .5, x, d); },
    braam: (t, m = 33, v = .34, len = 1.5) => { const a = env(t, .03, v, .5, .55, len), x = filt("lowpass", 300, 2); x.frequency.setValueAtTime(260, t); x.frequency.exponentialRampToValueAtTime(1700, t + .16); x.frequency.exponentialRampToValueAtTime(320, t + len); x.connect(a); to(a); for (const [k, d] of [[0, -14], [0, 14], [7, 0], [12, -6], [-12, 0]]) osc("sawtooth", m + k, t, len + .5, x, d); },
    brass: (t, m, len, v = .15) => { const a = env(t, .03, v, .3, .78, len), x = filt("lowpass", 900, 1.1); x.frequency.setValueAtTime(700, t); x.frequency.linearRampToValueAtTime(4000, t + .08); x.frequency.setTargetAtTime(2200, t + .1, .2); x.connect(a); to(a); for (const [k, d] of [[0, -7], [0, 7], [-12, 0]]) osc("sawtooth", m + k, t, len + .3, x, d); },
    beep: (t, v = .12) => { const a = env(t, .004, v, .13); to(a); osc("sine", 83, t, .2, a); },
    whistle: (t, len = .9, v = .13) => { const a = env(t, .01, v, .1, .9, len); to(a); const o = osc("square", 96, t, len + .2, a), l = ac.createOscillator(), lg = ac.createGain(); l.frequency.value = 34; lg.gain.value = 150; l.connect(lg); lg.connect(o.frequency); l.start(t); l.stop(t + len + .2); }
  };
}
const HOOK = [[0, 69, .75], [.75, 72, .75], [1.5, 76, 1.5], [3, 74, .5], [3.5, 72, .5], [4, 72, .75], [4.75, 69, .75], [5.5, 72, 1.5], [7, 71, .5], [7.5, 69, .5], [8, 67, .75], [8.75, 72, .75], [9.5, 76, 1.5], [11, 77, .5], [11.5, 76, .5], [12, 74, 1.5], [13.5, 71, .5], [14, 74, 1], [15, 79, 1]];
const CH = [[57, 60, 64], [53, 57, 60], [48, 55, 64], [55, 59, 62]], ROOT = [33, 29, 36, 31];
// Building blocks shared by both films. `e(name, time, ...)` writes one note.
function heart(e, t, n) { for (let i = 0; i < n; i++) { e("drum", t + i, .95, 29); e("drum", t + i + .22, .55, 29); e("beep", t + i); } }
function tension(e, t, bars, k, heat) { for (let b = 0; b < bars; b++) { const s = t + b * BAR, root = 33 + k; e("low", s, root, BAR, .15); for (let i = 0; i < 16; i++) { e("tick", s + i * .125, i % 4 ? .045 : .11); if (heat > .3 || i % 2 === 0) e("string", s + i * .125, root + 12 + [0, 0, 7, 0, 8, 0, 7, 3][i % 8] + (heat > .6 && i % 4 === 2 ? 12 : 0), .1, .06 + heat * .05, 900 + heat * 1700); } e("drum", s, .85); e("drum", s + 1.25, .55, 36); e("drum", s + 1.5, .7); if (heat > .5) { e("drum", s + .75, .5, 38); e("snare", s + 1, .2); } } }
function anthem(e, t, bars, crowd = true) { for (let b = 0; b < bars; b++) { const s = t + b * BAR, c = b % 4; e("low", s, ROOT[c] + 12, BAR, .13); for (const n of CH[c]) { e("pad", s, n, BAR, .034); for (const x of [0, .375, .75, 1.25, 1.625]) e("string", s + x, n + 12, .16, .035, 3200); } for (let q = 0; q < 4; q++) { e("drum", s + q * BEAT, .9, 33); e("tick", s + q * BEAT + .25, .14); if (q % 2) e("snare", s + q * BEAT, .34); } } for (const [b, n, l] of HOOK) if (b * BEAT < bars * BAR) e("brass", t + b * BEAT, n, l * BEAT * .92, .15); e("crash", t); if (crowd) e("crowd", t, bars * BAR, .13); }
function drawScore(d) {
  const ev = [], e = (n, t, ...a) => ev.push([t, n, a]), N = d.groups.length;
  if (d.short) {
    const c = cutOf(d); e("braam", 0, 33, .36, 1.8); e("crash", 0, .34); heart(e, 0, 2); e("riser", BAR, BAR, .26); e("low", 0, 33, 4, .16); e("claps", BAR, 1.6, .08);
    for (let i = 0; i < N; i++) { const t = c.intro + i * c.each, k = [0, 1, 0, 3, 2, 3, 5, 7][i % 8], heat = .4 + .6 * (i / Math.max(1, N - 1)); e("low", t, 33 + k, BAR, .17); e("riser", t, BAR, .24); for (let q = 0; q < 8; q++) { e("tick", t + q * .25, .1); e("snare", t + 1 + q * .125, .05 + q * .025); } e("drum", t, .8); tension(e, t + BAR, 1, k, heat); e("braam", t + BAR, 33 + k, .36, 1.4); e("crash", t + BAR, .3); e("crowd", t + BAR + .1, 1.8, .14); }
    const z = c.intro + N * c.each; anthem(e, z, 2); e("claps", z, 3.6, .12); return ev;
  }
  heart(e, 0, 6); for (let i = 0; i < 3; i++) e("braam", i * BAR, [33, 32, 36][i], .32, 1.7); e("riser", 2 * BAR, BAR, .22); e("low", 0, 33, 6, .14);
  tension(e, 3 * BAR, 3, 0, .15); e("braam", 4 * BAR, 33, .34, 2); e("claps", 4 * BAR + .2, 3, .09); e("crowd", 4 * BAR, 3.4, .12);
  for (let i = 0; i < N; i++) { const t = INTRO + i * EACH, k = [0, 1, 0, 3, 2, 3, 5, 7][i % 8], heat = i / Math.max(1, N - 1); e("low", t, 33 + k, BAR, .17); for (let q = 0; q < 8; q++) e("tick", t + q * .25, .1); e("riser", t, BAR, .2 + heat * .1); for (let q = 0; q < 8; q++) e("snare", t + 1 + q * .125, .05 + q * .025); e("drum", t, .8); e("drum", t + BEAT, .5);
    tension(e, t + BAR, 2, k, .25 + heat * .75); e("braam", t + BAR, 33 + k, .36, 1.5); e("crash", t + BAR, .3); e("drum", t + BAR + .78 * BAR, 1, 31); e("crowd", t + BAR + .1, 2.6, .1 + heat * .06); e("claps", t + BAR + .5, 1.6, .05 + heat * .04); }
  const z = INTRO + N * EACH; anthem(e, z, 4); e("claps", z + 3 * BAR, 3.6, .13); e("crowd", z + 3 * BAR, 4, .2); e("braam", z + 4 * BAR, 33, .3, 1.8); for (const n of [57, 64, 69, 73, 76]) e("brass", z + 4 * BAR, n, 1.6, .07); e("crash", z + 4 * BAR, .4); e("drum", z + 4 * BAR, 1.1, 29);
  return ev;
}
function finalScore() {
  const ev = [], e = (n, t, ...a) => ev.push([t, n, a]);
  e("low", 0, 33, 8, .17); e("crowd", 0, 8, .1); [2, 3, 4, 5].forEach((t, i) => { e("braam", t, 33 + i, .26, .9); e("drum", t, 1, 29); }); e("riser", 4, 2, .3); e("braam", 6, 33, .4, 2); e("crash", 6, .4);
  [8, 9, 10, 11].forEach((t, i) => { e("drum", t, 1.1, 29); e("braam", t, 33 + [0, 3, 5, 7][i], .32, .8); for (let q = 0; q < 8; q++) e("tick", t + q * .125, .12); }); e("riser", 10, 2, .3); heart(e, 12, 2); e("low", 12, 28, 2, .2);
  tension(e, 14, 3, 0, .45); tension(e, 20, 3, 3, .85); for (const t of [14.5, 20.5]) { e("braam", t, 33, .34, 1.6); e("crowd", t, 5, .14); } e("riser", 24, 2, .34);
  anthem(e, 26, 3); e("claps", 26, 6, .1); e("braam", 32, 33, .42, 1.8); e("crash", 32, .4); tension(e, 32, 3, 0, 1); e("riser", 36, 2, .3);
  e("low", 38, 33, 5, .18); heart(e, 38, 5); for (let i = 0; i < 4; i++) for (const n of CH[i]) e("pad", 38 + i * 1.25, n + 12, 1.2, .05); e("riser", 41, 2, .26);
  [43, 44, 45].forEach((t, i) => { e("braam", t, 33 + i * 2, .4, .9); e("drum", t, 1.1, 29); e("beep", t, .16); e("beep", t + .5, .1); }); for (let q = 0; q < 16; q++) e("snare", 45 + q * .0625, .05 + q * .014);
  e("whistle", 46, .25); e("whistle", 46.35, 1.1); e("crowd", 46, 4, .26); e("claps", 46, 3.6, .12); anthem(e, 46, 2, false); e("braam", 46, 33, .34, 2);
  return ev;
}

/* ================= playing ================= */
export const FILMS = { draw: { length: drawLength, paint: drawScene, score: drawScore }, final: { length: () => FINAL, paint: finalScene, score: finalScore } };
export function paintAt(ctx, film, t, data) { g = ctx; g.setTransform(1, 0, 0, 1, 0, 0); film.paint(t, data); }
export { orchestra };
/* The way out of every sound: louder than the notes themselves, with a limiter so it never cracks, and to the
   speaker the host chose (the laptop, while the picture goes to the projector). Remembered on this computer. */
const keep = { get: (k, d) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private window */ } } };
const outs = new Set();
function way(ac) {
  const gain = ac.createGain(), lim = ac.createDynamicsCompressor(); gain.gain.value = sound.get().loud;
  lim.threshold.value = -5; lim.knee.value = 4; lim.ratio.value = 20; lim.attack.value = .002; lim.release.value = .12; gain.connect(lim); lim.connect(ac.destination);
  const o = { ac, gain }; outs.add(o); const { sink } = sound.get(); if (sink && ac.setSinkId) ac.setSinkId(sink === "default" ? "" : sink).catch(() => {});
  return gain;
}
export const sound = {
  canChoose: () => "setSinkId" in (window.AudioContext?.prototype || {}),
  get: () => ({ sink: keep.get("acl-cup-speaker", ""), loud: Number(keep.get("acl-cup-loud", 2.5)) || 2.5 }),
  louder(v) { keep.set("acl-cup-loud", v); for (const o of outs) if (o.ac.state === "closed") outs.delete(o); else o.gain.gain.value = v; },
  async choose(id) {
    try { const ac = new AudioContext(); await ac.setSinkId(id === "default" ? "" : id); await ac.close(); } catch { return false; }
    keep.set("acl-cup-speaker", id); for (const o of outs) if (o.ac.state === "closed") outs.delete(o); else await o.ac.setSinkId(id === "default" ? "" : id).catch(() => {});
    return true;
  }
};
async function play(film, canvas, data, stopped) {
  canvas.width = W; canvas.height = H; const ctx = canvas.getContext("2d", { alpha: false }), length = film.length(data), notes = film.score(data).sort((a, b) => a[0] - b[0]);
  let ac = null, band = null; try { ac = new (window.AudioContext || window.webkitAudioContext)(); void ac.resume(); band = orchestra(ac, way(ac)); } catch { ac = null; }
  hall(); backs();
  const start = performance.now() + 120, zero = ac ? ac.currentTime + .12 : 0; let i = 0;
  // A timer as well: a covered window pauses animation frames, and the film must still end.
  const frame = () => new Promise((r) => { let done = false; const go = () => { if (!done) { done = true; r(); } }; requestAnimationFrame(go); setTimeout(go, 250); });
  for (;;) {
    const t = Math.max(0, (performance.now() - start) / 1000); if (t >= length || stopped()) break;
    // Notes are created just before they sound, so finished ones are freed.
    while (i < notes.length && notes[i][0] < t + .7) { const [at0, name, args] = notes[i++]; if (band && at0 > t - .15) band[name](Math.max(ac.currentTime + .005, zero + at0), ...args); }
    paintAt(ctx, film, t, data); await frame();
  }
  if (!stopped()) paintAt(ctx, film, length - 1.2, data); // the last picture stays until the host goes on
  if (ac) { band.master.gain.setTargetAtTime(0, ac.currentTime, .12); setTimeout(() => ac.close().catch(() => {}), 700); }
}
export const drawFilm = (canvas, data, stopped) => play(FILMS.draw, canvas, data, stopped);
export const finalFilm = (canvas, data, stopped) => play(FILMS.final, canvas, data, stopped);

/* ================= live sounds of the big screen ================= */
// Short cues between the films: a question opens, the last seconds, time, a result with suspense, a winner.
let live = null;
export function cue(name) {
  try {
    if (!live) { const ac = new (window.AudioContext || window.webkitAudioContext)(); live = { ac, band: orchestra(ac, way(ac)) }; }
    void live.ac.resume(); const b = live.band, t = live.ac.currentTime + .03;
    if (name === "ready") { [0, 1, 2].forEach((i) => { b.drum(t + i, .7, 31); b.beep(t + i, .09); }); b.riser(t + 1, 2, .14); }
    else if (name === "open") { b.braam(t, 33, .2, .9); b.crash(t, .14); }
    else if (name === "tick") { b.beep(t, .07); b.drum(t, .35, 31); }
    else if (name === "time") { b.braam(t, 31, .28, 1.2); b.drum(t, 1, 28); }
    else if (name === "key") { for (const [i, m] of [69, 73, 76, 81].entries()) b.brass(t + i * .09, m, .5, .06); b.crash(t, .12); }
    else if (name === "goal") { for (const [i, m] of [76, 81].entries()) b.brass(t + i * .1, m, .3, .07); b.crowd(t, 1.2, .12); }
    else if (name === "roll") { for (let q = 0; q < 28; q++) b.snare(t + q * .07, .03 + q * .006); b.riser(t, 2, .2); b.low(t, 33, 2, .16); }
    else if (name === "hit") { b.braam(t, 36, .3, 1.1); b.crash(t, .3); b.drum(t, 1, 29); b.claps(t + .1, 1.2, .09); }
    else if (name === "win") { b.crash(t, .4); b.drum(t, 1.1, 29); for (const [q, m, l] of HOOK.slice(0, 10)) b.brass(t + q * BEAT * .8, m, l * BEAT * .75, .13); for (const c of [0, 1.6, 3.2, 4.4]) for (const m of CH[0]) b.pad(t + c, m, 1.6, .03); b.crowd(t, 6, .2); b.claps(t, 5.5, .12); }
  } catch { /* no sound on this computer */ }
}
