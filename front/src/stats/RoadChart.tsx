import { useState } from 'react';

import { RANK_LABELS } from '../map/panels/SelectionCard';
import { formatClock } from '../playback/Timeline';
import type { ScenarioStats } from '../types';
import TimeSeriesChart, { indexAt } from './TimeSeriesChart';
import { KpiGrid, niceTicks, num, Segmented, SectionTitle } from './ui';

interface Props {
  data: NonNullable<ScenarioStats['roads']>;
  now: number;
  onSeek?: (sec: number) => void;
}

type View = 'congested' | 'ratio';

/**
 * 도로 혼잡 (LinkTravelInformation_*.txt) — 통계 모달 탭 본문.
 * 정체 링크 수 / 교통량 가중 평균 속도비 추이와 가장 오래 막힌 도로 순위.
 */
export default function RoadChart({ data, now, onSeek }: Props) {
  const [view, setView] = useState<View>('congested');
  const idx = indexAt(data.times, now);
  const at = (arr: number[]) => (idx >= 0 ? arr[idx] : arr[0]);
  const congestedPct = Math.round(data.congestedRatio * 100);
  const jamPct = Math.round(data.jamRatio * 100);
  const cMax = Math.max(...data.congested, 1) * 1.1;

  return (
    <div>
      <KpiGrid
        items={[
          {
            label: '정체 링크',
            value: `${num(at(data.congested))}개`,
            sub: `속도 < 자유속도 ${congestedPct}% · 현재 시각`,
            color: '#ef4444',
          },
          { label: '평균 속도비', value: `${at(data.avgRatio).toFixed(1)}%`, sub: '교통량 가중 · 속도 / 자유속도', color: '#3b82f6' },
          { label: '평균 속도', value: `${at(data.avgSpeed).toFixed(1)} km/h`, sub: '교통량 가중', color: '#10b981' },
          {
            label: '정체 최고조',
            value: formatClock(data.peakTime),
            sub: `정체 링크 ${num(data.peakCongested)}개`,
            color: '#f97316',
          },
        ]}
      />

      <div className="mt-3 flex justify-end">
        <Segmented
          value={view}
          options={[
            { key: 'congested', label: '정체 링크 수' },
            { key: 'ratio', label: '평균 속도비' },
          ]}
          onChange={setView}
        />
      </div>
      <div className="pt-1">
        {view === 'congested' ? (
          <TimeSeriesChart
            times={data.times}
            series={[{ key: 'c', label: '정체 링크', color: '#ef4444', values: data.congested }]}
            yMax={cMax}
            yTicks={niceTicks(cMax)}
            format={(v) => num(v)}
            now={now}
            onSeek={onSeek}
          />
        ) : (
          <TimeSeriesChart
            times={data.times}
            series={[{ key: 'r', label: '평균 속도비', color: '#3b82f6', values: data.avgRatio }]}
            yMax={100}
            yTicks={[0, 25, 50, 75, 100]}
            format={(v) => `${v.toFixed(1)}%`}
            refLines={[{ value: congestedPct, label: `정체 기준 ${congestedPct}%`, color: '#ef4444' }]}
            now={now}
            onSeek={onSeek}
          />
        )}
      </div>

      <SectionTitle right={<span className="text-[11px] text-gray-400">심한 정체 = 속도 &lt; 자유속도 {jamPct}% · 같은 도로명은 한 번만</span>}>
        오래 막힌 도로
      </SectionTitle>
      <table className="w-full text-xs">
        <thead>
          <tr className="border-b border-gray-200 text-left text-[11px] text-gray-500">
            <th className="w-8 py-1.5 font-medium">#</th>
            <th className="w-[20%] py-1.5 font-medium">도로</th>
            <th className="py-1.5 font-medium">등급</th>
            <th className="w-[28%] py-1.5 font-medium">심한 정체 시간</th>
            <th className="py-1.5 text-right font-medium">최저 / 자유속도</th>
            <th className="py-1.5 text-right font-medium">최저 시각</th>
            <th className="py-1.5 text-right font-medium">교통량</th>
          </tr>
        </thead>
        <tbody>
          {data.worst.map((w, i) => {
            const maxJam = data.worst[0]?.jamMin || 1;
            return (
              <tr key={w.link} className="border-b border-gray-100 tabular-nums">
                <td className="py-1.5 text-gray-400">{i + 1}</td>
                <td className="max-w-0 truncate py-1.5 font-medium text-gray-800" title={`링크 ${w.link}`}>
                  {w.name || `링크 ${w.link}`}
                </td>
                <td className="py-1.5 text-gray-500">{RANK_LABELS[w.rank] ?? w.rank}</td>
                <td className="py-1.5 pr-3">
                  <div className="flex items-center gap-2">
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-gray-100">
                      <div className="h-full rounded-full bg-red-500" style={{ width: `${(w.jamMin / maxJam) * 100}%` }} />
                    </div>
                    <span className="w-20 whitespace-nowrap text-right text-gray-700">
                      {w.jamMin >= 60 ? `${Math.floor(w.jamMin / 60)}시간 ${w.jamMin % 60 ? `${w.jamMin % 60}분` : ''}` : `${w.jamMin}분`}
                    </span>
                  </div>
                </td>
                <td className="py-1.5 text-right text-gray-700">
                  {w.minSpeed} / {w.fspeed} km/h
                </td>
                <td className="py-1.5 text-right text-gray-700">{formatClock(w.minTime)}</td>
                <td className="py-1.5 text-right text-gray-600">{num(w.vol)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
