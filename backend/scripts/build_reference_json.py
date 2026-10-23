"""data.zip 원본 중 git 에 넣을 수 있는 크기로 줄어드는 것을 JSON 으로 만든다

    python scripts/build_reference_json.py

app/data/ (data.zip 을 푼 곳) 를 읽어 app/reference/ 에 쓴다. app/reference/ 는 저장소에 들어간다.

| 출력 | 원본 | 용도 |
|------|------|------|
| node_names.json | node.csv (node_id, node_nm) | 노드 도착지 이름 |
| link_nodes.json | link.csv (link_id, begin/end_node_id) | 양방향 링크 짝 찾기 (차선 간격 보정) |
| adm.geojson | adm.csv → 10m 단순화, 소수 6자리 | 행정동 경계·이름 |

도로 형상(links.parquet, link.csv 의 geom)은 JSON 으로 만들면 100MB 를 넘어 data.zip 에 남긴다.
"""

import json
import sys
from pathlib import Path

import pandas as pd
import shapely
from shapely.geometry import mapping

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from app.config import DATA_DIR, REFERENCE_DIR  # noqa: E402
from app.services.adm_geometry import AdmGeometry  # noqa: E402


def _save(name: str, obj) -> None:
    path = REFERENCE_DIR / name
    path.write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"{name}: {path.stat().st_size / 1e6:.1f}MB")


def main() -> None:
    REFERENCE_DIR.mkdir(parents=True, exist_ok=True)

    nodes = pd.read_csv(DATA_DIR / "node.csv", usecols=["node_id", "node_nm"], dtype={"node_id": str})
    names = nodes["node_nm"].fillna("").astype(str).str.strip()
    _save("node_names.json", {k: v for k, v in zip(nodes["node_id"], names) if v})

    links = pd.read_csv(DATA_DIR / "link.csv", usecols=["link_id", "begin_node_id", "end_node_id"])
    _save(
        "link_nodes.json",
        {
            "link_id": links["link_id"].tolist(),
            "begin": links["begin_node_id"].tolist(),
            "end": links["end_node_id"].tolist(),
        },
    )

    # 표출용(10m 단순화, EPSG:4326) 경계. parquet 이 없으면 adm.csv 에서 만든다
    adm = AdmGeometry.load_from_source()
    geoms = shapely.set_precision(adm.geometry.values, 1e-6)
    _save(
        "adm.geojson",
        {
            "type": "FeatureCollection",
            "features": [
                {
                    "type": "Feature",
                    "properties": {"code": str(c), "name": str(n)},
                    "geometry": mapping(g),
                }
                for c, n, g in zip(adm["code"], adm["name"], geoms)
            ],
        },
    )


if __name__ == "__main__":
    main()
