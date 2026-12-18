import { useId, useState } from 'react';

import { formatClock } from '../playback/Timeline';

export interface ChartSeries {
  key: string;
  label: string;
  color: string;
  /** times 와 같은 길이 */
  values: number[];
  /** 점선 (면 채우기 없음) */
  dashed?: boolean;
}

export interface RefLine {
  value: number;
  label: string;
  color?: string;
}

interface Props {
  times: number[];
  series: ChartSeries[];
  /** y축 최댓값 */
  yMax: number;
  /** y축 눈금 값 */
  yTicks: number[];
  /** 눈금·툴팁 값 표기 */
  format: (v: number) => string;
  /** 가로 기준선 (예: 90%, 총 수용 인원) */
  refLines?: RefLine[];
  /** 재생 시각(초) */
  now: number;
  /** 클릭 시 그 시각으로 재생 위치 이동 */
  onSeek?: (sec: number) => void;
}

const W = 760;
const H = 260;
const PAD = { l: 48, r: 16, t: 14, b: 28 };

/** 현재 시각 이전 마지막 시점 인덱스. 시작 전이면 -1 */
export function indexAt(times: number[], sec: number): number {
  let idx = -1;
  for (let i = 0; i < times.length && times[i] <= sec; i++) idx = i;
  return idx;
}

/**
 * 시간축이 다른 계열을 공통 시간축으로 맞춘다.
 * cumulative: 누적값(대피율 등) — 사이·이후는 직전 값, 시작 전은 0. 아니면 없는 시점은 0.
 */
export function align(times: number[], values: number[], target: number[], cumulative: boolean): number[] {
  const m = new Map(times.map((t, i) => [t, values[i]]));
  let last = 0;
  return target.map((t) => {
    const v = m.get(t);
    if (v != null) last = v;
    return v ?? (cumulative && t >= times[0] ? last : 0);
  });
}

/** 여러 시간축의 합집합 (정렬) */
export function unionTimes(...lists: number[][]): number[] {
  return [...new Set(lists.flat())].sort((a, b) => a - b);
}

/**
 * 통계 모달 공용 시계열 그래프 — 재생 시각 세로선, 마우스 툴팁, 클릭 시 시각 이동.
 * 실선 시리즈는 아래에 옅은 면을 깐다.
 */
export default function TimeSeriesChart({ times, series, yMax, yTicks, format, refLines = [], now, onSeek }: Props) {
  const [hover, setHover] = useState<number | null>(null);
  const uid = useId();

  const t0 = times[0];
  const t1 = times[times.length - 1];
  const x = (t: number) => PAD.l + ((t - t0) / Math.max(t1 - t0, 1)) * (W - PAD.l - PAD.r);
  const y = (v: number) => PAD.t + (1 - v / Math.max(yMax, 1e-9)) * (H - PAD.t - PAD.b);
  const baseY = y(0);
  const idx = indexAt(times, now);

  // 정각 눈금
  const hours: number[] = [];
  for (let h = Math.ceil(t0 / 3600) * 3600; h <= t1; h += 3600) hours.push(h);
  const step = Math.ceil(hours.length / 9);
  const ticks = hours.filter((_, i) => i % step === 0);

  const cursorX = x(Math.min(Math.max(now, t0), t1));

  // SVG 좌표 → 가장 가까운 시점
  const pick = (e: React.MouseEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const sx = ((e.clientX - r.left) / r.width) * W;
    const t = t0 + ((sx - PAD.l) / (W - PAD.l - PAD.r)) * (t1 - t0);
    let best = 0;
    for (let i = 1; i < times.length; i++) if (Math.abs(times[i] - t) < Math.abs(times[best] - t)) best = i;
    return best;
  };

  const hx = hover != null ? x(times[hover]) : null;

  return (
    <div className="relative">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full cursor-crosshair select-none"
        onMouseMove={(e) => setHover(pick(e))}
        onMouseLeave={() => setHover(null)}
        onClick={(e) => onSeek?.(times[pick(e)])}
      >
        <defs>
          {series.map((s) => (
            <linearGradient key={s.key} id={`${uid}-${s.key}`} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor={s.color} stopOpacity={0.18} />
              <stop offset="100%" stopColor={s.color} stopOpacity={0} />
            </linearGradient>
          ))}
        </defs>

        {yTicks.map((v) => (
          <g key={v}>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(v)} y2={y(v)} stroke="#e5e7eb" strokeWidth={1} />
            <text x={PAD.l - 8} y={y(v) + 3.5} textAnchor="end" fontSize={10} fill="#9ca3af">
              {format(v)}
            </text>
          </g>
        ))}
        {refLines.map((r) => (
          <g key={r.label}>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(r.value)} y2={y(r.value)} stroke={r.color ?? '#93c5fd'} strokeDasharray="6 4" />
            <text x={W - PAD.r} y={y(r.value) - 4} textAnchor="end" fontSize={10} fill={r.color ?? '#3b82f6'}>
              {r.label}
            </text>
          </g>
        ))}
        {ticks.map((t) => (
          <text key={t} x={x(t)} y={H - 8} textAnchor="middle" fontSize={10} fill="#9ca3af">
            {formatClock(t)}
          </text>
        ))}

        {/* 재생 이전 구간 음영 */}
        <rect x={PAD.l} y={PAD.t} width={Math.max(cursorX - PAD.l, 0)} height={baseY - PAD.t} fill="#3b82f6" opacity={0.04} />

        {series.map((s) => {
          const pts = s.values.map((v, i) => `${x(times[i]).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
          return (
            <g key={s.key}>
              {!s.dashed && <polygon fill={`url(#${uid}-${s.key})`} points={`${x(t0)},${baseY} ${pts} ${x(t1)},${baseY}`} />}
              <polyline
                fill="none"
                stroke={s.color}
                strokeWidth={2.25}
                strokeDasharray={s.dashed ? '6 4' : undefined}
                strokeLinejoin="round"
                strokeLinecap="round"
                points={pts}
              />
            </g>
          );
        })}

        {/* 재생 시각 */}
        <line x1={cursorX} x2={cursorX} y1={PAD.t} y2={baseY} stroke="#111827" strokeWidth={1.25} />
        {idx >= 0 &&
          series.map((s) => (
            <circle key={s.key} cx={cursorX} cy={y(s.values[idx])} r={4} fill={s.color} stroke="#ffffff" strokeWidth={2} />
          ))}

        {/* 마우스 위치 */}
        {hx != null && <line x1={hx} x2={hx} y1={PAD.t} y2={baseY} stroke="#9ca3af" strokeDasharray="3 3" />}
      </svg>

      {hover != null && hx != null && (
        <div
          className="pointer-events-none absolute top-2 rounded-lg border border-gray-200 bg-white/95 px-3 py-2 text-xs shadow-lg"
          style={
            hx / W > 0.6
              ? { right: `calc(${(1 - hx / W) * 100}% + 18px)` }
              : { left: `calc(${(hx / W) * 100}% + 18px)` }
          }
        >
          <p className="mb-1 font-mono font-semibold text-gray-800">{formatClock(times[hover])}</p>
          {series.map((s) => (
            <p key={s.key} className="flex items-center gap-2 tabular-nums">
              <span className="h-2 w-2 rounded-full" style={{ background: s.color }} />
              <span className="min-w-12 text-gray-500">{s.label}</span>
              <span className="ml-auto pl-2 font-medium text-gray-900">{format(s.values[hover])}</span>
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
