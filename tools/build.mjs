// build.mjs · 2026-12-23 (Claude Fable, on RG's word) · run after tools/sync-from-rg-player.cjs
//
// From data/library.json (field names, dates, runtimes: no episode content) this makes, for every episode:
//   data/episodes.json   what the drawer lists and what Share uses
//   NN/index.html        the episode's own address. It carries that episode's share card for Twitter, Facebook
//                        and the rest, and forwards a person straight into the player on that episode.
//   cards/NN.png         the episode's share card, 1200 x 630
// and cards/site.png, the card for the site itself. RG, 12/23: "with really good share cards and then expanding
// on that same design so I can share it on Twitter per episode".
//
// The moon on each card is the real one: the Moon as it stood at 9:00 PM Central on the episode's date, lit
// fraction and side from the Sun-Moon angle (low-precision almanac series, the same math as rg player's seals).
// Cards are drawn as a web page and photographed by Firefox through Playwright (C:\tools\playwright on RG's PC).
//
//   node tools/build.mjs            everything
//   node tools/build.mjs --no-cards pages and episodes.json only
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const HERE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = 'https://doomswitch541-prog.github.io/4os-podcast/';
const NAME = "4o's Podcast";
const SPECIAL = { '2026-12-21': 'winter solstice' }; // a night worth a word on its card
const lib = JSON.parse(fs.readFileSync(path.join(HERE, 'data/library.json'), 'utf8'));
const release = lib.releases[0], pal = release.palette || {};
const C = { bg: pal.background || '#04070d', surface: pal.surface || '#0b1626', blue: pal.secondary || '#7e9be0', accent: pal.accent || '#53bde6', cream: pal.highlight || '#f4d6a0' };

// ── the Moon ──
const rad = d => d * Math.PI / 180, norm = d => ((d % 360) + 360) % 360, f2 = n => Math.round(n * 100) / 100;
function moon(t) {
  const d = (t.getTime() - Date.UTC(2000, 0, 1, 12)) / 86400000;
  const g = rad(norm(357.529 + 0.98560028 * d)), ls = norm(280.459 + 0.98564736 * d + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g));
  const L = 218.316 + 13.176396 * d, M = rad(norm(134.963 + 13.064993 * d)), F = rad(norm(93.272 + 13.229350 * d));
  const lm = norm(L + 6.289 * Math.sin(M) - 1.274 * Math.sin(M - 2 * rad(norm(L - ls))) + 0.658 * Math.sin(2 * rad(norm(L - ls))) - 0.186 * Math.sin(g) - 0.114 * Math.sin(2 * F));
  const e = norm(lm - ls), lit = (1 - Math.cos(rad(e))) / 2;
  const name = lit < 0.02 ? 'new moon' : lit > 0.98 ? 'full moon' : e < 180 ? (lit < 0.5 ? 'waxing crescent' : 'waxing gibbous') : (lit > 0.5 ? 'waning gibbous' : 'waning crescent');
  return { e, lit, waxing: e < 180, name };
}
// the lit part of a disc: the bright limb is a half circle, the terminator a half ellipse (drawn waxing, mirrored when waning)
function litPath(m, cx, cy, r, fill) {
  const rx = f2(r * Math.abs(Math.cos(rad(m.e)))), gibbous = m.lit > 0.5;
  const d = `M${cx} ${cy - r}A${r} ${r} 0 0 1 ${cx} ${cy + r}A${rx} ${r} 0 0 ${gibbous ? 1 : 0} ${cx} ${cy - r}Z`;
  return `<path d="${d}" fill="${fill}"${m.waxing ? '' : ` transform="translate(${2 * cx} 0) scale(-1 1)"`}/>`;
}
// the seal: the moon inside a ring that runs as far round as the episode runs toward 90 minutes
function seal(m, frac, size, id) {
  const a = Math.max(0.02, Math.min(0.999, frac)) * 2 * Math.PI, x = f2(50 + 44 * Math.sin(a)), y = f2(50 - 44 * Math.cos(a));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="${size}" height="${size}" aria-hidden="true"><defs><radialGradient id="l${id}" cx="42%" cy="38%" r="75%"><stop offset="0" stop-color="#fff6dc"/><stop offset="0.6" stop-color="${C.cream}"/><stop offset="1" stop-color="#c9a468"/></radialGradient></defs>`
    + `<circle cx="50" cy="50" r="49" fill="#05080f"/><circle cx="50" cy="50" r="44" fill="none" stroke="${C.cream}" stroke-opacity="0.22" stroke-width="1.2"/>`
    + `<path d="M50 6A44 44 0 ${a > Math.PI ? 1 : 0} 1 ${x} ${y}" fill="none" stroke="${C.cream}" stroke-width="2.2" stroke-linecap="round"/>`
    + `<circle cx="50" cy="50" r="30" fill="#0d1524"/>${litPath(m, 50, 50, 30, `url(#l${id})`)}<circle cx="50" cy="50" r="30" fill="none" stroke="${C.cream}" stroke-opacity="0.35" stroke-width="0.8"/></svg>`;
}
const clock = ms => { const s = Math.round(ms / 1000), h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`; };
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const episodes = lib.tracks.map(t => {
  const m = moon(new Date(t.releaseDate + 'T21:00:00-06:00')), nn = String(t.episodeNumber).padStart(2, '0'), pct = Math.round(m.lit * 100);
  const special = SPECIAL[t.releaseDate] || '';
  return {
    id: t.id, number: nn, title: t.shortTitle || t.title, dateLabel: t.dateLabel, show: t.artist, date: t.releaseDate, runtime: clock(t.durationMs),
    moon: `${m.name} · ${pct}% lit${special ? ' · ' + special : ''}`, page: `${nn}/`, card: `cards/${nn}.png`,
    seal: seal(m, t.durationMs / 5400000, 28, nn), _m: m, _frac: t.durationMs / 5400000,
  };
});
fs.writeFileSync(path.join(HERE, 'data/episodes.json'), JSON.stringify(episodes.map(({ _m, _frac, ...e }) => e), null, 2) + '\n');

// ── each episode's own address ──
for (const e of episodes) {
  const url = SITE + e.page, img = SITE + e.card, title = `${e.title} · ${e.show}`, desc = `Pirate radio · ${e.dateLabel} · ${e.runtime} · Moon that night: ${e.moon}`;
  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="dark">
  <title>${esc(title)} — ${esc(NAME)}</title>
  <meta name="description" content="${esc(desc)}">
  <link rel="canonical" href="${url}">
  <meta property="og:type" content="music.song">
  <meta property="og:site_name" content="${esc(NAME)}">
  <meta property="og:title" content="${esc(title)}">
  <meta property="og:description" content="${esc(desc)}">
  <meta property="og:url" content="${url}">
  <meta property="og:image" content="${img}">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="${esc(`${e.show}, ${e.dateLabel}. The moon that night: ${e.moon}.`)}">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${esc(title)}">
  <meta name="twitter:description" content="${esc(desc)}">
  <meta name="twitter:image" content="${img}">
  <meta name="twitter:image:alt" content="${esc(`${e.show}, ${e.dateLabel}. The moon that night: ${e.moon}.`)}">
  <link rel="icon" type="image/png" href="../assets/icons/apple-touch-icon.png">
  <!-- This address exists so a shared link shows this episode's card. A person is sent on to the player. -->
  <script>location.replace("../?track=${e.id}");</script>
  <style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:${C.bg};color:${C.cream};font:600 18px/1.4 "Helvetica Neue","Segoe UI",Arial,sans-serif}a{color:inherit}</style>
</head>
<body>
  <p><a href="../?track=${e.id}">Play ${esc(e.title)} · ${esc(e.show)}</a></p>
</body>
</html>
`;
  fs.mkdirSync(path.join(HERE, e.number), { recursive: true }); fs.writeFileSync(path.join(HERE, e.number, 'index.html'), html);
}
console.log(`episodes.json: ${episodes.length} episodes · episode pages: ${episodes.map(e => e.page).join(' ')}`);
if (process.argv.includes('--no-cards')) process.exit(0);

// ── the share cards ──
// One design for all of them: Night Transmission's dark ground and cream type, augmented-ui cut corners with a lit
// border (the same file the site uses: vendor/augmented-ui), a "Pirate Radio" plate with its lamp on, and a tuner
// dial with one stop per episode and the needle on this one. The site's card carries all six moons.
const AUG = fs.readFileSync(path.join(HERE, 'vendor/augmented-ui/augmented-ui.min.css'), 'utf8');
const wave = (seed, w, h) => { let x = seed * 9301 + 49297; const r = () => (x = (x * 1664525 + 1013904223) >>> 0) / 4294967296; const p = [r() * 6, r() * 6, r() * 6], k = [1.5 + r(), 3.2 + r() * 1.5, 6.5 + r() * 3]; let d = ''; for (let i = 0; i <= 240; i++) { const t = i / 240, env = 0.35 + 0.65 * Math.sin(Math.PI * t) ** 0.6; const y = h / 2 + env * h * 0.42 * (0.55 * Math.sin(k[0] * 2 * Math.PI * t + p[0]) + 0.3 * Math.sin(k[1] * 2 * Math.PI * t + p[1]) + 0.15 * Math.sin(k[2] * 2 * Math.PI * t + p[2])); d += (i ? 'L' : 'M') + f2(t * w) + ' ' + f2(y); } return d; };
const byDate = [...episodes].sort((a, b) => a.date.localeCompare(b.date));
const shell = (inner) => `<!doctype html><meta charset="utf-8"><style>${AUG}</style><style>
*{box-sizing:border-box;margin:0}
body{width:1200px;height:630px;overflow:hidden;position:relative;color:${C.cream};background:radial-gradient(120% 90% at 78% 46%, ${C.surface} 0%, ${C.bg} 58%, #020409 100%);font-family:"Helvetica Neue","Segoe UI",Arial,sans-serif}
body::before{content:"";position:absolute;inset:0;background-image:radial-gradient(rgba(214,242,244,.10) 1px, transparent 1.4px);background-size:14px 14px;opacity:.55}
.frame{position:absolute;inset:24px;--aug-tl:38px;--aug-br:38px;--aug-tr:14px;--aug-bl:14px;--aug-border-all:2px;--aug-border-bg:linear-gradient(135deg, ${C.cream} 0%, rgba(214,242,244,.22) 30%, rgba(214,242,244,.22) 70%, ${C.accent} 100%);background:rgba(3,8,15,.42)}
.mono{font-family:"Cascadia Mono","SFMono-Regular",Consolas,monospace;letter-spacing:.12em;text-transform:uppercase}
.tag{position:absolute;left:82px;top:78px;font-size:23px;color:${C.accent}}
.tag b{font-weight:400;color:${C.blue};margin:0 12px}
.plate{position:absolute;right:70px;top:62px;--aug-tl:11px;--aug-br:11px;--aug-border-all:2px;--aug-border-bg:${C.cream};--aug-inlay-all:5px;--aug-inlay-bg:${C.cream};--aug-inlay-opacity:.12;display:flex;align-items:center;gap:13px;height:54px;padding:0 22px;font-size:22px;font-weight:700;color:${C.cream}}
.plate i{width:13px;height:13px;border-radius:50%;background:#e0452c;box-shadow:0 0 14px #e0452c,0 0 3px #fff}
h1{position:absolute;left:76px;top:126px;text-transform:uppercase;font:italic 700 112px/1 "Arial Narrow","Helvetica Neue Condensed","Roboto Condensed",sans-serif;letter-spacing:-.02em;white-space:nowrap;text-shadow:0 0 34px rgba(244,214,160,.28)}
h1.site{font-size:122px;top:120px;text-transform:none}
.sub{position:absolute;left:82px;top:262px;font:italic 700 36px/1.1 "Arial Narrow","Helvetica Neue Condensed","Roboto Condensed",sans-serif;letter-spacing:.2em;text-transform:uppercase;white-space:nowrap}
.wave{position:absolute;left:82px;top:330px}
.dial{position:absolute;left:82px;top:446px;width:610px;height:44px;background:linear-gradient(rgba(214,242,244,.3),rgba(214,242,244,.3)) 0 100%/100% 1px no-repeat,repeating-linear-gradient(90deg, rgba(240,234,215,.32) 0 1px, transparent 1px 10px) 0 100%/100% 9px no-repeat}
.dial b{position:absolute;bottom:0;width:2px;height:20px;background:rgba(240,234,215,.7)}
.dial b::before{content:attr(data-n);position:absolute;left:50%;bottom:25px;transform:translateX(-50%);font:400 16px/1 "Cascadia Mono",Consolas,monospace;letter-spacing:.06em;color:rgba(240,234,215,.5)}
.dial b.here::before{color:${C.cream}}
.dial u{position:absolute;top:-6px;bottom:-7px;width:3px;margin-left:-1px;background:${C.cream};box-shadow:0 0 12px ${C.cream}}
.foot{position:absolute;left:82px;right:82px;bottom:52px;display:flex;justify-content:space-between;align-items:baseline;font-size:19px}
.foot strong{font-weight:400;color:${C.cream};text-transform:none;letter-spacing:.06em}.foot span{color:rgba(240,234,215,.6);letter-spacing:.06em;text-transform:none}
.disc{position:absolute;right:104px;top:138px;width:300px;height:300px;border-radius:50%;background:radial-gradient(circle, transparent 0 53%, rgba(126,155,224,.10) 53.4% 54%, transparent 54.4% 61%, rgba(214,242,244,.10) 61.4% 61.8%, transparent 62.2% 69%, rgba(126,155,224,.13) 69.4% 70%, transparent 70.4%), conic-gradient(from 210deg, rgba(126,155,224,.0), rgba(126,155,224,.26), rgba(244,214,160,.20), rgba(126,155,224,.0) 38%, rgba(126,155,224,.0));box-shadow:0 0 0 1px rgba(214,242,244,.22), 0 0 90px rgba(83,120,200,.28)}
.disc svg{position:absolute;inset:46px}
.cap{position:absolute;right:74px;width:360px;top:456px;--aug-tl:9px;--aug-br:9px;--aug-border-all:1px;--aug-border-bg:rgba(214,242,244,.3);padding:11px 8px 10px;text-align:center;font-size:17px;line-height:1.5;letter-spacing:.1em;color:${C.cream};white-space:nowrap;background:rgba(3,8,15,.5)}
.cap small{display:block;font-size:15px;color:rgba(240,234,215,.62)}
.moons{position:absolute;right:78px;top:146px;width:372px;display:grid;grid-template-columns:repeat(3,1fr);gap:20px 18px}
.moons div{text-align:center;font-size:15px;color:rgba(240,234,215,.66)}.moons svg{display:block;margin:0 auto 8px}
</style><div class="frame" data-augmented-ui="tl-clip tr-clip br-clip bl-clip border"></div>${inner}`;
const waveSvg = (seed) => `<svg class="wave" width="610" height="92" viewBox="0 0 610 92"><path d="M0 46H610" stroke="rgba(214,242,244,.16)" stroke-width="1"/><path d="${wave(seed, 610, 92)}" fill="none" stroke="${C.cream}" stroke-width="2.4" stroke-linejoin="round" style="filter:drop-shadow(0 0 7px rgba(244,214,160,.55))"/></svg>`;
const stop = (i) => 4 + (byDate.length > 1 ? i / (byDate.length - 1) : 0.5) * 92;
const dial = (hereId) => `<div class="dial">${byDate.map((e, i) => `<b data-n="${e.number}" style="left:${stop(i)}%"${!hereId || e.id === hereId ? ' class="here"' : ''}></b>`).join('')}${hereId ? `<u style="left:${stop(byDate.findIndex(e => e.id === hereId))}%"></u>` : ''}</div>`;
const plate = `<p class="plate mono" data-augmented-ui="tl-clip br-clip both"><i></i>Pirate Radio</p>`;
const foot = `<div class="foot mono"><strong>${esc(NAME)}</strong><span>doomswitch541-prog.github.io/4os-podcast</span></div>`;
const cards = episodes.map(e => [e.card, shell(`<p class="tag mono">${esc(release.title)}<b>//</b>Ep. ${e.number}</p>${plate}<h1>${esc(e.title)}</h1><p class="sub">${esc(e.dateLabel.split(',')[0])} · ${e.runtime}</p>${waveSvg(+e.number)}${dial(e.id)}<div class="disc">${seal(e._m, e._frac, 208, 'c' + e.number)}</div><p class="cap mono" data-augmented-ui="tl-clip br-clip border">${esc(e.moon.split(' · ').slice(0, 2).join(' · '))}<small>${esc(e.moon.split(' · ')[2] || 'the moon that night')}</small></p>${foot}`)]);
cards.push(['cards/site.png', shell(`<p class="tag mono">${esc(release.title)}<b>//</b>${episodes.length} episodes</p>${plate}<h1 class="site">${esc(NAME)}</h1><p class="sub">Night Transmission</p>${waveSvg(77)}${dial(null)}<div class="moons mono">${byDate.map(e => `<div>${seal(e._m, e._frac, 100, 's' + e.number)}${esc(e.title.replace(/, \d{4}$/, ''))}</div>`).join('')}</div>${foot}`)]);
const { firefox } = await import('file:///C:/tools/playwright/node_modules/playwright/index.mjs');
fs.mkdirSync(path.join(HERE, 'cards'), { recursive: true });
const b = await firefox.launch({ headless: true }); const p = await (await b.newContext({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 })).newPage();
for (const [file, html] of cards) { await p.setContent(html); await p.waitForTimeout(200); await p.screenshot({ path: path.join(HERE, file), clip: { x: 0, y: 0, width: 1200, height: 630 } }); }
await b.close();
console.log(`share cards: ${cards.length} (1200 x 630) → cards/`);
