import { formatClock } from '../playback/Timeline';
import type { EvacRate, ScenarioStats, ShelterStatus, ZoneEvac } from '../types';
import { Empty, KpiGrid, num, SectionTitle, type KpiItem } from './ui';

interface Props {
  evacRate: EvacRate | null;
  shelterStatus: ShelterStatus | null;
  zoneEvac: ZoneEvac | null;
  stats: ScenarioStats | null;
}

const MILESTONE = 90;
const AREA_LABEL: Record<string, string> = { PAZ: 'PAZ', UPZW: 'UPZW', UPZ: 'UPZ', Shelter: '구호소' };
const AREA_COLOR: Record<string, string> = { PAZ: '#ef4444', UPZW: '#f97316', UPZ: '#3b82f6', Shelter: '#10b981' };

/**
 * 요약 — 시뮬레이션 종료 시점 기준 핵심 지표만 모은 첫 탭.
 * 각 항목은 원본 자료가 있을 때만 나온다.
 */
export default function SummaryTab({ evacRate, shelterStatus, zoneEvac, stats }: Props) {
  // 권역별: 90% 도달 시각 + 최종값
  const evacItems: KpiItem[] = evacRate
    ? Object.entries(evacRate.series).map(([k, v]) => {
        const i = v.findIndex((x) => x >= MILESTONE);
        return {
          label: `${AREA_LABEL[k] ?? k} ${MILESTONE}% 도달`,
          value: i >= 0 ? formatClock(evacRate.times[i]) : '미도달',
          sub: `최종 ${v[v.length - 1].toFixed(1)}% (${formatClock(evacRate.times[evacRate.times.length - 1])})`,
          color: AREA_COLOR[k] ?? '#6b7280',
        };
      })
    : [];

  const items: KpiItem[] = [];
  if (shelterStatus) {
    const last = shelterStatus.times.length - 1;
    const list = Object.values(shelterStatus.shelters);
    const arrival = list.reduce((s, x) => s + x.arrival[last], 0);
    const assign = list.reduce((s, x) => s + x.assign, 0);
    const over = list.filter((x) => x.arrival[last] > x.cap).length;
    items.push(
      {
        label: '대피소 도착',
        value: `${num(arrival)}명`,
        sub: `배정 ${num(assign)}명 중 ${((arrival / Math.max(assign, 1)) * 100).toFixed(1)}%`,
        color: '#10b981',
      },
      { label: '수용 초과 대피소', value: `${over}곳`, sub: `전체 ${list.length}곳 중`, color: '#ef4444' },
    );
  }
  if (stats?.travel) {
    items.push({
      label: '평균 통행시간',
      value: `${Math.round(stats.travel.avgMin)}분`,
      sub: `통행 ${num(stats.travel.count)}건 · 상위 10% ${Math.round(stats.travel.p90Min)}분`,
      color: '#3b82f6',
    });
  }
  if (stats?.roads) {
    items.push({
      label: '정체 최고조',
      value: formatClock(stats.roads.peakTime),
      sub: `정체 링크 ${num(stats.roads.peakCongested)}개`,
      color: '#f97316',
    });
  }
  if (stats?.auto || stats?.bus) {
    const a = stats.auto?.persons ?? 0;
    const b = stats.bus?.passengers ?? 0;
    items.push({
      label: '수송 인원',
      value: `${num(a + b)}명`,
      sub: `자차 ${num(a)} · 버스 ${num(b)}`,
      color: '#6366f1',
    });
  }

  // 대피가 가장 늦게 끝난 행정동
  const slow = zoneEvac
    ? Object.entries(zoneEvac.zones)
        .filter(([code, z]) => !zoneEvac.etc?.[code] && z.perm > 0)
        .map(([code, z]) => ({
          code,
          name: stats?.names?.[code] ?? `행정동 ${code}`,
          final: z.permPct[z.permPct.length - 1],
          area: z.area,
        }))
        .sort((a, b) => a.final - b.final)
        .slice(0, 5)
    : [];

  if (!evacItems.length && !items.length) return <Empty />;

  return (
    <div>
      {evacItems.length > 0 && (
        <>
          <SectionTitle>권역별 대피</SectionTitle>
          <KpiGrid items={evacItems} />
        </>
      )}
      {items.length > 0 && (
        <>
          <SectionTitle>대피소 · 교통</SectionTitle>
          <KpiGrid items={items} />
        </>
      )}
      {slow.length > 0 && (
        <>
          <SectionTitle>대피가 가장 덜 된 행정동 (종료 시점, 상주인구)</SectionTitle>
          <div className="grid grid-cols-5 gap-2">
            {slow.map((z) => (
              <div key={z.code} className="rounded-lg border border-gray-200 px-2.5 py-2">
                <p className="truncate text-xs font-medium text-gray-800" title={z.name}>
                  {z.name}
                </p>
                <p className="text-lg font-bold tabular-nums text-red-600">{z.final.toFixed(1)}%</p>
                {z.area && <p className="text-[10px] text-gray-400">{z.area}</p>}
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
