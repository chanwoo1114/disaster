import type { GeoJSONSource, Map as MLMap } from 'maplibre-gl';
import type { Feature, FeatureCollection, MultiPolygon, Polygon } from 'geojson';

import chemZonesJson from '../../data/chemZones.json';

/**
 * 화학 사업장 피해범위 표출 (file/화학.csv → backend/scripts/build_chem_zones.py 로 생성)
 * - tox: 대피범위. 붉은 면 + 실선
 * - buf: 안전지대 경계. 옅은 초록 면 + 점선 (tox 아래에 깐다)
 * 사업장은 대상지 좌표에서 가장 가까운 사업장 대표점(siteLng/siteLat)으로 정한다.
 */

interface ChemProps {
  id: string;
  se: 'tox' | 'buf';
  scope: number;
  siteLng: number;
  siteLat: number;
}

type ChemFeature = Feature<Polygon | MultiPolygon, ChemProps>;

const ALL = (chemZonesJson as FeatureCollection<Polygon | MultiPolygon, ChemProps>).features;

const SOURCE = 'chem-zones';
const BUF_FILL = 'chem-buf-fill';
const BUF_LINE = 'chem-buf-line';
const TOX_FILL = 'chem-tox-fill';
const TOX_LINE = 'chem-tox-line';

export const CHEM_COLORS = {
  tox: '#dc2626',
  buf: '#16a34a',
};

/** 대상지가 사업장 대표점에서 이 거리 안이어야 매칭한다 (목록 대상지는 최대 0.8km 차이) */
const MATCH_KM = 2;

function distKm(lng1: number, lat1: number, lng2: number, lat2: number): number {
  const dx = (lng1 - lng2) * Math.cos((lat1 * Math.PI) / 180) * 111.32;
  const dy = (lat1 - lat2) * 110.57;
  return Math.hypot(dx, dy);
}

/** 대상지 좌표 → 사업장 tox/buf Feature. 근처에 사업장이 없으면 null */
export function chemZonesAt(lng: number, lat: number): ChemFeature[] | null {
  let best: string | null = null;
  let bestKm = MATCH_KM;
  for (const f of ALL) {
    const d = distKm(lng, lat, f.properties.siteLng, f.properties.siteLat);
    if (d < bestKm) {
      bestKm = d;
      best = f.properties.id;
    }
  }
  return best ? ALL.filter((f) => f.properties.id === best) : null;
}

/** 행정동 hit 판정용 대피범위(tox) 폴리곤 */
export function chemToxGeometry(features: ChemFeature[]): Polygon | MultiPolygon | null {
  return features.find((f) => f.properties.se === 'tox')?.geometry ?? null;
}

export function updateChemZones(map: MLMap, features: ChemFeature[]): void {
  const data: FeatureCollection = { type: 'FeatureCollection', features };
  const src = map.getSource(SOURCE) as GeoJSONSource | undefined;
  if (src) {
    src.setData(data);
    return;
  }

  map.addSource(SOURCE, { type: 'geojson', data });
  const before = map.getLayer('links-casing') ? 'links-casing' : undefined;
  const add = (layer: Parameters<MLMap['addLayer']>[0]) => map.addLayer(layer, before);
  const isSe = (se: string) => ['==', ['get', 'se'], se] as ['==', ['get', string], string];

  add({
    id: BUF_FILL,
    type: 'fill',
    source: SOURCE,
    filter: isSe('buf'),
    paint: { 'fill-color': CHEM_COLORS.buf, 'fill-opacity': 0.08 },
  });
  add({
    id: BUF_LINE,
    type: 'line',
    source: SOURCE,
    filter: isSe('buf'),
    paint: { 'line-color': CHEM_COLORS.buf, 'line-width': 1.5, 'line-dasharray': [3, 2] },
  });
  add({
    id: TOX_FILL,
    type: 'fill',
    source: SOURCE,
    filter: isSe('tox'),
    paint: { 'fill-color': CHEM_COLORS.tox, 'fill-opacity': 0.3 },
  });
  add({
    id: TOX_LINE,
    type: 'line',
    source: SOURCE,
    filter: isSe('tox'),
    paint: { 'line-color': CHEM_COLORS.tox, 'line-width': 1.5 },
  });
}

export function removeChemZones(map: MLMap): void {
  for (const id of [TOX_LINE, TOX_FILL, BUF_LINE, BUF_FILL]) {
    if (map.getLayer(id)) map.removeLayer(id);
  }
  if (map.getSource(SOURCE)) map.removeSource(SOURCE);
}
