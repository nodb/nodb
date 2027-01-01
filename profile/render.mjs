// config.json + github.json + solved.json + avatar.png -> cards/*.svg and ../README.md
import { readFileSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { createHash } from "node:crypto";
import sharp from "sharp";
import subsetFont from "subset-font";
import * as icons from "simple-icons";

const at = p => new URL(p, import.meta.url);
const cfg = JSON.parse(readFileSync(at("./config.json"))), gh = JSON.parse(readFileSync(at("./github.json"))), ac = JSON.parse(readFileSync(at("./solved.json")));
const font = (pkg, f) => readFileSync(at(`./node_modules/@fontsource/${pkg}/files/${pkg}-${f}-normal.woff2`));
const FONTS = [["J", 500, font("jetbrains-mono", "latin-500")], ["J", 800, font("jetbrains-mono", "latin-800")],
  ["K", 500, font("nanum-gothic-coding", "korean-400")], ["K", 800, font("nanum-gothic-coding", "korean-700")]];
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const wide = c => /[\u1100-\uffdc]/.test(c);
const width = (s, size) => [...s].reduce((w, c) => w + (wide(c) ? 1 : .6) * size, 0);
const n1 = v => +v.toFixed(1);
const GAP = 10; // space under each card
const LOOP = 10; // seconds: build, hold, clear
// [light, dark]. Our own bright colours, not GitHub's. The first seven are ordered so that neighbours in the chart also differ for colour-blind readers
const LANG = { Java: ["#F2590D", "#FF7A1A"], JavaScript: ["#F5AE00", "#FFD23F"], Python: ["#1F74FF", "#3D8BFF"], CSS: ["#F0357A", "#FF5C93"], PLpgSQL: ["#00A3B8", "#12C2D9"], "C++": ["#7C3AED", "#8F5CFF"], C: ["#12A84A", "#2BD46A"],
  Dart: ["#00A38A", "#1FD6B5"], CMake: ["#E5322D", "#FF5A52"], HTML: ["#E5322D", "#FF5A52"], TypeScript: ["#1F74FF", "#3D8BFF"], Kotlin: ["#B032E0", "#CF6BFF"], "C#": ["#5E9E00", "#9BE03A"], Jinja: ["#B032E0", "#CF6BFF"], Other: ["#AEBBD0", "#56657F"] };

// The six text sizes, in units of a full-width card (1280 units). Every text uses one of them.
const T = { title: 25, number: 22, head: 21, body: 19.5, small: 17, tag: 15 };
// Cards drawn at another scale enlarge them, so that a role looks the same size on the page everywhere
const scaled = k => Object.fromEntries(Object.entries(T).map(([role, size]) => [role, +(size * k).toFixed(2)]));
const M = 28, OW = 1280 + M * 2; // the framed project cards: 1336 units across the same width
const F = scaled(OW / 1280);

// ---------- drawing helpers ----------
const text = (x, y, s, size, fill, { bold, end, mid } = {}) =>
  `<text x="${n1(x)}" y="${n1(y)}" font-size="${size}" fill="${fill}"${bold ? ' font-weight="800"' : ""}${end ? ' text-anchor="end"' : mid ? ' text-anchor="middle"' : ""}>${esc(s)}</text>`;
const sq = (x, y, s, fill, r = s * .18, extra = "") => `<rect x="${n1(x)}" y="${n1(y)}" width="${n1(s)}" height="${n1(s)}" rx="${n1(r)}" fill="${fill}"${extra}/>`;
const pop = (delay, body, cls) => cls === "w" || cls === "o" ? `<g class="${cls}" style="animation-delay:${delay.toFixed(2)}s">${body}</g>` : body;
// highlight wave: everything stays visible, a light passes over squares and letters and they return to their own colour
const REST = LOOP, blend = (a, b, k) => "#" + [1, 3, 5].map(i => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - k) + parseInt(b.slice(i, i + 2), 16) * k).toString(16).padStart(2, "0")).join("");
const WAVE_CSS = `.g{animation:g ${REST}s ease-in-out infinite both}
@keyframes g{0%,${120 / REST}%,100%{fill:var(--b)}${48 / REST}%{fill:var(--g)}}
@keyframes gs{0%,${120 / REST}%,100%{stroke:var(--b)}${48 / REST}%{stroke:var(--g)}}`;
function wave(body, c, w, h, { delay = (x, y) => (x + y * 1.2) / (w + h * 1.2) * 2.4, glow = () => c.accent, tint = c.accent, shine = c.squares, still = () => false } = {}) {
  const dark = c === cfg.colors.dark, light = dark ? "#ffffff" : "#000000";
  const at = t => `animation-delay:${(LOOP * OUT + t).toFixed(2)}s`; // together with the photo and the name leaving
  return body.replace(/<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"([^>]*?) fill="(#\w{6})"/g, (m, x, y, rw, rh, rest, f) => {
    const tile = +rw === 141 && +rh === 134, /* a stack tile; a tag can be as wide, never as high */ empty = f === c.squares[0]; if (!tile && (+rw > 30 || +rh > 30)) return m;
    const to = tile ? blend(f, c.accent, .3) : empty ? blend(f, tint, .28) : dark && shine.includes(f) ? blend(f, blend(shine.at(-1), "#ffffff", .45), .85) : dark ? blend(f, "#ffffff", .62) : blend(f, "#ffffff", .5);
    return `${m} class="g" style="--b:${f};--g:${to};${at(delay(+x, +y))}"`;
  }).replace(/<text x="([\d.]+)" y="([\d.]+)" font-size="([\d.]+)" fill="(#\w{6})"([^>]*)>([^<]*)<\/text>/g, (m, x, y, size, f, attr, str) => {
    if (still(+x, +y, +size)) return m;
    const chars = str.match(/&\w+;|./gu) ?? [], real = chars.map(ch => ch.length > 1 ? "&" : ch).join(""), full = width(real, +size);
    let px = +x - (attr.includes('"end"') ? full : attr.includes('"middle"') ? full / 2 : 0), out = "";
    for (let i = 0; i < chars.length;) { let part = chars[i++]; if (!wide(part) && i < chars.length && !wide(chars[i])) part += chars[i++];
      if (i < chars.length && chars[i] === " ") part += chars[i++];
      out += `<tspan class="g" style="${at(delay(px, +y))}">${part}</tspan>`; px += width(part.replace(/&\w+;/g, "&"), +size); }
    const g = glow(+x, +y) ?? f; return `<text x="${x}" y="${y}" font-size="${size}" fill="${f}"${attr} style="--b:${f};--g:${f === g ? blend(g, light, .6) : g}">${out}</text>`;
  }).replace(/<path class="t" d="M([-\d.]+) ([\d.]+)[^>]*? stroke="(#\w{6})"[^>]*?(?=\/>)/g, (m, x, y, f) => { // the fold chevrons take the same light on their stroke
    const g = glow(+x, +y) ?? f; return `${m} style="--b:${f};--g:${f === g ? blend(g, light, .6) : g};animation:t 1.6s ease-in-out infinite,gs ${REST}s ease-in-out ${(LOOP * OUT + delay(+x, +y)).toFixed(2)}s infinite both"`;
  });
}
const head = (c, title, cmd, x = 40) => sq(x, 30, 13, c.accent, 2) + text(x + 23, 43, title, T.head, c.text, { bold: 1 }) + text(x + 23 + width(title, T.head) + 14, 43, cmd, T.small, c.dim);
function wrap(s, size, max) {
  const lines = [""];
  for (const w of s.split(" ")) { const t = (lines.at(-1) + " " + w).trim(); width(t, size) > max && lines.at(-1) ? lines.push(w) : lines[lines.length - 1] = t; }
  return lines;
}
// a frame's background with a hole for the card on it: the card's content area has no fill, so it shows the page's own colour in either mode
const roundRect = (x, y, w, h, r) => `M${x + r} ${y}H${x + w - r}A${r} ${r} 0 0 1 ${x + w} ${y + r}V${y + h - r}A${r} ${r} 0 0 1 ${x + w - r} ${y + h}H${x + r}A${r} ${r} 0 0 1 ${x} ${y + h - r}V${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}Z`;
const around = (c, frame, [x, y, w, h]) => `<path d="${frame}${roundRect(x, y, w, h, 18)}" fill="${c.card}" fill-rule="evenodd"/><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="18" fill="none" stroke="${c.border}" stroke-width="2"/>`;
async function save(name, w, h, label, draw, fx, view = [0, 0, w, h + GAP], frame) {
  for (const mode of ["light", "dark"]) {
    const c = cfg.colors[mode], raw = draw(c, mode), body = name === "header" ? raw : wave(raw, c, w, h, fx?.(c));
    const used = { 500: "", 800: "" };
    for (const m of raw.matchAll(/<text([^>]*)>([^<]*)</g)) used[m[1].includes("800") ? 800 : 500] += m[2].replace(/&\w+;/g, "&<>\"");
    let css = "";
    for (const [fam, weight, buf] of FONTS) {
      const chars = [...new Set(used[weight])].filter(ch => wide(ch) === (fam === "K")).join("");
      if (chars) css += `@font-face{font-family:${fam};font-weight:${weight};src:url(data:font/woff2;base64,${(await subsetFont(buf, chars, { targetFormat: "woff2" })).toString("base64")})}`;
    }
    writeFileSync(at(`./cards/${name}-${mode}.svg`), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${view.join(" ")}" width="${view[2]}" height="${view[3]}" role="img" aria-label="${esc(label)}"><style>${css}
svg{font-weight:500}text{font-family:J,K,ui-monospace,monospace;white-space:pre}
${name === "header" ? "" : WAVE_CSS}
@media(prefers-reduced-motion:reduce){*{animation:none!important}}</style>
${frame ? frame(c) : `<rect x="1" y="1" width="${w - 2}" height="${h - 2}" rx="18" fill="${c.card}" stroke="${c.border}" stroke-width="2"/>`}
${body}
</svg>\n`);
  }
  return { name, label };
}
const icon = (key, x, y, size, c) => {
  const s = size / 24, line = d => `<g transform="translate(${x} ${y}) scale(${s})" fill="none" stroke="${c.accent}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${d}</g>`;
  if (key === "db") return line('<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.700 3.600 3 8 3s8-1.300 8-3V5M4 12c0 1.700 3.600 3 8 3s8-1.300 8-3"/>');
  const i = icons["si" + key[0].toUpperCase() + key.slice(1)];
  const lum = [0, 2, 4].map(k => parseInt(i.hex.slice(k, k + 2), 16)).reduce((a, v, k) => a + v * [.3, .59, .11][k], 0);
  const onDark = c.card === cfg.colors.dark.card, fill = (onDark && lum < 70) || (!onDark && lum > 185) ? c.text : "#" + i.hex;
  return `<path transform="translate(${x} ${y}) scale(${s})" fill="${fill}" d="${i.path}"/>`;
};

const pic = ({ name, label, frag }, w, align, more = "") => `<picture><source media="(prefers-color-scheme: dark)" srcset="./profile/cards/${name}-dark.svg${frag ? `#${frag}` : ""}"><img src="./profile/cards/${name}-light.svg${frag ? `#${frag}` : ""}" width="${w}"${align ? ` align="${align}"` : ""}${more} alt="${esc(label)}"></picture>`;
const link = (p, url, w, align) => url ? `<a href="${url}">${pic(p, w, align)}</a>` : pic(p, w, align);

// ---------- data ----------
const FACE = 56;
const face = file => sharp(readFileSync(at(file))).ensureAlpha().resize(FACE, FACE, { fit: "cover" }).raw().toBuffer();
const FACES = { dark: await face("./avatar.png"), light: await face("./avatar-light.png") }; // the light one has no bright rim around the hat
const GLYPH = { A: "01110 10001 10001 11111 10001 10001 10001", B: "11110 10001 10001 11110 10001 10001 11110", C: "01111 10000 10000 10000 10000 10000 01111", D: "11110 10001 10001 10001 10001 10001 11110", E: "11111 10000 10000 11110 10000 10000 11111", H: "10001 10001 10001 11111 10001 10001 10001", I: "111 010 010 010 010 010 111", N: "10001 11001 10101 10101 10011 10001 10001", O: "01110 10001 10001 10001 10001 10001 01110", " ": "0 0 0 0 0 0 0" };
const nameCols = [...cfg.name].reduce((n, ch) => n + (GLYPH[ch]?.indexOf(" ") > 0 ? GLYPH[ch].split(" ")[0].length : 1) + 1, 1);
const MIN = 27, pad = Math.max(0, MIN - nameCols) >> 1; // short names are centred on a wider grid
const lit = new Set(); let cols = 1 + pad;
for (const ch of cfg.name) { const g = (GLYPH[ch] ?? (() => { throw new Error(`Add "${ch}" to GLYPH`) })()).split(" "); g.forEach((r, y) => [...r].forEach((v, x) => v === "1" && lit.add(`${cols + x},${y + 1}`))); cols += g[0].length + 1; }
cols = Math.max(cols, MIN);
const xs = [...lit].map(k => +k.split(",")[0]), x0 = Math.min(...xs), x1 = Math.max(...xs);
const mix = (stops, t) => { const n = stops.length - 1, i = Math.min(n - 1, Math.floor(t * n)), k = t * n - i, a = stops[i], b = stops[i + 1]; return "#" + [1, 3, 5].map(i => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - k) + parseInt(b.slice(i, i + 2), 16) * k).toString(16).padStart(2, "0")).join(""); }; // name gradient
const num = v => v.toLocaleString("en-US");
const rand = (s => () => (s = (s * 16807) % 2147483647) / 2147483647)(77);
const jit = Array.from({ length: cols * 9 }, () => rand());
const noise = Array.from({ length: cols * 9 }, () => rand() < .5 ? 1 + Math.floor(rand() * 3.4) : 0);

rmSync(at("./cards/"), { recursive: true, force: true }); mkdirSync(at("./cards/"), { recursive: true });
// 1 header: one wave runs from the top left to the bottom right. It fills in the photo and the name;
// the next wave clears the photo and turns the name into sparkling squares; then the first one comes again.
const WAVE = 1.9, LEAD = WAVE + .3, OUT = 1 - LEAD / LOOP; // seconds per wave; the refill follows as soon as the last corner has cleared; share of the loop when things leave
const pc = v => `${n1(v * 100)}%`, IN = pc(LEAD / LOOP), FADE = .72 / LOOP, GONE = pc(LEAD / LOOP + FADE); // one square takes .72 s
const HEADER_CSS = `<style>.w{animation:w ${LOOP}s ease-in-out infinite both}.n{opacity:0;animation:n ${LOOP}s ease-in-out infinite both}.m{animation-name:m}.o{animation:o 1s ease-out both}
@keyframes w{0%{opacity:0;animation-timing-function:ease-out}${pc(FADE)},${pc(OUT)}{opacity:1;animation-timing-function:ease-out}${pc(OUT + FADE)},100%{opacity:0}}
@keyframes n{0%{opacity:0}6%{opacity:var(--o)}10%{opacity:calc(var(--o)*.35)}14%{opacity:var(--o)}${IN}{opacity:calc(var(--o)*.7)}${GONE},100%{opacity:0}}
@keyframes m{0%{opacity:0}6%{opacity:calc(var(--o)*.5)}9%{opacity:var(--o)}13%{opacity:calc(var(--o)*.4)}16.5%,${IN}{opacity:var(--o)}${GONE},100%{opacity:0}}
@keyframes q{0%{opacity:0}6%{opacity:calc(var(--o)*.7)}8%{opacity:calc(var(--o)*.3)}11.5%{opacity:var(--o)}15%{opacity:calc(var(--o)*.35)}${IN}{opacity:var(--o)}${GONE},100%{opacity:0}}
@keyframes r{0%{opacity:0}6%{opacity:calc(var(--o)*.35)}10.5%{opacity:calc(var(--o)*.8)}14%{opacity:calc(var(--o)*.3)}${IN}{opacity:var(--o)}${GONE},100%{opacity:0}}
@keyframes o{from{opacity:0}to{opacity:1}}.q{animation-name:q}.r{animation-name:r}</style>`;
const header = await save("header", 1280, 420, `${cfg.name}. ${cfg.role}. ${cfg.location}`, (c, mode) => {
  c = { ...c, squares: c.headerSquares ?? c.squares };
  // on a light card pale gaps wash the photo out, so there the gaps are thinner and the colors deeper
  const px = FACES[mode], pale = mode === "light", P = 368 / FACE, S = P - 1.4, F = pale ? P - .6 : S;
  const tone = rgb => pale ? rgb.map(q => 255 * (q / 255) ** 1.35) : rgb; let out = ""; const diag = {};
  for (let y = 0; y < FACE; y++) for (let x = 0; x < FACE; x++) {
    const i = (y * FACE + x) * 4;
    if (px[i + 3] < 128) continue;
    (diag[x + y >> 1] ??= []).push(sq(48 + x * P, 26 + y * P, F, "#" + tone([...px.subarray(i, i + 3)]).map(q => Math.min(255, Math.round(q / 5) * 5).toString(16).padStart(2, "0")).join(""), 1.2));
  }
  // squares that sparkle where the photo was: grouped by diagonal and by four different rhythms
  const spark = {}, rnd = (s => () => (s = (s * 16807) % 2147483647) / 2147483647)(4242);
  for (let y = 0; y < FACE; y++) for (let x = 0; x < FACE; x++) {
    const a = rnd(), b = rnd(), v = rnd(); if (a > .5) continue;
    (spark[`${x + y >> 1},${["n", "n m", "n q", "n r"][Math.floor(v * 4)]}`] ??= []).push(sq(48 + x * P, 26 + y * P, S, mix(c.name, x / (FACE - 1)), 1.2, ` fill-opacity="${[.28, .28, .5, .5, .75, 1][Math.floor(b * 6)]}"`));
  }
  for (const [k, v] of Object.entries(spark)) { const [d, cls] = k.split(","); out += `<g class="${cls}" style="--o:1;animation-delay:${(d / FACE * WAVE - LEAD).toFixed(2)}s">${v.join("")}</g>`; }
  for (const [k, v] of Object.entries(diag)) out += pop(k / FACE * WAVE, v.join(""), "w");
  const empty = `<defs><pattern id="e" x="48" y="26" width="${P}" height="${P}" patternUnits="userSpaceOnUse">${sq(0, 0, S, c.squares[0], 1.2)}</pattern></defs><rect x="48" y="26" width="368" height="368" fill="url(#e)"/>`;
  const at = (x, y) => (x + y) / (cols + 8) * WAVE;
  const X = 474, G = 754 / cols, B = G - 3.2;
  let base = "", nz = "", word = "";
  for (let x = 0; x < cols; x++) { let w = "";
    for (let y = 0; y < 9; y++) { const n = noise[x * 9 + y];
      base += sq(X + x * G, 31 + y * G, B, c.squares[0]); if (n) nz += sq(X + x * G, 31 + y * G, B, mix(c.name, Math.min(1, Math.max(0, (x - x0) / (x1 - x0)))), undefined, ` class="${jit[x * 9 + y] < .5 ? "n" : "n m"}" style="--o:${[0, .28, .5, .75, 1][n]};animation-delay:${(at(x, y) - LEAD).toFixed(2)}s"`);
      if (lit.has(`${x},${y}`)) w += sq(X + x * G, 31 + y * G, B, mix(c.name, (x - x0) / (x1 - x0)), undefined, ` class="w" style="animation-delay:${at(x, y).toFixed(2)}s"`); }
    word += w; }
  const ty = 31 + 9 * G + 47;
  return HEADER_CSS + empty + out + base + nz + word + pop(.2, text(X, ty, cfg.role, T.title, c.text, { bold: 1 }), "o") + pop(.4, sq(X, ty + 23, 10, c.accent, 2) + text(X + 20, ty + 33, cfg.location, T.small, c.dim), "o");
});
// 2 about: like git log --graph. Newest on top; each branch grows upwards from its commit on the main line
const log = cfg.about.flatMap((b, g) => [...b.items.map(([t, d], n) => ({ g, t, d, n })), { g, t: b.title, d: b.date, main: b.label }]);
const aboutH = 100 + (log.length - 1) * 46 + 42;
const about = await save("about", 1280, aboutH, "About: " + cfg.about.map(b => `${b.date} ${b.title} (${b.items.map(i => `${i[1]} ${i[0]}`).join(", ")})`).join("; "), (c, mode) => {
  const Y = i => 100 + i * 46, MX = 57, BX = 99, col = g => c.branches[g % c.branches.length];
  // the graph is always there. One soft band of light glides down behind a stencil of its lines and squares,
  // passing every height at the same moment and speed as the light on the text next to it
  const SPEED = (1280 + aboutH * 1.2) / 2.88, RISE = SPEED * .48, FALL = SPEED * .72, shape = [], squares = [];
  const solid = (d, color) => { shape.push(d); return `<path d="${d}" fill="none" stroke="${color}" stroke-width="3"/>`; };
  const dot = (i, x, size, fill, stroke) => { const a = `x="${x - size / 2}" y="${Y(i) - size / 2}" width="${size}" height="${size}" rx="${size / 4.3}"`;
    squares.push(`<rect class="b" ${a} ${i ? 'fill="#999"' : 'fill="#000" stroke="#999" stroke-width="3"'}/>`); return `<rect class="b" ${a} fill="${fill}"${stroke}/>`; };
  let lines = "", o = "";
  const mains = log.flatMap((r, i) => r.main ? [i] : []);
  mains.forEach((i, g) => { if (g < mains.length - 1) lines += solid(`M${MX} ${Y(mains[g + 1])}V${Y(i)}`, c.accent);
    const first = i - 1, last = i - cfg.about[g].items.length;
    if (last <= first) lines += solid(`M${MX} ${Y(i)}C${MX} ${Y(i) - 30} ${BX} ${Y(first) + 34} ${BX} ${Y(first)}V${Y(last)}`, col(g)); });
  log.forEach(({ g, t, d, n, main }, i) => {
    const y = Y(i) + 7, hash = createHash("sha1").update(t).digest("hex").slice(0, 7); let x = 134, l = text(x, y, hash, T.body, c.dim); x += width(hash, T.body) + 14;
    if (main) { l += text(x, y, `(${main})`, T.body, col(g), { bold: 1 }); x += width(`(${main})`, T.body) + 12; }
    const node = main ? dot(i, MX, 18, c.accent, "") : dot(i, BX, 14, i ? col(g) : c.card, ` stroke="${col(g)}" stroke-width="3"`);
    o += pop(0, node + l + text(x, y, t, T.body, c.text, { bold: main }) + text(1236, y, d, T.small, main ? c.text : c.dim, { end: 1 }), "l");
  });
  const top = -SPEED * .48 - 80 / 1.2 - FALL, travel = aboutH - top, all = shape.join(""); // band position when the wave sets off
  const light = `<defs><linearGradient id="u" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".3" stop-color="#fff" stop-opacity="${mode === "dark" ? .42 : .28}"/><stop offset=".6" stop-color="#fff" stop-opacity="${mode === "dark" ? .95 : .62}"/><stop offset=".8" stop-color="#fff" stop-opacity="${mode === "dark" ? .42 : .28}"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
<mask id="s" maskUnits="userSpaceOnUse" x="20" y="60" width="110" height="${aboutH - 60}"><path d="${all}" fill="none" stroke="#fff" stroke-opacity=".16" stroke-width="11"/><path d="${all}" fill="none" stroke="#fff" stroke-width="3.2"/>${squares.join("")}</mask></defs>
<g mask="url(#s)"><rect class="u" x="20" y="${n1(top)}" width="110" height="${n1(RISE + FALL)}" fill="url(#u)"/></g>`;
  return `<style>.u{animation:u ${REST}s linear ${n1(LOOP * OUT)}s infinite both}@keyframes u{0%{transform:none}${n1(travel / SPEED / REST * 100)}%,100%{transform:translateY(${n1(travel)}px)}}</style>` + head(c, "about", "git log --graph --all") + lines + o + light;
}, c => ({ glow: (x, y) => y < 60 ? c.accent : c.branches[log[Math.min(log.length - 1, Math.max(0, Math.round((y - 107) / 46)))].g % c.branches.length] }));
// 3 stack: one labelled block per group, 8 tiles to a row
let stackH = 76;
const groups = cfg.stack.map(({ label, items }) => { const y = stackH; stackH += 26 + Math.ceil(items.length / 8) * 146 + 14; return { label, items, y }; });
const stack = await save("stack", 1280, stackH + 4, "Stack. " + groups.map(g => `${g.label}: ${g.items.map(s => s[0]).join(", ")}`).join(". "), c => head(c, "stack", `ls ~/stack | wc -l  ${groups.reduce((a, g) => a + g.items.length, 0)}`) +
  groups.map(g => text(40, g.y + 16, g.label, T.body, c.accent, { bold: 1 }) + g.items.map(([label, key], i) => { const x = 40 + (i % 8) * 151.2, y = g.y + 30 + Math.floor(i / 8) * 146;
    return `<rect x="${n1(x)}" y="${y}" width="141" height="134" rx="14" fill="${c.tile}" stroke="${c.border}" stroke-width="2"/>` + icon(key, n1(x + 47.5), y + 26, 46, c) + text(x + 70.5, y + 108, label, T.small, c.text, { bold: 1, mid: 1 }); }).join("")).join(""));
// 4 stats
const S = [["commits", gh.commits], ["PRs", gh.prs], ["repos", gh.repos], ["followers", gh.followers], ["issues", gh.issues]];
const stats = await save("stats", 635, 400, "Public GitHub stats: " + S.map(s => `${num(s[1])} ${s[0]}`).join(", "), c => head(c, "stats", "all time") +
  S.map(([k, v], i) => { const x = 52 + i * 112, n = Math.max(v ? 1 : 0, Math.round(Math.log10(v + 1) * 3)); let o = "";
    for (let b = 0; b < n; b++) o += pop(.2 + i * .15 + b * .1, [0, 1, 2].map(q => sq(x + q * 30, 326 - b * 23, 27, c.squares[Math.min(4, 1 + Math.ceil((b + 1) / n * 3))], 4).replace('height="27"', 'height="20"')).join(""), "d");
    return o + pop(.6 + i * .15 + n * .1, text(x + 43.5, 326 - n * 23 + 9, num(v), T.number, c.text, { bold: 1, mid: 1 })) + text(x + 43.5, 374, k, T.small, c.dim, { mid: 1 }); }).join(""), undefined, [0, 0, 640, 410]);
// 5 languages (largest remainder -> exactly 100 squares)
const ls = Object.entries(gh.languages).filter(l => !cfg.hideLanguages.includes(l[0])).sort((a, b) => b[1] - a[1]), sum = ls.reduce((a, l) => a + l[1], 0);
let top = ls.slice(0, 7).map(([k, v]) => [k, v / sum * 100]); if (ls.length > 7) top.push(["Other", ls.slice(7).reduce((a, l) => a + l[1], 0) / sum * 100]);
let left = 100 - top.reduce((a, t) => a + Math.floor(t[1]), 0);
const extra = new Set([...top].sort((a, b) => b[1] % 1 - a[1] % 1).slice(0, left).map(t => t[0])); top = top.map(([k, v]) => [k, Math.floor(v) + extra.has(k)]);
const languages = await save("languages", 635, 400, "Languages: " + top.map(t => `${t[0]} ${t[1]}%`).join(", "), c => {
  const col = k => (LANG[k] ?? LANG.Other)[c === cfg.colors.dark ? 1 : 0], cells = top.flatMap(([k, v]) => Array(v).fill(col(k)));
  return head(c, "languages", "1 square = 1%") + cells.map((f, i) => sq(42 + i % 10 * 29, 80 + Math.floor(i / 10) * 29, 25, c.squares[0], 5) + pop(.1 + i * .025, sq(42 + i % 10 * 29, 80 + Math.floor(i / 10) * 29, 25, f, 5))).join("") +
    top.map(([k, v], i) => pop(.3 + i * .25, sq(362, 86 + i * 34, 15, col(k), 3) + text(388, 100 + i * 34, k, T.body, c.text) + text(595, 100 + i * 34, v + "%", T.body, c.dim, { end: 1 }))).join("") +
    (cfg.hideLanguages.length ? text(362, 372, "* 노트북 파일 제외", T.tag, c.dim) : "");
}, undefined, [-5, 0, 640, 410]);
// 6 projects, colored like the branch of the about card that each one started on
const era = period => {
  const g = Math.max(0, cfg.about.findIndex(b => b.date <= period.slice(0, 7))), hue = c => c.branches[g % c.branches.length];
  return { g, hue, tint: c => ({ ...c, accent: hue(c), tile: c.branchBand?.[g % c.branches.length] ?? blend(c.tile, hue(c), .26), squares: c.squares.map((q, i) => i === 3 ? hue(c) : q) }) };
};
// the six projects sit in one frame, like the affiliation frames of the details: drawn once and cut into six pieces by viewBox
const PY = 50, PH = 218, PS = PH + GAP, pRows = Math.ceil(cfg.projects.length / 2), PB = PY + pRows * PS - GAP + 28;
// the frame's title and, smaller after it, what it holds: the same pair as a group head, sized for the frame's scale
const pTag = "Projects", pSub = "대표 프로젝트", tx = 40 * OW / 1280 - M, pSubX = tx + width(pTag, F.title) + 16.7;
const projects = [];
const sixFrame = (c, X, Y) => around(c, roundRect(-27, 18, 1334, PB - 18, 18), [X + 1, Y + 1, 633, 216]) + `<path d="M${n1(tx - 12)} 18H-9A18 18 0 0 0 -27 36V${PB - 18}A18 18 0 0 0 -9 ${PB}H1289A18 18 0 0 0 1307 ${PB - 18}V36A18 18 0 0 0 1289 18H${n1(pSubX + width(pSub, F.body) + 12)}" fill="none" stroke="${c.accent}" stroke-width="2"/>`;
for (const [i, p] of cfg.projects.entries()) {
  const r = i >> 1, X = i % 2 ? 645 : 0, Y = PY + r * PS, L = X + 40, R = X + 595;
  const y0 = r ? Y - GAP / 2 : 6, /* the first row drops the blank above the tag */ y1 = r === pRows - 1 ? PB + 1 : /* the gap to the next frame comes from the README */ Y + PH + GAP / 2;
  const label = `${i ? "" : `${pTag}, ${pSub}. `}${p.name} (${p.period}): ${p.text}. ${[p.language, ...p.tags].join(", ")}`;
  projects.push({ ...p, ...await save(`project-${i + 1}`, 1280, PB, label, base => {
    const c = era(p.period).tint(base);
    let o = `<path d="M${X + 2} ${Y + 68}V${Y + 19}A17 17 0 0 1 ${X + 19} ${Y + 2}H${X + 616}A17 17 0 0 1 ${X + 633} ${Y + 19}V${Y + 68}Z" fill="${c.tile}"/><path d="M${X + 2} ${Y + 68}H${X + 633}" stroke="${c.border}" stroke-width="2"/>` + (i ? "" : text(tx, 27, pTag, F.title, base.accent, { bold: 1 }) + text(pSubX, 27, pSub, F.body, base.dim)) + pop(.1, sq(L, Y + 28, 13, c.squares[3], 2) + text(L + 23, Y + 42, p.name, F.head, c.text, { bold: 1 })) + text(R, Y + 42, p.period, F.small, blend(c.dim, c.text, .55), { end: 1 });
    o += wrap(p.text, F.body, 555).map((l, k) => pop(.4 + k * .2, text(L, Y + 105 + k * 30, l, F.body, c.text))).join("");
    let x = L; const y = Y + 170;
    [p.language, ...p.tags].forEach((t, k) => { const w = width(t, F.tag) + 24; o += pop(.9 + k * .15, `<rect x="${n1(x)}" y="${y}" width="${n1(w)}" height="27" rx="7" fill="${c.squares[0]}"/>` + text(x + 12, y + 19, t, F.tag, c.text)); x += w + 9; });
    return o + (p.link ? text(R, y + 19, "open ->", F.small, c.accent, { end: 1, bold: 1 }) : text(R, y + 19, "private", F.small, c.dim, { end: 1 }));
  }, c => ({ glow: (x, y) => y < PY ? c.accent : era(p.period).hue(c) }), [i % 2 ? 640 : -M, y0, OW / 2, y1 - y0],
    c => sixFrame(c, X, Y)) });
}
// 7b fold-out details: one card per project, with the title in a band at the top
const slug = s => createHash("sha1").update(s).digest("hex").slice(0, 6);
const HINT = 60; // height of the "open" strip and the "close" box, in card units: one file has one shape
// every "open" strip and "close" box lives in one file, picked by #fragment: images of one file share one clock, so all the chevrons move together
// (each separate file starts its own clock when first drawn, and the close boxes are first drawn when a group opens)
const folds = [], foldPic = (key, label) => ({ name: "group-toggle", label, frag: key });
// opening and closing tags for a chain of nested tags, outermost first
const nest = tags => [tags.map(t => `<${t}>`).join(""), [...tags].reverse().map(t => `</${t}>`).join("")];
const times = (n, ...tags) => Array.from({ length: n }, () => tags).flat();
// GitHub gives every <details> a margin of 16 px that no README can remove. A folded inner one leaves it under the card when the
// group is closed and above the cards when it is open, so the gaps used to jump. Two things even that out:
// - the closed card starts with a transparent picture of the same height, so both states begin 16 px down
// - the pictures at the end of each state float (align="left"): what follows starts right below them, and the margins disappear behind
for (const mode of ["light", "dark"]) writeFileSync(at(`./cards/space-${mode}.svg`), '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"/>\n');
const space = (h, w = "100%") => pic({ name: "space", label: "" }, w, "left", ` height="${h}"`);
const SHRINK = times(20, "samp");

// the cards of one affiliation sit inside one big card: a head, side edges drawn by every card piece, and a bottom
// each affiliation folds on its own, like the details bar: a head button, its frame of cards, and a close box at the very bottom
const groupParts = async (about, count, group) => {
  const { hue, tint } = group, key = about.label.toLowerCase();
  const headPic = await save(`group-${key}`, 1280, 49, `${about.label} ${about.school}, 프로젝트 ${count}개 펼치기 / 접기`, base => {
    const c = tint(base);
    return text(40, 26, about.label, T.title, hue(base), { bold: 1 }) + text(40 + width(about.label, T.title) + 16, 26, about.school, T.body, base.dim);
  }, c => ({ glow: () => hue(c) }), [0, 4, 1280, 45], c => `<path d="M1 49V35A18 18 0 0 1 19 17H1261A18 18 0 0 1 1279 35V49Z" fill="${c.card}"/><path d="M28 17H19A18 18 0 0 0 1 35V49M1279 49V35A18 18 0 0 0 1261 17H${n1(40 + width(about.label, T.title) + 16 + width(about.school, T.body) + 12)}" fill="none" stroke="${hue(c)}" stroke-width="2"/>`); // the name sits in a gap of the top line
  // "open" and the chevron sit in their own strip under the head, scaling with the page like the other cards
  folds.push({ key, hue, tint });
  const hintPic = foldPic(`${key}-open`, `${about.label} 펼치기`), closePic = foldPic(`${key}-close`, `${about.label} 프로젝트 접기`);
  // Two <details> of one name, so exactly one is open. The inner one holds the closed card (head and "open") and starts open;
  // it sits in the outer summary, so a click opens the group, which closes the inner one and takes "open" away with it.
  // Every button is a link into the state it shows, which opens that state and closes the other:
  // - the closed head, "open" and the open head lead to an <rp>. It is never drawn, so there is nowhere to scroll to and the page stays put.
  //   Their addresses spell "-" as %2D: the browser still finds the <rp>, but GitHub's own script does not and leaves out its 72 px for the top bar
  // - "close" at the bottom leads to a word just above the closed title. Browsers bring a word found by "#:~:text=" to the middle of the
  //   screen, where a plain link would put it at the very top. The word is far too small to see, and the spacer after it is 1 px shorter to
  //   make up for its line. GitHub keeps such a link only as a full address. Browsers without this feature go to the card itself
  // They must all be links: each click changes the address, so that the next "close" has somewhere new to go (following the same address
  // twice leaves the card under GitHub's top bar).
  // The nested <samp> shrink the summaries' triangles to nothing, but each <summary> still leaves a row 1 px high. A click there only closes
  // the card that is open and opens no other, so the whole group vanished. `cover`, a transparent link, lies over the row, and tabindex keeps
  // the keyboard away from it. It is 92 % wide because the triangle still takes about 20 px: a wider one drops below the row and adds a gap.
  // The closed head carries the id itself: it floats, so an anchor in front of it would stay behind, higher up.
  const [open, shut] = nest(SHRINK), [tiny, normal] = nest(times(16, "samp"));
  const to = `<a href="https://github.com/nodb#user-content-${key}%2Dcard:~:text=${key}title">`, from = `<a href="#user-content-${key}%2Dlist">`, fold = `<a href="#user-content-${key}%2Dfold">`;
  const cover = `<summary tabindex="-1"><a href="#user-content-${key}%2Dlist" tabindex="-1">${space(1, "92%")}</a>`;
  return {
    head: `<div align="center">${open}<details name="${key}">${cover}\n<details name="${key}" open>${cover}</summary><rp id="${key}-fold"></rp>${tiny}${key}title${normal}${from}${space(15)}</a>${from}${pic(headPic, "100%", "left", ` id="${key}-card"`)}</a>${from}${pic(hintPic, "100%", "left")}</a></details>\n</summary>\n<rp id="${key}-list"></rp>${fold}${pic(headPic, "100%", "top")}</a>`,
    tail: `${to}${pic(closePic, "100%", "left")}</a></details>${shut}</div>`,
  };
};
const details = [];
let open; // the affiliation whose big card is being filled
const close = async () => open && details.push(open.tail);
for (const d of cfg.details) {
  const group = era(d.period);
  if (group.g !== open?.g) {
    await close();
    const parts = await groupParts(cfg.about[group.g], cfg.details.filter(x => era(x.period).g === group.g).length, group);
    open = { ...group, tail: parts.tail }; details.push(parts.head);
  }
  const id = slug(d.name), TOP = 68;
  // left: facts, tools and links; right: what was done; bottom: a screenshot. Everything is placed once on one big card...
  const facts = [["유형", d.kind], ["역할", d.role], ["수상", d.award], ["저장소", d.repo ?? (d.links.length ? "" : "비공개")]].filter(f => f[1]).map(([k, v]) => [k, wrap(v, F.body, 322)]);
  const parts = [], put = (x0, x1, y0, y1, draw) => parts.push({ x0, x1, y0, y1, draw }), line = (x, y, t, size, col, o) => put(x, x + width(t, size), y - size, y + 7, c => text(x, y, t, size, c[col], o));
  put(0, 1280, 0, TOP, c => `<path d="M2 ${TOP}V19A17 17 0 0 1 19 2H1261A17 17 0 0 1 1278 19V${TOP}Z" fill="${c.tile}"/><path d="M2 ${TOP}H1278" stroke="${c.border}" stroke-width="2"/>` +
    sq(40, 28, 13, c.squares[3], 2) + text(63, 42, d.name, F.head, c.text, { bold: 1 }) + text(63 + width(d.name, F.head) + 18, 42, d.summary, F.body, blend(c.dim, c.text, .55)) + text(1240, 42, d.period, F.small, blend(c.dim, c.text, .55), { end: 1 }));
  let y = TOP + 46;
  for (const [k, lines] of facts) { line(40, y, k, F.body, "accent", { bold: 1 }); for (const l of lines) { line(112, y, l, F.body, "text"); y += 29; } y += 7; }
  line(40, y + 4, "기술", F.body, "accent", { bold: 1 }); y += 20;
  let cx = 0;
  for (const t of d.tech) { const w = width(t, F.tag) + 24; if (cx && cx + w > 390) { cx = 0; y += 35; }
    const X = 40 + cx, Y = y; put(X, X + w, Y, Y + 27, c => `<rect x="${n1(X)}" y="${Y}" width="${n1(w)}" height="27" rx="7" fill="${c.squares[0]}"/>` + text(X + 12, Y + 19, t, F.tag, c.text)); cx += w + 8; }
  y += 27;
  let ry = TOP + 84; const right = [];
  line(478, TOP + 46, "프로젝트 상세", F.body, "accent", { bold: 1 });
  for (const lines of d.items.map(t => wrap(t, F.body, 742))) { const Y = ry; put(478, 489, Y - 13, Y, c => sq(478, Y - 13, 11, c.squares[3], 2.5)); for (const l of lines) { line(502, ry, l, F.body, "text"); right.push([ry - F.body, ry + 7]); ry += 30; } ry += 8; }
  ry -= 30;
  const clear = v => { while (right.some(([a, b]) => v > a && v < b)) v++; return v; }; // a height that cuts through no line of text
  const cuts = [0]; // ...and then cut into rows
  if (d.links.length) { const a = clear(y + 14), b = clear(a + 92); cuts.push(a, b);
    line(40, a + 18, "링크", F.body, "accent", { bold: 1 });
    d.links.forEach(([label], i) => { const X = i ? 224 : 40, W = 160; put(X, X + W, a + 32, a + 78, c => `<rect class="b" x="${X}" y="${a + 32}" width="${W}" height="46" rx="10" fill="${c.tile}" stroke="${c.border}" stroke-width="2"/>` + icon("github", n1(X + (W - 32 - width(label, F.small)) / 2), a + 44, 22, c) + text(X + (W - 32 - width(label, F.small)) / 2 + 32, a + 61, label, F.small, c.text, { bold: 1 })); });
    y = b - 14; }
  const text_ = Math.max(y, ry); let H = Math.round(text_ + 36);
  put(447, 449, TOP + 28, text_, c => `<path d="M448 ${TOP + 28}V${n1(text_)}" stroke="${c.border}" stroke-width="2"/>`);
  if (d.shot) { const file = readFileSync(at(`./shots/${d.shot}`)), m = await sharp(file).metadata(), w = Math.round(Math.min(1200, m.width * 1.25, 690 * m.width / m.height)), h = Math.round(w * m.height / m.width), X = (1280 - w) / 2, Y = Math.round(text_ + 32);
    put(X, X + w, Y, Y + h, c => `<clipPath id="v"><rect class="b" x="${X}" y="${Y}" width="${w}" height="${h}" rx="12"/></clipPath><image x="${X}" y="${Y}" width="${w}" height="${h}" clip-path="url(#v)" preserveAspectRatio="none" href="data:image/webp;base64,${file.toString("base64")}"/><rect class="b" x="${X}" y="${Y}" width="${w}" height="${h}" rx="12" fill="none" stroke="${c.border}" stroke-width="2"/>`);
    H = Y + h + 40; }
  cuts.push(H);
  const full = `${d.name}: ${d.summary}. 기간: ${d.period}. ${facts.map(f => `${f[0]}: ${f[1].join(" ")}`).join(". ")}. 기술: ${d.tech.join(", ")}. 상세: ${d.items.join(". ")}`;
  const { hue, tint } = era(d.period);
  const piece = (tag, label, x, w, y0, y1) => save(`detail-${id}${tag}`, 1280, H, label, c => parts.filter(p => p.x1 > x && p.x0 < x + w && p.y1 > y0 && p.y0 < y1).map(p => p.draw(tint(c))).join(""), c => ({ glow: () => hue(c) }), [x, y0, w, y1 - y0 + (y1 === H ? GAP * 2 : 0)],
    c => around(c, `M-27 -50H1307V${H + 50}H-27Z`, [1, 1, 1278, H - 2]) + `<rect x="-27" y="-50" width="1334" height="${H + 100}" fill="none" stroke="${hue(c)}" stroke-width="2"/>`);
  const html = [];
  if (d.links.length) {
    html.push(pic(await piece("-a", full, -M, OW, 0, cuts[1]), "100%", "top"));
    // Percent of the card; the link pieces are the clickable ones. Only sixteenths: browsers round each width down to 1/64 px,
    // and with other shares the row ends a hair short, which at some sizes moves its right line in by a whole pixel.
    const widths = d.links.length > 1 ? [18.75, 12.5] : [31.25]; let px = 0, row = "";
    for (const [i, [label, url]] of d.links.entries()) { row += link(await piece(`-l${i + 1}`, `${d.name} ${label}`, px * OW / 100 - M, widths[i] * OW / 100, cuts[1], cuts[2]), url, `${widths[i]}%`, "top"); px += widths[i]; }
    row += pic(await piece("-r", "", px * OW / 100 - M, (100 - px) * OW / 100, cuts[1], cuts[2]), `${100 - px}%`, "top");
    html.push(row, pic(await piece("-z", `${d.name} 화면`, -M, OW, cuts[2], H), "100%", "top"));
  } else html.push(pic(await piece("", full, -M, OW, 0, H), "100%", "top"));
  details.push(...html);
}
await close();
// the close chevron is the open one upside down, so both nudge by the same amount; "open" is as big as on the project cards
const chevron = c => `<path class="t" d="M632 25.7L640 33.3L648 25.7" fill="none" stroke="${c.accent}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>`;
const word = (c, y, s) => text(640, y, s, T.small, c.accent, { bold: 1, mid: 1 });
// rounded like the head: the top runs off the picture
const box = (c, hue) => `<rect x="1" y="-60" width="1278" height="${HINT + 59}" rx="18" fill="${c.card}" stroke="${hue}" stroke-width="2"/>`;
await save("group-toggle", 1280, HINT, "펼치기 / 접기", base =>
  `<style>g[id]{visibility:hidden}g[id]:target{visibility:visible}.t{animation:t 1.6s ease-in-out infinite}@keyframes t{0%,60%,100%{transform:none}30%{transform:translateY(6px)}}</style>` +
  folds.map(({ key, hue, tint }) => { const c = tint(base);
    return `<g id="${key}-open">${box(c, hue(base))}${word(c, 13.6, "open")}${chevron(c)}</g>` +
      `<g id="${key}-close">${box(c, hue(base))}<g transform="translate(0 49.9) scale(1 -1)">${chevron(c)}</g>${word(c, 45.4, "close")}</g>`; }).join(""),
  // each keeps its own colour
  () => ({ glow: () => undefined }), [0, 0, 1280, HINT], () => "");
// 6b solved.ac: 60 squares, filled as far as the way to the next tier; everything coloured, and the light, in the colour of the tier [light, dark]
const TIER = { Bronze: ["#A04F00", "#E08A3C"], Silver: ["#435F7A", "#9DB4CC"], Gold: ["#A86A00", "#F5B52E"], Platinum: ["#0ABA88", "#27E2A4"], Diamond: ["#0077B3", "#35C3FF"], Ruby: ["#D6004F", "#FF4F8B"] };
const tierHue = c => TIER[ac.tier.split(" ")[0]][c === cfg.colors.dark ? 1 : 0];
// from faint to strong, ending in the colour of the tier; on the light card by way of the bright one, to stay fresh
const tierSteps = c => { const hue = tierHue(c), bright = tierHue(cfg.colors.dark); return c === cfg.colors.dark ? [.35, .55, .78, 1].map(t => blend(c.card, hue, t)) : [blend(c.card, bright, .45), blend(c.card, bright, .75), bright, hue]; };
const acLine = `rating ${num(ac.rating)} · solved ${num(ac.solved)} · class ${ac.class}`, acNext = `${ac.progress}% to ${ac.next}`, acOn = Math.round(ac.progress * .6);
const solved = await save("solved", 1280, 148, `solved.ac ${cfg.solved}: ${ac.tier}, ${acLine}, ${acNext}`, c => {
  const hue = tierHue(c), steps = tierSteps(c);
  return head({ ...c, accent: hue }, "solved.ac", `whoami ${cfg.solved}`) + text(1238, 43, "open ->", T.small, hue, { bold: 1, end: 1 }) +
    Array.from({ length: 60 }, (_, i) => sq(40 + i * 20, 68, 16.5, i < acOn ? steps[Math.floor(i / acOn * 4)] : c.squares[0], 3)).join("") +
    text(40, 119, ac.tier, T.body, hue, { bold: 1 }) + text(40 + width(ac.tier, T.body) + 20, 119, acLine, T.body, c.text) + text(1238, 119, acNext, T.small, c.dim, { end: 1 });
}, c => ({ tint: tierHue(cfg.colors.dark), shine: tierSteps(c), glow: () => tierHue(c) }));
// 7 records
const R = cfg.records;
const recordsH = Math.max(116 + 58 * Math.max(R.education.length, R.awards.length), 124 + 32 * R.certificates.length);
const records = await save("records", 1280, recordsH, Object.values(R).flat().map(r => r.filter(Boolean).join(" ")).join(", "), c => head(c, "records", "cat education awards certificates") +
  [["education", 40], ["awards", 478], ["certificates", 930]].map(([k, x], g) => text(x, 92, k, T.body, c.accent, { bold: 1 }) + R[k].map(([t, d], i) => pop(.2 + g * .3 + i * .2,
    k === "certificates" ? text(x, 126 + i * 32, t, T.body, c.text) + text(1240, 126 + i * 32, d, T.small, c.dim, { end: 1 }) : text(x, 126 + i * 58, t, T.body, c.text) + text(x, 149 + i * 58, d, T.small, c.dim))).join("")).join(""), undefined, [0, 0, 1280, recordsH]); // the last card: no gap below it

// ---------- README ----------
// GitHub always draws a triangle on <summary>. sub/sup make it tiny and slide the card over it, so only the card shows.
const pairs = []; for (let i = 0; i < projects.length; i += 2) pairs.push(projects.slice(i, i + 2).map(p => link(p, p.link, "50%", "top")).join(""));
writeFileSync(at("../README.md"), `<!-- Made by profile/render.mjs. Edit profile/config.json, not this file. -->
<div align="center">
${[header, about, stack].map(c => pic(c, "100%")).join("\n")}
${pairs.join("\n")}
</div>

${details.join("\n")}

<div align="center">${space(18)}</div>
<div align="center">
${pic(stats, "50%")}${pic(languages, "50%")}
${link(solved, `https://solved.ac/profile/${cfg.solved}`, "100%")}
${pic(records, "100%", "top")}
</div>
`);
console.log("Cards and README written.");
