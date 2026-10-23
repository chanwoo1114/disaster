import type { DisasterType } from '../types';
import nuclearImg from '../assets/images/typ_nuclear2.png';
import chemistryImg from '../assets/images/typ_chemistry2.png';
import stormImg from '../assets/images/typ_storm2.png';
import floodImg from '../assets/images/typ_storm3.png';
import complexImg from '../assets/images/typ_complex2.png';

export interface DisasterMeta {
  key: DisasterType;
  label: string;
  img: string;
  /** 표출 대상 */
  agent: '차량' | '보행자' | '차량+보행자';
}

export const DISASTER_TYPES: DisasterMeta[] = [
  { key: 'nuclear', label: '원자력', img: nuclearImg, agent: '차량' },
  { key: 'chemistry', label: '화학', img: chemistryImg, agent: '차량' },
  { key: 'storm', label: '풍수해', img: stormImg, agent: '보행자' },
  // 폭풍해일·기타 전용 이미지가 없어 풍수해 계열 이미지를 같이 쓴다
  { key: 'surge', label: '폭풍해일', img: floodImg, agent: '보행자' },
  { key: 'etc', label: '기타', img: stormImg, agent: '차량+보행자' },
  { key: 'complex', label: '복합', img: complexImg, agent: '차량+보행자' },
];

/** 선택지에서는 뺐지만 예전 세션 표시용으로 남긴 유형 (홍수 → 풍수해로 통합) */
export const DISASTER_LABEL: Record<DisasterType, string> = {
  flood: '홍수',
  ...Object.fromEntries(DISASTER_TYPES.map((d) => [d.key, d.label])),
} as Record<DisasterType, string>;
