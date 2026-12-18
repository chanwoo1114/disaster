import type { ScenarioStats } from '../types';
import { ColumnChart, ColumnLabels, HBarList, KpiGrid, num, SectionTitle } from './ui';

interface Props {
  data: NonNullable<ScenarioStats['turns']>;
  now: number;
}

/**
 * 교차로 회전량 (TurnVolume_*.txt) — 통계 모달 탭 본문.
 * 교차로를 지난 회전 교통량 합계로 병목 교차로를 찾는다.
 */
export default function TurnChart({ data, now }: Props) {
  const hourLabels = data.byHour.map((h) => `${h.hour}시`);
  const nowHour = data.byHour.findIndex((h) => h.hour === Math.floor(now / 3600));
  const peak = data.byHour.reduce((a, b) => (b.vol > a.vol ? b : a), data.byHour[0]);

  return (
    <div>
      <KpiGrid
        items={[
          { label: '교차로', value: `${num(data.intersections)}곳`, sub: '회전 교통량이 있는 곳', color: '#6366f1' },
          { label: '총 회전 교통량', value: num(data.totalVol), sub: '전 시간대 합계', color: '#3b82f6' },
          { label: '가장 붐빈 시간', value: peak ? `${peak.hour}시` : '-', sub: peak ? `${num(peak.vol)}대` : '', color: '#f97316' },
          {
            label: '최다 교차로',
            value: data.top[0] ? num(data.top[0].vol) : '-',
            sub: data.top[0]?.name || (data.top[0] ? `교차로 ${data.top[0].node}` : ''),
            color: '#ef4444',
          },
        ]}
      />

      <SectionTitle right={<span className="text-[11px] text-gray-400">진한 막대 = 현재 재생 시간대</span>}>
        시간대별 회전 교통량
      </SectionTitle>
      <ColumnChart labels={hourLabels} values={data.byHour.map((h) => h.vol)} color="#3b82f6" highlight={nowHour >= 0 ? nowHour : undefined} />
      <ColumnLabels labels={hourLabels} />

      <SectionTitle>회전 교통량 많은 교차로</SectionTitle>
      <HBarList
        color="#ef4444"
        rows={data.top.map((t) => ({
          key: String(t.node),
          label: t.name || `교차로 ${t.node}`,
          sub: `최대 ${t.peakHour}시 ${num(t.peakVol)} · 회전 ${t.movements}방향`,
          value: t.vol,
          display: num(t.vol),
        }))}
      />
    </div>
  );
}
