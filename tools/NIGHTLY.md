# Comp the Card nightly run (about 10 PM Eastern)

Goal: by 11:30 PM Eastern, tomorrow's eight cards are committed to `queue/DATE.json` on `main`.
At 11:48 PM Eastern (Leo, Dec 20), `.github/workflows/release.yml` runs `tools/release.py`, which moves them into
`site/data/days.js`; the host redeploys `site/` (about 10 minutes) and the page switches to them at midnight.
`queue/` is never deployed, so tomorrow's answers stay private until the 11:48 PM push.

Repo: LeoAndradeTV/compthecard (private). Site: https://compthecard.gg (serves `site/`).
HCI and CardHedge keys are injected by the network proxy; PriceCharting's token is the PRICECHARTING_TOKEN environment variable. Never print or store any of them. HCI: 1 request/second; trial 200/day. A night uses ~40.
Card images are linked from Hobby Card Index (their terms: hotlink, don't copy), never stored in the repo.

## Steps

1. DATE = tomorrow in America/New_York (`TZ=America/New_York date -d tomorrow +%F`).
   If `queue/DATE.json` exists or `site/data/days.js` already has DATE, stop and report "already done".
2. Get tonight's slots: `python3 -I tools/daily.py plan DATE`. Each of the 8 slots (Leo, Dec 20: eight cards a day) has a category and an era, drawn at
   random per date. Leo's rules: each slot is 35% Sports, 35% Pokémon, 12.5% Magic, 12.5% One Piece, 5% Other
   (Dec 20), at most 3 cards per category per day, a full category's share split evenly among the rest; mostly
   modern 2010+, with 1 or 2 vintage cards released before 2000 (Dec 18). An "Other" (g "ms") slot is any other
   card game or non-sport line (Yu-Gi-Oh!, Lorcana, Star Wars, Marvel...); give the pick "k" = that game's name. Fill each slot with one card; `check`/`stage` refuse picks that don't match.
   Give every pick its release "year". Mix graded (PSA 7-10) and raw. Favor cards people talk about now
   (web search: new releases, rookies, big games, anniversaries) and cards with a story worth teaching.
   No card used in the last 120 days (`tools/history.json`, enforced). No same player/Pokémon two days running.
   Find HCI ids: `python3 -I tools/daily.py probe "query" [category]`. Categories: pokemon, magic-tcg, one-piece, yu-gi-oh
   (sports: leave it out). Prefer English printings. Need volume >= 50, grade prices in order, an image.
   The scan must show the bare card (a slab photo can't be cropped when linked), so check it in step 5.
   Then find the same card on the other two price sources (Leo, Dec 21: HCI is not the only source of truth):
   `python3 -I tools/daily.py probe-ch "query"` gives CardHedge's card_id ("ch"), and
   `python3 -I tools/daily.py probe-pc "query"` gives PriceCharting's id ("pc"; add `sports` for sports cards, which
   live on SportsCardsPro). Match the exact card: same year, set, number and parallel. When unsure, leave it out.
   The answer is the median of the sources' prices at the pick's grade. `check` refuses a card whose sources are
   more than 2x apart (usually a wrong id or parallel) and, when either extra source works tonight, a card priced by
   fewer than 2 sources. If CardHedge and PriceCharting are both down, it warns and HCI alone is used.
3. Write `tools/next.json` (format in tools/daily.py). `python3 -I tools/daily.py check tools/next.json DATE` shows each price and checks the slots.
4. Three hints per card, Leo's rules: no price ranges in hints 1-2. Hint 1 = the story, hint 2 = rarity/supply,
   hint 3 = a price nudge by comparison ("about what a game console costs", "ten times the raw copy").
   FACT-CHECK every factual claim against a page you actually fetched tonight (WebSearch, then WebFetch); put the URLs
   in src. Drop or reword anything you can't confirm. Price nudges must match tonight's answer (the median `check` prints); cite
   https://hobbycardindex.com/cards/<id> for comparison prices. No `<`, `>`, `"` or backticks in any text.
5. `python3 -I tools/daily.py stage tools/next.json DATE` (refuses on any problem; saves previews in /tmp/compit-preview).
   Make a contact sheet of the 8 previews with PIL and look at it: right card, bare card (not a slab), no watermark.
   If one is bad, swap the card and stage again.
6. Test: `mkdir -p /tmp/pt && cd /tmp/pt && npm init -y >/dev/null && npm i puppeteer-core@23`, then from the repo
   `node tools/test_page.mjs DATE`. It must print "All page checks pass". Look at /tmp/compit-end.png.
7. Commit `queue/DATE.json` and `tools/history.json` to `main` ("Queue DATE cards") and push. Do not touch
   `site/data/days.js`; the 11:48 PM release does that. Never commit tools/next.json.
8. Report: DATE, the eight cards with values, anything swapped and why, the commit. If any step failed and could not
   be fixed by 11:45 PM Eastern, push nothing (the site keeps showing the latest day) and say what failed.
