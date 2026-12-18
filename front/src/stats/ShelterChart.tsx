import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';

import type { ShelterCollection, ShelterStatus } from '../types';
import TimeSeriesChart, { indexAt } from './TimeSeriesChart';
import { compact, KpiGrid, niceTicks, num } from './ui';

interface Props {
  status: ShelterStatus;
  /** 대피소 이름 조회용 (없으면 ID 로 표시) */
  shelters: ShelterCollection | null;
  /** 코드 → 이름 (stats.json). 8자리 행정동 코드가 대피소로 잡힌 경우 */
  names: Record<string, string> | null;
  /** 재생 시각(초) */
  now: number;
  onSeek?: (sec: number) => void;
}

type SortKey = 'capRate' | 'arrival' | 'assignRate';
const SORTS: { key: SortKey; label: string }[] = [
  { key: 'capRate', label: '수용률' },
  { key: 'arrival', label: '도착 인원' },
  { key: 'assignRate', label: '배정 대비 도착률' },
];
const PAGE = 20;

const COLOR = { arrival: '#10b981', cap: '#f97316', assign: '#3b82f6', over: '#ef4444' };

/**
 * 대피소 현황 (ShelterStatus.txt) — 통계 모달 탭 본문.
 * 수용률 = 도착 / 수용 인원, 배정 대비 도착률 = 도착 / 배정 인원 (원본 %Arrival).
 */
export default function ShelterChart({ status, shelters, names: codeNames, now, onSeek }: Props) {
  const [sort, setSort] = useState<SortKey>('capRate');
  const [overOnly, setOverOnly] = useState(false);
  const [query, setQuery] = useState('');
  const [showAll, setShowAll] = useState(false);

  const names = useMemo(() => {
    const m = new Map<string, string>(Object.entries(codeNames ?? {}));
    for (const f of shelters?.features ?? []) if (f.properties.name) m.set(String(f.properties.shelter_id), f.properties.name);
    return m;
  }, [shelters, codeNames]);

  const { times } = status;
  const list = useMemo(() => Object.entries(status.shelters), [status]);
  const totals = useMemo(() => {
    const arrival = times.map((_, i) => list.reduce((sum, [, s]) => sum + s.arrival[i], 0));
    const cap = list.reduce((sum, [, s]) => sum + s.cap, 0);
    const assign = list.reduce((sum, [, s]) => sum + s.assign, 0);
    return { arrival, cap, assign };
  }, [times, list]);

  const idx = indexAt(times, now);
  const arrivalNow = idx >= 0 ? totals.arrival[idx] : 0;

  const rows = useMemo(() => {
    const q = query.trim();
    return list
      .map(([id, s]) => {
        const arrival = idx >= 0 ? s.arrival[idx] : 0;
        return {
          id,
          // 8자리는 행정동 코드 (행정동 단위 대피 장소)
          name: names.get(id) ?? (id.length === 8 ? `행정동 ${id}` : `대피소 ${id}`),
          adm: id.length === 8,
          cap: s.cap,
          assign: s.assign,
          arrival,
          capRate: s.cap > 0 ? (arrival / s.cap) * 100 : 0,
          assignRate: idx >= 0 ? s.pct[idx] : 0,
        };
      })
      .filter((r) => (!overOnly || r.arrival > r.cap) && (!q || r.name.includes(q) || r.id === q))
      .sort((a, b) => b[sort] - a[sort]);
  }, [list, names, idx, sort, overOnly, query]);

  const overCount = list.filter(([, s]) => idx >= 0 && s.arrival[idx] > s.cap).length;
  const openCount = list.filter(([, s]) => idx >= 0 && s.arrival[idx] > 0).length;
  const yMax = Math.max(totals.cap, totals.assign, ...totals.arrival) * 1.08;

  const kpis = [
    {
      label: '도착 인원',
      value: num(arrivalNow),
      sub: `배정 ${num(totals.assign)}명 중 ${((arrivalNow / Math.max(totals.assign, 1)) * 100).toFixed(1)}%`,
      color: COLOR.arrival,
    },
    {
      label: '전체 수용률',
      value: `${((arrivalNow / Math.max(totals.cap, 1)) * 100).toFixed(1)}%`,
      sub: `총 수용 ${num(totals.cap)}명`,
      color: COLOR.cap,
    },
    { label: '운영 중 대피소', value: `${openCount}곳`, sub: `전체 ${list.length}곳 중 도착자 있음`, color: COLOR.assign },
    { label: '수용 초과', value: `${overCount}곳`, sub: '도착 인원 > 수용 인원', color: COLOR.over },
  ];

  const visible = showAll ? rows : rows.slice(0, PAGE);

  return (
    <div>
      <KpiGrid items={kpis} />

      <div className="pt-2">
        <TimeSeriesChart
          times={times}
          series={[{ key: 'arrival', label: '도착 인원', color: COLOR.arrival, values: totals.arrival }]}
          yMax={yMax}
          yTicks={niceTicks(yMax)}
          format={(v) => compact.format(v)}
          refLines={[
            { value: totals.assign, label: `총 배정 ${compact.format(totals.assign)}`, color: COLOR.assign },
            { value: totals.cap, label: `총 수용 ${compact.format(totals.cap)}`, color: COLOR.cap },
          ]}
          now={now}
          onSeek={onSeek}
        />
      </div>

      {/* 대피소 목록 */}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <h4 className="text-sm font-semibold text-gray-900">대피소별 현황</h4>
        <div className="flex gap-0.5 rounded-lg bg-gray-100 p-0.5">
          {SORTS.map((s) => (
            <button
              key={s.key}
              type="button"
              onClick={() => setSort(s.key)}
              className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                sort === s.key ? 'bg-white text-blue-700 shadow-sm' : 'text-gray-500 hover:text-gray-800'
              }`}
            >
              {s.label}순
            </button>
          ))}
        </div>
        <label className="flex items-center gap-1 text-[11px] text-gray-600">
          <input type="checkbox" checked={overOnly} onChange={(e) => setOverOnly(e.target.checked)} />
          수용 초과만
        </label>
        <div className="relative ml-auto">
          <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="대피소 검색"
            className="w-40 rounded-md border border-gray-300 py-1 pl-7 pr-2 text-xs focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-200"
          />
        </div>
      </div>

      <table className="mt-2 w-full text-xs">
        <thead>
          <tr className="border-b border-gray-200 text-left text-[11px] text-gray-500">
            <th className="w-8 py-1.5 font-medium">#</th>
            <th className="py-1.5 font-medium">대피소</th>
            <th className="py-1.5 text-right font-medium">수용</th>
            <th className="py-1.5 text-right font-medium">배정</th>
            <th className="py-1.5 text-right font-medium">도착</th>
            <th className="w-[34%] py-1.5 pl-4 font-medium">수용률</th>
          </tr>
        </thead>
        <tbody>
          {visible.map((r, i) => {
            const over = r.arrival > r.cap;
            return (
              <tr key={r.id} className="border-b border-gray-100 tabular-nums">
                <td className="py-1.5 text-gray-400">{i + 1}</td>
                <td className="max-w-0 truncate py-1.5 font-medium text-gray-800" title={r.name}>
                  {r.name}
                  {r.adm && <span className="ml-1.5 text-[10px] font-normal text-gray-400">행정동</span>}
                </td>
                <td className="py-1.5 text-right text-gray-600">{num(r.cap)}</td>
                <td className="py-1.5 text-right text-gray-600">{num(r.assign)}</td>
                <td className="py-1.5 text-right text-gray-900">{num(r.arrival)}</td>
                <td className="py-1.5 pl-4">
                  <div className="flex items-center gap-2">
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-gray-100">
                      <div
                        className="h-full rounded-full"
                        style={{ width: `${Math.min(r.capRate, 100)}%`, background: over ? COLOR.over : COLOR.arrival }}
                      />
                    </div>
                    <span className={`w-14 text-right ${over ? 'font-semibold text-red-600' : 'text-gray-700'}`}>
                      {r.capRate.toFixed(0)}%
                    </span>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {!rows.length && <p className="py-6 text-center text-xs text-gray-400">조건에 맞는 대피소가 없습니다</p>}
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
