import { formatClock } from '../playback/Timeline';
import type { EvacRate } from '../types';
import TimeSeriesChart, { indexAt } from './TimeSeriesChart';

interface Props {
  data: EvacRate;
  /** 재생 시각(초) — 세로선·현재값 기준 */
  now: number;
  /** 그래프 클릭 시 그 시각으로 재생 위치 이동 */
  onSeek?: (sec: number) => void;
}

/** 권역 키 → 표시 이름·설명·색. 목록에 없는 키는 회색으로 그대로 표시 */
const SERIES_STYLE: Record<string, { label: string; desc: string; color: string }> = {
  PAZ: { label: 'PAZ', desc: '예방적 보호조치구역 이탈', color: '#ef4444' },
  UPZW: { label: 'UPZW', desc: 'UPZ 풍하방향 이탈', color: '#f97316' },
  UPZ: { label: 'UPZ', desc: '긴급보호조치구역 이탈', color: '#3b82f6' },
  Shelter: { label: '구호소', desc: '구호소 도착', color: '#10b981' },
};
const MILESTONE = 90;

/**
 * 권역별 대피율 그래프 (EvacuationRateByTime.txt) — 통계 모달 탭 본문.
 * 권역 선은 그 권역을 빠져나간 비율(실선+면), 구호소는 도착 비율(점선).
 */
export default function EvacRateChart({ data, now, onSeek }: Props) {
  const { times, series } = data;
  const idx = indexAt(times, now);
  const keys = Object.keys(series);
  const style = (k: string) => SERIES_STYLE[k] ?? { label: k, desc: '', color: '#6b7280' };
  const reachAt = (k: string) => {
    const i = series[k].findIndex((v) => v >= MILESTONE);
    return i >= 0 ? times[i] : null;
  };

  return (
    <div>
      {/* 권역 카드 */}
      <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${keys.length}, minmax(0, 1fr))` }}>
        {keys.map((k) => {
          const s = style(k);
          const v = idx >= 0 ? series[k][idx] : 0;
          const reach = reachAt(k);
          return (
            <div key={k} className="relative overflow-hidden rounded-xl border border-gray-200 bg-white px-2.5 py-2">
              <span className="absolute inset-y-0 left-0 w-1" style={{ background: s.color }} />
              <span className="text-xs font-semibold" style={{ color: s.color }}>
                {s.label}
              </span>
              <p className="truncate text-[10px] text-gray-400" title={s.desc}>
                {s.desc}
              </p>
              <p className="mt-0.5 text-xl font-bold tabular-nums">
                {v.toFixed(1)}
                <span className="ml-0.5 text-sm font-medium text-gray-400">%</span>
              </p>
              <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-gray-100">
                <div className="h-full rounded-full transition-[width] duration-300" style={{ width: `${v}%`, background: s.color }} />
              </div>
              <p className="mt-1.5 text-[10px] text-gray-500">
                {MILESTONE}% 도달{' '}
                <span className="font-medium tabular-nums text-gray-800">{reach != null ? formatClock(reach) : '미도달'}</span>
              </p>
            </div>
          );
        })}
      </div>

      <div className="pt-2">
        <TimeSeriesChart
          times={times}
          series={keys.map((k) => ({
            key: k,
            label: style(k).label,
            color: style(k).color,
            values: series[k],
            dashed: k === 'Shelter',
          }))}
          yMax={100}
          yTicks={[0, 25, 50, 75, 100]}
          format={(v) => `${v.toFixed(v % 1 ? 1 : 0)}%`}
          refLines={[{ value: MILESTONE, label: `${MILESTONE}%` }]}
          now={now}
          onSeek={onSeek}
        />
      </div>
    </div>
  );
}
