"""보행 재난(풍수해·폭풍해일) 테스트용 더미 보행자 데이터 생성

마이크로 결과 ZIP(file/micro.zip)의 링크 위에 가상의 보행자를 걷게 해서
Person_Position_{HHMM}.txt 를 만들고, 원본 ZIP 에 끼워 새 ZIP 으로 저장한다.

사용:
    python scripts/build_dummy_walkers.py ../file/micro.zip ../file/walk_test.zip
        [--lng 129.33931 --lat 35.456894 --radius 3 --start 43200 --spread 3600
         --per-strip 24 --keep-vehicles]

보행로는 app/services/link_traffic.py 의 보행 재난 표출과 같은 기하를 쓴다.
2차로 바깥 경계(0.5 + 2 × 3.6 = 7.7m)에서 1m 간격 선 4줄이 보행로 칸 4개를 만들고,
보행자는 각 칸의 가운데(경계에서 0.5m)를 따라 1m 간격 좌표로 1초에 1m씩 걷는다.
링크 × 칸마다 per-strip 명이 절반씩 양방향으로 걷고, 출발 시각은 start ~ start+spread
초 사이에서 흩뿌린다. 기본은 원본의 차량 위치(Vehicle_Position_*)를 빼서 보행자만 남긴다.

출력 형식 (공백 구분, 헤더 1줄, 10분 단위 파일):
    Time PersonID Direction X Y Speed
"""

import argparse
import io
import re
import sys
import zipfile
from pathlib import Path

import numpy as np
import pandas as pd
import shapely

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from app.services import link_traffic as lt  # noqa: E402
from app.services.link_network import LinkNetwork  # noqa: E402

STEP_M = 1.0  # 좌표 간격이자 1초 이동 거리
STRIP_CENTER_M = 0.5  # 보행로 칸 안에서의 위치 (칸 경계에서)
FILE_SECONDS = 600  # Person_Position 파일 하나가 담는 시간 (10분)
VEHICLE_FILE_RE = re.compile(r"Vehicle_Position_\d+\.txt$")


def _entry_name(info: zipfile.ZipInfo) -> str:
    """UTF-8 플래그 없는 한글 이름은 zipfile 이 cp437 로 읽으므로 cp949 로 되돌린다"""
    if info.flag_bits & 0x800:
        return info.filename
    try:
        return info.filename.encode("cp437").decode("cp949")
    except (UnicodeEncodeError, UnicodeDecodeError):
        return info.filename


def _link_ids(zf: zipfile.ZipFile) -> tuple:
    """마이크로 결과 폴더(Vehicle_Position 이 있는 곳)와 그 안 LinkTravelInformation 의 링크 ID"""
    names = {_entry_name(i): i for i in zf.infolist()}
    scen = next(
        (n.rsplit("/", 1)[0] for n in names if re.search(r"Vehicle_Position_\d+\.txt$", n)), None
    )
    if scen is None:
        raise SystemExit("Vehicle_Position_*.txt 가 없는 ZIP 입니다 (마이크로 결과 ZIP 을 주세요)")
    ids = set()
    for n, info in names.items():
        if n.startswith(scen + "/") and re.search(r"LinkTravelInformation_\d+\.txt$", n):
            raw = zf.read(info)
            if len(raw) > 100:
                ids |= set(pd.read_csv(io.BytesIO(raw), sep=r"\s+", header=None, skiprows=1)[0])
    return scen, ids


def _walk_paths(network, link_ids):
    """링크마다 보행로 칸 4개의 가운데 선(EPSG:5179)"""
    gaps = lt._center_gaps(network)
    edge = lt.MEDIAN_OFFSET_M + lt.WALK_LANES * lt.LANE_WIDTH_M
    for lid in sorted(link_ids):
        line_m = shapely.transform(network.geometry.loc[lid], lt._to_5179)
        for k in range(lt.SIDEWALK_LINES):
            dist = edge + k * lt.SIDEWALK_STEP_M + STRIP_CENTER_M
            path = shapely.offset_curve(line_m, gaps.get(lid, 0.0) - dist)
            if not path.is_empty and path.length >= STEP_M * 2:
                yield path


def build_rows(network, link_ids, start: int, spread: int, per_strip: int, seed: int = 0) -> pd.DataFrame:
    rng = np.random.default_rng(seed)
    frames = []
    pid = 0
    for path in _walk_paths(network, link_ids):
        d = np.arange(0, path.length, STEP_M)
        fwd = shapely.get_coordinates(shapely.line_interpolate_point(path, d))
        for k in range(per_strip):
            pid += 1
            frames.append(_walker(pid, fwd if k % 2 == 0 else fwd[::-1], start + int(rng.integers(0, spread + 1))))
    return pd.concat(frames, ignore_index=True).sort_values(["Time", "PersonID"], kind="stable")


def _walker(pid: int, pts: np.ndarray, t0: int) -> pd.DataFrame:
    """1m 간격 좌표열을 1초에 한 점씩 걷는 보행자 한 명의 행"""
    # 진행 방향(북 기준 시계방향). 마지막 점은 직전 방향을 그대로 쓴다
    dx, dy = np.diff(pts[:, 0]), np.diff(pts[:, 1])
    heading = np.degrees(np.arctan2(dx, dy)) % 360
    heading = np.append(heading, heading[-1])
    lnglat = lt._to_4326(pts)
    return pd.DataFrame(
        {
            "Time": t0 + np.arange(len(pts)) * int(STEP_M),
            "PersonID": pid,
            "Direction": heading.round(2),
            "X": lnglat[:, 0].round(6),
            "Y": lnglat[:, 1].round(6),
            "Speed": STEP_M,
        }
    )


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("src")
    ap.add_argument("out")
    ap.add_argument("--lng", type=float, default=129.33931)
    ap.add_argument("--lat", type=float, default=35.456894)
    ap.add_argument("--radius", type=float, default=3, help="km — 보행 재난 도로망 반경과 같게")
    ap.add_argument("--start", type=int, default=12 * 3600, help="첫 출발 시각(초)")
    ap.add_argument("--spread", type=int, default=3600, help="출발 시각을 흩뿌릴 폭(초)")
    ap.add_argument("--per-strip", type=int, default=24, help="링크 × 보행로 칸마다 보행자 수")
    ap.add_argument("--keep-vehicles", action="store_true", help="원본 차량 위치를 함께 남긴다")
    a = ap.parse_args()

    with zipfile.ZipFile(a.src) as zf:
        scen, ids = _link_ids(zf)
        network = LinkNetwork.within_radius(a.lng, a.lat, a.radius)
        walk_ids = ids & set(network.index)
        print(f"결과 폴더 {scen}: 링크 {len(ids)}개 중 반경 {a.radius}km 안 {len(walk_ids)}개")

        rows = build_rows(network, walk_ids, a.start, a.spread, a.per_strip)
        print(
            f"보행자 {rows.PersonID.nunique()}명, {len(rows):,}행, "
            f"{rows.Time.min()}–{rows.Time.max()}초"
        )

        with zipfile.ZipFile(a.out, "w", zipfile.ZIP_DEFLATED) as out:
            for info in zf.infolist():
                name = _entry_name(info)
                if info.is_dir() or (not a.keep_vehicles and VEHICLE_FILE_RE.search(name)):
                    continue
                out.writestr(name, zf.read(info))
            for bucket, part in rows.groupby(rows.Time // FILE_SECONDS * FILE_SECONDS):
                hhmm = f"{bucket // 3600:02d}{bucket % 3600 // 60:02d}"
                out.writestr(f"{scen}/Person_Position_{hhmm}.txt", part.to_csv(sep=" ", index=False))
    print(f"→ {a.out}")


if __name__ == "__main__":
    main()
