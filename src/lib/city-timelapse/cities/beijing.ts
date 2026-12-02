/**
 * Data for the Beijing timelapse. Coordinates are [latitude, longitude].
 * Walls are drawn as the rectangles the sources describe and built-up areas are
 * simplified sketches (약도), not surveyed lines. Population before 1953 is a
 * scholarly estimate with a wide range; from 1953 the figures are rounded census
 * counts for the whole municipality of each year, whose boundary grew a lot in the 1950s.
 */
import type { PopulationPoint } from "../logic";
import { circle as c, grid, rect } from "../types.ts";
import type { CityData, Era, Extent, Landmark, TimelineEvent, Wall } from "../types";

const ERAS: Era[] = [
  { from: -1045, name: "계와 연나라", summary: "주나라가 세운 제후국의 성 ‘계’가 훗날 연나라의 도읍이 됩니다." },
  { from: -221, name: "변방의 유주", summary: "진·한부터 당까지 1,100여 년, 북쪽 초원을 마주 보는 국경 도시로 이어집니다." },
  { from: 938, name: "요 남경·금 중도", summary: "북방 왕조가 차례로 이곳을 서울로 삼으며 처음으로 한 나라의 수도가 됩니다." },
  { from: 1267, name: "원 대도", summary: "쿠빌라이가 옛 성을 버리고 북동쪽 호숫가에 바둑판 모양의 새 수도를 짓습니다." },
  { from: 1368, name: "명의 북경", summary: "성을 남쪽으로 옮겨 다시 쌓고 한가운데에 자금성을 놓습니다. 지금 옛 도심의 틀입니다." },
  { from: 1644, name: "청의 경사", summary: "성벽은 그대로 두고 안쪽 성은 팔기군, 바깥 성은 한인 상공업자가 나눠 삽니다." },
  { from: 1912, name: "민국의 북평", summary: "황제가 물러나고 수도 자리도 한때 잃지만, 철도와 대학이 들어옵니다." },
  { from: 1949, name: "인민공화국 수도", summary: "다시 수도가 되어 성벽을 헐고 그 자리에 순환도로와 지하철을 놓습니다." },
  { from: 1978, name: "개혁개방 이후", summary: "순환도로가 한 겹씩 늘며 지도 밖까지 퍼져 2,000만 명이 넘는 도시가 됩니다." },
];

const EVENTS: TimelineEvent[] = [
  { year: -1045, text: "주 무왕이 상나라를 무너뜨리고 요임금(또는 황제)의 후손을 ‘계’에 봉했다고 『사기』가 전합니다. 베이징시는 이해를 도시의 시작으로 셉니다." },
  { year: -700, text: "기원전 7세기 무렵 이웃 제후국 연이 계를 차지하고 도읍을 이곳으로 옮깁니다. 지금의 광안문 일대로 봅니다." },
  { year: -226, text: "진나라 군대가 연의 도읍 계를 함락합니다. 다섯 해 뒤 천하가 통일되고 계는 변방의 군 소재지가 됩니다." },
  { year: 608, text: "수 양제가 뚫은 대운하의 북쪽 구간(영제거)이 이곳에 닿습니다. 네 해 뒤 고구려 원정군이 여기서 모여 떠납니다." },
  { year: 696, text: "당나라가 전사한 병사들을 기리는 민충사를 완공합니다. 지금의 법원사로, 베이징 도심에서 가장 오래된 절입니다." },
  { year: 755, text: "유주(범양)를 맡고 있던 절도사 안녹산이 이곳에서 군사를 일으킵니다." },
  { year: 938, text: "거란의 요나라가 이곳을 버금 서울인 남경으로 삼습니다. 2,000년 가까이 변방이던 도시가 처음으로 서울이 됩니다." },
  { year: 1153, text: "여진의 금나라가 수도를 이곳으로 옮기고 중도라 부릅니다. 요나라 성을 세 방향으로 넓혀 한 변이 4.5km 남짓인 성을 쌓습니다." },
  { year: 1215, text: "칭기즈 칸의 몽골군이 중도를 함락하고 궁궐이 불탑니다." },
  { year: 1267, text: "쿠빌라이가 불탄 옛 성의 북동쪽, 호수를 낀 땅에 새 수도를 짓기 시작합니다. 5년 뒤 ‘대도’라 이름 짓습니다." },
  { year: 1293, text: "곽수경이 설계한 통혜하가 뚫려, 강남의 곡식 배가 대운하를 타고 성안 호수까지 들어옵니다." },
  { year: 1368, text: "명나라 군대가 대도를 차지합니다. 텅 빈 북쪽 3분의 1을 버리고 북쪽 성벽을 3km쯤 남쪽에 다시 쌓습니다." },
  { year: 1420, text: "영락제가 14년 걸려 자금성과 천단을 완공하고, 이듬해 수도를 난징에서 베이징으로 옮깁니다." },
  { year: 1553, text: "몽골의 침입에 대비해 남쪽 시가지를 두르는 바깥 성을 쌓습니다. 돈이 모자라 남쪽 한 면만 둘러 성 전체가 凸 모양이 됩니다." },
  { year: 1644, text: "이자성의 농민군이 들어오고 숭정제가 목숨을 끊습니다. 곧이어 들어온 청나라는 안쪽 성의 한인 주민을 바깥 성으로 내보냅니다." },
  { year: 1860, text: "영국·프랑스 연합군이 베이징에 들어와 북서쪽 교외의 원명원을 불태웁니다. 이듬해 성안에 외국 공사관이 들어섭니다." },
  { year: 1900, text: "의화단이 공사관 구역을 55일 동안 포위하고, 8개국 연합군이 성을 점령합니다." },
  { year: 1912, text: "마지막 황제가 물러납니다. 1928년 수도가 난징으로 옮겨 가며 도시 이름은 ‘북평’이 됩니다." },
  { year: 1937, text: "루거우차오 사건으로 중일전쟁이 터지고 일본군이 8년 동안 도시를 차지합니다." },
  { year: 1949, text: "1월 싸움 없이 성문이 열리고, 10월 1일 천안문에서 중화인민공화국 수립을 선포합니다. 이름이 다시 베이징이 됩니다." },
  { year: 1959, text: "건국 10주년에 맞춰 천안문 광장을 넓히고 인민대회당을 열 달 만에 짓습니다." },
  { year: 1965, text: "지하철 공사를 시작하며 안쪽 성벽을 헐어 냅니다. 600년 된 성벽 자리가 지하철 2호선과 제2순환도로가 됩니다." },
  { year: 1978, text: "개혁개방이 시작됩니다. 30여 년 사이 순환도로가 제3·제4·제5·제6까지 바깥으로 늘어납니다." },
  { year: 2008, text: "베이징 올림픽. 자금성에서 북쪽으로 뻗은 중심축 끝에 주경기장을 짓습니다." },
  { year: 2026, text: "시 전체에 약 2,180만 명이 삽니다. 옛 성벽 안의 넓이는 시 전체의 0.4%입니다." },
];

const POPULATION: PopulationPoint[] = [
  { year: -1045, people: 5000 },
  { year: -300, people: 50000 },
  { year: 1, people: 60000 },
  { year: 750, people: 100000 },
  { year: 1100, people: 150000 },
  { year: 1210, people: 400000 },
  { year: 1216, people: 90000 },
  { year: 1340, people: 500000 },
  { year: 1370, people: 100000 },
  { year: 1450, people: 600000 },
  { year: 1620, people: 800000 },
  { year: 1650, people: 500000 },
  { year: 1800, people: 1000000 },
  { year: 1910, people: 760000 },
  { year: 1949, people: 2030000 },
  { year: 1953, people: 2768000 },
  { year: 1964, people: 7568000 },
  { year: 1982, people: 9231000 },
  { year: 1990, people: 10819000 },
  { year: 2000, people: 13569000 },
  { year: 2010, people: 19612000 },
  { year: 2020, people: 21893000 },
  { year: 2026, people: 21830000 },
];

// Ming–Qing wall lines (today's Second Ring Road).
const INNER = { north: 39.949, south: 39.8995, west: 116.356, east: 116.4345 };
const OUTER = { south: 39.871, west: 116.3495, east: 116.4425 };

const WALLS: Wall[] = [
  { id: "liao", name: "요 남경성", from: 938, draw: 30, fade: 1153, gone: 1215, closed: true, line: rect(39.903, 39.876, 116.335, 116.366) },
  { id: "jin", name: "금 중도성", from: 1153, draw: 12, fade: 1215, gone: 1553, closed: true, line: rect(39.9005, 39.8585, 116.3215, 116.3745) },
  { id: "dadu", name: "원 대도성", from: 1267, draw: 18, fade: 1368, closed: true, line: rect(39.9765, 39.9075, INNER.west, INNER.east) },
  { id: "inner", name: "명·청 내성", from: 1370, draw: 50, fade: 1965, closed: true, line: rect(INNER.north, INNER.south, INNER.west, INNER.east) },
  { id: "forbidden", name: "자금성", from: 1406, draw: 14, closed: true, line: rect(39.9222, 39.9133, 116.3925, 116.4013) },
  {
    id: "outer",
    name: "명·청 외성",
    from: 1553,
    draw: 12,
    fade: 1958,
    closed: false,
    line: [
      [INNER.south, INNER.west], [INNER.south, OUTER.west], [OUTER.south, OUTER.west], [OUTER.south, OUTER.east],
      [INNER.south, OUTER.east], [INNER.south, INNER.east],
    ],
  },
];

const INNER_CITY = [c(39.9135, 116.3755, 2000), c(39.9135, 116.415, 2000), c(39.936, 116.3755, 1900), c(39.936, 116.415, 1900)];
const OUTER_NORTH = [c(39.8895, 116.366, 1200), c(39.8895, 116.396, 1300), c(39.8895, 116.426, 1200)];
const GATE_SUBURBS = [c(39.924, 116.4455, 500), c(39.94, 116.345, 400), c(39.957, 116.38, 400), c(39.98, 116.3, 500), c(39.924, 116.345, 400)];
const BY_1965 = [
  ...INNER_CITY, ...OUTER_NORTH, c(39.876, 116.372, 900), c(39.876, 116.43, 900), c(39.91, 116.33, 1600),
  c(39.908, 116.3, 1200), c(39.975, 116.34, 1600), c(39.985, 116.31, 1200), c(39.915, 116.47, 1500),
  c(39.933, 116.455, 1100), c(39.962, 116.415, 1300), c(39.972, 116.49, 1100), c(39.85, 116.29, 900),
  c(39.858, 116.4, 800), c(39.94, 116.34, 1100), c(39.96, 116.372, 1000), c(39.89, 116.455, 900),
];

const EXTENTS: Extent[] = [
  { year: -1045, circles: [c(39.8885, 116.344, 350)] },
  { year: -300, circles: [c(39.8885, 116.346, 750)] },
  { year: 900, circles: [c(39.889, 116.35, 900)] },
  { year: 1100, circles: [c(39.8895, 116.3505, 1450)] },
  { year: 1210, circles: [c(39.8795, 116.348, 2300), c(39.892, 116.335, 1100), c(39.868, 116.362, 1100)] },
  { year: 1216, circles: [c(39.889, 116.352, 800)] },
  {
    year: 1340,
    circles: [
      c(39.922, 116.3755, 1900), c(39.922, 116.415, 1900), c(39.945, 116.3755, 1700), c(39.945, 116.415, 1700),
      c(39.965, 116.395, 900), c(39.889, 116.356, 1300),
    ],
  },
  { year: 1370, circles: [c(39.925, 116.395, 2200), c(39.889, 116.36, 700)] },
  { year: 1500, circles: [...INNER_CITY, c(39.89, 116.397, 1300), c(39.89, 116.37, 900), c(39.893, 116.42, 900)] },
  { year: 1620, circles: [...INNER_CITY, ...OUTER_NORTH] },
  { year: 1800, circles: [...INNER_CITY, ...OUTER_NORTH, ...GATE_SUBURBS] },
  { year: 1949, circles: [...INNER_CITY, ...OUTER_NORTH, ...GATE_SUBURBS.map((x) => c(x.at[0], x.at[1], x.r + 250)), c(39.876, 116.39, 600)] },
  { year: 1965, circles: BY_1965 },
  { year: 1990, circles: [...grid(39.86, 39.99, 116.3, 116.49, 2600), c(39.85, 116.29, 1200), c(39.972, 116.497, 1200)] },
  { year: 2026, circles: grid(39.835, 39.995, 116.27, 116.515, 2600) },
];

const LANDMARKS: Landmark[] = [
  { id: "ji", name: "계성 터", at: [39.8885, 116.344], from: -1045, gone: 938, note: "연나라의 도읍 계가 있던 곳으로 보는 광안문 일대. 땅 위에 남은 것은 없고 기념 기둥이 서 있습니다.", model: { kind: "stele", size: 0.7 } },
  { id: "fayuan", name: "법원사(민충사)", at: [39.8835, 116.364], from: 696, note: "당나라 때 세운 절. 요·금 시대 성의 동쪽 끝을 가늠하는 기준점입니다.", model: { kind: "palace", size: 0.6 } },
  { id: "baiyun", name: "백운관", at: [39.901, 116.338], from: 739, note: "당 현종 때 세운 도교 사원에서 비롯했습니다. 전진교의 본산입니다.", model: { kind: "palace", size: 0.6 } },
  { id: "tianning", name: "천녕사 탑", at: [39.894, 116.3395], from: 1120, note: "요나라 때 세운 높이 약 58m의 8각 13층 벽돌탑. 베이징 도심에서 가장 오래된 높은 건축물입니다.", model: { kind: "pagoda", size: 0.8 } },
  { id: "jin-palace", name: "금 중도 궁성", at: [39.88, 116.348], from: 1153, ruin: 1215, note: "북송의 수도를 본떠 지은 궁성. 몽골군에게 불탄 뒤 터만 남았습니다.", model: { kind: "palace", size: 1.0 } },
  { id: "beihai", name: "북해 경화도", at: [39.9245, 116.3835], from: 1179, note: "금나라 황제의 별궁이 있던 호수 섬. 쿠빌라이가 이 섬을 중심에 놓고 대도를 설계했습니다.", model: { kind: "pagoda", size: 0.55 } },
  { id: "drum", name: "고루·종루", at: [39.9405, 116.39], from: 1272, note: "북과 종으로 성 전체에 시각을 알리던 누각. 대도의 한가운데였습니다.", model: { kind: "gate", size: 0.8 } },
  { id: "white-dagoba", name: "묘응사 백탑", at: [39.924, 116.357], from: 1279, note: "네팔 장인 아니가가 지은 티베트식 흰 탑. 대도 때 건물 가운데 거의 유일하게 남았습니다.", model: { kind: "dome", size: 0.5 } },
  { id: "guozijian", name: "공묘·국자감", at: [39.946, 116.4085], from: 1306, note: "원·명·청 세 왕조의 최고 학부와 공자 사당.", model: { kind: "palace", size: 0.6 } },
  { id: "forbidden", name: "자금성", at: [39.9175, 116.397], from: 1420, note: "명·청 황제 24명이 산 궁궐. 남북 961m, 동서 753m입니다. 1925년 고궁박물원이 됐습니다.", model: { kind: "palace", size: 1.5 } },
  { id: "tiananmen", name: "천안문", at: [39.9075, 116.3975], from: 1420, note: "황성의 남쪽 정문. 앞의 관청 거리를 1950년대에 헐어 지금의 광장을 만들었습니다.", model: { kind: "gate", size: 0.9 } },
  { id: "tiantan", name: "천단", at: [39.8822, 116.4066], from: 1420, note: "황제가 하늘에 풍년을 빌던 제단. 바깥 성의 남쪽 절반은 이런 제단과 빈터였습니다.", model: { kind: "dome", size: 0.8 } },
  { id: "observatory", name: "고관상대", at: [39.9063, 116.428], from: 1442, note: "성벽 모서리 위에 지은 천문대. 성벽이 헐린 뒤에도 이 구간은 남았습니다.", model: { kind: "fort", size: 0.45 } },
  { id: "yonghe", name: "옹화궁", at: [39.9475, 116.411], from: 1694, note: "옹정제가 왕자 때 살던 저택. 1744년 티베트 불교 사원이 됐습니다.", model: { kind: "palace", size: 0.7 } },
  { id: "legation", name: "동교민항 공사관 구역", at: [39.902, 116.405], from: 1861, note: "외국 공사관이 모인 거리. 1900년 의화단에 55일 동안 포위됐습니다.", model: { kind: "church", size: 0.55 } },
  { id: "university", name: "경사대학당", at: [39.9245, 116.3965], from: 1898, note: "베이징대학의 전신. 1952년 대학은 북서쪽 교외로 옮겨 갑니다.", model: { kind: "hall", size: 0.6 } },
  { id: "qianmen-st", name: "정양문 동역", at: [39.8985, 116.401], from: 1906, note: "성벽을 뚫고 황성 코앞까지 들어온 철도의 종착역.", model: { kind: "hall", size: 0.6 } },
  { id: "yanyuan", name: "연원(베이징대)", at: [39.99, 116.305], from: 1926, note: "옛 황실 정원 터에 지은 대학 교정. 둘레가 훗날 대학과 연구소가 모인 하이뎬이 됩니다.", model: { kind: "pagoda", size: 0.6 } },
  { id: "great-hall", name: "인민대회당", at: [39.9033, 116.388], from: 1959, note: "건국 10주년 ‘10대 건축’의 하나.", model: { kind: "hall", size: 1.1, turn: 90 } },
  { id: "zhongguancun", name: "중관춘", at: [39.984, 116.316], from: 1988, note: "전자 상가 거리에서 출발한 중국 첫 첨단기술 개발구.", model: { kind: "tower", size: 0.6 } },
  { id: "west-st", name: "베이징 서역", at: [39.8946, 116.322], from: 1996, note: "옛 금 중도의 북서쪽 모서리 가까이에 선 큰 역.", model: { kind: "hall", size: 1.0 } },
  { id: "birdnest", name: "국가체육장", at: [39.993, 116.3965], from: 2008, note: "2008년 올림픽 주경기장 ‘냐오차오’. 자금성에서 북쪽으로 뻗은 중심축 위에 있습니다.", model: { kind: "stadium", size: 1.0 } },
  { id: "cctv", name: "CCTV 본사", at: [39.915, 116.464], from: 2012, note: "제3순환도로 동쪽 업무지구(CBD)의 상징. 성벽 안에는 높은 건물을 짓지 못해 바깥에 솟았습니다.", model: { kind: "tower", size: 0.85 } },
];

export const BEIJING: CityData = {
  id: "beijing",
  terrainMaxM: 140,
  buildingGrid: true,
  name: "베이징",
  map: { south: 39.835, north: 39.995, west: 116.27, east: 116.515 },
  aspect: 1.1753,
  reliefAlt: "베이징 도심의 지형도. 산이나 큰 강이 없는 평원으로, 북서쪽이 조금 높고 남동쪽으로 아주 완만하게 낮아집니다.",
  scaleKm: 2,
  eras: ERAS,
  events: EVENTS,
  population: POPULATION,
  populationLabel: "인구(추정)",
  walls: WALLS,
  extents: EXTENTS,
  landmarks: LANDMARKS,
  places: [
    { name: "내성", at: [39.9335, 116.424] },
    { name: "외성", at: [39.8785, 116.385] },
    { name: "스차하이", at: [39.9455, 116.368] },
    { name: "하이뎬", at: [39.966, 116.298] },
    { name: "차오양", at: [39.94, 116.482] },
    { name: "펑타이", at: [39.853, 116.31] },
    { name: "통혜하", at: [39.9095, 116.492] },
  ],
  waterways: [
    {
      line: [
        [39.9478, 116.3742], [39.9425, 116.382], [39.9372, 116.3912], [39.9295, 116.3885], [39.9232, 116.3872],
        [39.9165, 116.3852], [39.9098, 116.3856],
      ],
    },
    { thin: true, line: [[39.9005, 116.4365], [39.903, 116.46], [39.9045, 116.49], [39.906, 116.515]] },
  ],
  credit:
    "지형: Mapzen Terrain Tiles(AWS 공개 데이터)로 만든 지형도. 호수와 통혜하, 성벽, 시가지는 문헌에 나오는 위치를 이어 그린 약도이며 측량도가 아닙니다. 1953년 이전 인구는 학계 추정치이고, 이후는 그해 시 전체 구역의 조사 수치입니다.",
};
