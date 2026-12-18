import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';

import { formatClock } from '../playback/Timeline';
import type { ZoneEvac } from '../types';
import TimeSeriesChart, { indexAt } from './TimeSeriesChart';
import { KpiGrid, num, Segmented, SectionTitle } from './ui';

interface Props {
  data: ZoneEvac;
  /** 코드 → 이름 (stats.json) */
  names: Record<string, string> | null;
  now: number;
  onSeek?: (sec: number) => void;
}

type Metric = 'permPct' | 'tempPct' | 'shelterPct';
const METRICS: { key: Metric; label: string }[] = [
  { key: 'permPct', label: '상주인구 이탈률' },
  { key: 'tempPct', label: '유동인구 이탈률' },
  { key: 'shelterPct', label: '구호소 도착률' },
];
type SortKey = 'slow' | 'pop' | 'reach';
const SORTS: { key: SortKey; label: string }[] = [
  { key: 'slow', label: '느린 순' },
  { key: 'reach', label: '90% 도달 늦은 순' },
  { key: 'pop', label: '인구 순' },
];
const MILESTONE = 90;
const PAGE = 20;
const AREA_COLOR: Record<string, string> = { PAZ: '#ef4444', UPZW: '#f97316', UPZ: '#3b82f6' };

/**
 * 행정동별 대피 진행 (EvacuationRateByZone.txt → zone-evac.json) — 통계 모달 탭 본문.
 * 상주(Perm)·유동(Temp) 인구 이탈률과 구호소 도착률을 행정동 단위로 비교한다.
 */
export default function ZoneChart({ data, names, now, onSeek }: Props) {
  const [metric, setMetric] = useState<Metric>('permPct');
  const [sort, setSort] = useState<SortKey>('slow');
  const [withEtc, setWithEtc] = useState(false);
  const [query, setQuery] = useState('');
  const [showAll, setShowAll] = useState(false);

  const { times } = data;
  const idx = indexAt(times, now);

  const zones = useMemo(
    () =>
      Object.entries(data.zones)
        .filter(([code]) => withEtc || !data.etc?.[code])
        .map(([code, z]) => {
          const series = z[metric];
          const reachIdx = series.findIndex((v) => v >= MILESTONE);
          // 해당 인구가 없는 행정동은 지표가 의미 없다
          const base = metric === 'tempPct' ? z.temp : z.perm + (metric === 'shelterPct' ? z.temp : 0);
          return {
            code,
            name: data.etc?.[code]?.name ?? names?.[code] ?? `행정동 ${code}`,
            etc: !!data.etc?.[code],
            area: z.area,
            perm: z.perm,
            temp: z.temp,
            base,
            series,
            value: idx >= 0 ? series[idx] : 0,
            reach: reachIdx >= 0 ? times[reachIdx] : null,
          };
        })
        .filter((z) => z.base > 0),
    [data, names, metric, withEtc, idx, times],
  );

  // 인구 가중 평균 계열 (그래프용)
  const avgSeries = useMemo(() => {
    const total = zones.reduce((s, z) => s + z.base, 0) || 1;
    return times.map((_, i) => zones.reduce((s, z) => s + z.series[i] * z.base, 0) / total);
  }, [zones, times]);

  const rows = useMemo(() => {
    const q = query.trim();
    const list = zones.filter((z) => !q || z.name.includes(q) || z.code === q);
    const reachKey = (z: (typeof list)[number]) => z.reach ?? Infinity;
    return list.sort((a, b) =>
      sort === 'slow' ? a.value - b.value : sort === 'pop' ? b.base - a.base : reachKey(b) - reachKey(a),
    );
  }, [zones, sort, query]);

  const reached = zones.filter((z) => z.reach != null && z.reach <= now).length;
  const slowest = [...zones].sort((a, b) => a.value - b.value)[0];
  const metricLabel = METRICS.find((m) => m.key === metric)!.label;

  const visible = showAll ? rows : rows.slice(0, PAGE);

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Segmented value={metric} options={METRICS} onChange={setMetric} />
        <label className="ml-auto flex items-center gap-1 text-[11px] text-gray-600">
          <input type="checkbox" checked={withEtc} onChange={(e) => setWithEtc(e.target.checked)} />
          특수시설(학교 등) 포함
        </label>
      </div>

      <KpiGrid
        items={[
          {
            label: '대상 행정동',
            value: `${zones.length}곳`,
            sub: `상주 ${num(zones.reduce((s, z) => s + z.perm, 0))} · 유동 ${num(zones.reduce((s, z) => s + z.temp, 0))}명`,
            color: '#6366f1',
          },
          {
            label: `평균 ${metricLabel}`,
            value: `${(idx >= 0 ? avgSeries[idx] : 0).toFixed(1)}%`,
            sub: '인구 가중 평균',
            color: '#3b82f6',
          },
          {
            label: `${MILESTONE}% 도달`,
            value: `${reached}곳`,
            sub: `${zones.length}곳 중 · 현재 시각 기준`,
            color: '#10b981',
          },
          {
            label: '가장 느린 행정동',
            value: slowest ? `${slowest.value.toFixed(1)}%` : '-',
            sub: slowest?.name,
            color: '#ef4444',
          },
        ]}
      />

      <div className="pt-2">
        <TimeSeriesChart
          times={times}
          series={[{ key: 'avg', label: `평균 ${metricLabel}`, color: '#3b82f6', values: avgSeries }]}
          yMax={100}
          yTicks={[0, 25, 50, 75, 100]}
          format={(v) => `${v.toFixed(1)}%`}
          refLines={[{ value: MILESTONE, label: `${MILESTONE}%` }]}
          now={now}
          onSeek={onSeek}
        />
      </div>

      <SectionTitle
        right={
          <>
            <Segmented value={sort} options={SORTS} onChange={setSort} />
            <div className="relative">
              <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="행정동 검색"
                className="w-36 rounded-md border border-gray-300 py-1 pl-7 pr-2 text-xs focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-200"
              />
            </div>
          </>
        }
      >
        행정동별 {metricLabel}
      </SectionTitle>

      <table className="w-full text-xs">
        <thead>
          <tr className="border-b border-gray-200 text-left text-[11px] text-gray-500">
            <th className="w-8 py-1.5 font-medium">#</th>
            <th className="py-1.5 font-medium">행정동</th>
            <th className="py-1.5 font-medium">권역</th>
            <th className="py-1.5 text-right font-medium">상주</th>
            <th className="py-1.5 text-right font-medium">유동</th>
            <th className="w-[30%] py-1.5 pl-4 font-medium">현재</th>
            <th className="py-1.5 text-right font-medium">{MILESTONE}% 도달</th>
          </tr>
        </thead>
        <tbody>
          {visible.map((z, i) => (
            <tr key={z.code} className="border-b border-gray-100 tabular-nums">
              <td className="py-1.5 text-gray-400">{i + 1}</td>
              <td className="max-w-0 truncate py-1.5 font-medium text-gray-800" title={`${z.name} (${z.code})`}>
                {z.name}
                {z.etc && <span className="ml-1.5 text-[10px] font-normal text-gray-400">시설</span>}
              </td>
              <td className="py-1.5">
                {z.area && (
                  <span className="text-[11px] font-semibold" style={{ color: AREA_COLOR[z.area] ?? '#6b7280' }}>
                    {z.area}
                  </span>
                )}
              </td>
              <td className="py-1.5 text-right text-gray-600">{num(z.perm)}</td>
              <td className="py-1.5 text-right text-gray-600">{num(z.temp)}</td>
              <td className="py-1.5 pl-4">
                <div className="flex items-center gap-2">
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-gray-100">
                    <div
                      className="h-full rounded-full"
                      style={{ width: `${z.value}%`, background: z.value >= MILESTONE ? '#10b981' : '#3b82f6' }}
                    />
                  </div>
                  <span className="w-12 text-right text-gray-700">{z.value.toFixed(1)}%</span>
                </div>
              </td>
              <td className={`py-1.5 text-right ${z.reach == null ? 'text-red-500' : 'text-gray-700'}`}>
                {z.reach != null ? formatClock(z.reach) : '미도달'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!rows.length && <p className="py-6 text-center text-xs text-gray-400">조건에 맞는 행정동이 없습니다</p>}
      {rows.length > PAGE && (
        <button
          type="button"
          onClick={() => setShowAll((v) => !v)}
          className="mt-2 w-full rounded-md py-1.5 text-xs font-medium text-gray-500 hover:bg-gray-50 hover:text-gray-800"
        >
          {showAll ? '접기' : `전체 ${rows.length}곳 보기`}
        </button>
      )}
    </div>
  );
}
