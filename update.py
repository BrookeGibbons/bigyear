#!/usr/bin/env python3
"""Collect the group's public eBird checklists and write summaries to docs/data.json.

The checklist records stay in .state/ (never committed or published). Only derived
summaries go on the website: first-seen dates, totals and a coarse map.

Needs only Python 3.9+ and a free eBird API key in the EBIRD_KEY environment variable.
  python update.py            last 3 days (14 on Mondays), plus any days missed since the last run
  python update.py --days 60  look further back, e.g. after someone joins late
"""
import argparse, datetime as dt, hashlib, http.client, json, os, sys, time
import urllib.error, urllib.parse, urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent
API = os.environ.get("EBIRD_API", "https://api.ebird.org/v2")
RETRY = float(os.environ.get("EBIRD_RETRY", "3"))
PAUSE = float(os.environ.get("EBIRD_PAUSE", "0.25"))  # be gentle with eBird's servers
CAP = 200  # the most checklists eBird returns for one region and day
BUDGET = float(os.environ.get("EBIRD_MINUTES", "30")) * 60  # then save what we have; the next run carries on
started = time.monotonic()
calls = 0


class EbirdTrouble(Exception):
    """eBird is slow or not answering."""


def get(path, **params):
    """GET one eBird endpoint. Retries hiccups; raises if it still fails."""
    global calls
    url = f"{API}/{path}" + ("?" + urllib.parse.urlencode(params) if params else "")
    for attempt in range(4):
        if time.monotonic() - started > BUDGET:
            raise EbirdTrouble(f"time limit of {BUDGET / 60:.0f} minutes reached")
        time.sleep(PAUSE)
        calls += 1
        if calls % 25 == 0:
            print(f"  {calls} requests in {(time.monotonic() - started) / 60:.1f} min, now on {path}")
        try:
            req = urllib.request.Request(url, headers={"X-eBirdApiToken": os.environ["EBIRD_KEY"]})
            with urllib.request.urlopen(req, timeout=30) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            if e.code in (401, 403):
                sys.exit("eBird rejected the API key. Check the EBIRD_KEY secret.")
            if e.code not in (429, 500, 502, 503, 504):
                raise
            problem = f"eBird answered with error {e.code}"
        except (OSError, ValueError, http.client.HTTPException) as e:  # no answer, or a broken one
            problem = f"no proper answer from eBird ({e})"
        if attempt < 3:
            print(f"  {problem}; trying again")
            time.sleep(RETRY * 2 ** attempt)
    raise EbirdTrouble(problem)


def norm(name):
    return " ".join((name or "").split()).casefold()


_children = {}


def children(region):
    """States in a country, or counties in a state."""
    if region not in _children:
        kind = {0: "subnational1", 1: "subnational2"}.get(region.count("-"))
        _children[region] = [r["code"] for r in get(f"ref/region/list/{kind}/{region}.json")] if kind else []
    return _children[region]


def feed(region, day):
    """All checklists for a region and day. Splits busy regions. Returns (rows, complete)."""
    rows = get(f"product/lists/{region}/{day.year}/{day.month}/{day.day}", maxResults=CAP)
    if len(rows) < CAP:
        return rows, True
    found, complete = {r["subId"]: r for r in rows}, True
    kids = children(region)
    if not kids:
        print(f"  note: {region} on {day} hit eBird's {CAP}-checklist limit; some may be missing")
        return rows, False
    for kid in kids:
        sub, ok = feed(kid, day)
        complete &= ok
        found.update({r["subId"]: r for r in sub})
    return list(found.values()), complete


def region_name(code, cache):
    if code not in cache:
        cache[code] = get(f"ref/region/info/{code}", regionNameFormat="nameonly")["result"]
    return cache[code]


def place(loc, regions):
    """Where a checklist was. Only hotspots keep their name and exact position."""
    country, state = loc["countryCode"], loc.get("subnational1Code") or ""
    regions.setdefault(country, loc.get("countryName") or country)
    if state:
        regions.setdefault(state, loc.get("subnational1Name") or state)
    lat, lng = loc.get("latitude", loc.get("lat")), loc.get("longitude", loc.get("lng"))
    hotspot = bool(loc.get("isHotspot"))
    out = {"c": country, "r": state, "hs": hotspot,
           "loc": loc.get("name") or loc.get("locName") if hotspot else "Personal location"}
    if lat is not None and lng is not None:
        out["lat"], out["lng"] = (round(lat, 4), round(lng, 4)) if hotspot else (round(lat, 1), round(lng, 1))
    return out


def countable(obs, taxa):
    """Species codes that count: subspecies roll up; hybrids, 'sp.' and escapees don't count."""
    codes = set()
    for o in obs or []:
        if o.get("exoticCategory") == "X":  # eBird's "present" field is not a yes/no for the bird, so ignore it
            continue
        t = taxa.get(o["speciesCode"])
        if not t:
            continue
        code = t["speciesCode"] if t["category"] == "species" else t.get("reportAs")
        if code in taxa and taxa[code]["category"] == "species":
            codes.add(code)
    return sorted(codes)


def public_id(sub_id, hotspot):
    """Keep eBird's ID (and so a link) for hotspots only; personal locations get a scrambled one."""
    return sub_id if hotspot else "p" + hashlib.sha256(sub_id.encode()).hexdigest()[:14]


def summarise(lists):
    """Turn checklists into per-person, per-state summaries. No checklist records leave here."""
    groups, cells = {}, {}
    for c in lists:
        g = groups.setdefault((c["p"], c["c"], c["r"]), {"p": c["p"], "c": c["c"], "r": c["r"], "first": {}, "days": {},
                              "lists": 0, "full": 0, "hrs": 0, "km": 0, "sum": 0, "big": [0, ""]})
        for s in c["sp"]:
            g["first"][s] = min(c["d"], g["first"].get(s, c["d"]))
        g["days"][c["d"]] = g["days"].get(c["d"], 0) + 1
        g["lists"] += 1
        g["full"] += c["full"]
        g["hrs"] = round(g["hrs"] + c["hrs"], 1)
        g["km"] = round(g["km"] + c["km"], 1)
        g["sum"] += len(c["sp"])
        if len(c["sp"]) > g["big"][0]:
            g["big"] = [len(c["sp"]), c["d"]]
        if c.get("lat") is not None:  # half-degree squares, roughly 50 km
            key = (c["p"], c["c"], c["r"], round(c["lat"] * 2) / 2, round(c["lng"] * 2) / 2)
            cells.setdefault(key, set()).update(c["sp"])
    return {"summary": list(groups.values()),
            "cells": [dict(zip(("p", "c", "r", "lat", "lng"), k), n=len(v)) for k, v in cells.items()]}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--days", type=int, help="how many days back to look")
    ap.add_argument("--today", type=dt.date.fromisoformat, help=argparse.SUPPRESS)
    ap.add_argument("--config", type=Path, default=ROOT / "config.json")
    ap.add_argument("--out", type=Path, default=ROOT / "docs" / "data.json")
    ap.add_argument("--state", type=Path, default=ROOT / ".state" / "checklists.json")
    args = ap.parse_args()
    if not os.environ.get("EBIRD_KEY"):
        sys.exit("Set the EBIRD_KEY environment variable to your eBird API key first.")

    cfg = json.loads(args.config.read_text(encoding="utf-8"))
    old = json.loads(args.state.read_text(encoding="utf-8")) if args.state.exists() else {}
    if old.get("season") != cfg["season"]:
        old = {}
    season_start, season_end = dt.date(cfg["season"], 1, 1), dt.date(cfg["season"], 12, 31)
    now = dt.datetime.now(dt.timezone.utc)
    today = args.today or (now + dt.timedelta(hours=13)).date()  # already tomorrow in eastern Australia?
    last_day = min(today, season_end)

    people, wanted = [], {}
    for p in cfg["people"]:
        pid = norm(p["name"]).replace(" ", "-")
        ebird = norm(p.get("ebirdName"))
        if ebird in wanted:
            sys.exit(f"Two people share the eBird name {p['ebirdName']!r}.")
        if ebird:
            wanted[ebird] = pid
        people.append({"id": pid, "name": p["name"], "org": p.get("org", ""),
                       "username": p.get("username", ""), "joined": bool(ebird)})

    # Someone whose eBird name is new (or changed) needs the whole season checked.
    matched = {pid: name for name, pid in wanted.items()}
    newcomers = [pid for pid, name in matched.items() if old.get("matched", {}).get(pid) != name]
    span = args.days or (14 if today.weekday() == 0 else 3)
    first = last_day - dt.timedelta(days=span - 1)
    if old.get("scannedTo"):
        first = min(first, dt.date.fromisoformat(old["scannedTo"]) - dt.timedelta(days=2))
    if newcomers or not old.get("scannedTo"):
        first = season_start
    if old.get("resume"):  # the last run stopped early
        first = min(first, dt.date.fromisoformat(old["resume"]))
    first = max(first, season_start)

    regions = dict(old.get("regions", {}))
    lists = {c["id"]: c for c in old.get("checklists", []) if matched.get(c["p"]) == old.get("matched", {}).get(c["p"])}

    print("Loading eBird's species list")
    taxa = {t["speciesCode"]: t for t in get("ref/taxonomy/ebird", fmt="json", locale="en_AU")}

    def add(sub_id, pid, where):
        v = get(f"product/checklist/view/{sub_id}")
        if not v["obsDt"].startswith(str(cfg["season"])):
            return None
        if where is None:  # an extra checklist: eBird doesn't give its position here
            state = v["subnational1Code"]
            country = state.split("-")[0]
            region_name(country, regions), region_name(state, regions)
            where = {"c": country, "r": state, "hs": False, "loc": "Location not shown"}
        row = {"id": public_id(sub_id, where["hs"]), "p": pid, "d": v["obsDt"][:10], "t": v["obsDt"][11:16],
               **where, "hrs": round(v.get("durationHrs") or 0, 2), "km": round(v.get("effortDistanceKm") or 0, 2),
               "full": bool(v.get("allObsReported")), "sp": countable(v.get("obs"), taxa)}
        # eBird gives its own species count, so check ours against it.
        theirs, ours = v.get("numSpecies"), len(row["sp"])
        if theirs is not None and abs(theirs - ours) > max(2, theirs * 0.1):
            sample = (v.get("obs") or [{}])[0]
            flags = {k: sample.get(k) for k in ("speciesCode", "present", "exoticCategory", "howManyStr")}
            print(f"::warning::eBird counts {theirs} species on a checklist but we counted {ours}. First entry: {flags}")
        lists[row["id"]] = row
        return row["id"]

    def scan(day):
        areas = list(cfg.get("countries", []))
        areas += [t["code"] for t in cfg.get("trips", []) if t["from"] <= day.isoformat() <= t["to"]]
        for area in dict.fromkeys(areas):
            rows, complete = feed(area, day)
            seen = set()
            for r in rows:
                pid = wanted.get(norm(r.get("userDisplayName")))
                if pid:
                    seen.add(add(r["subId"], pid, place(r["loc"], regions)))
            if complete:  # drop checklists that were deleted, hidden or moved to another day
                for cid, c in list(lists.items()):
                    if (c["d"] == day.isoformat() and cid not in seen and not c.get("extra")
                            and (c["c"] == area or c["r"] == area)):
                        del lists[cid]
            print(f"{day} {area}: {len(rows)} checklists, {len(seen - {None})} from the group")

    day, stopped = first, None
    try:
        while day <= last_day:
            scan(day)
            day += dt.timedelta(days=1)
    except EbirdTrouble as e:
        stopped = day.isoformat()
        print(f"::warning::Stopped early on {day}: {e}. Saving what was found; the next run carries on from there.")

    extras = {c["id"]: c for c in lists.values() if c.get("extra")}
    for c in [c for c in lists.values() if c.get("extra")]:
        del lists[c["id"]]
    for x in cfg.get("extraChecklists", []):
        pid = norm(x["person"]).replace(" ", "-")
        if pid not in {p["id"] for p in people}:
            sys.exit(f"extraChecklists: nobody is called {x['person']!r}.")
        # The same checklist can be credited to several people, so the ID includes the person.
        before = dict(lists)
        try:
            cid = add(x["id"], pid, None)
        except EbirdTrouble as e:  # keep the copy from last time
            print(f"::warning::Couldn't check extra checklist {x['id']}: {e}")
            kept = f"{public_id(x['id'], False)}-{pid}"
            if kept in extras:
                lists[kept] = extras[kept]
            continue
        if cid:
            row = lists.pop(cid)
            if cid in before:  # keep the original observer's copy
                lists[cid] = before[cid]
            row.update(id=f"{cid}-{pid}", extra=True)
            lists[row["id"]] = row

    used = {s for c in lists.values() for s in c["sp"]}
    species = {s: {"n": taxa[s]["comName"], "s": taxa[s]["sciName"], "o": taxa[s]["taxonOrder"]}
               if s in taxa else old["species"][s] for s in sorted(used)}
    state = {"season": cfg["season"], "title": cfg["title"], "updated": now.isoformat(timespec="minutes"),
            "scannedTo": last_day.isoformat(), "resume": stopped, "matched": matched, "people": people, "regions": regions,
            "species": species, "checklists": sorted(lists.values(), key=lambda c: (c["d"], c["t"], c["id"]))}
    public = {k: state[k] for k in ("season", "title", "updated", "scannedTo", "people", "regions", "species")}
    public |= {"source": "Summaries derived from eBird.org data", "terms": "https://www.birds.cornell.edu/home/ebird-data-access-terms-of-use/"}
    public |= summarise(state["checklists"])
    for path, data in ((args.state, state), (args.out, public)):
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_suffix(".tmp")
        tmp.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        tmp.replace(path)

    print(f"\nDone: {len(lists)} checklists, {len(species)} species, {calls} requests to eBird")
    for p in people:
        n = sum(c["p"] == p["id"] for c in lists.values())
        print(f"  {p['name']}: " + (f"{n} checklists" if n else "nothing found yet" if p["joined"] else "no eBird name set"))


if __name__ == "__main__":
    main()
