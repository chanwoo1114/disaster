"""통계 모달용 집계 → stats.json

시나리오 결과 폴더의 원본 파일을 한 번 읽어 그래프·표에 바로 쓸 수 있는 요약만 남긴다.

- travel : VehicleTravelInfomation_*.txt (통행 1건 = 1행, 도착한 시간대 파일에 기록)
  VehID AgentID HouseID 출발존 도착존 출발시간(HHMMSS) 도착시간(HHMMSS) 목적 차종 승차인원 경로번호 통행시간(분)
- bus    : BusOccupancy.txt  VehicleID HouseID BoardingTime(초) No.Passenger No.Residents
- auto   : PermanentHouseAuto.txt / PermanentPersonAuto.txt  VehicleID ID StartTime(초) Occupancy
- roads  : LinkTravelInformation_*.txt  … FSpeed + 5분 속도 12개 (마지막 파일은 보행·자전거 컬럼이 더 있다)
- turns  : TurnVolume_*.txt  IntersectionID FromNodeID ToNodeID Vol
- names  : 존·대피소 코드 → 이름 (8자리 행정동 포함)
"""

import json
import logging
import re
from pathlib import Path
from typing import Optional

import numpy as np
import pandas as pd

logger = logging.getLogger(__name__)

STATS_FILE = "stats.json"
# 산출 구조가 바뀌면 올려서 다시 만든다
VERSION = 1

BIN_SEC = 600  # 시간대 집계 간격 (10분)
TOP_N = 15
SLOTS_PER_HOUR = 12
# 속도 / 자유속도 비율이 이보다 낮으면 정체
CONGESTED_RATIO = 0.5
# 도로 순위는 평소에도 느린 도로가 섞이지 않게 심한 정체만 센다
JAM_RATIO = 0.3
# 정체 순위에서 뺄 만큼 한산한 링크 (시간당 교통량)
MIN_LINK_VOL = 30

_HOUR_RE = re.compile(r"_(\d{1,2})(?:_final)?\.txt$", re.IGNORECASE)


def _read_table(path: Path) -> Optional[pd.DataFrame]:
    """공백 구분, 첫 줄 헤더(한글·깨진 글자 포함)는 버리고 숫자로만 읽는다"""
    try:
        df = pd.read_csv(
            path, sep=r"\s+", header=None, skiprows=1, encoding="cp949", encoding_errors="replace",
        )
    except (ValueError, pd.errors.EmptyDataError, OSError):
        return None
    df = df.apply(pd.to_numeric, errors="coerce")
    return None if df.empty else df


def _hour_files(scen_dir: Path, prefix: str) -> list[tuple[int, Path]]:
    out = []
    for p in scen_dir.glob(f"{prefix}_*.txt"):
        m = _HOUR_RE.search(p.name)
        if m:
            out.append((int(m.group(1)), p))
    return sorted(out)


def _hhmmss_to_sec(v: pd.Series) -> pd.Series:
    v = v.astype("int64")
    return (v // 10000) * 3600 + (v // 100 % 100) * 60 + v % 100


def _bin_series(sec: pd.Series, weight: Optional[pd.Series] = None) -> dict:
    """초 → 10분 구간 합계 {times: 구간 시작(초), values}"""
    if sec.empty:
        return {"times": [], "values": []}
    b = (sec // BIN_SEC * BIN_SEC).astype("int64")
    s = (weight if weight is not None else pd.Series(1, index=sec.index)).groupby(b).sum()
    full = range(int(s.index.min()), int(s.index.max()) + BIN_SEC, BIN_SEC)
    s = s.reindex(full, fill_value=0)
    return {"times": [int(t) for t in s.index], "values": [round(float(x), 2) for x in s.to_numpy()]}


def _hist(values: pd.Series, edges: list[float]) -> dict:
    counts, _ = np.histogram(values.clip(upper=edges[-1] - 1e-9), bins=edges)
    return {"edges": edges, "counts": [int(c) for c in counts]}


# ── 차량 통행 ──────────────────────────────────────────────────────────────


def _travel(scen_dir: Path, name_of) -> Optional[dict]:
    frames = [df for _, p in _hour_files(scen_dir, "VehicleTravelInfomation") if (df := _read_table(p)) is not None]
    if not frames:
        return None
    df = pd.concat(frames, ignore_index=True)
    if df.shape[1] < 12:
        return None
    df = df.iloc[:, :12]
    df.columns = ["veh", "agent", "house", "o", "d", "dep", "arr", "purpose", "type", "persons", "route", "minutes"]
    df = df.dropna(subset=["o", "d", "dep", "arr", "type", "minutes"])
    if df.empty:
        return None
    df["dep_s"] = _hhmmss_to_sec(df["dep"])
    df["arr_s"] = _hhmmss_to_sec(df["arr"])
    df["persons"] = df["persons"].fillna(1)

    by_type = (
        df.groupby(df["type"].astype("int64"))
        .agg(count=("minutes", "size"), avg=("minutes", "mean"), persons=("persons", "sum"))
        .sort_values("count", ascending=False)
    )
    od = (
        df.groupby([df["o"].astype("int64").astype(str), df["d"].astype("int64").astype(str)])
        .agg(count=("minutes", "size"), avg=("minutes", "mean"), persons=("persons", "sum"))
        .sort_values("count", ascending=False)
        .head(TOP_N)
    )
    edges = [0, 15, 30, 45, 60, 90, 120, 180, 240, 300, 400]
    return {
        "count": int(len(df)),
        "persons": int(df["persons"].sum()),
        "avgMin": round(float(df["minutes"].mean()), 1),
        "medianMin": round(float(df["minutes"].median()), 1),
        "p90Min": round(float(df["minutes"].quantile(0.9)), 1),
        "hist": _hist(df["minutes"], edges),
        "departures": _bin_series(df["dep_s"]),
        "arrivals": _bin_series(df["arr_s"]),
        "byType": [
            {"type": int(t), "count": int(r["count"]), "avgMin": round(float(r["avg"]), 1), "persons": int(r["persons"])}
            for t, r in by_type.iterrows()
        ],
        "topOD": [
            {
                "o": o, "d": d, "oName": name_of(o)["name"], "dName": name_of(d)["name"],
                "count": int(r["count"]), "avgMin": round(float(r["avg"]), 1), "persons": int(r["persons"]),
            }
            for (o, d), r in od.iterrows()
        ],
    }


# ── 버스·자차 ──────────────────────────────────────────────────────────────


def _bus(scen_dir: Path) -> Optional[dict]:
    path = scen_dir / "BusOccupancy.txt"
    df = _read_table(path) if path.exists() else None
    if df is None or df.shape[1] < 5:
        return None
    df = df.iloc[:, :5]
    df.columns = ["veh", "house", "t", "passengers", "residents"]
    df = df.dropna(subset=["veh", "t", "passengers"])
    if df.empty:
        return None
    per_bus = df.groupby("veh")["passengers"].sum()
    return {
        "buses": int(per_bus.size),
        "boardings": int(len(df)),
        "passengers": int(df["passengers"].sum()),
        "residents": int(df["residents"].fillna(0).sum()),
        "avgPerBus": round(float(per_bus.mean()), 1),
        "byTime": _bin_series(df["t"], df["passengers"]),
        "perBusHist": _hist(per_bus, [0, 10, 20, 30, 40, 50, 75, 100, 150, 200, 300]),
    }


def _auto_file(path: Path) -> Optional[pd.DataFrame]:
    df = _read_table(path) if path.exists() else None
    if df is None or df.shape[1] < 4:
        return None
    df = df.iloc[:, :4]
    df.columns = ["veh", "id", "t", "occ"]
    df = df.dropna(subset=["veh", "t"])
    return None if df.empty else df


def _auto(scen_dir: Path) -> Optional[dict]:
    house = _auto_file(scen_dir / "PermanentHouseAuto.txt")
    person = _auto_file(scen_dir / "PermanentPersonAuto.txt")
    if house is None and person is None:
        return None
    df = pd.concat([d for d in (house, person) if d is not None], ignore_index=True)
    df["occ"] = df["occ"].fillna(1)
    occ = df["occ"].clip(upper=5).astype("int64").value_counts().sort_index()
    return {
        "vehicles": int(len(df)),
        "houseVehicles": int(len(house)) if house is not None else 0,
        "personVehicles": int(len(person)) if person is not None else 0,
        "persons": int(df["occ"].sum()),
        "avgOccupancy": round(float(df["occ"].mean()), 2),
        "byTime": _bin_series(df["t"]),
        # 5 = 5명 이상
        "occupancy": [{"occ": int(k), "count": int(v)} for k, v in occ.items()],
    }


# ── 도로 혼잡 ──────────────────────────────────────────────────────────────


def _road_name(v) -> str:
    """원본의 빈 도로명 표기('-', \"'-\" 등)는 빈 문자열로"""
    s = str(v or "").strip().strip("'\"")
    return "" if s in ("", "-") else s


def _link_names(scen_dir: Path) -> dict:
    """links.geojson(소통정보 산출물)의 도로명·등급"""
    from .link_traffic import GEOJSON_FILE

    path = scen_dir / GEOJSON_FILE
    if not path.exists():
        return {}
    try:
        with open(path, encoding="utf-8") as f:
            feats = json.load(f).get("features", [])
    except (OSError, ValueError):
        return {}
    return {
        int(p["link_id"]): (_road_name(p.get("name")), str(p.get("rank") or ""))
        for p in (ft.get("properties", {}) for ft in feats)
        if p.get("link_id") is not None
    }


def _roads(scen_dir: Path) -> Optional[dict]:
    times: list[int] = []
    avg_ratio: list[float] = []
    avg_speed: list[float] = []
    congested: list[int] = []
    jam: dict = {}  # link → [정체 5분 슬롯 수, 최저 속도, 자유속도, 최저 시각, 등급]
    vol_total: dict = {}

    for hour, path in _hour_files(scen_dir, "LinkTravelInformation"):
        df = _read_table(path)
        if df is None or df.shape[1] < 7 + SLOTS_PER_HOUR:
            continue
        n = df.shape[1]
        link = df.iloc[:, 0].astype("int64").to_numpy()
        rank = df.iloc[:, 3].fillna(0).astype("int64").to_numpy()
        vol = (df.iloc[:, 5].fillna(0) + df.iloc[:, 6].fillna(0)).to_numpy()
        # 속도 12개 앞이 FSpeed (마지막 파일은 보행·자전거 컬럼이 끼어 있어 뒤에서 센다)
        fs = df.iloc[:, n - SLOTS_PER_HOUR - 1].to_numpy(dtype=float)
        sp = df.iloc[:, n - SLOTS_PER_HOUR :].to_numpy(dtype=float)
        ok = (fs > 0) & (vol > 0)
        for k in range(SLOTS_PER_HOUR):
            s = sp[ok, k]
            valid = s > 0
            w = vol[ok][valid]
            ratio = s[valid] / fs[ok][valid]
            times.append(hour * 3600 + k * 300)
            avg_ratio.append(round(float(np.average(ratio, weights=w)) * 100, 1) if w.size else 0.0)
            avg_speed.append(round(float(np.average(s[valid], weights=w)), 1) if w.size else 0.0)
            congested.append(int((ratio < CONGESTED_RATIO).sum()))

        # 링크별 정체 지속 시간 (교통량이 적은 링크 제외)
        busy = ok & (vol >= MIN_LINK_VOL)
        with np.errstate(invalid="ignore", divide="ignore"):
            r = np.where(sp > 0, sp / fs[:, None], np.inf)
        k_min = r.argmin(axis=1)
        jam_slots = (r < JAM_RATIO).sum(axis=1)
        for i in np.flatnonzero(busy):
            lid = int(link[i])
            vol_total[lid] = vol_total.get(lid, 0) + float(vol[i])
            if not jam_slots[i]:
                continue
            e = jam.setdefault(lid, [0, np.inf, float(fs[i]), 0, int(rank[i])])
            e[0] += int(jam_slots[i])
            if sp[i, k_min[i]] < e[1]:
                e[1] = float(sp[i, k_min[i]])
                e[3] = hour * 3600 + int(k_min[i]) * 300

    if not times:
        return None
    names = _link_names(scen_dir)
    # 같은 도로명은 가장 오래 막힌 링크 하나만 (이름 없는 링크는 각각)
    ranked = sorted(jam.items(), key=lambda kv: (-kv[1][0], -vol_total.get(kv[0], 0)))
    top, seen = [], set()
    for lid, v in ranked:
        nm = names.get(lid, ("", ""))[0]
        if nm and nm in seen:
            continue
        seen.add(nm)
        top.append((lid, v))
        if len(top) == TOP_N:
            break
    peak = int(np.argmax(congested))
    return {
        "times": times,
        "avgRatio": avg_ratio,
        "avgSpeed": avg_speed,
        "congested": congested,
        "congestedRatio": CONGESTED_RATIO,
        "jamRatio": JAM_RATIO,
        "peakTime": times[peak],
        "peakCongested": congested[peak],
        "worst": [
            {
                "link": lid,
                "name": names.get(lid, ("", ""))[0],
                "rank": names.get(lid, ("", ""))[1] or str(v[4]),
                "jamMin": v[0] * 5,
                "minSpeed": round(v[1], 1),
                "fspeed": round(v[2]),
                "minTime": v[3],
                "vol": int(vol_total.get(lid, 0)),
            }
            for lid, v in top
        ],
    }


# ── 교차로 회전량 ──────────────────────────────────────────────────────────


def _turns(scen_dir: Path) -> Optional[dict]:
    from .vehicle_positions import _load_node_names

    rows = []
    for hour, path in _hour_files(scen_dir, "TurnVolume"):
        df = _read_table(path)
        if df is None or df.shape[1] < 4:
            continue
        df = df.iloc[:, :4].dropna()
        df.columns = ["node", "from", "to", "vol"]
        df["hour"] = hour
        rows.append(df)
    if not rows:
        return None
    df = pd.concat(rows, ignore_index=True)
    df["node"] = df["node"].astype("int64")
    by_node = df.groupby("node")["vol"].sum().sort_values(ascending=False)
    by_hour = df.groupby("hour")["vol"].sum()
    top_nodes = by_node.head(TOP_N)
    sub = df[df["node"].isin(top_nodes.index)]
    peak_hour = sub.groupby(["node", "hour"])["vol"].sum().reset_index().sort_values("vol").groupby("node").last()
    movements = sub.groupby("node").apply(lambda g: g[["from", "to"]].drop_duplicates().shape[0], include_groups=False)
    node_names = _load_node_names()
    return {
        "intersections": int(by_node.size),
        "totalVol": int(by_node.sum()),
        "byHour": [{"hour": int(h), "vol": int(v)} for h, v in by_hour.items()],
        "top": [
            {
                "node": int(n),
                "name": node_names.get(str(n), ""),
                "vol": int(v),
                "peakHour": int(peak_hour.loc[n, "hour"]),
                "peakVol": int(peak_hour.loc[n, "vol"]),
                "movements": int(movements.get(n, 0)),
            }
            for n, v in top_nodes.items()
        ],
    }


# ── 이름 ──────────────────────────────────────────────────────────────────


def _names(scen_dir: Path, name_of) -> dict:
    """대피소 현황·행정동 탭에서 쓰는 코드의 이름"""
    codes: set[str] = set()
    for fname, key in (("shelter-status.json", "shelters"), ("zone-evac.json", "zones")):
        path = scen_dir / fname
        if path.exists():
            try:
                with open(path, encoding="utf-8") as f:
                    codes.update(json.load(f).get(key, {}).keys())
            except (OSError, ValueError):
                pass
    return {c: name_of(c)["name"] for c in sorted(codes)}


def build(scen_dir: Path, session_root: Path, save: bool = True) -> dict:
    """save=False 는 비교 탭처럼 아직 준비 안 된 시나리오를 잠깐 집계할 때 (도로명이 빠지므로 저장하지 않는다)"""
    from .vehicle_positions import _zone_namer

    name_of = _zone_namer(session_root)
    out = {"version": VERSION}
    for key, fn in (
        ("travel", lambda: _travel(scen_dir, name_of)),
        ("bus", lambda: _bus(scen_dir)),
        ("auto", lambda: _auto(scen_dir)),
        ("roads", lambda: _roads(scen_dir)),
        ("turns", lambda: _turns(scen_dir)),
        ("names", lambda: _names(scen_dir, name_of)),
    ):
        try:
            out[key] = fn()
        except Exception:  # 한 항목이 깨져도 나머지 탭은 보여야 한다
            logger.exception("통계 %s 집계 실패 (%s)", key, scen_dir.name)
            out[key] = None
    if save:
        with open(scen_dir / STATS_FILE, "w", encoding="utf-8") as f:
            json.dump(out, f, ensure_ascii=False)
    logger.info("통계 집계 → %s", scen_dir.name)
    return out


def build_or_load(scen_dir: Path, session_root: Path) -> None:
    path = scen_dir / STATS_FILE
    if path.exists():
        try:
            with open(path, encoding="utf-8") as f:
                if json.load(f).get("version") == VERSION:
                    return
        except (OSError, ValueError):
            pass
    build(scen_dir, session_root)
