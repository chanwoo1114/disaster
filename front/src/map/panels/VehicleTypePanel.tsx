import { Bus } from 'lucide-react';

import { VEHICLE_TYPES } from '../layers/vehicleLayer';

interface Props {
  /** 회색으로 표시할 차종 코드 */
  gray: ReadonlySet<number>;
  onChange: (next: ReadonlySet<number>) => void;
}

/**
 * 화학 재난 차량 차종 패널 — 기본은 전부 컬러, 차종을 누르면 회색으로 낮춘다.
 * 범례를 겸한다 (아이콘이 지도에 그려지는 그대로 보인다).
 */
export default function VehicleTypePanel({ gray, onChange }: Props) {
  const toggle = (code: number) => {
    const next = new Set(gray);
    if (next.has(code)) next.delete(code);
    else next.add(code);
    onChange(next);
  };
  const allGray = gray.size === VEHICLE_TYPES.length;

  return (
    <div className="flex w-[248px] flex-col rounded-lg border border-gray-200 bg-white/95 shadow-lg backdrop-blur">
      <div className="flex items-center gap-1.5 border-b border-gray-100 px-3 py-2.5 text-sm font-semibold text-gray-900">
        <Bus className="h-4 w-4 text-gray-500" />
        차종
        <button
          type="button"
          onClick={() => onChange(allGray ? new Set() : new Set(VEHICLE_TYPES.map((t) => t.code)))}
          className="ml-auto rounded px-1 py-px text-[11px] font-medium text-gray-400 hover:bg-gray-100 hover:text-gray-700"
        >
          {allGray ? '전체 컬러' : '전체 회색'}
        </button>
      </div>
      <p className="px-3 pt-2 text-[11px] text-gray-500">차종을 누르면 컬러 ↔ 회색으로 바뀝니다.</p>
      <div className="px-3 py-2">
        {VEHICLE_TYPES.map((t) => {
          const isGray = gray.has(t.code);
          return (
            <button
              key={t.code}
              type="button"
              aria-pressed={!isGray}
              onClick={() => toggle(t.code)}
              className="mb-0.5 flex w-full items-center gap-2 rounded px-2 py-1 text-left text-xs transition hover:bg-gray-50"
            >
              <img src={isGray ? t.grayUrl : t.url} alt="" className="h-6 w-6 shrink-0" />
              <span className={`flex-1 ${isGray ? 'text-gray-400' : 'font-medium text-gray-900'}`}>{t.label}</span>
              <span className={`text-[10px] ${isGray ? 'text-gray-400' : 'text-blue-600'}`}>
                {isGray ? '회색' : '컬러'}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
