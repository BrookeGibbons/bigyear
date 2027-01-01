"""Runs update.py against a pretend eBird server. python tests/test_update.py"""
import json, os, re, subprocess, sys, tempfile, threading
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from urllib.parse import urlparse
ROOT = Path(__file__).resolve().parent.parent
TAXA = [dict(speciesCode=c, comName=n, sciName=n, category=k, taxonOrder=i, **({"reportAs": r} if r else {}))
        for i, (c, n, k, r) in enumerate([("magpie", "Magpie", "species", None), ("magwa", "Magpie (WA)", "issf", "magpie"),
            ("galah", "Galah", "species", None), ("ducksp", "duck sp.", "spuh", None), ("hyb", "Duck hybrid", "hybrid", None),
            ("parrot", "Escaped Parrot", "species", None), ("emu", "Emu", "species", None), ("myna", "Bali Myna", "species", None)])]
def loc(code="AU-WA", hs=True):
    return dict(countryCode=code[:2], countryName="Country " + code[:2], subnational1Code=code, subnational1Name="State " + code,
                name="Herdsman Lake" if hs else "12 Secret St", latitude=-31.92345, longitude=115.80456, isHotspot=hs)
LISTS = {  # id: who, day, county, location, observations
    "S1": ("Ann Lee", "2027-01-01", "AU-WA-PER", loc(), [("magwa",), ("magpie",), ("ducksp",), ("hyb",), ("parrot", "X")]),
    "S2": ("ann  lee", "2027-01-02", "AU-WA-PER", loc(hs=False), [("galah", "N")]),
    "S3": ("Bob Ray", "2027-01-02", "AU-WA-PER", loc(), [("emu",)]),
    "S4": ("Ann Lee", "2027-01-03", "ID-BA", loc("ID-BA"), [("myna",)]),
    "S5": ("Ann Lee", "2027-01-10", "ID-BA", loc("ID-BA"), [("emu",)]),
    "S9": ("Someone Else", "2027-01-02", "AU-WA-PER", loc(), [("emu",)])}
busy = True; limited = False; hits = []; fail = set(); down = []
class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        p = urlparse(self.path).path; hits.append(p)
        if limited: self.send_response(429); self.end_headers(); return
        if any(k in p for k in down): self.send_response(503); self.end_headers(); return
        if p in fail: fail.discard(p); self.send_response(503); self.end_headers(); return
        if "taxonomy" in p: out = TAXA
        elif "/region/list/" in p: out = [{"code": c} for c in {"AU": ["AU-WA", "AU-NT"], "AU-WA": ["AU-WA-PER", "AU-WA-ALB"]}[p.split("/")[-1][:-5]]]
        elif "/region/info/" in p: out = {"result": "Name " + p.split("/")[-1]}
        elif "/checklist/view/" in p:
            s = p.split("/")[-1]; w, d, c, l, o = LISTS[s]
            out = dict(subId=s, obsDt=d + " 07:30", subnational1Code=l["subnational1Code"], durationHrs=1.5, effortDistanceKm=2, allObsReported=True,
                       numSpecies=len(o), obs=[dict(speciesCode=x[0], present=False, howManyStr="2", **({"exoticCategory": x[1]} if len(x) > 1 else {})) for x in o])
        else:
            r, y, m, d = re.search(r"lists/([^/]+)/(\d+)/(\d+)/(\d+)", p).groups(); day = f"{y}-{int(m):02}-{int(d):02}"
            out = [dict(subId=s, userDisplayName=v[0], loc=v[3]) for s, v in LISTS.items() if v[1] == day and v[2].startswith(r)]
            if busy and r in ("AU", "AU-WA"): out = [x for x in out if day >= "2027-01-12"] + [dict(subId=f"S{1200 - i}", userDisplayName="Stranger", loc=loc()) for i in range(200)]; out = out[:200]
        self.send_response(200); self.end_headers(); self.wfile.write(json.dumps(out).encode())
srv = HTTPServer(("127.0.0.1", 0), H); threading.Thread(target=srv.serve_forever, daemon=True).start()
tmp = Path(tempfile.mkdtemp())
cfg = dict(season=2027, title="T", countries=["AU"], trips=[{"code": "ID", "from": "2027-01-02", "to": "2027-01-05"}], extraChecklists=[],
           people=[dict(name="Ann", org="X", ebirdName="Ann Lee"), dict(name="Bob", org="Y", ebirdName="")])
def run(today, ok=True):
    (tmp / "c.json").write_text(json.dumps(cfg))
    r = subprocess.run([sys.executable, ROOT / "update.py", "--config", tmp / "c.json", "--state", tmp / "d.json", "--out", tmp / "pub.json", "--today", today], capture_output=True, text=True,
        env={**os.environ, "EBIRD_KEY": "k", "EBIRD_PAUSE": "0", "EBIRD_RETRY": "0", "EBIRD_MAX": "1000", "EBIRD_API": f"http://127.0.0.1:{srv.server_port}", "NO_PROXY": "127.0.0.1", "no_proxy": "127.0.0.1"})
    assert (r.returncode == 0) == ok, r.stdout + r.stderr
    return json.loads((tmp / "d.json").read_text())
d = run("2027-01-03"); sp = {(c["p"], c["d"]): c["sp"] for c in d["checklists"]}
assert sp == {("ann", "2027-01-01"): ["magpie"], ("ann", "2027-01-02"): ["galah"], ("ann", "2027-01-03"): ["myna"]}, sp
text = json.dumps(d); assert "Secret" not in text and '"S2"' not in text and "-31.9," in text, "personal locations must be blurred"
cfg["people"][1]["ebirdName"] = "Bob Ray"; fail.add("/product/checklist/view/S3")
d = run("2027-01-12"); got = [(c["p"], c["d"]) for c in d["checklists"]]
assert ("bob", "2027-01-02") in got, "late joiners are backfilled, after a retry"
assert ("ann", "2027-01-10") not in got, "outside trip dates"
del LISTS["S3"]; cfg["extraChecklists"] = [{"id": "S1", "person": "Bob"}, {"id": "S2", "person": "Bob"}]
LISTS["S2006"] = ("Ann Lee", "2027-01-12", "AU-WA-ALB", loc(), [("emu",)]); 
d = run("2027-01-13"); d = run("2027-01-13")
assert sum(c["p"] == "bob" and c["sp"] == ["magpie"] for c in d["checklists"]) == 1, "extra credited once"
assert sum(c["p"] == "ann" and c["sp"] == ["magpie"] for c in d["checklists"]) == 1, "original kept"
assert sorted(c["p"] for c in d["checklists"] if c["sp"] == ["galah"]) == ["ann", "bob"], "personal-location original kept"
assert any(c["d"] == "2027-01-12" for c in d["checklists"])
del LISTS["S2006"]; d = run("2027-01-13"); assert not any(c["d"] == "2027-01-12" for c in d["checklists"]), "deleted checklist removed"
before = (tmp / "d.json").read_text(); cfg["extraChecklists"] = [{"id": "S1", "person": "Nobody"}]; run("2027-01-13", ok=False)
assert (tmp / "d.json").read_text() == before, "a failed run leaves the data alone"
pub = json.loads((tmp / "pub.json").read_text()); blob = json.dumps(pub)
assert "checklists" not in pub and "S1" not in blob and "Herdsman" not in blob and "07:30" not in blob, "only summaries are published"
ann = [g for g in pub["summary"] if g["p"] == "ann" and g["r"] == "AU-WA"][0]
assert ann["first"] == {"magpie": "2027-01-01", "galah": "2027-01-02"} and ann["lists"] == 2 and ann["hrs"] == 3, ann
assert {(c["lat"], c["lng"]) for c in pub["cells"] if c["r"] == "AU-WA"} == {(-32, 116)}, pub["cells"]
# eBird goes down partway: keep what we have, publish it, and carry on from that day next time
cfg["extraChecklists"] = [{"id": "S1", "person": "Bob"}]; had = len(run("2027-01-13")["checklists"])
LISTS["S2007"] = ("Ann Lee", "2027-01-14", "AU-WA-PER", loc(), [("emu",)]); down[:] = ["2027/1/14", "checklist/view/S1"]
d = run("2027-01-20"); assert d["scannedTo"] == "2027-01-13" and len(d["checklists"]) == had, d["scannedTo"]
down.clear(); d = run("2027-01-20"); assert d["scannedTo"] == "2027-01-20" and len(d["checklists"]) == had + 1
before = (tmp / "pub.json").read_text(); down[:] = ["taxonomy"]; (tmp / "taxonomy.json").unlink(); run("2027-01-20", ok=False); assert (tmp / "pub.json").read_text() == before
down.clear(); run("2027-01-21"); hits.clear(); run("2027-01-21"); assert len(hits) < 12, f"a repeat run should be light: {hits}"
limited = True; hits.clear(); d = run("2027-01-23"); assert len(hits) == 2 and d["scannedTo"] == "2027-01-21", "stops promptly on 429"
limited = False; assert run("2027-01-23")["scannedTo"] == "2027-01-23"
print("All updater tests passed")
