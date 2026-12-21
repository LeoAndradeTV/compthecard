#!/usr/bin/env python3
"""Nightly Comp the Card refresh: turn 8 chosen cards into tomorrow's puzzle.

Run from card-game/ in a cloud session whose environment injects the Hobby
Card Index key as a network secret (host hobbycardindex.com, header X-API-Key).
The key is never read, printed or stored here.

  python3 -I tools/daily.py probe "query" [category]   search HCI (category: pokemon, magic, one-piece, ...)
  python3 -I tools/daily.py probe-ch "query"           search CardHedge for the same card (gives "ch")
  python3 -I tools/daily.py probe-pc "query" [sports]  search PriceCharting, or SportsCardsPro with "sports" (gives "pc")
  python3 -I tools/daily.py plan DATE                  tonight's random slots: a category and an era for each of the 8 cards
  python3 -I tools/daily.py check tools/next.json DATE fetch today's price for each pick, flag problems
  python3 -I tools/daily.py stage tools/next.json DATE write queue/DATE.json (DATE = YYYY-MM-DD, Eastern)

next.json is a list of exactly 8 picks written by the nightly run:
  {"hci": 3528545, "gk": "loose"|"psa10"|"psa9"|..., "g": "sp"|"pk"|"mg"|"op"|"ms", "year": 2023,
   "name": "Charizard ex", "set": "2023 Scarlet & Violet 151", "num": "#199/165",
   "team": "...", "sub": "...",                       (optional)
   "k": "Yu-Gi-Oh!",                                  (misc "ms" picks only: the game or set line)
   "ch": "1234abcd...", "pc": 1234567,                (the same card on CardHedge and PriceCharting; see SOURCES)
   "f": ["story", "rarity/supply", "price nudge"],
   "src": [["https://..."], ["https://..."], []]}     sources that back each hint (the price hint is backed by the HCI value)

stage refuses to write anything if a check fails, and exits non-zero.

SOURCES (Leo, Dec 21: HCI should not be the only source of truth). Each pick is priced at its grade on
Hobby Card Index, CardHedge and PriceCharting (SportsCardsPro for sports cards). The answer is the median of
the sources that have a price: the middle one of three, the average of two. One odd source can't move it.
If the sources are more than SPREAD_MAX apart (highest / lowest), the card is refused as unreliable.
Keys: HCI and CardHedge are network secrets (header X-API-Key, added by the proxy, never seen here);
PriceCharting takes its token in the URL, so it is read from the PRICECHARTING_TOKEN environment variable.
A source whose key is missing or which fails tonight is skipped with a warning. When CardHedge or
PriceCharting works tonight, every pick needs at least MIN_SOURCES prices.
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

CH_API = "https://api.cardhedger.com/v1"
PC_HOST = {False: "https://www.pricecharting.com", True: "https://www.sportscardspro.com"}  # True = sports
MIN_SOURCES = 2
SPREAD_MAX = 2.0   # refuse a card when its highest source is more than twice its lowest
SPREAD_WARN = 1.4  # show a warning above this
COMP_COUNT = 20    # CardHedge: average of the last 20 sales at the grade
SRC_NAME = {"hci": "HCI", "ch": "CardHedge", "pc": "PriceCharting"}
# Our grade keys on each source. PriceCharting's 7/8/9/9.5 are any grader; 10 is PSA only.
CH_GRADE = {"loose": "Raw", "psa10": "PSA 10", "psa9": "PSA 9", "psa8": "PSA 8", "psa7": "PSA 7",
            "bgs10": "BGS 9.5", "cgc10": "CGC 10", "sgc10": "SGC 10"}
PC_FIELD = {"loose": "loose-price", "psa7": "cib-price", "psa8": "new-price", "psa9": "graded-price",
            "psa10": "manual-only-price", "bgs10": "box-only-price", "cgc10": "condition-17-price",
            "sgc10": "condition-18-price"}

_last = [0.0]


class SourceError(Exception):
    pass


def get(url, raw=False, body=None, soft=False):
    """GET (or POST JSON when body is given) at 1 request a second. soft: raise SourceError instead of exiting."""
    for attempt in range(5):
        wait = 1.15 - (time.time() - _last[0])
        if wait > 0:
            time.sleep(wait)
        _last[0] = time.time()
        hd = {"User-Agent": "compit-nightly/1.0", "Accept": "*/*"}
        if body is not None:
            hd["Content-Type"] = "application/json"
        data = json.dumps(body).encode() if body is not None else None
        req = urllib.request.Request(url, data=data, headers=hd)
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                body = r.read()
                return body if raw else json.loads(body)
        except urllib.error.HTTPError as e:
            if e.code == 429:
                time.sleep(2 + attempt * 2)
                continue
            msg = f"HTTP {e.code} for {url.split('?')[0]}: {e.read()[:300].decode('utf-8', 'replace')}"
            if soft:
                raise SourceError(msg)
            raise SystemExit(msg)
        except (urllib.error.URLError, TimeoutError) as e:
            if soft:
                raise SourceError(f"{url.split('?')[0]}: {e}")
            raise
    if soft:
        raise SourceError("rate limited too many times")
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


def pc_url(path, sports, **q):
    tok = os.environ.get("PRICECHARTING_TOKEN", "").strip()
    if not tok:
        raise SourceError("PRICECHARTING_TOKEN is not set")
    return f"{PC_HOST[bool(sports)]}{path}?{urllib.parse.urlencode(dict(t=tok, **q))}"


def ch_price(card_id, gk):
    """CardHedge: average of the last COMP_COUNT sales at the grade, and how many sales it found."""
    d = get(f"{CH_API}/cards/comps", body={"card_id": str(card_id), "grade": CH_GRADE[gk], "count": COMP_COUNT}, soft=True)
    v = d.get("comp_price")
    n = d.get("total_count") or d.get("count_used") or len(d.get("raw_prices") or [])
    return (float(v) if v else None), int(n or 0)


def pc_price(pid, gk, sports):
    """PriceCharting / SportsCardsPro: their price at the grade (pennies) and yearly sales of the card."""
    d = get(pc_url("/api/product", sports, id=pid), soft=True)
    if d.get("status") == "error":
        raise SourceError(d.get("error-message") or "error")
    v = d.get(PC_FIELD[gk])
    return (v / 100 if v else None), int(d.get("sales-volume") or 0)


def probe_ch(q):
    d = get(f"{CH_API}/cards/card-search", body={"search": q, "page_size": 12}, soft=True)
    for c in (d.get("cards") or [])[:12]:
        pr = {x.get("grade"): x.get("price") for x in c.get("prices") or []}
        print(f"{c.get('card_id')}  {c.get('set')} | {c.get('player') or c.get('description')} {c.get('number') or ''} {c.get('variant') or ''} "
              f"| 30d sales {c.get('30 Day Sales')} | {pr}")


def probe_pc(q, sports=False):
    d = get(pc_url("/api/products", sports, q=q), soft=True)
    for c in (d.get("products") or [])[:20]:
        print(f"{c.get('id')}  {c.get('console-name')} | {c.get('product-name')}")


def combine(prices):
    """The answer from each source's price: the median (average of the middle two when even)."""
    v = sorted(prices.values())
    m = len(v) // 2
    return v[m] if len(v) % 2 else (v[m - 1] + v[m]) / 2


def history():
    try:
        return json.load(open(HISTORY))
    except FileNotFoundError:
        return []


def fmt(pairs):
    return ", ".join(f"{KIND.get(g, g)} {e}" for g, e in pairs)


def check(picks, date=None):
    """Return (rows, problems). rows hold the live price data for each pick."""
    problems, rows, warnings, worked = [], [], [], {}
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
        print(f"{tag}: HCI '{c.get('name')}' {c.get('year')} {c.get('setName')} | {p.get('gk')} = {'$%s' % format(v, ',.2f') if v else 'NONE'} | volume {vol} | updated {pr.get('updated')}")
        if not isinstance(v, (int, float)) or v <= 0:
            problems.append(f"{tag}: no {p.get('gk')} price")
        comps, sales = ({"hci": round(float(v), 2)} if isinstance(v, (int, float)) and v > 0 else {}), {"hci": vol}
        for src in ("ch", "pc"):
            if not p.get(src) or p.get("gk") not in CH_GRADE:
                continue
            try:
                sv, n = ch_price(p["ch"], p["gk"]) if src == "ch" else pc_price(p["pc"], p["gk"], p.get("g") == "sp")
                worked[src] = True
            except SourceError as e:
                warnings.append(f"{tag}: {SRC_NAME[src]} skipped ({e})")
                continue
            print(f"    {SRC_NAME[src]}: {'$%s' % format(sv, ',.2f') if sv else 'no price'} | sales {n}")
            if sv and sv > 0:
                comps[src], sales[src] = round(sv, 2), n
        final = combine(comps) if comps else v
        if comps:
            spread = max(comps.values()) / min(comps.values())
            print(f"    answer ${final:,.2f} from {', '.join(SRC_NAME[k] for k in comps)} (spread {spread:.2f}x)")
            if spread > SPREAD_MAX:
                problems.append(f"{tag}: sources disagree by {spread:.1f}x {comps}; check the card ids and grade, or pick another card")
            elif spread > SPREAD_WARN:
                warnings.append(f"{tag}: sources differ by {spread:.1f}x {comps}")
        row = {"pick": p, "card": c, "v": final, "vol": vol, "comps": comps, "sales": sales, "updated": pr.get("updated")}
        rows.append(row)
        if vol < MIN_VOLUME:
            problems.append(f"{tag}: only {vol} recent sales (need {MIN_VOLUME})")
        if any(b < a * 0.9 for a, b in zip(seq, seq[1:])):
            problems.append(f"{tag}: grade prices out of order {seq}, value looks unreliable")
        if not c.get("imageUrl"):
            problems.append(f"{tag}: no card image")
        if p.get("gk") != "loose" and p.get("gk") not in GRADE:
            problems.append(f"{tag}: unknown grade key {p.get('gk')}")
    if any(worked.values()):  # an extra source is up tonight, so hold every card to it
        for r in rows:
            if len(r["comps"]) < MIN_SOURCES:
                problems.append(f"#{r['pick'].get('name')}: priced by {len(r['comps'])} source(s), need {MIN_SOURCES}; add its ch or pc id")
    else:
        warnings.append("CardHedge and PriceCharting gave no prices tonight; answers are HCI only")
    if warnings:
        print("\nWarnings:\n  " + "\n  ".join(warnings))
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
               "img": c["imageUrl"], "f": p["f"], "src": p["src"], "hci": p["hci"], "hciUrl": c.get("hciUrl"),
               "comps": r["comps"]}  # each source's price; v is their median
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
    elif a[:1] in (["probe-ch"], ["probe-pc"]) and len(a) >= 2:
        try:
            probe_ch(a[1]) if a[0] == "probe-ch" else probe_pc(a[1], a[2:3] == ["sports"])
        except SourceError as e:
            raise SystemExit(str(e))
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
