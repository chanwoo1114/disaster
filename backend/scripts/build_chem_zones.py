"""화학 사업장 피해범위(화학.csv) → front/src/data/chemZones.json (EPSG:4326 GeoJSON)

사용:
    python scripts/build_chem_zones.py "../file/화학.csv"

CSV 컬럼: id(사업장 약어), geom(WKT, EPSG:3857), se(area/fire/tox/buf), dmge_scope(m)
표출은 tox(대피범위)·buf(안전지대)만 하므로 둘만 남긴다.
사업장 매칭용으로 각 Feature 에 area 폴리곤의 대표점(siteLng/siteLat)을 붙인다.
"""

import json
import sys
from pathlib import Path

import geopandas as gpd
import pandas as pd
from shapely import set_precision, wkt

OUT = Path(__file__).resolve().parents[2] / "front" / "src" / "data" / "chemZones.json"
KEEP_SE = ["tox", "buf"]
SIMPLIFY_M = 10


def main(csv: str) -> None:
    df = pd.read_csv(csv)
    df["geometry"] = df.pop("geom").apply(wkt.loads)
    gdf = gpd.GeoDataFrame(df, geometry="geometry", crs="EPSG:3857").to_crs("EPSG:5179")

    sites = gdf[gdf.se == "area"].set_index("id").geometry.representative_point().to_crs("EPSG:4326")

    out = gdf[gdf.se.isin(KEEP_SE)].copy()
    out["geometry"] = out.geometry.simplify(SIMPLIFY_M)
    out = out.to_crs("EPSG:4326")
    out["geometry"] = set_precision(out.geometry.values, 1e-6)
    out["siteLng"] = out.id.map(lambda i: round(sites[i].x, 6))
    out["siteLat"] = out.id.map(lambda i: round(sites[i].y, 6))
    out = out.rename(columns={"dmge_scope": "scope"})[["id", "se", "scope", "siteLng", "siteLat", "geometry"]]

    data = json.loads(out.to_json(drop_id=True, to_wgs84=False))
    text = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    OUT.write_text(text, encoding="utf-8")
    print(f"{len(out)}개 Feature ({out.id.nunique()}개 사업장) → {OUT} ({len(text) / 1024:.0f}KB)")


if __name__ == "__main__":
    main(sys.argv[1])
