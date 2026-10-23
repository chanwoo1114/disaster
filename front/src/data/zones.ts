import type { DisasterType, ZoneKey, ZoneRanges } from '../types';

/**
 * 대상지에서 입력받는 범위 (km).
 * - 원자력: PAZ < UPZ < SEZ < TAZ
 * - 화학·풍수해·폭풍해일·기타: EEZ ≤ TAZ
 * - 복합: 추후 정의 (지금은 받지 않는다)
 * TAZ(분석 범위)는 배경 도로망 반경·행정동 조회 반경으로 쓰인다.
 */
export interface ZoneField {
  key: ZoneKey;
  label: string;
  desc: string;
}

const F: Record<ZoneKey, ZoneField> = {
  paz: { key: 'paz', label: 'PAZ', desc: '예방적 보호조치구역' },
  upz: { key: 'upz', label: 'UPZ', desc: '긴급 보호조치계획구역' },
  sez: { key: 'sez', label: 'SEZ', desc: '그림자 대피구역' },
  eez: { key: 'eez', label: 'EEZ', desc: '대피구역' },
  taz: { key: 'taz', label: 'TAZ', desc: '분석 범위' },
};

export const MAX_ZONE_KM = 50;

const NUCLEAR = [F.paz, F.upz, F.sez, F.taz];
const GENERAL = [F.eez, F.taz];

export const ZONE_FIELDS: Record<DisasterType, ZoneField[]> = {
  nuclear: NUCLEAR,
  chemistry: GENERAL,
  storm: GENERAL,
  flood: GENERAL,
  surge: GENERAL,
  etc: GENERAL,
  complex: [],
};

/** 기본값 — 기존에 고정으로 쓰던 값 (원자력 5/30/45/50, 화학 10/15, 풍수해 2/3) */
export const DEFAULT_ZONES: Record<DisasterType, ZoneRanges> = {
  nuclear: { paz: 5, upz: 30, sez: 45, taz: 50 },
  chemistry: { eez: 10, taz: 15 },
  storm: { eez: 2, taz: 3 },
  flood: { eez: 2, taz: 3 },
  surge: { eez: 2, taz: 3 },
  etc: { eez: 10, taz: 15 },
  complex: {},
};

/** 입력 오류 문구. 문제없으면 null */
export function zoneError(type: DisasterType, zones: ZoneRanges): string | null {
  const fields = ZONE_FIELDS[type];
  for (const f of fields) {
    const v = zones[f.key];
    if (v == null || !Number.isFinite(v) || v <= 0) return `${f.label} 범위를 입력하세요`;
  }
  const taz = zones.taz;
  if (taz != null && taz > MAX_ZONE_KM) return `TAZ는 ${MAX_ZONE_KM}km 이하여야 합니다`;
  const strict = type === 'nuclear';
  for (let i = 1; i < fields.length; i++) {
    const a = fields[i - 1];
    const b = fields[i];
    const va = zones[a.key]!;
    const vb = zones[b.key]!;
    if (va > vb || (strict && va === vb)) {
      return `${a.label}는 ${b.label}${strict ? '보다 작아야' : ' 이하여야'} 합니다`;
    }
  }
  return null;
}

/** 해당 유형이 받는 범위만 남긴다. 받지 않는 유형이면 null */
export function pickZones(type: DisasterType, zones: ZoneRanges): ZoneRanges | null {
  const fields = ZONE_FIELDS[type];
  if (!fields.length) return null;
  return Object.fromEntries(fields.map((f) => [f.key, zones[f.key]])) as ZoneRanges;
}
