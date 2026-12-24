# Comp the Card

A daily trading card price guessing game at https://compthecard.gg. Eight cards a day, sports, Pokémon,
Magic and One Piece, graded and raw. Guess what each one is worth today. Prices and card images come from
[Hobby Card Index](https://hobbycardindex.com).

- `site/`: the whole website (static: `index.html` + `data/days.js`). This is the only folder the host serves.
- `site/progress.js`: XP, levels and the 200 achievements (rules only; the menu is in `index.html`). Test: `node tools/test_progress.mjs`.
- `tools/build_preview.mjs`: builds a practice copy with day controls, for trying changes before they go live.
- `queue/`: tomorrow's cards, written each night, private until the 11:48 PM Eastern release.
- `tools/`: nightly card picking (`daily.py`), 11:48 PM release (`release.py`), browser test (`test_page.mjs`),
  and the nightly runbook (`NIGHTLY.md`).
- `worker/` + `wrangler.jsonc`: Cloudflare Worker that serves `site/` and `/api/scores`, that saves each player's daily score and returns the day's distribution (D1 database `compthecard-scores`).
- `.github/workflows/release.yml`: moves the day's queued cards onto the site at 11:48 PM Eastern, so they're live at midnight.

Run it locally: `python3 -m http.server -d site 8000`.
