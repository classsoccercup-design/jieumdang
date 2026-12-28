/**
 * 지음당 의뢰·주문 접수 백엔드 · Vercel Serverless Function (Node.js, 의존성 0)
 * 경로: 사이트 저장소 루트의 `api/order.js` → `https://jieumdang.vercel.app/api/order`
 *
 * 저장: Upstash Redis 무료 티어 (REST API, SDK 없이 fetch만 사용)
 *   - jd:o:<id>        주문 1건 JSON
 *   - jd:orders        주문 id 정렬 집합 (score = createdAt ms)
 *   - jd:o:seq         주문 번호 일련번호 (INCR)
 * 알림: 서버가 메일을 보내지 않습니다. 5분 감시(`scheduled-actions/🔮-지음당-사주-의뢰-메일-감시`)가
 *       GET /api/order?status=pending 으로 새 주문을 확인하고, 처리하며 PATCH 로 상태를 바꿉니다.
 *
 * 필요한 환경 변수 (api/chat.js 와 같은 값을 그대로 씁니다):
 *   UPSTASH_REDIS_REST_URL      Upstash 대시보드의 REST URL
 *   UPSTASH_REDIS_REST_TOKEN    Upstash 대시보드의 REST Token
 *   CHAT_ADMIN_TOKEN            관리자(5분 감시·오이 CLI)용 토큰. ORDER_ADMIN_TOKEN 이 있으면 그 값을 먼저 씁니다.
 *   CHAT_ALLOWED_ORIGINS        (선택) CORS 허용 출처, 콤마 구분. ORDER_ALLOWED_ORIGINS 우선.
 *
 * API 요약:
 *   POST   /api/order   {source:"web"|"chat", fields:{이름:..., 이메일:...}} 또는 평평한 필드 JSON → 주문 저장 (201)
 *   GET    /api/order   ?id=<id> | ?status=pending|drafting|sent&limit=50   (어드민) 한 건/목록
 *   PATCH  /api/order   {id, status}                                       (어드민) 상태 변경 pending→drafting→sent
 *   DELETE /api/order   ?id=<id> 또는 {id}                                  (어드민) 테스트 주문 삭제
 *   GET    /api/order?ping=1                                               헬스 체크 (인증 없음)
 *
 * 어드민 인증: 헤더 `x-chat-token`(또는 `x-order-token`) 또는 쿼리 `secret`(또는 `token`).
 */
'use strict';

const crypto = require('crypto');

const PREFIX = 'jd:';
const ORDER_KEY = (id) => PREFIX + 'o:' + id;
const ORDER_ZSET = PREFIX + 'orders';
const ORDER_SEQ = PREFIX + 'o:seq';
const ID_RE = /^ord-\d{8}-\d{4,}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const STATUSES = new Set(['pending', 'drafting', 'sent']);
const SOURCES = new Set(['web', 'chat']);
const MAX_LIST = 200;
const MAX_FIELDS_BYTES = 24000;

/* ------------------------------------------------------------------ 설정 */
function env(name, fallback) {
  const v = process.env[name];
  return (typeof v === 'string' && v.trim()) ? v.trim() : fallback;
}
function config() {
  return {
    upstashUrl: env('UPSTASH_REDIS_REST_URL', '').replace(/\/+$/, ''),
    upstashToken: env('UPSTASH_REDIS_REST_TOKEN', ''),
    adminToken: env('ORDER_ADMIN_TOKEN', '') || env('CHAT_ADMIN_TOKEN', ''),
    allowedOrigins: env('ORDER_ALLOWED_ORIGINS', env('CHAT_ALLOWED_ORIGINS',
      'https://jieumdang.vercel.app,https://jieumdang.kr,https://www.jieumdang.kr,http://localhost:8931,http://127.0.0.1:8931'))
      .split(',').map((s) => s.trim()).filter(Boolean),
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
function now() { return Date.now(); }
function cleanStr(value, limit) {
  if (typeof value !== 'string') return '';
  return value.replace(/\r\n/g, '\n').replace(/\u0000/g, '').trim().slice(0, limit);
}
function parseJson(raw, fallback) {
  if (typeof raw !== 'string' || !raw) return fallback;
  try { return JSON.parse(raw); } catch (e) { return fallback; }
}
function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}
function clientIp(req) {
  const fwd = req.headers && (req.headers['x-forwarded-for'] || req.headers['x-real-ip']);
  const ip = Array.isArray(fwd) ? fwd[0] : (fwd || (req.socket && req.socket.remoteAddress) || 'unknown');
  return String(ip).split(',')[0].trim().slice(0, 64);
}
function kstParts(ts) {
  const d = new Date(ts + 9 * 3600 * 1000);
  const p = (n) => String(n).padStart(2, '0');
  return {
    ymd: `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}`,
    stamp: `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())} KST`,
    todayUtcMs: Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()),
  };
}
function kstStamp(ts) { return kstParts(ts).stamp; }

function isValidBirth(text) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text || '');
  if (!m) return false;
  const y = parseInt(m[1], 10), mo = parseInt(m[2], 10), d = parseInt(m[3], 10);
  const kst = kstParts(now());
  const maxYear = Math.floor(new Date(kst.todayUtcMs).getUTCFullYear());
  if (y < 1900 || y > maxYear) return false;
  if (mo < 1 || mo > 12) return false;
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (d < 1 || d > days[mo - 1]) return false;
  if (Date.UTC(y, mo - 1, d) > kst.todayUtcMs) return false;
  return true;
}

/* --------------------------------------------------------------- 속도 제한 */
async function rateLimit(cfg, bucket, id, max, windowSec) {
  const key = PREFIX + 'rl:' + bucket + ':' + id;
  const [count] = await redis(cfg, [['INCR', key], ['EXPIRE', key, String(windowSec)]]);
  return Number(count) <= max;
}

/* ---------------------------------------------------------------- 주문 정리 */
function fieldOf(fields, keys) {
  for (const k of keys) {
    const v = fields[k];
    if (typeof v === 'string' && v.trim()) return v.trim();
  }
  return '';
}

function normalizeOrderInput(body) {
  const input = (body.fields && typeof body.fields === 'object' && !Array.isArray(body.fields))
    ? body.fields : body;
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { error: 'invalid_order' };

  const fields = {};
  let count = 0;
  for (const key of Object.keys(input)) {
    if (count >= 60) break;
    const val = input[key];
    if (typeof val !== 'string') continue;
    const k = String(key).trim().slice(0, 60);
    if (!k) continue;
    fields[k] = cleanStr(val, 2000);
    count++;
  }

  /* 허니팟(자동 등록 방지) — 값이 채워져 있으면 조용히 거절 */
  const honey = (fields['_honey'] || '').trim() || (typeof body._honey === 'string' ? body._honey.trim() : '');
  if (honey) return { error: 'invalid_request' };

  const name = cleanStr(fieldOf(fields, ['이름', '이름/호칭', '이름호칭', 'name', 'customerName']), 60);
  const email = cleanStr(fieldOf(fields, ['이메일', '이메일 주소', '이메일주소', 'email', 'customerEmail']), 120);
  const birth = cleanStr(fieldOf(fields, ['생년월일', 'birth']), 20);
  const gender = cleanStr(fieldOf(fields, ['성별', 'gender']), 10);
  const calendar = cleanStr(fieldOf(fields, ['양력/음력', '양력음력', 'calendar']), 30) || '양력';
  const birthTime = cleanStr(fieldOf(fields, ['태어난시간', '태어난 시간', 'birthTime', 'time']), 40) || '모름';
  const topic = cleanStr(fieldOf(fields, ['주제', 'topic']), 80);
  const plan = cleanStr(fieldOf(fields, ['선택상품', '상품', 'plan']), 120);
  const note = cleanStr(fieldOf(fields, ['궁금한점', '궁금한 점', 'note']), 2000);

  const missing = [];
  if (!name) missing.push('이름');
  if (!email || !EMAIL_RE.test(email)) missing.push('이메일');
  if (!isValidBirth(birth)) missing.push('생년월일');
  if (!topic) missing.push('주제');
  if (!plan) missing.push('상품');
  if (missing.length) return { error: 'invalid_order', missing };

  const path = fieldOf(fields, ['접수경로', 'source']);
  let source = typeof body.source === 'string' ? body.source.trim().toLowerCase() : '';
  if (!SOURCES.has(source)) source = path.includes('채팅') ? 'chat' : 'web';

  const langIn = typeof body.lang === 'string' ? body.lang.trim().toLowerCase() : '';
  const langRaw = (langIn || fieldOf(fields, ['언어', 'lang', 'language'])).toLowerCase();
  let lang = 'ko';
  if (langIn === 'ja' || /\(ja\)|日本語|일본/.test(langRaw)) lang = 'ja';
  else if (langIn === 'en' || /\(en\)|english|영어/.test(langRaw)) lang = 'en';
  else if (langIn === 'zh' || /\(zh\)|繁體|繁体|中文|대만|台湾/.test(langRaw)) lang = 'zh';

  /* 저장할 필드 — 언더스코어로 시작하는 폼 제어용 키(_honey, _subject 등)는 뺍니다. */
  const storedFields = {};
  for (const k of Object.keys(fields)) {
    if (!k.startsWith('_')) storedFields[k] = fields[k];
  }
  if (Buffer.byteLength(JSON.stringify(storedFields), 'utf8') > MAX_FIELDS_BYTES) {
    return { error: 'invalid_order' };
  }

  return {
    name, email, birth, gender, calendar, birthTime, topic, plan, note,
    source, lang, fields: storedFields,
  };
}

/* ----------------------------------------------------------------- 핸들러 */
async function handleCreate(cfg, body, req) {
  const ip = clientIp(req);
  if (!(await rateLimit(cfg, 'order', ip, 30, 600))) {
    return { status: 429, body: { ok: false, error: 'rate_limited' } };
  }

  const parsed = normalizeOrderInput(body);
  if (parsed.error) {
    return { status: 400, body: { ok: false, error: parsed.error, missing: parsed.missing || [] } };
  }

  const ts = now();
  const [seq] = await redis(cfg, [['INCR', ORDER_SEQ]]);
  const kst = kstParts(ts);
  const id = `ord-${kst.ymd}-${String(Number(seq) || 1).padStart(4, '0')}`;
  const order = {
    id,
    createdAt: ts,
    createdAtIso: new Date(ts).toISOString(),
    createdAtKst: kst.stamp,
    updatedAt: ts,
    status: 'pending',
    statusHistory: [{ status: 'pending', at: ts }],
    source: parsed.source,
    lang: parsed.lang,
    name: parsed.name,
    email: parsed.email,
    gender: parsed.gender,
    birth: parsed.birth,
    calendar: parsed.calendar,
    birthTime: parsed.birthTime,
    topic: parsed.topic,
    plan: parsed.plan,
    note: parsed.note,
    subject: `지음당 의뢰서 — ${parsed.name} · ${parsed.topic} · ${parsed.plan}`,
    fields: parsed.fields,
  };

  await redis(cfg, [
    ['SET', ORDER_KEY(id), JSON.stringify(order)],
    ['ZADD', ORDER_ZSET, String(ts), id],
  ]);

  return {
    status: 201,
    body: { ok: true, id, status: 'pending', createdAt: ts, createdAtKst: kst.stamp, source: parsed.source },
  };
}

async function handleList(cfg, query) {
  const id = typeof query.id === 'string' ? query.id.trim() : '';
  if (id) {
    if (!ID_RE.test(id)) return { status: 400, body: { ok: false, error: 'invalid_id' } };
    const [raw] = await redis(cfg, [['GET', ORDER_KEY(id)]]);
    const order = parseJson(raw, null);
    if (!order) return { status: 404, body: { ok: false, error: 'not_found' } };
    return { status: 200, body: { ok: true, order } };
  }

  const status = typeof query.status === 'string' ? query.status.trim().toLowerCase() : '';
  if (status && !STATUSES.has(status)) {
    return { status: 400, body: { ok: false, error: 'invalid_status' } };
  }
  let limit = Number(query.limit);
  if (!Number.isFinite(limit) || limit <= 0) limit = 50;
  limit = Math.min(Math.max(Math.floor(limit), 1), MAX_LIST);
  const since = Number(query.since);

  const [ids] = await redis(cfg, [['ZREVRANGE', ORDER_ZSET, '0', String(MAX_LIST - 1)]]);
  const list = Array.isArray(ids) ? ids : [];
  if (!list.length) return { status: 200, body: { ok: true, count: 0, total: 0, orders: [] } };

  const rows = await redis(cfg, list.map((oid) => ['GET', ORDER_KEY(oid)]));
  const orders = [];
  for (const raw of rows) {
    const o = parseJson(raw, null);
    if (!o || typeof o.id !== 'string') continue;
    if (status && o.status !== status) continue;
    if (Number.isFinite(since) && since > 0 && Number(o.createdAt) < since) continue;
    orders.push(o);
  }
  orders.sort((a, b) => Number(b.createdAt) - Number(a.createdAt));
  const page = orders.slice(0, limit);
  return { status: 200, body: { ok: true, count: page.length, total: orders.length, orders: page } };
}

async function handleUpdate(cfg, body, query) {
  const id = cleanStr(body.id || query.id, 40);
  if (!ID_RE.test(id)) return { status: 400, body: { ok: false, error: 'invalid_id' } };
  const status = cleanStr(body.status, 20).toLowerCase();
  if (!STATUSES.has(status)) return { status: 400, body: { ok: false, error: 'invalid_status' } };

  const [raw] = await redis(cfg, [['GET', ORDER_KEY(id)]]);
  const order = parseJson(raw, null);
  if (!order) return { status: 404, body: { ok: false, error: 'not_found' } };

  const ts = now();
  order.status = status;
  order.updatedAt = ts;
  if (!Array.isArray(order.statusHistory)) order.statusHistory = [];
  order.statusHistory.push({ status, at: ts });
  await redis(cfg, [['SET', ORDER_KEY(id), JSON.stringify(order)]]);
  return { status: 200, body: { ok: true, order } };
}

async function handleDelete(cfg, body, query) {
  const id = cleanStr(body.id || query.id, 40);
  if (!ID_RE.test(id)) return { status: 400, body: { ok: false, error: 'invalid_id' } };
  const [exists] = await redis(cfg, [['EXISTS', ORDER_KEY(id)]]);
  if (!exists) return { status: 404, body: { ok: false, error: 'not_found' } };
  await redis(cfg, [['DEL', ORDER_KEY(id)], ['ZREM', ORDER_ZSET, id]]);
  return { status: 200, body: { ok: true, deleted: id } };
}

/* --------------------------------------------------------------- 어드민 인증 */
function isAdmin(req, query, cfg) {
  if (!cfg.adminToken) return false;
  const h = req.headers || {};
  const header = (typeof h['x-chat-token'] === 'string' && h['x-chat-token']) ||
                 (typeof h['x-order-token'] === 'string' && h['x-order-token']) || '';
  const querySecret = [query.secret, query.token].find((v) => typeof v === 'string' && v) || '';
  const provided = String(header || querySecret).trim();
  return !!provided && safeEqual(provided, cfg.adminToken);
}

/* ------------------------------------------------------------------ 엔트리 */
module.exports = async function handler(req, res) {
  const cfg = config();
  const origin = (req.headers && req.headers.origin) || '';
  if (origin && cfg.allowedOrigins.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-chat-token, x-order-token');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
  }
  if (req.method === 'OPTIONS') { res.status(204).end(); return; }

  const method = (req.method || 'GET').toUpperCase();
  const query = req.query || {};
  let body = req.body;
  if (typeof body === 'string') body = parseJson(body, {});
  if (!body || typeof body !== 'object' || Array.isArray(body)) body = {};

  try {
    if (method === 'GET' && (query.ping === '1' || query.action === 'ping')) {
      res.status(200).json({ ok: true, service: 'jieumdang-order', time: now() });
      return;
    }
    if (!['GET', 'POST', 'PATCH', 'DELETE'].includes(method)) {
      res.setHeader('Allow', 'GET, POST, PATCH, DELETE, OPTIONS');
      res.status(405).json({ ok: false, error: 'method_not_allowed' });
      return;
    }

    /* 주문 조회·상태 변경·삭제는 어드민 토큰 필요 */
    if (method !== 'POST') {
      if (!cfg.adminToken) {
        res.status(503).json({ ok: false, error: 'admin_not_configured' });
        return;
      }
      if (!isAdmin(req, query, cfg)) {
        res.status(401).json({ ok: false, error: 'unauthorized' });
        return;
      }
    }

    let out;
    if (method === 'POST') out = await handleCreate(cfg, body, req);
    else if (method === 'GET') out = await handleList(cfg, query);
    else if (method === 'PATCH') out = await handleUpdate(cfg, body, query);
    else out = await handleDelete(cfg, body, query);

    res.setHeader('Cache-Control', 'no-store');
    res.status(out.status).json(out.body);
  } catch (err) {
    const code = (err && err.message) || 'server_error';
    const status = code === 'db_not_configured' ? 503 : 500;
    res.status(status).json({ ok: false, error: status === 503 ? 'db_not_configured' : 'server_error' });
  }
};
