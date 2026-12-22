/**
 * 지음당 사주 아침 브리핑 — Web Push 백엔드 (Vercel Serverless Function 단일 파일)
 * 경로: `api/morning.js` → https://jieumdang.vercel.app/api/morning?action=...
 *
 * Vercel Hobby 함수 수 제한을 아끼려고 config·subscribe·unsubscribe·test·dispatch 를
 * 한 파일에서 `action` 으로 분기합니다. 기존 /api/order.js·/api/chat.js 는 건드리지 않습니다.
 *
 * 저장: 기존 지음당 Upstash Redis (REST, SDK 없이 fetch) — `ms:` prefix
 *   ms:sub:{id}                 Hash   nickname, pushTime, enabled, luckyEnabled, luckyBranch, luckyStart, tz,
 *                                      chart(JSON 파생값 — 생년월일 원본 없음), endpoint, p256dh, auth, createdAt, lastSentAt
 *   ms:endpoint:{sha256(endpoint)[0..16]}  String  {id}   (endpoint 중복 방지·해지)
 *   ms:due                      ZSET   {id}:morning / {id}:lucky → 다음 발송 epoch(ms)
 *   ms:sent:{id}:{kind}:{YYYY-MM-DD}  String(2일)  중복 발송 방지
 *   ms:retry:{id}:{kind}:{YYYY-MM-DD} String(1일)  일시 오류(429/5xx) 재시도 횟수
 *   ms:testlock:{id}            String(60초)  테스트 발송 1분 1회
 *   ms:rl:sub:{ip}              String(60초)  subscribe IP당 20회/분
 *
 * 필요한 환경 변수 (Vercel 프로젝트 jieumdang → Settings → Environment Variables):
 *   UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN  (기존 채팅 서버와 같은 값)
 *   VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY               (web-push generateVAPIDKeys)
 *   VAPID_SUBJECT                                      (mailto:jieumdang@gmail.com)
 *   MORNING_CRON_SECRET                                (dispatch 호출용 Bearer 토큰)
 *
 * API 요약:
 *   GET  ?action=config                              → { ok, vapidPublicKey }
 *   POST ?action=subscribe   { id?, nickname, pushTime, pushEnabled, luckyPushEnabled, chart, subscription:{endpoint, keys:{p256dh, auth}} }
 *   POST ?action=unsubscribe { id } 또는 { endpoint }
 *   POST ?action=test        { id, kind: "morning"|"lucky" }
 *   GET  ?action=dispatch    Authorization: Bearer ${MORNING_CRON_SECRET}
 */
'use strict';

const crypto = require('crypto');
const webpush = require('web-push');

const PREFIX = 'ms:';
const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const WINDOW_MS = 15 * 60 * 1000; // 도래 시각로부터 ±15분 안에만 실제 발송
const TTL_SENT = 2 * 24 * 60 * 60;
const TTL_RETRY = 24 * 60 * 60;
const RETRY_DELAY_MS = 5 * 60 * 1000;
const MAX_RETRY = 3;
const DUE_LIMIT = 200;
const MAX_BODY = 24 * 1024;
const ID_RE = /^[A-Za-z0-9_-]{12,24}$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const ENDPOINT_RE = /^https:\/\/[^\s]{10,2048}$/;
const KEY_RE = /^[A-Za-z0-9_\-+=/]{8,200}$/;
const STEMS = new Set(['갑', '을', '병', '정', '무', '기', '경', '신', '임', '계']);
const ELEMENTS = new Set(['목', '화', '토', '금', '수']);
const BRANCHES = new Set(['자', '축', '인', '묘', '진', '사', '오', '미', '신', '유', '술', '해']);
const ALLOWED_ORIGINS = [
  'https://jieumdang.vercel.app',
  'https://jieumdang.kr',
  'https://www.jieumdang.kr',
];
const PRIVATE_HOST_RE = /^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.|\[?::1\]?$)/i;

let briefingLib = null;
function loadBriefing() {
  if (!briefingLib) briefingLib = import('../lib/morning/briefing.mjs');
  return briefingLib;
}

/* ------------------------------------------------------------------ 설정 */
function env(name, fallback) {
  const v = process.env[name];
  return typeof v === 'string' && v.trim() ? v.trim() : fallback;
}
function config() {
  return {
    upstashUrl: env('UPSTASH_REDIS_REST_URL', '').replace(/\/+$/, ''),
    upstashToken: env('UPSTASH_REDIS_REST_TOKEN', ''),
    vapidPublicKey: env('VAPID_PUBLIC_KEY', ''),
    vapidPrivateKey: env('VAPID_PRIVATE_KEY', ''),
    vapidSubject: env('VAPID_SUBJECT', 'mailto:jieumdang@gmail.com'),
    cronSecret: env('MORNING_CRON_SECRET', ''),
  };
}

/* ---------------------------------------------------------------- Redis REST */
async function redis(cfg, commands) {
  if (!cfg.upstashUrl || !cfg.upstashToken) throw new Error('db_not_configured');
  const res = await fetch(cfg.upstashUrl + '/pipeline', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + cfg.upstashToken,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(commands),
  });
  if (!res.ok) throw new Error('db_http_' + res.status);
  const rows = await res.json();
  if (!Array.isArray(rows)) throw new Error('db_bad_response');
  return rows.map((row) => {
    if (row && row.error) throw new Error('db_error:' + row.error);
    return row ? row.result : null;
  });
}

/* ------------------------------------------------------------------ 유틸 */
function pad2(n) { return String(n).padStart(2, '0'); }
function kstParts(ms) {
  const d = new Date(ms + KST_OFFSET_MS);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + 1;
  const day = d.getUTCDate();
  const hh = d.getUTCHours();
  const mm = d.getUTCMinutes();
  return { y, m, d: day, hh, mm, iso: `${y}-${pad2(m)}-${pad2(day)}`, hhmm: `${pad2(hh)}:${pad2(mm)}` };
}
/** KST 벽시계 'YYYY-MM-DD' + 'HH:MM' → UTC epoch(ms) */
function kstEpoch(dateISO, timeHM) {
  const [y, m, d] = dateISO.split('-').map(Number);
  const [hh, mm] = timeHM.split(':').map(Number);
  return Date.UTC(y, m - 1, d, hh, mm) - KST_OFFSET_MS;
}
/** 오늘(KST) timeHM 이 아직 안 지났으면 오늘, 지났으면 내일의 epoch */
function nextSlotEpoch(timeHM, now) {
  if (typeof timeHM !== 'string' || !TIME_RE.test(timeHM)) return null;
  const t = kstEpoch(kstParts(now).iso, timeHM);
  return t > now ? t : t + 24 * 60 * 60 * 1000;
}
function endpointKey(endpoint) {
  const hash = crypto.createHash('sha256').update(endpoint).digest('hex').slice(0, 16);
  return PREFIX + 'endpoint:' + hash;
}
function safeEqual(a, b) {
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}
function hashToObject(flat) {
  const out = {};
  if (!Array.isArray(flat)) return out;
  for (let i = 0; i + 1 < flat.length; i += 2) out[flat[i]] = flat[i + 1];
  return out;
}
function isPrivateEndpoint(endpoint) {
  try {
    const u = new URL(endpoint);
    if (u.protocol !== 'https:') return true;
    return PRIVATE_HOST_RE.test(u.hostname);
  } catch {
    return true;
  }
}
function originAllowed(req) {
  const origin = req.headers && req.headers.origin;
  if (!origin) return true; // curl·cron·같은 출처 GET
  if (ALLOWED_ORIGINS.includes(origin)) return true;
  try {
    const host = new URL(origin).hostname;
    if (host === 'localhost' || host === '127.0.0.1') return true;
  } catch { /* 무시 */ }
  return false;
}
function setCors(req, res) {
  const origin = req.headers && req.headers.origin;
  if (origin && originAllowed(req)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  }
}
function send(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    if (req.body && typeof req.body === 'object') return resolve(req.body);
    if (typeof req.body === 'string' && req.body.length) {
      if (req.body.length > MAX_BODY) return reject(new Error('body_too_large'));
      try { return resolve(JSON.parse(req.body)); } catch { return reject(new Error('bad_json')); }
    }
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(new Error('body_too_large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolve({});
      try { resolve(JSON.parse(raw)); } catch { reject(new Error('bad_json')); }
    });
    req.on('error', (e) => reject(e));
  });
}
function clientIp(req) {
  const fwd = req.headers && (req.headers['x-forwarded-for'] || req.headers['x-real-ip']);
  if (typeof fwd === 'string' && fwd.trim()) return fwd.split(',')[0].trim().slice(0, 64);
  return (req.socket && req.socket.remoteAddress) || 'unknown';
}
function newId() {
  return crypto.randomBytes(12).toString('base64url');
}

/* ---------------------------------------------------------------- chart 검증 */
function sanitizeChart(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const dayStem = typeof raw.dayStem === 'string' ? raw.dayStem : '';
  const dayElement = typeof raw.dayElement === 'string' ? raw.dayElement : '';
  if (!STEMS.has(dayStem) || !ELEMENTS.has(dayElement)) return null;
  const yongsin = (Array.isArray(raw.yongsin) ? raw.yongsin : [])
    .filter((el) => typeof el === 'string' && ELEMENTS.has(el));
  if (!yongsin.length) return null;
  const natalBranches = (Array.isArray(raw.natalBranches) ? raw.natalBranches : [])
    .filter((b) => typeof b === 'string' && BRANCHES.has(b));
  if (!natalBranches.length) return null;
  const dayBranch = typeof raw.dayBranch === 'string' && BRANCHES.has(raw.dayBranch) ? raw.dayBranch : '';
  return {
    dayStem,
    dayElement,
    level: raw.level === '신강' ? '신강' : '신약',
    yongsin: yongsin.slice(0, 2),
    natalBranches: natalBranches.slice(0, 4),
    dayBranch,
    hourUnknown: Boolean(raw.hourUnknown),
  };
}

/* ---------------------------------------------------------------- Web Push */
function ensureVapid(cfg) {
  if (!cfg.vapidPublicKey || !cfg.vapidPrivateKey) throw new Error('vapid_not_configured');
  webpush.setVapidDetails(cfg.vapidSubject, cfg.vapidPublicKey, cfg.vapidPrivateKey);
}
function subscriptionOf(sub) {
  return {
    endpoint: sub.endpoint,
    keys: { p256dh: sub.p256dh, auth: sub.auth },
  };
}
function pushOptions(kind) {
  return {
    TTL: kind === 'lucky' ? 1800 : 3600,
    urgency: kind === 'lucky' ? 'normal' : 'high',
    timeout: 10000,
  };
}
/** 오늘(KST) 기준 실제 발송 payload — 브라우저 미리보기와 같은 briefing.js 함수 */
async function payloadFor(sub, kind, now) {
  const mod = await loadBriefing();
  const chart = JSON.parse(sub.chart || '{}');
  const today = kstParts(now).iso;
  const briefing = mod.buildBriefingFromChart(chart, { nickname: sub.nickname || '', pushTime: sub.pushTime || '07:00' }, today);
  const payload = kind === 'lucky' ? mod.cheerPayload(briefing) : mod.pushPayload(briefing);
  return { title: payload.title, body: payload.body, sub: payload.sub, time: payload.time, url: payload.url, tag: payload.tag };
}

/* ---------------------------------------------------------------- 구독 삭제 */
async function removeSubscription(cfg, id, sub) {
  const commands = [
    ['DEL', PREFIX + 'sub:' + id],
    ['ZREM', PREFIX + 'due', id + ':morning', id + ':lucky'],
    ['DEL', PREFIX + 'testlock:' + id],
  ];
  if (sub && sub.endpoint) commands.push(['DEL', endpointKey(sub.endpoint)]);
  await redis(cfg, commands);
}

/* ---------------------------------------------------------------- subscribe */
async function handleSubscribe(req, res, cfg) {
  if (req.method !== 'POST') return send(res, 405, { ok: false, error: 'method_not_allowed' });
  let body;
  try { body = await readBody(req); } catch (e) { return send(res, 400, { ok: false, error: e.message || 'bad_body' }); }

  const subInput = body.subscription;
  const endpoint = subInput && typeof subInput.endpoint === 'string' ? subInput.endpoint.trim() : '';
  const p256dh = subInput && subInput.keys && typeof subInput.keys.p256dh === 'string' ? subInput.keys.p256dh.trim() : '';
  const auth = subInput && subInput.keys && typeof subInput.keys.auth === 'string' ? subInput.keys.auth.trim() : '';
  if (!ENDPOINT_RE.test(endpoint) || isPrivateEndpoint(endpoint)) {
    return send(res, 400, { ok: false, error: 'invalid_endpoint' });
  }
  if (!KEY_RE.test(p256dh) || !KEY_RE.test(auth)) {
    return send(res, 400, { ok: false, error: 'invalid_keys' });
  }

  const chart = sanitizeChart(body.chart);
  if (!chart) return send(res, 400, { ok: false, error: 'invalid_chart' });

  const mod = await loadBriefing();
  const luckyHour = mod.luckyHourOf(chart.yongsin);

  const pushTime = typeof body.pushTime === 'string' && TIME_RE.test(body.pushTime) ? body.pushTime : '07:00';
  const nickname = typeof body.nickname === 'string' ? body.nickname.replace(/[\r\n\t]/g, ' ').trim().slice(0, 12) : '';
  const pushEnabled = body.pushEnabled !== false;
  const luckyEnabled = body.luckyPushEnabled !== false;

  // IP 속도 제한: 1분 20회
  const ipKey = PREFIX + 'rl:sub:' + clientIp(req);
  const [rlCount] = await redis(cfg, [
    ['INCR', ipKey],
    ['EXPIRE', ipKey, 60],
  ]);
  if (Number(rlCount) > 20) return send(res, 429, { ok: false, error: 'rate_limited' });

  // 기존 구독 찾기: endpoint 해시 → 기존 id, 또는 클라이언트가 가진 id
  const epKey = endpointKey(endpoint);
  const [endpointId, clientId] = await redis(cfg, [
    ['GET', epKey],
  ].concat(body.id && ID_RE.test(body.id) ? [['HGETALL', PREFIX + 'sub:' + body.id]] : []));
  const existingById = body.id && ID_RE.test(body.id) ? hashToObject(clientId) : {};

  let id = null;
  let prev = {};
  if (existingById && existingById.endpoint) {
    id = body.id;
    prev = existingById;
  } else if (typeof endpointId === 'string' && ID_RE.test(endpointId)) {
    const [flat] = await redis(cfg, [['HGETALL', PREFIX + 'sub:' + endpointId]]);
    id = endpointId;
    prev = hashToObject(flat);
  } else {
    id = newId();
  }

  const now = Date.now();
  const createdAt = prev.createdAt || new Date(now).toISOString();
  const fields = [
    'nickname', nickname,
    'pushTime', pushTime,
    'enabled', pushEnabled ? '1' : '0',
    'luckyEnabled', luckyEnabled ? '1' : '0',
    'luckyBranch', luckyHour.branch,
    'luckyStart', luckyHour.start,
    'tz', 'Asia/Seoul',
    'chart', JSON.stringify(chart),
    'endpoint', endpoint,
    'p256dh', p256dh,
    'auth', auth,
    'createdAt', createdAt,
    'updatedAt', new Date(now).toISOString(),
  ];
  // lastSentAt 이 있으면 보존
  if (prev.lastSentAt) fields.push('lastSentAt', prev.lastSentAt);

  const subKey = PREFIX + 'sub:' + id;
  const dueKey = PREFIX + 'due';
  const commands = [
    ['HSET', subKey].concat(fields),
    ['SET', epKey, id],
  ];
  // endpoint 가 바뀐 기존 id 라면 옛 endpoint 키 정리
  if (prev.endpoint && prev.endpoint !== endpoint) commands.push(['DEL', endpointKey(prev.endpoint)]);

  const nextMorning = pushEnabled ? nextSlotEpoch(pushTime, now) : null;
  const nextLucky = luckyEnabled ? nextSlotEpoch(luckyHour.start, now) : null;
  commands.push(pushEnabled && nextMorning ? ['ZADD', dueKey, nextMorning, id + ':morning'] : ['ZREM', dueKey, id + ':morning']);
  commands.push(luckyEnabled && nextLucky ? ['ZADD', dueKey, nextLucky, id + ':lucky'] : ['ZREM', dueKey, id + ':lucky']);

  await redis(cfg, commands);

  return send(res, 200, {
    ok: true,
    id,
    slots: {
      morning: pushEnabled ? pushTime : null,
      lucky: luckyEnabled ? luckyHour.start : null,
    },
    next: {
      morning: pushEnabled && nextMorning ? new Date(nextMorning).toISOString() : null,
      lucky: luckyEnabled && nextLucky ? new Date(nextLucky).toISOString() : null,
    },
    lucky: { branch: luckyHour.branch, start: luckyHour.start, label: luckyHour.label },
  });
}

/* ---------------------------------------------------------------- unsubscribe */
async function handleUnsubscribe(req, res, cfg) {
  if (req.method !== 'POST') return send(res, 405, { ok: false, error: 'method_not_allowed' });
  let body;
  try { body = await readBody(req); } catch (e) { return send(res, 400, { ok: false, error: e.message || 'bad_body' }); }

  let id = typeof body.id === 'string' && ID_RE.test(body.id) ? body.id : null;
  const endpoint = typeof body.endpoint === 'string' ? body.endpoint.trim() : '';
  if (!id && endpoint) {
    const [found] = await redis(cfg, [['GET', endpointKey(endpoint)]]);
    if (typeof found === 'string' && ID_RE.test(found)) id = found;
  }
  if (!id && endpoint) {
    // endpoint 키가 없어도(이미 정리됐거나 기록 전) 성공으로 응답
    return send(res, 200, { ok: true, removed: false });
  }
  if (!id) return send(res, 400, { ok: false, error: 'missing_id_or_endpoint' });

  const [flat] = await redis(cfg, [['HGETALL', PREFIX + 'sub:' + id]]);
  const sub = hashToObject(flat);
  const existed = Boolean(sub && sub.endpoint);
  await removeSubscription(cfg, id, existed ? sub : (endpoint ? { endpoint } : null));
  return send(res, 200, { ok: true, removed: existed });
}

/* ---------------------------------------------------------------- test */
async function handleTest(req, res, cfg) {
  if (req.method !== 'POST') return send(res, 405, { ok: false, error: 'method_not_allowed' });
  let body;
  try { body = await readBody(req); } catch (e) { return send(res, 400, { ok: false, error: e.message || 'bad_body' }); }
  const id = typeof body.id === 'string' && ID_RE.test(body.id) ? body.id : '';
  if (!id) return send(res, 400, { ok: false, error: 'missing_id' });
  const kind = body.kind === 'lucky' ? 'lucky' : 'morning';

  const [flat] = await redis(cfg, [['HGETALL', PREFIX + 'sub:' + id]]);
  const sub = hashToObject(flat);
  if (!sub.endpoint) return send(res, 404, { ok: false, error: 'not_subscribed' });

  // 1분 1회
  const [lock] = await redis(cfg, [['SET', PREFIX + 'testlock:' + id, '1', 'NX', 'EX', 60]]);
  if (lock !== 'OK') return send(res, 429, { ok: false, error: 'rate_limited', retryAfter: 60 });

  try {
    ensureVapid(cfg);
    const now = Date.now();
    const payload = await payloadFor(sub, kind, now);
    await webpush.sendNotification(subscriptionOf(sub), JSON.stringify(payload), pushOptions(kind));
    return send(res, 200, { ok: true, sent: 1, kind, tag: payload.tag });
  } catch (err) {
    const statusCode = err && err.statusCode;
    if (statusCode === 404 || statusCode === 410) {
      await removeSubscription(cfg, id, sub);
      return send(res, 410, { ok: false, error: 'subscription_expired', pruned: true });
    }
    return send(res, 502, { ok: false, error: 'push_failed', statusCode: statusCode || null });
  }
}

/* ---------------------------------------------------------------- dispatch */
async function handleDispatch(req, res, cfg) {
  if (req.method !== 'GET' && req.method !== 'POST') return send(res, 405, { ok: false, error: 'method_not_allowed' });
  if (!cfg.cronSecret) return send(res, 500, { ok: false, error: 'cron_secret_not_configured' });
  const header = (req.headers && req.headers.authorization) || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token || !safeEqual(token, cfg.cronSecret)) {
    return send(res, 401, { ok: false, error: 'unauthorized' });
  }

  const now = Date.now();
  const today = kstParts(now).iso;
  const dueKey = PREFIX + 'due';
  const [dueFlat] = await redis(cfg, [['ZRANGEBYSCORE', dueKey, '-inf', now, 'WITHSCORES', 'LIMIT', 0, DUE_LIMIT]]);
  const entries = [];
  if (Array.isArray(dueFlat)) {
    for (let i = 0; i + 1 < dueFlat.length; i += 2) {
      const member = dueFlat[i];
      const score = Number(dueFlat[i + 1]);
      const cut = String(member).lastIndexOf(':');
      if (cut <= 0) continue;
      entries.push({ member, id: member.slice(0, cut), kind: member.slice(cut + 1), score });
    }
  }
  const summary = { ok: true, now: new Date(now).toISOString(), kst: kstParts(now).hhmm, due: entries.length, sent: 0, pruned: 0, skipped: 0, failed: 0 };

  if (!entries.length) return send(res, 200, summary);

  // 필요한 구독 해시와 중복 방지 키를 한 번에 읽는다
  const reads = [];
  for (const e of entries) {
    reads.push(['HGETALL', PREFIX + 'sub:' + e.id]);
    reads.push(['GET', PREFIX + 'sent:' + e.id + ':' + e.kind + ':' + today]);
  }
  const readRows = await redis(cfg, reads);

  let vapidReady = false;
  const deferred = []; // 처리 후 한 번에 반영할 Redis 명령

  for (let i = 0; i < entries.length; i += 1) {
    const e = entries[i];
    const sub = hashToObject(readRows[i * 2]);
    const alreadySent = readRows[i * 2 + 1];

    if (!sub.endpoint) {
      deferred.push(['ZREM', dueKey, e.member]);
      summary.skipped += 1;
      continue;
    }
    if (e.kind !== 'morning' && e.kind !== 'lucky') {
      deferred.push(['ZREM', dueKey, e.member]);
      summary.skipped += 1;
      continue;
    }
    const slotOn = e.kind === 'morning' ? sub.enabled === '1' : sub.luckyEnabled === '1';
    if (!slotOn) {
      deferred.push(['ZREM', dueKey, e.member]);
      summary.skipped += 1;
      continue;
    }

    const slotTime = e.kind === 'morning' ? sub.pushTime : sub.luckyStart;
    const nextEpoch = nextSlotEpoch(slotTime, now);

    // ±15분 윈도우: 도래 시각을 한참 지났으면(크론 지연 등) 지난 슬롯은 건너뛰고 다음 슬롯으로
    if (!(e.score <= now) || now - e.score > WINDOW_MS) {
      if (nextEpoch) deferred.push(['ZADD', dueKey, nextEpoch, e.member]);
      else deferred.push(['ZREM', dueKey, e.member]);
      summary.skipped += 1;
      continue;
    }
    // 같은 날 같은 종류 중복 발송 방지
    if (alreadySent) {
      if (nextEpoch) deferred.push(['ZADD', dueKey, nextEpoch, e.member]);
      else deferred.push(['ZREM', dueKey, e.member]);
      summary.skipped += 1;
      continue;
    }

    let payload;
    try {
      payload = await payloadFor(sub, e.kind, now);
    } catch (err) {
      // chart 가 깨진 구독 — 발송할 수 없으니 이번 슬롯만 넘긴다
      if (nextEpoch) deferred.push(['ZADD', dueKey, nextEpoch, e.member]);
      else deferred.push(['ZREM', dueKey, e.member]);
      summary.failed += 1;
      continue;
    }

    try {
      if (!vapidReady) { ensureVapid(cfg); vapidReady = true; }
      await webpush.sendNotification(subscriptionOf(sub), JSON.stringify(payload), pushOptions(e.kind));
      const cmds = [];
      if (nextEpoch) cmds.push(['ZADD', dueKey, nextEpoch, e.member]);
      else cmds.push(['ZREM', dueKey, e.member]);
      cmds.push(['HSET', PREFIX + 'sub:' + e.id, 'lastSentAt', new Date(now).toISOString()]);
      cmds.push(['SET', PREFIX + 'sent:' + e.id + ':' + e.kind + ':' + today, '1', 'EX', TTL_SENT]);
      deferred.push(...cmds);
      summary.sent += 1;
    } catch (err) {
      const statusCode = err && err.statusCode;
      if (statusCode === 404 || statusCode === 410) {
        // 만료 구독 자동 정리
        deferred.push(['DEL', PREFIX + 'sub:' + e.id]);
        deferred.push(['ZREM', dueKey, e.id + ':morning', e.id + ':lucky']);
        deferred.push(['DEL', endpointKey(sub.endpoint)]);
        deferred.push(['DEL', PREFIX + 'testlock:' + e.id]);
        summary.pruned += 1;
      } else {
        // 429/5xx·네트워크 오류 → 5분 뒤 재시도(최대 3회), 그 뒤엔 다음 슬롯으로
        const retryKey = PREFIX + 'retry:' + e.id + ':' + e.kind + ':' + today;
        const [attempt] = await redis(cfg, [
          ['INCR', retryKey],
          ['EXPIRE', retryKey, TTL_RETRY],
        ]);
        if (Number(attempt) < MAX_RETRY) {
          deferred.push(['ZADD', dueKey, now + RETRY_DELAY_MS, e.member]);
        } else {
          deferred.push(['DEL', retryKey]);
          if (nextEpoch) deferred.push(['ZADD', dueKey, nextEpoch, e.member]);
          else deferred.push(['ZREM', dueKey, e.member]);
        }
        summary.failed += 1;
      }
    }
  }

  if (deferred.length) await redis(cfg, deferred);
  return send(res, 200, summary);
}

/* ---------------------------------------------------------------- router */
module.exports = async function handler(req, res) {
  setCors(req, res);
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    return res.end();
  }
  const url = new URL(req.url || '/', 'https://jieumdang.vercel.app');
  let action = url.searchParams.get('action') || '';
  const cfg = config();

  if (!originAllowed(req)) return send(res, 403, { ok: false, error: 'origin_not_allowed' });

  try {
    if (!action && req.method === 'POST') {
      let body;
      try { body = await readBody(req); } catch { body = null; }
      if (body && typeof body.action === 'string') action = body.action;
      // 본문을 이미 읽었으면 req.body 로 돌려놓아 핸들러가 재사용하게
      if (body) req.body = body;
    }
    switch (action) {
      case 'config':
        if (req.method !== 'GET' && req.method !== 'POST') return send(res, 405, { ok: false, error: 'method_not_allowed' });
        if (!cfg.vapidPublicKey) return send(res, 503, { ok: false, error: 'vapid_not_configured' });
        return send(res, 200, { ok: true, vapidPublicKey: cfg.vapidPublicKey });
      case 'subscribe':
        return await handleSubscribe(req, res, cfg);
      case 'unsubscribe':
        return await handleUnsubscribe(req, res, cfg);
      case 'test':
        return await handleTest(req, res, cfg);
      case 'dispatch':
        return await handleDispatch(req, res, cfg);
      default:
        return send(res, 400, { ok: false, error: 'unknown_action' });
    }
  } catch (err) {
    const code = err && err.message ? err.message : 'internal_error';
    const status = code === 'db_not_configured' || code === 'vapid_not_configured' ? 503 : 500;
    return send(res, status, { ok: false, error: code });
  }
};
