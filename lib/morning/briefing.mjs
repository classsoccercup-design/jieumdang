/**
 * 지음당 사주 아침 브리핑 — 명리 규칙 기반 브리핑 생성기
 *
 * - 사주 원국·일간·용신·일진은 `saju-engine.js`(= 앱인토스 미니앱의 saju.ts + manseryeok)가 계산한 값을 그대로 씁니다.
 * - 여기서는 그 계산값을 미리 정해 둔 명리 규칙 표(십신·오행 방위·지지 관계)에 대입해
 *   "오늘 꼭 해라 / 오늘 조심해라 / 행운 포인트" 문장을 조합할 뿐, 값을 새로 계산하지 않습니다.
 * - 생성형 AI 호출 없음 — 같은 사주·같은 날이면 항상 같은 브리핑이 나옵니다.
 */
import {
  analyze,
  tenGodOf,
  branchTenGodOf,
  formatKoreanDate,
  stemElement,
  branchElement,
  calculateFourPillars,
} from './saju-engine.mjs'

export const STORAGE_KEY = 'jieumdang_morning_briefing_v1'
export const PUSH_TIMES = ['06:00', '07:00', '08:00', '09:00']
export const DEFAULT_PUSH_TIME = '07:00'

const ELEM_HANJA = { 목: '木', 화: '火', 토: '土', 금: '金', 수: '水' }
const STEM_HANJA = { 갑: '甲', 을: '乙', 병: '丙', 정: '丁', 무: '戊', 기: '己', 경: '庚', 신: '辛', 임: '壬', 계: '癸' }
/** 상생: 목→화→토→금→수→목 */
const GENERATES = { 목: '화', 화: '토', 토: '금', 금: '수', 수: '목' }
/** 상극: 목→토→수→화→금→목 */
const CONTROLS = { 목: '토', 토: '수', 수: '화', 화: '금', 금: '목' }

/* saju.ts 안의 관계 상수와 같은 값 (충·육합·해) */
const CLASH = { 자: '오', 오: '자', 축: '미', 미: '축', 인: '신', 신: '인', 묘: '유', 유: '묘', 진: '술', 술: '진', 사: '해', 해: '사' }
const HARMONY = { 자: '축', 축: '자', 인: '해', 해: '인', 묘: '술', 술: '묘', 진: '유', 유: '진', 사: '신', 신: '사', 오: '미', 미: '오' }
const HARM = { 자: '미', 미: '자', 축: '오', 오: '축', 인: '사', 사: '인', 묘: '진', 진: '묘', 신: '해', 해: '신', 유: '술', 술: '유' }

const BRANCH_HANJA = { 자: '子', 축: '丑', 인: '寅', 묘: '卯', 진: '辰', 사: '巳', 오: '午', 미: '未', 신: '申', 유: '酉', 술: '戌', 해: '亥' }
const BRANCH_ANIMAL = { 자: '쥐', 축: '소', 인: '호랑이', 묘: '토끼', 진: '용', 사: '뱀', 오: '말', 미: '양', 신: '원숭이', 유: '닭', 술: '개', 해: '돼지' }
const BRANCH_HOURS = {
  자: '23:00~01:00', 축: '01:00~03:00', 인: '03:00~05:00', 묘: '05:00~07:00',
  진: '07:00~09:00', 사: '09:00~11:00', 오: '11:00~13:00', 미: '13:00~15:00',
  신: '15:00~17:00', 유: '17:00~19:00', 술: '19:00~21:00', 해: '21:00~23:00',
}
/** 24시간(0~23시) → 시진 이름. 앱의 hourLabel과 같은 공식: floor(((hour+1)%24)/2) */
const BRANCH_INDEX = ['자', '축', '인', '묘', '진', '사', '오', '미', '신', '유', '술', '해']

/** 오행별 방위·색·수리·활용 (명리 기본 배속) */
const ELEMENT_INFO = {
  목: {
    dir: '동쪽', hanja: '東', color: '연두·청록색', number: '3 · 8',
    hourBranch: '묘', hourShort: '오전 5~7시', work: '시작·기획·성장',
    avoidPlace: '나무가 빽빽한 산책로나 번화가',
  },
  화: {
    dir: '남쪽', hanja: '南', color: '주홍·붉은색', number: '2 · 7',
    hourBranch: '오', hourShort: '오전 11시~오후 1시', work: '발표·홍보·사람 만나기',
    avoidPlace: '불빛 강한 번화가·뜨거운 야외·사람 많은 자리',
  },
  토: {
    dir: '중앙·남서', hanja: '中', color: '황토·베이지색', number: '5 · 10',
    hourBranch: '진', hourShort: '오전 7~9시', work: '정리·중재·부동산·기반 다지기',
    avoidPlace: '먼지 많은 공사장·답답한 밀폐 공간',
  },
  금: {
    dir: '서쪽', hanja: '西', color: '흰색·금빛', number: '4 · 9',
    hourBranch: '신', hourShort: '오후 3~5시', work: '정산·계약 마감·숫자 점검',
    avoidPlace: '소음 심한 곳·경쟁이 치열한 자리',
  },
  수: {
    dir: '북쪽', hanja: '北', color: '검정·짙은 남색', number: '1 · 6',
    hourBranch: '해', hourShort: '밤 9~11시', work: '공부·상담·휴식·생각 정리',
    avoidPlace: '물가·지하·어둡고 습한 곳',
  },
}

/**
 * 길시(용신 오행의 시진) 푸시 본문 한 줄 — 오행이 이끄는 일의 종류에 맞춘 담백한 안내문.
 * 안드로이드 Chrome 온디바이스 스팸 알림 탐지가 광고·홍보 문구로 오탐하지 않도록
 * 느낌표·이모지·명령형('~하세요')·과장 표현 없이 사실만 적습니다.
 */
const LUCKY_NOTE = {
  목: '미뤄 둔 시작이나 기획을 꺼내 보기 무난한 시간대입니다.',
  화: '연락이나 발표처럼 사람들 앞에서 보여 주는 일을 하기에 무난한 시간대입니다.',
  토: '정리하고 다져 둘 일을 하기에 무난한 시간대입니다.',
  금: '미뤄 둔 연락이나 결정을 정리하기에 무난한 시간대입니다.',
  수: '생각 정리나 공부를 마무리하기에 무난한 시간대입니다.',
}

const TEN_GOD_HANJA = {
  비견: '比肩', 겁재: '劫財', 식신: '食神', 상관: '傷官', 편재: '偏財',
  정재: '正財', 편관: '偏官', 정관: '正官', 편인: '偏印', 정인: '正印',
}

/** 오늘의 일간 관계(십신)별 한 줄 헤드라인과 실천 문장 */
const TEN_GOD_TEXT = {
  비견: {
    tag: '나와 같은 기운',
    headline: '나와 같은 기운이 둘이 되는 날 — 내 페이스대로 밀어붙여도 좋아요.',
    pushLine: '나와 같은 기운이 겹치는 날로, 평소 페이스대로 일정을 진행하기 좋습니다.',
    meet: '나와 비슷한 처지의 동료·친구와 점심을 함께하세요. 서로 정보가 오가요.',
    work: '미뤄 둔 내 일을 끝까지 밀어붙이거나, 새로 시작하는 일에 첫 삽을 뜨기 좋아요.',
    care: '내 고집만 앞세우면 사소한 다툼이 되기 쉬워요. 말은 한 번 더 듣고 하세요.',
  },
  겁재: {
    tag: '경쟁과 지출',
    headline: '경쟁과 지출이 스치는 날 — 돈과 약속은 한 번 더 확인하세요.',
    pushLine: '경쟁과 지출이 겹치기 쉬운 날로, 돈과 약속은 한 번 더 확인하는 편이 좋습니다.',
    meet: '선배·동료처럼 나를 자극하는 사람과 만나 보세요. 단, 돈 이야기는 빼고요.',
    work: '혼자 결정하지 말고, 구독·고정비·지출 내역을 점검하는 데 쓰세요.',
    care: '동업·공동 지출·빌려주는 이야기는 오늘 넘기세요. 손해 보기 쉬워요.',
  },
  식신: {
    tag: '먹고 나누는 기운',
    headline: '먹고 나누는 기운이 트이는 날 — 좋아하는 것을 베풀기 좋아요.',
    pushLine: '먹고 나누는 기운이 있는 날로, 좋아하는 것을 함께 나누기 좋은 날입니다.',
    meet: '오랜만에 보고 싶던 사람에게 먼저 연락해 보세요. 밥 한 끼가 인연을 살려요.',
    work: '글·작업·요리처럼 만들고 표현하는 일에 손을 대면 술술 풀려요.',
    care: '먹고 마시는 데 지나치게 기울면 몸이 무거워요. 과식·과음만 조심하세요.',
  },
  상관: {
    tag: '표현과 변화',
    headline: '표현이 살아나는 날 — 아이디어는 내되, 말끝만 부드럽게요.',
    pushLine: '표현이 살아나는 날로, 아이디어를 내되 말투는 조금 부드럽게 하는 편이 좋습니다.',
    meet: '후배·동생처럼 내가 가르쳐 줄 수 있는 사람을 만나 보세요. 말이 잘 통해요.',
    work: '새 기획안·발표·콘텐츠 작업처럼 내 생각을 밖으로 꺼내기 좋아요.',
    care: '윗사람·고객에게 날카로운 한마디가 나가기 쉬워요. 보내기 전 한 번 읽으세요.',
  },
  편재: {
    tag: '넓어지는 바깥 기운',
    headline: '바깥 기운이 넓게 들어오는 날 — 사람과 기회를 만나 보세요.',
    pushLine: '바깥 기운이 넓어지는 날로, 평소 잘 만나지 않던 사람과도 소식이 오갈 수 있습니다.',
    meet: '업계·모임처럼 평소 잘 안 보던 사람을 만나 보세요. 예상 밖의 소식이 와요.',
    work: '외근·영업·거래처 연락처럼 움직이며 판을 넓히는 일에 좋아요.',
    care: '한탕·충동 결제·도박성 제안은 오늘의 기운을 거꾸로 써요. 넘기세요.',
  },
  정재: {
    tag: '차곡차곡 쌓이는 기운',
    headline: '차곡차곡 쌓이는 날 — 수입·계약·저축을 정리하기 좋아요.',
    pushLine: '차곡차곡 쌓이는 날로, 수입·계약·저축을 정리하기 좋습니다.',
    meet: '오래 믿고 지내는 거래처·가족과 식사하며 안정적인 이야기를 나누세요.',
    work: '급여·고정비·적금을 점검하고, 계약서·견적서를 정리하기 좋아요.',
    care: '쉽게 돈이 된다는 말에 기대지 말고, 지출은 한 번 더 따져 보세요.',
  },
  편관: {
    tag: '압박과 도전',
    headline: '압박과 도전이 들어오는 날 — 한 가지에 집중하면 풀려요.',
    pushLine: '압박과 도전이 들어오기 쉬운 날로, 한 가지에 집중하면 풀리기 쉽습니다.',
    meet: '나보다 강한 상대·선배와 만나 자극을 받아 보세요. 배울 게 있어요.',
    work: '우선순위를 딱 하나만 잡고, 시간을 정해 끝내는 방식이 잘 맞아요.',
    care: '무리한 일정·과속·감정적인 대응은 피하세요. 일단 숨 고르고 답하세요.',
  },
  정관: {
    tag: '규칙과 약속',
    headline: '규칙과 약속이 빛나는 날 — 공적인 일에 좋아요.',
    pushLine: '규칙과 약속이 중요한 날로, 공적인 일을 처리하기 좋습니다.',
    meet: '윗사람·담당자·선생님처럼 공적인 관계를 만나기 좋아요. 품격 있게요.',
    work: '면접·발표·서류 제출·계약처럼 격식 있는 일을 오늘 처리하세요.',
    care: '지각·서류 누락·약속 변경은 감점이 돼요. 일정을 미리 확인하세요.',
  },
  편인: {
    tag: '뜻밖의 정보',
    headline: '뜻밖의 정보가 스치는 날 — 공부와 계획 정리에 좋아요.',
    pushLine: '뜻밖의 정보가 스치는 날로, 공부와 계획 정리에 좋습니다.',
    meet: '전문가·멘토처럼 새로운 시각을 가진 사람과 대화해 보세요.',
    work: '혼자만의 시간을 내어 공부·자료 정리·기획에 집중하기 좋아요.',
    care: '생각이 꼬리에 꼬리를 물면 밤이 깊어져요. 고민은 시간을 정해 두세요.',
  },
  정인: {
    tag: '도움과 배움',
    headline: '도움과 배움이 따르는 날 — 문서·학습에 좋아요.',
    pushLine: '도움과 배움이 따르는 날로, 문서·학습에 좋습니다.',
    meet: '부모·스승·오래된 은인에게 안부 전화를 드려 보세요. 복이 오가요.',
    work: '자격증·강의·서류·신청처럼 배우고 적는 일을 처리하기 좋아요.',
    care: '남의 부탁을 다 떠안으면 지쳐요. 도움은 받되 선은 지키세요.',
  },
}

/** 지지 십신이 주의 계열일 때 '언행' 줄에 보태는 짧은 한마디 */
const BRANCH_TG_HINT = {
  겁재: '뒷정리 없는 공동 지출은 피하세요.',
  상관: '메시지 오발송·뒷말만 조심하세요.',
  편관: '무리한 일정은 잡지 마세요.',
}

const GOOD_TEN_GODS = ['식신', '정재', '정관', '정인']
const CARE_TEN_GODS = ['겁재', '편관']

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value))
}

/** 받침에 맞춰 조사를 고르는 도우미 (예: '자리' → '는', '곳' → '은') */
function josa(word, pair) {
  const [withBatchim, withoutBatchim] = pair.split('/')
  const last = (word || '').trim().slice(-1)
  const code = last.charCodeAt(0)
  const hasBatchim = code >= 0xac00 && code <= 0xd7a3 ? (code - 0xac00) % 28 !== 0 : false
  return word + (hasBatchim ? withBatchim : withoutBatchim)
}

/** 일간 오행 → 힘이 되는 오행(인성·비겁)과 빼는 오행(식상·재성·관성) */
function splitElements(dmEl) {
  const generated = GENERATES[dmEl]
  const controlled = CONTROLS[dmEl]
  const controller = Object.keys(CONTROLS).find((k) => CONTROLS[k] === dmEl)
  const generator = Object.keys(GENERATES).find((k) => GENERATES[k] === dmEl)
  return {
    support: [dmEl, generator],
    drain: [generated, controlled, controller],
  }
}

function gradeOf(score) {
  if (score >= 85) return { label: '대길', hanja: '大吉', key: 'great' }
  if (score >= 72) return { label: '길', hanja: '吉', key: 'good' }
  if (score >= 58) return { label: '무난', hanja: '平', key: 'calm' }
  return { label: '조심', hanja: '慎', key: 'care' }
}

/** 태어난 시(0~23시) → 시진 이름 */
export function branchOfHour(hour) {
  return BRANCH_INDEX[Math.floor(((hour + 1) % 24) / 2)]
}

/**
 * 오늘의 길시(운 좋은 시간) — 용신 첫 오행의 시진.
 * 예) 용신 金 → 신시(申時) 오후 3~5시(15:00~17:00). 브라우저·서버(dispatch) 공용.
 * @param {string[]|string} yongsin 용신 오행 배열(또는 첫 오행 문자열)
 */
export function luckyHourOf(yongsin) {
  const el = Array.isArray(yongsin) ? yongsin[0] : yongsin
  const info = ELEMENT_INFO[el] ?? ELEMENT_INFO.금
  const branch = info.hourBranch
  const range = BRANCH_HOURS[branch]
  const [start, end] = range.split('~')
  return {
    element: el,
    branch,
    hanja: BRANCH_HANJA[branch],
    animal: BRANCH_ANIMAL[branch],
    label: `${branch}시(${BRANCH_HANJA[branch]}時)`,
    short: info.hourShort,
    start,
    end,
    range,
    work: info.work,
  }
}

/** 길시 푸시 본문 (닉네임이 있으면 '○○님, '으로 시작하는 담백한 안내문) */
export function cheerText(luckyHour, nickname) {
  const name = typeof nickname === 'string' ? nickname.trim() : ''
  const line = LUCKY_NOTE[luckyHour.element] ?? LUCKY_NOTE.금
  return `${name ? `${name}님, ` : ''}오늘 ${luckyHour.short}는 ${line}`
}

/** 셋업 화면의 '태어난 시' 선택지 25개 (모름 1 + 24시간) */
export function hourOptions() {
  const options = [{ value: '', label: '모름 · 시주 없이 여섯 글자로 봐요' }]
  for (let h = 0; h < 24; h += 1) {
    const branch = branchOfHour(h)
    options.push({
      value: String(h),
      label: `${String(h).padStart(2, '0')}시 · ${branch}시(${BRANCH_HANJA[branch]}時, ${BRANCH_HOURS[branch]})`,
    })
  }
  return options
}

function parseDateInput(date) {
  if (date instanceof Date) return date
  if (typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
    const [y, m, d] = date.split('-').map(Number)
    return new Date(y, m - 1, d)
  }
  return new Date()
}

/**
 * 브리핑 생성.
 * @param {object} profile { nickname, gender, year, month, day, isLunar, isLeapMonth, hour (null|0..23), pushTime }
 * @param {Date|string} [date] 기준 날짜(기본: 오늘)
 */
export function buildBriefing(profile, date) {
  /* 1) 원국 — 앱 엔진(analyze) 그대로 */
  const analyzed = analyze({
    name: profile.nickname || '',
    year: Number(profile.year),
    month: Number(profile.month),
    day: Number(profile.day),
    isLunar: Boolean(profile.isLunar),
    isLeapMonth: Boolean(profile.isLunar && profile.isLeapMonth),
    hour: profile.hour === null || profile.hour === undefined || profile.hour === '' ? null : Number(profile.hour),
    minute: 0,
    gender: profile.gender === 'female' ? 'female' : 'male',
  })
  if (!analyzed.ok) {
    throw new Error(analyzed.message || '생년월일을 다시 확인해 주세요.')
  }
  const res = analyzed.result
  const dayPillar = res.pillars.find((p) => p.label === '일주')
  return computeBriefing({
    dayMaster: res.dayMaster,
    yongsin: res.yongsin,
    strengthLevel: res.strength.level,
    strengthScore: res.strength.score,
    natalBranches: res.pillars.map((p) => p.branchKo).filter(Boolean),
    dayBranch: dayPillar?.branchKo ?? '',
    hourUnknown: res.hourUnknown,
    pillars: res.pillars,
    dominantTenGod: res.dominantTenGod,
  }, profile, date)
}

/**
 * 서버(dispatch)용 — 생년월일 원본 없이 브라우저가 보낸 파생값(chart)만으로 오늘의 브리핑을 만듭니다.
 * chart: { dayStem, dayElement, level, yongsin[], natalBranches[], dayBranch, hourUnknown }
 */
export function buildBriefingFromChart(chart, profile, date) {
  const c = chart && typeof chart === 'object' ? chart : {}
  const dayStem = typeof c.dayStem === 'string' ? c.dayStem : ''
  const dayElement = typeof c.dayElement === 'string' ? c.dayElement : ''
  if (!(dayStem in STEM_HANJA) || !(dayElement in ELEMENT_INFO)) {
    throw new Error('invalid_chart')
  }
  const yongsin = (Array.isArray(c.yongsin) ? c.yongsin : [])
    .filter((el) => typeof el === 'string' && el in ELEMENT_INFO)
    .slice(0, 2)
  if (!yongsin.length) throw new Error('invalid_chart')
  const natalBranches = (Array.isArray(c.natalBranches) ? c.natalBranches : [])
    .filter((b) => typeof b === 'string' && b in BRANCH_HOURS)
    .slice(0, 4)
  const dayBranch = typeof c.dayBranch === 'string' && c.dayBranch in BRANCH_HOURS ? c.dayBranch : ''
  return computeBriefing({
    dayMaster: { stem: dayStem, element: dayElement, hanja: STEM_HANJA[dayStem] ?? '' },
    yongsin,
    strengthLevel: c.level === '신강' ? '신강' : '신약',
    strengthScore: null,
    natalBranches,
    dayBranch,
    hourUnknown: Boolean(c.hourUnknown),
    pillars: [],
    dominantTenGod: null,
  }, profile && typeof profile === 'object' ? profile : {}, date)
}

/**
 * 브리핑에 담을 파생값(chart)만 추려 내보냅니다 — 생년월일 원본은 빠집니다.
 * 프런트가 POST /api/morning?action=subscribe 로 보내는 값과 같은 모양.
 */
export function chartOf(briefing) {
  const my = briefing.my
  return {
    dayStem: my.dayStem,
    dayElement: my.dayElement,
    level: my.strengthLevel,
    yongsin: my.yongsin.slice(0, 2),
    natalBranches: my.natalBranches.slice(0, 4),
    dayBranch: my.dayBranch || '',
    hourUnknown: Boolean(my.hourUnknown),
  }
}

function computeBriefing(core, profile, date) {
  const target = parseDateInput(date)
  const day = target.getDate()
  const month = target.getMonth() + 1
  const year = target.getFullYear()
  const dm = core.dayMaster

  /* 2) 오늘의 일진 — 만세력 계산 + 일간과의 십신 */
  const pillar = calculateFourPillars({ year, month, day, hour: 12, minute: 0 })
  const todayStem = pillar.day.heavenlyStem
  const todayBranch = pillar.day.earthlyBranch
  const stemTenGod = tenGodOf(dm.stem, todayStem)
  const branchTenGod = branchTenGodOf(dm.stem, todayBranch)
  const todayStemEl = stemElement(todayStem)
  const todayBranchEl = branchElement(todayBranch)
  const todayHanja = `${STEM_HANJA[todayStem] ?? ''}${BRANCH_HANJA[todayBranch] ?? ''}`

  /* 3) 원국 지지와 오늘 지지의 관계 (충·합·해) */
  const natalBranches = core.natalBranches
  const dayBranch = core.dayBranch
  const relations = { clash: [], harmony: [], harm: [], same: [] }
  for (const natal of natalBranches) {
    if (CLASH[todayBranch] === natal) relations.clash.push(natal)
    if (HARMONY[todayBranch] === natal) relations.harmony.push(natal)
    if (HARM[todayBranch] === natal) relations.harm.push(natal)
    if (natal === todayBranch) relations.same.push(natal)
  }
  const clashDay = relations.clash.includes(dayBranch)
  const clashOther = relations.clash.length > 0 && !clashDay
  const harmonyDay = relations.harmony.includes(dayBranch)
  const harmonyOther = relations.harmony.length > 0 && !harmonyDay
  const harmAny = relations.harm.length > 0

  /* 4) 용신·오행 받침 */
  const yong = core.yongsin
  const yong0 = yong[0]
  const yong1 = yong[1] ?? yong[0]
  const { support, drain } = splitElements(dm.element)
  const favorable = core.strengthLevel === '신강' ? drain : support
  const unfavorable = core.strengthLevel === '신강' ? support : drain
  const rankOf = (el) => {
    if (el === yong0) return 2
    if (el === yong1) return 1.5
    if (favorable.includes(el)) return 1
    if (unfavorable.includes(el)) return -1
    return 0
  }
  const stemRank = rankOf(todayStemEl)
  const branchRank = rankOf(todayBranchEl)

  /* 5) 오늘의 기운 점수 (30~96) — 규칙 합산, 확률·난수 없음 */
  let score = 60
  score += Math.round(stemRank * 6)
  score += Math.round(branchRank * 5)
  if (harmonyDay) score += 8
  else if (harmonyOther) score += 4
  if (clashDay) score -= 10
  else if (clashOther) score -= 4
  if (harmAny) score -= 4
  score += GOOD_TEN_GODS.includes(stemTenGod) ? 3 : CARE_TEN_GODS.includes(stemTenGod) ? -3 : 0
  score += GOOD_TEN_GODS.includes(branchTenGod) ? 2 : CARE_TEN_GODS.includes(branchTenGod) ? -2 : 0
  score = clamp(score, 30, 96)
  const grade = gradeOf(score)

  /* 6) 문장 조합 */
  const tg = TEN_GOD_TEXT[stemTenGod] ?? TEN_GOD_TEXT.비견
  const luckyEl = ELEMENT_INFO[yong0]
  const badEl =
    [todayStemEl, todayBranchEl].find((el) => unfavorable.includes(el)) ?? unfavorable[0]
  const badInfo = ELEMENT_INFO[badEl]
  const luckyHourBranch = luckyEl.hourBranch
  const luckyHour = {
    ...luckyHourOf(yong),
    cheer: cheerText(luckyHourOf(yong), profile.nickname || ''),
  }

  // ✅ 오늘 꼭 해라
  let meet = tg.meet
  if (harmonyDay) {
    meet += ` 오늘 ${todayBranch}가 일지와 육합이니, 미뤄 둔 연락을 먼저 보내 보세요.`
  } else if (harmonyOther) {
    meet += ` 원국과 합이 맞는 날이라, 아는 사람을 통한 소개도 잘 풀려요.`
  }
  const doList = [
    { icon: '🤝', label: '만남', text: meet },
    { icon: '🧭', label: '방향·일', text: `${luckyEl.dir}(${luckyEl.hanja}) 방향 · ${tg.work}` },
    {
      icon: '✨',
      label: '행동',
      text: `${luckyEl.color} 소품을 하나 곁들이고, ${luckyEl.hourShort} 사이에 가장 중요한 일을 배치하세요.`,
    },
  ]

  // ⚠️ 오늘 조심해라
  let care = tg.care
  if (branchTenGod !== stemTenGod && BRANCH_TG_HINT[branchTenGod]) {
    care += ` ${BRANCH_TG_HINT[branchTenGod]}`
  }
  let avoidPlace = `${badInfo.dir}(${badInfo.hanja}) 방향 — ${josa(badInfo.avoidPlace, '은/는')} 오늘 기운과 부딪혀요.`
  if (clashDay) {
    avoidPlace += ` 오늘 ${todayBranch}가 일지 ${dayBranch}와 충이니 먼 이동·새 약속은 한 템포 늦추세요.`
  } else if (clashOther) {
    avoidPlace += ` 원국 ${relations.clash.join('·')}와 충이니 무리한 이동은 피하세요.`
  } else if (harmAny) {
    avoidPlace += ` 전달할 말은 한 번 더 다듬어 보내세요.`
  }
  const timeRange = BRANCH_HOURS[todayBranch]
  let timeCare
  if (grade.key === 'care') {
    timeCare = '오늘 기운이 가장 무거운 때예요. 계약·결정·언쟁은 이 시간을 비켜 가세요.'
  } else if (grade.key === 'calm') {
    timeCare = '기운이 한껏 오르는 때이니, 급한 결정·감정적인 응답만 미루세요.'
  } else {
    timeCare = '기운이 가장 환한 때예요. 중요한 통화·약속은 이 사이에 걸어도 좋아요.'
  }
  if (clashDay) {
    const cb = CLASH[todayBranch]
    timeCare += ` 특히 ${cb}시(${BRANCH_HOURS[cb]})에는 이동을 겹치지 마세요.`
  }
  const avoidList = [
    { icon: '💬', label: '언행', text: care },
    { icon: '📍', label: '장소·방향', text: avoidPlace },
    { icon: '🕐', label: '주의 시간대', text: `${todayBranch}시(${BRANCH_HANJA[todayBranch]}時, ${timeRange}) — ${timeCare}` },
  ]

  // 🧭 오늘의 행운 포인트
  const lucky = {
    direction: {
      label: '길방위', value: `${luckyEl.dir} ${luckyEl.hanja}`,
      sub: `용신 ${yong0}(${ELEM_HANJA[yong0]})의 방위`,
    },
    color: {
      label: '추천 색', value: luckyEl.color,
      sub: `${ELEM_HANJA[yong0]} 기운을 보태는 색`,
    },
    time: {
      label: '행운 시간', value: luckyEl.hourShort,
      sub: `${luckyHourBranch}시(${BRANCH_HANJA[luckyHourBranch]}時) 무렵`,
    },
    number: {
      label: '행운 숫자', value: luckyEl.number,
      sub: `${ELEM_HANJA[yong0]} 수리`,
    },
  }

  const dateLabel = formatKoreanDate(year, month, day)
  return {
    dateISO: `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
    dateLabel,
    today: {
      ganji: `${todayStem}${todayBranch}`,
      hanja: todayHanja,
      ganjiLabel: `${todayStem}${todayBranch}일(${todayHanja}日)`,
      stem: todayStem,
      branch: todayBranch,
      stemHanja: STEM_HANJA[todayStem] ?? '',
      branchHanja: BRANCH_HANJA[todayBranch] ?? '',
      animal: BRANCH_ANIMAL[todayBranch] ?? '',
      stemElement: todayStemEl,
      branchElement: todayBranchEl,
      stemTenGod,
      stemTenGodHanja: TEN_GOD_HANJA[stemTenGod] ?? '',
      branchTenGod,
      branchTenGodHanja: TEN_GOD_HANJA[branchTenGod] ?? '',
      relations: {
        clash: relations.clash,
        harmony: relations.harmony,
        harm: relations.harm,
        same: relations.same,
        clashDay,
        harmonyDay,
      },
    },
    my: {
      dayMaster: `${dm.stem}${dm.element}(${dm.hanja}${ELEM_HANJA[dm.element]})`,
      dayStem: dm.stem,
      dayStemHanja: dm.hanja,
      dayElement: dm.element,
      strengthScore: core.strengthScore,
      strengthLevel: core.strengthLevel,
      yongsin: yong,
      yongsinLabel: `${yong.join('·')}(${yong.map((e) => ELEM_HANJA[e]).join('·')})`,
      pillars: core.pillars.filter((p) => p.stemKo).map((p) => `${p.stemKo}${p.branchKo}`),
      natalBranches,
      dayBranch,
      hourUnknown: core.hourUnknown,
      dominantTenGod: core.dominantTenGod,
    },
    score,
    grade,
    headline: tg.headline,
    pushLine: tg.pushLine,
    headlineTag: tg.tag,
    doList,
    avoidList,
    lucky,
    luckyHour,
    supportLine: (() => {
      const goodNames = [
        stemRank > 0 ? `${todayStem}${todayStemEl}` : null,
        branchRank > 0 ? `${todayBranch}${todayBranchEl}` : null,
      ].filter(Boolean)
      const badNames = [
        stemRank < 0 ? `${todayStem}${todayStemEl}` : null,
        branchRank < 0 ? `${todayBranch}${todayBranchEl}` : null,
      ].filter(Boolean)
      if (goodNames.length && badNames.length) {
        return `오늘은 ${goodNames.join('·')} 기운이 용신 ${yong0}(${ELEM_HANJA[yong0]})을 받쳐 주고, ${badNames.join('·')} 기운은 조금 무겁게 느껴질 수 있어요.`
      }
      if (goodNames.length) {
        return `오늘 ${todayStem}${todayBranch} — ${goodNames.join('·')} 기운이 용신 ${yong0}(${ELEM_HANJA[yong0]})을 든든히 받쳐 주는 날이에요.`
      }
      if (badNames.length) {
        return `오늘 ${todayStem}${todayBranch} — ${badNames.join('·')} 기운이 내 편과 부딪혀요. 무리보다 페이스 조절이 좋아요.`
      }
      return `오늘 ${todayStem}${todayBranch}의 ${todayStemEl}·${todayBranchEl} 기운이 무난하게 흐르는 날이에요.`
    })(),
    pushTime: profile.pushTime || DEFAULT_PUSH_TIME,
  }
}

/**
 * 푸시 알림 문구 (브라우저 미리보기·실제 Web Push payload 공용).
 * Chrome 온디바이스 스팸 탐지에 걸리지 않도록 이모지·느낌표·과장·명령형 없이
 * 날짜·일진과 오늘의 흐름만 담백하게 안내합니다.
 */
export function pushPayload(briefing) {
  const line = briefing.pushLine ?? (TEN_GOD_TEXT[briefing.today.stemTenGod] ?? TEN_GOD_TEXT.비견).pushLine
  return {
    title: `지음당 · ${briefing.dateLabel.replace(/^\d{4}년 /, '')} 아침 브리핑`,
    body: `오늘은 ${briefing.today.ganjiLabel}입니다. ${line}`,
    sub: `${briefing.today.ganjiLabel} · ${briefing.today.stemTenGod} 날 · 기운 ${briefing.score}(${briefing.grade.label})`,
    url: './',
    tag: `jieumdang-morning-${briefing.dateISO}`,
  }
}

/** 길시(용신 오행의 시진) 안내 푸시 문구 — 슬롯 도달 시 발송, 브라우저 미리보기 공용 */
export function cheerPayload(briefing) {
  const lh = briefing.luckyHour
  return {
    title: `지음당 · 오늘 ${lh.start}~${lh.end} ${lh.branch}시 안내`,
    body: lh.cheer,
    sub: `${briefing.today.ganjiLabel} · ${lh.label} ${lh.range}`,
    time: lh.start,
    url: './',
    tag: `jieumdang-lucky-${briefing.dateISO}`,
  }
}
