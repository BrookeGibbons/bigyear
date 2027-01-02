#!/usr/bin/env python3
"""Collect the group's public eBird checklists and write summaries to docs/data.json.

The checklist records stay in .state/ (never committed or published). Only derived
summaries go on the website: first-seen dates, totals and a coarse map.

Needs only Python 3.9+ and a free eBird API key in the EBIRD_KEY environment variable.
  python update.py            last 3 days (14 once each Monday), plus any days missed since the last run
  python update.py --days 60  look further back, e.g. for checklists entered very late

eBird limits how many requests it will answer. This asks slowly, caps each run, and stops
when eBird says so; the next run carries on from there. Please don't raise the limits.
"""
import argparse, datetime as dt, hashlib, http.client, json, os, re, sys, time
import urllib.error, urllib.parse, urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent
API = os.environ.get("EBIRD_API", "https://api.ebird.org/v2")
RETRY = float(os.environ.get("EBIRD_RETRY", "3"))
PAUSE = float(os.environ.get("EBIRD_PAUSE", "1.5"))  # seconds between requests
MAX_REQUESTS = int(os.environ.get("EBIRD_MAX", "200"))  # per run
CAP = 200  # the most checklists eBird returns for one region and day
started = time.monotonic()
calls = 0
trip_left = None  # counts down while checking trips
limited = False  # set once eBird tells us to stop


class EbirdTrouble(Exception):
    """eBird is slow or not answering."""


def get(path, **params):
    """GET one eBird endpoint, slowly. Backs off, then stops, if eBird is busy or says we ask too much."""
    global calls, limited, trip_left
    url = f"{API}/{path}" + ("?" + urllib.parse.urlencode(params) if params else "")
    for attempt in range(3):
        if limited:
            raise EbirdTrouble("eBird asked us to slow down")
        if calls >= MAX_REQUESTS:
            raise EbirdTrouble(f"reached this run's limit of {MAX_REQUESTS} requests")
        if trip_left is not None and path.startswith("product/lists"):
            if trip_left <= 0:
                raise TripBudget()
            trip_left -= 1
        time.sleep(PAUSE)
        calls += 1
        if calls % 25 == 0:
            print(f"  {calls} requests in {(time.monotonic() - started) / 60:.1f} min, now on {path}")
        wait = RETRY * 2 ** attempt
        try:
            req = urllib.request.Request(url, headers={"X-eBirdApiToken": os.environ["EBIRD_KEY"]})
            with urllib.request.urlopen(req, timeout=30) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            if e.code in (401, 403):
                sys.exit("eBird rejected the API key. Check the EBIRD_KEY secret.")
            if e.code == 429:
                asked = e.headers.get("Retry-After") or ""
                wait = int(asked) if asked.isdigit() else RETRY * 20
                problem = "eBird says we're sending too many requests (error 429)"
                if attempt or wait > 300:  # one polite wait, then leave it for the next run
                    limited = True
                    raise EbirdTrouble(problem)
            elif e.code in (500, 502, 503, 504):
                problem = f"eBird answered with error {e.code}"
            else:
                raise
        except (OSError, ValueError, http.client.HTTPException) as e:  # no answer, or a broken one
            problem = f"no proper answer from eBird ({e})"
        if attempt < 2:
            print(f"  {problem}; waiting {wait:.0f} seconds")
            time.sleep(wait)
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


def feed(region, day, seen, split, thorough):
    """Checklists for a region and day, newest submissions first. Returns (rows, floor):
    every checklist numbered from floor upwards is in rows, so a known one that isn't has gone.

    eBird returns at most 200. Because we look every few hours, the newest 200 normally reach back to
    what we saw last time, so nothing is missed. If they don't, busy regions can be split into smaller ones.
    """
    path, key = f"product/lists/{region}/{day.year}/{day.month}/{day.day}", f"{region} {day}"
    rows = get(path, maxResults=CAP, sortKey="creation_dt")
    ids = [int(r["subId"][1:]) for r in rows]
    last = None if thorough else seen.get(key)
    if len(rows) < CAP:
        seen[key] = max(ids + [seen.get(key) or 0])
        return rows, 0
    newest_first = sum(a > b for a, b in zip(ids, ids[1:])) > 0.8 * len(ids)
    if last and newest_first and min(ids) <= last:
        seen[key] = max(ids + [last])
        return rows, min(ids)
    if not newest_first:
        print(f"  note: eBird didn't list {region} newest first, so this check is less reliable")
    found, floor = {r["subId"]: r for r in rows}, 0
    kids = children(region) if split else []
    if trip_left is not None and len(kids) > max(0, trip_left - 1):
        kids = []  # too many parts for a trip: take the lighter check instead
    if kids:
        for kid in kids:
            sub, low = feed(kid, day, seen, split, thorough)
            floor = max(floor, low)
            found.update({r["subId"]: r for r in sub})
    else:
        floor = float("inf")
        found.update({r["subId"]: r for r in get(path, maxResults=CAP, sortKey="obs_dt")})
        print(f"  note: {region} on {day} is very busy; some checklists may be missing")
    seen[key] = max(ids)
    return list(found.values()), floor


TRIP_BUDGET = int(os.environ.get("EBIRD_TRIP_MAX", "90"))  # requests per run for all trips together
CODE = re.compile(r"[A-Z]{2}(-[A-Z0-9]{1,3}(-[A-Z0-9]{2,3})?)?")


class TripBudget(Exception):
    """Trips have used their share of this run."""


def load_trips(cfg, old):
    """Trips from config.json plus those people add on the site. Bad entries are skipped."""
    found, url, code = list(cfg.get("trips", [])), cfg.get("tripsUrl"), os.environ.get("TRIPS_CODE")
    shared = old.get("sharedTrips", [])
    if url and code:
        try:
            body = json.dumps({"action": "list", "code": code}).encode()
            req = urllib.request.Request(url, data=body, headers={"Content-Type": "text/plain"})
            with urllib.request.urlopen(req, timeout=40) as r:
                answer = json.load(r)
            if not answer.get("ok"):
                raise ValueError(answer.get("error"))
            shared = [{k: t[k] for k in ("code", "from", "to")} for t in answer["trips"]]
        except (OSError, ValueError, KeyError, TypeError, http.client.HTTPException) as e:
            print(f"::warning::Couldn't read the trips list ({e}). Using the last copy.")
    elif url:
        print("::warning::Add the TRIPS_CODE secret so trips from the website can be read.")
    good = {}
    for t in found + shared:
        try:
            a, b = dt.date.fromisoformat(t["from"]), dt.date.fromisoformat(t["to"])
            if CODE.fullmatch(t["code"]) and dt.timedelta(0) <= b - a <= dt.timedelta(days=366):
                good[f"{t['code']} {a} {b}"] = (t["code"], a, b)
        except (KeyError, TypeError, ValueError):
            pass
    return good, shared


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


INAT = os.environ.get("INAT_API", "https://api.inaturalist.org/v1")
INAT_PAUSE = float(os.environ.get("INAT_PAUSE", "1.1"))  # iNaturalist asks for about one request a second
LICENCES = {"cc0", "cc-by", "cc-by-nc", "cc-by-sa", "cc-by-nc-sa"}  # free to reuse here with credit


def inat(path, **params):
    time.sleep(INAT_PAUSE)
    req = urllib.request.Request(f"{INAT}/{path}?" + urllib.parse.urlencode(params),
                                 headers={"User-Agent": "BigYearLeaderboard (github.com/BrookeGibbons/bigyear)"})
    with urllib.request.urlopen(req, timeout=20) as r:
        return json.load(r)["results"]


def find_photo(name, sci):
    """An openly licensed photo of a species from iNaturalist, or None."""
    birds = [t for t in inat("taxa", q=sci, rank="species", is_active="true", per_page=5)
             if t.get("iconic_taxon_name") == "Aves"]
    taxon = next((t for t in birds if sci.lower() in (t["name"].lower(), (t.get("matched_term") or "").lower())), None)
    if not taxon:
        return None

    def usable(p):
        return p and p.get("license_code") in LICENCES and not p.get("flags") and "/square." in (p.get("square_url") or p.get("url") or "")

    photo = taxon.get("default_photo")
    if not usable(photo):
        full = inat(f"taxa/{taxon['id']}")
        photo = next((p["photo"] for p in (full[0].get("taxon_photos") or []) if usable(p["photo"])), None) if full else None
    if not photo:
        return None
    return {"id": photo["id"], "u": photo.get("square_url") or photo["url"], "by": photo["attribution"], "lic": photo["license_code"]}


def add_photos(species, photos, today):
    """Look up photos for new species only. Trouble here never stops the leaderboard."""
    old = (today - dt.timedelta(days=30)).isoformat()
    todo = [s for s in species if s not in photos or ("u" not in photos[s] and photos[s]["t"] < old)]
    for code in todo[:120]:
        try:
            photos[code] = find_photo(species[code]["n"], species[code]["s"]) or {"t": today.isoformat()}
        except (OSError, ValueError, KeyError, TypeError, http.client.HTTPException) as e:
            print(f"::warning::Photos stopped early ({e}). The next run will carry on.")
            break
    if todo:
        print(f"Photos: {sum('u' in photos.get(s, {}) for s in species)} of {len(species)} species")
    for code, sp in species.items():
        if "u" in photos.get(code, {}):
            sp["ph"] = photos[code]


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


def counties(args):
    """County names for the trips tab, in the three countries where states are very busy. Refreshed yearly."""
    saved = args.state.with_name("counties.json")
    found = json.loads(saved.read_text(encoding="utf-8")) if saved.exists() else {}
    week_ago = time.time() - 7 * 86400
    for country in ("US", "CA", "AU"):
        if country not in found and not limited and found.get("failed", 0) < week_ago:
            try:
                found[country] = {r["code"]: r["name"] for r in get(f"ref/region/list/subnational2/{country}.json")}
            except (EbirdTrouble, KeyError, urllib.error.HTTPError) as e:
                found["failed"] = time.time()
                print(f"  note: no county list for {country} yet ({e})")
    for path in (saved, args.out.with_name("counties.json")):
        path.write_text(json.dumps(found, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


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
                       "username": p.get("username", ""), "profile": p.get("profile", ""), "joined": bool(ebird)})

    # Someone whose eBird name is new (or changed) needs the whole season checked.
    matched = {pid: name for name, pid in wanted.items()}
    newcomers = [pid for pid, name in matched.items() if old.get("matched", {}).get(pid) != name]
    deep = today.weekday() == 0 and old.get("deep") != today.isoformat()
    recent = last_day - dt.timedelta(days=(14 if deep else 3) - 1)
    if old.get("scannedTo"):
        recent = min(recent, dt.date.fromisoformat(old["scannedTo"]) - dt.timedelta(days=2))
    recent = max(recent, season_start)
    # Going back over older days: newcomers, a request for more days, or finishing an earlier job.
    starts = [dt.date.fromisoformat(d) for d in (old.get("backfillFrom"), old.get("resume")) if d]
    if newcomers or not old.get("scannedTo"):
        starts.append(season_start)
    if args.days:
        starts.append(last_day - dt.timedelta(days=args.days - 1))
    back = max(min(starts), season_start) if starts else None
    _children.update(old.get("children", {}))
    horizon = (last_day - dt.timedelta(days=20)).isoformat()
    seen_ids = {k: v for k, v in old.get("seenIds", {}).items() if k[-10:] >= horizon}

    regions = dict(old.get("regions", {}))
    lists = {c["id"]: c for c in old.get("checklists", []) if matched.get(c["p"]) == old.get("matched", {}).get(c["p"])}

    print("Loading eBird's species list")
    cache = args.state.with_name("taxonomy.json")
    if cache.exists() and time.time() - json.loads(cache.read_text(encoding="utf-8"))["at"] < 30 * 86400:
        taxa = json.loads(cache.read_text(encoding="utf-8"))["taxa"]
    else:
        try:
            full = get("ref/taxonomy/ebird", fmt="json", locale="en_AU")
        except EbirdTrouble as e:
            sys.exit(f"Couldn't start: {e}. Nothing was changed; the next run will try again.")
        keep = ("speciesCode", "comName", "sciName", "category", "taxonOrder", "reportAs")
        taxa = {t["speciesCode"]: {k: t[k] for k in keep if k in t} for t in full}
        cache.parent.mkdir(parents=True, exist_ok=True)
        cache.write_text(json.dumps({"at": time.time(), "taxa": taxa}, ensure_ascii=False), encoding="utf-8")

    def add(sub_id, pid, where, n=None):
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
               "full": bool(v.get("allObsReported")), "sp": countable(v.get("obs"), taxa), "n": n, "sid": int(sub_id[1:]), "checked": today.isoformat()}
        # eBird gives its own species count, so check ours against it.
        theirs, ours = v.get("numSpecies"), len(row["sp"])
        if theirs is not None and abs(theirs - ours) > max(2, theirs * 0.1):
            sample = (v.get("obs") or [{}])[0]
            flags = {k: sample.get(k) for k in ("speciesCode", "present", "exoticCategory", "howManyStr")}
            print(f"::warning::eBird counts {theirs} species on a checklist but we counted {ours}. First entry: {flags}")
        lists[row["id"]] = row
        return row["id"]

    home = cfg.get("home", ["AU-WA"])

    trips, shared = load_trips(cfg, old)
    trip_done = {k: v for k, v in old.get("tripDone", {}).items() if k in trips}
    global trip_left

    def scan(day, thorough):
        for area in dict.fromkeys(home + [s for c in cfg.get("countries", []) for s in children(c)]):
            scan_area(area, day, area in home, thorough)

    def scan_area(area, day, split, thorough):
        rows, floor = feed(area, day, seen_ids, split, thorough)
        ours = set()
        for r in rows:
            pid = wanted.get(norm(r.get("userDisplayName")))
            if not pid:
                continue
            where, n = place(r["loc"], regions), r.get("numSpecies")
            known = lists.get(public_id(r["subId"], where["hs"]))
            # Open a checklist when it's new or changed, and otherwise once a day to catch edits.
            if known and known["p"] == pid and known.get("n") == n and known.get("checked") == today.isoformat():
                ours.add(known["id"])
            else:
                ours.add(add(r["subId"], pid, where, n))
        for cid, c in list(lists.items()):  # drop checklists that were deleted, hidden or moved to another day
            if (c["d"] == day.isoformat() and cid not in ours and not c.get("extra")
                    and (c["c"] == area or c["r"] == area) and c.get("sid", 0) >= floor):
                del lists[cid]
        print(f"{day} {area}: {len(rows)} checklists, {len(ours - {None})} from the group")

    scanned_to, back_from = old.get("scannedTo"), back and back.isoformat()
    try:
        day = recent
        while day <= last_day and not (back and back <= recent):
            scan(day, False)
            day += dt.timedelta(days=1)
        if not (back and back <= recent):
            scanned_to = last_day.isoformat()
        while back and back <= last_day:
            scan(back, True)
            back += dt.timedelta(days=1)
            back_from = back.isoformat()
        scanned_to, back_from = last_day.isoformat(), None
        # Trips come last, with their own share of requests, so a busy place can't hold up everyone else.
        trip_left = TRIP_BUDGET
        try:
            for key, (area, a, b) in sorted(trips.items()):
                start = max(a, recent)
                while start <= min(b, last_day):
                    scan_area(area, start, True, False)
                    start += dt.timedelta(days=1)
            for key, (area, a, b) in sorted(trips.items()):  # days before a trip was added
                start = dt.date.fromisoformat(trip_done.get(key, a.isoformat()))
                while start <= min(b, last_day):
                    if start < recent:
                        scan_area(area, start, True, True)
                    start += dt.timedelta(days=1)
                    trip_done[key] = start.isoformat()
        except TripBudget:
            print("  note: trips have used their share of requests; the next run carries on")
        finally:
            trip_left = None
    except EbirdTrouble as e:
        deep = False
        print(f"::warning::Stopped early: {e}. Saving what was found; the next run carries on.")

    extras = {c["id"]: c for c in lists.values() if c.get("extra")}
    for c in [c for c in lists.values() if c.get("extra")]:
        del lists[c["id"]]
    for x in cfg.get("extraChecklists", []):
        pid = norm(x["person"]).replace(" ", "-")
        if pid not in {p["id"] for p in people}:
            sys.exit(f"extraChecklists: nobody is called {x['person']!r}.")
        # The same checklist can be credited to several people, so the ID includes the person.
        kept = f"{public_id(x['id'], False)}-{pid}"
        if extras.get(kept, {}).get("checked") == today.isoformat():
            lists[kept] = extras[kept]
            continue
        before = dict(lists)
        try:
            cid = add(x["id"], pid, None)
        except EbirdTrouble as e:  # keep the copy from last time
            print(f"::warning::Couldn't check extra checklist {x['id']}: {e}")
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
    for sp in species.values():
        sp.pop("ph", None)
    photos = dict(old.get("photos", {}))
    add_photos(species, photos, today)
    state = {"photos": photos, "sharedTrips": shared, "tripDone": trip_done, "season": cfg["season"], "title": cfg["title"], "updated": now.isoformat(timespec="minutes"),
            "scannedTo": scanned_to, "backfillFrom": back_from,
            "deep": today.isoformat() if deep else old.get("deep"), "seenIds": seen_ids, "children": _children, "matched": matched, "people": people, "regions": regions,
            "species": species, "checklists": sorted(lists.values(), key=lambda c: (c["d"], c["t"], c["id"]))}
    public = {k: state[k] for k in ("season", "title", "updated", "people", "regions", "species")}
    public["tripsUrl"] = cfg.get("tripsUrl", "")
    public["scannedTo"] = last_day.isoformat()
    public |= {"source": "Summaries derived from eBird.org data", "terms": "https://www.birds.cornell.edu/home/ebird-data-access-terms-of-use/"}
    public |= summarise(state["checklists"])
    for path, data in ((args.state, state), (args.out, public)):
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_suffix(".tmp")
        tmp.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        tmp.replace(path)

    counties(args)
    print(f"\nDone: {len(lists)} checklists, {len(species)} species, {calls} requests to eBird")
    for p in people:
        n = sum(c["p"] == p["id"] for c in lists.values())
        print(f"  {p['name']}: " + (f"{n} checklists" if n else "nothing found yet" if p["joined"] else "no eBird name set"))


if __name__ == "__main__":
    main()
