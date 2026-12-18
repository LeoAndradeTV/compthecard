// Cloudflare Pages Function: today's score distribution for Comp the Card.
// Needs a D1 database bound to this Pages project as DB (Settings > Bindings).
//   POST /api/scores  {day:"YYYY-MM-DD", player:"<random id>", score:0..7000}  saves one score per player per day
//   GET  /api/scores?day=YYYY-MM-DD&score=N                                     histogram + how many scored below N
const BUCKET = 250, MAX = 7000, NB = MAX / BUCKET + 1;
const DAY = /^\d{4}-\d{2}-\d{2}$/, PLAYER = /^[a-z0-9]{12,40}$/;

const json = (body, status = 200, cache = "no-store") =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": cache } });

function easternDay(offsetDays = 0) {
  const d = new Date(Date.now() + offsetDays * 864e5);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

async function ensure(db) {
  await db.prepare("CREATE TABLE IF NOT EXISTS scores (day TEXT NOT NULL, player TEXT NOT NULL, score INTEGER NOT NULL, ts INTEGER NOT NULL, PRIMARY KEY (day, player))").run();
}

async function stats(db, day, mine) {
  const { results } = await db.prepare(`SELECT MIN(score / ${BUCKET}, ${NB - 1}) AS b, COUNT(*) AS n FROM scores WHERE day = ?1 GROUP BY b`).bind(day).all();
  const buckets = Array(NB).fill(0);
  let total = 0;
  for (const r of results) { buckets[r.b] += r.n; total += r.n; }
  let below = null;
  if (Number.isInteger(mine)) below = (await db.prepare("SELECT COUNT(*) AS n FROM scores WHERE day = ?1 AND score < ?2").bind(day, mine).first()).n;
  return { day, bucket: BUCKET, total, buckets, below };
}

export async function onRequestGet({ request, env }) {
  if (!env.DB) return json({ error: "no database" }, 503);
  const u = new URL(request.url), day = u.searchParams.get("day") || "", s = u.searchParams.get("score");
  if (!DAY.test(day)) return json({ error: "bad day" }, 400);
  await ensure(env.DB);
  const mine = s === null ? null : Math.round(Number(s));
  return json(await stats(env.DB, day, Number.isFinite(mine) ? Math.max(0, Math.min(MAX, mine)) : null), 200, "public, max-age=30");
}

export async function onRequestPost({ request, env }) {
  if (!env.DB) return json({ error: "no database" }, 503);
  let b;
  try { b = await request.json(); } catch { return json({ error: "bad json" }, 400); }
  const { day, player, score } = b || {};
  // Only today's game (or yesterday's, for people finishing just after midnight) can be scored.
  if (!DAY.test(day || "") || ![easternDay(0), easternDay(-1)].includes(day)) return json({ error: "bad day" }, 400);
  if (!PLAYER.test(player || "")) return json({ error: "bad player" }, 400);
  if (!Number.isInteger(score) || score < 0 || score > MAX) return json({ error: "bad score" }, 400);
  await ensure(env.DB);
  await env.DB.prepare("INSERT OR IGNORE INTO scores (day, player, score, ts) VALUES (?1, ?2, ?3, ?4)").bind(day, player, score, Date.now()).run();
  return json(await stats(env.DB, day, score));
}
