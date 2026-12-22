import type { Neighborhood } from "../types.ts";

const SEOUL_FOREST = { label: "내 손안에 서울, 「서울숲아, 스무살 생일을 축하해!」 (2025-06-20)", url: "https://mediahub.seoul.go.kr/archives/2014824" };
const CLUSTER = { label: "내 손안에 서울, 「성수·문래·종로, '도시형소공인 집적지구' 지정」 (2017-02-06)", url: "https://mediahub.seoul.go.kr/archives/1060478" };
const SEONGDONG = { label: "내 손안에 서울, 「한국의 브루클린 '성수'가 되기까지」", url: "https://mediahub.seoul.go.kr/archives/2014093" };
const ORDINANCE = { label: "서울신문, 「주민 스스로 '젠트리피케이션' 막는다」 (2015-09-24)", url: "https://m.go.seoul.co.kr/news/2015/09/24/20150924015019" };
const LINE2 = { label: "Wikipedia, Seongsu station (개통 1980-10-31, 고가역)", url: "https://en.wikipedia.org/wiki/Seongsu_station" };
const OVERTURE = { label: "Overture Maps Foundation 2026-12-16 공개판 (건물·길·물·장소)", url: "https://docs.overturemaps.org/" };

export const seongsu: Neighborhood = {
  id: "seongsu",
  title: "서울 성수동",
  data: "/data/neighborhood-3d/seongsu.json",
  origin: [37.5435, 127.0505],
  poster: "/images/neighborhood-3d/seongsu-poster.webp",
  posterAlt: "한강 남쪽 하늘에서 내려다본 성수동 3D 모형. 왼쪽에 서울숲, 가운데로 2호선 고가가 지나고 붉은 벽돌 낮은 건물 사이로 유리 빌딩이 솟아 있다.",
  places: [
    { id: "forest", name: "서울숲", at: [37.544, 127.039], kind: "landmark" },
    { id: "han", name: "한강", at: [37.5368, 127.0505], kind: "water" },
    { id: "jungnang", name: "중랑천", at: [37.5505, 127.0365], kind: "water" },
    { id: "seongsu-stn", name: "성수역", at: [37.5446, 127.0559], kind: "station" },
    { id: "ttukseom-stn", name: "뚝섬역", at: [37.54722, 127.0475], kind: "station" },
    { id: "forest-stn", name: "서울숲역", at: [37.5436, 127.0446], kind: "station" },
    { id: "yeonmujang", name: "연무장길", at: [37.5423, 127.0575], kind: "street" },
    { id: "daelim", name: "대림창고", at: [37.54203, 127.05638], kind: "landmark" },
    { id: "kolon", name: "코오롱디지털타워", at: [37.54155, 127.05342], kind: "landmark" },
    { id: "galleria", name: "갤러리아포레", at: [37.54565, 127.0425], kind: "landmark" },
    { id: "itvalley", name: "서울숲 IT밸리", at: [37.54742, 127.05032], kind: "landmark" },
  ],
  steps: [
    {
      title: "한강 남쪽에서 본 성수",
      badge: "한눈에",
      text: "남쪽 한강 위에서 본 성수동입니다. 왼쪽 숲이 서울숲, 그 위로 중랑천이 한강에 들어옵니다. 가운데를 가로지르는 회색 띠가 2호선 고가입니다. 낮은 붉은 지붕 사이에 높은 유리 건물이 섞여 있는 모습이 공장 동네가 업무·상업 동네로 바뀌는 중인 성수를 그대로 보여 줍니다.",
      camera: { at: [-60, 260], dist: 2500, tilt: 21, turn: 12 },
      light: { sunTurn: 235, sunHeight: 16, night: 0 },
      spots: 0,
      places: ["forest", "han", "jungnang", "seongsu-stn", "ttukseom-stn"],
      sources: [SEONGDONG, OVERTURE],
    },
    {
      title: "임금의 사냥터에서 서울숲으로",
      badge: "서울숲",
      text: "서울숲은 2005년 6월 18일 문을 열었습니다. 면적은 48만 994㎡입니다. 이 땅은 임금의 사냥터였고, 1908년 서울 첫 상수원 수원지가 들어섰으며, 그 뒤 경마장·골프장·체육공원으로 쓰였습니다. 지금 숲 동쪽 끝의 높은 두 동이 갤러리아포레입니다.",
      camera: { at: [-880, 60], dist: 820, tilt: 36, turn: 35 },
      light: { sunTurn: 205, sunHeight: 32, night: 0 },
      spots: 0,
      places: ["forest", "galleria", "forest-stn", "jungnang"],
      sources: [SEOUL_FOREST],
    },
    {
      title: "붉은 벽돌 공장 골목",
      badge: "연무장길",
      text: "성수동 1~2가는 1964년 준공업지역으로 지정된 뒤 구두 공장과 가죽·부자재 가게가 모여 들었습니다. 2017년 서울시가 '도시형소공인 집적지구'로 지정할 때 구두를 디자인·제작·유통하는 업체가 420여 곳이었습니다. 지금 연무장길 주변에서는 그 낮은 벽돌 창고와 공장이 카페와 매장으로 다시 쓰입니다.",
      camera: { at: [560, -150], dist: 230, tilt: 26, turn: 62 },
      light: { sunTurn: 220, sunHeight: 28, night: 0 },
      spots: 0,
      places: ["yeonmujang", "daelim", "seongsu-stn"],
      sources: [CLUSTER, SEONGDONG],
    },
    {
      title: "고가 위 2호선, 그 옆의 유리 빌딩",
      badge: "성수역",
      text: "성수역은 1980년 10월 31일 2호선 첫 구간과 함께 열린 고가역입니다. 순환선과 신설동 쪽 성수지선이 이 역에서 갈라집니다. 2000년대 이후 공장 자리에 IT·벤처 기업이 들어오면서 역 주변에 지식산업센터 같은 높은 업무 건물이 늘었습니다.",
      camera: { at: [330, 90], dist: 480, tilt: 20, turn: 300 },
      light: { sunTurn: 245, sunHeight: 9, night: 0 },
      spots: 0,
      places: ["seongsu-stn", "kolon", "itvalley"],
      sources: [LINE2, SEONGDONG],
    },
    {
      title: "밤의 성수: 카페와 술집 지도",
      badge: "밤",
      text: "주황 점은 공개 장소 자료(Overture Places)에 카페·커피숍으로 올라 있는 곳, 분홍 점은 술집입니다. 서울숲 동쪽과 성수역·연무장길 사이에 가장 빽빽합니다. 사람이 몰리면 임대료가 오르기 때문에, 성동구는 2015년 9월 지속가능발전구역 조례를 만들어 건물주·임차인과 상생 협약을 맺기 시작했습니다.",
      camera: { at: [120, -20], dist: 1650, tilt: 58, turn: 0 },
      light: { sunTurn: 270, sunHeight: -12, night: 1 },
      spots: 1,
      places: ["forest", "seongsu-stn", "yeonmujang", "ttukseom-stn"],
      sources: [ORDINANCE, OVERTURE],
    },
  ],
  credits: [
    { label: "건물 바닥 모양·높이, 길, 물, 공원, 장소: © OpenStreetMap 기여자 및 Overture Maps Foundation (ODbL / CDLA-Permissive 2.0), 2026-12-16 공개판", url: "https://docs.overturemaps.org/attribution/" },
    { label: "높이 자료가 없는 건물(약 90%)은 바닥 넓이로 층수를 추정했습니다. 실제 층수와 다를 수 있습니다." },
    { label: "창문·벽돌·지붕 색은 사진이 아니라 건물 종류에 따라 그린 것입니다." },
  ],
};
