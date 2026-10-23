import type { GeoJSONSource, Map as MLMap } from 'maplibre-gl';
import type { FeatureCollection } from 'geojson';

/**
 * 행정동(읍면동) 경계 표출
 * - 기본: 흰색 반투명 면 + 검은 실선
 * - 피해범위(PAZ 5km + 풍향 섹터)에 걸치는 행정동: 빨간 반투명 면
 * - 클릭 선택된 행정동: 파란 굵은 외곽선 (결과데이터 카드와 연동)
 *
 * hit 판정은 백엔드가 한다. 지도에 그려진 빨간 피해범위 폴리곤(evacZones)을 그대로
 * 보내서 판정하므로 면과 행정동 색이 어긋나지 않는다.
 *
 * 토글이 없는 필수 배경 레이어라 항상 맨 아래에 깔린다 — docs/FRONTEND_DISPLAY_RULES.md
 */

const SOURCE = 'adm-zones';
const FILL = 'adm-fill';
const LINE = 'adm-line';
const SELECTED = 'adm-selected';

/** 클릭 판정에 쓸 레이어 id */
export const ADM_FILL_LAYER = FILL;

export const ADM_COLORS = {
  base: '#ffffff',
  hit: '#dc2626',
  line: '#000000',
  selected: '#2563eb',
};

/** 존별 대피율(상주 %) 코로플레스 색 — 0% 빨강 → 50% 노랑 → 100% 초록 (대피소 마커와 같은 척도) */
export const ADM_EVAC_COLORS = {
  low: '#ef4444',
  mid: '#f59e0b',
  high: '#059669',
};

export function updateAdmZones(map: MLMap, data: FeatureCollection): void {
  const src = map.getSource(SOURCE) as GeoJSONSource | undefined;
  if (src) {
    src.setData(data);
    return;
  }

  // code를 feature id로 승격 — 대피율 feature-state 반영용
  map.addSource(SOURCE, { type: 'geojson', data, promoteId: 'code' });

  // 가장 아래에 깐다. 피해범위(빨간 면)·링크보다 밑이어야 위 레이어가 묻히지 않는다
  const before = ['evac-damage-fill', 'chem-buf-fill', 'links-casing'].find((id) => map.getLayer(id));

  map.addLayer(
    {
      id: FILL,
      type: 'fill',
      source: SOURCE,
      paint: {
        // 대피율(feature-state.evacPct)이 있으면 코로플레스, 없으면 hit/기본색
        'fill-color': [
          'case',
          ['>=', ['coalesce', ['feature-state', 'evacPct'], -1], 0],
          [
            'interpolate',
            ['linear'],
            ['coalesce', ['feature-state', 'evacPct'], 0],
            0, ADM_EVAC_COLORS.low,
            50, ADM_EVAC_COLORS.mid,
            100, ADM_EVAC_COLORS.high,
          ],
          ['get', 'hit'],
          ADM_COLORS.hit,
          ADM_COLORS.base,
        ],
        'fill-opacity': currentFillOpacity() as never,
      },
    },
    before,
  );

  map.addLayer(
    {
      id: LINE,
      type: 'line',
      source: SOURCE,
      paint: {
        'line-color': ADM_COLORS.line,
        'line-width': ['interpolate', ['linear'], ['zoom'], 8, 1.2, 12, 1.8, 15, 2.6],
        'line-opacity': 0.85,
      },
    },
    before,
  );

  // 선택 강조 — 평소엔 아무 것도 매칭하지 않는다
  map.addLayer(
    {
      id: SELECTED,
      type: 'line',
      source: SOURCE,
      filter: ['==', ['get', 'code'], ''],
      paint: {
        'line-color': ADM_COLORS.selected,
        'line-width': ['interpolate', ['linear'], ['zoom'], 8, 2.5, 12, 3.5, 15, 5],
        'line-opacity': 0.95,
      },
    },
    before,
  );
}

/** 행정동별 현재 대피율(%)을 feature-state로 반영. 코로플레스 색이 이 값을 따른다 */
export function setAdmEvacRates(map: MLMap, rates: ReadonlyMap<string, number>): void {
  if (!map.getSource(SOURCE)) return;
  for (const [code, pct] of rates) {
    map.setFeatureState({ source: SOURCE, id: code }, { evacPct: pct });
  }
}

/** 대피율 색칠 해제 — 모든 feature-state 제거 (선택 강조는 filter 기반이라 영향 없음) */
export function clearAdmEvacRates(map: MLMap): void {
  if (!map.getSource(SOURCE)) return;
  map.removeFeatureState({ source: SOURCE });
}

export function setSelectedAdm(map: MLMap, code: string | null): void {
  if (!map.getLayer(SELECTED)) return;
  map.setFilter(SELECTED, ['==', ['get', 'code'], code ?? '']);
}

/** 경로 분석 중, 배경 채움을 비울 행정동 코드 (도착지 후보) */
let _maskCodes: string[] = [];
let _neutral = false;
/** 차량 이동 표출 중: 채움을 전부 비우고 경계선만 남긴다 */
let _noFill = false;

/** 기본(hit/대피율) 채움 불투명도 */
const DEFAULT_FILL_OPACITY = [
  'case',
  ['>=', ['coalesce', ['feature-state', 'evacPct'], -1], 0],
  0.55,
  ['get', 'hit'],
  0.45,
  0.3,
];

/** 중립 모드 채움 불투명도 — 마스크 대상만 0 */
function neutralFillOpacity(): unknown {
  return _maskCodes.length
    ? ['case', ['in', ['get', 'code'], ['literal', _maskCodes]], 0, 0.45]
    : 0.45;
}

/** 지금 상태(채움 없음 > 중립 > 기본)에 맞는 채움 불투명도 */
function currentFillOpacity(): unknown {
  if (_noFill) return 0;
  return _neutral ? neutralFillOpacity() : DEFAULT_FILL_OPACITY;
}

/**
 * 차량 이동 표출 중엔 행정동 채움을 비운다 (경계선·클릭은 그대로).
 * 레이어를 숨기면 queryRenderedFeatures 에 안 잡히므로 불투명도만 0 으로 둔다.
 */
export function setAdmFillHidden(map: MLMap, hidden: boolean): void {
  _noFill = hidden;
  if (map.getLayer(FILL)) map.setPaintProperty(FILL, 'fill-opacity', currentFillOpacity() as never);
}

/**
 * 경로 분석: 도착지 후보 아래의 배경 채움을 비운다.
 *
 * 배경 행정동은 대상지 주변 일부만 로드되는데 도착지는 그보다 넓게 퍼져 있다.
 * 반투명한 후보 색(청록)이 배경 있는 곳에선 파랑과, 없는 곳에선 회색 지도와 섞여
 * 같은 후보끼리 색이 갈려 보인다. 배경을 비우면 어디서나 같은 색이 된다.
 * codes=[] 로 해제.
 */
export function setAdmMask(map: MLMap, codes: string[]): void {
  _maskCodes = codes;
  if (!_neutral || !map.getLayer(FILL)) return;
  map.setPaintProperty(FILL, 'fill-opacity', currentFillOpacity() as never);
}

/**
 * 경로 분석 모드: 선택 불가능한 행정동을 파랑으로, 경계는 흰색으로.
 * 출발지(주황)·도착지(청록)와 대비되고, 경계가 흰색으로 통일돼 이중으로 보이지 않는다.
 * neutral=false 로 되돌리면 원래 hit/대피율 색·검은 경계를 복원한다.
 */
export function setAdmNeutral(map: MLMap, neutral: boolean): void {
  _neutral = neutral;
  if (!map.getLayer(FILL)) return;
  if (neutral) {
    map.setPaintProperty(FILL, 'fill-color', '#2563eb'); // 선택 불가 = 파랑 (주황의 보색)
    map.setPaintProperty(FILL, 'fill-opacity', currentFillOpacity() as never);
    map.setPaintProperty(LINE, 'line-color', '#ffffff');
    if (map.getLayer(SELECTED)) map.setLayoutProperty(SELECTED, 'visibility', 'none');
  } else {
    _maskCodes = [];
    map.setPaintProperty(FILL, 'fill-color', [
      'case',
      ['>=', ['coalesce', ['feature-state', 'evacPct'], -1], 0],
      [
        'interpolate',
        ['linear'],
        ['coalesce', ['feature-state', 'evacPct'], 0],
        0, ADM_EVAC_COLORS.low,
        50, ADM_EVAC_COLORS.mid,
        100, ADM_EVAC_COLORS.high,
      ],
      ['get', 'hit'],
      ADM_COLORS.hit,
      ADM_COLORS.base,
    ] as never);
    map.setPaintProperty(FILL, 'fill-opacity', currentFillOpacity() as never);
    map.setPaintProperty(LINE, 'line-color', ADM_COLORS.line);
    if (map.getLayer(SELECTED)) map.setLayoutProperty(SELECTED, 'visibility', 'visible');
  }
}

export function removeAdmZones(map: MLMap): void {
  for (const id of [SELECTED, FILL, LINE]) {
    if (map.getLayer(id)) map.removeLayer(id);
  }
  if (map.getSource(SOURCE)) map.removeSource(SOURCE);
}
