// waveform.js · 2026-12-23 (Claude Fable)
//
// Two real pictures of the episode, both drawn from its levels file (levels.js):
//
//   the scope     in the Waveform Analysis panel: a window of the audio around the play head. Every bar is one
//                 slice of the real audio (0.1 s). Heard bars are the episode's highlight color, bars still to
//                 come are its accent color, the bar being played is lit. The faint outer shape is the peak of
//                 each slice, the solid inner shape its loudness. Marks along the top are sentence starts (the
//                 cues file). The ruler along the bottom is seconds, with the time written every five.
//   the hour      in the seek row: the whole episode in one strip, in place of the plain line. Each bar is one
//                 second of the episode at that bar's place in it. Press or slide
//                 on it to move. It moves the page's own seek slider, so the audio is only ever touched by the
//                 page's own code. The slider itself stays in the page for the keyboard and for screen readers.
//
// When an episode has no levels file the scope is a still line and the seek row is the plain slider.

const SHAPE = 0.78;            // quiet slices are lifted a little so speech does not vanish between words
const HEAD_AT = 0.34;          // where the play head stands in the scope, from the left
const HOUR_SHAPE = 1.7;         // the hour strip spreads loud and quiet seconds apart, so the episode's shape shows at a glance
const HOUR_PAD = 7;            // room at each end of the hour strip, so the play head's dot is whole at 0:00 and at the end

export function createWaveform({ audio, scope, hour, lane, seek, reducedMotion }) {
  const sctx = scope.getContext("2d");
  const hctx = hour.getContext("2d");
  let levels = null;
  let cues = null;
  let colors = { accent: "#8ab4f8", highlight: "#f4d6a0" };
  let hourCols = null;
  let lastScope = "";
  let lastHour = "";
  let dragging = false;

  function fit(canvas) {
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const width = Math.max(1, Math.round(canvas.clientWidth * dpr));
    const height = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
    return { width, height, dpr };
  }

  const rgba = (hex, alpha) => {
    const h = String(hex).replace("#", "");
    const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h.padEnd(6, "0").slice(0, 6);
    const n = parseInt(full, 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
  };

  const shape = (byte) => Math.pow(byte / 255, SHAPE);

  function bar(path, x, mid, half, width) {
    const h = Math.max(half, width * 0.5);
    if (path.roundRect) path.roundRect(x, mid - h, width, h * 2, width / 2);
    else path.rect(x, mid - h, width, h * 2);
  }

  function clockLabel(seconds) {
    const whole = Math.max(0, Math.round(seconds));
    const h = Math.floor(whole / 3600);
    const m = Math.floor((whole % 3600) / 60);
    const s = String(whole % 60).padStart(2, "0");
    return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
  }

  // ── the scope ──────────────────────────────────────────────────────────────────────────────────────────
  function drawScope(seconds, playing) {
    const { width, height, dpr } = fit(scope);
    const key = `${levels ? levels.n : 0}|${seconds.toFixed(3)}|${width}x${height}|${playing}|${colors.accent}${colors.highlight}|${cues ? cues.length : 0}`;
    if (key === lastScope) return;
    lastScope = key;

    const ctx = sctx;
    ctx.clearRect(0, 0, width, height);
    const top = Math.round(12 * dpr);
    const bottom = Math.round(20 * dpr);
    const mid = top + (height - top - bottom) / 2;
    const reach = (height - top - bottom) / 2;

    if (!levels) {
      ctx.strokeStyle = "rgba(214,242,244,.3)";
      ctx.lineWidth = dpr;
      ctx.setLineDash([4 * dpr, 6 * dpr]);
      ctx.beginPath(); ctx.moveTo(0, mid); ctx.lineTo(width, mid); ctx.stroke();
      ctx.setLineDash([]);
      return;
    }

    const barW = Math.max(1, Math.round(2 * dpr));
    const pitch = barW + Math.max(1, Math.round(1.5 * dpr));
    const pos = Math.min(Math.max(seconds / levels.step, 0), levels.n);
    // With reduced motion the window stands still and the play head walks across it, then the window turns
    // like a page. Otherwise the play head stands still and the audio slides under it.
    let first; let x0; let headX;
    if (reducedMotion) {
      const per = Math.max(1, Math.floor(width / pitch));
      first = Math.floor(pos / per) * per;
      x0 = 0;
      headX = (pos - first) * pitch;
    } else {
      headX = Math.round(width * HEAD_AT);
      first = Math.floor(pos - headX / pitch) - 1;
      x0 = headX - (pos - first) * pitch;
    }
    const xOf = (slice) => x0 + (slice - first) * pitch;
    const now = Math.floor(pos);

    // center hairline
    ctx.fillStyle = "rgba(214,242,244,.12)";
    ctx.fillRect(0, Math.round(mid) - dpr / 2, width, dpr);

    const heardPeak = new Path2D(); const heardBody = new Path2D();
    const aheadPeak = new Path2D(); const aheadBody = new Path2D();
    const hot = new Path2D();
    for (let i = Math.max(first, 0), x = xOf(Math.max(first, 0)); x < width && i < levels.n; i += 1, x += pitch) {
      const body = shape(levels.level[i]) * reach;
      const outer = levels.peak ? Math.max(shape(levels.peak[i]) * reach, body) : 0;
      const inner = levels.peak ? Math.min(body * 0.74, outer) : body;
      if (i === now && playing) { bar(hot, x, mid, levels.peak ? outer : inner, barW); if (levels.peak) bar(heardBody, x, mid, inner, barW); continue; }
      const heard = i < now;
      if (levels.peak) bar(heard ? heardPeak : aheadPeak, x, mid, outer, barW);
      bar(heard ? heardBody : aheadBody, x, mid, inner, barW);
    }
    ctx.fillStyle = rgba(colors.accent, 0.2); ctx.fill(aheadPeak);
    ctx.fillStyle = rgba(colors.accent, 0.62); ctx.fill(aheadBody);
    ctx.fillStyle = rgba(colors.highlight, 0.3); ctx.fill(heardPeak);
    ctx.fillStyle = rgba(colors.highlight, 0.96); ctx.fill(heardBody);
    ctx.save();
    ctx.shadowColor = colors.highlight; ctx.shadowBlur = 12 * dpr;
    ctx.fillStyle = "#fff6dd"; ctx.fill(hot);
    ctx.restore();

    // sentence starts along the top
    if (cues) {
      const from = (first - 1) * levels.step;
      const to = (first + width / pitch + 2) * levels.step;
      let lo = 0; let hi = cues.length;
      while (lo < hi) { const m = (lo + hi) >> 1; if (cues[m] < from) lo = m + 1; else hi = m; }
      const w = Math.max(1, Math.round(1.5 * dpr));
      for (let c = lo; c < cues.length && cues[c] <= to; c += 1) {
        const x = xOf(cues[c] / levels.step);
        ctx.fillStyle = cues[c] <= seconds ? rgba(colors.highlight, 0.9) : rgba(colors.accent, 0.55);
        ctx.fillRect(Math.round(x), 0, w, Math.round(7 * dpr));
      }
    }

    // seconds along the bottom, the time written every five
    const ruleY = height - bottom + Math.round(5 * dpr);
    const fromS = Math.max(0, Math.floor((first - 1) * levels.step));
    const toS = Math.ceil((first + width / pitch + 2) * levels.step);
    ctx.font = `${12 * dpr}px "Cascadia Mono", "SFMono-Regular", Consolas, monospace`;
    ctx.textBaseline = "top";
    for (let s = fromS; s <= toS && s <= levels.duration; s += 1) {
      const x = Math.round(xOf(s / levels.step));
      const five = s % 5 === 0;
      ctx.fillStyle = five ? "rgba(214,242,244,.5)" : "rgba(214,242,244,.22)";
      ctx.fillRect(x, ruleY, dpr, Math.round((five ? 5 : 3) * dpr));
      if (five) { ctx.fillStyle = "rgba(214,242,244,.62)"; ctx.fillText(clockLabel(s), x + 4 * dpr, ruleY + 1 * dpr); }
    }

    // soft edges, so the window reads as a window
    const edge = Math.min(46 * dpr, width * 0.12);
    ctx.save();
    ctx.globalCompositeOperation = "destination-in";
    const fade = ctx.createLinearGradient(0, 0, width, 0);
    fade.addColorStop(0, "rgba(0,0,0,0)");
    fade.addColorStop(edge / width, "rgba(0,0,0,1)");
    fade.addColorStop(1 - edge / width, "rgba(0,0,0,1)");
    fade.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = fade; ctx.fillRect(0, 0, width, height);
    ctx.restore();

    // the play head: a lit line with a cut flag at each end
    const hx = Math.round(headX);
    const live = levels.level[Math.min(now, levels.n - 1)] / 255;
    ctx.save();
    ctx.shadowColor = colors.highlight; ctx.shadowBlur = (6 + (playing ? live : 0) * 14) * dpr;
    ctx.fillStyle = "#fff6dd";
    ctx.fillRect(hx - dpr * 0.75, top - 4 * dpr, dpr * 1.5, height - top - bottom + 8 * dpr);
    ctx.restore();
    ctx.fillStyle = "#fff6dd";
    const f = 5 * dpr;
    ctx.beginPath(); ctx.moveTo(hx - f, top - 9 * dpr); ctx.lineTo(hx + f, top - 9 * dpr); ctx.lineTo(hx, top - 2 * dpr); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(hx - f, height - bottom + 9 * dpr); ctx.lineTo(hx + f, height - bottom + 9 * dpr); ctx.lineTo(hx, height - bottom + 2 * dpr); ctx.closePath();
    ctx.globalCompositeOperation = "destination-out"; ctx.fill();   // clear the ruler under the lower flag
    ctx.globalCompositeOperation = "source-over"; ctx.fill();
  }

  // ── the hour ───────────────────────────────────────────────────────────────────────────────────────────
  function columnsFor(count) {
    if (hourCols && hourCols.count === count && hourCols.of === levels) return hourCols;
    // Each bar is one second of the episode, taken at that bar's place in it. An average over the whole
    // stretch a bar stands for comes out nearly the same for every bar of steady talking, and the strip turns
    // into a plain block; one second keeps the pauses and the loud moments that are really there.
    const body = new Float32Array(count); const outer = new Float32Array(count);
    const second = Math.max(1, Math.round(1 / levels.step));
    let tallest = 0;
    for (let c = 0; c < count; c += 1) {
      const from = (c * levels.n) / count;
      const to = ((c + 1) * levels.n) / count;
      const width = Math.max(1, Math.min(second, Math.floor(to - from)));
      const a = Math.min(levels.n - width, Math.max(0, Math.floor((from + to) / 2 - width / 2)));
      let sum = 0; let top = 0;
      for (let i = a; i < a + width; i += 1) {
        sum += levels.level[i];
        const p = levels.peak ? levels.peak[i] : levels.level[i];
        if (p > top) top = p;
      }
      body[c] = sum / width / 255; outer[c] = top / 255;
      if (body[c] > tallest) tallest = body[c];
    }
    const lift = tallest > 0 ? 0.96 / tallest : 1;     // the tallest bar fills the strip; every bar is scaled the same
    for (let c = 0; c < count; c += 1) body[c] = Math.min(1, body[c] * lift);
    hourCols = { count, of: levels, body, outer };
    return hourCols;
  }

  function drawHour(seconds, total) {
    if (!levels) return;
    const { width, height, dpr } = fit(hour);
    const part = total > 0 ? Math.min(Math.max(seconds / total, 0), 1) : 0;
    const key = `${levels.n}|${part.toFixed(4)}|${width}x${height}|${colors.accent}${colors.highlight}|${dragging}`;
    if (key === lastHour) return;
    lastHour = key;

    const ctx = hctx;
    ctx.clearRect(0, 0, width, height);
    const barW = Math.max(1, Math.round(1.5 * dpr));
    const pitch = barW + Math.max(1, Math.round(1.25 * dpr));
    const pad = Math.round(HOUR_PAD * dpr);
    const count = Math.max(8, Math.floor((width - pad * 2 + (pitch - barW)) / pitch));
    const cols = columnsFor(count);
    const mid = height / 2;
    const reach = height / 2 - 3 * dpr;
    const hx = pad + part * (width - pad * 2);
    const heardPeak = new Path2D(); const heardBody = new Path2D();
    const aheadPeak = new Path2D(); const aheadBody = new Path2D();
    for (let c = 0; c < count; c += 1) {
      const x = pad + c * pitch;
      const heard = x + barW / 2 <= hx;
      const body = Math.pow(cols.body[c], HOUR_SHAPE) * reach;
      if (levels.peak) bar(heard ? heardPeak : aheadPeak, x, mid, Math.max(Math.pow(cols.outer[c], HOUR_SHAPE) * reach, body), barW);
      bar(heard ? heardBody : aheadBody, x, mid, levels.peak ? body * 0.8 : body, barW);
    }
    ctx.fillStyle = rgba(colors.accent, 0.18); ctx.fill(aheadPeak);
    ctx.fillStyle = rgba(colors.accent, 0.5); ctx.fill(aheadBody);
    ctx.fillStyle = rgba(colors.highlight, 0.3); ctx.fill(heardPeak);
    ctx.fillStyle = rgba(colors.highlight, 0.95); ctx.fill(heardBody);

    ctx.save();
    ctx.shadowColor = colors.accent; ctx.shadowBlur = 9 * dpr;
    ctx.fillStyle = "#fff6dd";
    ctx.fillRect(Math.round(hx) - dpr * 0.75, 0, dpr * 1.5, height);
    ctx.beginPath(); ctx.arc(Math.round(hx), mid, (dragging ? 6 : 4.5) * dpr, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  // ── press or slide on the hour ─────────────────────────────────────────────────────────────────────────
  let queued = null;
  function moveTo(clientX) {
    const box = lane.getBoundingClientRect();
    if (!(box.width > 0)) return;
    queued = Math.min(Math.max((clientX - box.left - HOUR_PAD) / Math.max(1, box.width - HOUR_PAD * 2), 0), 1);
    requestAnimationFrame(() => {
      if (queued === null) return;
      const max = Number(seek.max) || 1000;
      seek.value = String(Math.round(queued * max));
      queued = null;
      seek.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }
  lane.addEventListener("pointerdown", (event) => {
    if (!levels || (event.pointerType === "mouse" && event.button !== 0)) return;
    dragging = true;
    try { lane.setPointerCapture(event.pointerId); } catch { /* the press still lands */ }
    moveTo(event.clientX);
  });
  lane.addEventListener("pointermove", (event) => { if (dragging) moveTo(event.clientX); });
  const release = () => { dragging = false; };
  lane.addEventListener("pointerup", release);
  lane.addEventListener("pointercancel", release);
  lane.addEventListener("lostpointercapture", release);
  // A label passes presses on to its slider; the strip already handled this one.
  lane.addEventListener("click", (event) => { if (levels) event.preventDefault(); });

  return {
    setLevels(next) { levels = next; hourCols = null; lastScope = ""; lastHour = ""; lane.dataset.levels = String(Boolean(next)); },
    setCues(next) { cues = next; lastScope = ""; },
    setColors(next) { colors = { ...colors, ...next }; lastScope = ""; lastHour = ""; },
    draw(seconds, total, playing) { drawScope(seconds, playing); drawHour(seconds, total); },
    get ready() { return Boolean(levels); }
  };
}
