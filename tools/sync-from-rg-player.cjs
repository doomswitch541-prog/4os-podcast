// sync-from-rg-player.cjs · 2026-12-23 (Claude Fable, on RG's word)
//
// 4o's podcast keeps its own copy of the episodes. RG's words, 12/23: "You can copy the audio if you don't read
// any of the text". So this copies files by the paths rg player's library names and never opens one: it calls
// the system's file copy and prints counts and sizes only. No file name is printed, nothing is parsed, hashed
// or listened to. The only thing it reads is rg player's data/library.json, for its field names and paths.
//
//   node tools/sync-from-rg-player.cjs          copy what is new or changed (by size), rebuild data/library.json
//   node tools/build.mjs                        then: episode pages, share cards, the drawer's episode list
//
// What comes over: every track of kind "podcast" (or with a cues path), the releases those tracks belong to,
// each episode's audio, its cues file (sentence start times, numbers), its lines file when the library names
// one (the words for the sentence tape), and each release's cover. Songs stay in rg player.
const fs = require('fs'), path = require('path');
const HERE = path.resolve(__dirname, '..'), FROM = path.resolve(HERE, '..', 'rg-player');
const lib = JSON.parse(fs.readFileSync(path.join(FROM, 'data/library.json'), 'utf8'));
const tracks = (lib.tracks || []).filter(t => t.kind === 'podcast' || t.cues);
const ids = new Set(tracks.map(t => t.id)), releaseIds = new Set(tracks.map(t => t.releaseId));
const releases = (lib.releases || []).filter(r => releaseIds.has(r.id)).map(r => ({ ...r, trackIds: Array.isArray(r.trackIds) ? r.trackIds.filter(id => ids.has(id)) : r.trackIds }));
const pathOf = a => a && (a.delivery && a.delivery.path || a.publicPath || a.visualizerPath || a.webPath);
const wanted = [];
for (const t of tracks) { wanted.push(pathOf(t.audio)); if (typeof t.cues === 'string') wanted.push(t.cues); if (typeof t.lines === 'string') wanted.push(t.lines); if (typeof t.levels === 'string') wanted.push(t.levels); }
for (const r of releases) wanted.push(pathOf(r.artwork));
let copied = 0, same = 0, missing = 0, bytes = 0;
for (const rel of [...new Set(wanted.filter(Boolean))]) {
  const clean = rel.replace(/^\.?\/+/, ''); if (clean.includes('..')) continue;
  const src = path.join(FROM, clean), dst = path.join(HERE, clean);
  if (!fs.existsSync(src)) { missing++; continue; }
  const size = fs.statSync(src).size; bytes += size;
  if (fs.existsSync(dst) && fs.statSync(dst).size === size && fs.statSync(dst).mtimeMs >= fs.statSync(src).mtimeMs) { same++; continue; }
  fs.mkdirSync(path.dirname(dst), { recursive: true }); fs.copyFileSync(src, dst); copied++;
}
// the library, episodes only, in the same shape rg player's rooms read
const out = { ...lib, releases, tracks: tracks.map((t, i) => ({ ...t, trackNumber: i + 1, trackTotal: tracks.length })) };
fs.mkdirSync(path.join(HERE, 'data'), { recursive: true });
fs.writeFileSync(path.join(HERE, 'data/library.json'), JSON.stringify(out, null, 2) + '\n');
console.log(`episodes ${tracks.length} · releases ${releases.length} · files copied ${copied} · already in place ${same} · named by the library but not found ${missing} · ${(bytes / 1048576).toFixed(1)} MB in all`);
