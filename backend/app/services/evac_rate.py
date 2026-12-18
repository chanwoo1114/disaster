"""권역별 대피율 시계열(EvacuationRateByTime.txt) → evac-rate.json

컬럼: Time  %Evacu_PAZ  %Evacu_UPZW  %Evacu_UPZ  %Evacu_Shelter
권역 컬럼은 해당 권역을 빠져나간 비율, Shelter 는 구호소 도착 비율(%).
권역 구성이 재난 유형마다 다를 수 있어 헤더를 그대로 읽는다.
"""

import json
import logging
import re
from pathlib import Path
from typing import Optional

logger = logging.getLogger(__name__)

RATE_FILE = "evac-rate.json"
_GLOB = "EvacuationRateByTime.txt"
_HHMM = re.compile(r"^(\d{1,2}):(\d{2})$")


def build(scen_dir: Path) -> Optional[dict]:
    """scen_dir 안의 EvacuationRateByTime.txt → evac-rate.json. 데이터가 없으면 None."""
    path = next((p for p in scen_dir.rglob(_GLOB)), None)
    if path is None:
        return None

    try:
        lines = path.read_text(encoding="cp949", errors="replace").splitlines()
    except OSError:
        return None
    if len(lines) < 2:
        return None

    # "%Evacu_PAZ" → "PAZ"
    keys = [re.sub(r"^%?Evacu_", "", h) for h in lines[0].split()[1:]]
    times: list[int] = []
    series: dict[str, list[float]] = {k: [] for k in keys}
    for line in lines[1:]:
        parts = line.split()
        m = _HHMM.match(parts[0]) if parts else None
        if not m or len(parts) < len(keys) + 1:
            continue
        try:
            vals = [round(float(v), 2) for v in parts[1 : len(keys) + 1]]
        except ValueError:
            continue
        times.append(int(m.group(1)) * 3600 + int(m.group(2)) * 60)
        for k, v in zip(keys, vals):
            series[k].append(v)
    if not times:
        return None

    out = {"times": times, "series": series}
    with open(scen_dir / RATE_FILE, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False)
    logger.info("권역 대피율 %d시점 × %s → %s", len(times), keys, scen_dir.name)
    return {"time_count": len(times), "keys": keys}


def build_or_load(scen_dir: Path) -> None:
    if not (scen_dir / RATE_FILE).exists():
        build(scen_dir)
