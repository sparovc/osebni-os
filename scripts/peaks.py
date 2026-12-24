"""
Makes src/lib/peaks.json: summits in Slovenia, and the higher ones just over the border, with height and position.

Data: OpenStreetMap (c) OpenStreetMap contributors, ODbL 1.0, read from Overture Maps' public release on S3.
Run it when the list should be refreshed: pip install pyarrow shapely && python scripts/peaks.py 2026-12-16.0
"""
import json, os, re, sys, unicodedata

import pyarrow.compute as pc
import pyarrow.dataset as ds
import pyarrow.fs as fs
from shapely import Point, prepare, wkb
from shapely.ops import unary_union

REL = sys.argv[1] if len(sys.argv) > 1 else "2026-12-16.0"
s3 = fs.S3FileSystem(
    anonymous=True, region="us-west-2",
    proxy_options=os.environ.get("HTTPS_PROXY"), tls_ca_file_path=os.environ.get("SSL_CERT_FILE"),
)
root = f"overturemaps-us-west-2/release/{REL}"

areas = ds.dataset(f"{root}/theme=divisions/type=division_area/", filesystem=s3, format="parquet").to_table(
    filter=(pc.field("country") == "SI") & (pc.field("subtype") == "country"), columns=["geometry"])
si = unary_union([wkb.loads(g) for g in areas["geometry"].to_pylist()])
prepare(si)

b = lambda k: pc.field("bbox", k)
rows = ds.dataset(f"{root}/theme=base/type=land/", filesystem=s3, format="parquet").to_table(
    filter=(b("xmin") > 13.2) & (b("xmin") < 16.7) & (b("ymin") > 45.35) & (b("ymin") < 46.95) & pc.field("class").isin(["peak", "volcano"]),
    columns={"names": pc.field("names"), "ele": pc.field("elevation"), "lat": b("ymin"), "lon": b("xmin")}).to_pylist()

fold = lambda t: re.sub(r"[\u0300-\u036f]", "", unicodedata.normalize("NFD", t.lower())).replace("đ", "d")
out = []
for r in rows:
    n = (r["names"] or {}).get("primary")
    if not n or not r["ele"] or not 0 < r["ele"] < 4000 or ";" in n or len(n) > 80:
        continue
    home = si.intersects(Point(r["lon"], r["lat"]))
    sl = dict(r["names"].get("common") or []).get("sl")
    if not home and not (r["ele"] >= 1000 or sl):
        continue
    if home and r["ele"] < 250:
        continue
    # Over the border the Slovenian name comes first: "Montaž / Jôf di Montasio".
    if sl and fold(sl) != fold(n):
        parts = []
        # A name can hold several, "Ojstrc;Veliki Obir": each one counts, once.
        for x in re.split(r"\s*[/;]\s*", f"{sl}/{n}"):
            if x and fold(x) not in map(fold, parts) and len(" / ".join([*parts, x])) <= 80:
                parts.append(x)
        n = " / ".join(parts)
    out.append((re.sub(r"\s+", " ", n).strip(), r["ele"], round(r["lat"], 4), round(r["lon"], 4)))

# The same summit drawn twice: the higher one stays.
out.sort(key=lambda p: (-p[1], p[0]))
seen, keep = {}, []
for p in out:
    near = seen.setdefault(fold(p[0]), [])
    if any(abs(p[2] - q[2]) < 0.006 and abs(p[3] - q[3]) < 0.008 for q in near):
        continue
    near.append(p)
    keep.append(p)

with open("src/lib/peaks.json", "w", encoding="utf8") as f:
    f.write("[\n" + ",\n".join(json.dumps(";".join(map(str, p)), ensure_ascii=False) for p in keep) + "\n]\n")
print(len(keep), "summits")
