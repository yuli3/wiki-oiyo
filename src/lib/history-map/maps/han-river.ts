/**
 * 3D 지도로 보는 한국사 1편: 한강 유역을 차지한 나라가 바뀐 네 번 (371~555년).
 * Territories are 약도 at school-atlas level; see the chapter text for what is certain and what is not.
 * Base images: scripts/history-map/bake.py "han-river".
 */
import type { HistoryMap, LatLon } from "../types.ts";

const SAMGUK = { label: "『삼국사기』 (한국사데이터베이스 원문·번역)", url: "https://db.history.go.kr/" };
const GWANGGAETO = { label: "광개토왕릉비 비문 (한국사데이터베이스 한국고대사료집성)", url: "https://db.history.go.kr/" };
const NIHONSHOKI = { label: "『일본서기』 긴메이(欽明) 12년(551) 조" };
const KOREA_ENCY = { label: "한국민족문화대백과사전", url: "https://encykorea.aks.ac.kr/" };

// Shared borders, so neighbours meet without gaps.
const GOGURYEO_371: LatLon[] = [[39.6, 124.6], [39.6, 128.1], [38.75, 127.55], [38.45, 126.7], [38.4, 124.6]];
const BAEKJE_371: LatLon[] = [[38.4, 124.6], [38.45, 126.7], [38.2, 127.1], [37.85, 127.55], [37.35, 127.75], [36.9, 127.95], [36.4, 127.8], [35.3, 127.65], [35.3, 124.6]];
const SILLA_EARLY: LatLon[] = [[36.75, 130.0], [36.7, 128.75], [36.3, 128.3], [35.9, 128.35], [35.3, 128.55], [35.3, 130.0]];

const GOGURYEO_396: LatLon[] = [[39.6, 124.6], [39.6, 128.6], [38.4, 128.35], [37.95, 127.7], [37.7, 127.05], [37.75, 126.55], [37.8, 124.6]];
const BAEKJE_396: LatLon[] = [[37.8, 124.6], [37.75, 126.55], [37.7, 127.05], [37.5, 127.6], [37.2, 127.85], [36.9, 127.95], [36.4, 127.8], [35.3, 127.65], [35.3, 124.6]];

const GOGURYEO_475: LatLon[] = [[39.6, 124.6], [39.6, 130.0], [36.35, 130.0], [36.45, 129.25], [36.85, 128.5], [36.95, 128.0], [36.95, 127.5], [36.9, 127.05], [36.95, 126.75], [37.0, 124.6]];
const BAEKJE_475: LatLon[] = [[37.0, 124.6], [36.95, 126.75], [36.9, 127.05], [36.95, 127.5], [36.75, 127.85], [36.4, 127.8], [35.3, 127.65], [35.3, 124.6]];
const SILLA_475: LatLon[] = [[36.35, 130.0], [36.45, 129.25], [36.85, 128.5], [36.5, 128.05], [36.1, 127.95], [35.3, 128.2], [35.3, 130.0]];

const GOGURYEO_551: LatLon[] = [[39.6, 124.6], [39.6, 130.0], [37.85, 130.0], [37.95, 128.35], [37.95, 127.35], [37.85, 126.95], [37.8, 126.55], [37.8, 124.6]];
const BAEKJE_551: LatLon[] = [[37.8, 124.6], [37.8, 126.55], [37.85, 126.95], [37.55, 127.3], [37.15, 127.45], [36.95, 127.65], [36.75, 127.85], [36.4, 127.8], [35.3, 127.65], [35.3, 124.6]];
const SILLA_551: LatLon[] = [[37.85, 130.0], [37.95, 128.35], [37.95, 127.35], [37.85, 126.95], [37.55, 127.3], [37.15, 127.45], [36.95, 127.65], [36.75, 127.85], [36.4, 127.8], [36.1, 127.95], [35.3, 128.2], [35.3, 130.0]];

const GOGURYEO_553: LatLon[] = [[39.6, 124.6], [39.6, 130.0], [37.85, 130.0], [37.95, 128.35], [37.95, 127.35], [37.9, 126.95], [37.85, 126.55], [37.85, 124.6]];
const SILLA_553: LatLon[] = [[37.85, 130.0], [37.95, 128.35], [37.95, 127.35], [37.9, 126.95], [37.85, 126.55], [37.85, 124.6], [36.95, 124.6], [36.95, 126.75], [37.0, 127.2], [36.9, 127.6], [36.7, 127.85], [36.4, 127.8], [36.1, 127.95], [35.3, 128.2], [35.3, 130.0]];
const BAEKJE_553: LatLon[] = [[36.95, 124.6], [36.95, 126.75], [37.0, 127.2], [36.9, 127.6], [36.7, 127.85], [36.4, 127.8], [35.3, 127.65], [35.3, 124.6]];

export const HAN_RIVER: HistoryMap = {
  id: "han-river",
  title: "한강 유역을 차지한 나라가 바뀐 네 번",
  map: { south: 35.6, north: 39.3, west: 125.0, east: 129.6 },
  aspect: 0.987,
  terrainMaxM: 1800,
  imageAlt:
    "평양에서 경주 북쪽까지 한반도 중부의 위성 사진 모자이크. 서해로 흘러드는 한강과 임진강, 남쪽의 금강, 동쪽의 낙동강 상류와 태백산맥이 보인다.",
  powers: [
    { id: "goguryeo", name: "고구려", rgb: "226, 74, 64" },
    { id: "baekje", name: "백제", rgb: "240, 176, 48" },
    { id: "silla", name: "신라", rgb: "112, 128, 255" },
  ],
  places: [
    { id: "pyongyang", name: "평양", at: [39.02, 125.75], kind: "capital", note: "427년 고구려가 도읍을 옮긴 곳" },
    { id: "hanseong", name: "한성", at: [37.535, 127.12], kind: "capital", note: "백제의 첫 도읍. 지금의 송파구 풍납토성·몽촌토성 일대" },
    { id: "ungjin", name: "웅진", at: [36.465, 127.125], kind: "capital", note: "475년 백제가 옮긴 도읍, 지금의 공주" },
    { id: "sabi", name: "사비", at: [36.28, 126.91], kind: "capital", note: "538년 백제가 다시 옮긴 도읍, 지금의 부여" },
    { id: "geumseong", name: "금성", at: [35.83, 129.21], kind: "capital", note: "신라의 도읍, 지금의 경주" },
    { id: "chungju", name: "충주 고구려비", at: [36.99, 127.99], kind: "stele", note: "5세기 고구려가 남한강가에 세운 비석. 남한 땅에서 나온 하나뿐인 고구려 비" },
    { id: "jukryeong", name: "죽령", at: [36.86, 128.43], kind: "pass", note: "소백산맥을 넘는 고개. 신라가 북쪽으로 나가는 문" },
    { id: "danyang", name: "단양 적성비", at: [36.98, 128.35], kind: "stele", note: "550년 무렵 신라가 죽령 너머 적성을 차지하고 세운 비석" },
    { id: "bukhansan", name: "북한산비", at: [37.62, 126.95], kind: "stele", note: "진흥왕이 한강 하류를 차지한 뒤 북한산 비봉에 세운 순수비" },
    { id: "danghang", name: "당항성", at: [37.21, 126.77], kind: "port", note: "지금의 화성. 신라가 서해를 건너 중국과 오가던 항구" },
    { id: "gwansan", name: "관산성", at: [36.3, 127.57], kind: "battle", note: "554년 백제 성왕이 전사한 싸움터, 지금의 옥천" },
    { id: "arisu", name: "아리수(한강)", at: [37.6, 126.74], kind: "river", note: "광개토왕릉비는 한강을 '아리수(阿利水)'라고 적었다" },
  ],
  steps: [
    {
      title: "먼저 땅부터",
      text:
        "한강은 강원도 산골에서 내려온 남한강·북한강이 양평 두물머리에서 만나 서해로 나갑니다. 하류에는 이 지도에서 가장 넓은 들판이 펼쳐지고, 강어귀는 중국으로 가는 바닷길과 이어집니다. 북쪽 평양과 남쪽 금강·낙동강 사이 한가운데라, 이곳을 쥐면 농사·바닷길·남북 길목을 한꺼번에 쥡니다.",
      territories: [],
      places: ["arisu", "pyongyang", "geumseong"],
      camera: { at: [37.45, 127.25], dist: 1.08, tilt: 52, turn: 0 },
      sources: [KOREA_ENCY],
    },
    {
      year: 371,
      title: "백제가 평양까지 올라가다",
      text:
        "한성에 도읍한 백제 근초고왕이 군사 3만으로 고구려 평양성을 치고, 고구려 고국원왕이 이 싸움에서 화살에 맞아 숨집니다. 이때 백제는 한강 유역을 중심으로 황해도 남쪽까지 차지한, 삼국 가운데 가장 힘센 나라였습니다.",
      territories: [
        { power: "goguryeo", shapes: [GOGURYEO_371], label: [39.0, 126.6] },
        { power: "baekje", shapes: [BAEKJE_371], label: [37.2, 127.0] },
        { power: "silla", shapes: [SILLA_EARLY], label: [36.15, 128.95] },
      ],
      places: ["hanseong", "pyongyang", "geumseong"],
      camera: { at: [38.15, 126.55], dist: 0.78, tilt: 44, turn: -12 },
      sources: [{ ...SAMGUK, label: "『삼국사기』 백제본기 근초고왕 26년, 고구려본기 고국원왕 41년" }],
    },
    {
      year: 396,
      title: "광개토왕, 아리수를 건너다",
      text:
        "광개토왕릉비는 영락 6년(396) 왕이 몸소 군사를 이끌고 백제를 쳐 58성 700촌을 빼앗고, 아리수(한강)를 건너 한성을 에워싸자 백제 왕이 항복을 맹세했다고 적습니다. 고구려의 남쪽 경계가 한강 바로 북쪽까지 내려옵니다.",
      territories: [
        { power: "goguryeo", shapes: [GOGURYEO_396], label: [38.6, 127.0] },
        { power: "baekje", shapes: [BAEKJE_396], label: [37.0, 126.95] },
        { power: "silla", shapes: [SILLA_EARLY], label: [36.15, 128.95] },
      ],
      places: ["arisu", "hanseong", "pyongyang"],
      camera: { at: [37.75, 126.95], dist: 0.58, tilt: 40, turn: 8 },
      sources: [GWANGGAETO],
    },
    {
      year: 475,
      title: "한성이 무너지다",
      text:
        "427년 평양으로 도읍을 옮긴 고구려 장수왕이 475년 3만 군사로 한성을 함락하고, 백제 개로왕은 붙잡혀 아차산 아래에서 죽습니다. 백제는 금강가의 웅진(공주)으로 도읍을 옮깁니다. 고구려는 남한강을 따라 충주까지 내려와 비석을 남겼습니다. 교과서 지도는 이때 경계를 아산만에서 죽령 언저리로 긋습니다.",
      territories: [
        { power: "goguryeo", shapes: [GOGURYEO_475], label: [37.9, 127.6] },
        { power: "baekje", shapes: [BAEKJE_475], label: [36.25, 126.95] },
        { power: "silla", shapes: [SILLA_475], label: [35.95, 128.9] },
      ],
      places: ["hanseong", "ungjin", "chungju", "pyongyang"],
      camera: { at: [37.05, 127.35], dist: 0.82, tilt: 48, turn: 0 },
      sources: [{ ...SAMGUK, label: "『삼국사기』 백제본기 개로왕 21년, 고구려본기 장수왕 15년·63년" }, KOREA_ENCY],
    },
    {
      year: 551,
      title: "백제와 신라가 함께 되찾다",
      text:
        "사비(부여)로 도읍을 옮긴 백제 성왕과 신라 진흥왕이 손잡고 고구려를 칩니다. 신라는 죽령을 넘어 한강 상류 10군을, 백제는 옛 도읍이 있던 한강 하류 6군을 차지합니다. 76년 만에 백제가 한성 땅을 되찾은 순간입니다.",
      territories: [
        { power: "goguryeo", shapes: [GOGURYEO_551], label: [38.6, 127.3] },
        { power: "baekje", shapes: [BAEKJE_551], label: [36.6, 126.95] },
        { power: "silla", shapes: [SILLA_551], label: [37.2, 128.45] },
      ],
      places: ["hanseong", "sabi", "jukryeong", "danyang"],
      camera: { at: [37.35, 127.65], dist: 0.7, tilt: 42, turn: 18 },
      sources: [
        { ...SAMGUK, label: "『삼국사기』 열전 거칠부(죽령 이북 고현 이내 10군)" },
        NIHONSHOKI,
      ],
    },
    {
      year: 553,
      title: "신라가 하류까지 가져가다",
      text:
        "2년 뒤 신라가 백제의 동북쪽 땅, 곧 한강 하류를 빼앗고 그곳에 신주(新州)를 둡니다. 동맹이 깨진 순간입니다. 신라는 당항성으로 서해에 닿아 중국과 직접 오갈 길을 얻었고, 고구려와 백제 사이에 쐐기처럼 박혔습니다.",
      territories: [
        { power: "goguryeo", shapes: [GOGURYEO_553], label: [38.6, 127.3] },
        { power: "baekje", shapes: [BAEKJE_553], label: [36.3, 126.95] },
        { power: "silla", shapes: [SILLA_553], label: [37.35, 127.65] },
      ],
      places: ["hanseong", "danghang", "bukhansan", "sabi"],
      camera: { at: [37.35, 127.05], dist: 0.66, tilt: 44, turn: -14 },
      sources: [{ ...SAMGUK, label: "『삼국사기』 신라본기 진흥왕 14년" }],
    },
    {
      year: 554,
      title: "관산성, 그리고 북한산",
      text:
        "554년 성왕이 관산성(옥천)을 치다가 전사하고, 『삼국사기』는 백제 좌평 넷과 군사 2만 9,600명이 목숨을 잃었다고 적습니다. 이듬해 진흥왕은 북한산에 올라 새 국경을 정합니다. 그 땅을 돌아본 일을 새긴 순수비가 북한산 비봉에 남았습니다(세운 해는 555년설과 568년 이후설이 있습니다). 한강과 서해 길을 쥔 신라는 100여 년 뒤 당과 손잡고 삼국을 통일합니다.",
      territories: [
        { power: "goguryeo", shapes: [GOGURYEO_553], label: [38.6, 127.3] },
        { power: "baekje", shapes: [BAEKJE_553], label: [36.3, 126.95] },
        { power: "silla", shapes: [SILLA_553], label: [37.35, 127.65] },
      ],
      places: ["gwansan", "bukhansan", "sabi", "geumseong"],
      camera: { at: [36.75, 127.45], dist: 0.72, tilt: 40, turn: 22 },
      sources: [{ ...SAMGUK, label: "『삼국사기』 신라본기 진흥왕 15년·16년, 백제본기 성왕 32년" }, KOREA_ENCY],
    },
  ],
  credits: [
    { label: "위성: Copernicus Sentinel-2 L2A(2024~2025년 9~10월, 가공)", url: "https://registry.opendata.aws/sentinel-2-l2a-cogs/" },
    { label: "지형: Copernicus DEM GLO-90 © DLR e.V. 2010-2014, © Airbus Defence and Space GmbH 2014-2018, provided under COPERNICUS by the EU and ESA", url: "https://registry.opendata.aws/copernicus-dem/" },
    { label: "강줄기: 위 지형 자료에서 계산(오늘의 물길)" },
    { label: "세력 범위: 교과서 지도 수준의 약도(Oiyo 작성)" },
  ],
};
