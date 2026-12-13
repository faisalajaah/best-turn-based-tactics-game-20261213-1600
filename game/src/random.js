// Benteng Senja — random.js
// Small seeded RNG (mulberry32). Deterministic given a seed; the seed
// comes from the URL (?seed=123) or falls back to Math.random().
// No DOM, no network. Usable from browser ES modules and Node.

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Parse a seed from a query string like "?seed=42&shot=start".
// Returns a uint32, or null when no usable seed is present.
export function seedFromQuery(query) {
  if (!query) return null;
  const m = /(?:^|[?&])seed=(-?\d+)/.exec(query);
  if (!m) return null;
  const n = Number(m[1]);
  if (!Number.isFinite(n)) return null;
  return n >>> 0;
}

// Build an RNG from a URL query string; when no seed is given, seed
// from Math.random() so every fresh game differs.
export function rngFromQuery(query) {
  const seed = seedFromQuery(query);
  if (seed !== null) return { rng: mulberry32(seed), seed };
  const s = (Math.random() * 0xffffffff) >>> 0;
  return { rng: mulberry32(s), seed: s };
}

// Helpers on top of a next() function in [0, 1).
export function randInt(rng, min, max) {
  // inclusive on both ends
  return min + Math.floor(rng() * (max - min + 1));
}

export function pick(rng, arr) {
  return arr[Math.floor(rng() * arr.length)];
}

export function shuffle(rng, arr) {
  const out = arr.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
