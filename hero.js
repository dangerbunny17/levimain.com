// A dense field of simple marks. Every 12-20 s a wave crosses the screen and each mark flips to a new one.
// Separately, every 1-2 minutes and only while the field is still, a woman's face fades up out of the marks,
// blinks and looks around, and fades away.
const TAU = Math.PI * 2;
const COL = '#ff4a1c', BG = '#0b0a09';
const TRAVEL = 2.6, FLIP = 0.3;                                 // wave crossing time, one mark's grow-in time
const ALPHA = [0.36, 0.45, 0.54, 0.63, 0.72, 0.82, 0.92];        // brightness steps; 0 is the field
const TOP = ALPHA.length - 1;
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map(v => (v + 0.5) / 16);
// her appearance, in seconds: fade up, hold (with one blink), fade away
const IN = 1.8, HOLD = 3.2, OUT = 2.0, BLINK = 0.14;

// marks: 0 empty, 1 dot, 2 cross, 3 square, 4 block, 5 circle, 6 slash, 7 bar, 8 hexagon, 9 triangle,
// 10 diamond, 11 four-point star, 12 asterisk, 13 double bar, 14 corner bracket, 15 ring with a dot, 16 X,
// 17 skull (not in the pool: each wave scatters 4 to 10 of them)
const POOL = [0, 0, 0, 1, 1, 1, 2, 3, 4, 5, 6, 7, 8, 8, 9, 10, 11, 12, 13, 14, 15, 16, 16, 16];
// inside her, marks are picked by how much ink they carry, lightest to heaviest
const INK = [1, 6, 2, 16, 14, 12, 9, 10, 5, 8, 3, 15, 11, 7];

// ---------- the source picture ----------
// Julia Margaret Cameron, Julia Jackson, 1867, albumen silver print. The Met, Open Access, public domain:
// https://www.metmuseum.org/art/collection/search/267426
// It is never drawn. It is read once into a brightness map of her face: an oval around it cuts away the
// dark studio, and the glyphs are chosen from that map. Coordinates are in the 474 x 625 scan.
const SRC = {
  file: 'img/portrait-jackson.jpg',
  crop: { x: 140, y: 120, w: 260, h: 320 },
  outline: Array.from({ length: 36 }, (_, k) => [256 + Math.cos((k / 36) * TAU) * (Math.cos((k / 36) * TAU) > 0 ? 92 : 112), 285 + Math.sin((k / 36) * TAU) * 150]),
  eyes: [[278, 247], [219, 250]],
};

const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const wide = matchMedia('(min-width: 1000px)');
const cv = document.getElementById('c'), g = cv.getContext('2d');
const ov = document.getElementById('over'), og = ov.getContext('2d');
// the dark cloud under her is drawn at one pixel per cell, softened, then scaled up to the screen
const cl = document.createElement('canvas'), cg = cl.getContext('2d');
const cl2 = document.createElement('canvas'), cg2 = cl2.getContext('2d'), NB = 4;
let cloud, cloudImg;
let W, H, DPR, cs, cols, rows, N, maxD;
let figure = null, tone = null, sil = null, dith, eyes = [];
let cur, prev, nextWave = 0, waves = 0;
let face = { start: -1e9, blinks: [] }, nextFace = 0, lastT = 0;
const tearing = true;   // her rows tear in bursts; set false to keep her still
let dirty = true;
// the still field, kept so that moving the mouse only redraws the few cells around the pointer
const cache = document.createElement('canvas'), cx2 = cache.getContext('2d');
let cacheOk = false;
const mouse = { x: -1e4, y: -1e4, moved: false };
const clamp01 = v => Math.max(0, Math.min(1, v));
const smooth = (a, b, x) => { const k = clamp01((x - a) / (b - a)); return k * k * (3 - 2 * k); };

function rng(seed) {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const R = rng(Date.now() ^ Math.floor(Math.random() * 2 ** 31));   // different on every visit

// read the picture into a brightness map of her alone
const picture = new Image();
picture.onload = () => {
  const { crop, outline } = SRC;
  const c = document.createElement('canvas'); c.width = crop.w; c.height = crop.h;
  const p = c.getContext('2d', { willReadFrequently: true });
  p.drawImage(picture, crop.x, crop.y, crop.w, crop.h, 0, 0, crop.w, crop.h);
  const img = p.getImageData(0, 0, crop.w, crop.h);
  // her outline, feathered so she fades out at the edges instead of stopping at a hard line
  const mc = document.createElement('canvas'); mc.width = crop.w; mc.height = crop.h;
  const m = mc.getContext('2d', { willReadFrequently: true });
  m.filter = 'blur(10px)'; m.fillStyle = '#fff';
  m.beginPath(); outline.forEach(([x, y], i) => (i ? m.lineTo(x - crop.x, y - crop.y) : m.moveTo(x - crop.x, y - crop.y))); m.closePath(); m.fill();
  const mask = m.getImageData(0, 0, crop.w, crop.h).data, d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const L = (0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2]) / 255;
    const x = (i / 4) % crop.w, y = Math.floor(i / 4 / crop.w);
    const border = smooth(0, 16, Math.min(x, crop.w - 1 - x, y, crop.h - 1 - y));
    const v = Math.pow(clamp01((L - 0.18) / 0.64), 1.15) * (mask[i] / 255) * border;  // lit skin leads; the shadowed side stays faint
    // red: how bright she is; green: where she is at all (her whole head, dark sockets included)
    d[i] = d[i + 2] = Math.round(v * 255); d[i + 1] = Math.round((mask[i] / 255) * border * 255); d[i + 3] = 255;
  }
  p.putImageData(img, 0, 0);
  figure = c;
  SUBJECTS.woman = { img: c, eyes: SRC.eyes.map(([x, y]) => [(x - crop.x) / crop.w, (y - crop.y) / crop.h]), blinks: true, fill: 0.9, edge: 0.35 };
  if (!subject) subject = SUBJECTS.woman;
  if (cols) buildTone();
};
picture.src = SRC.file;

// The skull is drawn here rather than taken from a picture: bone is bright, the sockets, nose and
// gaps between the teeth are black. Same shape as the woman's crop so it sits in the same place.
const SUBJECTS = {};
let subject = null;
SUBJECTS.skull = (() => {
  const w = 260, h = 320, c = document.createElement('canvas'); c.width = w; c.height = h;
  const raw = document.createElement('canvas'); raw.width = w; raw.height = h;
  const p = raw.getContext('2d');
  const bone = (x, y, r) => { const gr = p.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, '#c8c8c8'); gr.addColorStop(1, '#3a3a3a'); return gr; };
  p.fillStyle = '#000'; p.fillRect(0, 0, w, h);
  // cranium over cheekbones and the upper jaw; no lower jaw
  p.fillStyle = bone(130, 170, 150);
  p.beginPath(); p.moveTo(50, 140); p.lineTo(42, 188); p.lineTo(64, 222); p.lineTo(70, 236); p.lineTo(72, 262);
  p.quadraticCurveTo(130, 270, 188, 262); p.lineTo(190, 236); p.lineTo(196, 222); p.lineTo(218, 188); p.lineTo(210, 140); p.closePath(); p.fill();
  p.fillStyle = bone(110, 70, 120);
  p.beginPath(); p.ellipse(130, 100, 90, 82, 0, 0, TAU); p.fill();
  // temples fall into shadow
  p.fillStyle = 'rgba(0,0,0,.45)';
  p.beginPath(); p.ellipse(40, 150, 14, 34, 0.15, 0, TAU); p.ellipse(220, 150, 14, 34, -0.15, 0, TAU); p.fill();
  // eye sockets and nose
  p.fillStyle = '#000';
  p.beginPath(); p.ellipse(87, 156, 31, 26, 0.25, 0, TAU); p.ellipse(173, 156, 31, 26, -0.25, 0, TAU); p.fill();
  p.beginPath(); p.moveTo(130, 176); p.quadraticCurveTo(108, 210, 114, 222); p.lineTo(130, 215); p.lineTo(146, 222); p.quadraticCurveTo(152, 210, 130, 176); p.fill();
  // the upper teeth, hanging over nothing
  for (let x = 72; x < 190; x += 11) p.fillRect(x, 234, 4, 32);
  p.fillStyle = 'rgba(0,0,0,.6)'; p.fillRect(60, 232, 140, 3);
  const q = c.getContext('2d', { willReadFrequently: true }); q.filter = 'blur(2px)'; q.drawImage(raw, 0, 0);
  // green channel: his whole head, sockets included, so nothing shows through the holes
  const sc = document.createElement('canvas'); sc.width = w; sc.height = h;
  const sp = sc.getContext('2d', { willReadFrequently: true }); sp.filter = 'blur(8px)'; sp.fillStyle = '#fff';
  sp.beginPath(); sp.ellipse(130, 100, 92, 84, 0, 0, TAU); sp.fill();
  sp.beginPath(); sp.moveTo(50, 140); sp.lineTo(42, 188); sp.lineTo(64, 222); sp.lineTo(70, 236); sp.lineTo(72, 268); sp.quadraticCurveTo(130, 276, 188, 268); sp.lineTo(190, 236); sp.lineTo(196, 222); sp.lineTo(218, 188); sp.lineTo(210, 140); sp.closePath(); sp.fill();
  const sd = sp.getImageData(0, 0, w, h).data, im = q.getImageData(0, 0, w, h), id = im.data;
  for (let i = 0; i < id.length; i += 4) { id[i + 1] = sd[i]; id[i + 2] = id[i]; }
  q.putImageData(im, 0, 0);
  return { img: c, eyes: [[87 / w, 158 / h], [173 / w, 158 / h]], blinks: false, fill: 0.9, edge: 0.35 };
})();

// where she sits on screen, in cells: in the middle, behind the quote
let place, tctx;
function placeFace() {
  const aspect = SRC.crop.w / SRC.crop.h;
  let h, cx, top;
  if (wide.matches) { h = Math.min(rows * 1.0, (cols * 0.56) / aspect); cx = cols * 0.5; top = (rows - h) / 2; }
  else { h = Math.min(rows * 0.5, (cols * 1.0) / aspect); cx = cols * 0.5; top = (rows - h) / 2; }
  place = { w: h * aspect, h, cx, cy: top + h / 2 };
  const pc = document.createElement('canvas'); pc.width = cols; pc.height = rows;
  tctx = pc.getContext('2d', { willReadFrequently: true });
  tctx.imageSmoothingQuality = 'high';
}

// sample her at one value per cell, with her head turned and tilted by pose:
// dx, dy shift in cells, rot tilts, sx narrows her as she turns away
const STILL = { dx: 0, dy: 0, rot: 0, sx: 1 };
let eyePos = [];                               // her eyes in cells, before the gaze moves them
function buildTone(pose = STILL) {
  const { w, h, cx, cy } = place, p = tctx;
  p.setTransform(1, 0, 0, 1, 0, 0);
  p.fillStyle = '#000'; p.fillRect(0, 0, cols, rows);
  p.translate(cx + pose.dx, cy + pose.dy); p.rotate(pose.rot); p.scale(pose.sx, 1);
  p.drawImage(subject.img, -w / 2, -h / 2, w, h);
  const d = p.getImageData(0, 0, cols, rows).data, raw = new Float32Array(N);
  if (!sil || sil.length !== N) sil = new Float32Array(N);
  for (let i = 0; i < N; i++) { raw[i] = d[i * 4] / 255; sil[i] = d[i * 4 + 1] / 255; }
  // her outline and features (where brightness changes fast) plus the fill
  const at = (x, y) => raw[Math.min(rows - 1, Math.max(0, y)) * cols + Math.min(cols - 1, Math.max(0, x))];
  if (!tone || tone.length !== N) tone = new Float32Array(N);
  for (let j = 0; j < rows; j++) for (let c = 0; c < cols; c++) {
    const gx = at(c + 1, j - 1) + 2 * at(c + 1, j) + at(c + 1, j + 1) - at(c - 1, j - 1) - 2 * at(c - 1, j) - at(c - 1, j + 1);
    const gy = at(c - 1, j + 1) + 2 * at(c, j + 1) + at(c + 1, j + 1) - at(c - 1, j - 1) - 2 * at(c, j - 1) - at(c + 1, j - 1);
    const edge = Math.min(1, Math.hypot(gx, gy) / 2), v = raw[j * cols + c];
    tone[j * cols + c] = clamp01(subject.fill * v + subject.edge * edge);
  }
  // her shape over the quote: where her glyphs are, with the holes (sockets, mouth) closed up,
  // so she covers only her face and not the whole oval around it
  const ink = new Uint8Array(N), grown = new Uint8Array(N), shut = new Uint8Array(N);
  for (let i = 0; i < N; i++) ink[i] = tone[i] > 0.12 && sil[i] > 0.3 ? 1 : 0;
  const any = (src, dst, r, all) => {
    for (let j = 0; j < rows; j++) for (let c = 0; c < cols; c++) {
      let hit = all ? 1 : 0;
      for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) {
        if (x * x + y * y > r * r + 1) continue;
        const yy = j + y, xx = c + x, on = yy >= 0 && yy < rows && xx >= 0 && xx < cols ? src[yy * cols + xx] : 0;
        if (all ? !on : on) { hit = all ? 0 : 1; break; }
      }
      dst[j * cols + c] = hit;
    }
  };
  any(ink, grown, 3, false);   // grow by 3 cells, which fills the sockets
  any(grown, shut, 2, true);   // shrink back by 2, so she ends up one cell bigger than her glyphs
  for (let j = 0; j < rows; j++) for (let c = 0; c < cols; c++) {   // soften the rim
    let sum = 0;
    for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) {
      const yy = j + y, xx = c + x; if (yy >= 0 && yy < rows && xx >= 0 && xx < cols) sum += shut[yy * cols + xx];
    }
    sil[j * cols + c] = sum / 9;
  }
  const co = Math.cos(pose.rot), si = Math.sin(pose.rot);
  eyePos = subject.eyes.map(([u, v]) => {
    const lx = (u - 0.5) * w * pose.sx, ly = (v - 0.5) * h;
    return [cx + pose.dx + lx * co - ly * si, cy + pose.dy + lx * si + ly * co];
  });
  dirty = true;
}

// ---------- where she looks ----------
// With a mouse she mostly stares at the pointer and now and then glances away. Without one she stares
// out of the screen and glances around. Her eyes jump; her head follows slowly.
const look = { tx: 0, ty: 0, ex: 0, ey: 0, hx: 0, hy: 0, next: 0, away: 0 };
function updateLook(t, dt) {
  if (t > look.next) {
    look.away = R() < 0.65 ? t + 0.6 + R() * 1.0 : 0;       // a glance away, or back to you
    const a = R() * TAU;
    look.gx = Math.cos(a) * (0.6 + R() * 0.4); look.gy = Math.sin(a) * 0.7;
    look.next = t + 0.8 + R() * 1.4;
  }
  if (t < look.away) { look.tx = look.gx; look.ty = look.gy; }
  else if (mouse.x > -1e3) {
    const fx = (place.cx + 0.5) * cs, fy = place.cy * cs;
    look.tx = Math.max(-1, Math.min(1, (mouse.x - fx) / (W * 0.35)));
    look.ty = Math.max(-1, Math.min(1, (mouse.y - fy) / (H * 0.35)));
  } else { look.tx = 0; look.ty = 0; }
  const k = Math.min(1, dt * 22), kh = Math.min(1, dt * 1.8);
  look.ex += (look.tx - look.ex) * k; look.ey += (look.ty - look.ey) * k;
  look.hx += (look.tx - look.hx) * kh; look.hy += (look.ty - look.hy) * kh;
  buildTone({
    dx: look.hx * 2.4, dy: look.hy * 1.2 + Math.sin(t * 0.7) * 0.25,
    rot: -look.hx * 0.05 + look.hy * 0.02 + Math.sin(t * 0.43) * 0.015,
    sx: 1 - Math.abs(look.hx) * 0.08,
  });
  // eyes: their place on the turned head, plus where she is looking
  eyes = eyePos.map(([x, y]) => [Math.floor(x + look.ex * 1.3), Math.floor(y + look.ey * 0.8)])
    .filter(([x, y]) => x >= 0 && x < cols && y >= 0 && y < rows).map(([x, y]) => y * cols + x);
}

// ---------- a wave: the marks every cell flips to, and when the wave reaches each cell ----------
function makeGen(seed, start) {
  const r = rng(seed), mark = new Uint8Array(N), delay = new Float32Array(N);
  const ox = r() * cols, oy = r() * rows;
  for (let j = 0, i = 0; j < rows; j++) for (let c = 0; c < cols; c++, i++) {
    delay[i] = (Math.hypot(c - ox, j - oy) / maxD) * TRAVEL + r() * 0.2;
    mark[i] = POOL[Math.floor(r() * POOL.length)];
  }
  for (let k = 4 + Math.floor(r() * 7); k > 0; k--) {           // a few skulls, each with empty cells around it
    const c0 = 1 + Math.floor(r() * (cols - 2)), j0 = 1 + Math.floor(r() * (rows - 2));
    for (let dj = -1; dj <= 1; dj++) for (let dc = -1; dc <= 1; dc++) mark[(j0 + dj) * cols + c0 + dc] = 0;
    mark[j0 * cols + c0] = 17;
  }
  return { seed, start, mark, delay };
}
const emptyGen = () => ({ seed: 0, start: -1e9, mark: new Uint8Array(N), delay: new Float32Array(N) });

const faceLen = IN + HOLD + OUT;
const waveBusy = t => t - cur.start < TRAVEL + FLIP + 0.3;
const faceBusy = t => t - face.start < faceLen;

// About 1 wave in 200 (roughly once an hour) every mark turns into a skull. The wave after that
// is ordinary again, and once it settles a skull fades up out of the marks in place of the woman.
const SKULL_ODDS = 1 / 200;
let skullNext = false, skullAt = 0;
function wave(t, allSkulls = waves > 2 && !skullNext && R() < SKULL_ODDS) {
  waves++;
  prev = cur; cur = makeGen(Math.floor(R() * 2 ** 31), t);   // a new random layout every time
  if (allSkulls) {                                            // skulls scattered at random, about 1 cell in 4, the rest blank
    for (let i = 0; i < N; i++) cur.mark[i] = R() < 0.25 ? 17 : 0;
    skullNext = true;
  }
  else if (skullNext) { skullNext = false; skullAt = t + TRAVEL + FLIP + 1 + R() * 8; }
  nextWave = t + 12 + R() * 8;
  dirty = true; cacheOk = false;
}
function showFace(t, who = 'woman') {
  subject = SUBJECTS[who];
  const blinks = subject.blinks ? [IN + 0.4 + R() * 0.5, IN + 1.7 + R() * 0.8] : [];
  if (subject.blinks && R() < 0.3) blinks.splice(1, 0, blinks[0] + 0.3);       // sometimes a double blink
  face = { start: t, blinks };
  buildTone();
  look.next = 0; look.hx = look.ex = look.tx; look.hy = look.ey = look.ty;
  nextFace = t + faceLen + 60 + R() * 60; dirty = true; cacheOk = false;   // she comes back every 1 to 2 minutes
}

// how strongly she is showing right now, 0..1
function faceAmount(t) {
  const u = t - face.start;
  if (u < 0 || u > faceLen) return 0;
  if (u < IN) return smooth(0, IN, u);
  if (u < IN + HOLD) return 1;
  return 1 - smooth(IN + HOLD, faceLen, u);
}
const blinking = t => { const u = t - face.start; return face.blinks.some(b => u > b && u < b + BLINK); };

// how hard her rows are tearing right now, 0..1: bursts as she arrives, around the blink, and as she goes,
// plus rare flickers while she holds
function glitchAmount(t) {
  const u = t - face.start;
  if (u < 0 || u > faceLen) return 0;
  if (subject === SUBJECTS.skull) {                           // he tears the whole time, in violent spasms
    const spasm = rng(Math.floor(t * 7) + 11)() < 0.3 ? 1.8 : 0.7 + 0.4 * rng(Math.floor(t * 20) + 5)();
    return spasm;
  }
  const burst = (a, len) => (u > a && u < a + len ? 1 - (u - a) / len : 0);
  const flicker = rng(Math.floor(t * 9) + 3)() < 0.03 ? 0.4 : 0;
  if (!tearing) return 0;
  return 0.55 * Math.max(burst(0.15, 0.5), face.blinks.length ? burst(face.blinks[0] - 0.08, 0.3) : 0, burst(IN + HOLD - 0.1, 0.6), u > IN && u < IN + HOLD ? flicker : 0);
}
// per row: how many cells her picture is pushed sideways, and whether the row is torn into a solid streak
function tearRows(t, amount) {
  const shift = new Int16Array(rows), streak = new Uint8Array(rows);
  if (!amount) return { shift, streak };
  const r = rng(Math.floor(t * 14) * 31 + 7);
  for (let j = 0; j < rows;) {
    const h = 1 + Math.floor(r() * 5), roll = r();
    const sh = roll < Math.min(0.85, 0.35 * amount) ? Math.round((r() - 0.5) * 10 * amount) : 0, st = r() < 0.04 * amount ? 1 : 0;
    for (let k = 0; k < h && j < rows; k++, j++) { shift[j] = sh; streak[j] = st && k === 0 ? 1 : 0; }
  }
  return { shift, streak };
}

// the small skull mark, drawn once per size: one cell square, at full strength
let skullSprite;
function makeSkullSprite() {
  const px = Math.ceil(cs * DPR), c = document.createElement('canvas'); c.width = c.height = px;
  const p = c.getContext('2d'); p.scale(DPR, DPR);
  const x = cs / 2, y = cs / 2, k = cs * 0.3, cy = y - k * 0.2;
  p.strokeStyle = p.fillStyle = COL; p.lineWidth = 1.4;
  p.beginPath(); p.moveTo(x - k * 0.45, y + k * 0.42); p.arc(x, cy, k * 0.75, Math.PI * 0.78, Math.PI * 0.22);
  p.lineTo(x + k * 0.45, y + k * 0.85); p.lineTo(x - k * 0.45, y + k * 0.85); p.closePath();
  p.moveTo(x, y + k * 0.55); p.lineTo(x, y + k * 0.85); p.stroke();
  p.beginPath(); p.arc(x - k * 0.3, cy + k * 0.05, k * 0.2, 0, TAU); p.moveTo(x + k * 0.5, cy + k * 0.05); p.arc(x + k * 0.3, cy + k * 0.05, k * 0.2, 0, TAU); p.fill();
  skullSprite = c;
}

function resize() {
  DPR = Math.min(devicePixelRatio || 1, 2);
  W = innerWidth; H = innerHeight;
  cv.width = ov.width = W * DPR; cv.height = ov.height = H * DPR;
  cache.width = cv.width; cache.height = cv.height; cacheOk = false;
  cs = W < 600 ? 15 : 18;
  cols = Math.ceil(W / cs); rows = Math.ceil(H / cs); N = cols * rows; maxD = Math.hypot(cols, rows);
  cl.width = cl2.width = cols + 4; cl.height = cl2.height = rows + 4;   // a 2-cell margin so the blur has room
  cloud = new Float32Array(N); cloudImg = cg.createImageData(cols + 4, rows + 4);
  makeSkullSprite();
  dith = new Float32Array(N);
  for (let j = 0, i = 0; j < rows; j++) for (let c = 0; c < cols; c++, i++) dith[i] = BAYER[(j & 3) * 4 + (c & 3)];
  tone = null; placeFace();
  if (figure) buildTone();
  // keep the current marks at the new size without replaying the wave
  const t = performance.now() / 1000;
  prev = emptyGen();
  cur = makeGen(cur ? cur.seed : 1, t - TRAVEL - 1);
  dirty = true;
}

// ---------- drawing ----------
function addMark(F, S, mk, x, y, s) {
    switch (mk) {
      case 1: F.moveTo(x + s * 0.32, y); F.arc(x, y, s * 0.32, 0, TAU); break;                       // dot
      case 2: S.moveTo(x - s, y); S.lineTo(x + s, y); S.moveTo(x, y - s); S.lineTo(x, y + s); break; // cross
      case 3: S.rect(x - s, y - s, 2 * s, 2 * s); break;                                             // square
      case 4: F.rect(x - s * 0.8, y - s * 0.8, 1.6 * s, 1.6 * s); break;                             // block
      case 5: S.moveTo(x + s, y); S.arc(x, y, s, 0, TAU); break;                                     // circle
      case 6: S.moveTo(x - s, y + s); S.lineTo(x + s, y - s); break;                                 // slash
      case 7: F.rect(x - s, y - s * 0.25, 2 * s, s * 0.5); break;                                    // bar
      case 8:                                                                                         // hexagon
        for (let k = 0; k < 6; k++) { const a = Math.PI / 6 + (k * TAU) / 6; k ? S.lineTo(x + Math.cos(a) * s, y + Math.sin(a) * s) : S.moveTo(x + Math.cos(a) * s, y + Math.sin(a) * s); }
        S.closePath(); break;
      case 9: S.moveTo(x, y - s); S.lineTo(x + s * 0.9, y + s * 0.65); S.lineTo(x - s * 0.9, y + s * 0.65); S.closePath(); break; // triangle
      case 10: S.moveTo(x, y - s); S.lineTo(x + s, y); S.lineTo(x, y + s); S.lineTo(x - s, y); S.closePath(); break;           // diamond
      case 11: {                                                                                      // four-point star
        const k = s * 0.28;
        F.moveTo(x, y - s); F.lineTo(x + k, y - k); F.lineTo(x + s, y); F.lineTo(x + k, y + k);
        F.lineTo(x, y + s); F.lineTo(x - k, y + k); F.lineTo(x - s, y); F.lineTo(x - k, y - k); F.closePath(); break;
      }
      case 12:                                                                                        // asterisk
        for (let k = 0; k < 3; k++) { const a = Math.PI / 2 + (k * Math.PI) / 3, dx = Math.cos(a) * s, dy = Math.sin(a) * s; S.moveTo(x - dx, y - dy); S.lineTo(x + dx, y + dy); }
        break;
      case 13: S.moveTo(x - s, y - s * 0.35); S.lineTo(x + s, y - s * 0.35); S.moveTo(x - s, y + s * 0.35); S.lineTo(x + s, y + s * 0.35); break; // double bar
      case 14: S.moveTo(x - s, y + s); S.lineTo(x - s, y - s); S.lineTo(x + s, y - s); break;       // corner bracket
      case 16: S.moveTo(x - s * 0.8, y - s * 0.8); S.lineTo(x + s * 0.8, y + s * 0.8); S.moveTo(x + s * 0.8, y - s * 0.8); S.lineTo(x - s * 0.8, y + s * 0.8); break; // X
      case 15: S.moveTo(x + s, y); S.arc(x, y, s, 0, TAU); F.moveTo(x + s * 0.28, y); F.arc(x, y, s * 0.28, 0, TAU); break; // ring with a dot
    }
}
function paint(ctx, fills, strokes, m = 1) {
  ctx.fillStyle = ctx.strokeStyle = COL; ctx.lineWidth = 1.4; ctx.lineJoin = 'miter';
  for (let k = 0; k < ALPHA.length; k++) { ctx.globalAlpha = ALPHA[k] * m; ctx.fill(fills[k]); ctx.stroke(strokes[k]); }
}
function draw(t) {
  const still = !waveBusy(t) && !faceBusy(t);
  if (still && cacheOk) return glow();
  if (still) {                                 // draw the still field once without the glow, keep it, then add the glow
    fullDraw(t, false);
    cx2.globalCompositeOperation = 'copy'; cx2.drawImage(cv, 0, 0); cx2.globalCompositeOperation = 'source-over';
    cacheOk = true;
    return glow();
  }
  fullDraw(t, true);
}

// the cells near the pointer, brighter, over the kept still field
function glow() {
  g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = 'copy'; g.drawImage(cache, 0, 0);
  g.globalCompositeOperation = 'source-over'; g.setTransform(DPR, 0, 0, DPR, 0, 0);
  if (mouse.x < -1e3) return;
  const fills = ALPHA.map(() => new Path2D()), strokes = ALPHA.map(() => new Path2D()), s = cs * 0.3;
  const c0 = Math.max(0, Math.floor((mouse.x - 50) / cs)), c1 = Math.min(cols - 1, Math.floor((mouse.x + 50) / cs));
  const j0 = Math.max(0, Math.floor((mouse.y - 50) / cs)), j1 = Math.min(rows - 1, Math.floor((mouse.y + 50) / cs));
  g.fillStyle = BG;
  for (let j = j0; j <= j1; j++) for (let c = c0; c <= c1; c++) {
    const mk = cur.mark[j * cols + c];
    const x = c * cs + cs / 2, y = j * cs + cs / 2, d2 = (x - mouse.x) ** 2 + (y - mouse.y) ** 2;
    if (!mk || d2 >= 2500) continue;
    const lv = d2 < 700 ? 4 : 2;
    g.globalAlpha = 1; g.fillRect(c * cs, j * cs, cs, cs);
    if (mk === 17) { g.globalAlpha = ALPHA[lv]; g.drawImage(skullSprite, c * cs, j * cs, cs, cs); g.fillStyle = BG; }
    else addMark(fills[lv], strokes[lv], mk, x, y, s);
  }
  paint(g, fills, strokes);
}

function fullDraw(t, withMouse) {
  g.setTransform(DPR, 0, 0, DPR, 0, 0);
  g.globalAlpha = 1; g.fillStyle = BG; g.fillRect(0, 0, W, H);
  const fills = ALPHA.map(() => new Path2D()), strokes = ALPHA.map(() => new Path2D()), stamps = [];
  // her marks rise over the quote by degrees: NB layers, each a step more in front
  const herFills = [], herStrokes = [], eyeCells = [];
  for (let b = 0; b < NB; b++) { herFills.push(ALPHA.map(() => new Path2D())); herStrokes.push(ALPHA.map(() => new Path2D())); }
  const hasM = withMouse && mouse.x > -1e3, u = t - cur.start;
  const f = tone ? faceAmount(t) : 0, shut = f > 0 && blinking(t);
  const eyeSet = new Set(f > 0.3 ? eyes : []), eyeA = smooth(0.3, 0.6, f);
  const { shift, streak } = tearRows(t, f > 0 ? glitchAmount(t) : 0);
  for (let j = 0, i = 0; j < rows; j++) for (let c = 0; c < cols; c++, i++) {
    const reached = u >= cur.delay[i], gen = reached ? cur : prev;
    let mk = gen.mark[i], lv = 0, hb = -1;
    if (f > 0) {
      const sc0 = c - shift[j], src = sc0 >= 0 && sc0 < cols ? j * cols + sc0 : -1;
      const v = src < 0 ? 0 : tone[src] * f;
      if (eyeSet.has(src)) eyeCells.push(c, j);                          // her eyes: a solid block drawn on top, below
      // her whole head comes forward as one piece; only its feathered rim sits part way behind the quote
      const w = src < 0 ? 0 : sil[src];
      if (w > 0.06) hb = Math.min(NB - 1, Math.floor(smooth(0.06, 0.6, w) * NB));
      if (streak[j] && v > 0.05) { mk = 7; lv = TOP - 1; hb = NB - 1; }  // a torn row: a solid streak
      else if (v > 0.07) {
        mk = INK[Math.max(0, Math.min(INK.length - 1, Math.floor(v * (INK.length - 1) + dith[i] - 0.25)))];
        lv = Math.max(1, Math.min(TOP - 1, Math.floor(v * TOP + dith[i])));   // she never reaches full strength
      }
    }
    if (f > 0) cloud[i] = hb >= 0 ? 0.94 * (hb + 1) / NB : 0;
    if (!mk) continue;
    const sc = reached ? Math.min(1, (u - cur.delay[i]) / FLIP) : 1;
    if (sc <= 0) continue;
    const x = c * cs + cs / 2, y = j * cs + cs / 2, s = cs * 0.3 * (0.4 + 0.6 * sc);
    if (hasM) {
      const d2 = (x - mouse.x) ** 2 + (y - mouse.y) ** 2;
      if (d2 < 2500) lv = Math.max(lv, d2 < 700 ? 4 : 2);
    }
    // every mark of hers is drawn behind the quote too; the layer in front fades it over the letters
    const F = fills[lv], S = strokes[lv];
    const F2 = hb >= 0 ? herFills[hb][lv] : null, S2 = hb >= 0 ? herStrokes[hb][lv] : null;
    if (F2) addMark(F2, S2, mk, x, y, s);
    if (mk === 17) stamps.push(x, y, s / (cs * 0.3), lv); else addMark(F, S, mk, x, y, s);
  }
  paint(g, fills, strokes);
  // the upper layer: solid cells that cut the quote, and her marks on them
  og.setTransform(1, 0, 0, 1, 0, 0); og.clearRect(0, 0, ov.width, ov.height);
  if (f > 0) {
    og.setTransform(DPR, 0, 0, DPR, 0, 0);
    // how far in front of the text she is: she rises through it as she arrives, and has sunk back
    // behind it before she is gone, so nothing of her is left hanging over the letters
    const fr = smooth(0.15, 1, f);
    // a soft dark cloud under her, darker where she is further in front, blurred once so it has no edges
    const px = cloudImg.data, CW = cols + 4;
    px.fill(0);
    for (let j = 0, i = 0; j < rows; j++) for (let c = 0; c < cols; c++, i++) {
      const o = ((j + 2) * CW + c + 2) * 4;
      px[o] = 11; px[o + 1] = 10; px[o + 2] = 9; px[o + 3] = cloud[i] * 255;
    }
    cg.putImageData(cloudImg, 0, 0);
    cg2.clearRect(0, 0, cl2.width, cl2.height); cg2.filter = 'blur(0.9px)'; cg2.drawImage(cl, 0, 0); cg2.filter = 'none';
    og.save(); og.imageSmoothingEnabled = true; og.imageSmoothingQuality = 'high'; og.globalAlpha = fr;
    og.drawImage(cl2, -2 * cs, -2 * cs, (cols + 4) * cs, (rows + 4) * cs); og.restore();
    og.globalAlpha = 1;
    // her marks over the letters, each layer a step stronger, each mark with a thin dark keyline in its own shape
    og.lineJoin = 'round';
    for (let b = 0; b < NB; b++) {
      const m = (b + 1) / NB;
      og.globalAlpha = m * fr; og.fillStyle = og.strokeStyle = BG; og.lineWidth = 4.5;
      for (let k = 0; k < ALPHA.length; k++) { og.stroke(herStrokes[b][k]); og.stroke(herFills[b][k]); og.fill(herFills[b][k]); }
      paint(og, herFills[b], herStrokes[b], m * fr);
    }
    // her eyes: solid blocks on a thin dark rim; when she blinks each becomes a closed lid
    const e = cs * 0.3;
    for (let n = 0; n < eyeCells.length; n += 2) {
      const x = eyeCells[n] * cs + cs / 2, y = eyeCells[n + 1] * cs + cs / 2;
      const [w, h] = shut ? [e * 2.2, e * 0.3] : [e * 1.8, e * 1.8];
      og.globalAlpha = eyeA;
      og.fillStyle = BG; og.fillRect(x - w / 2 - 3, y - h / 2 - 3, w + 6, h + 6);
      og.fillStyle = COL; og.fillRect(x - w / 2, y - h / 2, w, h);
    }
  }
  const half = cs / 2;
  for (let n = 0; n < stamps.length; n += 4) {
    const [x, y, k, lv] = [stamps[n], stamps[n + 1], stamps[n + 2], stamps[n + 3]];
    g.globalAlpha = ALPHA[lv];
    g.drawImage(skullSprite, x - half * k, y - half * k, cs * k, cs * k);
  }
  // corner marks, as on the home page
  g.globalAlpha = 0.5; g.lineWidth = 1.5;
  const m = 24, cLen = 18;
  g.beginPath();
  for (const [x, y, dx, dy] of [[m, m, 1, 1], [W - m, m, -1, 1], [m, H - m, 1, -1], [W - m, H - m, -1, -1]]) {
    g.moveTo(x + dx * cLen, y); g.lineTo(x, y); g.lineTo(x, y + dy * cLen);
  }
  g.stroke();
}

// redraw only while something is moving; the field is still otherwise
const fpsEl = new URLSearchParams(location.search).has('fps') ? document.body.appendChild(document.createElement('div')) : null;
let frames = 0, fpsStart = performance.now();
if (fpsEl) { fpsEl.className = 'fps'; fpsEl.textContent = reduce ? 'reduced motion: animation off' : '-- fps'; }
function loop(ms) {
  const t = ms / 1000;
  if (fpsEl && (frames++, ms - fpsStart >= 500)) { fpsEl.textContent = Math.round((frames * 1000) / (ms - fpsStart)) + ' fps'; frames = 0; fpsStart = ms; }
  // a wave never starts while she is showing, and she only appears while the field is still
  if (t >= nextWave && !faceBusy(t)) wave(t);
  if (skullAt && t >= skullAt && !waveBusy(t) && !faceBusy(t)) { skullAt = 0; showFace(t, 'skull'); }
  if (t >= nextFace && tone && !skullNext && !skullAt && !waveBusy(t) && !faceBusy(t)) {
    if (nextWave - t > faceLen + 1) showFace(t); else nextFace = nextWave + TRAVEL + 2;
  }
  const dt = Math.min(0.1, t - lastT); lastT = t;
  if (faceBusy(t) && tone) updateLook(t, dt);
  const busy = waveBusy(t) || faceBusy(t);
  if (busy || mouse.moved || dirty) { if (!busy && dirty) cacheOk = false; draw(t); dirty = false; mouse.moved = false; }
  if (ms - barLast >= 1000 / 24) { barDraw(t); barLast = ms; }       // the barcode only needs 24 frames a second
  // full frame rate only while something moves; otherwise wake 24 times a second, or at once for the mouse
  if (busy) requestAnimationFrame(loop);
  else timer = setTimeout(() => { timer = 0; requestAnimationFrame(loop); }, 1000 / 24);
}
let timer = 0, barLast = -1e9;
const wake = () => { if (timer) { clearTimeout(timer); timer = 0; requestAnimationFrame(loop); } };


addEventListener('pointermove', e => { mouse.x = e.clientX; mouse.y = e.clientY; mouse.moved = true; wake(); });
document.documentElement.addEventListener('mouseleave', () => { mouse.x = mouse.y = -1e4; mouse.moved = true; wake(); });
addEventListener('resize', () => { resize(); if (reduce) draw(1e6); });
// the quote is set as block-justified lines, each scaled to the same width
const QUOTE_LINES = ['We work to better', 'ourselves', 'and the rest of', 'humanity'];
const quipLink = document.querySelector('#quip a');
function setQuote() {
  {
    quipLink.innerHTML = '';
    for (const l of QUOTE_LINES) { const sp = document.createElement('span'); sp.className = 'ln'; sp.textContent = l; quipLink.append(sp); }
    const target = quipLink.parentElement.clientWidth;
    for (const sp of quipLink.children) { sp.style.fontSize = '100px'; sp.style.fontSize = (100 * target / sp.getBoundingClientRect().width) + 'px'; }
  }
}
addEventListener('resize', setQuote);
document.fonts.ready.then(setQuote);


// ---------- the barcode strip ----------
const bar = document.getElementById('bar'), bg = bar.getContext('2d');
let bands = [], BW, BH;
// Two real Code 128 barcodes that scroll: the thin top band reads "Levi Dustin Main", the lower one "04.17.2000".
// Each repeats end to end with a quiet gap, so a scanner can read any whole copy as it passes.
const C128 = '212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 311141 411131 211412 211214 211232'.split(' ');
function code128(text) {                       // code set B: returns bar and space widths in modules, bar first
  const vals = [104, ...[...text].map(ch => ch.charCodeAt(0) - 32)];
  vals.push(vals.reduce((sum, v, i) => sum + v * (i || 1), 0) % 103);   // checksum
  return (vals.map(v => C128[v]).join('') + '2331112').split('').map(Number);   // then the stop pattern
}
const BAR_TEXT = ['Levi Dustin Main', '04.17.2000'];
function barResize() {
  const d = Math.min(devicePixelRatio || 1, 2);
  const credit = document.querySelector('.credit');            // the strip is exactly as wide as the credit under it
  if (credit) bar.style.width = Math.round(credit.getBoundingClientRect().width) + 'px';
  BW = bar.clientWidth; BH = bar.clientHeight;
  bar.width = BW * d; bar.height = BH * d; bg.setTransform(d, 0, 0, d, 0, 0);
  const QUIET = 12;                            // blank modules between copies
  const lanes = [{ y: BH * 0.16, h: BH * 0.14, v: -50, ph: 1.3 }, { y: BH * 0.38, h: BH * 0.46, v: -19, ph: 3.6 }];
  bands = lanes.map((b, k) => {
    const widths = code128(BAR_TEXT[k]), bars = [];
    let x = QUIET;
    widths.forEach((w, i) => { if (i % 2 === 0) bars.push(x, w); x += w; });
    return { ...b, bars, L: x + QUIET };
  });
}
function barDraw(t) {
  bg.clearRect(0, 0, BW, BH);
  for (const b of bands) {
    const off = Math.round((((t * b.v) % b.L) + b.L) % b.L), f = (t + b.ph) % 5;   // whole pixels keep thin bars sharp
    const inv = f < 0.12 || (f > 0.22 && f < 0.3);
    bg.globalAlpha = 0.75; bg.fillStyle = COL;
    if (inv) { bg.fillRect(0, b.y, BW, b.h); bg.fillStyle = BG; }
    bg.beginPath();
    for (let base = -off; base < BW; base += b.L) {          // as many copies as the strip needs
      for (let i = 0; i < b.bars.length; i += 2) {
        const x = base + b.bars[i];
        if (x + b.bars[i + 1] > 0 && x < BW) bg.rect(x, b.y, b.bars[i + 1], b.h);
      }
    }
    bg.fill();
  }
  // rulers above and below
  bg.globalAlpha = 0.5; bg.strokeStyle = COL; bg.lineWidth = 1; bg.beginPath();
  for (const [y, d] of [[0.5, 1], [BH - 0.5, -1]]) {
    bg.moveTo(0, y); bg.lineTo(BW, y);
    for (let x = 0.5, i = 0; x < BW; x += 6, i++) { bg.moveTo(x, y); bg.lineTo(x, y + d * (i % 10 === 0 ? 5 : i % 5 === 0 ? 3 : 1.5)); }
  }
  bg.stroke();
}
addEventListener('resize', barResize);
document.fonts.ready.then(barResize);   // the credit's width changes once its font loads
barResize();
barDraw(0);   // drawn again from the main loop; stays still with reduced motion

resize();
const t0 = performance.now() / 1000;
prev = emptyGen();
cur = makeGen(Math.floor(R() * 2 ** 31), t0);   // the first wave fills the empty screen
nextWave = t0 + 12 + R() * 8;
nextFace = t0 + 20 + R() * 20;           // her first appearance comes sooner than later ones
if (reduce) draw(1e6); else requestAnimationFrame(loop);
