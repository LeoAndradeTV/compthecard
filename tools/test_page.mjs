// Plays Comp the Card in headless Chrome as if it were DATE in New York, and checks it.
//   mkdir -p /tmp/pt && cd /tmp/pt && npm init -y && npm i puppeteer-core@23   (once per session)
//   node tools/test_page.mjs 2026-12-18      (after tools/daily.py stage ... 2026-12-18)
// Builds a test copy of site/ in /tmp/ctc-test with queue/DATE.json released into it,
// using the local preview pictures from stage instead of the linked ones.
// Checks: no script errors, today's cards (eight; seven before Dec 21) come from data/days.js for DATE,
// every card image loads, hints show, the button says Next card until the last card, a full game reaches the end screen with
// all hints listed, the page still shows the previous day at 11:59 PM, and a page left open past midnight
// moves on to DATE's cards without cutting off a game under way.
import { createRequire } from 'module';
import path from 'path';
import { fileURLToPath } from 'url';
const require = createRequire('/tmp/pt/index.js');
const fs = require('fs');
const puppeteer = require('puppeteer-core');
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const DATE = process.argv[2];
if (!/^\d{4}-\d{2}-\d{2}$/.test(DATE)) { console.error('usage: test_page.mjs YYYY-MM-DD'); process.exit(2); }
const fail = [];
const T = '/tmp/ctc-test';
fs.rmSync(T, { recursive: true, force: true });
fs.cpSync(path.join(ROOT, 'site'), T, { recursive: true });
let days = {};
const dj = path.join(T, 'data', 'days.js');
if (fs.existsSync(dj)) { const t = fs.readFileSync(dj, 'utf8'); days = JSON.parse(t.slice(t.indexOf('=') + 1).trim().replace(/;$/, '')); }
const qf = path.join(ROOT, 'queue', DATE + '.json');
if (fs.existsSync(qf)) { const q = JSON.parse(fs.readFileSync(qf, 'utf8')); days[DATE] = { asOf: q.asOf, cards: q.cards }; }
if (days[DATE]) days[DATE].cards.forEach((c, i) => { const f = `/tmp/compit-preview/${DATE}-${i + 1}.jpg`; if (fs.existsSync(f)) c.img = 'file://' + f; });
fs.mkdirSync(path.join(T, 'data'), { recursive: true });
fs.writeFileSync(dj, 'window.DAYS=' + JSON.stringify(days) + ';\n');
const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: true,
  args: ['--no-sandbox', '--allow-file-access-from-files'] });

async function open(isoInstant, tz) {
  const page = await browser.newPage();
  await page.setViewport({ width: 420, height: 900 });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/ERR_|net::|Failed to load resource/.test(m.text())) errors.push(m.text()); });
  page.on('requestfailed', r => { if (!/^https:\/\/(hobbycardindex\.com|fonts\.)/.test(r.url())) errors.push('failed to load ' + r.url()); });
  await page.emulateTimezone(tz);
  await page.evaluateOnNewDocument(t => {
    const off = new Date(t).getTime() - Date.now(); const D = Date;
    class F extends D { constructor(...a) { super(...(a.length ? a : [D.now() + off])); } static now() { return D.now() + off; } }
    window.Date = F; try { localStorage.clear(); } catch (e) {}
  }, isoInstant);
  await page.goto('file://' + path.join(T, 'index.html'), { waitUntil: 'load' });
  await new Promise(r => setTimeout(r, 500));
  return { page, errors };
}

// Midnight in New York for DATE, in UTC. Winter is UTC-5, summer UTC-4.
const nyOffset = d => { const s = new Date(d + 'T12:00:00Z').toLocaleString('en-US', { timeZone: 'America/New_York', timeZoneName: 'short' }); return s.includes('EDT') ? 4 : 5; };
const mid = new Date(Date.parse(DATE + 'T00:00:00Z') + nyOffset(DATE) * 3600e3);

// 1. Just after midnight Eastern, viewed from Los Angeles (still the evening before there).
{
  const { page, errors } = await open(new Date(mid.getTime() + 5 * 60e3).toISOString(), 'America/Los_Angeles');
  // Start page: must show the title, then the Play button starts the game.
  const intro = await page.evaluate(() => { const e = document.getElementById('intro'); return e && !e.hidden ? e.innerText : null; });
  if (!intro || !/Test Your Hobby Knowledge!/.test(intro)) fail.push('start page did not show');
  if (await page.$('#play')) { await page.click('#play'); await new Promise(r => setTimeout(r, 200)); }
  const want = await page.evaluate(d => (window.DAYS && window.DAYS[d]) ? window.DAYS[d].cards.map(c => c.name) : null, DATE);
  if (!want) fail.push(`data/days.js has no entry for ${DATE}`);
  const names = [];
  for (let i = 0; i < (want || []).length; i++) {
    const st = await page.evaluate(() => ({ h2: document.querySelector('#stage h2')?.textContent, img: (() => { const im = document.querySelector('#stage .card img'); return im ? { ok: im.complete && im.naturalWidth > 0, src: im.getAttribute('src') } : null; })() }));
    if (!st.h2) { fail.push(`card ${i + 1}: no card on screen`); break; }
    names.push(st.h2);
    if (st.img) { await page.waitForFunction(() => { const im = document.querySelector('#stage .card img'); return im.complete; }, { timeout: 5000 }).catch(() => {}); }
    const imgOk = await page.evaluate(() => { const im = document.querySelector('#stage .card img'); return !!im && im.naturalWidth > 0; });
    if (!imgOk) fail.push(`card ${i + 1} (${st.h2}): picture did not load`);
    if (i === 0) {  // use all three hints on the first card
      for (let h = 0; h < 3; h++) { const b = await page.$('#hint'); if (b) { await b.click(); await new Promise(r => setTimeout(r, 120)); } }
      const n = await page.$$eval('#stage ul li', l => l.length);
      if (n !== 3) fail.push(`card 1: expected 3 hints on screen, saw ${n}`);
    }
    await page.$eval('#gin', e => { e.value = '500'; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); });
    await page.click('#lock'); await new Promise(r => setTimeout(r, 150));
    const label = await page.$eval('#next', e => e.textContent).catch(() => null);
    const wantLabel = i < want.length - 1 ? 'Next card' : 'See my score';
    if (label !== wantLabel) fail.push(`card ${i + 1}: button says "${label}", expected "${wantLabel}"`);
    const nx = await page.$('#next'); if (nx) { await nx.click(); await new Promise(r => setTimeout(r, 150)); }
  }
  if (want && JSON.stringify(names) !== JSON.stringify(want)) fail.push(`cards shown ${JSON.stringify(names)} are not ${DATE}'s ${JSON.stringify(want)}`);
  const end = await page.evaluate(() => ({ text: document.body.innerText, thumbs: [...document.querySelectorAll('img')].filter(i => i.naturalWidth > 0).length }));
  if (!/Behind Today/i.test(end.text)) fail.push('end screen: "Behind Today\'s Cards" section missing');
  if (want) for (const c of await page.evaluate(d => window.DAYS[d].cards, DATE)) for (const f of c.f) if (!end.text.includes(f)) fail.push(`end screen: hint missing for ${c.name}: ${f.slice(0, 40)}...`);
  const day = await page.$eval('#day', e => e.textContent).catch(() => '');
  console.log('After midnight Eastern, seen from Los Angeles:', day, '|', names.join(' · '));
  await page.screenshot({ path: '/tmp/compit-end.png', fullPage: false });
  if (errors.length) fail.push('script/console errors: ' + errors.join(' | '));
  await page.close();
}
// 2. One minute before midnight Eastern, viewed from New York: must still be the day before (or the old pool).
{
  const { page, errors } = await open(new Date(mid.getTime() - 60e3).toISOString(), 'America/New_York');
  const first = await page.$eval('#stage h2', e => e.textContent).catch(() => null);
  const today = await page.evaluate(d => window.DAYS[d]?.cards[0].name, DATE);
  const same = await page.evaluate(d => { const k = Object.keys(window.DAYS).filter(x => x < d).sort().pop(); return k ? window.DAYS[k].cards[0].name : null; }, DATE);
  console.log('11:59 PM Eastern the night before shows:', first);
  if (first === today && same !== today) fail.push('the new day showed before midnight Eastern');
  if (errors.length) fail.push('script/console errors (before midnight): ' + errors.join(' | '));
  await page.close();
}
// 3. Pages left open from before midnight. The clock jumps by window.__skip; sessionStorage keeps it over the reload.
{
  const prev = Object.keys(days).filter(k => k < DATE).sort().pop();
  const nap = ms => new Promise(r => setTimeout(r, ms));
  if (prev && days[DATE]) for (const [what, skipMin, played, reloads] of [['start page', 5, 'no', true], ['finished game', 5, 'all', true], ['game under way', 5, 'one', false], ['game left for hours', 480, 'one', true]]) {
    const page = await browser.newPage();
    const errors = []; page.on('pageerror', e => errors.push(e.message));
    await page.evaluateOnNewDocument(t => {
      const D = Date;
      if (!sessionStorage.off) { localStorage.clear(); sessionStorage.off = t - D.now(); }
      const now = () => D.now() + Number(sessionStorage.off);
      window.Date = class extends D { constructor(...a) { super(...(a.length ? a : [now()])); } static now() { return now(); } };
    }, mid.getTime() - 60e3);
    await page.goto('file://' + path.join(T, 'index.html'), { waitUntil: 'load' });
    const state = () => page.evaluate(() => ({ day: document.getElementById('day').textContent, streak: localStorage.getItem('ctc-streak'), xp: localStorage.getItem('ctc-progress') }));
    const guess = async () => { await page.click('#lock'); await nap(100); await page.click('#next'); await nap(100); };
    if (played !== 'no') { await page.click('#play'); await nap(100); for (let i = 0; i < (played === 'all' ? days[prev].cards.length : 1); i++) await guess(); }
    const a = await state();
    await page.evaluate(m => { sessionStorage.off = Number(sessionStorage.off) + m * 60e3; }, skipMin);
    await nap(2500);
    const b = await state();
    if ((a.day !== b.day) !== reloads) fail.push(`left open past midnight, ${what}: went from "${a.day}" to "${b.day}"`);
    if (a.streak !== b.streak || (played === 'all' && (!a.streak || !a.xp || a.xp !== b.xp))) fail.push(`left open past midnight, ${what}: saved streak or XP changed`);
    if (what === 'game under way') {
      for (let i = 1; i < days[prev].cards.length; i++) await guess();
      await nap(2500);
      const end = await page.evaluate(() => document.body.innerText);
      if (!/Behind Today/i.test(end) || !/new cards are ready/.test(end)) fail.push('game finished after midnight: results did not stay up');
    }
    if (errors.length) fail.push(`left open past midnight, ${what}: ` + errors.join(' | '));
    console.log(`Left open past midnight, ${what}:`, a.day, '->', b.day);
    await page.close();
  }
}
await browser.close();
if (fail.length) { console.log('\nFAILED:\n  ' + fail.join('\n  ')); process.exit(1); }
console.log('\nAll page checks pass for ' + DATE + '.');
