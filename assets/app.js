/* ==========================================================================
   지음당 (知音堂 · JIEUMDANG) — 화면 동작
   --------------------------------------------------------------------------
   1. 다국어(KR/JP/EN) 엔진        2. 헤더·메뉴·등장 애니메이션
   3. 샘플 라이트박스               4. 의뢰 폼 검증
   5. 결제(PG 연동 준비)            6. 약관·개인정보·환불 모달
   ========================================================================== */
(function () {
  'use strict';

  /* ==========================================================================
     1. 다국어 엔진
     - 한국어는 HTML 원문을 그대로 캡처해 두고, JP/EN 만 사전(assets/i18n.js)에서 가져옵니다.
     - 키가 없으면 한국어로 되돌아가고 window.JIEUM.state().missing 에 기록합니다.
     ========================================================================== */
  var DICT = window.JIEUM_I18N || {};
  var STORE_KEY = 'jieumdang.lang';
  var LANGS = ['ko', 'ja', 'en'];
  var entries = [];
  var koMeta = { title: document.title, desc: '', ogTitle: '', ogDesc: '' };
  var current = 'ko';
  var missing = [];

  function has(obj, key) { return obj && Object.prototype.hasOwnProperty.call(obj, key); }

  function collectEntries() {
    entries = [];
    var nodes = document.querySelectorAll(
      '[data-t],[data-th],[data-t-ph],[data-t-aria],[data-t-alt]'
    );
    Array.prototype.forEach.call(nodes, function (el) {
      if (el.hasAttribute('data-t')) entries.push({ el: el, type: 'text', key: el.getAttribute('data-t') });
      if (el.hasAttribute('data-th')) entries.push({ el: el, type: 'html', key: el.getAttribute('data-th') });
      if (el.hasAttribute('data-t-ph')) entries.push({ el: el, type: 'attr', attr: 'placeholder', key: el.getAttribute('data-t-ph') });
      if (el.hasAttribute('data-t-aria')) entries.push({ el: el, type: 'attr', attr: 'aria-label', key: el.getAttribute('data-t-aria') });
      if (el.hasAttribute('data-t-alt')) entries.push({ el: el, type: 'attr', attr: 'alt', key: el.getAttribute('data-t-alt') });
    });
    entries.forEach(function (e) {
      if (e.type === 'text') e.ko = e.el.textContent;
      else if (e.type === 'html') e.ko = e.el.innerHTML;
      else e.ko = e.el.getAttribute(e.attr) || '';
    });
  }

  function captureMeta() {
    var d = document.querySelector('meta[name="description"]');
    var ot = document.querySelector('meta[property="og:title"]');
    var od = document.querySelector('meta[property="og:description"]');
    koMeta.desc = d ? d.getAttribute('content') : '';
    koMeta.ogTitle = ot ? ot.getAttribute('content') : '';
    koMeta.ogDesc = od ? od.getAttribute('content') : '';
  }

  function setMeta(name, value) {
    var el = document.querySelector('meta[name="' + name + '"]') ||
             document.querySelector('meta[property="' + name + '"]');
    if (el && typeof value === 'string') el.setAttribute('content', value);
  }

  function tr(key, lang) {
    var d = DICT[lang];
    return has(d, key) ? d[key] : null;
  }

  function applyLang(lang) {
    if (LANGS.indexOf(lang) === -1) lang = 'ko';
    current = lang;
    missing = [];

    entries.forEach(function (e) {
      var v = lang === 'ko' ? e.ko : tr(e.key, lang);
      if (v === null) { v = e.ko; if (lang !== 'ko') missing.push(e.key); }
      if (e.type === 'text') e.el.textContent = v;
      else if (e.type === 'html') e.el.innerHTML = v;
      else e.el.setAttribute(e.attr, v);
    });

    document.documentElement.setAttribute('lang', lang === 'ja' ? 'ja' : (lang === 'en' ? 'en' : 'ko'));

    var title = lang === 'ko' ? koMeta.title : (tr('meta.title', lang) || koMeta.title);
    var desc = lang === 'ko' ? koMeta.desc : (tr('meta.desc', lang) || koMeta.desc);
    document.title = title;
    setMeta('description', desc);
    setMeta('og:title', title);
    setMeta('og:description', desc);

    Array.prototype.forEach.call(document.querySelectorAll('[data-lang-btn]'), function (b) {
      var on = b.getAttribute('data-lang-btn') === lang;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });

    try { window.localStorage.setItem(STORE_KEY, lang); } catch (err) { /* file:// 등 저장 불가 시 무시 */ }

    // 언어가 바뀌면 열려 있는 라이트박스 캡션·결제 모달도 다시 그립니다.
    if (lb && !lb.hidden) refreshLbCaption();
    if (payModal && !payModal.hidden) renderPaySummary(lastRequest);
    syncReqBtn();
  }

  function t(key) {
    var v = current === 'ko' ? null : tr(key, current);
    return v || '';
  }

  function initLang() {
    var saved = null;
    try { saved = window.localStorage.getItem(STORE_KEY); } catch (err) { saved = null; }
    if (LANGS.indexOf(saved) === -1) {
      var nav = (navigator.language || 'ko').toLowerCase();
      saved = nav.indexOf('ja') === 0 ? 'ja' : (nav.indexOf('en') === 0 ? 'en' : 'ko');
    }
    applyLang(saved);

    Array.prototype.forEach.call(document.querySelectorAll('[data-lang-btn]'), function (b) {
      b.addEventListener('click', function () { applyLang(b.getAttribute('data-lang-btn')); });
    });
  }

  /* ==========================================================================
     2. 헤더 · 메뉴 · 등장 애니메이션
     ========================================================================== */
  var hdr = document.getElementById('hdr');
  var lastY = -1;
  function onScroll() {
    var y = window.scrollY || document.documentElement.scrollTop;
    if (y === lastY) return;
    lastY = y;
    hdr.classList.toggle('is-solid', y > 80);
  }
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  var burger = document.getElementById('burger');
  var mmenu = document.getElementById('mmenu');
  function closeMenu() {
    mmenu.classList.remove('is-open');
    mmenu.setAttribute('aria-hidden', 'true');
    burger.setAttribute('aria-expanded', 'false');
    burger.setAttribute('aria-label', t('nav.menuOpen') || '메뉴 열기');
    document.body.classList.remove('no-scroll');
  }
  burger.addEventListener('click', function () {
    var open = mmenu.classList.toggle('is-open');
    mmenu.setAttribute('aria-hidden', open ? 'false' : 'true');
    burger.setAttribute('aria-expanded', open ? 'true' : 'false');
    burger.setAttribute('aria-label', open ? (t('nav.menuClose') || '메뉴 닫기') : (t('nav.menuOpen') || '메뉴 열기'));
    document.body.classList.toggle('no-scroll', open);
  });
  Array.prototype.forEach.call(mmenu.querySelectorAll('a'), function (a) {
    a.addEventListener('click', closeMenu);
  });

  var reveals = document.querySelectorAll('[data-reveal]');
  if ('IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (list) {
      list.forEach(function (en) {
        if (en.isIntersecting) { en.target.classList.add('is-in'); io.unobserve(en.target); }
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -8% 0px' });
    Array.prototype.forEach.call(reveals, function (el, i) {
      el.style.transitionDelay = (Math.min(i % 4, 3) * 80) + 'ms';
      io.observe(el);
    });
  } else {
    Array.prototype.forEach.call(reveals, function (el) { el.classList.add('is-in'); });
  }

  var navLinks = Array.prototype.slice.call(document.querySelectorAll('.nav__link'));
  var sections = navLinks.map(function (a) { return document.querySelector(a.getAttribute('href')); });
  if ('IntersectionObserver' in window) {
    var spy = new IntersectionObserver(function (list) {
      list.forEach(function (en) {
        if (!en.isIntersecting) return;
        var idx = sections.indexOf(en.target);
        navLinks.forEach(function (l, i) {
          if (i === idx) l.setAttribute('aria-current', 'true'); else l.removeAttribute('aria-current');
        });
      });
    }, { rootMargin: '-45% 0px -50% 0px' });
    sections.forEach(function (s) { if (s) spy.observe(s); });
  }

  var faqItems = document.querySelectorAll('.faq__item');
  Array.prototype.forEach.call(faqItems, function (item) {
    item.addEventListener('toggle', function () {
      if (!item.open) return;
      Array.prototype.forEach.call(faqItems, function (o) { if (o !== item) o.open = false; });
    });
  });

  /* ==========================================================================
     3. 라이트박스
     ========================================================================== */
  var shots = Array.prototype.slice.call(document.querySelectorAll('.shot'));
  var lb = document.getElementById('lb');
  var lbImg = document.getElementById('lbImg');
  var lbCap = document.getElementById('lbCap');
  var cur = 0;

  function refreshLbCaption() {
    if (!shots.length) return;
    var b = shots[cur];
    var key = b.getAttribute('data-cap-key');
    var cap = '';
    if (key) cap = current === 'ko' ? (b.getAttribute('data-cap') || '') : t(key);
    else cap = b.getAttribute('data-cap') || '';
    lbCap.textContent = (cur + 1) + ' / ' + shots.length + (cap ? ' — ' + cap : '');
  }
  function showLB(i) {
    if (!shots.length) return;
    cur = (i + shots.length) % shots.length;
    var b = shots[cur];
    lbImg.src = b.getAttribute('data-lg');
    var img = b.querySelector('img');
    lbImg.alt = img ? img.getAttribute('alt') : '';
    refreshLbCaption();
    if (lb.hidden) {
      lb.hidden = false;
      requestAnimationFrame(function () { lb.classList.add('is-open'); });
    }
    document.body.classList.add('no-scroll');
  }
  function hideLB() {
    lb.classList.remove('is-open');
    document.body.classList.remove('no-scroll');
    setTimeout(function () { lb.hidden = true; }, 350);
  }
  shots.forEach(function (b, i) { b.addEventListener('click', function () { showLB(i); }); });
  document.getElementById('lbClose').addEventListener('click', hideLB);
  document.getElementById('lbPrev').addEventListener('click', function (e) { e.stopPropagation(); showLB(cur - 1); });
  document.getElementById('lbNext').addEventListener('click', function (e) { e.stopPropagation(); showLB(cur + 1); });
  lb.addEventListener('click', function (e) { if (e.target === lb) hideLB(); });

  /* ==========================================================================
     4. 의뢰 폼
     ========================================================================== */
  var form = document.getElementById('orderForm');
  var planSel = document.getElementById('f-plan');
  var birth = document.getElementById('f-birth');
  var leapWrap = document.getElementById('f-leap-wrap');
  var leapBox = document.getElementById('f-leap');

  Array.prototype.forEach.call(document.querySelectorAll('[data-plan]'), function (a) {
    a.addEventListener('click', function () {
      planSel.value = a.getAttribute('data-plan');
      planSel.classList.add('is-flash');
      setTimeout(function () { planSel.classList.remove('is-flash'); }, 1200);
    });
  });

  birth.addEventListener('input', function () {
    var v = birth.value.replace(/[^0-9]/g, '').slice(0, 8);
    if (v.length > 4) v = v.slice(0, 4) + '-' + v.slice(4);
    if (v.length > 7) v = v.slice(0, 7) + '-' + v.slice(7);
    birth.value = v;
  });

  function syncLeap() {
    var lunar = form.querySelector('input[name="cal"]:checked');
    var isLunar = !!lunar && lunar.value === 'lunar';
    leapWrap.classList.toggle('hidden', !isLunar);
    if (!isLunar) leapBox.checked = false;
  }
  Array.prototype.forEach.call(document.querySelectorAll('input[name="cal"]'), function (r) {
    r.addEventListener('change', syncLeap);
  });

  function setErr(id, msg) {
    var el = form.querySelector('[data-err="' + id + '"]');
    var input = document.getElementById(id);
    if (el) el.textContent = msg || '';
    if (input) {
      if (msg) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid');
    }
  }

  function validate() {
    var ok = true;

    if (!form.name.value.trim()) { setErr('f-name', t('err.name') || '이름 또는 호칭을 적어 주세요.'); ok = false; }
    else setErr('f-name', '');

    var bv = form.birth.value.trim();
    if (!bv) { setErr('f-birth', t('err.birthReq') || '생년월일을 적어 주세요.'); ok = false; }
    else if (!/^\d{4}-\d{2}-\d{2}$/.test(bv)) { setErr('f-birth', t('err.birthFmt') || '1992-08-17 형식으로 적어 주세요.'); ok = false; }
    else setErr('f-birth', '');

    var cv = form.contact.value.trim();
    if (!cv) { setErr('f-contact', t('err.contactReq') || '연락처나 이메일을 적어 주세요.'); ok = false; }
    else if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(cv) && !/^[0-9\-+()\s]{9,}$/.test(cv)) {
      setErr('f-contact', t('err.contactFmt') || '이메일 또는 전화번호 형식을 확인해 주세요.'); ok = false;
    } else setErr('f-contact', '');

    if (!form.agree.checked) { setErr('f-agree', t('err.agree') || '개인정보 수집·이용에 동의해 주세요.'); ok = false; }
    else setErr('f-agree', '');

    if (!ok) {
      var first = form.querySelector('[aria-invalid="true"]');
      if (first) first.focus();
    }
    return ok;
  }

  function readForm() {
    return {
      planId: planSel.value,
      method: 'card',
      customerName: form.name.value.trim(),
      customerContact: form.contact.value.trim(),
      birth: form.birth.value.trim(),
      calendar: (form.querySelector('input[name="cal"]:checked') || {}).value || 'solar',
      leap: leapBox.checked,
      birthTime: document.getElementById('f-time').value,
      note: document.getElementById('f-q').value.trim()
    };
  }

  /* 어떤 버튼으로 제출했는지. 엔터키처럼 submitter가 없는 경우에는
     결제 없이 끝나는 '무료 의뢰서 접수'를 기본으로 합니다. */
  var submitMode = 'email';
  ['payEmail', 'payDirect'].forEach(function (id) {
    var b = document.getElementById(id);
    if (!b) return;
    b.addEventListener('click', function () { submitMode = b.getAttribute('data-pay'); });
  });

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    if (submitting) return;
    if (!validate()) return;
    var mode = (e.submitter && e.submitter.getAttribute('data-pay')) || submitMode;
    var data = readForm();
    if (mode === 'email') { sendRequest(data); return; }
    startPayment(data);
  });

  /* ==========================================================================
     4-b. 무료 의뢰서 이메일 접수 — FormSubmit
     --------------------------------------------------------------------------
     정적 페이지(GitHub Pages)에서 서버 없이 jieumdang@gmail.com 으로
     의뢰서를 보냅니다. FormSubmit 무료 플랜은 하루 50건까지 전달합니다.
     ENDPOINT 는 메일 주소 대신 FormSubmit 이 인증 후 발급하는 해시 주소를 씁니다.
     ========================================================================== */
  var REQUEST_ENDPOINT = 'https://formsubmit.co/jieumdang@gmail.com';
  var SENT_PAGE = 'assets/sent.html'; // 전송이 끝나면 FormSubmit 이 되돌려 보내는 페이지(같은 출처)

  var reqBtn = document.getElementById('payEmail');
  var reqBtnSub = reqBtn ? reqBtn.querySelector('.paybtn__tx span') : null;
  var reqBtnSubKo = reqBtnSub ? reqBtnSub.textContent : '';
  var okPanel = document.getElementById('formOk');
  var errPanel = document.getElementById('formErr');
  var reqState = 'idle'; // idle | sending | sent
  var submitting = false;

  function messageFor(key, ko) {
    return current === 'ko' ? ko : (t(key) || ko);
  }

  function syncReqBtn() {
    if (!reqBtn || !reqBtnSub) return;
    if (reqState === 'sending') {
      reqBtn.disabled = true;
      reqBtn.setAttribute('aria-busy', 'true');
      reqBtnSub.textContent = messageFor('form.sending', '전송 중…');
    } else if (reqState === 'sent') {
      reqBtn.disabled = true;
      reqBtn.removeAttribute('aria-busy');
      reqBtnSub.textContent = messageFor('form.sent', '접수 완료');
    } else {
      reqBtn.disabled = false;
      reqBtn.removeAttribute('aria-busy');
      reqBtnSub.textContent = messageFor('pay.emailSub', reqBtnSubKo);
    }
  }

  function planLabel(planId) {
    var plan = PLANS[planId] || PLANS.deluxe;
    return (plan.name[current] || plan.name.ko) + ' — ' + money(plan.amount);
  }

  function timeLabel(v) {
    if (!v || v === 'unknown') return messageFor('form.timeUnknown', '모름 — 삼주로 풀이');
    return v;
  }

  function calLabel(cal, leap) {
    if (cal === 'lunar') {
      return current === 'ko' ? (leap ? '음력 (윤달)' : '음력') : messageFor('form.lunar', '음력') + (leap ? (current === 'ja' ? '（閏月）' : ' (leap month)') : '');
    }
    return messageFor('form.solar', '양력');
  }

  function requestPayload(d) {
    var langName = { ko: '한국어 (ko)', ja: '日本語 (ja)', en: 'English (en)' }[current] || current;
    var payload = {
      '받는 곳': '지음당 의뢰서 (홈페이지 폼)',
      '이름 / 호칭': d.customerName,
      '생년월일': d.birth,
      '양력 / 음력': calLabel(d.calendar, d.leap),
      '태어난 시간': timeLabel(d.birthTime),
      '연락처 / 이메일': d.customerContact,
      '선택 상품': planLabel(d.planId),
      '궁금한 점': d.note || '(적지 않음)',
      '접수 언어': langName,
      '접수 경로': '홈페이지 무료 의뢰서 접수 (결제 없음)',
      '_subject': '지음당 의뢰서 — ' + d.customerName + ' · ' + (PLANS[d.planId] || PLANS.deluxe).name.ko,
      '_template': 'table',
      '_captcha': 'false',
      '_honey': ''
    };
    // 연락처가 이메일이면 그 주소로 바로 답장할 수 있게 합니다.
    if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.customerContact)) payload._replyto = d.customerContact;
    return payload;
  }

  function showPanel(el, show) {
    if (!el) return;
    el.hidden = !show;
  }

  /* 전송이 막혔 때 손님의 의뢰서가 버려지지 않도록, 적어 둔 내용을
     그대로 담은 메일 쓰기 링크를 만듭니다(공개된 문의 주록). */
  var errMail = document.getElementById('formErrMail');
  function setErrMail(d) {
    if (!errMail || !d) return;
    var lines = [
      '이름 / 호칭: ' + d.customerName,
      '생년월일: ' + d.birth,
      '양력 / 음력: ' + calLabel(d.calendar, d.leap),
      '태어난 시간: ' + timeLabel(d.birthTime),
      '연락처 / 이메일: ' + d.customerContact,
      '선택 상품: ' + planLabel(d.planId),
      '궁금한 점: ' + (d.note || '(적지 않음)')
    ];
    var subject = '지음당 의뢰서 — ' + d.customerName;
    errMail.setAttribute('href', 'mailto:jieumdang@gmail.com?subject=' + encodeURIComponent(subject) +
      '&body=' + encodeURIComponent(lines.join('\n')));
  }

  function sendRequest(d) {
    reqState = 'sending';
    submitting = true;
    syncReqBtn();
    showPanel(okPanel, false);
    showPanel(errPanel, false);

    /* 브라우저 fetch 대신 숨은 iframe 으로 실제 폼 POST 를 보냅니다.
       (CORS 사전요청이 없고, FormSubmit 이 성공하면 _next 페이지로 넘겨 줍니다.) */
    var frameName = 'jieumdang-send-' + Date.now();
    var frame = document.createElement('iframe');
    frame.name = frameName;
    frame.setAttribute('title', '의뢰서 전송');
    frame.style.cssText = 'position:absolute;width:0;height:0;border:0;opacity:0;pointer-events:none';
    document.body.appendChild(frame);

    var form2 = document.createElement('form');
    form2.method = 'POST';
    form2.action = REQUEST_ENDPOINT;
    form2.target = frameName;
    form2.acceptCharset = 'UTF-8';
    form2.style.display = 'none';

    var payload = requestPayload(d);
    payload._next = new URL(SENT_PAGE, location.href).href;
    Object.keys(payload).forEach(function (k) {
      var input = document.createElement('input');
      input.type = 'hidden';
      input.name = k;
      input.value = payload[k];
      form2.appendChild(input);
    });
    document.body.appendChild(form2);
    form2.submit();

    var started = Date.now();
    var watch = setInterval(function () {
      var href = null;
      try { href = frame.contentWindow.location.href; } catch (err) { href = null; } // 아직 formsubmit.co 위에 있음
      if (href && href.indexOf('sent.html') !== -1) {
        clearInterval(watch);
        setTimeout(function () { if (frame.parentNode) frame.parentNode.removeChild(frame); }, 500);
        if (form2.parentNode) form2.parentNode.removeChild(form2);
        submitting = false;
        reqState = 'sent';
        syncReqBtn();
        showPanel(errPanel, false);
        showPanel(okPanel, true);
        if (okPanel && okPanel.scrollIntoView) okPanel.scrollIntoView({ block: 'center', behavior: 'smooth' });
        clearTimeout(giveUp);
      }
    }, 500);

    var giveUp = setTimeout(function () {
      clearInterval(watch);
      if (frame.parentNode) frame.parentNode.removeChild(frame);
      if (form2.parentNode) form2.parentNode.removeChild(form2);
      submitting = false;
      reqState = 'idle';
      syncReqBtn();
      setErrMail(d);
      showPanel(errPanel, true);
      if (window.console && console.warn) console.warn('[지음당] 의뢰서 전송 확인 실패', Date.now() - started, 'ms');
    }, 30000);
  }

  var okAgain = document.getElementById('formOkAgain');
  if (okAgain) {
    okAgain.addEventListener('click', function () {
      form.reset();
      syncLeap();
      reqState = 'idle';
      syncReqBtn();
      showPanel(okPanel, false);
      showPanel(errPanel, false);
      form.name.focus();
    });
  }

  /* ==========================================================================
     5. 결제 — PG 연동 준비
     --------------------------------------------------------------------------
     지금은 PG 가맹·연동 전이라 준비 안내 모달을 띄웁니다.
     토스페이먼츠(또는 포트원) 계약이 끝나면 아래 PG 객체의 ready / clientKey 값만
     채우면 결제 버튼이 곧바로 실제 결제창을 엽니다. (요청 본문은 이미 규격에 맞춰
     buildPaymentRequest() 에서 만들어 둡니다.)
     ========================================================================== */
  var PLANS = {
    standard: { amount: 14900, name: { ko: '스탠다드 · 1장 요약', ja: 'スタンダード・1枚要約', en: 'Standard · 1-page summary' } },
    deluxe:   { amount: 26900, name: { ko: '디럭스 · 4페이지 정밀', ja: 'デラックス・4ページ精密', en: 'Deluxe · 4-page detailed' } },
    premium:  { amount: 44900, name: { ko: '프리미엄 · 4페이지 + 12개월', ja: 'プレミアム・4ページ＋12か月', en: 'Premium · 4 pages + 12 months' } }
  };

  var PG = {
    provider: 'toss',            // 'toss' | 'portone'
    ready: false,                // 가맹 심사·연동 완료 후 true 로 바꾸면 실제 결제창이 열립니다.
    clientKey: '',               // 토스페이먼츠 클라이언트 키 (결제 연동 키)
    toss: {
      successUrl: '/payment/success',
      failUrl: '/payment/fail'
    },
    portone: {
      storeId: '',
      channelKey: ''
    }
  };

  var lastRequest = null;

  function money(amount) {
    var n = Number(amount).toLocaleString('en-US');
    if (current === 'ja') return n + 'ウォン';
    if (current === 'en') return 'KRW ' + n;
    return n + '원';
  }

  function buildPaymentRequest(input) {
    var plan = PLANS[input.planId] || PLANS.deluxe;
    return {
      orderId: 'JIEUM-' + Date.now(),                  // 주문번호 (PG 규격: 6~64자)
      orderName: '지음당 2027 정미년 사주 리포트 — ' + (plan.name.ko || ''),
      planId: input.planId,
      amount: plan.amount,
      currency: 'KRW',
      method: input.method || 'card',                  // card | tosspay | kakaopay | naverpay
      customerName: input.customerName || '',
      customerContact: input.customerContact || '',
      meta: {
        birth: input.birth,
        calendar: input.calendar,
        leap: !!input.leap,
        birthTime: input.birthTime,
        note: input.note
      }
    };
  }

  function startPayment(input) {
    var req = buildPaymentRequest(input);
    lastRequest = req;
    req.planLabel = (PLANS[req.planId] || {}).name ? ((PLANS[req.planId].name[current]) || PLANS[req.planId].name.ko) : '';

    if (PG.ready && PG.provider === 'toss' && PG.clientKey && window.TossPayments) {
      var toss = window.TossPayments(PG.clientKey);
      toss.requestPayment({
        method: req.method === 'card' ? 'CARD' : req.method.toUpperCase(),
        amount: req.amount,
        orderId: req.orderId,
        orderName: req.orderName,
        customerName: req.customerName,
        successUrl: PG.toss.successUrl,
        failUrl: PG.toss.failUrl
      });
      return;
    }
    if (PG.ready && PG.provider === 'portone' && window.PortOne) {
      window.PortOne.requestPayment({
        storeId: PG.portone.storeId,
        channelKey: PG.portone.channelKey,
        paymentId: req.orderId,
        orderName: req.orderName,
        totalAmount: req.amount,
        currency: req.currency,
        payMethod: req.method === 'card' ? 'CARD' : 'EASY_PAY'
      });
      return;
    }
    openPayModal(req);
  }

  /* ---------- 결제 준비 안내 모달 ---------- */
  var payModal = document.getElementById('payModal');
  var payPlanName = document.getElementById('payPlanName');
  var payPlanAmount = document.getElementById('payPlanAmount');
  var payMethodEl = document.getElementById('payMethod');

  function methodLabel() {
    if (current === 'ja') return 'カード・かんたん決済';
    if (current === 'en') return 'Card · quick pay';
    return '카드 · 간편결제';
  }

  function renderPaySummary(req) {
    if (!req) return;
    var plan = PLANS[req.planId] || PLANS.deluxe;
    payPlanName.textContent = plan.name[current] || plan.name.ko;
    payPlanAmount.textContent = money(plan.amount);
    payMethodEl.textContent = methodLabel();
  }

  function openPayModal(req) {
    renderPaySummary(req);
    payModal.hidden = false;
    requestAnimationFrame(function () { payModal.classList.add('is-open'); });
    document.body.classList.add('no-scroll');
    document.getElementById('payModalClose').focus();
  }
  function hidePayModal() {
    payModal.classList.remove('is-open');
    document.body.classList.remove('no-scroll');
    setTimeout(function () { payModal.hidden = true; }, 300);
  }
  document.getElementById('payModalClose').addEventListener('click', hidePayModal);
  payModal.addEventListener('click', function (e) { if (e.target === payModal) hidePayModal(); });

  /* ==========================================================================
     6. 약관 · 개인정보 · 환불 모달
     ========================================================================== */
  var legalModal = document.getElementById('legalModal');
  var legalTitle = document.getElementById('legalTitle');
  var legalBody = document.getElementById('legalBody');
  var legalOpenKey = null;

  function docHtml(kind) {
    if (current === 'ko') {
      var src = document.getElementById('doc-' + kind);
      return src ? src.innerHTML : '';
    }
    var v = tr('legal.' + kind, current);
    if (v) return v;
    var ko = document.getElementById('doc-' + kind);
    return ko ? ko.innerHTML : '';
  }
  function docTitle(kind) {
    if (current === 'ko') {
      var ko = document.getElementById('doc-title-' + kind);
      return ko ? ko.textContent : '';
    }
    return tr('legal.title.' + kind, current) || '';
  }
  function openLegal(kind) {
    legalOpenKey = kind;
    legalTitle.textContent = docTitle(kind);
    legalBody.innerHTML = docHtml(kind);
    legalBody.scrollTop = 0;
    legalModal.hidden = false;
    requestAnimationFrame(function () { legalModal.classList.add('is-open'); });
    document.body.classList.add('no-scroll');
    document.getElementById('legalClose').focus();
  }
  function hideLegal() {
    legalModal.classList.remove('is-open');
    document.body.classList.remove('no-scroll');
    setTimeout(function () { legalModal.hidden = true; }, 300);
  }
  Array.prototype.forEach.call(document.querySelectorAll('[data-doc]'), function (b) {
    b.addEventListener('click', function () { openLegal(b.getAttribute('data-doc')); });
  });
  document.getElementById('legalClose').addEventListener('click', hideLegal);
  legalModal.addEventListener('click', function (e) { if (e.target === legalModal) hideLegal(); });

  /* ==========================================================================
     7. 키보드 · 초기화
     ========================================================================== */
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      if (!lb.hidden) hideLB();
      if (!payModal.hidden) hidePayModal();
      if (!legalModal.hidden) hideLegal();
      if (mmenu.classList.contains('is-open')) closeMenu();
    }
    if (!lb.hidden) {
      if (e.key === 'ArrowLeft') showLB(cur - 1);
      if (e.key === 'ArrowRight') showLB(cur + 1);
    }
  });

  collectEntries();
  captureMeta();
  initLang();
  syncLeap();

  /* 바깥(검증 스크립트 등)에서 언어·결제 상태를 확인할 수 있게 열어 둡니다. */
  window.JIEUM = {
    apply: applyLang,
    openLegal: openLegal,
    startPayment: startPayment,
    state: function () { return { lang: current, missing: missing.slice(), plans: PLANS, pgReady: PG.ready }; }
  };
})();
