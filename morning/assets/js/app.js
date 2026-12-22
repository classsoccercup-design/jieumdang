/**
 * 지음당 사주 아침 브리핑 — 화면 스크립트 (바닐라 JS, 의존성 0)
 *
 *  - 초기 설정(생년월일시·알림 시간) → localStorage 저장 → 오늘의 브리핑 렌더
 *  - 알림 테스트 미리보기 배너 · 홈 화면 추가(PWA) · 설정 수정
 *  - 사주 계산은 briefing.js → saju-engine.js(앱 엔진 그대로)를 거칩니다.
 */
import {
  buildBriefing,
  chartOf,
  pushPayload,
  cheerPayload,
  hourOptions,
  PUSH_TIMES,
  DEFAULT_PUSH_TIME,
  STORAGE_KEY,
} from './briefing.js'
import {
  buildBriefingSpeech,
  buildLuckySpeech,
  createVoiceController,
  normalizeVoiceGender,
  voiceGenderInfo,
} from './voice.js'

const PUSH_RECORD_KEY = 'jieumdang_morning_push_v1'
const PUSH_API = '/api/morning'

const $ = (sel, root = document) => root.querySelector(sel)
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel))

const el = {
  setup: $('#view-setup'),
  briefing: $('#view-briefing'),
  form: $('#setup-form'),
  nickname: $('#f-nickname'),
  year: $('#f-year'),
  month: $('#f-month'),
  day: $('#f-day'),
  hour: $('#f-hour'),
  leap: $('#f-leap'),
  leapRow: $('#l-leap'),
  timeChips: $('#time-chips'),
  timeCustom: $('#f-time-custom'),
  formError: $('#form-error'),
  btnSubmitLabel: $('#btn-submit-label'),
  btnEditCancel: $('#btn-edit-cancel'),

  topbarWho: $('#topbar-who'),
  btnSettings: $('#btn-settings'),

  heroDate: $('#hero-date'),
  heroGrade: $('#hero-grade'),
  heroHanja: $('#hero-hanja'),
  heroIljin: $('#hero-iljin'),
  heroTgStem: $('#hero-tg-stem'),
  heroTgBranch: $('#hero-tg-branch'),
  heroHeadline: $('#hero-headline'),
  heroSupport: $('#hero-support'),
  heroDm: $('#hero-dm'),
  heroYong: $('#hero-yong'),
  heroScore: $('#hero-score'),

  doList: $('#do-list'),
  avoidList: $('#avoid-list'),
  luckyGrid: $('#lucky-grid'),

  notifyTime: $('#notify-time'),
  notifyToggle: $('#notify-toggle'),
  notifyState: $('#notify-state'),
  notifyNote: $('#notify-note'),
  btnPushTest: $('#btn-push-test'),
  luckyRow: $('#lucky-row'),
  luckyTime: $('#lucky-time'),
  luckySub: $('#lucky-sub'),
  luckyVoiceHint: $('#lucky-voice-hint'),
  luckyToggle: $('#lucky-toggle'),
  luckyState: $('#lucky-state'),
  btnLuckyTest: $('#btn-lucky-test'),
  btnInstall: $('#btn-install'),

  pushBanner: $('#push-banner'),
  pushTitle: $('#push-banner-title'),
  pushBody: $('#push-banner-body'),
  pushSub: $('#push-banner-sub'),
  pushTime: $('#push-banner-time'),
  pushWhen: $('#push-banner-when'),

  // 🎙 음성 안내 (Web Speech API)
  voiceBar: $('#voice-bar'),
  btnVoiceBriefing: $('#btn-voice-briefing'),
  voiceBriefingIco: $('#voice-briefing-ico'),
  voiceBriefingLabel: $('#voice-briefing-label'),
  voiceBriefingEq: $('#voice-briefing-eq'),
  voiceBriefingTime: $('#voice-briefing-time'),
  voiceProgressBar: $('#voice-progress-bar'),
  voiceGenderInputs: $$('input[name="voiceGender"]'),
  setupVoiceInputs: $$('input[name="setupVoiceGender"]'),
  btnVoiceLucky: $('#btn-voice-lucky'),
  voiceAutoplay: $('#voice-autoplay'),
  voiceAutoplayTitle: $('#voice-autoplay-title'),
  voiceAutoplayDesc: $('#voice-autoplay-desc'),
  btnVoiceAutoplay: $('#btn-voice-autoplay'),
  btnVoiceAutoplayClose: $('#btn-voice-autoplay-close'),

  sheet: $('#sheet-install'),
  btnInstallPrompt: $('#btn-install-prompt'),
  toast: $('#toast'),
}

const state = {
  profile: null,
  briefing: null,
  editing: false,
  deferredPrompt: null,
  bannerTimer: null,
  toastTimer: null,
  push: {
    busy: false,
    vapidKey: null,
    lastError: null,
  },
  voice: null,
  pendingAutoplay: null,
}

/* ---------------------------------------------------------------- 실서버 Web Push 구독 */
function loadPushRecord() {
  try {
    const raw = localStorage.getItem(PUSH_RECORD_KEY)
    if (!raw) return null
    const rec = JSON.parse(raw)
    return rec && typeof rec.id === 'string' ? rec : null
  } catch {
    return null
  }
}

function savePushRecord(rec) {
  try {
    if (rec && rec.id) localStorage.setItem(PUSH_RECORD_KEY, JSON.stringify(rec))
    else localStorage.removeItem(PUSH_RECORD_KEY)
  } catch {
    /* 저장 공간을 못 쓰는 브라우저는 이번 세션만 동작 */
  }
}

function pushSupported() {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  )
}

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
  const raw = atob(base64)
  const out = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i)
  return out
}

function withTimeout(promise, ms, fallback) {
  return Promise.race([
    promise,
    new Promise((resolve) => setTimeout(() => resolve(fallback), ms)),
  ])
}

async function apiMorning(action, body) {
  const res = await fetch(`${PUSH_API}?action=${encodeURIComponent(action)}`, body
    ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
    : { method: 'GET' })
  let data = null
  try {
    data = await res.json()
  } catch {
    data = null
  }
  if (!res.ok || !data || data.ok === false) {
    const err = new Error((data && data.error) || `http_${res.status}`)
    err.status = res.status
    err.data = data
    throw err
  }
  return data
}

async function getVapidKey() {
  if (state.push.vapidKey) return state.push.vapidKey
  const data = await apiMorning('config')
  if (!data.vapidPublicKey) throw new Error('vapid_not_configured')
  state.push.vapidKey = data.vapidPublicKey
  return state.push.vapidKey
}

async function ensureServiceWorker() {
  if (!('serviceWorker' in navigator)) throw new Error('unsupported')
  let reg = await navigator.serviceWorker.getRegistration('./')
  if (!reg) {
    try {
      await navigator.serviceWorker.register('./sw.js', { scope: './' })
    } catch {
      /* 이미 등록돼 있으면 ready 로 받는다 */
    }
    reg = await withTimeout(navigator.serviceWorker.ready, 8000, null)
  }
  if (!reg || !reg.active) {
    reg = await withTimeout(navigator.serviceWorker.ready, 8000, null)
  }
  if (!reg) throw new Error('sw_unavailable')
  return reg
}

function requestNotificationPermission() {
  return new Promise((resolve) => {
    try {
      let settled = false
      const done = (value) => {
        if (settled) return
        settled = true
        resolve(value)
      }
      const result = Notification.requestPermission((value) => done(value || Notification.permission))
      if (result && typeof result.then === 'function') result.then((value) => done(value)).catch(() => done('denied'))
      // 권한 창을 아무도 답하지 않으면 4초 뒤 포기하고 미리보기로 넘어간다.
      setTimeout(() => done(Notification.permission || 'default'), 4000)
    } catch {
      resolve('denied')
    }
  })
}

/** 알림 권한 + 서비스워커 + 브라우저 Push 구독 확보 */
async function ensureSubscribed() {
  if (!pushSupported()) return { ok: false, reason: 'unsupported' }
  if (Notification.permission === 'denied') return { ok: false, reason: 'denied' }
  if (Notification.permission === 'default') {
    const permission = await requestNotificationPermission()
    if (permission !== 'granted') return { ok: false, reason: permission === 'denied' ? 'denied' : 'dismissed' }
  }
  const reg = await ensureServiceWorker()
  const key = await getVapidKey()
  let sub = await reg.pushManager.getSubscription()
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(key),
    })
  }
  return { ok: true, registration: reg, subscription: sub }
}

/** 서버에 구독·설정 저장 (생년월일 원본이 아닌 파생값 chart 만 보냄) */
async function pushSubscribe(sub) {
  if (!state.profile || !state.briefing) throw new Error('no_profile')
  const rec = loadPushRecord()
  const json = typeof sub.toJSON === 'function' ? sub.toJSON() : sub
  const keys = (json && json.keys) || {}
  const payload = {
    nickname: state.profile.nickname || '',
    pushTime: state.profile.pushTime,
    pushEnabled: state.profile.pushEnabled !== false,
    luckyPushEnabled: state.profile.luckyPushEnabled !== false,
    chart: chartOf(state.briefing),
    subscription: {
      endpoint: json.endpoint,
      keys: { p256dh: keys.p256dh, auth: keys.auth },
    },
  }
  if (rec && rec.id) payload.id = rec.id
  const data = await apiMorning('subscribe', payload)
  savePushRecord({ id: data.id, endpoint: json.endpoint })
  state.push.lastError = null
  return data
}

/** 알림 켜기 — 권한 요청 → 브라우저 구독 → 서버 저장 */
async function enablePush() {
  if (state.push.busy) return { ok: false, reason: 'busy' }
  state.push.busy = true
  try {
    const ensured = await ensureSubscribed()
    if (!ensured.ok) {
      state.push.lastError = ensured.reason
      return ensured
    }
    const data = await pushSubscribe(ensured.subscription)
    return { ok: true, ...data }
  } catch (error) {
    state.push.lastError = error instanceof Error ? error.message : 'push_failed'
    return { ok: false, reason: state.push.lastError }
  } finally {
    state.push.busy = false
  }
}

/** 이미 구독 중이면 설정 변경(시간·토글·사주)만 서버에 동기화 */
async function syncPushIfSubscribed() {
  if (!pushSupported() || Notification.permission !== 'granted') return { ok: false, reason: 'not_subscribed' }
  const rec = loadPushRecord()
  if (!rec) return { ok: false, reason: 'not_subscribed' }
  try {
    const reg = await ensureServiceWorker()
    const sub = await reg.pushManager.getSubscription()
    if (!sub) {
      savePushRecord(null)
      return { ok: false, reason: 'not_subscribed' }
    }
    const data = await pushSubscribe(sub)
    return { ok: true, ...data }
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : 'sync_failed' }
  }
}

/** 알림 카드 안내 문구를 현재 구독 상태에 맞게 갱신 */
function syncNotifyNote() {
  if (!state.briefing) return
  const briefing = state.briefing
  const lh = briefing.luckyHour
  const rec = loadPushRecord()
  if (rec) {
    el.notifyNote.innerHTML = `알림이 켜져 있어요. 매일 <b>${briefing.pushTime}</b>에 아침 브리핑을, 오늘 길시 <b>${lh.short}(${lh.branch}시)</b>가 시작되는 <b>${lh.start}</b>에 길시 응원을 실제 푸시로 보내 드려요.`
  } else {
    el.notifyNote.innerHTML = `알림을 켜면 매일 <b>${briefing.pushTime}</b>에 오늘의 한 줄과 꼭 할 일을, 오늘의 행운 시간 <b>${lh.short}(${lh.branch}시)</b>가 시작될 때 길시 응원을 <b>실제 푸시</b>로 보내 드려요. 알림 권한을 허용해야 도착해요.`
  }
}

/* ---------------------------------------------------------------- 저장/불러오기 */
function loadProfile() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed.year !== 'number' || typeof parsed.month !== 'number' || typeof parsed.day !== 'number') {
      return null
    }
    return normalizeProfile(parsed)
  } catch {
    return null
  }
}

function normalizeProfile(p) {
  return {
    v: 1,
    nickname: typeof p.nickname === 'string' ? p.nickname.slice(0, 12) : '',
    gender: p.gender === 'female' ? 'female' : 'male',
    year: Number(p.year),
    month: Number(p.month),
    day: Number(p.day),
    isLunar: Boolean(p.isLunar),
    isLeapMonth: Boolean(p.isLunar && p.isLeapMonth),
    hour: p.hour === null || p.hour === undefined || p.hour === '' ? null : Number(p.hour),
    pushTime: /^\d{2}:\d{2}$/.test(p.pushTime || '') ? p.pushTime : DEFAULT_PUSH_TIME,
    pushEnabled: p.pushEnabled !== false,
    luckyPushEnabled: p.luckyPushEnabled !== false,
    voiceGender: p.voiceGender === 'male' ? 'male' : 'female',
  }
}

function saveProfile(profile) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(profile))
  } catch {
    /* 저장 공간을 못 쓰는 브라우저에서도 화면은 그대로 동작해요. */
  }
}

/* ---------------------------------------------------------------- 셋업 폼 채우기 */
function populateSelects() {
  const years = []
  for (let y = 2025; y >= 1930; y -= 1) years.push(y)
  el.year.replaceChildren(
    ...years.map((y) => {
      const o = document.createElement('option')
      o.value = String(y)
      o.textContent = `${y}년`
      return o
    }),
  )
  el.year.value = '1985'

  el.month.replaceChildren(
    ...Array.from({ length: 12 }, (_, i) => {
      const o = document.createElement('option')
      o.value = String(i + 1)
      o.textContent = `${i + 1}월`
      return o
    }),
  )
  el.month.value = '1'

  el.day.replaceChildren(
    ...Array.from({ length: 31 }, (_, i) => {
      const o = document.createElement('option')
      o.value = String(i + 1)
      o.textContent = `${i + 1}일`
      return o
    }),
  )
  el.day.value = '1'

  el.hour.replaceChildren(
    ...hourOptions().map((opt) => {
      const o = document.createElement('option')
      o.value = opt.value
      o.textContent = opt.label
      return o
    }),
  )
  el.hour.value = ''
}

function renderTimeChips(selected) {
  el.timeChips.replaceChildren(
    ...PUSH_TIMES.map((t) => {
      const label = document.createElement('label')
      label.className = 'chip'
      const input = document.createElement('input')
      input.type = 'radio'
      input.name = 'push'
      input.value = t
      if (t === selected) input.checked = true
      const span = document.createElement('span')
      span.textContent = t
      label.append(input, span)
      return label
    }),
  )
  const isPreset = PUSH_TIMES.includes(selected)
  el.timeCustom.value = selected || DEFAULT_PUSH_TIME
  el.timeCustom.classList.toggle('is-custom', !isPreset)
}

function fillForm(profile) {
  el.nickname.value = profile.nickname || ''
  const genderInput = el.form.querySelector(`input[name="gender"][value="${profile.gender}"]`)
  if (genderInput) genderInput.checked = true
  const calInput = el.form.querySelector(`input[name="calendar"][value="${profile.isLunar ? 'lunar' : 'solar'}"]`)
  if (calInput) calInput.checked = true
  el.year.value = String(profile.year)
  el.month.value = String(profile.month)
  el.day.value = String(profile.day)
  el.leap.checked = Boolean(profile.isLeapMonth)
  el.leapRow.hidden = !profile.isLunar
  el.hour.value = profile.hour === null ? '' : String(profile.hour)
  renderTimeChips(profile.pushTime)
  const setupVoice = el.form.querySelector(`input[name="setupVoiceGender"][value="${normalizeVoiceGender(profile.voiceGender)}"]`)
  if (setupVoice) setupVoice.checked = true
  hideError()
}

function resetForm() {
  el.form.reset()
  el.year.value = '1985'
  el.month.value = '1'
  el.day.value = '1'
  el.hour.value = ''
  el.leap.checked = false
  el.leapRow.hidden = true
  renderTimeChips(DEFAULT_PUSH_TIME)
  hideError()
}

function gatherForm() {
  const gender = el.form.querySelector('input[name="gender"]:checked')?.value === 'female' ? 'female' : 'male'
  const isLunar = el.form.querySelector('input[name="calendar"]:checked')?.value === 'lunar'
  const voiceGender = el.form.querySelector('input[name="setupVoiceGender"]:checked')?.value === 'male' ? 'male' : 'female'
  const checkedChip = el.timeChips.querySelector('input[name="push"]:checked')
  let pushTime = checkedChip ? checkedChip.value : el.timeCustom.value
  if (!/^\d{2}:\d{2}$/.test(pushTime || '')) pushTime = DEFAULT_PUSH_TIME
  const rawHour = el.hour.value
  return normalizeProfile({
    nickname: el.nickname.value.trim(),
    gender,
    year: Number(el.year.value),
    month: Number(el.month.value),
    day: Number(el.day.value),
    isLunar,
    isLeapMonth: isLunar && el.leap.checked,
    hour: rawHour === '' ? null : Number(rawHour),
    pushTime,
    pushEnabled: state.profile?.pushEnabled !== false,
    luckyPushEnabled: state.profile?.luckyPushEnabled !== false,
    voiceGender,
  })
}

function showError(message) {
  el.formError.textContent = message
  el.formError.hidden = false
}
function hideError() {
  el.formError.hidden = true
  el.formError.textContent = ''
}

/* ---------------------------------------------------------------- 화면 전환 */
function showSetupView() {
  el.setup.hidden = false
  el.briefing.hidden = true
  el.btnEditCancel.hidden = !state.profile
  el.btnSubmitLabel.textContent = state.editing ? '저장하고 브리핑 보기' : '내 아침 브리핑 만들기'
  if (state.voice) state.voice.stop()
  window.scrollTo(0, 0)
}

function showBriefingView() {
  el.setup.hidden = true
  el.briefing.hidden = false
  window.scrollTo(0, 0)
}

/* ---------------------------------------------------------------- 브리핑 렌더 */
function actItem(item) {
  const li = document.createElement('li')
  li.className = 'act'
  const pill = document.createElement('span')
  pill.className = 'act__pill'
  pill.textContent = `${item.icon} ${item.label}`
  const text = document.createElement('p')
  text.className = 'act__text'
  text.textContent = item.text
  li.append(pill, text)
  return li
}

function luckyItem(item) {
  const li = document.createElement('li')
  li.className = 'lucky'
  const label = document.createElement('span')
  label.className = 'lucky__label'
  label.textContent = item.label
  const value = document.createElement('strong')
  value.className = 'lucky__value'
  value.textContent = item.value
  const sub = document.createElement('span')
  sub.className = 'lucky__sub'
  sub.textContent = item.sub
  li.append(label, value, sub)
  return li
}

function renderBriefing(briefing) {
  state.briefing = briefing
  // 검증 스크립트·디버깅용 (화면에는 영향 없음)
  window.__MS_BRIEFING__ = briefing

  const t = briefing.today
  el.heroDate.textContent = briefing.dateLabel
  el.heroGrade.textContent = `기운 ${briefing.score} · ${briefing.grade.label}`
  el.heroHanja.textContent = t.hanja
  el.heroIljin.textContent = `${t.ganji}일 · ${t.branchHanja} ${t.animal}`
  el.heroTgStem.textContent = `${t.stemTenGod} ${t.stemTenGodHanja}`
  el.heroTgBranch.textContent = `${t.branchTenGod} ${t.branchTenGodHanja}`
  el.heroHeadline.textContent = briefing.headline
  el.heroSupport.textContent = briefing.supportLine
  el.heroDm.textContent = `${briefing.my.dayMaster} · ${briefing.my.strengthLevel}`
  el.heroYong.textContent = briefing.my.yongsinLabel
  el.heroScore.textContent = `${briefing.score} / 100`

  el.topbarWho.textContent = state.profile.nickname ? `${state.profile.nickname}님` : '오늘의 브리핑'

  el.doList.replaceChildren(...briefing.doList.map(actItem))
  el.avoidList.replaceChildren(...briefing.avoidList.map(actItem))
  el.luckyGrid.replaceChildren(...Object.values(briefing.lucky).map(luckyItem))

  el.notifyTime.textContent = briefing.pushTime
  el.pushTime.textContent = briefing.pushTime
  const pushOn = state.profile.pushEnabled !== false
  el.notifyToggle.checked = pushOn
  el.notifyState.textContent = pushOn ? '알림 켜짐' : '알림 꺼짐'

  // ✨ 오늘의 길시(운 좋은 시간) 응원 알림
  const lh = briefing.luckyHour
  el.luckyTime.textContent = lh.short
  renderLuckySub()
  const luckyOn = state.profile.luckyPushEnabled !== false
  el.luckyToggle.checked = luckyOn
  el.luckyState.textContent = luckyOn ? '길시 알림 켜짐' : '길시 알림 꺼짐'
  el.luckyRow.classList.toggle('is-off', !luckyOn)

  // 🎙 음성 안내 — 읽어 줄 문장 준비 + 목소리 칩 동기화
  if (state.voice) {
    state.voice.stop()
    state.voice.setGender(normalizeVoiceGender(state.profile?.voiceGender))
  }
  syncVoiceGenderUi()
  refreshVoiceTexts()
  syncNotifyNote()
}

/* ---------------------------------------------------------------- 토스트 · 알림 미리보기 */
function showToast(message) {
  el.toast.textContent = message
  el.toast.hidden = false
  clearTimeout(state.toastTimer)
  state.toastTimer = setTimeout(() => {
    el.toast.hidden = true
  }, 2600)
}

function hidePushBanner() {
  el.pushBanner.classList.remove('is-on')
  setTimeout(() => {
    if (!el.pushBanner.classList.contains('is-on')) el.pushBanner.hidden = true
  }, 460)
}

function showPushPreview(kind = 'morning') {
  const briefing = state.briefing
  if (!briefing) return
  const lucky = kind === 'lucky'
  const payload = lucky ? cheerPayload(briefing) : pushPayload(briefing)
  const lh = briefing.luckyHour
  el.pushBanner.classList.toggle('push-banner--lucky', lucky)
  el.pushTitle.textContent = lucky ? '✨ 오늘의 길시 응원 알림' : '오늘의 아침 브리핑'
  el.pushBody.textContent = payload.body
  el.pushSub.textContent = payload.sub
  el.pushTime.textContent = lucky ? payload.time : briefing.pushTime
  el.pushWhen.textContent = '지금 · 미리보기'
  el.pushBanner.hidden = false
  // 두 프레임 뒤에 켜야 hidden 해제 뒤 트랜지션이 살아 있어요.
  requestAnimationFrame(() => requestAnimationFrame(() => el.pushBanner.classList.add('is-on')))
  clearTimeout(state.bannerTimer)
  state.bannerTimer = setTimeout(hidePushBanner, 8000)

  if (lucky) {
    el.notifyNote.textContent = `미리보기 배너를 보여 드렸어요. 알림을 켜고 권한을 허용하면 오늘 ${lh.short}(${lh.branch}시)가 시작되는 ${lh.start}에 실제 길시 응원 알림이 도착해요.`
    el.btnLuckyTest.textContent = '✨ 다시 테스트'
  } else {
    el.notifyNote.textContent = `미리보기 배너를 보여 드렸어요. 알림을 켜고 권한을 허용하면 매일 ${briefing.pushTime}에 실제 아침 브리핑 알림이 도착해요.`
    el.btnPushTest.textContent = '🔔 다시 테스트'
  }
  try {
    if (navigator.vibrate) navigator.vibrate([25, 40, 25])
  } catch {
    /* 진동 없는 기기·브라우저 */
  }
}

/** 🔔 알림 테스트 · ✨ 길시 응원 테스트 — 구독돼 있으면 실제 Web Push, 아니면 미리보기 배너 */
async function handlePushTest(kind) {
  if (!state.briefing) return
  const lucky = kind === 'lucky'
  if (pushSupported() && Notification.permission !== 'denied') {
    const enabled = await enablePush()
    if (enabled.ok) {
      try {
        await apiMorning('test', { id: enabled.id, kind })
        const lh = state.briefing.luckyHour
        el.notifyNote.innerHTML = lucky
          ? `실제 <b>길시 응원</b> 푸시를 보냈어요 — 잠시 후 기기 알림으로 도착해요. (오늘 ${lh.short} · ${lh.branch}시 · ${lh.start})`
          : `실제 <b>아침 브리핑</b> 푸시를 보냈어요 — 잠시 후 기기 알림으로 도착해요. (매일 ${state.briefing.pushTime})`
        if (lucky) el.btnLuckyTest.textContent = '✨ 다시 테스트'
        else el.btnPushTest.textContent = '🔔 다시 테스트'
        showToast('실제 알림을 보냈어요 — 잠시 후 기기로 도착해요')
        return
      } catch (error) {
        if (error && error.status === 429) {
          showToast('테스트 알림은 1분에 한 번만 보낼 수 있어요')
        }
        // 발송 실패·만료는 미리보기 배너로 폴백
      }
    } else if (enabled.reason === 'denied') {
      showToast('알림 권한이 꺼져 있어 미리보기로 보여 드려요')
    }
  }
  showPushPreview(kind)
}

/* ---------------------------------------------------------------- 홈 화면 추가(PWA) */
function openInstallSheet() {
  el.sheet.hidden = false
  el.btnInstallPrompt.hidden = !state.deferredPrompt
  const closeBtn = el.sheet.querySelector('[data-close].btn')
  if (closeBtn) closeBtn.focus({ preventScroll: true })
}

function closeInstallSheet() {
  el.sheet.hidden = true
}

async function triggerInstall() {
  if (!state.deferredPrompt) return
  const promptEvent = state.deferredPrompt
  state.deferredPrompt = null
  try {
    promptEvent.prompt()
    const choice = await promptEvent.userChoice
    showToast(choice?.outcome === 'accepted' ? '홈 화면에 추가하는 중이에요' : '언제든 [홈 화면에 추가]로 다시 설치할 수 있어요')
  } catch {
    showToast('브라우저 메뉴에서 [홈 화면에 추가]를 선택해 주세요')
  }
  closeInstallSheet()
}

/* ---------------------------------------------------------------- 음성 안내 (Web Speech API · 0원 TTS) */
function fmtTime(seconds) {
  const total = Math.max(0, Math.floor(seconds || 0))
  const m = Math.floor(total / 60)
  const r = total % 60
  return `${m}:${String(r).padStart(2, '0')}`
}

function currentVoiceInfo() {
  return voiceGenderInfo(state.profile?.voiceGender)
}

function renderLuckySub() {
  const lh = state.briefing?.luckyHour
  if (!lh) return
  el.luckySub.textContent = `${lh.label} · ${lh.range}`
  const info = currentVoiceInfo()
  el.luckyVoiceHint.textContent = `${info.emoji} ${info.label}`
}

function syncVoiceGenderUi() {
  const gender = normalizeVoiceGender(state.profile?.voiceGender)
  el.voiceGenderInputs.forEach((input) => {
    input.checked = input.value === gender
  })
  el.setupVoiceInputs.forEach((input) => {
    input.checked = input.value === gender
  })
}

function voiceTextFor(kind) {
  if (!state.briefing) return ''
  return kind === 'lucky'
    ? buildLuckySpeech(state.briefing)
    : buildBriefingSpeech(state.briefing, state.profile?.nickname || '')
}

function refreshVoiceTexts() {
  if (!state.briefing) return
  // 검증 스크립트·디버깅용 (화면에는 영향 없음)
  window.__MS_VOICE_TEXTS__ = {
    morning: voiceTextFor('morning'),
    lucky: voiceTextFor('lucky'),
  }
}

function renderVoice(snapshot) {
  window.__MS_VOICE__ = snapshot
  const playing = snapshot.status === 'playing'
  const kind = snapshot.kind
  const briefPlaying = playing && kind === 'morning'
  const luckyPlaying = playing && kind === 'lucky'
  const root = document.documentElement
  if (playing) {
    root.dataset.voiceState = 'playing'
    root.dataset.voiceKind = kind || ''
  } else {
    root.dataset.voiceState = 'idle'
    delete root.dataset.voiceKind
  }
  el.voiceBar.dataset.state = playing ? 'playing' : 'idle'
  el.voiceBar.dataset.kind = playing ? kind || '' : ''

  el.btnVoiceBriefing.classList.toggle('is-playing', briefPlaying)
  el.btnVoiceBriefing.setAttribute('aria-pressed', briefPlaying ? 'true' : 'false')
  el.voiceBriefingIco.textContent = briefPlaying ? '⏹' : '🔊'
  el.voiceBriefingLabel.textContent = briefPlaying ? '멈추기' : '오늘 브리핑 듣기'
  el.voiceBriefingEq.hidden = !briefPlaying
  el.voiceBriefingTime.hidden = !briefPlaying
  if (briefPlaying) {
    el.voiceBriefingTime.textContent = `${fmtTime(snapshot.elapsed)} / ${fmtTime(snapshot.duration)}`
  }

  el.btnVoiceLucky.classList.toggle('is-playing', luckyPlaying)
  el.btnVoiceLucky.setAttribute('aria-pressed', luckyPlaying ? 'true' : 'false')
  el.btnVoiceLucky.textContent = luckyPlaying ? `⏹ 멈추기 · ${fmtTime(snapshot.elapsed)}` : '🔊 길시 음성 듣기'

  el.voiceProgressBar.style.width = `${playing ? Math.max(0, Math.min(100, Math.round(snapshot.progress * 100))) : 0}%`
}

function startVoice(kind, opts = {}) {
  if (!state.voice || !state.briefing || !state.profile) return false
  const gender = normalizeVoiceGender(state.profile.voiceGender)
  return state.voice.start(kind, voiceTextFor(kind), gender, opts)
}

function toggleVoice(kind) {
  if (!state.voice || !state.briefing || !state.profile) return
  const current = state.voice.getState()
  if (current.status === 'playing' && current.kind === kind) {
    state.voice.stop()
    return
  }
  startVoice(kind)
}

function hideAutoplayBanner() {
  el.voiceAutoplay.hidden = true
}

function showAutoplayBanner(kind) {
  state.pendingAutoplay = kind
  el.voiceAutoplayTitle.textContent = kind === 'lucky' ? '✨ 길시 응원 음성이 준비됐어요' : '🔊 오늘의 브리핑 음성이 준비됐어요'
  el.voiceAutoplayDesc.textContent = kind === 'lucky' ? '탭 한 번으로 길시 응원을 들어 보세요' : '탭 한 번으로 오늘 브리핑을 들어 보세요'
  el.voiceAutoplay.hidden = false
}

function tryAutoplay() {
  const kind = state.pendingAutoplay
  if (!kind || !state.briefing || !state.profile) return
  state.pendingAutoplay = null
  hideAutoplayBanner()
  startVoice(kind, { autoplay: true })
}

function startPendingFromBanner() {
  const kind = state.pendingAutoplay
  state.pendingAutoplay = null
  hideAutoplayBanner()
  if (kind) startVoice(kind)
}

/* ---------------------------------------------------------------- 이벤트 연결 */
function bindEvents() {
  // 양력 · 음력 전환 → 윤달 체크 표시
  el.form.addEventListener('change', (event) => {
    const target = event.target
    if (target.name === 'calendar') {
      el.leapRow.hidden = target.value !== 'lunar'
      if (target.value !== 'lunar') el.leap.checked = false
    }
    if (target.name === 'push') {
      el.timeCustom.value = target.value
      el.timeCustom.classList.remove('is-custom')
    }
  })

  const onCustomTime = () => {
    el.timeChips.querySelectorAll('input[name="push"]').forEach((input) => {
      input.checked = false
    })
    el.timeCustom.classList.add('is-custom')
  }
  el.timeCustom.addEventListener('input', onCustomTime)
  el.timeCustom.addEventListener('change', onCustomTime)

  el.form.addEventListener('submit', (event) => {
    event.preventDefault()
    hideError()
    const profile = gatherForm()
    let briefing
    try {
      briefing = buildBriefing(profile)
    } catch (error) {
      showError(error instanceof Error && error.message ? error.message : '생년월일을 다시 확인해 주세요.')
      return
    }
    const wasEditing = state.editing
    state.profile = profile
    state.editing = false
    saveProfile(profile)
    renderBriefing(briefing)
    showBriefingView()
    if (wasEditing) showToast('저장했어요 — 오늘 브리핑을 다시 만들었어요')
    // 이미 푸시 구독 중이면 바뀐 시간·사주 파생값을 서버에 동기화
    if (loadPushRecord()) syncPushIfSubscribed().catch(() => {})
    if (state.pendingAutoplay) setTimeout(tryAutoplay, 350)
  })

  el.btnEditCancel.addEventListener('click', () => {
    if (!state.profile) return
    state.editing = false
    showBriefingView()
  })

  el.btnSettings.addEventListener('click', () => {
    if (!state.profile) return
    state.editing = true
    fillForm(state.profile)
    showSetupView()
  })

  el.btnPushTest.addEventListener('click', () => { handlePushTest('morning') })
  el.btnLuckyTest.addEventListener('click', () => { handlePushTest('lucky') })

  // 🎙 음성 안내
  el.btnVoiceBriefing.addEventListener('click', () => toggleVoice('morning'))
  el.btnVoiceLucky.addEventListener('click', () => toggleVoice('lucky'))
  el.voiceGenderInputs.forEach((input) => {
    input.addEventListener('change', () => {
      if (!input.checked || !state.profile) return
      const gender = normalizeVoiceGender(input.value)
      if (state.profile.voiceGender === gender) return
      state.profile.voiceGender = gender
      saveProfile(state.profile)
      syncVoiceGenderUi()
      renderLuckySub()
      if (state.voice) state.voice.setGender(gender)
      const info = voiceGenderInfo(gender)
      showToast(`${info.emoji} ${info.label}로 바꿨어요`)
    })
  })
  el.btnVoiceAutoplay.addEventListener('click', startPendingFromBanner)
  el.btnVoiceAutoplayClose.addEventListener('click', () => {
    state.pendingAutoplay = null
    hideAutoplayBanner()
  })

  el.notifyToggle.addEventListener('change', async () => {
    const on = el.notifyToggle.checked
    if (state.profile) {
      state.profile.pushEnabled = on
      saveProfile(state.profile)
    }
    el.notifyState.textContent = on ? '알림 켜짐' : '알림 꺼짐'
    if (on) {
      showToast(`매일 ${state.briefing?.pushTime ?? DEFAULT_PUSH_TIME} 알림을 준비하는 중…`)
      const result = await enablePush()
      if (result.ok) {
        syncNotifyNote()
        showToast(`매일 ${state.briefing?.pushTime ?? DEFAULT_PUSH_TIME} 아침 알림을 켰어요`)
      } else if (result.reason === 'denied') {
        showToast('알림 권한이 꺼져 있어요 — 브라우저 설정에서 알림을 허용해 주세요')
      } else if (result.reason === 'unsupported') {
        showToast('이 브라우저는 푸시 알림을 지원하지 않아요 — 미리보기로 보여 드려요')
      } else {
        showToast('알림 등록에 실패했어요 — 잠시 후 다시 시도해 주세요')
      }
    } else {
      showToast('아침 알림을 껐어요')
      if (loadPushRecord()) await syncPushIfSubscribed()
      syncNotifyNote()
    }
  })

  el.luckyToggle.addEventListener('change', async () => {
    const on = el.luckyToggle.checked
    if (state.profile) {
      state.profile.luckyPushEnabled = on
      saveProfile(state.profile)
    }
    el.luckyState.textContent = on ? '길시 알림 켜짐' : '길시 알림 꺼짐'
    el.luckyRow.classList.toggle('is-off', !on)
    const lh = state.briefing?.luckyHour
    if (on) {
      const result = await enablePush()
      if (result.ok) {
        syncNotifyNote()
        showToast(`오늘 ${lh?.short ?? ''}(${lh?.branch ?? '신'}시) 길시에 응원 알림을 보내 드려요`)
      } else if (result.reason === 'denied') {
        showToast('알림 권한이 꺼져 있어요 — 브라우저 설정에서 알림을 허용해 주세요')
      } else if (result.reason === 'unsupported') {
        showToast('이 브라우저는 푸시 알림을 지원하지 않아요 — 미리보기로 보여 드려요')
      } else {
        showToast('길시 알림 등록에 실패했어요 — 잠시 후 다시 시도해 주세요')
      }
    } else {
      showToast('길시 응원 알림을 껐어요')
      if (loadPushRecord()) await syncPushIfSubscribed()
      syncNotifyNote()
    }
  })

  el.btnInstall.addEventListener('click', openInstallSheet)
  el.btnInstallPrompt.addEventListener('click', triggerInstall)
  $$('[data-close]', el.sheet).forEach((node) => node.addEventListener('click', closeInstallSheet))
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !el.sheet.hidden) closeInstallSheet()
  })

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault()
    state.deferredPrompt = event
  })
  window.addEventListener('appinstalled', () => {
    state.deferredPrompt = null
    closeInstallSheet()
    showToast('홈 화면에 추가했어요')
  })
}

/* ---------------------------------------------------------------- 서비스 워커 (PWA) */
function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      /* 로컬 파일(file://) 등 서비스 워커를 못 쓰는 환경은 조용히 넘어가요. */
    })
  })
}

/* ---------------------------------------------------------------- 시작 */
function boot() {
  populateSelects()
  renderTimeChips(DEFAULT_PUSH_TIME)
  state.voice = createVoiceController({ onChange: renderVoice, onBlocked: showAutoplayBanner })
  renderVoice(state.voice.getState())
  window.__MS_VOICE_API__ = {
    start: (kind = 'morning', opts = {}) => startVoice(kind, opts),
    stop: () => state.voice.stop(),
    toggle: toggleVoice,
    getState: () => state.voice.getState(),
  }
  bindEvents()
  registerServiceWorker()

  // 푸시 알림 클릭 진입 시나리오: ?autoplay=morning | ?autoplay=lucky
  const auto = new URLSearchParams(location.search).get('autoplay')
  if (auto === 'morning' || auto === 'lucky') state.pendingAutoplay = auto

  const saved = loadProfile()
  if (saved) {
    try {
      const briefing = buildBriefing(saved)
      state.profile = saved
      renderBriefing(briefing)
      showBriefingView()
      if (state.pendingAutoplay) setTimeout(tryAutoplay, 400)
      return
    } catch {
      /* 저장된 생년월일이 잘못됐으면 셋업부터 다시. */
    }
  }
  showSetupView()
}

boot()
