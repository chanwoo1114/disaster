from typing import List, Literal, Optional

from pydantic import BaseModel, Field, model_validator

from .exceptions import AppException
from .common import ApiResponse

DisasterType = Literal["nuclear", "chemistry", "storm", "flood", "surge", "etc", "complex"]


# 대상지에서 입력받는 범위(km). 복합은 아직 정하지 않아 받지 않는다
ZONE_KEYS = {
    "nuclear": ["paz", "upz", "sez", "taz"],
    "chemistry": ["eez", "taz"],
    "storm": ["eez", "taz"],
    "flood": ["eez", "taz"],
    "surge": ["eez", "taz"],
    "etc": ["eez", "taz"],
}
MAX_ZONE_KM = 50


class ZoneRanges(BaseModel):
    """대상지 범위 (km). 원자력: PAZ < UPZ < SEZ < TAZ, 그 외: EEZ ≤ TAZ.
    TAZ(분석 범위)는 배경 도로망 추출 반경으로도 쓴다."""

    paz: Optional[float] = Field(None, gt=0, description="PAZ 예방적 보호조치구역")
    upz: Optional[float] = Field(None, gt=0, description="UPZ 긴급 보호조치계획구역")
    sez: Optional[float] = Field(None, gt=0, description="SEZ 그림자 대피구역")
    eez: Optional[float] = Field(None, gt=0, description="EEZ 대피구역")
    taz: Optional[float] = Field(None, gt=0, le=MAX_ZONE_KM, description="TAZ 분석 범위")


class SessionCreateRequest(BaseModel):
    """업로드 완료 → 세션 생성 요청"""

    upload_id: str = Field(..., description="청크 업로드 세션 ID")
    disaster_type: DisasterType = Field(..., description="재난 종류")
    lng: float = Field(..., ge=-180, le=180, description="대상지 경도")
    lat: float = Field(..., ge=-90, le=90, description="대상지 위도")
    zones: Optional[ZoneRanges] = Field(None, description="대상지 범위 (km)")

    @model_validator(mode="after")
    def validate_zones(self):
        keys = ZONE_KEYS.get(self.disaster_type)
        if not keys or self.zones is None:
            # 복합 등 범위를 받지 않는 유형은 넘어와도 버린다
            self.zones = None
            return self
        values = [getattr(self.zones, k) for k in keys]
        names = [k.upper() for k in keys]
        if any(v is None for v in values):
            raise AppException(400, f"범위 {', '.join(names)} 를 모두 입력하세요")
        # 원자력은 안쪽부터 커져야 하고(엄격), 그 외는 EEZ ≤ TAZ
        for (a, va), (b, vb) in zip(zip(names, values), zip(names[1:], values[1:])):
            strict = self.disaster_type == "nuclear"
            if va > vb or (strict and va == vb):
                rule = "보다 작아야" if strict else " 이하여야"
                raise AppException(400, f"{a}({va:g}km)는 {b}({vb:g}km){rule} 합니다")
        self.zones = ZoneRanges(**{k: getattr(self.zones, k) for k in keys})
        return self


class ScenarioArgs(BaseModel):
    """Scenario_{n}.arg 에서 읽은 설정 (없는 항목은 null)"""

    season: Optional[int] = None
    day: Optional[int] = None
    hour: Optional[int] = Field(None, description="재난 발생 시각(시)")
    weather: Optional[int] = None
    wind_direction: Optional[int] = Field(None, description="풍향 (0=무풍, 1~16 방위)")
    wind_speed: Optional[int] = None
    evac_criterion: Optional[int] = Field(None, description="대피기준 (1=위험지역 탈출, 2=구호소 도착)")


class LngLatPoint(BaseModel):
    lng: float
    lat: float


class ScenarioRef(BaseModel):
    name: str = Field(..., description="시나리오 이름 (예: S_1)")
    path: str = Field(..., description="세션 폴더 기준 상대 경로")
    args: Optional[ScenarioArgs] = Field(None, description="시나리오 설정 (.arg)")
    center: Optional[LngLatPoint] = Field(
        None, description="데이터에서 도출한 발원지 중심좌표"
    )


class SessionInfo(BaseModel):
    session_id: str
    disaster_type: DisasterType
    lng: float
    lat: float
    zones: Optional[ZoneRanges] = Field(None, description="대상지 범위 (km)")
    file_count: int = Field(..., description="추출된 파일 수")
    scenarios: List[ScenarioRef] = Field(..., description="발견된 시나리오 목록 (자연 정렬)")
    created_at: str
    expires_at: str


class SessionApiResponse(ApiResponse[SessionInfo]):
    class Config:
        json_schema_extra = {
            "example": {
                "success": True,
                "message": "세션이 생성되었습니다",
                "data": {
                    "session_id": "550e8400-e29b-41d4-a716-446655440000",
                    "disaster_type": "nuclear",
                    "lng": 129.28595,
                    "lat": 35.32991,
                    "file_count": 473,
                    "scenarios": [
                        {"name": "S_1", "path": "tt/Result/S_1"},
                        {"name": "S_4", "path": "tt/Result/S_4"},
                    ],
                    "created_at": "2026-08-31T15:00:00",
                    "expires_at": "2026-08-31T21:00:00",
                },
            }
        }


class SessionListApiResponse(ApiResponse[List[SessionInfo]]):
    pass


class LinkTrafficSummary(BaseModel):
    radius_km: float = Field(..., description="배경 도로망 추출 반경")
    network_count: int = Field(..., description="반경 내 도로 링크 수 (회색 배경)")
    link_count: int = Field(..., description="소통정보가 있는 링크 수")
    unmatched_count: int = Field(..., description="매칭 실패 링크 수")
    hours: List[int] = Field(..., description="데이터가 있는 시간대(시)")


class VehiclePositionsSummary(BaseModel):
    frame_count: int = Field(..., description="스냅샷 수")
    max_vehicles: int = Field(..., description="스냅샷당 최대 차량 수")
    first_time: int = Field(..., description="첫 스냅샷 시각(초)")
    last_time: int = Field(..., description="마지막 스냅샷 시각(초)")


class ShelterSummary(BaseModel):
    count: int = Field(..., description="대피소 수")


class ScenarioData(BaseModel):
    """시나리오 준비 결과 — 각 항목이 null이면 해당 데이터 없음"""

    link_traffic: Optional[LinkTrafficSummary] = None
    vehicle_positions: Optional[VehiclePositionsSummary] = None
    shelters: Optional[ShelterSummary] = None


class ScenarioApiResponse(ApiResponse[ScenarioData]):
    pass
