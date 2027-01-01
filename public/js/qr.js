// A small QR code encoder: byte mode, level M for plain codes and level H for room codes with icons.

const ECC_PER_BLOCK = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26];
const BLOCKS = [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16];
const MEDIUM = { ecc: ECC_PER_BLOCK, blocks: BLOCKS, format: 0 };
// The longest room URL on musepiano.ca fits version 6 at level H.
const HIGH = { ecc: [0, 17, 28, 22, 16, 22, 28], blocks: [0, 1, 1, 2, 4, 4, 4], format: 2 };

// ===== Error correction over GF(256) =====
const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i++) {
  EXP[i] = EXP[i + 255] = x;
  LOG[x] = i;
  x = x & 128 ? (x << 1) ^ 0x11d : x << 1;
}
const mul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);

function eccBytes(data, degree) {
  let gen = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array(gen.length + 1).fill(0);
    gen.forEach((c, j) => {
      next[j] ^= c;
      next[j + 1] ^= mul(c, EXP[i]);
    });
    gen = next;
  }
  const rem = [...data, ...new Array(degree).fill(0)];
  for (let i = 0; i < data.length; i++) {
    const f = rem[i];
    if (f) gen.forEach((c, j) => { rem[i + j] ^= mul(c, f); });
  }
  return rem.slice(data.length);
}

// ===== Layout =====
function alignmentPositions(version) {
  if (version === 1) return [];
  const count = Math.floor(version / 7) + 2;
  const step = Math.ceil((version * 4 + 4) / (count * 2 - 2)) * 2;
  const out = [6];
  for (let pos = version * 4 + 10; out.length < count; pos -= step) out.splice(1, 0, pos);
  return out;
}

function rawModules(version) {
  let n = (16 * version + 128) * version + 64;
  if (version >= 2) {
    const a = Math.floor(version / 7) + 2;
    n -= (25 * a - 10) * a - 55;
    if (version >= 7) n -= 36;
  }
  return n;
}

const dataCapacity = (v, level) => Math.floor(rawModules(v) / 8) - level.ecc[v] * level.blocks[v];

function codewords(bytes, version, level) {
  const bits = [];
  const put = (value, length) => { for (let i = length - 1; i >= 0; i--) bits.push((value >>> i) & 1); };
  put(4, 4);
  put(bytes.length, version < 10 ? 8 : 16);
  bytes.forEach((b) => put(b, 8));
  const capacity = dataCapacity(version, level) * 8;
  put(0, Math.min(4, capacity - bits.length));
  put(0, (8 - (bits.length % 8)) % 8);
  for (let pad = 0xec; bits.length < capacity; pad ^= 0xec ^ 0x11) put(pad, 8);
  const data = [];
  for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));

  // Split into blocks, then interleave them.
  const total = Math.floor(rawModules(version) / 8);
  const ecc = level.ecc[version];
  const shortBlocks = level.blocks[version] - (total % level.blocks[version]);
  const shortLength = Math.floor(total / level.blocks[version]) - ecc;
  const blocks = [];
  for (let i = 0, at = 0; i < level.blocks[version]; i++) {
    const length = shortLength + (i < shortBlocks ? 0 : 1);
    const part = data.slice(at, at + length);
    at += length;
    blocks.push({ part, check: eccBytes(part, ecc) });
  }
  const out = [];
  for (let i = 0; i <= shortLength; i++) blocks.forEach((b) => { if (i < b.part.length) out.push(b.part[i]); });
  for (let i = 0; i < ecc; i++) blocks.forEach((b) => out.push(b.check[i]));
  return out;
}

const MASKS = [
  (x, y) => (x + y) % 2 === 0,
  (x, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

function penalty(m) {
  const n = m.length;
  let score = 0;
  let dark = 0;
  for (const at of [(a, b) => m[a][b], (a, b) => m[b][a]]) {
    for (let a = 0; a < n; a++) {
      let line = '';
      for (let b = 0; b < n; b++) line += at(a, b) ? 1 : 0;
      for (const run of line.match(/0{5,}|1{5,}/g) || []) score += run.length - 2;
      for (let b = 0; b + 11 <= n; b++) {
        const w = line.slice(b, b + 11);
        if (w === '10111010000' || w === '00001011101') score += 40;
      }
    }
  }
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (m[y][x]) dark++;
      if (x && y && m[y][x] === m[y][x - 1] && m[y][x] === m[y - 1][x] && m[y][x] === m[y - 1][x - 1]) score += 3;
    }
  }
  return score + Math.floor(Math.abs((dark * 100) / (n * n) - 50) / 5) * 10;
}

/** The QR code for a text, as rows of booleans (true is dark). */
export function qrMatrix(text, withIcon = false) {
  const bytes = [...new TextEncoder().encode(text)];
  const level = withIcon && bytes.length <= dataCapacity(6, HIGH) - 2 ? HIGH : MEDIUM;
  let version = 1;
  while (version < level.ecc.length && 4 + (version < 10 ? 8 : 16) + bytes.length * 8 > dataCapacity(version, level) * 8) version++;
  if (version >= level.ecc.length) throw new Error('Text is too long for a QR code');

  const n = version * 4 + 17;
  const m = Array.from({ length: n }, () => new Array(n).fill(false));
  const fixed = Array.from({ length: n }, () => new Array(n).fill(false));
  const set = (x, y, dark) => {
    if (x < 0 || y < 0 || x >= n || y >= n) return;
    m[y][x] = !!dark;
    fixed[y][x] = true;
  };

  for (let i = 0; i < n; i++) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }
  for (const [cx, cy] of [[3, 3], [n - 4, 3], [3, n - 4]]) {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const ring = Math.max(Math.abs(dx), Math.abs(dy));
        set(cx + dx, cy + dy, ring !== 2 && ring !== 4);
      }
    }
  }
  const align = alignmentPositions(version);
  const last = align.length - 1;
  align.forEach((cx, i) => align.forEach((cy, j) => {
    if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) return;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  }));
  if (version >= 7) {
    let rem = version;
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    const bits = (version << 12) | rem;
    for (let i = 0; i < 18; i++) {
      const a = n - 11 + (i % 3);
      const b = Math.floor(i / 3);
      set(a, b, (bits >>> i) & 1);
      set(b, a, (bits >>> i) & 1);
    }
  }
  const drawFormat = (mask) => {
    const format = (level.format << 3) | mask;
    let rem = format;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    const bits = ((format << 10) | rem) ^ 0x5412;
    const bit = (i) => (bits >>> i) & 1;
    for (let i = 0; i <= 5; i++) set(8, i, bit(i));
    set(8, 7, bit(6));
    set(8, 8, bit(7));
    set(7, 8, bit(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) set(n - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) set(8, n - 15 + i, bit(i));
    set(8, n - 8, 1);
  };
  drawFormat(0);

  const words = codewords(bytes, version, level);
  let i = 0;
  for (let right = n - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let v = 0; v < n; v++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const y = ((right + 1) & 2) === 0 ? n - 1 - v : v;
        if (fixed[y][x] || i >= words.length * 8) continue;
        m[y][x] = !!((words[i >>> 3] >>> (7 - (i & 7))) & 1);
        i++;
      }
    }
  }

  const flip = (mask) => {
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (!fixed[y][x] && MASKS[mask](x, y)) m[y][x] = !m[y][x];
  };
  let best = 0;
  let bestScore = Infinity;
  for (let mask = 0; mask < 8; mask++) {
    flip(mask);
    drawFormat(mask);
    const score = penalty(m);
    if (score < bestScore) { bestScore = score; best = mask; }
    flip(mask);
  }
  flip(best);
  drawFormat(best);
  return m;
}

// Fixed vector artwork, with a white ring separating it from the data modules.
function badge(icon, size) {
  const robot = icon === 'ai';
  const drawing = robot
    ? '<path d="M0-6v-5" stroke="#fff" stroke-width="2"/><circle cy="-11" r="2" fill="#fff"/><rect x="-11" y="-7" width="22" height="16" rx="5" fill="#fff"/><path d="M-5 0v2M5 0v2" stroke="#0B1A30" stroke-width="3.5" stroke-linecap="round"/>'
    : '<circle cy="-6" r="5.5" fill="#fff"/><path d="M-10 10a10 10 0 0 1 20 0Z" fill="#fff"/>';
  return `<g transform="translate(${size / 2} ${size / 2}) scale(${(size - 8) / 160})" shape-rendering="geometricPrecision"><circle r="20" fill="#fff"/><circle r="17" fill="${robot ? '#0B1A30' : '#1F6F9E'}"/>${drawing}</g>`;
}

/** Draw a QR code into an element, with the light border that scanners need. */
export function drawQr(container, text, icon = '') {
  if (container.dataset.qr === text && container.dataset.icon === icon) return;
  const m = qrMatrix(text, !!icon);
  const size = m.length + 8;
  const path = m.flatMap((row, y) => row.map((dark, x) => (dark ? `M${x + 4} ${y + 4}h1v1h-1z` : ''))).join('');
  // Leave alignment patterns intact on larger QR versions for unusually long custom domains.
  const mark = icon && m.length <= 41 ? badge(icon, size) : '';
  container.innerHTML = `<svg viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges" aria-hidden="true"><path fill="#fff" d="M0 0h${size}v${size}H0z"/><path fill="#000" d="${path}"/>${mark}</svg>`;
  container.dataset.qr = text;
  container.dataset.icon = icon;
}

export function drawRoomCodes(ai, singer, mcp) {
  drawQr(ai, mcp.getInviteUrl(), 'ai');
  drawQr(singer, mcp.getPracticeUrl(), 'singer');
}
