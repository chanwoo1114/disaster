import type { ReactNode } from 'react';

/** 통계 탭 공용 조각 — 숫자 카드, 소제목, 가로 막대 목록, 세로 막대(분포) */

export const num = (v: number) => Math.round(v).toLocaleString();
export const compact = new Intl.NumberFormat('ko-KR', { notation: 'compact', maximumFractionDigits: 1 });

/** 보기 좋은 눈금 간격 (1·2·5 × 10ⁿ) */
export function niceTicks(max: number, count = 4): number[] {
  const raw = max / count;
  const mag = 10 ** Math.floor(Math.log10(raw || 1));
  const step = [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  const out: number[] = [];
  for (let v = 0; v <= max; v += step) out.push(v);
  return out;
}

export interface KpiItem {
  label: string;
  value: ReactNode;
  sub?: string;
  color: string;
}

export function KpiGrid({ items }: { items: KpiItem[] }) {
  return (
    <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${Math.min(items.length, 4)}, minmax(0, 1fr))` }}>
      {items.map((k) => (
        <div key={k.label} className="relative overflow-hidden rounded-xl border border-gray-200 bg-white px-2.5 py-2">
          <span className="absolute inset-y-0 left-0 w-1" style={{ background: k.color }} />
          <span className="text-xs font-semibold" style={{ color: k.color }}>
            {k.label}
          </span>
          <p className="mt-0.5 text-xl font-bold tabular-nums text-gray-900">{k.value}</p>
          {k.sub && (
            <p className="truncate text-[10px] text-gray-500" title={k.sub}>
              {k.sub}
            </p>
          )}
        </div>
      ))}
    </div>
  );
}

export function SectionTitle({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="mb-2 mt-4 flex flex-wrap items-center gap-2">
      <h4 className="text-sm font-semibold text-gray-900">{children}</h4>
      {right && <div className="ml-auto flex items-center gap-2">{right}</div>}
    </div>
  );
}

/** 작은 세그먼트 선택 버튼 */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { key: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="flex gap-0.5 rounded-lg bg-gray-100 p-0.5">
      {options.map((o) => (
        <button
          key={o.key}
          type="button"
          onClick={() => onChange(o.key)}
          className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
            value === o.key ? 'bg-white text-blue-700 shadow-sm' : 'text-gray-500 hover:text-gray-800'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export interface HBarRow {
  key: string;
  label: ReactNode;
  /** 라벨 옆 회색 보조 문구 */
  sub?: ReactNode;
  value: number;
  /** 오른쪽 표시값 */
  display: ReactNode;
  color?: string;
}

/** 순위형 가로 막대 목록 */
export function HBarList({ rows, color = '#3b82f6', max }: { rows: HBarRow[]; color?: string; max?: number }) {
  const top = max ?? Math.max(...rows.map((r) => r.value), 1);
  return (
    <div className="space-y-1">
      {rows.map((r, i) => (
        <div key={r.key} className="grid grid-cols-[1.5rem_minmax(0,22rem)_1fr_auto] items-center gap-2 text-xs">
          <span className="text-right tabular-nums text-gray-400">{i + 1}</span>
          <span className="truncate font-medium text-gray-800">
            {r.label}
            {r.sub && <span className="ml-1.5 font-normal text-gray-400">{r.sub}</span>}
          </span>
          <div className="h-2 overflow-hidden rounded-full bg-gray-100">
            <div
              className="h-full rounded-full"
              style={{ width: `${Math.min((r.value / top) * 100, 100)}%`, background: r.color ?? color }}
            />
          </div>
          <span className="min-w-16 text-right tabular-nums text-gray-700">{r.display}</span>
        </div>
      ))}
    </div>
  );
}

/** 세로 막대 (분포·시간대별) */
export function ColumnChart({
  labels,
  values,
  color = '#3b82f6',
  format = num,
  highlight,
}: {
  labels: string[];
  values: number[];
  color?: string;
  format?: (v: number) => string;
  /** 강조할 막대 (예: 현재 재생 시간대) */
  highlight?: number;
}) {
  const max = Math.max(...values, 1);
  return (
    <div className="flex h-44 items-end gap-1 border-b border-gray-200 pt-5">
      {values.map((v, i) => (
        <div key={i} className="group flex h-full min-w-0 flex-1 flex-col items-center justify-end">
          <span className="mb-0.5 text-[10px] tabular-nums text-gray-500 opacity-0 transition-opacity group-hover:opacity-100">
            {format(v)}
          </span>
          <div
            className="w-full rounded-t"
            style={{
              height: `${(v / max) * 100}%`,
              minHeight: v > 0 ? 2 : 0,
              background: color,
              opacity: highlight == null || highlight === i ? 1 : 0.45,
            }}
            title={`${labels[i]}: ${format(v)}`}
          />
        </div>
      ))}
    </div>
  );
}

/** ColumnChart 아래 라벨 줄 */
export function ColumnLabels({ labels }: { labels: string[] }) {
  return (
    <div className="mt-1 flex gap-1">
      {labels.map((l, i) => (
        <span key={i} className="min-w-0 flex-1 truncate text-center text-[10px] text-gray-500">
          {l}
        </span>
      ))}
    </div>
  );
}

/** 히스토그램 경계 → "0–15", …, "300+" */
export function histLabels(edges: number[], unit = ''): string[] {
  return edges.slice(0, -1).map((e, i) => (i === edges.length - 2 ? `${e}${unit}+` : `${e}–${edges[i + 1]}`));
}

export function Empty({ children = '데이터가 없습니다' }: { children?: ReactNode }) {
  return <p className="py-10 text-center text-sm text-gray-400">{children}</p>;
}
