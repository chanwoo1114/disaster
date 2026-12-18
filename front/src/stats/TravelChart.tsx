import { vehicleTypeLabel } from '../map/layers/vehicleLayer';
import type { ScenarioStats } from '../types';
import TimeSeriesChart, { align, unionTimes } from './TimeSeriesChart';
import { ColumnChart, ColumnLabels, HBarList, histLabels, KpiGrid, niceTicks, num, SectionTitle } from './ui';

interface Props {
  data: NonNullable<ScenarioStats['travel']>;
  now: number;
  onSeek?: (sec: number) => void;
}

const fmtMin = (m: number) => (m >= 60 ? `${Math.floor(m / 60)}시간 ${Math.round(m % 60)}분` : `${Math.round(m)}분`);

/**
 * 차량 통행 (VehicleTravelInfomation_*.txt) — 통계 모달 탭 본문.
 * 통행 1건 = 출발존→도착존 이동 1회. 시간대별 출발·도착, 통행시간 분포, 차종별, 주요 출발→도착.
 */
export default function TravelChart({ data, now, onSeek }: Props) {
  const times = unionTimes(data.departures.times, data.arrivals.times);
  const dep = align(data.departures.times, data.departures.values, times, false);
  const arr = align(data.arrivals.times, data.arrivals.values, times, false);
  const yMax = Math.max(...dep, ...arr, 1) * 1.1;

  return (
    <div>
      <KpiGrid
        items={[
          { label: '통행 수', value: `${num(data.count)}건`, sub: `이동 인원 ${num(data.persons)}명`, color: '#6366f1' },
          { label: '평균 통행시간', value: fmtMin(data.avgMin), sub: '출발 → 도착', color: '#3b82f6' },
          { label: '중앙값', value: fmtMin(data.medianMin), sub: '절반이 이보다 빨리 도착', color: '#10b981' },
          { label: '상위 10%', value: fmtMin(data.p90Min), sub: '90%가 이 안에 도착', color: '#ef4444' },
        ]}
      />

      <SectionTitle>시간대별 출발·도착 (10분)</SectionTitle>
      <TimeSeriesChart
        times={times}
        series={[
          { key: 'dep', label: '출발', color: '#f97316', values: dep },
          { key: 'arr', label: '도착', color: '#10b981', values: arr, dashed: true },
        ]}
        yMax={yMax}
        yTicks={niceTicks(yMax)}
        format={(v) => num(v)}
        now={now}
        onSeek={onSeek}
      />

      <div className="grid grid-cols-2 gap-5">
        <div>
          <SectionTitle>통행시간 분포 (분)</SectionTitle>
          <ColumnChart labels={histLabels(data.hist.edges)} values={data.hist.counts} color="#3b82f6" />
          <ColumnLabels labels={histLabels(data.hist.edges)} />
        </div>
        <div>
          <SectionTitle>차종별</SectionTitle>
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-gray-200 text-left text-[11px] text-gray-500">
                <th className="py-1.5 font-medium">차종</th>
                <th className="py-1.5 text-right font-medium">통행</th>
                <th className="py-1.5 text-right font-medium">인원</th>
                <th className="py-1.5 text-right font-medium">평균 통행시간</th>
              </tr>
            </thead>
            <tbody>
              {data.byType.map((t) => (
                <tr key={t.type} className="border-b border-gray-100 tabular-nums">
                  <td className="py-1.5 font-medium text-gray-800">{vehicleTypeLabel(t.type)}</td>
                  <td className="py-1.5 text-right text-gray-700">{num(t.count)}</td>
                  <td className="py-1.5 text-right text-gray-700">{num(t.persons)}</td>
                  <td className="py-1.5 text-right text-gray-700">{fmtMin(t.avgMin)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <SectionTitle>주요 출발 → 도착</SectionTitle>
      <HBarList
        color="#6366f1"
        rows={data.topOD.map((r) => ({
          key: `${r.o}-${r.d}`,
          label: `${r.oName} → ${r.dName}`,
          sub: `평균 ${fmtMin(r.avgMin)}`,
          value: r.count,
          display: `${num(r.count)}건`,
        }))}
      />
    </div>
  );
}
