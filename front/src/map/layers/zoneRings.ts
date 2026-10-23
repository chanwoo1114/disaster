import type { GeoJSONSource, Map as MLMap } from 'maplibre-gl';
import type { FeatureCollection, Polygon } from 'geojson';

/**
 * 원자력 외 재난(화학·풍수해·폭풍해일·기타)의 대상지 범위 원
 * - EEZ(대피구역): 주황 실선 + 아주 옅은 면
 * - TAZ(분석 범위): 회색 점선 원 (채움 없음)
 */

const SOURCE = 'zone-rings';
const EEZ_FILL = 'zone-eez-fill';
const EEZ_LINE = 'zone-eez-line';
const TAZ_LINE = 'zone-taz-line';

export const ZONE_RING_COLORS = { eez: '#ea580c', taz: '#475569' };

const R_EARTH = 6371;
const D2R = Math.PI / 180;

/** 중심 (lng,lat) 반지름 rKm 원 폴리곤 (구면) */
export function circlePolygon(lng: number, lat: number, rKm: number, steps = 128): Polygon {
  const delta = rKm / R_EARTH;
  const phi1 = lat * D2R;
  const ring: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const theta = (360 * i * D2R) / steps;
    const phi2 = Math.asin(
      Math.sin(phi1) * Math.cos(delta) + Math.cos(phi1) * Math.sin(delta) * Math.cos(theta),
    );
    const lambda2 =
      lng * D2R +
      Math.atan2(
        Math.sin(theta) * Math.sin(delta) * Math.cos(phi1),
        Math.cos(delta) - Math.sin(phi1) * Math.sin(phi2),
      );
    ring.push([lambda2 / D2R, phi2 / D2R]);
  }
  return { type: 'Polygon', coordinates: [ring] };
}

export interface ZoneRingOptions {
  lng: number;
  lat: number;
  eez: number;
  taz: number;
}

function buildData({ lng, lat, eez, taz }: ZoneRingOptions): FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: [
      { type: 'Feature', properties: { kind: 'eez' }, geometry: circlePolygon(lng, lat, eez) },
      { type: 'Feature', properties: { kind: 'taz' }, geometry: circlePolygon(lng, lat, taz) },
    ],
  };
}

export function updateZoneRings(map: MLMap, opts: ZoneRingOptions): void {
  const data = buildData(opts);
  const src = map.getSource(SOURCE) as GeoJSONSource | undefined;
  if (src) {
    src.setData(data);
    return;
  }
  map.addSource(SOURCE, { type: 'geojson', data });

  // 화학 피해범위·링크 아래에 깐다
  const before = ['chem-buf-fill', 'links-casing'].find((id) => map.getLayer(id));
  const add = (layer: Parameters<MLMap['addLayer']>[0]) => map.addLayer(layer, before);

  add({
    id: EEZ_FILL,
    type: 'fill',
    source: SOURCE,
    filter: ['==', ['get', 'kind'], 'eez'],
    paint: { 'fill-color': ZONE_RING_COLORS.eez, 'fill-opacity': 0.06 },
  });
  add({
    id: EEZ_LINE,
    type: 'line',
    source: SOURCE,
    filter: ['==', ['get', 'kind'], 'eez'],
    paint: { 'line-color': ZONE_RING_COLORS.eez, 'line-width': 2 },
  });
  add({
    id: TAZ_LINE,
    type: 'line',
    source: SOURCE,
    filter: ['==', ['get', 'kind'], 'taz'],
    paint: { 'line-color': ZONE_RING_COLORS.taz, 'line-width': 1.5, 'line-dasharray': [3, 2] },
  });
}

export function removeZoneRings(map: MLMap): void {
  for (const id of [TAZ_LINE, EEZ_LINE, EEZ_FILL]) {
    if (map.getLayer(id)) map.removeLayer(id);
  }
  if (map.getSource(SOURCE)) map.removeSource(SOURCE);
}
