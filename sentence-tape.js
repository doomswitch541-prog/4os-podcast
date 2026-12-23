// The sentence tape · 2026-12-23 (Claude Fable, on RG's word)
//
// One line of words that moves with the voice. The sentence being spoken runs right to left through a fixed
// reading point, the next ones wait behind it, the last one trails off to the left. Used by the Player,
// Night Transmission and the Lo-Fi Workbench: one script tag and one stylesheet link per room.
//
// Where the words come from: a words file per episode, named in data/library.json the same way the sentence times
// already are: a "lines" path on the track, next to its "cues" path. The format is written down in
// docs/2026-12-23_claude_for-gemini.md. This script fetches that file in the listener's browser and puts the text
// on screen with textContent. A track with no "lines" path gets no request and no tape: the room looks as before.
//
// What it reads from the page: the audio element's clock, rate, paused state and address. It never sets the
// time, the rate, the source or the volume, and it never touches Web Audio.

const room = document.getElementById("visual-stage")
  ? "player"
  : document.querySelector(".transmission-console")
    ? "night"
    : document.querySelector(".wb-canvas-wrap")
      ? "workbench"
      : null;
const audio = document.getElementById(room === "workbench" ? "wb-pod-audio" : "audio");

if (room && audio) start();

function start() {
  const stage = document.getElementById("visual-stage");
  const still = window.matchMedia("(prefers-reduced-motion: reduce)");

  const tape = document.createElement("div");
  tape.className = "sentence-tape";
  tape.dataset.room = room;
  tape.hidden = true;
  tape.setAttribute("role", "group");
  tape.setAttribute("aria-label", "Sentence being spoken");
  const lane = document.createElement("div");
  lane.className = "sentence-tape-lane";
  const run = document.createElement("div");
  run.className = "sentence-tape-run";
  lane.append(run);
  tape.append(lane);

  const cache = new Map(); // words file address → what it held (null when there is none)
  let wanted = null; // the words file for the audio that is loaded now
  let words = null; // { times, ends, texts, headings }
  let index = -1;
  let loadRun = 0;
  let frame = 0;
  let nowSpan = null;
  let nowLeft = 0;
  let nowWidth = 0;
  let gap = 0;
  let head = 0;
  let clockBase = 0;
  let clockStamp = 0;

  // ── where the tape sits ──────────────────────────────────────────────────────
  // Player: on phones the tape goes right under the stage, above the controls. Wider screens carry it inside the
  // stage (top row in the page, just above the track strip in full screen).
  function seat() {
    if (room === "night") {
      const grid = document.querySelector(".instrument-grid");
      if (grid && tape.nextElementSibling !== grid) grid.before(tape);
      return;
    }
    if (room === "workbench") {
      const wrap = document.querySelector(".wb-canvas-wrap");
      if (wrap && tape.previousElementSibling !== wrap) wrap.after(tape);
      return;
    }
    const full = (document.fullscreenElement || document.webkitFullscreenElement) === stage;
    if (full) {
      if (tape.parentElement !== stage) stage.append(tape);
      tape.dataset.place = "full";
      tape.style.removeProperty("--tape-left");
      tape.style.removeProperty("--tape-right");
      return;
    }
    // In the page the bottom of the stage is taken (caption, level meter, the track line riding the window edge), so
    // the words run along the stage's top row, in the open stretch between its controls. That stretch is measured:
    // the picker's label changes length with the visual, and tablets show the Episodes button there too.
    const bounds = stage.getBoundingClientRect();
    const edges = ["#queue-button", "#visual-mode-summary", "#fullscreen-button"]
      .map((selector) => document.querySelector(selector))
      .filter((control) => control && control.getClientRects().length && getComputedStyle(control).visibility !== "hidden")
      .map((control) => control.getBoundingClientRect())
      .sort((a, b) => a.left - b.left);
    let open = null;
    for (let place = 0; place + 1 < edges.length; place += 1) {
      const left = edges[place].right + 18;
      const right = edges[place + 1].left - 18;
      if (right - left >= 280 && (!open || right - left > open.right - open.left)) open = { left, right };
    }
    if (open) {
      if (tape.parentElement !== stage) stage.append(tape);
      tape.dataset.place = "stage";
      tape.style.setProperty("--tape-left", `${Math.round(open.left - bounds.left)}px`);
      tape.style.setProperty("--tape-right", `${Math.round(bounds.right - open.right)}px`);
    } else {
      const panel = document.querySelector(".player-panel");
      if (panel && tape.parentElement !== panel) panel.prepend(tape);
      tape.dataset.place = "under";
      tape.style.removeProperty("--tape-left");
      tape.style.removeProperty("--tape-right");
    }
  }

  // ── the words file ───────────────────────────────────────────────────────────
  const site = new URL(".", import.meta.url); // this file sits at the site's root here
  let catalog = null;
  function library() {
    if (!catalog) {
      // fetched fresh, the way the rooms fetch it, so a newly added "lines" path shows up on the next load
      catalog = fetch(new URL("data/library.json", site), { cache: "no-store", headers: { Accept: "application/json" } })
        .then((response) => (response.ok ? response.json() : null))
        .then((data) => (Array.isArray(data?.tracks) ? data.tracks : []))
        .catch(() => []);
    }
    return catalog;
  }
  // the track whose audio is loaded now, found by its audio path; only a track that names a words file counts
  async function addresses() {
    const tracks = await library();
    const source = audio.currentSrc || audio.src || "";
    if (!source) return null;
    let path;
    try { path = decodeURIComponent(new URL(source, document.baseURI).pathname); } catch { return null; }
    const track = tracks.find((entry) => {
      const file = entry?.audio?.delivery?.path || entry?.audio?.publicPath || entry?.audio?.visualizerPath;
      return typeof entry?.lines === "string" && entry.lines && typeof file === "string" && path.endsWith(`/${file.replace(/^\.?\/+/, "")}`);
    });
    if (!track) return null;
    return {
      lines: new URL(track.lines, site).href,
      cues: typeof track.cues === "string" && track.cues ? new URL(track.cues, site).href : null
    };
  }

  const seconds = (row) => {
    const value = Number(row?.t ?? row?.start ?? row?.time);
    return Number.isFinite(value) && value >= 0 ? value : null;
  };
  const tidy = (text) => String(text).replace(/\s+/g, " ").trim(); // line breaks and doubled spaces only, never a word

  // Accepts: { lines: [{ t, text, end? }], parts: [{ t, name }] } · a bare list of the same rows · a bare list of
  // strings (paired by position with the episode's cue times, same count or nothing shows) · { segments: [{ start,
  // end, text }] } as a speech-to-text tool writes it.
  function read(raw, cueTimes) {
    const list = Array.isArray(raw) ? raw : Array.isArray(raw?.lines) ? raw.lines : Array.isArray(raw?.segments) ? raw.segments : null;
    if (!list || !list.length) return null;
    const rows = [];
    if (typeof list[0] === "string") {
      // wrong words under the voice are worse than none: the counts have to match
      if (!cueTimes || cueTimes.length !== list.length) return null;
      list.forEach((text, position) => rows.push({ t: cueTimes[position], end: null, text: tidy(text) }));
    } else {
      for (const row of list) {
        const t = seconds(row);
        if (t === null || typeof row?.text !== "string") continue;
        const end = Number(row.end);
        rows.push({ t, end: Number.isFinite(end) && end > t ? end : null, text: tidy(row.text) });
      }
    }
    if (!rows.length) return null;
    rows.sort((a, b) => a.t - b.t);
    const times = rows.map((row) => row.t);
    // a named part of the episode becomes a heading that runs through the tape ahead of its first sentence
    const headings = new Map();
    const parts = Array.isArray(raw?.parts) ? raw.parts : Array.isArray(raw?.lines) && Array.isArray(raw?.segments) ? raw.segments : [];
    for (const part of parts) {
      const t = seconds(part);
      const name = typeof part?.name === "string" ? part.name : typeof part?.title === "string" ? part.title : null;
      if (t === null || !name || !tidy(name)) continue;
      let first = times.findIndex((time) => time >= t - 0.25);
      if (first < 0) first = times.length - 1;
      if (!headings.has(first)) headings.set(first, tidy(name));
    }
    return { times, ends: rows.map((row) => row.end), texts: rows.map((row) => row.text), headings };
  }

  async function load() {
    const address = await addresses();
    const next = address ? address.lines : null;
    if (next === wanted) return;
    wanted = next;
    const mine = ++loadRun;
    show(null);
    if (!address) return;
    let held = cache.get(address.lines);
    if (held === undefined) {
      held = null;
      try {
        const response = await fetch(address.lines, { headers: { Accept: "application/json" } });
        if (response.ok) {
          const raw = await response.json();
          let cueTimes = null;
          const list = Array.isArray(raw) ? raw : raw?.lines;
          if (Array.isArray(list) && typeof list[0] === "string") {
            const cues = address.cues ? await fetch(address.cues, { headers: { Accept: "application/json" } }) : null;
            if (cues?.ok) {
              const numbers = await cues.json();
              cueTimes = Array.isArray(numbers) ? numbers.filter((n) => typeof n === "number" && Number.isFinite(n)) : null;
            }
          }
          held = read(raw, cueTimes);
        }
      } catch {
        held = null;
      }
      cache.set(address.lines, held);
    }
    if (mine !== loadRun) return;
    show(held);
  }

  function show(next) {
    words = next;
    index = -1;
    nowSpan = null;
    run.textContent = "";
    tape.hidden = !words;
    if (!words) {
      stop();
      return;
    }
    seat();
    resync();
    draw(performance.now());
    if (!audio.paused) go();
  }

  // ── the line on screen ───────────────────────────────────────────────────────
  function lineAt(time) {
    const times = words.times;
    let low = 0;
    let high = times.length - 1;
    let found = 0;
    while (low <= high) {
      const middle = (low + high) >> 1;
      if (times[middle] <= time + 0.04) { found = middle; low = middle + 1; } else high = middle - 1;
    }
    return found;
  }

  function fill(current) {
    const want = [];
    for (let position = current - 1; position <= current + 3; position += 1) {
      if (position < 0 || position >= words.texts.length) continue;
      const heading = words.headings.get(position);
      if (heading && position >= current) want.push({ key: `h${position}`, heading });
      want.push({ key: `l${position}`, position });
    }
    const keys = want.map((item) => item.key);
    const kept = [...run.children].map((element) => element.dataset.key).filter((key) => keys.includes(key));
    if (kept.every((key, place) => key === keys[place])) {
      for (const element of [...run.children]) if (!keys.includes(element.dataset.key)) element.remove();
    } else {
      run.textContent = ""; // a jump (seek, another episode): start the row over
    }
    const present = new Set([...run.children].map((element) => element.dataset.key));
    for (const item of want) {
      if (present.has(item.key)) continue;
      const span = document.createElement("span");
      span.dataset.key = item.key;
      span.textContent = item.heading ?? words.texts[item.position];
      if (item.heading) span.className = "sentence-tape-heading";
      run.append(span);
    }
    nowSpan = null;
    for (const element of run.children) {
      if (element.classList.contains("sentence-tape-heading")) { element.setAttribute("aria-hidden", "true"); continue; }
      const position = Number(element.dataset.key.slice(1));
      element.className = `sentence-tape-line ${position < current ? "is-past" : position === current ? "is-now" : "is-next"}`;
      if (position === current) { nowSpan = element; element.removeAttribute("aria-hidden"); } else element.setAttribute("aria-hidden", "true");
    }
    measure();
  }

  function measure() {
    if (!nowSpan) return;
    const runBox = run.getBoundingClientRect();
    const nowBox = nowSpan.getBoundingClientRect();
    nowLeft = nowBox.left - runBox.left; // both move with the row, so this is the sentence's place in the row
    nowWidth = nowBox.width;
    const style = getComputedStyle(run);
    gap = parseFloat(style.columnGap) || 0;
    head = lane.clientWidth * ((parseFloat(getComputedStyle(tape).getPropertyValue("--tape-head")) || 26) / 100);
  }

  // The audio element's clock can step in coarse jumps on some browsers. Between its steps the tape runs on the
  // screen's clock at the audio's own rate, and leans back onto the element's time so the two never part.
  function resync() {
    clockBase = audio.currentTime || 0;
    clockStamp = performance.now();
  }
  function clock(stamp) {
    const real = audio.currentTime || 0;
    if (audio.paused || audio.seeking) { clockBase = real; clockStamp = stamp; return real; }
    const rate = audio.playbackRate || 1;
    let guess = clockBase + ((stamp - clockStamp) / 1000) * rate;
    if (Math.abs(real - guess) > 0.18) { clockBase = real; clockStamp = stamp; return real; }
    clockBase += (real - guess) * 0.06;
    guess = clockBase + ((stamp - clockStamp) / 1000) * rate;
    return guess;
  }

  function draw(stamp) {
    if (!words) return;
    const time = clock(stamp);
    const current = lineAt(time);
    if (current !== index || !nowSpan) {
      index = current;
      fill(current);
    }
    tape.classList.toggle("is-waiting", time < words.times[0] - 0.05);
    if (still.matches) {
      run.style.transform = "";
      return;
    }
    const begins = words.times[current];
    const after = current + 1 < words.times.length
      ? words.times[current + 1]
      : Number.isFinite(audio.duration) && audio.duration > begins ? audio.duration : begins + 6;
    // how long the sentence takes to cross the reading point: its own end time when the file gives one, otherwise
    // the time to the next sentence, held to a speaking pace so a long pause after it does not slow the words down
    const spoken = words.ends[current] !== null
      ? words.ends[current] - begins
      : Math.max(1.2, words.texts[current].length * 0.085);
    const travel = Math.max(0.4, Math.min(after - begins, spoken));
    const along = Math.min(1, Math.max(0, (time - begins) / travel));
    run.style.transform = `translate3d(${(head - nowLeft - along * (nowWidth + gap)).toFixed(1)}px,0,0)`;
  }

  function loop(stamp) {
    frame = 0;
    draw(stamp);
    if (words && !audio.paused && !document.hidden && !still.matches) frame = requestAnimationFrame(loop);
  }
  function go() {
    if (!frame && words && !document.hidden) frame = requestAnimationFrame(loop);
  }
  function stop() {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
  }
  const once = () => { resync(); draw(performance.now()); };

  audio.addEventListener("loadstart", load);
  audio.addEventListener("loadedmetadata", () => { load(); once(); });
  audio.addEventListener("emptied", load);
  audio.addEventListener("playing", () => { resync(); go(); });
  audio.addEventListener("play", () => { resync(); go(); });
  audio.addEventListener("pause", () => { stop(); once(); });
  audio.addEventListener("ended", () => { stop(); once(); });
  audio.addEventListener("seeking", once); // a paused seek may not finish until play: show the new place right away
  audio.addEventListener("seeked", once);
  audio.addEventListener("ratechange", resync);
  audio.addEventListener("timeupdate", () => { if (!frame) draw(performance.now()); }); // paused, or still for reduced motion
  document.addEventListener("visibilitychange", () => { if (document.hidden) stop(); else if (!audio.paused) { resync(); go(); } else once(); });
  still.addEventListener?.("change", () => { tape.classList.toggle("is-still", still.matches); once(); if (!audio.paused) go(); });
  tape.classList.toggle("is-still", still.matches);

  const settle = () => { seat(); if (words) { measure(); draw(performance.now()); } };
  window.addEventListener("resize", settle, { passive: true });
  document.addEventListener("fullscreenchange", settle);
  document.addEventListener("webkitfullscreenchange", settle);
  if ("ResizeObserver" in window) new ResizeObserver(() => { if (words) { measure(); draw(performance.now()); } }).observe(lane);
  // the picker's label gets longer or shorter when the visual changes: seat the tape again
  const pickerLabel = document.getElementById("visual-mode-summary");
  if (pickerLabel && "ResizeObserver" in window) new ResizeObserver(settle).observe(pickerLabel);
  document.fonts?.ready?.then(() => { if (words) { measure(); draw(performance.now()); } });

  seat();
  load();
}
