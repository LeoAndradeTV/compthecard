#!/usr/bin/env python3
"""Nightly Comp the Card refresh: turn 8 chosen cards into tomorrow's puzzle.

Run from card-game/ in a cloud session whose environment injects the Hobby
Card Index key as a network secret (host hobbycardindex.com, header X-API-Key).
The key is never read, printed or stored here.

  python3 -I tools/daily.py probe "query" [category]   search HCI (category: pokemon, magic, one-piece, ...)
  python3 -I tools/daily.py plan DATE                  tonight's random slots: a category and an era for each of the 8 cards
  python3 -I tools/daily.py check tools/next.json DATE fetch today's price for each pick, flag problems
  python3 -I tools/daily.py stage tools/next.json DATE write queue/DATE.json (DATE = YYYY-MM-DD, Eastern)

next.json is a list of exactly 8 picks written by the nightly run:
  {"hci": 3528545, "gk": "loose"|"psa10"|"psa9"|..., "g": "sp"|"pk"|"mg"|"op"|"ms", "year": 2023,
   "name": "Charizard ex", "set": "2023 Scarlet & Violet 151", "num": "#199/165",
   "team": "...", "sub": "...",                       (optional)
   "k": "Yu-Gi-Oh!",                                  (misc "ms" picks only: the game or set line)
   "f": ["story", "rarity/supply", "price nudge"],
   "src": [["https://..."], ["https://..."], []]}     sources that back each hint (the price hint is backed by the HCI value)

stage refuses to write anything if a check fails, and exits non-zero.
"""
import json, os, re, sys, time, datetime, urllib.parse, urllib.request, urllib.error

API = "https://hobbycardindex.com/api/v1"
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
QUEUE = os.path.join(ROOT, "queue")
PREVIEW = "/tmp/compit-preview"
HISTORY = os.path.join(HERE, "history.json")
MIN_VOLUME = 50
NO_REPEAT_DAYS = 120
ORDER = ["psa7", "psa8", "psa9", "psa10"]
GRADE = {"psa10": ("PSA 10", "Gem Mint"), "psa9": ("PSA 9", "Mint"), "psa8": ("PSA 8", "NM-MT"),
         "psa7": ("PSA 7", "NM"), "bgs10": ("BGS 9.5", "Gem Mint"), "cgc10": ("CGC 10", "Gem Mint"),
         "sgc10": ("SGC 10", "Gem Mint")}
KIND = {"sp": "Sports", "pk": "Pokémon", "mg": "Magic", "op": "One Piece", "ms": "Other"}
# Leo (Dec 20): each slot is drawn with these odds, max 3 cards per category per day. When a category
# can't be drawn (at its cap, or no vintage exists), its share is split evenly among the ones still open.
# "ms" (miscellaneous) is any other card game or non-sport set: Yu-Gi-Oh!, Lorcana, Star Wars, Marvel...
# A misc pick names its game in "k" (shown to players as the card's category).
WEIGHT = {"sp": 0.35, "pk": 0.35, "mg": 0.125, "op": 0.125, "ms": 0.05}
MAX_PER_KIND = 3
PER_DAY = 8  # Leo (Dec 20): eight cards a day, starting Dec 21, 2026
# Leo (Dec 18): skew modern (2010+), with at least one and ideally two vintage cards (before 2000) per day.
MODERN_FROM, VINTAGE_BEFORE = 2010, 2000
NO_VINTAGE = {"op"}  # One Piece started in 2022


def plan(date):
    """The day's eight slots, drawn at random but the same every time for a given date."""
    import random
    r = random.Random("compthecard-" + date)
    n_vintage = 2 if r.random() < 0.6 else 1
    slots, used = [], {g: 0 for g in KIND}
    for i in range(PER_DAY):
        era = "vintage" if i < n_vintage else "modern"
        odds = slot_odds(used, era)
        x, g = r.random(), None
        for g, w in odds.items():
            x -= w
            if x < 0:
                break
        used[g] += 1
        slots.append({"g": g, "era": era})
    return slots


def slot_odds(used, era):
    """Each open category's chance for the next slot; closed ones' shares go evenly to the open ones."""
    open_ = [g for g in KIND if used[g] < MAX_PER_KIND and not (era == "vintage" and g in NO_VINTAGE)]
    spare = sum(WEIGHT[g] for g in KIND if g not in open_)
    return {g: WEIGHT[g] + spare / len(open_) for g in open_}


def era_of(year):
    return "vintage" if year < VINTAGE_BEFORE else "modern" if year >= MODERN_FROM else "2000s"
BAD = re.compile(r'[<>"`]|\$\{')

_last = [0.0]


def get(url, raw=False):
    for attempt in range(5):
        wait = 1.15 - (time.time() - _last[0])
        if wait > 0:
            time.sleep(wait)
        _last[0] = time.time()
        req = urllib.request.Request(url, headers={"User-Agent": "compit-nightly/1.0", "Accept": "*/*"})
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                body = r.read()
                return body if raw else json.loads(body)
        except urllib.error.HTTPError as e:
            if e.code == 429:
                time.sleep(2 + attempt * 2)
                continue
            raise SystemExit(f"HTTP {e.code} for {url.split('?')[0]}: {e.read()[:300].decode('utf-8', 'replace')}")
    raise SystemExit("Rate limited too many times")


def card(hid):
    d = get(f"{API}/prices/{urllib.parse.quote(str(hid))}")["data"]
    return d["card"], d.get("prices") or {}


def probe(q, cat=None):
    p = {"q": q}
    if cat:
        p["category"] = cat
    res = get(f"{API}/prices/search?{urllib.parse.urlencode(p)}")["data"]["results"]
    for r in res[:12]:
        pr = r.get("prices") or {}
        nums = {k: pr[k] for k in ["loose", "psa7", "psa8", "psa9", "psa10"] if pr.get(k)}
        print(f"{r['id']}  {r.get('year')} {r.get('setName')} | {r.get('name')} | vol {pr.get('volume')} | {nums} | img {'yes' if r.get('imageUrl') else 'no'}")


def history():
    try:
        return json.load(open(HISTORY))
    except FileNotFoundError:
        return []


def fmt(pairs):
    return ", ".join(f"{KIND.get(g, g)} {e}" for g, e in pairs)


def check(picks, date=None):
    """Return (rows, problems). rows hold the live price data for each pick."""
    problems, rows = [], []
    if len(picks) != PER_DAY:
        problems.append(f"need {PER_DAY} picks, have {len(picks)}")
    if date:
        want = sorted((x["g"], x["era"]) for x in plan(date))
        have = sorted((p.get("g"), era_of(int(p["year"])) if isinstance(p.get("year"), int) else "no year") for p in picks)
        if want != have:
            problems.append(f"picks don't match tonight's plan. Plan: {fmt(want)}. Picks: {fmt(have)}")
    for g in KIND:
        if sum(p.get("g") == g for p in picks) > MAX_PER_KIND:
            problems.append(f"more than {MAX_PER_KIND} {KIND[g]} cards")
    if len({p.get("hci") for p in picks}) != len(picks):
        problems.append("the same card is picked twice")
    cutoff = (datetime.date.fromisoformat(date) if date else datetime.date.today()) - datetime.timedelta(days=NO_REPEAT_DAYS)
    recent = {h["hci"]: h["date"] for h in history() if datetime.date.fromisoformat(h["date"]) > cutoff and h["date"] != date}
    for i, p in enumerate(picks, 1):
        tag = f"#{i} {p.get('name')}"
        for k in ("hci", "gk", "g", "name", "set", "year", "f", "src"):
            if k not in p:
                problems.append(f"{tag}: missing {k}")
        if p.get("g") not in KIND:
            problems.append(f"{tag}: g must be one of {list(KIND)}")
        if p.get("g") == "ms" and not (isinstance(p.get("k"), str) and 2 <= len(p["k"]) <= 24):
            problems.append(f"{tag}: a misc pick needs k, the name of its game or set line (e.g. Yu-Gi-Oh!)")
        if p.get("hci") in recent:
            problems.append(f"{tag}: already used on {recent[p['hci']]}")
        f, src = p.get("f") or [], p.get("src") or []
        if len(f) != 3 or not all(isinstance(x, str) and 20 <= len(x) <= 260 for x in f):
            problems.append(f"{tag}: needs exactly 3 hints of 20-260 characters")
        if len(src) != 3 or not all(isinstance(s, list) for s in src) or not src[0] or not src[1]:
            problems.append(f"{tag}: hints 1 and 2 each need at least one source URL")
        for s in sum([s for s in src if isinstance(s, list)], []):
            if not str(s).startswith("https://"):
                problems.append(f"{tag}: source is not an https URL: {s}")
        for k in ("name", "set", "num", "team", "sub"):
            if p.get(k) and BAD.search(str(p[k])):
                problems.append(f"{tag}: {k} has a character the page can't show safely")
        for x in f:
            if BAD.search(x):
                problems.append(f"{tag}: a hint has a character the page can't show safely")
        if "hci" not in p:
            continue
        c, pr = card(p["hci"])
        v = pr.get(p.get("gk"))
        vol = int(float(pr.get("volume") or 0))
        seq = [pr[k] for k in ORDER if isinstance(pr.get(k), (int, float)) and pr[k] > 0]
        row = {"pick": p, "card": c, "v": v, "vol": vol, "updated": pr.get("updated")}
        rows.append(row)
        print(f"{tag}: HCI '{c.get('name')}' {c.get('year')} {c.get('setName')} | {p.get('gk')} = {'$%s' % format(v, ',.2f') if v else 'NONE'} | volume {vol} | updated {pr.get('updated')}")
        if not isinstance(v, (int, float)) or v <= 0:
            problems.append(f"{tag}: no {p.get('gk')} price")
        if vol < MIN_VOLUME:
            problems.append(f"{tag}: only {vol} recent sales (need {MIN_VOLUME})")
        if any(b < a * 0.9 for a, b in zip(seq, seq[1:])):
            problems.append(f"{tag}: grade prices out of order {seq}, value looks unreliable")
        if not c.get("imageUrl"):
            problems.append(f"{tag}: no card image")
        if p.get("gk") != "loose" and p.get("gk") not in GRADE:
            problems.append(f"{tag}: unknown grade key {p.get('gk')}")
    return rows, problems


def stage(path, date):
    """Check the picks and write queue/DATE.json. tools/release.py moves it onto the site at midnight Eastern."""
    datetime.date.fromisoformat(date)
    picks = json.load(open(path))
    rows, problems = check(picks, date)
    for i, p in enumerate(picks, 1):
        if p.get("crop"):
            problems.append(f"#{i} {p.get('name')}: crop is not possible with linked images; pick a card whose scan is the bare card")
    if problems:
        print("\nNOT STAGED. Fix these and run again:\n  " + "\n  ".join(problems))
        sys.exit(1)
    import random
    random.Random("order-" + date).shuffle(rows)  # play order is random, not slot order
    from PIL import Image
    import io
    os.makedirs(PREVIEW, exist_ok=True)
    cards = []
    for i, r in enumerate(rows, 1):
        p, c = r["pick"], r["card"]
        data = get(c["imageUrl"], raw=True)
        try:
            im = Image.open(io.BytesIO(data)).convert("RGB")
        except Exception:
            print(f"#{i}: image is not a picture"); sys.exit(1)
        im.save(os.path.join(PREVIEW, f"{date}-{i}.jpg"), quality=85)  # local copy for the contact sheet and the test only
        out = {"id": f"d{date.replace('-', '')}-{i}", "g": p["g"], "k": p["k"] if p["g"] == "ms" else KIND[p["g"]], "name": p["name"],
               "set": p["set"], "num": p.get("num", ""), "v": round(r["v"], 2), "vol": r["vol"],
               "img": c["imageUrl"], "f": p["f"], "src": p["src"], "hci": p["hci"], "hciUrl": c.get("hciUrl")}
        if p["gk"] == "loose":
            out["raw"] = "Near Mint"
        else:
            out["grade"], out["gl"] = GRADE[p["gk"]]
        if im.width > im.height:
            out["wide"] = 1  # landscape card, e.g. a three-panel strip
        for k in ("team", "sub"):
            if p.get(k):
                out[k] = p[k]
        cards.append(out)
    os.makedirs(QUEUE, exist_ok=True)
    json.dump({"date": date, "asOf": datetime.date.today().isoformat(), "cards": cards},
              open(os.path.join(QUEUE, f"{date}.json"), "w"), ensure_ascii=False, indent=1)
    h = [x for x in history() if x["date"] != date] + [{"date": date, "hci": c["hci"], "name": c["name"]} for c in cards]
    json.dump(h, open(HISTORY, "w"), indent=1)
    print(f"\nSTAGED {date}: {len(cards)} cards in queue/{date}.json. Previews in {PREVIEW}.")


if __name__ == "__main__":
    a = sys.argv[1:]
    if a[:1] == ["probe"] and len(a) >= 2:
        probe(a[1], a[2] if len(a) > 2 else None)
    elif a[:1] == ["plan"] and len(a) == 2:
        for i, x in enumerate(plan(a[1]), 1):
            print(f"{i}. {KIND[x['g']]}, {'vintage (before %d)' % VINTAGE_BEFORE if x['era'] == 'vintage' else 'modern (%d or later)' % MODERN_FROM}")
    elif a[:1] == ["check"] and len(a) in (2, 3):
        _, probs = check(json.load(open(a[1])), a[2] if len(a) == 3 else None)
        print("\nAll checks pass." if not probs else "\nProblems:\n  " + "\n  ".join(probs))
        sys.exit(1 if probs else 0)
    elif a[:1] == ["stage"] and len(a) == 3:
        stage(a[1], a[2])
    else:
        print(__doc__)
