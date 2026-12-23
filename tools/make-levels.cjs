// make-levels.cjs · 2026-12-23 (Claude Fable)
//
// Makes each episode's levels file: how loud the audio is in every tenth of a second, as whole numbers 0 to
// 255. The page's waveform, frequency scan and signal level are drawn from it (levels.js, waveform.js).
//
// What it does with the audio: ffmpeg decodes it to plain samples and this script adds them up, slice by
// slice. That is all. It keeps loudness numbers only. No words come out of it, nothing is transcribed, no
// samples are saved, and it prints counts and sizes only, never a file name.
//
//   node tools/make-levels.cjs            make the file for every episode that does not have one yet
//   node tools/make-levels.cjs --all      make them all again
//   node tools/make-levels.cjs --file <audio> --out <json>     one file, by hand (used for the known-answer check)
//
// It also writes each file's path into this site's data/library.json as the episode's "levels" field, which
// is what tells the page there is one to load. tools/sync-from-rg-player.cjs keeps that field when it
// rebuilds the library. Needs ffmpeg on the PATH.
//
// The file (one JSON object):
//   step     0.1, the seconds each number covers
//   level    RMS loudness of each slice           peak    the loudest instant inside each slice
//   bass     RMS below 250 Hz    mid   RMS from 250 to 2,500 Hz    treble   RMS above 2,500 Hz
// Each list is scaled on its own: its 99th-percentile value becomes 230, everything is cut off at 255,
// silence is 0. Same shape as the 12/22 note in rg player's docs, with "peak" added.
const fs = require('fs'), path = require('path'), { spawn } = require('child_process');
const HERE = path.resolve(__dirname, '..');
const STEP = 0.1, RATE = 16000, PER = Math.round(RATE * STEP), CH = 4;
const FILTER = '[0:a:0]aresample=' + RATE + ',aformat=sample_fmts=flt:channel_layouts=mono,asplit=4[a][b][c][d];' +
  '[b]lowpass=f=250[lo];[c]highpass=f=250,lowpass=f=2500[mi];[d]highpass=f=2500[hi];[a][lo][mi][hi]amerge=inputs=4[out]';

function measure(file) {
  return new Promise((resolve, reject) => {
    const ff = spawn('ffmpeg', ['-v', 'error', '-nostdin', '-i', file, '-vn', '-filter_complex', FILTER, '-map', '[out]', '-f', 'f32le', '-'], { stdio: ['ignore', 'pipe', 'pipe'] });
    const lists = [[], [], [], [], []];                    // level, bass, mid, treble, peak
    const sums = [0, 0, 0, 0]; let top = 0, filled = 0, left = Buffer.alloc(0), trouble = '';
    const close = () => { for (let c = 0; c < CH; c++) { lists[c].push(Math.sqrt(sums[c] / filled)); sums[c] = 0; } lists[4].push(top); top = 0; filled = 0; };
    ff.stdout.on('data', chunk => {
      const buf = left.length ? Buffer.concat([left, chunk]) : chunk;
      const frames = Math.floor(buf.length / (CH * 4));
      for (let f = 0, o = 0; f < frames; f++, o += CH * 4) {
        const a = buf.readFloatLE(o); sums[0] += a * a; const mag = a < 0 ? -a : a; if (mag > top) top = mag;
        for (let c = 1; c < CH; c++) { const v = buf.readFloatLE(o + c * 4); sums[c] += v * v; }
        if (++filled === PER) close();
      }
      left = buf.subarray(frames * CH * 4);
    });
    ff.stderr.on('data', d => { trouble += d; });
    ff.on('error', reject);
    ff.on('close', code => {
      if (code !== 0) return reject(new Error('ffmpeg stopped with code ' + code + (trouble ? ': ' + trouble.trim().split('\n').pop() : '')));
      if (filled > 0) close();
      resolve(lists);
    });
  });
}

function scale(list) {
  const sorted = Float64Array.from(list).sort();
  const top = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.99))];
  if (!(top > 0)) return list.map(() => 0);
  return list.map(v => Math.max(0, Math.min(255, Math.round((v / top) * 230))));
}

async function make(audioFile, outFile) {
  const [level, bass, mid, treble, peak] = await measure(audioFile);
  if (level.length < 2) throw new Error('no audio came out');
  const body = JSON.stringify({ version: 1, step: STEP, level: scale(level), peak: scale(peak), bass: scale(bass), mid: scale(mid), treble: scale(treble) });
  fs.writeFileSync(outFile, body + '\n');
  return { slices: level.length, bytes: Buffer.byteLength(body) + 1 };
}

const pathOf = a => a && (a.delivery && a.delivery.path || a.publicPath || a.visualizerPath || a.webPath);
const levelsPathFor = t => typeof t.cues === 'string' && /-cues\.json$/.test(t.cues) ? t.cues.replace(/-cues\.json$/, '-levels.json') : String(pathOf(t.audio) || '').replace(/\.[a-z0-9]+$/i, '-levels.json');
module.exports = { levelsPathFor };

if (require.main === module) (async () => {
  const args = process.argv.slice(2), at = name => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
  if (at('--file')) {
    const r = await make(path.resolve(at('--file')), path.resolve(at('--out') || 'levels.json'));
    return console.log(`1 file · ${r.slices} slices · ${(r.bytes / 1024).toFixed(0)} KB`);
  }
  const libFile = path.join(HERE, 'data/library.json'), lib = JSON.parse(fs.readFileSync(libFile, 'utf8'));
  const tracks = (lib.tracks || []).filter(t => t.kind === 'podcast' || t.cues);
  let made = 0, kept = 0, failed = 0, n = 0;
  for (const t of tracks) {
    n++;
    const audio = pathOf(t.audio), rel = levelsPathFor(t);
    if (!audio || !rel || rel.includes('..')) { failed++; continue; }
    const out = path.join(HERE, rel);
    if (fs.existsSync(out) && !args.includes('--all')) { t.levels = rel; kept++; continue; }
    try {
      const started = Date.now(), r = await make(path.join(HERE, audio), out);
      t.levels = rel; made++;
      console.log(`episode ${n} of ${tracks.length} · ${r.slices} slices (${(r.slices * STEP / 60).toFixed(1)} min) · ${(r.bytes / 1024).toFixed(0)} KB · ${((Date.now() - started) / 1000).toFixed(0)} s`);
    } catch (e) { failed++; console.log(`episode ${n} of ${tracks.length} · not made: ${e.message}`); }
  }
  fs.writeFileSync(libFile, JSON.stringify(lib, null, 2) + '\n');
  console.log(`levels files made ${made} · already there ${kept} · not made ${failed} · library updated`);
})().catch(e => { console.error(e.message); process.exit(1); });
