/**
 * 지음당 사주 아침 브리핑 — 음성 안내 (Web Speech API · 0원 TTS)
 *
 *  - 브라우저 내장 `window.speechSynthesis`만으로 한국어 음성을 재생합니다(외부 API·비용 0원).
 *  - 목소리 성별(`voiceGender`: 'female' | 'male')에 따라 기기 한국어 음성을 우선 매칭하고
 *    (여성: SunHi·Yuna·유나 계열 / 남성: InJoon·Hyunsu·현수 계열),
 *    한 개뿐이거나 매칭이 없으면 pitch/rate(여성 1.08 / 남성 0.86)로 차이를 냅니다.
 *  - 헤드리스·무음 환경처럼 한국어 음성이 0개이거나 엔진이 반응하지 않으면
 *    같은 상태 기계(재생→진행률→완료)로 **시뮬레이션 재생**을 돌려 진행 표시가 안전하게 동작합니다.
 *  - `?autoplay=morning|lucky` 진입 시 바로 재생을 시도하고, 브라우저가 자동 재생을 막으면
 *    앱이 원터치 재생 배너를 띄울 수 있도록 `onBlocked(kind)`를 부릅니다.
 */

export const DEFAULT_VOICE_GENDER = 'female'

export const VOICE_GENDER_INFO = {
  female: { key: 'female', emoji: '👩', label: '여자 목소리', short: '여성', pitch: 1.08, rate: 1.0 },
  male: { key: 'male', emoji: '👨', label: '남자 목소리', short: '남성', pitch: 0.86, rate: 0.97 },
}

/** 기기 한국어 음성 이름 힌트 (Edge: SunHi·Yuna·InJoon·Hyunsu / Chrome: Google 한국의 / macOS: Yuna 등) */
const FEMALE_VOICE_RE = /(sunhi|yuna|heami|sora|seoyeon|jiwoo|jimin|\bfemale\b|\bwoman\b|\bgirl\b|유나|선희|선히|희미|여성)/i
const MALE_VOICE_RE = /(injoon|hyunsu|minho|seunghoon|gook|\bmale\b|\bman\b|\bboy\b|인준|현수|민호|남성)/i

export function normalizeVoiceGender(value) {
  return value === 'male' ? 'male' : 'female'
}

export function voiceGenderInfo(value) {
  return VOICE_GENDER_INFO[normalizeVoiceGender(value)]
}

function getSynth() {
  try {
    return typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : null
  } catch {
    return null
  }
}

/** 기기에 설치된 한국어(ko-KR·ko) 음성 목록 */
export function getKoreanVoices() {
  const synth = getSynth()
  if (!synth || typeof synth.getVoices !== 'function') return []
  try {
    return synth.getVoices().filter((voice) => /^ko([-_]|$)/i.test(voice.lang || ''))
  } catch {
    return []
  }
}

/**
 * 성별에 맞는 한국어 음성 고르기.
 * 이름 힌트가 맞으면 우선, 반대 성별 힌트는 감점, 힌트가 없으면 ko-KR 음성을 그대로 쓰고 pitch/rate로 구분.
 */
export function pickKoreanVoice(gender) {
  const info = voiceGenderInfo(gender)
  const korean = getKoreanVoices()
  const want = info.key === 'male' ? MALE_VOICE_RE : FEMALE_VOICE_RE
  const avoid = info.key === 'male' ? FEMALE_VOICE_RE : MALE_VOICE_RE
  const ranked = korean
    .map((voice, index) => {
      const name = `${voice.name || ''} ${voice.voiceURI || ''}`
      let score = 0
      if (want.test(name)) score += 100
      if (avoid.test(name)) score -= 80
      if (/^ko[-_]KR$/i.test(voice.lang || '')) score += 20
      if (/natural|premium|enhanced/i.test(name)) score += 5
      return { voice, score, index }
    })
    .sort((a, b) => b.score - a.score || a.index - b.index)
  const best = ranked[0]
  const matched = !best ? 'none' : best.score >= 100 ? 'gender' : best.score < 0 ? 'fallback' : 'korean'
  return {
    voice: best ? best.voice : null,
    name: best ? best.voice.name : '',
    matched,
    koreanCount: korean.length,
    pitch: info.pitch,
    rate: info.rate,
  }
}

/* ---------------------------------------------------------------- 읽어 줄 문장 */

const HANJA_RE = /[\u3400-\u9fff]+/g
const ORDINALS = ['첫째', '둘째', '셋째', '넷째', '다섯째']

/**
 * 화면용 문장을 TTS가 자연스럽게 읽도록 다듬기.
 *  - 한자 병기(西·金·申時 등)와 괄호는 빼고, 가운뎃점(·)은 쉼표로, 물결(~)은 '시에서'로 읽습니다.
 *    예) '서쪽(西) 방향' → '서쪽 방향', '오후 3~5시' → '오후 3시에서 5시', '흰색·금빛' → '흰색, 금빛'
 */
export function speechify(text) {
  return String(text || '')
    .replace(HANJA_RE, '')
    .replace(/\(\s*,\s*/g, '(')
    .replace(/,\s*\)/g, ')')
    .replace(/\(\s*\)/g, ' ')
    .replace(/\((\d{1,2}):(\d{2})\s*~\s*(\d{1,2}):(\d{2})\)/g, (_, h1, m1, h2, m2) => {
      const a = m1 === '00' ? `${Number(h1)}시` : `${Number(h1)}시 ${Number(m1)}분`
      const b = m2 === '00' ? `${Number(h2)}시` : `${Number(h2)}시 ${Number(m2)}분`
      return `, ${a}에서 ${b}`
    })
    .replace(/(\d{1,2}):(\d{2})\s*~\s*(\d{1,2}):(\d{2})/g, (_, h1, m1, h2, m2) => {
      const a = m1 === '00' ? `${Number(h1)}시` : `${Number(h1)}시 ${Number(m1)}분`
      const b = m2 === '00' ? `${Number(h2)}시` : `${Number(h2)}시 ${Number(m2)}분`
      return `${a}에서 ${b}`
    })
    .replace(/\((\d+)\s*~\s*(\d+)시\)/g, ', $1시에서 $2시')
    .replace(/\((\d+)\s*~\s*(\d+)\)/g, ', $1에서 $2')
    .replace(/\((\d+)\s*~\s*(\d+)시/g, '$1시에서 $2시')
    .replace(/(\d+)\s*~\s*(\d+)시/g, '$1시에서 $2시')
    .replace(/(\d+)\s*~\s*(\d+)/g, '$1에서 $2')
    .replace(/~/g, '에서 ')
    .replace(/\(([^)]+)\)/g, ', $1')
    .replace(/\s*·\s*/g, ', ')
    .replace(/\s*[—–]\s*/g, ', ')
    .replace(/[✨🔊👩👨🤝🧭]/gu, ' ')
    .replace(/\s+([,.!?])/g, '$1')
    .replace(/,\s*,/g, ',')
    .replace(/\s+/g, ' ')
    .trim()
}

/** 오늘의 브리핑 낭독문 — 날짜·일진·한 줄 헤드라인·오늘 꼭 해라·오늘 조심해라·행운 포인트 */
export function buildBriefingSpeech(briefing, nickname) {
  if (!briefing) return ''
  const t = briefing.today || {}
  const name = (nickname || '').trim()
  const open = name ? `${name}님, ` : ''
  const line = (item, i) => {
    const label = speechify(item.label || '')
    const body = speechify(item.text || '')
    const ord = ORDINALS[i] || ''
    return [ord, label ? `${label}.` : '', body].filter(Boolean).join(' ').trim()
  }
  const lucky = briefing.lucky || {}
  const luckyBits = []
  if (lucky.direction) luckyBits.push(`길방위는 ${speechify(lucky.direction.value)}`)
  if (lucky.color) luckyBits.push(`추천 색은 ${speechify(lucky.color.value)}`)
  if (lucky.time) luckyBits.push(`행운 시간은 ${speechify(lucky.time.value)}`)
  if (lucky.number) luckyBits.push(`행운 숫자는 ${speechify(lucky.number.value).replace(/,\s*/, '와 ')}`)

  const parts = [
    `${open}${briefing.dateLabel || ''} 오늘의 아침 브리핑이에요.`,
    `오늘은 ${t.ganji || ''}일, ${t.stemTenGod || ''} 날이에요. 오늘의 기운은 ${briefing.score}점, ${briefing.grade?.label || ''}이에요.`,
    speechify(briefing.headline || ''),
    '오늘 꼭 해라.',
    ...(briefing.doList || []).map(line),
    '오늘 조심해라.',
    ...(briefing.avoidList || []).map(line),
    '오늘의 행운 포인트.',
    luckyBits.length ? `${luckyBits.join('. ')}.` : '',
    '오늘 하루도 좋은 기운으로 보내세요.',
  ]
  return parts.map((s) => String(s || '').trim()).filter(Boolean).join(' ')
}

/** 길시 응원 알림 낭독문 */
export function buildLuckySpeech(briefing) {
  if (!briefing) return ''
  const lh = briefing.luckyHour || {}
  const cheer = speechify(lh.cheer || '')
  const when = [speechify(lh.label || ''), speechify(lh.short || '')].filter(Boolean).join(', ')
  const tail = when ? `오늘 길시는 ${when}예요.` : ''
  return [cheer, tail].filter(Boolean).join(' ').trim()
}

/* ---------------------------------------------------------------- 재생 상태 기계 */

/** 예상 낭독 시간(초) — 한국어 TTS 평균 약 5.4자/초, 4~180초로 제한 */
export function estimateSeconds(text) {
  const chars = String(text || '').length
  return Math.max(4, Math.min(180, Math.round(chars / 5.4)))
}

function splitChunks(text) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim()
  if (!clean) return []
  const raw = clean.match(/[^.!?]+[.!?]+(\s|$)|[^.!?]+$/g) || [clean]
  const out = []
  for (const piece of raw) {
    const sentence = piece.trim()
    if (!sentence) continue
    if (sentence.length <= 140) {
      out.push(sentence)
      continue
    }
    // 긴 문장은 Chrome 의 긴 발화(약 15초) 끊김을 피하도록 공백 기준으로 나눕니다.
    let buf = ''
    for (const word of sentence.split(' ')) {
      if (buf && (buf + ' ' + word).length > 120) {
        out.push(buf)
        buf = word
      } else {
        buf = buf ? `${buf} ${word}` : word
      }
    }
    if (buf) out.push(buf)
  }
  return out.length ? out : [clean]
}

const nowMs = () => (typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now())

/**
 * 음성 재생 컨트롤러.
 * @param {{ onChange?: (snapshot: object) => void, onBlocked?: (kind: string) => void }} [options]
 */
export function createVoiceController(options = {}) {
  const { onChange = () => {}, onBlocked = () => {} } = options
  const synth = getSynth()
  const Utter = typeof window !== 'undefined' && typeof window.SpeechSynthesisUtterance === 'function' ? window.SpeechSynthesisUtterance : null

  const snapshot = {
    status: 'idle', // idle | playing
    kind: null, // morning | lucky
    gender: DEFAULT_VOICE_GENDER,
    mode: 'idle', // real | simulated | idle
    voiceName: '',
    voiceMatched: 'none',
    koreanVoices: 0,
    pitch: VOICE_GENDER_INFO.female.pitch,
    rate: VOICE_GENDER_INFO.female.rate,
    progress: 0,
    elapsed: 0,
    duration: 0,
    chars: 0,
    autoplay: false,
  }

  let runId = 0
  let timer = null
  let startedAt = 0
  let estimated = 0
  let currentText = ''
  let currentKind = null
  let boundaryProgress = 0
  let watchdog = null

  const emit = () => onChange({ ...snapshot })

  function clearTimers() {
    if (timer) {
      clearInterval(timer)
      timer = null
    }
    if (watchdog) {
      clearTimeout(watchdog)
      watchdog = null
    }
  }

  function hardStop() {
    runId += 1
    clearTimers()
    try {
      if (synth && typeof synth.cancel === 'function') synth.cancel()
    } catch {
      /* speechSynthesis.cancel 이 없는 환경 */
    }
  }

  function resetIdle() {
    snapshot.status = 'idle'
    snapshot.kind = null
    snapshot.mode = 'idle'
    snapshot.progress = 0
    snapshot.elapsed = 0
    snapshot.duration = 0
    snapshot.chars = 0
    snapshot.autoplay = false
    emit()
  }

  function finish() {
    hardStop()
    resetIdle()
  }

  function startClock(simulated) {
    if (timer) {
      clearInterval(timer)
      timer = null
    }
    startedAt = nowMs()
    boundaryProgress = 0
    const tick = () => {
      const elapsed = (nowMs() - startedAt) / 1000
      const duration = Math.max(1, estimated)
      const clockProgress = Math.min(elapsed / duration, simulated ? 1 : 0.99)
      snapshot.elapsed = Math.min(elapsed, duration)
      snapshot.progress = Math.max(clockProgress, simulated ? 0 : Math.min(boundaryProgress, 0.99))
      emit()
      if (simulated && elapsed >= duration) finish()
    }
    timer = setInterval(tick, 180)
    tick()
  }

  function start(kind, text, gender, opts = {}) {
    const autoplay = Boolean(opts.autoplay)
    hardStop()
    const run = runId
    const clean = String(text || '').trim()
    if (!clean) return false

    currentKind = kind
    currentText = clean
    const nextGender = normalizeVoiceGender(gender)
    const info = voiceGenderInfo(nextGender)
    const pick = pickKoreanVoice(nextGender)
    const chunks = splitChunks(clean)
    const offsets = []
    let acc = 0
    chunks.forEach((chunk) => {
      offsets.push(acc)
      acc += chunk.length + 1
    })
    const chars = clean.length
    estimated = estimateSeconds(clean)

    snapshot.status = 'playing'
    snapshot.kind = kind
    snapshot.gender = nextGender
    snapshot.voiceName = pick.name
    snapshot.voiceMatched = pick.matched
    snapshot.koreanVoices = pick.koreanCount
    snapshot.pitch = info.pitch
    snapshot.rate = info.rate
    snapshot.elapsed = 0
    snapshot.duration = estimated
    snapshot.progress = 0
    snapshot.chars = chars
    snapshot.autoplay = autoplay

    const canSpeak = Boolean(synth && Utter && pick.koreanCount > 0 && chunks.length > 0)
    if (!canSpeak) {
      // 한국어 음성이 없는 기기·헤드리스: 상태 기계를 시뮬레이션으로 돌려 진행 표시
      snapshot.mode = 'simulated'
      emit()
      startClock(true)
      return true
    }

    snapshot.mode = 'real'
    emit()

    let started = false
    watchdog = setTimeout(() => {
      watchdog = null
      if (run !== runId || started || snapshot.status !== 'playing') return
      // 엔진이 말을 시작하지 못함 — 자동 재생이면 차단으로 보고 원터치 배너 요청, 아니면 시뮬레이션으로 전환
      if (autoplay) {
        hardStop()
        resetIdle()
        onBlocked(kind)
      } else {
        try {
          synth.cancel()
        } catch {
          /* noop */
        }
        snapshot.mode = 'simulated'
        startClock(true)
      }
    }, autoplay ? 1400 : 1600)

    const speakChunk = (index) => {
      if (run !== runId) return
      if (index >= chunks.length) {
        finish()
        return
      }
      let utter
      try {
        utter = new Utter(chunks[index])
      } catch {
        clearTimers()
        snapshot.mode = 'simulated'
        startClock(true)
        return
      }
      utter.lang = 'ko-KR'
      utter.pitch = info.pitch
      utter.rate = info.rate
      utter.volume = 1
      if (pick.voice) utter.voice = pick.voice
      utter.onstart = () => {
        if (run !== runId) return
        if (!started) {
          started = true
          clearTimeout(watchdog)
          watchdog = null
          startClock(false)
        }
      }
      utter.onboundary = (event) => {
        if (run !== runId) return
        const charIndex = event && typeof event.charIndex === 'number' ? event.charIndex : 0
        boundaryProgress = Math.min((offsets[index] + charIndex) / Math.max(1, chars), 0.99)
      }
      utter.onend = () => {
        if (run !== runId) return
        speakChunk(index + 1)
      }
      utter.onerror = (event) => {
        if (run !== runId) return
        const reason = event && event.error
        if (reason === 'interrupted' || reason === 'canceled') return
        clearTimers()
        if (!started) {
          if (autoplay) {
            hardStop()
            resetIdle()
            onBlocked(kind)
          } else {
            snapshot.mode = 'simulated'
            startClock(true)
          }
        } else {
          finish()
        }
      }
      try {
        synth.speak(utter)
      } catch {
        clearTimers()
        if (!started) {
          if (autoplay) {
            hardStop()
            resetIdle()
            onBlocked(kind)
          } else {
            snapshot.mode = 'simulated'
            startClock(true)
          }
        } else {
          finish()
        }
      }
    }

    speakChunk(0)
    return true
  }

  function stop() {
    hardStop()
    resetIdle()
  }

  function toggle(kind, text, gender) {
    if (snapshot.status === 'playing' && snapshot.kind === kind) {
      stop()
      return false
    }
    start(kind, text, gender)
    return true
  }

  function setGender(gender) {
    const next = normalizeVoiceGender(gender)
    snapshot.gender = next
    if (snapshot.status === 'playing' && currentText) {
      // 재생 중이면 새 목소리로 이어서 다시 읽기 (사용자 조작이므로 자동 재생 제한 없음)
      start(currentKind, currentText, next, { autoplay: false })
    } else {
      const info = voiceGenderInfo(next)
      snapshot.pitch = info.pitch
      snapshot.rate = info.rate
      emit()
    }
  }

  // 일부 브라우저는 voiceschanged 이후에야 음성 목록을 채웁니다.
  try {
    if (synth && typeof synth.addEventListener === 'function') {
      synth.addEventListener('voiceschanged', () => {
        if (snapshot.status === 'idle') emit()
      })
    } else if (synth && 'onvoiceschanged' in synth) {
      synth.onvoiceschanged = () => {
        if (snapshot.status === 'idle') emit()
      }
    }
  } catch {
    /* 음성 목록 이벤트를 못 붙이는 환경 */
  }

  return {
    start,
    stop,
    toggle,
    setGender,
    getState: () => ({ ...snapshot }),
    getText: () => currentText,
    getKind: () => currentKind,
    isSupported: Boolean(synth),
  }
}
