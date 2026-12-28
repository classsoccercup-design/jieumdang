/**
 * 지음당 1:1 채팅 백엔드 · Vercel Serverless Function (Node.js, 의존성 0)
 * 경로: 사이트 저장소 루트의 `api/chat.js` 로 두면 `https://jieumdang.vercel.app/api/chat` 로 배포됩니다.
 *
 * 저장: Upstash Redis 무료 티어 (REST API, SDK 없이 fetch만 사용)
 * 알림: FormSubmit AJAX (지음당 의뢰 폼과 같은 해시 엔드포인트 → jieumdang@gmail.com)
 *
 * 필요한 환경 변수 (Vercel 프로젝트 → Settings → Environment Variables):
 *   UPSTASH_REDIS_REST_URL      Upstash 대시보드의 REST URL
 *   UPSTASH_REDIS_REST_TOKEN    Upstash 대시보드의 REST Token
 *   CHAT_ADMIN_TOKEN            관리자(어드민·오이 CLI·5분 감시)용 임의의 긴 문자열 (openssl rand -hex 24)
 *   CHAT_NOTIFY_FORM_ID         (선택) FormSubmit 해시. 기본값 64e8d0265acfb6d1e3ef06ef15a7c643
 *   CHAT_ALLOWED_ORIGINS        (선택) CORS 허용 출처, 콤마 구분
 *   CHAT_SITE_URL               (선택) 알림 메일에 넣을 어드민 주소. 기본 https://jieumdang.vercel.app
 *
 * API 요약 (자세한 내용은 docs/BACKEND_DESIGN.md):
 *   POST {action:"send",  session_id?, text, name?, email?, lang?}     고객 메시지 전송
 *   POST {action:"poll",  session_id, since}                           고객 새 답장 확인
 *   GET  ?action=admin_unread                     (x-chat-token)       미답변 세션 목록 (5분 감시용)
 *   GET  ?action=admin_list                       (x-chat-token)       최근 세션 50개
 *   GET  ?action=admin_thread&session_id=...      (x-chat-token)       세션 대화 전체
 *   POST {action:"admin_reply", session_id, text} (x-chat-token)       관리자 답장 등록
 *   POST {action:"admin_mark_read", session_id}   (x-chat-token)       답장 없이 처리 완료
 *   GET  ?action=ping                                                  헬스 체크
 */
'use strict';

const crypto = require('crypto');

const PREFIX = 'jd:';
const LANGS = new Set(['ko', 'ja', 'en', 'zh']);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SID_RE = /^[a-f0-9]{16,40}$/;
const MAX_LIST = 50;
const MAX_MESSAGES = 200;

/* ------------------------------------------------------------------ 설정 */
function env(name, fallback) {
  const v = process.env[name];
  return (typeof v === 'string' && v.trim()) ? v.trim() : fallback;
}
function config() {
  return {
    upstashUrl: env('UPSTASH_REDIS_REST_URL', '').replace(/\/+$/, ''),
    upstashToken: env('UPSTASH_REDIS_REST_TOKEN', ''),
    adminToken: env('CHAT_ADMIN_TOKEN', ''),
    formId: env('CHAT_NOTIFY_FORM_ID', '64e8d0265acfb6d1e3ef06ef15a7c643'),
    siteUrl: env('CHAT_SITE_URL', 'https://jieumdang.vercel.app').replace(/\/+$/, ''),
    allowedOrigins: env('CHAT_ALLOWED_ORIGINS',
      'https://jieumdang.vercel.app,https://jieumdang.kr,https://www.jieumdang.kr,http://localhost:8931,http://127.0.0.1:8931')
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
  return value.replace(/\r\n/g, '\n').trim().slice(0, limit);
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
function publicSession(s) {
  return {
    id: s.id, name: s.name || '', email: s.email || '', lang: s.lang || 'ko',
    created_at: s.created_at || 0, last_customer_at: s.last_customer_at || 0,
    last_admin_at: s.last_admin_at || 0, last_message: s.last_message || '',
  };
}
function newSession(lang) {
  const ts = now();
  return {
    id: crypto.randomBytes(16).toString('hex'),
    name: '', email: '', lang: LANGS.has(lang) ? lang : 'ko',
    created_at: ts, last_customer_at: 0, last_admin_at: 0, last_message: '',
  };
}

/* --------------------------------------------------------------- 속도 제한 */
async function rateLimit(cfg, bucket, id, max, windowSec) {
  const key = PREFIX + 'rl:' + bucket + ':' + id;
  const [count] = await redis(cfg, [['INCR', key], ['EXPIRE', key, String(windowSec)]]);
  return Number(count) <= max;
}

/* ------------------------------------------------------------- 이메일 알림 */
function kstStamp(ts) {
  const d = new Date(ts + 9 * 3600 * 1000);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())} KST`;
}
async function sendNotifyEmail(cfg, session, text, ts) {
  if (!cfg.formId) return false;
  const who = session.name || '손님';
  const payload = {
    _subject: `[지음당 채팅] ${who} · 새 문의${session.email ? ' (' + session.email + ')' : ''}`,
    _template: 'table',
    _captcha: 'false',
    이름: session.name || '(미입력)',
    이메일: session.email || '(미입력)',
    언어: session.lang || 'ko',
    '문의 내용': text,
    시각: kstStamp(ts),
    세션: session.id,
    '답장 화면': `${cfg.siteUrl}/chat-admin/?sid=${session.id}`,
  };
  // 고객 이메일을 남겼으면 메일에서 '답장'을 누를 때 고객 주소로 바로 가게 합니다.
  if (session.email && EMAIL_RE.test(session.email)) payload._replyto = session.email;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 2500);
  try {
    const res = await fetch('https://formsubmit.co/ajax/' + cfg.formId, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(payload),
      signal: ctrl.signal,
    });
    return res.ok;
  } catch (e) {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/* ----------------------------------------------------------------- 핸들러 */
async function handleSend(cfg, body, req) {
  const text = cleanStr(body.text, 2000);
  if (!text) return { status: 400, body: { ok: false, error: 'invalid_text' } };

  const ip = clientIp(req);
  if (!(await rateLimit(cfg, 'ip', ip, 120, 600))) {
    return { status: 429, body: { ok: false, error: 'rate_limited' } };
  }
  if (!(await rateLimit(cfg, 'send', ip, 30, 600))) {
    return { status: 429, body: { ok: false, error: 'rate_limited' } };
  }

  const langIn = cleanStr(body.lang, 2).toLowerCase();
  const sidIn = cleanStr(body.session_id, 40);
  let session = null;
  if (SID_RE.test(sidIn)) {
    const [raw] = await redis(cfg, [['GET', PREFIX + 's:' + sidIn]]);
    session = parseJson(raw, null);
    if (session && session.id !== sidIn) session = null;
  }
  if (!session) session = newSession(langIn);

  const name = cleanStr(body.name, 40);
  const email = cleanStr(body.email, 80);
  if (name) session.name = name;
  if (email && EMAIL_RE.test(email)) session.email = email;
  if (LANGS.has(langIn)) session.lang = langIn;

  const ts = now();
  const [seq] = await redis(cfg, [['INCR', PREFIX + 'seq']]);
  const msg = {
    id: 'm' + seq,
    role: 'customer',
    text,
    ts,
  };
  session.last_customer_at = ts;
  session.last_message = text.slice(0, 140);

  const sid = session.id;
  const notifyKey = PREFIX + 'notify:' + sid;
  const results = await redis(cfg, [
    ['LPUSH', PREFIX + 's:' + sid + ':m', JSON.stringify(msg)],
    ['LTRIM', PREFIX + 's:' + sid + ':m', '0', String(MAX_MESSAGES - 1)],
    ['SET', PREFIX + 's:' + sid, JSON.stringify(session)],
    ['ZADD', PREFIX + 'sessions', String(ts), sid],
    ['ZADD', PREFIX + 'unread', String(ts), sid],
    ['SET', notifyKey, '1', 'EX', '300', 'NX'],
  ]);
  const shouldNotify = results[5] === 'OK';
  if (shouldNotify) {
    await sendNotifyEmail(cfg, session, text, ts);
  }

  return {
    status: 200,
    body: { ok: true, session_id: sid, message: msg, session: publicSession(session) },
  };
}

async function handlePoll(cfg, body) {
  const sid = cleanStr(body.session_id, 40);
  if (!SID_RE.test(sid)) return { status: 400, body: { ok: false, error: 'invalid_session' } };
  const since = Number.isFinite(Number(body.since)) ? Number(body.since) : 0;
  const [rawList] = await redis(cfg, [['LRANGE', PREFIX + 's:' + sid + ':m', '0', String(MAX_MESSAGES - 1)]]);
  if (!Array.isArray(rawList) || rawList.length === 0) {
    return { status: 404, body: { ok: false, error: 'unknown_session' } };
  }
  const messages = rawList
    .map((raw) => parseJson(raw, null))
    .filter((m) => m && typeof m.text === 'string' && m.ts > since)
    .sort((a, b) => a.ts - b.ts)
    .slice(-100);
  return { status: 200, body: { ok: true, messages } };
}

async function handleAdminUnread(cfg) {
  const [flat] = await redis(cfg, [['ZRANGE', PREFIX + 'unread', '0', String(MAX_LIST - 1), 'WITHSCORES']]);
  const pairs = [];
  if (Array.isArray(flat)) {
    for (let i = 0; i + 1 < flat.length; i += 2) pairs.push([flat[i], Number(flat[i + 1])]);
  }
  if (!pairs.length) return { status: 200, body: { ok: true, count: 0, sessions: [] } };

  const cmds = [];
  pairs.forEach(([sid]) => {
    cmds.push(['GET', PREFIX + 's:' + sid]);
    cmds.push(['LRANGE', PREFIX + 's:' + sid + ':m', '0', '7']);
  });
  const rows = await redis(cfg, cmds);
  const sessions = [];
  pairs.forEach(([sid, ts], i) => {
    const s = parseJson(rows[i * 2], null);
    if (!s) return;
    const msgs = (rows[i * 2 + 1] || []).map((raw) => parseJson(raw, null)).filter(Boolean).reverse();
    sessions.push(Object.assign(publicSession(s), { unread: true, unread_since: ts, messages: msgs }));
  });
  return { status: 200, body: { ok: true, count: sessions.length, sessions } };
}

async function handleAdminList(cfg) {
  const [ids] = await redis(cfg, [['ZREVRANGE', PREFIX + 'sessions', '0', String(MAX_LIST - 1)]]);
  const list = Array.isArray(ids) ? ids : [];
  if (!list.length) return { status: 200, body: { ok: true, sessions: [] } };
  const cmds = [];
  list.forEach((sid) => {
    cmds.push(['GET', PREFIX + 's:' + sid]);
    cmds.push(['ZSCORE', PREFIX + 'unread', sid]);
  });
  const rows = await redis(cfg, cmds);
  const sessions = [];
  list.forEach((sid, i) => {
    const s = parseJson(rows[i * 2], null);
    if (!s) return;
    sessions.push(Object.assign(publicSession(s), { unread: rows[i * 2 + 1] !== null && rows[i * 2 + 1] !== undefined }));
  });
  return { status: 200, body: { ok: true, sessions } };
}

async function handleAdminThread(cfg, sid) {
  if (!SID_RE.test(sid || '')) return { status: 400, body: { ok: false, error: 'invalid_session' } };
  const rows = await redis(cfg, [
    ['GET', PREFIX + 's:' + sid],
    ['LRANGE', PREFIX + 's:' + sid + ':m', '0', String(MAX_MESSAGES - 1)],
    ['ZSCORE', PREFIX + 'unread', sid],
  ]);
  const s = parseJson(rows[0], null);
  if (!s) return { status: 404, body: { ok: false, error: 'unknown_session' } };
  const messages = (rows[1] || []).map((raw) => parseJson(raw, null)).filter(Boolean).reverse();
  return {
    status: 200,
    body: {
      ok: true,
      session: Object.assign(publicSession(s), { unread: rows[2] !== null && rows[2] !== undefined }),
      messages,
    },
  };
}

async function handleAdminReply(cfg, body) {
  const sid = cleanStr(body.session_id, 40);
  if (!SID_RE.test(sid)) return { status: 400, body: { ok: false, error: 'invalid_session' } };
  const text = cleanStr(body.text, 2000);
  if (!text) return { status: 400, body: { ok: false, error: 'invalid_text' } };

  const [raw] = await redis(cfg, [['GET', PREFIX + 's:' + sid]]);
  const session = parseJson(raw, null);
  if (!session) return { status: 404, body: { ok: false, error: 'unknown_session' } };

  const ts = now();
  const [seq] = await redis(cfg, [['INCR', PREFIX + 'seq']]);
  const msg = { id: 'm' + seq, role: 'staff', text, ts };
  session.last_admin_at = ts;
  session.last_message = text.slice(0, 140);
  await redis(cfg, [
    ['LPUSH', PREFIX + 's:' + sid + ':m', JSON.stringify(msg)],
    ['LTRIM', PREFIX + 's:' + sid + ':m', '0', String(MAX_MESSAGES - 1)],
    ['SET', PREFIX + 's:' + sid, JSON.stringify(session)],
    ['ZREM', PREFIX + 'unread', sid],
    ['ZADD', PREFIX + 'sessions', String(ts), sid],
  ]);
  return {
    status: 200,
    body: { ok: true, message: msg, session: Object.assign(publicSession(session), { unread: false }) },
  };
}

async function handleAdminMarkRead(cfg, body) {
  const sid = cleanStr(body.session_id, 40);
  if (!SID_RE.test(sid)) return { status: 400, body: { ok: false, error: 'invalid_session' } };
  const [exists] = await redis(cfg, [['EXISTS', PREFIX + 's:' + sid]]);
  if (!exists) return { status: 404, body: { ok: false, error: 'unknown_session' } };
  await redis(cfg, [['ZREM', PREFIX + 'unread', sid]]);
  return { status: 200, body: { ok: true } };
}

/* ------------------------------------------------------------------ 엔트리 */
module.exports = async function handler(req, res) {
  const cfg = config();
  const origin = (req.headers && req.headers.origin) || '';
  if (origin && cfg.allowedOrigins.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-chat-token');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  }
  if (req.method === 'OPTIONS') { res.status(204).end(); return; }

  const method = (req.method || 'GET').toUpperCase();
  const query = req.query || {};
  let body = req.body;
  if (typeof body === 'string') body = parseJson(body, {});
  if (!body || typeof body !== 'object' || Array.isArray(body)) body = {};
  const action = String((method === 'POST' ? body.action : query.action) || '');

  try {
    if (action === 'ping') {
      res.status(200).json({ ok: true, service: 'jieumdang-chat', time: now() });
      return;
    }

    /* 관리자 인증 */
    const adminActions = new Set(['admin_unread', 'admin_list', 'admin_thread', 'admin_reply', 'admin_mark_read']);
    if (adminActions.has(action)) {
      if (!cfg.adminToken) {
        res.status(503).json({ ok: false, error: 'admin_not_configured' });
        return;
      }
      const provided = (req.headers && (req.headers['x-chat-token'] || req.headers['X-Chat-Token'])) || '';
      if (!provided || !safeEqual(provided, cfg.adminToken)) {
        res.status(401).json({ ok: false, error: 'unauthorized' });
        return;
      }
    }

    let out;
    if (method === 'POST' && action === 'send') out = await handleSend(cfg, body, req);
    else if (method === 'POST' && action === 'poll') out = await handlePoll(cfg, body);
    else if (method === 'GET' && action === 'admin_unread') out = await handleAdminUnread(cfg);
    else if (method === 'GET' && action === 'admin_list') out = await handleAdminList(cfg);
    else if (method === 'GET' && action === 'admin_thread') out = await handleAdminThread(cfg, String(query.session_id || ''));
    else if (method === 'POST' && action === 'admin_reply') out = await handleAdminReply(cfg, body);
    else if (method === 'POST' && action === 'admin_mark_read') out = await handleAdminMarkRead(cfg, body);
    else out = { status: 400, body: { ok: false, error: 'unknown_action' } };

    res.setHeader('Cache-Control', 'no-store');
    res.status(out.status).json(out.body);
  } catch (err) {
    const code = (err && err.message) || 'server_error';
    const status = code === 'db_not_configured' ? 503 : 500;
    res.status(status).json({ ok: false, error: status === 503 ? 'db_not_configured' : 'server_error' });
  }
};
