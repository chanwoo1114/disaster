import { useEffect, useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';

import { fetchCompare } from '../api/client';
import { formatClock } from '../playback/Timeline';
import { scenarioDetail } from '../setup/SetupPanel';
import type { ScenarioCompare, ScenarioMeta } from '../types';
import TimeSeriesChart, { align, unionTimes } from './TimeSeriesChart';
import { Empty, num, Segmented, SectionTitle } from './ui';

interface Props {
  sessionId: string;
  scenarios: ScenarioMeta[];
  /** 지금 지도에 띄운 시나리오 (강조) */
  current: string | null;
  now: number;
  onSeek?: (sec: number) => void;
}

const MILESTONE = 90;
const PALETTE = ['#2563eb', '#ef4444', '#10b981', '#f97316', '#8b5cf6', '#0891b2', '#db2777', '#65a30d'];
const KEY_LABEL: Record<string, string> = { PAZ: 'PAZ', UPZW: 'UPZW', UPZ: 'UPZ', Shelter: '구호소' };

/**
 * 시나리오 비교 — 세션의 모든 시나리오 권역별 대피율 겹쳐 보기 + 주요 지표 표.
 * 탭을 열 때 한 번 불러온다 (준비 안 된 시나리오는 서버가 그 자리에서 집계).
 */
export default function CompareTab({ sessionId, scenarios, current, now, onSeek }: Props) {
  const [data, setData] = useState<ScenarioCompare[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [key, setKey] = useState<string>('PAZ');

  useEffect(() => {
    const ctrl = new AbortController();
    fetchCompare(sessionId, ctrl.signal)
      .then(setData)
      .catch((e) => {
        if (e instanceof DOMException && e.name === 'AbortError') return;
        setError(e instanceof Error ? e.message : '비교 자료를 불러오지 못했습니다');
      });
    return () => ctrl.abort();
  }, [sessionId]);

  const keys = useMemo(() => {
    const s = new Set<string>();
    for (const d of data ?? []) for (const k of Object.keys(d.evacRate?.series ?? {})) s.add(k);
    return [...s];
  }, [data]);
  const activeKey = keys.includes(key) ? key : keys[0];

  if (error) return <Empty>{error}</Empty>;
  if (!data)
    return (
      <div className="flex items-center justify-center gap-2 py-16 text-sm text-gray-500">
        <Loader2 className="h-4 w-4 animate-spin" />
        시나리오 비교 자료를 모으는 중…
      </div>
    );
  if (data.length < 2) return <Empty>비교할 시나리오가 하나뿐입니다</Empty>;

  const color = (name: string) => PALETTE[data.findIndex((d) => d.name === name) % PALETTE.length];
  const withRate = data.filter((d) => d.evacRate?.series[activeKey]);
  const times = unionTimes(...withRate.map((d) => d.evacRate!.times));
  const reach = (d: ScenarioCompare, k: string) => {
    const v = d.evacRate?.series[k];
    if (!v) return null;
    const i = v.findIndex((x) => x >= MILESTONE);
    return i >= 0 ? d.evacRate!.times[i] : -1;
  };

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        {data.map((d) => (
          <span key={d.name} className="flex items-center gap-1.5 text-xs text-gray-700">
            <span className="h-2.5 w-2.5 rounded-full" style={{ background: color(d.name) }} />
            <span className={d.name === current ? 'font-semibold text-gray-900' : ''}>{d.name}</span>
          </span>
        ))}
        {keys.length > 0 && (
          <div className="ml-auto">
            <Segmented value={activeKey} options={keys.map((k) => ({ key: k, label: KEY_LABEL[k] ?? k }))} onChange={setKey} />
          </div>
        )}
      </div>

      {withRate.length > 0 ? (
        <TimeSeriesChart
          times={times}
          series={withRate.map((d) => ({
            key: d.name,
            label: d.name,
            color: color(d.name),
            values: align(d.evacRate!.times, d.evacRate!.series[activeKey], times, true),
            dashed: d.name !== current,
          }))}
          yMax={100}
          yTicks={[0, 25, 50, 75, 100]}
          format={(v) => `${v.toFixed(1)}%`}
          refLines={[{ value: MILESTONE, label: `${MILESTONE}%` }]}
          now={now}
          onSeek={onSeek}
        />
      ) : (
        <Empty>권역별 대피율 자료가 없습니다</Empty>
      )}
      <p className="mt-1 text-[11px] text-gray-400">실선 = 지금 보고 있는 시나리오 · {KEY_LABEL[activeKey] ?? activeKey} 기준</p>

      <SectionTitle>주요 지표</SectionTitle>
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b border-gray-200 text-left text-[11px] text-gray-500">
              <th className="py-1.5 pr-2 font-medium">시나리오</th>
              <th className="py-1.5 pr-2 font-medium">조건</th>
              {keys.map((k) => (
                <th key={k} className="py-1.5 pr-2 text-right font-medium">
                  {KEY_LABEL[k] ?? k} {MILESTONE}%
                </th>
              ))}
              <th className="py-1.5 pr-2 text-right font-medium">평균 통행</th>
              <th className="py-1.5 pr-2 text-right font-medium">자차 / 버스 인원</th>
              <th className="py-1.5 text-right font-medium">정체 최고조</th>
            </tr>
          </thead>
          <tbody>
            {data.map((d) => {
              const meta = scenarios.find((s) => s.name === d.name);
              const st = d.stats;
              return (
                <tr key={d.name} className={`border-b border-gray-100 tabular-nums ${d.name === current ? 'bg-blue-50/50' : ''}`}>
                  <td className="py-1.5 pr-2">
                    <span className="flex items-center gap-1.5 font-semibold text-gray-900">
                      <span className="h-2 w-2 rounded-full" style={{ background: color(d.name) }} />
                      {d.name}
                    </span>
                  </td>
                  <td className="max-w-[16rem] truncate py-1.5 pr-2 text-gray-500" title={meta ? scenarioDetail(meta) : ''}>
                    {meta ? scenarioDetail(meta) || '-' : '-'}
                  </td>
                  {keys.map((k) => {
                    const r = reach(d, k);
                    return (
                      <td key={k} className={`py-1.5 pr-2 text-right ${r === -1 ? 'text-red-500' : 'text-gray-700'}`}>
                        {r == null ? '-' : r === -1 ? '미도달' : formatClock(r)}
                      </td>
                    );
                  })}
                  <td className="py-1.5 pr-2 text-right text-gray-700">{st?.travel ? `${Math.round(st.travel.avgMin)}분` : '-'}</td>
                  <td className="py-1.5 pr-2 text-right text-gray-700">
                    {st?.auto || st?.bus ? `${num(st?.auto?.persons ?? 0)} / ${num(st?.bus?.passengers ?? 0)}` : '-'}
                  </td>
                  <td className="py-1.5 text-right text-gray-700">
                    {st?.roads ? `${formatClock(st.roads.peakTime)} (${num(st.roads.peakCongested)})` : '-'}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
