"""
Makes src/lib/starts.json: public parking places in hiking country, each with a name, for picking where a hike starts.

Data: OpenStreetMap (c) OpenStreetMap contributors, ODbL 1.0, read from Overture Maps' public release on S3.
Run it after scripts/peaks.py: pip install pyarrow && python scripts/starts.py 2026-12-16.0
"""
import json, math, os, re, sys
from collections import defaultdict

import pyarrow.compute as pc
import pyarrow.dataset as ds
import pyarrow.fs as fs

REL = sys.argv[1] if len(sys.argv) > 1 else "2026-12-16.0"
s3 = fs.S3FileSystem(
    anonymous=True, region="us-west-2",
    proxy_options=os.environ.get("HTTPS_PROXY"), tls_ca_file_path=os.environ.get("SSL_CERT_FILE"),
)
b = lambda k: pc.field("bbox", k)
box = (b("xmin") > 13.2) & (b("xmin") < 16.7) & (b("ymin") > 45.35) & (b("ymin") < 46.95)
mid = {"lat": pc.divide(pc.add(b("ymin"), b("ymax")), 2), "lon": pc.divide(pc.add(b("xmin"), b("xmax")), 2)}
name = pc.field("names", "primary")


def read(what, where, **cols):
    d = ds.dataset(f"overturemaps-us-west-2/release/{REL}/{what}/", filesystem=s3, format="parquet")
    return d.to_table(filter=box & where, columns={"n": name, **mid, **cols}).to_pylist()


kinds = pc.field("class").isin(["parking", "information"])
infra = read("theme=base/type=infrastructure", kinds, c=pc.field("class"), tags=pc.field("source_tags"))
towns = read("theme=divisions/type=division", pc.field("subtype") == "locality")
saddles = read("theme=base/type=land", pc.field("class") == "saddle")
# Mountain huts, by their names: a start is best known by the hut next to it.
HUT = re.compile(r"\b(planinsk\w* dom|dom (na|pod|pri|v|vršič|dr|tamar)\b|koča|zavetišče|hiša na|rifugio|\w*(hütte|schutzhaus|alpengasthof|berggasthof)\b)", re.I)
NO_HUT = re.compile(r"kultur|gasil|dom krajanov|zadružn|upokojen|starejš|starost|družben|zdravstven|lovsk|nogomet|mladinsk|sokolsk|župni|osnovn", re.I)
huts = [h for h in read("theme=buildings/type=building", pc.is_valid(name)) if HUT.search(h["n"]) and not NO_HUT.search(h["n"]) and " " in h["n"] and len(h["n"]) <= 50]
with open("src/lib/peaks.json", encoding="utf8") as f:
    peaks = [p.split(";") for p in json.load(f)]
peaks = [{"lat": float(p[2]), "lon": float(p[3])} for p in peaks if int(p[1]) >= 450]

km = lambda p, q: math.hypot((p["lat"] - q["lat"]) * 111.2, (p["lon"] - q["lon"]) * 111.2 * math.cos(math.radians(p["lat"])))


class Near:
    """Points in a grid of about 1 km, to find the ones around a place quickly."""

    def __init__(self, pts):
        self.g = defaultdict(list)
        for p in pts:
            self.g[int(p["lat"] * 100), int(p["lon"] * 70)].append(p)

    def within(self, p, r):
        n = math.ceil(r / 1.0) + 1
        y, x = int(p["lat"] * 100), int(p["lon"] * 70)
        hits = [(km(p, q), q) for i in range(-n, n + 1) for j in range(-n, n + 1) for q in self.g.get((y + i, x + j), ())]
        return sorted((h for h in hits if h[0] <= r), key=lambda h: h[0])


for r in infra:
    r["tags"] = dict(r["tags"] or [])
raw = [r for r in infra if r["c"] == "parking"]
posts = [r for r in infra if r["tags"].get("information") == "guidepost"]
# A signpost that carries a place's name ("Mala Poljana"), not a list of directions and times.
plain = [r for r in posts if r["n"] and re.fullmatch(r"[^\W\d][^\d;:,/→<>|]{2,34}", r["n"]) and not re.search(r"\b(pot|trail|weg|sentiero|smer)\b", r["n"], re.I)]
g_raw, g_posts, g_plain = Near(raw), Near(posts), Near(plain)
g_huts, g_towns, g_saddles, g_peaks = Near(huts), Near([t for t in towns if t["n"]]), Near([s for s in saddles if s["n"]]), Near(peaks)

NOT_ACCESS = {"private", "customers", "no", "permit", "residents", "destination", "bus", "employees", "delivery"}
NOT_KIND = {"underground", "multi-storey", "rooftop", "carports", "garage_boxes", "garages", "sheds", "on_kerb", "half_on_kerb", "kerb"}
tidy = lambda t: re.sub(r"\s+", " ", t.replace(";", ",")).strip()

out = []
for r in raw:
    t = r["tags"]
    if t.get("access") in NOT_ACCESS or t.get("parking") in NOT_KIND or not g_peaks.within(r, 6):
        continue
    post = bool(g_posts.within(r, 0.3))
    crowd = len(g_raw.within(r, 0.6))
    # In a town only the places by a signpost, and among many of those only the ones with a name.
    if crowd > 12 and not post or crowd > 30 and not r["n"]:
        continue
    own = tidy(r["n"]) if r["n"] else ""
    label = own if 2 < len(own) <= 60 and not re.fullmatch(r"(p|parkirišče|parking|parkplatz|parcheggio)\s*\d*", own, re.I) else ""
    if not label:
        for grid, reach in ((g_huts, 0.4), (g_saddles, 0.35), (g_plain, 0.35), (g_towns, 1.2)):
            hit = grid.within(r, reach)
            if hit:
                label = tidy(hit[0][1]["n"])[:50]
                break
        else:
            hit = g_towns.within(r, 5)
            if not hit:
                continue
            label = ("Near " if hit[0][0] >= 1.5 else "") + tidy(hit[0][1]["n"])[:45]
    fee = "p" if t.get("fee") == "yes" else "n" if t.get("fee") == "no" else ""
    score = 4 * bool(own) + 2 * post + bool(fee) + (t.get("parking") not in ("street_side", "lane"))
    out.append((score, {"n": label, "lat": r["lat"], "lon": r["lon"], "f": ("g" if post else "") + fee}))

# One place per 250 m: the one that says the most about itself.
out.sort(key=lambda x: (-x[0], x[1]["n"], x[1]["lat"]))
kept, grid = [], defaultdict(list)
for _, p in out:
    y, x = int(p["lat"] * 200), int(p["lon"] * 140)
    if any(km(p, q) < 0.25 for i in (-1, 0, 1) for j in (-1, 0, 1) for q in grid[y + i, x + j]):
        continue
    grid[y, x].append(p)
    kept.append(p)
kept.sort(key=lambda p: (round(p["lat"], 4), p["lon"]))

with open("src/lib/starts.json", "w", encoding="utf8") as f:
    f.write("[\n" + ",\n".join(json.dumps(f"{p['n']};{p['lat']:.4f};{p['lon']:.4f};{p['f']}", ensure_ascii=False) for p in kept) + "\n]\n")
print(len(raw), "parking places read,", len(kept), "kept")
