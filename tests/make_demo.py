"""Writes docs/demo.json: invented people and sightings, for previewing the site at ?demo"""
import json, random, sys, datetime as dt
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from update import summarise
random.seed(11)
W = """Black Swan|Australian Shelduck|Pacific Black Duck|Musk Duck|Blue-billed Duck|Hardhead|Grey Teal|Australasian Shoveler|Malleefowl|Brush Bronzewing|Common Bronzewing|Crested Pigeon|Laughing Dove|Pallid Cuckoo|Fan-tailed Cuckoo|Tawny Frogmouth|Eurasian Coot|Australasian Swamphen|Spotted Crake|Pied Stilt|Banded Stilt|Red-necked Avocet|Pied Oystercatcher|Sooty Oystercatcher|Red-capped Plover|Hooded Plover|Banded Lapwing|Ruddy Turnstone|Red Knot|Sanderling|Red-necked Stint|Curlew Sandpiper|Common Sandpiper|Grey-tailed Tattler|Common Greenshank|Silver Gull|Pacific Gull|Bridled Tern|Caspian Tern|Fairy Tern|Roseate Tern|Crested Tern|Little Penguin|Wedge-tailed Shearwater|Australasian Gannet|Little Pied Cormorant|Australian Pelican|White-necked Heron|Great Egret|White-faced Heron|Nankeen Night Heron|Glossy Ibis|Straw-necked Ibis|Osprey|Wedge-tailed Eagle|Little Eagle|Swamp Harrier|Whistling Kite|Sacred Kingfisher|Laughing Kookaburra|Rainbow Bee-eater|Nankeen Kestrel|Peregrine Falcon|Red-tailed Black Cockatoo|Carnaby's Black Cockatoo|Baudin's Black Cockatoo|Galah|Long-billed Corella|Regent Parrot|Red-capped Parrot|Western Rosella|Elegant Parrot|Rainbow Lorikeet|Purple-crowned Lorikeet|Rufous Treecreeper|Splendid Fairywren|Red-winged Fairywren|Southern Emu-wren|Western Spinebill|Brown Honeyeater|New Holland Honeyeater|Singing Honeyeater|Red Wattlebird|Western Wattlebird|Spotted Pardalote|Striated Pardalote|Western Gerygone|Yellow-rumped Thornbill|White-browed Scrubwren|Varied Sittella|Black-faced Cuckooshrike|Golden Whistler|Rufous Whistler|Grey Shrikethrush|Grey Butcherbird|Australian Magpie|Grey Currawong|Willie Wagtail|Grey Fantail|Magpie-lark|Australian Raven|Scarlet Robin|Western Yellow Robin|White-breasted Robin|Welcome Swallow|Tree Martin|Silvereye|Mistletoebird|Red-eared Firetail""".split("|")
E_ = """Australian Brushturkey|Wonga Pigeon|Eastern Koel|Sulphur-crested Cockatoo|Yellow-tailed Black Cockatoo|Australian King Parrot|Crimson Rosella|Eastern Rosella|Superb Lyrebird|Satin Bowerbird|Superb Fairywren|Eastern Spinebill|Noisy Miner|Eastern Whipbird|Pied Currawong|Eastern Yellow Robin|Bell Miner|Powerful Owl""".split("|")
I = """Bali Myna|Javan Kingfisher|Cave Swiftlet|Javan Pond Heron|Collared Kingfisher|Sooty-headed Bulbul|Scaly-breasted Munia|Javan Munia|Coppersmith Barbet|Spotted Dove|Brown-throated Sunbird|White-headed Munia""".split("|")
common = ["Silver Gull", "Australian Magpie", "Welcome Swallow", "Willie Wagtail", "Galah", "Australian Pelican", "Magpie-lark"]
names = W + E_ + I; code = {n: f"demo{i}" for i, n in enumerate(names)}
P = [("Wren Salter", "Team Heron", .92), ("Jay Moreton", "Team Tern", .86), ("Robin Achara", "Team Heron", .7), ("Martin Ng", "Team Osprey", .75), ("Ava Finch", "Team Osprey", .6), ("Phoebe Lark", "Team Tern", .5), ("Teal Okafor", "Team Osprey", .42), ("Kit Swift", "Team Heron", .3), ("Merle Dunn", "", .35)]
WA = [("Demo Lake", -31.93, 115.80), ("Demo Estuary", -32.58, 115.76), ("Demo Forest", -34.3, 116.1), ("Demo Coast", -35.03, 117.9), ("Demo Wheatbelt Reserve", -31.6, 117.5), ("Demo Mudflats", -17.98, 122.3)]
OTHER = {"AU-NSW": ("Demo Headland", -33.8, 151.2, E_ + common), "ID-BA": ("Demo Rice Fields", -8.5, 115.3, I)}
people = [dict(id=n.lower().replace(" ", "-"), name=n, org=o, username="", profile="https://ebird.org/profile/demo", joined=True) for n, o, _ in P] + [dict(id="sandy-piper", name="Sandy Piper", org="Team Tern", username="", joined=False)]
RARE = {"Spotted Crake": "martin-ng", "Malleefowl": "wren-salter", "Blue-billed Duck": "robin-achara", "Roseate Tern": "jay-moreton", "Peregrine Falcon": "merle-dunn", "Southern Emu-wren": "wren-salter", "Little Penguin": "phoebe-lark"}
lists = []; start = dt.date(2027, 1, 1)
for (n, o, keen) in P:
    pid = n.lower().replace(" ", "-"); skew = [random.random() for _ in W]
    for i in range(90):
        if random.random() > keen * .55 + (i == 0): continue
        for _ in range(random.choice([1, 1, 2])):
            reg, pool, hs = "AU-WA", None, random.random() > .25
            if pid in ("wren-salter", "ava-finch") and 20 < i < 28: reg = "AU-NSW"
            if pid in ("jay-moreton", "teal-okafor") and 50 < i < 58: reg = "ID-BA"
            if reg == "AU-WA":
                k = random.choices(range(6), [6, 4, 2, 2, 1.5, .8])[0]; loc, la, ln = WA[k]
                pool = [w for j, w in enumerate(W) if (j * 7 + k * 5) % 6 < 3 and skew[j] < keen + .1 and RARE.get(w, pid) == pid] + common
            else: loc, la, ln, pool = OTHER[reg]
            sp = random.sample(pool, min(len(pool), max(3, int(random.gauss(13 + 14 * keen, 5)))))
            lists.append(dict(id=f"demo{len(lists)}", p=pid, d=(start + dt.timedelta(i)).isoformat(), t=f"{random.randint(5, 17):02}:{random.randint(0, 59):02}", c=reg[:2], r=reg, hs=hs,
                loc=loc if hs else "Personal location", lat=la if hs else round(la + random.uniform(-.3, .3), 1), lng=ln if hs else round(ln + random.uniform(0, .4), 1),
                hrs=round(random.uniform(.3, 3), 2), km=round(random.uniform(0, 5), 2), full=random.random() < .85, sp=sorted({code[s] for s in sp})))
lists.sort(key=lambda c: (c["d"], c["t"]))
json.dump(dict(season=2027, title="Big Year 2027", updated="2027-03-31T11:30+00:00", scannedTo="2027-03-31", people=people,
    regions={"AU": "Australia", "AU-WA": "Western Australia", "AU-NSW": "New South Wales", "ID": "Indonesia", "ID-BA": "Bali"},
    species={code[n]: dict(n=n, s="", o=i) for i, n in enumerate(names)}, **summarise(lists)), open(ROOT / "docs/demo.json", "w"), separators=(",", ":"))
