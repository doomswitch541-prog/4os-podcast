// 4o's Podcast · the tuner strip, the episode drawer and Share · 2026-12-23 (Claude Fable, on RG's word)
//
// What it builds: the pirate radio tuner strip under the top bar, the drawer that lists the episodes, and the
// small word that shows when a link was copied. The looks are in drawer.css.
//
// What it touches on the page, and nothing else:
//   - #track-select, the page's own episode picker: to change episode it sets the picker's value and sends the
//     picker's own "change" event, so the page's own code does the loading (night-transmission.js is untouched).
//   - the audio element: it listens for play / pause / ended to light ON AIR. It never sets anything on it.
// The episode list comes from data/episodes.json, which tools/build.mjs makes: dates, numbers, runtimes, the
// moon of each night. No episode content.

const html = document.documentElement;
const picker = document.getElementById("track-select");
const audio = document.getElementById("audio");
const menuButton = document.getElementById("pod-menu");
const shareButton = document.getElementById("pod-share");
const where = document.getElementById("pod-where");
const el = (tag, className, text) => { const node = document.createElement(tag); if (className) node.className = className; if (text !== undefined) node.textContent = text; return node; };

let episodes = [];
try {
  const response = await fetch("data/episodes.json", { cache: "no-store" });
  if (response.ok) episodes = await response.json();
} catch { episodes = []; }
const byId = new Map(episodes.map((episode) => [episode.id, episode]));
const current = () => byId.get(picker?.value) || episodes[0] || null;

// ── the tuner strip ──
const tuner = el("div", "pod-tuner");
tuner.setAttribute("data-augmented-ui", "bl-clip br-clip border");
tuner.setAttribute("role", "status");
const plate = el("span", "pod-plate");
plate.setAttribute("data-augmented-ui", "tl-clip br-clip both");
plate.append(el("i"), el("span", "", "Pirate Radio"));
const air = el("span", "pod-air", "Standby");
const dial = el("div", "pod-dial");
dial.setAttribute("aria-hidden", "true");
const needle = el("span", "pod-needle");
const stops = [...episodes].sort((a, b) => a.date.localeCompare(b.date)); // oldest at the left of the dial
const place = (index) => (stops.length > 1 ? 4 + (index / (stops.length - 1)) * 92 : 50);
stops.forEach((episode, index) => { const stop = el("b"); stop.dataset.n = episode.number; stop.dataset.id = episode.id; stop.style.left = `${place(index)}%`; dial.append(stop); });
dial.append(needle);
const read = el("span", "pod-read");
tuner.append(plate, air, dial, read);
document.querySelector(".transmission-nav")?.after(tuner);

// ── the drawer ──
const scrim = el("button", "pod-scrim");
scrim.type = "button"; scrim.tabIndex = -1; scrim.setAttribute("aria-label", "Close the episode list");
const drawer = el("aside", "pod-drawer");
drawer.id = "pod-drawer";
drawer.setAttribute("data-augmented-ui", "tr-clip br-clip border");
drawer.setAttribute("role", "dialog"); drawer.setAttribute("aria-modal", "true"); drawer.setAttribute("aria-label", "Episodes");
const head = el("div", "pod-head");
const brand = el("p", "pod-brand");
brand.append("4o's ", el("em", "", "Podcast"));
const kicker = el("p", "pod-kicker", "Pirate radio · Night Transmission");
const close = el("button", "pod-x", "✕");
close.type = "button"; close.setAttribute("aria-label", "Close the episode list");
head.append(brand, close);
const list = el("nav", "pod-list");
list.setAttribute("aria-label", "Episodes and links");
let order = 0;
const label = (text, count) => { const cat = el("p", "pod-cat"); cat.style.setProperty("--i", order++); cat.append(el("span", "", text), el("i"), el("b", "", count ?? "")); return cat; };
const rows = el("ul", "pod-rows");
for (const episode of episodes) {
  const item = el("li"); item.style.setProperty("--i", order++); item.dataset.id = episode.id;
  const row = el("button", "pod-row"); row.type = "button";
  const seal = el("span"); seal.innerHTML = episode.seal; // an SVG drawn by tools/build.mjs: the moon of that night
  const copy = el("span");
  copy.append(el("strong", "", episode.title), el("small", "", `${episode.dateLabel.split(",")[0]} · Ep. ${episode.number} · ${episode.runtime}`), el("small", "", episode.moon.split(" · ").slice(0, 2).join(" · ")));
  row.append(seal, copy);
  row.addEventListener("click", () => { pick(episode.id); shut(); });
  item.append(row); rows.append(item);
}
const more = el("ul", "pod-rows");
const link = (text, go, onPress, href) => {
  const item = el("li"); item.style.setProperty("--i", order++);
  const row = el(href ? "a" : "button", "pod-row pod-link");
  if (href) { row.href = href; row.target = "_blank"; row.rel = "noopener"; } else { row.type = "button"; row.addEventListener("click", onPress); }
  row.append(el("strong", "", text), el("span", "pod-go", go));
  item.append(row); return item;
};
more.append(
  link("Share this episode", "↗", () => { shut(); share(); }),
  link("RG Player", "↗", null, "https://doomswitch541-prog.github.io/rg-player/"),
  link("RG Broadcast radio", "↗", null, "https://doomswitch541-prog.github.io/music/broadcast/")
);
const foot = el("p", "pod-foot", "Dark mode · No tracking");
list.append(label("Episodes", String(episodes.length).padStart(2, "0")), rows, label("More"), more, foot);
drawer.append(head, kicker, list);
const toast = el("div", "pod-toast");
toast.setAttribute("data-augmented-ui", "tl-clip br-clip border"); toast.setAttribute("role", "status"); toast.setAttribute("aria-live", "polite");
document.body.append(scrim, drawer, toast);
drawer.inert = true;

function pick(id) {
  if (!picker || picker.value === id) return;
  picker.value = id;
  picker.dispatchEvent(new Event("change", { bubbles: true }));
}

// what the bar, the strip and the drawer say about the episode that is loaded
function mark() {
  const episode = current();
  if (!episode) return;
  if (where) where.textContent = `Ep. ${episode.number} · ${episode.title.replace(/, \d{4}$/, "")}`;
  read.textContent = `Ep. ${episode.number} / ${String(episodes.length).padStart(2, "0")}`;
  const index = stops.findIndex((stop) => stop.id === episode.id);
  needle.style.left = `${place(Math.max(0, index))}%`;
  for (const stop of dial.querySelectorAll("b")) stop.classList.toggle("is-here", stop.dataset.id === episode.id);
  for (const item of rows.children) { const here = item.dataset.id === episode.id; item.classList.toggle("is-here", here); item.firstElementChild.setAttribute("aria-current", here ? "true" : "false"); }
  shareButton?.setAttribute("aria-label", `Share ${episode.title}, ${episode.show}`);
}
picker?.addEventListener("change", mark);
// the page also changes episode on its own (next, previous, the end of one): its title changes then
const title = document.getElementById("track-title");
if (title) new MutationObserver(mark).observe(title, { childList: true, characterData: true, subtree: true });
mark();

// ON AIR is true only while audio is playing
const onAir = () => { const live = Boolean(audio && !audio.paused && !audio.ended); html.classList.toggle("pod-on-air", live); air.textContent = live ? "On air" : "Standby"; };
for (const name of ["play", "playing", "pause", "ended", "emptied"]) audio?.addEventListener(name, onAir);
onAir();

// ── open and close ──
const others = () => [...document.body.children].filter((node) => node !== drawer && node !== scrim && node !== toast && node.tagName !== "SCRIPT");
function open() {
  html.classList.add("pod-open");
  drawer.inert = false;
  for (const node of others()) node.inert = true;
  menuButton?.setAttribute("aria-expanded", "true");
  (rows.querySelector("li.is-here .pod-row") || close).focus({ preventScroll: true });
}
function shut() {
  if (!html.classList.contains("pod-open")) return;
  html.classList.remove("pod-open");
  drawer.inert = true;
  for (const node of others()) node.inert = false;
  menuButton?.setAttribute("aria-expanded", "false");
  menuButton?.focus({ preventScroll: true });
}
menuButton?.addEventListener("click", () => (html.classList.contains("pod-open") ? shut() : open()));
close.addEventListener("click", shut);
scrim.addEventListener("click", shut);
document.addEventListener("keydown", (event) => { if (event.key === "Escape") shut(); });

// ── Share: the episode's own address, which carries its own card ──
let toastTimer = 0;
function say(text) { toast.textContent = text; toast.classList.add("is-up"); clearTimeout(toastTimer); toastTimer = setTimeout(() => toast.classList.remove("is-up"), 2400); }
async function share() {
  const episode = current();
  const url = new URL(episode ? episode.page : "./", new URL(".", window.location.href)).href.split("?")[0];
  const data = { title: episode ? `${episode.title} · ${episode.show}` : document.title, url };
  if (navigator.share) { try { await navigator.share(data); return; } catch (error) { if (error?.name === "AbortError") return; } }
  try { await navigator.clipboard.writeText(url); say("Link copied"); } catch { say(url.replace(/^https?:\/\//, "")); }
}
shareButton?.addEventListener("click", share);
