"""LinkTravelInformation_{hour}.txt → 링크 소통정보 시계열 산출물

세션 폴더에 다음 4개를 만든다.
  links.geojson        대상지 반경 내 도로망 전체 (FeatureCollection, properties.link_id, has_data)
  link_traffic.json    메타: times(초), hours, link_ids(속도 행렬 열 순서), fspeed, 통계
  link_speeds.bin      uint8  [T × L]  5분 단위 속도(km/h). 255 = 데이터 없음
  link_vols.bin        uint16 [H × L]  시간대별 교통량(VVol+HVol)

links.geojson 은 반경 안의 모든 링크(회색 배경용)이고, 속도 행렬은 그중 소통정보가
있는 링크(has_data=true)만 열로 가진다.

화학(마이크로)은 링크 중심선 대신 차선 경계선을 넣는다 (_lane_lines 참조).
N차로 → N+1개 선. 같은 link_id 를 여러 Feature 가 공유하므로 소통 색(feature-state)은 그대로 먹는다.

파일 형식 (공백 구분, 헤더 1줄):
  LinkID FromNodeID ToNodeID Rank Time VVol HVol FSpeed Speed1 … Speed12
`_final` 파일은 컬럼이 달라(WalkVol BiCyVol) 건너뛴다.
"""

import json
import logging
import re
from pathlib import Path
from typing import Dict, List, Optional

import numpy as np
import pandas as pd
import shapely
from pyproj import Transformer

from .. import config
from .link_network import LinkNetwork

logger = logging.getLogger(__name__)

_FILE_RE = re.compile(r"^LinkTravelInformation_(\d+)\.txt$", re.IGNORECASE)
_BASE_COLS = ["link_id", "f_node", "t_node", "rank", "time", "vvol", "hvol", "fspeed"]
SLOTS_PER_HOUR = 12
SLOT_SECONDS = 300
NO_DATA = 255

META_FILE = "link_traffic.json"
GEOJSON_FILE = "links.geojson"
SPEEDS_FILE = "link_speeds.bin"
VOLS_FILE = "link_vols.bin"

# 메타 version. 2: 화학은 links.geojson 을 차선 경계선으로 생성
# 3: 양방향 링크 간격(~12m) 보정 — 두 방향 안쪽 경계를 1m 간격으로 붙인다
# 4: 보행 재난(풍수해·홍수·폭풍해일)은 2차로 고정 + 보행로 4줄
# 5: 화학(마이크로 포함)은 차선 없이 원자력처럼 링크 중심선 한 줄로 되돌림
# 6: 화학 중 범위가 작거나(EEZ ≤ 3, TAZ ≤ 5km) 대한유화·포스코 광양이면 다시 차선으로
VERSION = 6

# 차선 경계선: 중심선에서 진행방향 오른쪽으로 MEDIAN_OFFSET + n × LANE_WIDTH (m)
# (참조 SQL get_db_micro_link_lanes 의 ST_OffsetCurve(center_geom, -(0.5 + n * 3.6)))
# 화학은 기본적으로 원자력처럼 링크당 한 줄로 그린다. 다만 범위가 작아 확대해서 보는 경우와
# 차량 이동을 차선 위에서 봐야 하는 사업장은 차선으로 그린다 (_chem_lanes)
LANE_SMALL_EEZ_KM = 3
LANE_SMALL_TAZ_KM = 5
# 차선으로 그리는 화학 사업장 (front/src/data/locations.ts 와 같은 좌표). 대상지가 이 반경 안이면 해당
LANE_CHEM_SITES = {
    "대한유화(주) 온산공장": (129.33931, 35.456894),
    "포스코 광양제철소": (127.761818, 34.905138),
}
LANE_SITE_MATCH_KM = 2.0
# 보행 재난: 차로 수와 무관하게 2차로로 그리고, 바깥 경계 옆에 보행로를 가정해
# 1m 간격으로 점선·실선·점선·실선 4줄을 더 긋는다
WALK_DISASTERS = {"storm", "flood", "surge"}
WALK_LANES = 2
SIDEWALK_STEP_M = 1.0
SIDEWALK_LINES = 4
MEDIAN_OFFSET_M = 0.5
LANE_WIDTH_M = 3.6
# 양방향 링크 간격이 이보다 크면 분리 도로로 보고 중심 보정을 하지 않는다 (실측 대부분 12m)
MAX_PAIR_GAP_M = 20


def find_hour_files(session_dir: Path) -> Dict[int, Path]:
    files: Dict[int, Path] = {}
    for p in session_dir.iterdir():
        m = _FILE_RE.match(p.name)
        if m:
            files[int(m.group(1))] = p
    return dict(sorted(files.items()))


def _read_hour_file(path: Path) -> Optional[pd.DataFrame]:
    try:
        df = pd.read_csv(
            path, sep=r"\s+", header=None, skiprows=1, encoding="cp949", dtype=np.int64
        )
    except (ValueError, pd.errors.EmptyDataError):
        return None

    if df.empty or df.shape[1] != len(_BASE_COLS) + SLOTS_PER_HOUR:
        return None

    df.columns = _BASE_COLS + [f"s{i}" for i in range(SLOTS_PER_HOUR)]
    return df.drop_duplicates("link_id", keep="first")


def _haversine_km(lng1: float, lat1: float, lng2: float, lat2: float) -> float:
    p1, p2 = np.radians(lat1), np.radians(lat2)
    a = np.sin((p2 - p1) / 2) ** 2 + np.cos(p1) * np.cos(p2) * np.sin(np.radians(lng2 - lng1) / 2) ** 2
    return float(6371.0 * 2 * np.arcsin(np.sqrt(a)))


def _chem_lanes(lng: float, lat: float, zones: Optional[dict]) -> bool:
    """화학을 차선으로 그릴지: EEZ ≤ 3 이고 TAZ ≤ 5km 이거나, 대상지가 지정 사업장이면"""
    z = zones or {}
    eez, taz = z.get("eez"), z.get("taz")
    if eez is not None and taz is not None and eez <= LANE_SMALL_EEZ_KM and taz <= LANE_SMALL_TAZ_KM:
        return True
    return any(
        _haversine_km(lng, lat, slng, slat) <= LANE_SITE_MATCH_KM
        for slng, slat in LANE_CHEM_SITES.values()
    )


def build(
    session_dir: Path, disaster_type: str, lng: float, lat: float,
    zones: Optional[dict] = None,
) -> Optional[dict]:
    """산출물 생성. 링크 파일이 없으면 None.
    zones: 세션 범위(km). TAZ 는 배경 도로망 반경 (없으면 재난 유형 기본값)"""
    hour_files = find_hour_files(session_dir)
    if not hour_files:
        return None

    frames: Dict[int, pd.DataFrame] = {}
    for hour, path in hour_files.items():
        df = _read_hour_file(path)
        if df is not None:
            frames[hour] = df
    if not frames:
        return None

    hours = sorted(frames)

    # ── 배경 도로망: 대상지 반경 안의 모든 링크 ──────────────────────────
    radius_km = (zones or {}).get("taz") or config.NETWORK_RADIUS_KM.get(disaster_type, 50)
    network = LinkNetwork.within_radius(lng, lat, radius_km)
    if network.empty:
        logger.warning("반경 %gkm 안에 도로 링크가 없습니다: %s", radius_km, session_dir.name)
        return None

    # ── 소통정보가 있는 링크 (속도 행렬의 열) ─────────────────────────────
    all_ids = pd.Index(
        np.unique(np.concatenate([f["link_id"].to_numpy() for f in frames.values()]))
    )
    matched_mask = all_ids.isin(network.index)
    link_ids = all_ids[matched_mask]
    unmatched = int((~matched_mask).sum())

    L = len(link_ids)
    H = len(hours)
    T = H * SLOTS_PER_HOUR
    id_pos = pd.Series(np.arange(L), index=link_ids)

    speeds = np.full((T, L), NO_DATA, dtype=np.uint8)
    vols = np.zeros((H, L), dtype=np.uint16)
    fspeed = np.zeros(L, dtype=np.uint8)

    for hi, hour in enumerate(hours):
        df = frames[hour]
        df = df[df["link_id"].isin(id_pos.index)]
        if df.empty:
            continue
        cols = id_pos.loc[df["link_id"].to_numpy()].to_numpy()

        s = df[[f"s{i}" for i in range(SLOTS_PER_HOUR)]].to_numpy().clip(0, NO_DATA - 1)
        speeds[hi * SLOTS_PER_HOUR : (hi + 1) * SLOTS_PER_HOUR, cols] = s.T.astype(np.uint8)

        v = (df["vvol"] + df["hvol"]).to_numpy().clip(0, 65535)
        vols[hi, cols] = v.astype(np.uint16)

        fs = df["fspeed"].to_numpy().clip(0, NO_DATA - 1).astype(np.uint8)
        fspeed[cols] = np.where(fspeed[cols] == 0, fs, fspeed[cols])

    times = [h * 3600 + k * SLOT_SECONDS for h in hours for k in range(SLOTS_PER_HOUR)]

    # ── GeoJSON: 반경 내 전체 링크, 소통정보 유무 플래그 ─────────────────
    has_data = network.index.isin(link_ids)
    walk_mode = disaster_type in WALK_DISASTERS
    lanes_mode = walk_mode or (disaster_type == "chemistry" and _chem_lanes(lng, lat, zones))
    gaps = _center_gaps(network) if lanes_mode else {}
    features: List[dict] = []
    for lid, flag, row in zip(network.index, has_data, network.itertuples(index=False)):
        props = {
            "link_id": int(lid),
            "name": str(getattr(row, "road_name", "") or ""),
            "rank": str(row.road_rank),
            "lanes": int(row.lanes),
            "max_spd": int(row.max_spd),
            "has_data": bool(flag),
        }
        if not lanes_mode:
            features.append(
                {
                    "type": "Feature",
                    "id": int(lid),
                    "properties": props,
                    "geometry": _round_geom(row.geometry.__geo_interface__),
                }
            )
            continue
        lanes = WALK_LANES if walk_mode else int(row.lanes)
        for geom, lane_ty in _lane_lines(
            row.geometry, lanes, gaps.get(int(lid), 0.0), SIDEWALK_LINES if walk_mode else 0
        ):
            features.append(
                {
                    "type": "Feature",
                    "properties": {**props, "lane_ty": lane_ty},
                    "geometry": _round_geom(geom.__geo_interface__, 6),
                }
            )

    data_bounds = (
        network.loc[link_ids].total_bounds.tolist() if L else network.total_bounds.tolist()
    )

    with open(session_dir / GEOJSON_FILE, "w", encoding="utf-8") as f:
        json.dump({"type": "FeatureCollection", "features": features}, f, ensure_ascii=False)
    speeds.tofile(session_dir / SPEEDS_FILE)
    vols.tofile(session_dir / VOLS_FILE)

    meta = {
        "version": VERSION,
        "lanes": lanes_mode,
        "hours": hours,
        "times": times,
        "slot_seconds": SLOT_SECONDS,
        "radius_km": radius_km,
        "network_count": int(len(network)),
        "link_count": L,
        "unmatched_count": unmatched,
        "link_ids": [int(x) for x in link_ids],
        "fspeed": fspeed.tolist(),
        "bounds": data_bounds,
        "no_data": NO_DATA,
    }
    with open(session_dir / META_FILE, "w", encoding="utf-8") as f:
        json.dump(meta, f)

    logger.info(
        "링크 소통정보 생성: 반경 %gkm 도로망 %d개, 소통정보 %d개 (미매칭 %d), %d hours",
        radius_km, len(network), L, unmatched, H,
    )
    return {
        "radius_km": radius_km,
        "network_count": int(len(network)),
        "link_count": L,
        "unmatched_count": unmatched,
        "hours": hours,
    }


def _round_geom(geom: dict, ndigits: int = 5) -> dict:
    """좌표를 소수 5자리(~1m)로 잘라 GeoJSON 크기를 줄인다"""

    def rnd(coords):
        if isinstance(coords[0], (int, float)):
            return [round(c, ndigits) for c in coords]
        return [rnd(c) for c in coords]

    return {"type": geom["type"], "coordinates": rnd(geom["coordinates"])}


def _lane_lines(geom, lanes: int, center_gap: float = 0.0, sidewalk: int = 0):
    """링크 중심선(EPSG:4326) → [(차선 경계선, lane_ty)] (N차로 → N+1개 + 보행로 sidewalk 줄)

    중앙분리대 쪽 경계(n=0)부터 도로 바깥 경계(n=N)까지. 안쪽 선은 lane_ty=1(점선),
    양 끝 경계는 0(실선). 미터 단위로 오프셋해야 하므로 5179 로 바꿨다가 되돌린다.
    보행로는 바깥 경계에서 SIDEWALK_STEP_M 간격으로 점선(lane_ty=2)·실선(3)을 번갈아 긋는다.

    center_gap: 이 링크가 실제 도로 중심에서 오른쪽으로 떨어져 있는 거리(m).
    표준 노드링크는 양방향 링크가 서로 ~12m 떨어져 있어서, 그 절반만큼 왼쪽(중심 쪽)으로
    당겨야 두 방향의 안쪽 경계가 MEDIAN_OFFSET_M × 2 (1m) 간격으로 붙는다.
    """
    lanes = max(lanes, 1)
    line_m = shapely.transform(geom, _to_5179)
    edge = MEDIAN_OFFSET_M + lanes * LANE_WIDTH_M
    specs = [(MEDIAN_OFFSET_M + n * LANE_WIDTH_M, 1 if 0 < n < lanes else 0) for n in range(lanes + 1)]
    specs += [(edge + k * SIDEWALK_STEP_M, 2 if k % 2 else 3) for k in range(1, sidewalk + 1)]
    out = []
    for dist, lane_ty in specs:
        off = shapely.offset_curve(line_m, center_gap - dist)
        if not off.is_empty:
            out.append((shapely.transform(off, _to_4326), lane_ty))
    return out


def _coords_fn(src: str, dst: str):
    """shapely.transform 용: (N, 2) 좌표 배열을 통째로 변환"""
    t = Transformer.from_crs(src, dst, always_xy=True)
    return lambda c: np.column_stack(t.transform(c[:, 0], c[:, 1]))


_to_5179 = _coords_fn("EPSG:4326", "EPSG:5179")
_to_4326 = _coords_fn("EPSG:5179", "EPSG:4326")


_link_nodes: Optional[pd.DataFrame] = None


def _load_link_nodes() -> Optional[pd.DataFrame]:
    """link_id 인덱스의 (begin_node_id, end_node_id). links.parquet 에 노드가 없어 따로 읽는다.
    저장소의 reference/link_nodes.json 을 먼저 쓰고, 없으면 data.zip 의 link.csv (461MB)."""
    global _link_nodes
    if _link_nodes is None:
        ref = config.REFERENCE_DIR / "link_nodes.json"
        if ref.exists():
            with open(ref, encoding="utf-8") as f:
                d = json.load(f)
            _link_nodes = pd.DataFrame(
                {"begin_node_id": d["begin"], "end_node_id": d["end"]},
                index=pd.Index(d["link_id"], name="link_id"),
            )
            return _link_nodes
        try:
            _link_nodes = pd.read_csv(
                config.DATA_DIR / "link.csv", usecols=["link_id", "begin_node_id", "end_node_id"]
            ).set_index("link_id")
        except (OSError, ValueError):
            logger.info("link.csv 가 없어 양방향 링크 간격 보정 없이 차선을 그린다")
            return None
    return _link_nodes


def _center_gaps(network) -> Dict[int, float]:
    """양방향 링크 쌍 → link_id 별 도로 중심까지 거리(m, 쌍 간격의 절반).

    시작·끝 노드가 서로 뒤바뀐 링크를 반대 방향으로 본다. 간격은 링크 1/4·1/2·3/4 지점에서
    상대 링크까지 거리의 중앙값. MAX_PAIR_GAP_M 을 넘으면 분리 도로로 보고 보정하지 않는다.
    """
    nodes = _load_link_nodes()
    if nodes is None:
        return {}
    df = nodes.reindex(network.index).dropna()
    by_dir = {(int(b), int(e)): int(lid) for lid, b, e in df.itertuples()}

    geom_m = {}
    gaps: Dict[int, float] = {}
    for (b, e), lid in by_dir.items():
        rid = by_dir.get((e, b))
        if rid is None or lid in gaps:
            continue
        for x in (lid, rid):
            if x not in geom_m:
                geom_m[x] = shapely.transform(network.geometry.loc[x], _to_5179)
        a, r = geom_m[lid], geom_m[rid]
        sep = float(np.median([a.distance(r.interpolate(f, normalized=True)) for f in (0.25, 0.5, 0.75)]))
        if sep <= MAX_PAIR_GAP_M:
            gaps[lid] = gaps[rid] = sep / 2
    return gaps


def has_outputs(session_dir: Path) -> bool:
    if not all(
        (session_dir / f).exists() for f in (META_FILE, GEOJSON_FILE, SPEEDS_FILE, VOLS_FILE)
    ):
        return False
    try:
        with open(session_dir / META_FILE, "r", encoding="utf-8") as f:
            return int(json.load(f).get("version", 1)) >= VERSION
    except (OSError, ValueError, TypeError):
        return False


def summary_from_meta(session_dir: Path) -> Optional[dict]:
    """이미 생성된 산출물의 메타에서 요약만 재구성"""
    path = session_dir / META_FILE
    if not path.exists():
        return None
    with open(path, "r", encoding="utf-8") as f:
        m = json.load(f)
    return {
        "radius_km": m["radius_km"],
        "network_count": m["network_count"],
        "link_count": m["link_count"],
        "unmatched_count": m["unmatched_count"],
        "hours": m["hours"],
    }
