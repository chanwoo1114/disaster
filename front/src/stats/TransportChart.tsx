import type { ScenarioStats } from '../types';
import TimeSeriesChart from './TimeSeriesChart';
import { ColumnChart, ColumnLabels, histLabels, KpiGrid, niceTicks, num, SectionTitle } from './ui';

interface TimeProps {
  now: number;
  onSeek?: (sec: number) => void;
}

/**
 * 버스 수송 (BusOccupancy.txt) — 통계 모달 탭 본문.
 * 탑승 1행 = 가구 단위 탑승 1건.
 */
export function BusChart({ data, now, onSeek }: TimeProps & { data: NonNullable<ScenarioStats['bus']> }) {
  const yMax = Math.max(...data.byTime.values, 1) * 1.1;
  return (
    <div>
      <KpiGrid
        items={[
          { label: '운행 버스', value: `${num(data.buses)}대`, color: '#f97316' },
          { label: '탑승 인원', value: `${num(data.passengers)}명`, sub: `탑승 ${num(data.boardings)}건`, color: '#3b82f6' },
          { label: '버스당 평균', value: `${data.avgPerBus}명`, sub: '누적 탑승 인원', color: '#10b981' },
          { label: '대상 주민', value: `${num(data.residents)}명`, sub: 'No.Residents 합계', color: '#6366f1' },
        ]}
      />
      <SectionTitle>시간대별 탑승 인원 (10분)</SectionTitle>
      <TimeSeriesChart
        times={data.byTime.times}
        series={[{ key: 'p', label: '탑승 인원', color: '#f97316', values: data.byTime.values }]}
        yMax={yMax}
        yTicks={niceTicks(yMax)}
        format={(v) => num(v)}
        now={now}
        onSeek={onSeek}
      />
      <SectionTitle>버스당 탑승 인원 분포 (명)</SectionTitle>
      <ColumnChart labels={histLabels(data.perBusHist.edges)} values={data.perBusHist.counts} color="#f97316" />
      <ColumnLabels labels={histLabels(data.perBusHist.edges)} />
    </div>
  );
}

/**
 * 자차 대피 (PermanentHouseAuto / PermanentPersonAuto) — 통계 모달 탭 본문.
 * 버스 수송 자료가 있으면 수단 분담(자차 vs 버스 인원)을 함께 보여준다.
 */
export function AutoChart({
  data,
  bus,
  now,
  onSeek,
}: TimeProps & { data: NonNullable<ScenarioStats['auto']>; bus: ScenarioStats['bus'] }) {
  const yMax = Math.max(...data.byTime.values, 1) * 1.1;
  const occLabels = data.occupancy.map((o) => (o.occ >= 5 ? '5명+' : `${o.occ}명`));
  const total = data.persons + (bus?.passengers ?? 0);
  const autoShare = total ? (data.persons / total) * 100 : 0;

  return (
    <div>
      <KpiGrid
        items={[
          {
            label: '자차 대수',
            value: `${num(data.vehicles)}대`,
            sub: `가구 ${num(data.houseVehicles)} · 개인 ${num(data.personVehicles)}`,
            color: '#3b82f6',
          },
          { label: '자차 이동 인원', value: `${num(data.persons)}명`, color: '#10b981' },
          { label: '평균 탑승', value: `${data.avgOccupancy}명`, sub: '차량 1대당', color: '#6366f1' },
          {
            label: '자차 분담률',
            value: bus ? `${autoShare.toFixed(1)}%` : '-',
            sub: bus ? `버스 ${num(bus.passengers)}명 대비` : '버스 자료 없음',
            color: '#f97316',
          },
        ]}
      />

      {bus && (
        <>
          <SectionTitle>수단 분담 (이동 인원)</SectionTitle>
          <div className="flex h-6 overflow-hidden rounded-md text-[11px] font-medium text-white">
            <div className="flex items-center justify-center bg-blue-500" style={{ width: `${autoShare}%` }}>
              자차 {autoShare.toFixed(0)}%
            </div>
            <div className="flex items-center justify-center bg-orange-500" style={{ width: `${100 - autoShare}%` }}>
              버스 {(100 - autoShare).toFixed(0)}%
            </div>
          </div>
        </>
      )}

      <SectionTitle>시간대별 자차 출발 (10분)</SectionTitle>
      <TimeSeriesChart
        times={data.byTime.times}
        series={[{ key: 'v', label: '출발 대수', color: '#3b82f6', values: data.byTime.values }]}
        yMax={yMax}
        yTicks={niceTicks(yMax)}
        format={(v) => num(v)}
        now={now}
        onSeek={onSeek}
      />
      <SectionTitle>차량당 탑승 인원</SectionTitle>
      <div className="max-w-md">
        <ColumnChart labels={occLabels} values={data.occupancy.map((o) => o.count)} color="#3b82f6" />
        <ColumnLabels labels={occLabels} />
      </div>
    </div>
  );
}
