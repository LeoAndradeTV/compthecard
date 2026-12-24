// Checks the XP and achievement rules in site/progress.js.   node tools/test_progress.mjs
import assert from 'assert/strict';
import '../site/progress.js';
const C = globalThis.CTC;
const card = o => ({ g: 'sp', set: '2020 Topps', v: 100, ...o });
const play = (p, day, cards, streak) => { const got = cards.flatMap(([c, r]) => C.addCard(p, day, c, { guess: 100, raw: 0, pts: 0, hints: 0, ...r })); return got.concat(C.addGame(p, day, streak)); };
const eight = (pts, o) => Array.from({ length: 8 }, () => [card(o), { raw: pts, pts }]);

// The list itself.
assert.equal(C.ACH.length, 200);
assert.equal(new Set(C.ACH.map(a => a.id)).size, 200, 'ids are unique');
assert.equal(new Set(C.ACH.map(a => a.name)).size, 200, 'names are unique');
for (const a of C.ACH) assert.ok(C.GROUPS.some(g => g[0] === a.group) && C.TIERS[a.tier] && a.goal > 0 && !/undefined|NaN/.test(a.desc), a.id);

// Every counter an achievement waits on is one the rules actually write.
const fs = await import('fs');
const src = fs.readFileSync(new URL('../site/progress.js', import.meta.url), 'utf8').split('saved progress')[1];
for (const stat of new Set(C.ACH.map(a => a.stat))) {
  const dyn = /^(cards_|bulls_(sp|pk|mg|op|ms)$|bulls_(graded|raw)$|sweep_|over\d|hot\d|d_)/.test(stat);
  assert.ok(dyn || src.includes(`'${stat}'`), 'nothing counts ' + stat);
}

// Levels and streak multiplier.
for (let l = 1; l < 200; l++) assert.equal(C.levelStart(l + 1) - C.levelStart(l), C.levelCost(l));
assert.equal(C.levelInfo(399).level, 1); assert.equal(C.levelInfo(400).level, 2);
assert.deepEqual([0, 1, 2, 10, 11, 29, 30, 99, 100, 364, 365].map(C.mult), [1, 1, 1.1, 1.9, 2, 2, 2.25, 2.25, 2.5, 2.5, 3]);

// A finished day: XP adds up, counts once, and higher scores and streaks earn more.
{
  const p = C.create(), got = play(p, '2026-12-22', eight(500), { cur: 1, best: 1 });
  assert.equal(p.cur.game.xp, 100 + 400);
  assert.equal(p.xp, 500 + got.reduce((n, id) => n + C.TIERS[C.ACH_BY[id].tier].xp, 0));
  assert.deepEqual(C.addGame(p, '2026-12-22', { cur: 1, best: 1 }), []); assert.equal(p.s.games, 1);
  for (const id of ['games-1', 'best-4000', 'nohint-1', 'floor350-1']) assert.ok(p.a[id], id);
  assert.ok(!p.a['best-4500'] && !p.a['games-3']);
  play(p, '2026-12-23', eight(960), { cur: 2, best: 2 });
  assert.equal(p.cur.game.xp, Math.round((100 + 768 + 160) * 1.1));
  for (const id of ['daybulls-6', 'bullrun-5', 'floor700-1', 'streak-2', 'best-7500']) assert.ok(p.a[id], id);
  assert.deepEqual(C.parse(JSON.stringify(p)), p, 'survives saving');
}
// Situational ones.
{
  const p = C.create();
  play(p, '2026-12-19', eight(500), { cur: 1, best: 1 });
  play(p, '2026-12-20', eight(500), { cur: 2, best: 2 }); assert.ok(p.a['weekend-1'], 'Saturday then Sunday');
  play(p, '2026-12-25', eight(528), { cur: 1, best: 2 }); // 8 x 528 = 4224
  for (const id of ['d_christmas-1', 'comeback-1', 'mirror-1']) assert.ok(p.a[id], id);
  play(p, '2027-08-13', [[card({ v: 5000 }), { guess: 1, raw: 0, pts: 0, hints: 3 }], [card({ set: '1999 Base', g: 'pk', grade: 'PSA 10' }), { guess: 1e6, raw: 960, pts: 240, hints: 3 }]], { cur: 1, best: 2 });
  for (const id of ['d_friday13-1', 'steal-1', 'zero-1', 'million-1', 'allhints-1', 'bull3h-1', 'bulls_vintage-1', 'bulls_pk-1']) assert.ok(p.a[id], id);
}
// Everything can be unlocked: a perfect player over 1,500 days of varied cards, then the odd ones by hand.
{
  const p = C.create(), kinds = ['sp', 'sp', 'pk', 'pk', 'mg', 'mg', 'op', 'op'];
  for (let i = 0; i < 1500; i++) {
    const day = new Date(Date.UTC(2027, 0, 1) + i * 864e5).toISOString().slice(0, 10), pts = i < 10 ? 300 + i * 40 : i % 4 ? 940 + (i % 4) * 20 : 700;
    play(p, day, kinds.map((g, j) => [card({ g: i % 9 === 0 && j === 7 ? 'ms' : g, v: j % 2 ? 40 : 5000, set: j < 2 ? '1990 A' : '2020 B', grade: j % 3 ? 'PSA 10' : undefined }), { raw: pts, pts }]), { cur: i + 1, best: i + 1 });
  }
  const left = C.ACH.filter(a => !p.a[a.id]).map(a => a.id).sort();
  assert.deepEqual(left, ['allhints-1', 'bull3h-1', 'comeback-1', 'hints-100', 'hints-25', 'million-1', 'steal-1', 'zero-1', ...(p.a['mirror-1'] ? [] : ['mirror-1'])].concat(p.a['exact-1'] ? [] : ['exact-1', 'exact-10', 'exact-25', 'exact-5']).sort());
  console.log(`After 1,500 near-perfect days: level ${C.levelInfo(p.xp).level}, ${Object.keys(p.a).length} of 200, save is ${(JSON.stringify(p).length / 1024).toFixed(0)} KB`);
}
console.log('All progress checks pass.');
