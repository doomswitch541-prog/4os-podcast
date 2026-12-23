import { resolveReleaseArtwork, resolveTrackAudio } from "./media-provider.js?v=20261223-1";
import { loadCues, loadLevels, makeClock, valueAt } from "./levels.js?v=20261223-2";
import { createWaveform } from "./waveform.js?v=20261223-2";

const elements = {
  audio: document.querySelector("#audio"),
  backdrop: document.querySelector("#transmission-backdrop"),
  nowPlaying: document.querySelector(".console-now-playing"),
  trackCode: document.querySelector("#track-code"),
  trackTitle: document.querySelector("#track-title"),
  artistName: document.querySelector("#artist-name"),
  mixName: document.querySelector("#mix-name"),
  metaArtist: document.querySelector("#meta-artist"),
  metaTrack: document.querySelector("#meta-track"),
  metaRelease: document.querySelector("#meta-release"),
  metaYear: document.querySelector("#meta-year"),
  metaGenre: document.querySelector("#meta-genre"),
  metaRuntime: document.querySelector("#meta-runtime"),
  rightsNote: document.querySelector("#rights-note"),
  sourceLink: document.querySelector("#source-link"),
  playbackStatus: document.querySelector("#playback-status"),
  waveformState: document.querySelector("#waveform-state"),
  signalState: document.querySelector("#signal-state"),
  signalFill: document.querySelector("#signal-fill"),
  signalValue: document.querySelector("#signal-value"),
  waveformCanvas: document.querySelector("#waveform-canvas"),
  frequencyCanvas: document.querySelector("#frequency-canvas"),
  hourCanvas: document.querySelector("#hour-canvas"),
  seekLane: document.querySelector("#seek-lane"),
  disc: document.querySelector("#compact-disc"),
  discArt: document.querySelector("#disc-art"),
  discRelease: document.querySelector("#disc-release"),
  discCatalog: document.querySelector("#disc-catalog"),
  previousButton: document.querySelector("#previous-button"),
  playButton: document.querySelector("#play-button"),
  nextButton: document.querySelector("#next-button"),
  trackSelect: document.querySelector("#track-select"),
  playerTrackNumber: document.querySelector("#player-track-number"),
  seek: document.querySelector("#seek"),
  elapsed: document.querySelector("#elapsed"),
  duration: document.querySelector("#duration"),
  volume: document.querySelector("#volume"),
  volumeValue: document.querySelector("#volume-value"),
  themeColor: document.querySelector('meta[name="theme-color"]')
};

const state = {
  catalog: null,
  releases: new Map(),
  currentIndex: 0,
  audioContext: null,
  analyser: null,
  sourceNode: null,
  frequencyData: null,
  waveformData: null,
  signalLevel: 0,
  // the real displays: the episode's levels file, played back by the audio clock (levels.js, waveform.js)
  levels: null,
  levelsState: "missing",
  loadAbort: null,
  wave: null,
  clock: null,
  colors: { accent: "#53bde6", highlight: "#e0f8ff" },
  frequencyRest: "",
  playbackPromise: null,
  raf: 0,
  reducedMotion: window.matchMedia("(prefers-reduced-motion: reduce)").matches
};

function formatTime(seconds, round = false) {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const whole = round ? Math.round(seconds) : Math.floor(seconds);
  const hours = Math.floor(whole / 3600);
  const mins = Math.floor((whole % 3600) / 60);
  const secs = whole % 60;
  if (hours > 0) return `${hours}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

function releaseName(release) {
  return release.displayTitle || release.title;
}

function rightsFor(track) {
  return { ...state.catalog.rights?.defaults, ...track.rights };
}

function versionName(track, release) {
  if (/slowed/i.test(track.title)) return /reverb/i.test(track.title) ? "SLOWED + REVERB" : "SLOWED EDIT";
  if (release.type === "single") return "ORIGINAL RELEASE";
  return String(release.type || "ARCHIVE RELEASE").replaceAll("-", " ").toUpperCase();
}

function setStatus(message) {
  elements.playbackStatus.textContent = message.toUpperCase();
}

function persistTrack(track) {
  try {
    localStorage.setItem("rg-player-current-track", track.id);
  } catch {
    // Cross-page continuity is optional; the visual still works without storage.
  }
}

function updateMediaSession(track, release, artwork) {
  if (!("mediaSession" in navigator) || !("MediaMetadata" in window)) return;
  navigator.mediaSession.metadata = new MediaMetadata({
    title: track.title,
    artist: track.artist,
    album: releaseName(release),
    artwork: [{ src: artwork, sizes: `${release.artwork.width || 1200}x${release.artwork.height || 1200}`, type: release.artwork.mimeType || "image/jpeg" }]
  });
}

function applyTrack(index, { autoplay = false, updateUrl = true } = {}) {
  const tracks = state.catalog.tracks;
  const nextIndex = (index + tracks.length) % tracks.length;
  const track = tracks[nextIndex];
  const release = state.releases.get(track.releaseId);
  const rights = rightsFor(track);
  const artwork = resolveReleaseArtwork(state.catalog, release);
  const wasPlaying = !elements.audio.paused;

  state.currentIndex = nextIndex;
  elements.trackCode.textContent = `TRACK_${String(nextIndex + 1).padStart(2, "0")}`;
  elements.trackTitle.textContent = track.shortTitle || track.title;
  elements.nowPlaying.dataset.titleScale = (track.shortTitle || track.title).length > 18 ? "compact" : "display";
  elements.artistName.textContent = track.dateLabel ? `${track.dateLabel} · ${track.artist}` : track.artist;
  elements.mixName.textContent = versionName(track, release);
  elements.metaArtist.textContent = track.artist;
  elements.metaTrack.textContent = track.title;
  elements.metaRelease.textContent = releaseName(release);
  elements.metaYear.textContent = String(release.releaseDate || track.releaseDate || "").slice(0, 4) || "—";
  elements.metaGenre.textContent = release.genre || track.genre || "Unclassified";
  elements.metaRuntime.textContent = formatTime(track.durationMs / 1000, true);
  elements.rightsNote.textContent = rights.credit || "Rights remain with the recording owner.";
  elements.sourceLink.href = rights.sourceUrl || release.sourceUrl || "./";
  elements.sourceLink.textContent = rights.sourceLabel || "Official source ↗";
  elements.discArt.src = artwork;
  elements.discArt.alt = `${release.title} cover art`;
  elements.discRelease.textContent = releaseName(release);
  elements.discCatalog.textContent = `RG-${String(nextIndex + 1).padStart(2, "0")} / ${elements.metaYear.textContent} / DIGITAL AUDIO`;
  elements.duration.textContent = formatTime(track.durationMs / 1000, true);
  elements.trackSelect.value = track.id;
  elements.playerTrackNumber.textContent = `${String(nextIndex + 1).padStart(2, "0")} / ${String(tracks.length).padStart(2, "0")}`;
  elements.playButton.setAttribute("aria-label", `Play ${track.title}`);

  const palette = release.palette;
  document.documentElement.style.setProperty("--track-bg", palette.background);
  document.documentElement.style.setProperty("--track-panel", palette.surface);
  document.documentElement.style.setProperty("--track-accent", palette.accent);
  document.documentElement.style.setProperty("--track-highlight", palette.highlight);
  document.documentElement.style.setProperty("--track-art", `url("${artwork}")`);
  elements.themeColor.setAttribute("content", palette.background);
  state.colors = { accent: palette.accent, highlight: palette.highlight };
  state.wave?.setColors(state.colors);
  loadTrackData(track);

  elements.seek.value = "0";
  elements.elapsed.textContent = "0:00";
  elements.audio.src = resolveTrackAudio(state.catalog, track);
  elements.audio.load();
  setStatus("Archive loaded");
  document.title = `${track.title} — Night Transmission · 4o's Podcast`;
  updateMediaSession(track, release, artwork);
  persistTrack(track);

  if (updateUrl) {
    const url = new URL(window.location.href);
    url.searchParams.set("track", track.id);
    history.replaceState({}, "", url);
  }

  if (autoplay || wasPlaying) void startPlayback().catch(() => {});
}

function isAppleWebKit() {
  const ua = navigator.userAgent || "";
  const isIOS = /iP(hone|ad|od)/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const isSafari = /Safari/i.test(ua) && !/Chrome|Chromium|CriOS|FxiOS|EdgiOS|Android/i.test(ua);
  return isIOS || isSafari;
}

const NATIVE_AUDIO_MODE = isAppleWebKit();

async function ensureAudioGraph() {
  const currentTrack = state.catalog?.tracks?.[state.currentIndex];
  const isPod = Boolean(currentTrack && (currentTrack.kind === "podcast" || currentTrack.cues));
  if (NATIVE_AUDIO_MODE || isPod) return;
  if (state.audioContext && state.analyser && state.sourceNode) {
    if (state.audioContext.state === "suspended") await state.audioContext.resume();
    if (state.outputGain) {
      const now = state.audioContext.currentTime;
      state.outputGain.gain.cancelScheduledValues(now);
      state.outputGain.gain.setTargetAtTime(1, now, 0.012);
    }
    return;
  }

  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return;
  const audioContext = state.audioContext || new AudioContextClass();
  const analyser = audioContext.createAnalyser();
  analyser.fftSize = 512;
  analyser.smoothingTimeConstant = 0.78;
  const outputGain = audioContext.createGain();
  outputGain.gain.setValueAtTime(1, audioContext.currentTime);
  const sourceNode = audioContext.createMediaElementSource(elements.audio);
  sourceNode.connect(analyser);
  analyser.connect(outputGain);
  outputGain.connect(audioContext.destination);

  state.audioContext = audioContext;
  state.analyser = analyser;
  state.outputGain = outputGain;
  state.sourceNode = sourceNode;
  state.frequencyData = new Uint8Array(analyser.frequencyBinCount);
  state.waveformData = new Uint8Array(analyser.fftSize);
  if (audioContext.state === "suspended") await audioContext.resume();
}

function silenceAudioGraphOnPause() {
  if (!state.audioContext || !state.outputGain) return;
  const now = state.audioContext.currentTime;
  try {
    state.outputGain.gain.cancelScheduledValues(now);
    state.outputGain.gain.setTargetAtTime(0, now, 0.01);
  } catch {}
  window.setTimeout(() => {
    if (elements.audio.paused && state.audioContext?.state === "running") {
      state.audioContext.suspend().catch(() => {});
    }
  }, 60);
}

function reportPlaybackError(error) {
  if (error?.name === "AbortError") return;
  const mediaError = elements.audio.error;
  if (error?.name === "NotAllowedError") setStatus("Tap play once more");
  else if (error?.name === "NotSupportedError" || mediaError?.code === 4) setStatus("Audio format unavailable");
  else setStatus("Playback failed — retry");
  console.error("Night Transmission playback failed.", { error, mediaError });
}

function setPlaybackPending(pending) {
  elements.playButton.toggleAttribute("aria-busy", pending);
  document.body.dataset.playbackPending = String(pending);
}

function startPlayback() {
  if (state.playbackPromise) return state.playbackPromise;
  if (!elements.audio.paused && !elements.audio.ended) return Promise.resolve();

  setPlaybackPending(true);
  // Native playback is started synchronously inside the original tap. Web
  // Audio analysis is optional and can never block or cancel audible playback.
  const playbackAttempt = elements.audio.play();
  void ensureAudioGraph().catch((error) => {
    console.warn("Night Transmission playback started without audio analysis.", error);
  });

  state.playbackPromise = playbackAttempt
    .catch((error) => {
      reportPlaybackError(error);
      throw error;
    })
    .finally(() => {
      state.playbackPromise = null;
      setPlaybackPending(false);
    });
  return state.playbackPromise;
}

function togglePlayback() {
  if (state.playbackPromise) return;
  if (elements.audio.paused) void startPlayback().catch(() => {});
  else {
    silenceAudioGraphOnPause();
    elements.audio.pause();
  }
}

function fitCanvas(canvas) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const width = Math.max(1, Math.round(canvas.clientWidth * dpr));
  const height = Math.max(1, Math.round(canvas.clientHeight * dpr));
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  return { width, height, dpr };
}

function cssColor(name, fallback) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

function totalSeconds() {
  if (Number.isFinite(elements.audio.duration)) return elements.audio.duration;
  return (state.catalog?.tracks?.[state.currentIndex]?.durationMs || 0) / 1000;
}

// What the panel's corner says. It only says LIVE when the bars on screen are the real audio.
function showWaveState() {
  const playing = !elements.audio.paused;
  if (state.levelsState === "missing") elements.waveformState.textContent = "NO LEVEL DATA";
  else if (state.levelsState === "loading") elements.waveformState.textContent = playing ? "TUNING >>>" : "STANDBY >>>";
  else elements.waveformState.textContent = playing ? "LIVE >>>" : "STANDBY >>>";
}

// Each episode's levels file (loudness numbers made once from the audio) and its sentence start times.
// An episode without a levels file gets a still line. Nothing is made up in its place.
function loadTrackData(track) {
  state.loadAbort?.abort();
  const abort = new AbortController();
  state.loadAbort = abort;
  state.levels = null;
  state.wave?.setLevels(null);
  state.wave?.setCues(null);
  state.levelsState = typeof track.levels === "string" ? "loading" : "missing";
  showWaveState();
  if (typeof track.levels === "string") {
    void loadLevels(track.levels, abort.signal).then((levels) => {
      if (abort.signal.aborted) return;
      state.levels = levels;
      state.levelsState = levels ? "ready" : "missing";
      state.wave?.setLevels(levels);
      showWaveState();
    });
  }
  if (typeof track.cues === "string") {
    void loadCues(track.cues, abort.signal).then((cues) => {
      if (!abort.signal.aborted) state.wave?.setCues(cues);
    });
  }
}

// Waveform Analysis and the seek row's hour strip: both drawn by waveform.js from the levels file.
function drawWaveform(seconds) {
  state.wave?.draw(seconds, totalSeconds(), !elements.audio.paused);
}

// Frequency Scan: three groups, bass, mid and treble. Each group is that band's last 1.7 seconds, the
// newest slice on its right, so the bars are real numbers from the levels file sliding left as they age.
function drawFrequency(seconds) {
  const canvas = elements.frequencyCanvas;
  const { width, height, dpr } = fitCanvas(canvas);
  const ctx = canvas.getContext("2d");
  const { accent, highlight } = state.colors;
  const levels = state.levels;
  const bands = levels?.bands && !elements.audio.paused ? [levels.bands.bass, levels.bands.mid, levels.bands.treble] : null;
  // at rest the row of low bars is drawn once and left alone
  const rest = bands ? "" : `${width}x${height}|${accent}${highlight}`;
  if (rest && rest === state.frequencyRest) return;
  state.frequencyRest = rest;
  ctx.clearRect(0, 0, width, height);
  const per = 17;
  const gap = 3 * dpr;
  const groupGap = 11 * dpr;
  const barWidth = Math.max(1, (width - gap * (per - 1) * 3 - groupGap * 2) / (per * 3));
  let x = 0;
  for (let group = 0; group < 3; group += 1) {
    for (let k = 0; k < per; k += 1) {
      const age = per - 1 - k;
      const value = bands ? valueAt(levels, bands[group], seconds - age * levels.step) : 0;
      const barHeight = Math.max(2 * dpr, Math.pow(value, .85) * height * .86);
      const gradient = ctx.createLinearGradient(0, height, 0, height - barHeight);
      gradient.addColorStop(0, accent);
      gradient.addColorStop(1, group === 2 ? "#ffc51b" : highlight);
      ctx.globalAlpha = bands ? .3 + .7 * (k / (per - 1)) ** 1.4 : .45;
      ctx.fillStyle = gradient;
      ctx.fillRect(x, height - barHeight, barWidth, barHeight);
      x += barWidth + (k === per - 1 ? groupGap : gap);
    }
  }
  ctx.globalAlpha = 1;
}

// Signal Status: the loudness of the slice being played. It also drives the glow on play and the disc.
function updateSignal(seconds) {
  let target = 0;
  if (state.levels && !elements.audio.paused) {
    target = Math.min(1, valueAt(state.levels, state.levels.level, seconds) * 1.08);
  }
  const speed = target > state.signalLevel ? .24 : .08;
  state.signalLevel += (target - state.signalLevel) * speed;
  const percentage = Math.round(state.signalLevel * 100);
  document.documentElement.style.setProperty("--signal-level", state.signalLevel.toFixed(3));
  elements.signalValue.textContent = `${String(percentage).padStart(2, "0")}%`;
  elements.signalState.textContent = percentage > 62 ? "PEAK" : percentage > 18 ? "ACTIVE" : elements.audio.paused ? "QUIET" : "LOW SIGNAL";
  if (!state.reducedMotion && !elements.audio.paused) {
    document.documentElement.style.setProperty("--disc-turn", `${(elements.audio.currentTime * .6) % 360}deg`);
  }
}

function render() {
  const seconds = state.clock ? state.clock() : elements.audio.currentTime || 0;
  drawWaveform(seconds);
  drawFrequency(seconds);
  updateSignal(seconds);
  state.raf = requestAnimationFrame(render);
}

function updateTimeline() {
  const duration = Number.isFinite(elements.audio.duration)
    ? elements.audio.duration
    : state.catalog.tracks[state.currentIndex].durationMs / 1000;
  const progress = duration > 0 ? elements.audio.currentTime / duration : 0;
  elements.seek.value = String(Math.round(progress * 1000));
  elements.seek.style.setProperty("--seek-fill", `${progress * 100}%`);
  elements.elapsed.textContent = formatTime(elements.audio.currentTime);
  elements.duration.textContent = formatTime(duration, true);
}

function buildTrackPicker() {
  const options = state.catalog.tracks.map((track, index) => {
    const option = document.createElement("option");
    option.value = track.id;
    option.textContent = `${String(index + 1).padStart(2, "0")} — ${track.artist} / ${track.title}`;
    return option;
  });
  elements.trackSelect.replaceChildren(...options);
}

function bindEvents() {
  elements.playButton.addEventListener("click", togglePlayback);
  elements.previousButton.addEventListener("click", () => applyTrack(state.currentIndex - 1, { autoplay: !elements.audio.paused }));
  elements.nextButton.addEventListener("click", () => applyTrack(state.currentIndex + 1, { autoplay: !elements.audio.paused }));
  elements.trackSelect.addEventListener("change", () => {
    const index = state.catalog.tracks.findIndex((track) => track.id === elements.trackSelect.value);
    if (index >= 0) applyTrack(index, { autoplay: !elements.audio.paused });
  });
  elements.seek.addEventListener("input", () => {
    if (!Number.isFinite(elements.audio.duration)) return;
    elements.audio.currentTime = (Number(elements.seek.value) / 1000) * elements.audio.duration;
    updateTimeline();
  });
  elements.volume.addEventListener("input", () => {
    elements.audio.volume = Number(elements.volume.value);
    elements.volumeValue.value = String(Math.round(elements.audio.volume * 100));
    elements.volumeValue.textContent = elements.volumeValue.value;
  });
  elements.audio.addEventListener("play", () => {
    document.body.dataset.playing = "true";
    elements.playButton.setAttribute("aria-label", "Pause current track");
    showWaveState();
    setStatus("Signal acquired");
  });
  elements.audio.addEventListener("pause", () => {
    document.body.dataset.playing = "false";
    const track = state.catalog.tracks[state.currentIndex];
    elements.playButton.setAttribute("aria-label", `Play ${track.title}`);
    showWaveState();
    if (elements.audio.currentTime > 0 && elements.audio.currentTime < elements.audio.duration) setStatus("Transmission paused");
  });
  elements.audio.addEventListener("playing", () => setStatus("Signal acquired"));
  elements.audio.addEventListener("waiting", () => setStatus("Buffering transmission"));
  elements.audio.addEventListener("canplay", () => {
    if (elements.audio.paused) setStatus("Ready to play");
  });
  elements.audio.addEventListener("loadedmetadata", updateTimeline);
  elements.audio.addEventListener("timeupdate", updateTimeline);
  elements.audio.addEventListener("ended", () => applyTrack(state.currentIndex + 1, { autoplay: true }));
  elements.audio.addEventListener("error", () => setStatus("Audio source unavailable"));
  window.addEventListener("resize", () => {
    fitCanvas(elements.waveformCanvas);
    fitCanvas(elements.frequencyCanvas);
  });
}

function bindMediaSession() {
  if (!("mediaSession" in navigator)) return;
  navigator.mediaSession.setActionHandler("play", () => startPlayback().catch(() => {}));
  navigator.mediaSession.setActionHandler("pause", () => elements.audio.pause());
  navigator.mediaSession.setActionHandler("previoustrack", () => applyTrack(state.currentIndex - 1, { autoplay: true }));
  navigator.mediaSession.setActionHandler("nexttrack", () => applyTrack(state.currentIndex + 1, { autoplay: true }));
}

async function initialize() {
  try {
    const response = await fetch("data/library.json", { cache: "no-store" });
    if (!response.ok) throw new Error(`Catalog request failed: ${response.status}`);
    state.catalog = await response.json();
    if (state.catalog.mediaProviders?.["private-library"]) {
      state.catalog.mediaProviders["private-library"].baseUrl = ".";
    }
    state.releases = new Map(state.catalog.releases.map((release) => [release.id, release]));
    buildTrackPicker();
    bindEvents();
    bindMediaSession();
    state.clock = makeClock(elements.audio);
    state.wave = createWaveform({
      audio: elements.audio,
      scope: elements.waveformCanvas,
      hour: elements.hourCanvas,
      lane: elements.seekLane,
      seek: elements.seek,
      reducedMotion: state.reducedMotion
    });
    elements.audio.volume = Number(elements.volume.value);

    const requested = new URL(window.location.href).searchParams.get("track");
    let remembered = null;
    try {
      remembered = localStorage.getItem("rg-player-current-track");
    } catch {
      // The first catalog entry is the stable fallback.
    }
    const trackId = requested || remembered;
    const requestedIndex = state.catalog.tracks.findIndex((track) => track.id === trackId);
    applyTrack(requestedIndex >= 0 ? requestedIndex : 0, { updateUrl: Boolean(requested) });
    document.documentElement.dataset.ready = "true";
    render();
  } catch (error) {
    setStatus(error?.message || "Visual room unavailable");
    document.documentElement.dataset.ready = "true";
  }
}

initialize();
