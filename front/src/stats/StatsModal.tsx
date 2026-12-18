import { useEffect, useState, type ReactNode } from 'react';
import { BarChart3, X } from 'lucide-react';

import { formatClock } from '../playback/Timeline';

export interface StatItem {
  key: string;
  /** 탭 이름 */
  title: string;
  /** 원본 파일·단위 등 짧은 설명 */
  subtitle?: string;
  /** null 이면 '데이터 없음' 표시 */
  content: ReactNode | null;
}

interface Props {
  items: StatItem[];
  /** 재생 시각(초) */
  now: number;
  onClose: () => void;
}

/**
 * 통계 모달 — 지도 레이어와 분리된 그래프 모음. 그래프 하나 = 탭 하나.
 * 그래프를 늘릴 때는 App 의 statItems 에 항목 하나만 추가하면 된다.
 */
export default function StatsModal({ items, now, onClose }: Props) {
  const [active, setActive] = useState(items[0]?.key);
  const current = items.find((it) => it.key === active) ?? items[0];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="absolute inset-0 z-30 flex items-center justify-center bg-gray-900/30 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="통계"
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-full w-[min(1120px,100%)] flex-col overflow-hidden rounded-xl border border-gray-200 bg-white shadow-2xl"
      >
        <div className="flex shrink-0 items-center gap-2 px-5 pt-4">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
            <BarChart3 className="h-4 w-4" />
          </span>
          <div>
            <p className="text-sm font-semibold text-gray-900">통계</p>
            <p className="text-[11px] text-gray-500">재생 시각과 연동 · 그래프를 클릭하면 그 시각으로 이동</p>
          </div>
          <span className="ml-auto rounded-md bg-gray-100 px-2.5 py-1 font-mono text-sm tabular-nums text-gray-700">
            {formatClock(now)}
          </span>
          <button
            type="button"
            onClick={onClose}
            title="닫기 (Esc)"
            className="flex h-7 w-7 items-center justify-center rounded-md text-gray-400 hover:bg-gray-100 hover:text-gray-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 탭 */}
        <div role="tablist" className="mt-3 flex shrink-0 flex-wrap gap-x-0.5 border-b border-gray-200 px-5">
          {items.map((it) => {
            const on = it.key === current?.key;
            return (
              <button
                key={it.key}
                role="tab"
                type="button"
                aria-selected={on}
                onClick={() => setActive(it.key)}
                className={`-mb-px whitespace-nowrap border-b-2 px-2.5 py-2 text-sm font-medium transition-colors ${
                  on
                    ? 'border-blue-600 text-blue-700'
                    : 'border-transparent text-gray-500 hover:text-gray-800'
                } ${it.content ? '' : 'opacity-50'}`}
              >
                {it.title}
              </button>
            );
          })}
        </div>

        {current && (
          <div role="tabpanel" className="flex-1 overflow-y-auto px-5 pb-5 pt-3">
            {current.subtitle && <p className="mb-3 text-[11px] text-gray-400">{current.subtitle}</p>}
            {current.content ?? (
              <p className="py-16 text-center text-sm text-gray-400">이 시나리오에는 데이터가 없습니다</p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/** 지도 오른쪽 위 '통계' 열기 버튼 */
export function StatsButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white/95 px-3 py-2 text-sm font-medium text-gray-800 shadow-lg backdrop-blur hover:bg-gray-50"
    >
      <BarChart3 className="h-4 w-4 text-blue-600" />
      통계
    </button>
  );
}
