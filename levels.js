// levels.js · 2026-12-23 (Claude Fable)
//
// The numbers behind the real displays. Each episode can have a levels file: how loud the audio is in every
// slice of time, as whole numbers 0 to 255, made once from the audio by tools/make-levels.cjs (or by anyone
// who writes the same shape). It holds loudness only. There are no words in it.
//
//   { "version": 1, "step": 0.1, "level": [...], "peak": [...], "bass": [...], "mid": [...], "treble": [...] }
//
//   step     seconds each number covers
//   level    overall loudness (RMS) of each slice, from the start of the audio
//   peak     the loudest instant inside each slice (optional: the scope draws it as the faint outer shape)
//   bass     loudness below 250 Hz · mid 250 to 2,500 Hz · treble above 2,500 Hz (optional, all three or none)
//
// The page plays these back by the audio element's clock. It never taps the audio itself, so lock-screen and
// background playback on phones are untouched.

const clampByte = (v) => { const n = Math.round(Number(v)); return n > 255 ? 255 : n > 0 ? n : 0; };

function toBytes(list, n) {
  if (!Array.isArray(list) || list.length !== n) return null;
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i += 1) out[i] = clampByte(list[i]);
  return out;
}

// Reads one levels file. Gives back null when it is missing or not in the shape above; the page then shows a
// still line and says there is no level data. It never makes numbers up.
export async function loadLevels(url, signal) {
  let raw;
  try {
    const response = await fetch(url, { signal });
    if (!response.ok) return null;
    raw = await response.json();
  } catch {
    return null;
  }
  if (!raw || typeof raw !== "object" || !Array.isArray(raw.level)) return null;
  const step = Number(raw.step);
  const n = raw.level.length;
  if (!(step > 0 && step <= 5) || n < 2) return null;
  const level = toBytes(raw.level, n);
  const bass = toBytes(raw.bass, n);
  const mid = toBytes(raw.mid, n);
  const treble = toBytes(raw.treble, n);
  const bands = bass && mid && treble ? { bass, mid, treble } : null;
  return { step, n, duration: n * step, level, peak: toBytes(raw.peak, n), bands };
}

// The value of one array at a time in seconds, 0 to 1, sliding evenly from one slice to the next.
export function valueAt(levels, list, seconds) {
  if (!levels || !list) return 0;
  const pos = seconds / levels.step;
  if (!(pos >= 0) || pos >= levels.n) return 0;
  const i = Math.floor(pos);
  const a = list[i];
  const b = i + 1 < levels.n ? list[i + 1] : a;
  return (a + (b - a) * (pos - i)) / 255;
}

// Sentence start times (the cues file: a plain list of seconds). Null when there is none.
export async function loadCues(url, signal) {
  try {
    const response = await fetch(url, { signal });
    if (!response.ok) return null;
    const raw = await response.json();
    if (!Array.isArray(raw)) return null;
    const out = raw.map(Number).filter((n) => Number.isFinite(n) && n >= 0).sort((a, b) => a - b);
    return out.length ? Float64Array.from(out) : null;
  } catch {
    return null;
  }
}

// A steady clock for drawing. The audio element reports its time in small jumps; this runs between the
// reports at the playing speed and leans back toward the reported time, so what is drawn moves evenly and
// never steps backward while playing. It only reads the audio element.
export function makeClock(audio) {
  let base = 0;
  let at = performance.now();
  const sync = () => { base = audio.currentTime || 0; at = performance.now(); };
  for (const name of ["seeking", "seeked", "play", "playing", "pause", "waiting", "ratechange", "emptied", "loadedmetadata"]) {
    audio.addEventListener(name, sync);
  }
  return () => {
    const real = audio.currentTime || 0;
    const now = performance.now();
    if (audio.paused || audio.seeking || audio.readyState < 3) { base = real; at = now; return real; }
    let guess = base + ((now - at) / 1000) * (audio.playbackRate || 1);
    const off = real - guess;
    if (Math.abs(off) > 0.25) guess = real;
    else guess += off * 0.04;
    base = guess; at = now;
    return guess;
  };
}
