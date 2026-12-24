// Builds a practice copy of the site that can be published as a private page, away from compthecard.gg.
//   node tools/build_preview.mjs OUT_DIR
// Same game files as site/, plus tools/preview/preview.js (day controls) and local copies of the card
// pictures, because a private page can't load them from Hobby Card Index.
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const OUT = process.argv[2];
if (!OUT) { console.error('usage: build_preview.mjs OUT_DIR'); process.exit(2); }
fs.mkdirSync(path.join(OUT, 'img'), { recursive: true });
const t = fs.readFileSync(path.join(ROOT, 'site/data/days.js'), 'utf8');
const days = JSON.parse(t.slice(t.indexOf('{')).trim().replace(/;$/, ''));
for (const [day, d] of Object.entries(days)) {
  const keep = [];
  for (const c of d.cards) {
    const f = `img/${c.id}.jpg`, to = path.join(OUT, f);
    if (!fs.existsSync(to)) {
      const r = await fetch(c.img).catch(() => null);
      if (!r || !r.ok || !/^image\/jpeg/.test(r.headers.get('content-type') || '')) { console.log(`no picture, left out: ${day} ${c.name}`); continue; }
      fs.writeFileSync(to, Buffer.from(await r.arrayBuffer()));
    }
    const { src, hci, hciUrl, vol, ...rest } = c;
    keep.push({ ...rest, img: f });
  }
  d.cards = keep;
}
fs.writeFileSync(path.join(OUT, 'days.js'), 'window.DAYS=' + JSON.stringify(days) + ';\n');
for (const f of ['progress.js']) fs.copyFileSync(path.join(ROOT, 'site', f), path.join(OUT, f));
fs.copyFileSync(path.join(ROOT, 'tools/preview/preview.js'), path.join(OUT, 'preview.js'));
let html = fs.readFileSync(path.join(ROOT, 'site/index.html'), 'utf8');
const swap = (a, b) => { if (html.split(a).length !== 2) throw new Error('not found once: ' + a); html = html.replace(a, b); };
swap('<title>Comp the Card</title>', '<title>Comp the Card practice version</title>\n<meta name="claude:search" content="Practice version of a daily trading card price guessing game, with XP, levels, streak multipliers and 200 achievements. Players guess what eight cards are worth, then see their score, XP and unlocked badges on a dark, slab-styled page.">');
swap('<script src="data/days.js"></script>', '<script src="days.js"></script>\n<script src="preview.js"></script>');
fs.writeFileSync(path.join(OUT, 'index.html'), html);
console.log(`Built ${OUT}: ${Object.values(days).reduce((n, d) => n + d.cards.length, 0)} cards`);
