#!/usr/bin/env python3
"""Put the day's cards on the site. Run at 11:48 PM Eastern by .github/workflows/release.yml.

  python3 -I tools/release.py            release the Eastern date it will be in LEAD minutes, if queued
                                         (at 11:48 PM that is tomorrow, so the deploy is live by midnight)
  python3 -I tools/release.py 2026-12-18 release that date (for tests and catch-up)

Moves queue/DATE.json (and any earlier dates still queued) into site/data/days.js,
which keeps the last KEEP_DAYS days for practice rounds. Tomorrow's cards stay in
queue/, which is never deployed. The page itself only shows a day from midnight Eastern.
Prints "released DATE" or "nothing to release" and never fails on an empty queue.
"""
import json, os, sys, datetime
from zoneinfo import ZoneInfo

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
QUEUE = os.path.join(ROOT, "queue")
DAYS_JS = os.path.join(ROOT, "site", "data", "days.js")
KEEP_DAYS = 21
# Leo (Dec 20): push at 11:48 PM Eastern, since the deploy takes about 10 minutes.
LEAD = datetime.timedelta(minutes=15)


def main():
    today = sys.argv[1] if len(sys.argv) > 1 else (datetime.datetime.now(ZoneInfo("America/New_York")) + LEAD).date().isoformat()
    datetime.date.fromisoformat(today)
    due = sorted(f[:-5] for f in os.listdir(QUEUE) if f.endswith(".json") and f[:-5] <= today) if os.path.isdir(QUEUE) else []
    if not due:
        print(f"nothing to release for {today}")
        return
    days = {}
    if os.path.exists(DAYS_JS):
        txt = open(DAYS_JS).read()
        days = json.loads(txt[txt.index("=") + 1:].rstrip().rstrip(";"))
    for d in due:
        q = json.load(open(os.path.join(QUEUE, f"{d}.json")))
        days[d] = {"asOf": q["asOf"], "cards": q["cards"]}
        os.remove(os.path.join(QUEUE, f"{d}.json"))
        print(f"released {d}")
    days = {d: days[d] for d in sorted(days)[-KEEP_DAYS:]}
    os.makedirs(os.path.dirname(DAYS_JS), exist_ok=True)
    with open(DAYS_JS, "w") as fh:
        fh.write("// Written by tools/release.py at midnight Eastern. Keys are Eastern dates.\n")
        fh.write("window.DAYS=" + json.dumps(days, ensure_ascii=False, indent=1) + ";\n")


if __name__ == "__main__":
    main()
