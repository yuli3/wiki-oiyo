/**
 * The Paris 1789 walk: places and the timeline of the faubourg Saint-Antoine and the Bastille.
 * Times on 14 July follow the order most histories give (Godechot, Schama, the electors' minutes); clock
 * times in the sources are approximate and are shown as "무렵" (about).
 */
import planJson from "./verniquet.json" with { type: "json" };
import type { Place, Plan, Source, Step } from "./types.ts";

export const PLAN = planJson as unknown as Plan;

const WIKI_STORMING: Source = { label: "Storming of the Bastille (영어 위키백과)", url: "https://en.wikipedia.org/wiki/Storming_of_the_Bastille" };
const WIKI_BASTILLE: Source = { label: "Bastille (영어 위키백과)", url: "https://en.wikipedia.org/wiki/Bastille" };
const ELECTORS: Source = { label: "『파리 선거인 총회 회의록』(Procès-verbal des séances et délibérations de l'assemblée générale des électeurs de Paris, 1790)" };
const FLUE: Source = { label: "수비대 스위스 장교 루트비히 폰 플뤼에의 보고(Revue rétrospective, 1834)" };
const VERNIQUET: Source = { label: "베르니케 『파리 시가도』(1783~1791 측량)", url: "https://fr.wikipedia.org/wiki/Plan_de_Verniquet" };

export const PLACES: Place[] = [
  { id: "bastille", name: "바스티유", at: [-62, -8], note: "탑 8개, 높이 24m의 요새 겸 감옥" },
  { id: "faubourg", name: "포부르 생탕투안 거리", at: [560, -235], note: "성 밖 동네의 큰길, 가구 장인의 거리" },
  { id: "rue-saint-antoine", name: "생탕투안 거리", at: [-330, 50], note: "시청에서 바스티유로 오는 길" },
  { id: "place-royale", name: "루아얄 광장", at: [-248, 282], note: "1612년 완공, 지금의 보주 광장" },
  { id: "arsenal", name: "아르스날", at: [-300, -190], note: "왕실 무기고, 바스티유 해자 서쪽" },
  { id: "abbey", name: "생탕투안 수도원", at: [1014, -420], note: "성 밖 동네가 자라난 뿌리, 지금의 생탕투안 병원 자리" },
  { id: "reveillon", name: "레베용 벽지 공장", at: [1335, -262], note: "몽트뢰유 거리" },
  { id: "market", name: "보보 시장", at: [646, -470], note: "1779년 연 시장, 지금의 알리그르 시장" },
  { id: "seine", name: "센강", at: [-260, -620], note: "장작과 포도주 배가 닿던 라페 강변" },
  { id: "louviers", name: "루비에 섬", at: [-410, -420], note: "장작 하치장 섬, 1843년 육지에 붙음" },
];

export const STEPS: Step[] = [
  {
    when: "1789년 7월",
    chip: "동네",
    title: "성 밖 동네, 포부르 생탕투안",
    text: "바스티유 동쪽 성문 밖은 파리에서 가장 손이 바쁜 동네였습니다. 왕이 이 동네 장인들에게 길드에 들지 않고도 일할 권리를 준 덕에 가구 장인·목수·유리공·맥주 양조가 모여들었고, 큰길 뒤 안마당마다 공방이 있었습니다. 성안(서쪽)은 4~6층 집이 빽빽하고, 성 밖으로 갈수록 집이 낮아지고 채소밭과 과수원이 늘어납니다. 길은 모두 1791년 측량 지도에서 그대로 가져왔습니다.",
    hour: 8.5,
    crowd: 0,
    smoke: false,
    fortress: 1,
    places: ["bastille", "faubourg", "rue-saint-antoine", "place-royale", "abbey", "seine"],
    camera: { at: [-40, 0], dist: 560, tilt: 21, turn: 282 },
    sources: [VERNIQUET, { label: "루이세바스티앵 메르시에 『파리의 모습』(Tableau de Paris, 1781~1788)" }],
  },
  {
    when: "1789년 4월 28일",
    chip: "4월 28일",
    title: "레베용 공장 습격, 석 달 전의 예고",
    text: "직원 300명쯤을 둔 벽지 공장 주인 레베용이 임금을 깎자고 했다는 소문이 돌자, 빵값이 치솟은 겨울을 막 넘긴 노동자들이 그의 집과 공장을 부쉈습니다. 군대가 총을 쏴 공식 집계로 25명이 죽었습니다. 같은 동네 사람들이 석 달 뒤 바스티유 앞에 다시 모입니다.",
    hour: 15,
    crowd: 0.35,
    crowdAt: [1330, -300],
    smoke: false,
    fortress: 1,
    places: ["reveillon", "faubourg", "abbey"],
    camera: { at: [1325, -275], dist: 190, tilt: 27, turn: 330 },
    sources: [{ label: "Réveillon riots (영어 위키백과)", url: "https://en.wikipedia.org/wiki/R%C3%A9veillon_riots" }, { label: "레베용의 해명서 『Exposé justificatif』(1789)" }],
  },
  {
    when: "7월 14일 오전 10시 무렵",
    chip: "오전 10시",
    title: "총은 있는데 화약이 없다",
    text: "아침에 군중은 앵발리드에서 머스킷 2만 9천~3만 2천 자루를 가져갔지만 화약과 탄알이 없었습니다. 화약 250통은 며칠 전 바스티유로 옮겨져 있었습니다. 포부르 생탕투안 사람들을 중심으로 900명쯤이 요새 앞에 모였고, 사령관 드 로네는 10시께 대표 두 사람을 안으로 들여 이야기를 나눕니다.",
    hour: 10,
    crowd: 0.45,
    smoke: false,
    fortress: 1,
    places: ["bastille", "rue-saint-antoine", "faubourg"],
    camera: { at: [-85, -25], dist: 270, tilt: 30, turn: 40 },
    sources: [WIKI_STORMING, ELECTORS],
  },
  {
    when: "7월 14일 오후 1시 30분 무렵",
    chip: "오후 1:30",
    title: "바깥뜰이 뚫리다",
    text: "낮 무렵 시청에서 온 세 번째 대표도 빈손으로 돌아가고, 1시 반께 군중이 지키는 사람 없는 바깥뜰로 밀려들어 도개교 쇠사슬을 끊습니다. 수비대(상이군인 82명과 스위스 척탄병 32명)가 총을 쏘기 시작하고 싸움이 붙습니다.",
    hour: 13.5,
    crowd: 0.8,
    smoke: true,
    fortress: 1,
    places: ["bastille", "rue-saint-antoine"],
    camera: { at: [-84, -52], dist: 175, tilt: 27, turn: 12 },
    sources: [WIKI_STORMING, FLUE],
  },
  {
    when: "7월 14일 오후 3시 30분 무렵",
    chip: "오후 3:30",
    title: "대포가 오다",
    text: "왕의 군대에서 돌아선 프랑스 근위대 병사들이 훈련받은 장교(윌랭, 엘리 등)와 대포를 끌고 옵니다. 대포를 나무 성문에 겨누자 싸움의 흐름이 바뀝니다.",
    hour: 15.5,
    crowd: 1,
    smoke: true,
    guns: true,
    fortress: 1,
    places: ["bastille", "rue-saint-antoine", "faubourg"],
    camera: { at: [-80, -62], dist: 125, tilt: 21, turn: 28 },
    sources: [WIKI_STORMING, ELECTORS],
  },
  {
    when: "7월 14일 오후 5시 30분 무렵",
    chip: "오후 5:30",
    title: "성문이 열리다",
    text: "드 로네는 5시께 사격을 멈추게 하고 화약고를 터뜨리겠다고 버티다가 5시 반께 성문을 엽니다. 갇혀 있던 사람은 일곱 명뿐이었습니다. 드 로네는 시청으로 끌려가다 그 앞에서 죽고, 공격한 쪽에서는 98명 안팎이 숨졌습니다. 1790년 국민의회는 954명을 '바스티유 정복자'로 올렸습니다.",
    hour: 17.5,
    crowd: 1,
    smoke: false,
    guns: true,
    fortress: 1,
    places: ["bastille", "rue-saint-antoine"],
    camera: { at: [-78, -45], dist: 190, tilt: 33, turn: 335 },
    sources: [WIKI_STORMING, WIKI_BASTILLE, { label: "바스티유 정복자 명단(1790)" }],
  },
  {
    when: "1789년 7월 15일 ~ 11월",
    chip: "그 뒤",
    title: "요새를 헐다",
    text: "건축업자 팔루아가 14일 저녁부터 허물기 시작했고, 시청 위원회가 철거를 맡깁니다. 11월까지 요새는 대부분 사라졌습니다. 팔루아는 돌을 바스티유 모형으로 깎아 전국에 보냈습니다. 지금 광장 한가운데 선 기둥은 1830년 혁명을 기린 것으로, 요새는 그 서쪽에 있었습니다.",
    hour: 11,
    crowd: 0.2,
    smoke: false,
    fortress: 0.25,
    places: ["bastille", "arsenal", "place-royale"],
    camera: { at: [-66, -14], dist: 215, tilt: 31, turn: 330 },
    sources: [WIKI_BASTILLE],
  },
];

export const CREDITS: Source[] = [
  { label: "길: 베르니케 『파리 시가도』(1783~1791 측량), 벡터화 PeGazUs(Charly Bernard, LASTIG/IGN), Licence Ouverte 2.0", url: "https://github.com/charlybernard/pegazus-evaluation" },
  { label: "돌·회벽·기와·흙·풀 표면과 하늘 사진: Poly Haven, ambientCG (CC0). 창문·가게·사람은 직접 만들었습니다.", url: "https://polyhaven.com" },
  { label: "집·사람·나무·센강 너비·루비에 섬·아르스날 해자·요새 바깥뜰·멀리 보이는 서쪽 파리는 기록을 바탕으로 다시 그린 재구성입니다(측량 자료 아님)." },
  { label: "요새 크기(68×37m, 탑 8개, 높이 24m)는 기록, 정확한 위치와 방향은 약도입니다." },
];
