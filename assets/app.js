/* ==========================================================================
   지음당 (知音堂 · JIEUMDANG) — 화면 동작
   --------------------------------------------------------------------------
   1. 다국어(KR/JP/EN/ZH) 엔진     2. 헤더·메뉴·등장 애니메이션
   3. 샘플 라이트박스               4. 의뢰 폼 검증
   5. 결제(PG 연동 준비)            6. 약관·개인정보·환불 모달
   ========================================================================== */
(function () {
  'use strict';

  /* ==========================================================================
     1. 다국어 엔진
     - 한국어는 HTML 원문을 그대로 캡처해 두고, JP/EN/ZH(繁體中文) 만 사전(assets/i18n.js)에서 가져옵니다.
     - 키가 없으면 한국어로 되돌아가고 window.JIEUM.state().missing 에 기록합니다.
     ========================================================================== */
  var DICT = window.JIEUM_I18N || {};
  var STORE_KEY = 'jieumdang.lang';
  var LANGS = ['ko', 'ja', 'en', 'zh'];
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

  /* 해외 SEO(hreflang)용 언어별 주소 — ko 는 기본 주소, en/ja 는 ?lang= 쿼리 주소 */
  var SITE_URL = 'https://jieumdang.vercel.app/';
  var OG_LOCALE = { ko: 'ko_KR', ja: 'ja_JP', en: 'en_US', zh: 'zh_TW' };
  function langUrl(lang) {
    return lang === 'ko' ? SITE_URL : SITE_URL + '?lang=' + lang;
  }
  function setUrlMeta(lang) {
    var canon = document.querySelector('link[rel="canonical"]');
    if (canon) canon.setAttribute('href', langUrl(lang));
    setMeta('og:url', langUrl(lang));
    setMeta('og:locale', OG_LOCALE[lang] || 'ko_KR');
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

    document.documentElement.setAttribute('lang', lang === 'ja' ? 'ja' : (lang === 'en' ? 'en' : (lang === 'zh' ? 'zh-Hant' : 'ko')));

    var title = lang === 'ko' ? koMeta.title : (tr('meta.title', lang) || koMeta.title);
    var desc = lang === 'ko' ? koMeta.desc : (tr('meta.desc', lang) || koMeta.desc);
    document.title = title;
    setMeta('description', desc);
    setMeta('og:title', title);
    setMeta('og:description', desc);
    setMeta('twitter:title', title);
    setMeta('twitter:description', desc);
    setUrlMeta(lang);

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
    updatePickSum();
  }

  function t(key) {
    var v = current === 'ko' ? null : tr(key, current);
    return v || '';
  }

  function initLang() {
    /* 언어 정하기: ① ?lang=en|ja|zh|ko 주소(검색엔진 hreflang, ?lang=zh-TW 도 zh 로 인식) ② 저장된 선택 ③ 기본 한국어.
       브라우저 언어 자동 감지는 쓰지 않는다 — 검색 로봇(영문 로케일)이 기본 주소 / 를 영어로 렌더해
       ?lang=en 과 같은 내용이 겹쳐 색인되기 때문. 언어 버튼으로 고른 값은 저장되어 그대로 유지된다. */
    var q = null;
    try { q = new URLSearchParams(window.location.search).get('lang'); } catch (err) { q = null; }
    q = q ? String(q).toLowerCase().slice(0, 2) : null;
    if (LANGS.indexOf(q) === -1) q = null;

    var saved = null;
    try { saved = window.localStorage.getItem(STORE_KEY); } catch (err) { saved = null; }
    if (LANGS.indexOf(saved) === -1) saved = null;

    applyLang(q || saved || 'ko');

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

  /* 표본 이미지 보호 — 우클릭·길게 누르기·드래그 저장 차단 */
  document.addEventListener('contextmenu', function (e) {
    var t = e.target;
    if (t && t.closest && t.closest('.shot, .lb, .lb__cap')) e.preventDefault();
  });
  document.addEventListener('dragstart', function (e) {
    var t = e.target;
    if (t && t.closest && t.closest('.shot, .lb')) e.preventDefault();
  });
  if (lbImg) lbImg.setAttribute('draggable', 'false');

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
     4. 의뢰 폼 — 주제별 등급 선택 · 조건부 입력
     ========================================================================== */
  var form = document.getElementById('orderForm');
  var planSel = document.getElementById('f-plan');
  var topicSel = document.getElementById('f-topic');
  var birth = document.getElementById('f-birth');
  var emailInput = document.getElementById('f-email');
  var leapWrap = document.getElementById('f-leap-wrap');
  var leapBox = document.getElementById('f-leap');
  var condLove = document.getElementById('cond-love');
  var condMoney = document.getElementById('cond-money');
  var condStudy = document.getElementById('cond-study');
  var relSel = document.getElementById('f-rel');
  var partnerNameInput = document.getElementById('f-partner-name');
  var partnerBirth = document.getElementById('f-partner-birth');
  var partnerLeapWrap = document.getElementById('f-partner-leap-wrap');
  var partnerLeapBox = document.getElementById('f-partner-leap');
  var partnerTimeSel = document.getElementById('f-partner-time');
  var purposeSel = document.getElementById('f-purpose');
  var resideWrap = document.getElementById('f-reside-wrap');
  var univInput = document.getElementById('f-univ');
  var condNaming = document.getElementById('cond-naming');
  var namingTypeSel = document.getElementById('f-naming-type');
  var surnameInput = document.getElementById('f-surname');
  var surnameHanjaInput = document.getElementById('f-surname-hanja');
  var currentNameInput = document.getElementById('f-current-name');
  var namingWishInput = document.getElementById('f-naming-wish');
  var pickSum = document.getElementById('pickSum');
  var pickSumText = document.getElementById('pickSumText');
  var topicCards = Array.prototype.slice.call(document.querySelectorAll('[data-topic-go]'));
  var tpPanels = Array.prototype.slice.call(document.querySelectorAll('[data-tpanel]'));

  /* 의뢰하기 계열 버튼은 섹션 맨 위가 아니라 실제 입력 폼 카드('의뢰 정보 입력') 상단에
     정확히 닿게 이동한다. 표본 이미지·웹폰트가 늦게 로딩되며 생기는 높이 변화나
     reveal 애니메이션 때문에 목적지가 밀려 FAQ 부근에 멈추는 문제를 막기 위해,
     계산한 위치로 스크롤한 뒤 250~350ms 뒤 실제 뷰포트 오차를 한 번 더 보정한다. */
  var orderScrollTimer = null;
  var orderScrollSeq = 0;

  function orderTarget() {
    return document.getElementById('orderForm') || document.getElementById('order');
  }

  /* 스티키 헤더(플로팅 필) 높이 — 스크롤 후 카드가 헤더에 가리지 않게 그만큼 비워 둔다. */
  function headerHeight() {
    if (!hdr) return 0;
    var r = hdr.getBoundingClientRect();
    return Math.max(r.height || 0, 56);
  }

  function orderGap() {
    return window.innerWidth <= 640 ? 8 : 12;
  }

  /* transform(등장 애니메이션 translateY)에 영향받지 않는 문서 기준 세로 위치 */
  function docTop(el) {
    var y = 0;
    var node = el;
    while (node) {
      y += node.offsetTop || 0;
      node = node.offsetParent;
    }
    return y;
  }

  /* CSS scroll-behavior:smooth 를 잠시 꺼서 즉시 이동 */
  function jumpTo(y) {
    var root = document.documentElement;
    var prev = root.style.scrollBehavior;
    root.style.scrollBehavior = 'auto';
    window.scrollTo(0, Math.max(0, Math.round(y)));
    root.style.scrollBehavior = prev;
  }

  /* 의뢰 폼 카드가 아직 reveal 전이면 translateY(14px)만큼 어긋난 위치가 측정되지 않게 먼저 보여 준다. */
  function revealNow(el) {
    if (!el || !el.hasAttribute || !el.hasAttribute('data-reveal')) return;
    el.style.transitionDelay = '0ms';
    el.style.transitionDuration = '0s';
    el.classList.add('is-in');
  }

  function orderFormY() {
    var target = orderTarget();
    if (!target) return 0;
    return Math.max(0, Math.round(docTop(target) - headerHeight() - orderGap()));
  }

  /* 실제 뷰포트에서 '의뢰 정보 입력' 카드 상단까지의 오차를 즉시 보정한다. */
  function correctOrderFormPosition() {
    var target = orderTarget();
    if (!target) return;
    var want = headerHeight() + orderGap();
    var diff = target.getBoundingClientRect().top - want;
    if (Math.abs(diff) < 1) return;
    var cur = window.scrollY || window.pageYOffset || document.documentElement.scrollTop || 0;
    var maxY = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    jumpTo(Math.min(maxY, cur + diff));
  }

  /* 웹폰트가 늦게 바뀌며 생기는 몇십 px 높이 변화까지, 사용자가 다른 곳으로
     스크롤하지 않은 경우에 한해 한 번 더 맞춘다. */
  function correctAfterFontsLoad(seq) {
    if (!document.fonts || !document.fonts.ready || document.fonts.status === 'loaded') return;
    document.fonts.ready.then(function () {
      if (seq !== orderScrollSeq) return;
      var target = orderTarget();
      if (!target) return;
      var diff = target.getBoundingClientRect().top - (headerHeight() + orderGap());
      if (Math.abs(diff) > 1 && Math.abs(diff) < 300) correctOrderFormPosition();
    });
  }

  function scrollToOrderForm() {
    var target = orderTarget();
    if (!target) return;
    revealNow(target);

    var y = orderFormY();
    var reduce = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    var seq = ++orderScrollSeq;
    clearTimeout(orderScrollTimer);

    if (reduce) {
      jumpTo(y);
      correctOrderFormPosition();
      return;
    }

    window.scrollTo({ top: y, left: 0, behavior: 'smooth' });

    /* 250~350ms 뒤 뷰포트 상단 오차 보정. 부드러운 스크롤이 아직 진행 중이면
       다 멈춘 뒤 같은 간격으로 확인하고, 그래도 남은 오차는 즉시 맞춘다. */
    var startedAt = Date.now();
    var lastY = window.pageYOffset;
    function settleAndCorrect() {
      if (seq !== orderScrollSeq) return;
      var cur = window.pageYOffset;
      if (cur !== lastY && Date.now() - startedAt < 2500) {
        lastY = cur;
        orderScrollTimer = setTimeout(settleAndCorrect, 150);
        return;
      }
      correctOrderFormPosition();
      correctAfterFontsLoad(seq);
    }
    orderScrollTimer = setTimeout(settleAndCorrect, 300);
  }

  /* 사용자가 직접 스크롤·터치·키를 누르면 예약된 보정을 취소한다. */
  ['wheel', 'touchstart', 'keydown'].forEach(function (evt) {
    window.addEventListener(evt, function () {
      orderScrollSeq++;
      clearTimeout(orderScrollTimer);
    }, { passive: true });
  });

  /* 헤더 '의뢰/리포트 의뢰', 히어로 '바로 의뢰하기', 모바일 메뉴, 푸터 등
     #orderForm 으로 가는 모든 링크를 가로채 정밀 스크롤을 적용한다. */
  Array.prototype.forEach.call(document.querySelectorAll('a[href="#orderForm"]'), function (a) {
    a.addEventListener('click', function (e) {
      e.preventDefault();
      if (mmenu && mmenu.classList.contains('is-open')) closeMenu();
      scrollToOrderForm();
    });
  });

  function optionByValue(v) {
    return Array.prototype.filter.call(planSel.options, function (o) { return o.value === v; })[0] || null;
  }

  /* 주제 카드 · 히어로 필 · 패널을 같은 주제로 맞춥니다. */
  function setTopic(topic, opts) {
    opts = opts || {};
    if (topic == null) topic = '';
    topicSel.value = topic;

    topicCards.forEach(function (card) {
      var on = card.getAttribute('data-topic-go') === topic;
      card.classList.toggle('is-on', on);
      card.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    tpPanels.forEach(function (p) {
      p.hidden = p.getAttribute('data-tpanel') !== topic;
    });

    applyPlanOptions(opts.plan);
    syncConditional();
  }

  function applyPlanOptions(want) {
    var topic = topicSel.value;
    var first = null;
    Array.prototype.forEach.call(planSel.options, function (o) {
      var show = !!topic && o.getAttribute('data-for') === topic;
      o.hidden = !show;
      o.disabled = !show;
      if (show && first === null) first = o;
    });

    var wanted = want ? optionByValue(want) : null;
    if (wanted && !wanted.disabled) planSel.value = wanted.value;
    else {
      var cur = optionByValue(planSel.value);
      if (!cur || cur.hidden || cur.disabled) planSel.value = first ? first.value : '';
    }

    setErr('f-plan', '');
    updatePickSum();
  }

  function syncConditional() {
    var t = topicSel.value;
    if (condLove) condLove.hidden = t !== 'love';
    if (condMoney) condMoney.hidden = t !== 'money';
    if (condStudy) condStudy.hidden = t !== 'study';
    if (condNaming) condNaming.hidden = t !== 'naming';
    if (resideWrap) {
      var p = purposeSel ? purposeSel.value : '';
      resideWrap.hidden = !(t === 'money' && (p === '이사' || p === '종합'));
    }
    updatePickSum();
  }

  function optionText(sel) {
    var o = sel && sel.options[sel.selectedIndex];
    return o ? o.textContent.replace(/^[①-⑤]\s*/, '').split(' — ')[0].trim() : '';
  }

  function updatePickSum() {
    var plan = PLANS[planSel.value];
    var topic = topicSel.value;
    Array.prototype.forEach.call(document.querySelectorAll('.plan'), function (card) {
      card.classList.toggle('is-on', !!plan && card.getAttribute('data-pk') === planSel.value);
    });
    if (!pickSum || !pickSumText) return;
    if (!topic || !plan) { pickSum.hidden = true; return; }
    pickSum.hidden = false;
    pickSumText.textContent = optionText(topicSel) + ' · ' + (plan.name[current] || plan.name.ko) +
      ' · ' + (plan.pages[current] || plan.pages.ko) + ' · ' + money(plan.amount);
  }

  /* 요금·구성 카드의 '사주 의뢰하기' — 주제·등급을 채우고 의뢰서로 이동 */
  Array.prototype.forEach.call(document.querySelectorAll('[data-pick]'), function (btn) {
    btn.addEventListener('click', function () {
      var pk = btn.getAttribute('data-pick');
      var plan = PLANS[pk];
      if (!plan) return;
      setTopic(plan.topic, { plan: pk });
      scrollToOrderForm();
      submitMode = 'email';
    });
  });

  /* 주제 카드의 '사주 의뢰하기' — 그 주제를 고르고 의뢰서로 바로 이동합니다. */
  topicCards.forEach(function (card) {
    card.addEventListener('click', function () {
      setTopic(card.getAttribute('data-topic-go'), {});
      scrollToOrderForm();
    });
  });
  Array.prototype.forEach.call(document.querySelectorAll('[data-tp-link]'), function (a) {
    a.addEventListener('click', function (e) {
      e.preventDefault();
      setTopic(a.getAttribute('data-tp-link'), {});
      var panel = document.getElementById('tierpanel');
      if (panel && panel.scrollIntoView) panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });

  if (topicSel) topicSel.addEventListener('change', function () { setErr('f-topic', ''); setTopic(topicSel.value, {}); });
  if (planSel) planSel.addEventListener('change', function () { setErr('f-plan', ''); updatePickSum(); });
  if (purposeSel) purposeSel.addEventListener('change', function () { setErr('f-purpose', ''); syncConditional(); });
  if (namingTypeSel) namingTypeSel.addEventListener('change', function () { setErr('f-naming-type', ''); setErr('f-surname-hanja', ''); });

  /* 생년월일 칸은 숫자만 입력해도 1992-08-17 형식으로 하이픈을 넣어 줍니다. */
  function formatBirthInput(el) {
    if (!el) return;
    var v = el.value.replace(/[^0-9]/g, '').slice(0, 8);
    if (v.length > 4) v = v.slice(0, 4) + '-' + v.slice(4);
    if (v.length > 7) v = v.slice(0, 7) + '-' + v.slice(7);
    el.value = v;
  }
  birth.addEventListener('input', function () { formatBirthInput(birth); });
  if (partnerBirth) partnerBirth.addEventListener('input', function () { formatBirthInput(partnerBirth); });

  function syncLeap() {
    var lunar = form.querySelector('input[name="cal"]:checked');
    var isLunar = !!lunar && lunar.value === 'lunar';
    leapWrap.classList.toggle('hidden', !isLunar);
    if (!isLunar) leapBox.checked = false;
  }
  Array.prototype.forEach.call(document.querySelectorAll('input[name="cal"]'), function (r) {
    r.addEventListener('change', syncLeap);
  });

  /* 상대방 양력/음력 — 음력일 때만 윤달 체크박스를 보여 줍니다(본인 칸과 같은 동작). */
  function syncPartnerLeap() {
    if (!partnerLeapWrap) return;
    var lunar = form.querySelector('input[name="partnerCal"]:checked');
    var isLunar = !!lunar && lunar.value === 'lunar';
    partnerLeapWrap.classList.toggle('hidden', !isLunar);
    if (!isLunar && partnerLeapBox) partnerLeapBox.checked = false;
  }
  Array.prototype.forEach.call(document.querySelectorAll('input[name="partnerCal"]'), function (r) {
    r.addEventListener('change', syncPartnerLeap);
  });

  /* 상대방 성별은 선택 입력 — 고른 값을 다시 누르면 선택을 해제할 수 있습니다. */
  Array.prototype.forEach.call(document.querySelectorAll('input[name="partnerGender"]'), function (r) {
    var wasChecked = false;
    function remember() { wasChecked = r.checked; }
    r.addEventListener('pointerdown', remember);
    r.addEventListener('keydown', function (e) { if (e.key === ' ' || e.key === 'Enter') remember(); });
    r.addEventListener('click', function () {
      if (wasChecked) { r.checked = false; wasChecked = false; }
    });
  });

  function setErr(id, msg) {
    var el = form.querySelector('[data-err="' + id + '"]');
    var input = document.getElementById(id);
    if (el) el.textContent = msg || '';
    if (input) {
      if (msg) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid');
    }
  }

  /* 달력에 실제로 존재하는 생년월일인지 확인합니다.
     1900년~올해, 1~12월, 그 달의 실제 일수(윤년 2/29 포함)를 벗어나거나 미래 날짜면 막습니다. */
  function checkBirthDate(v) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
    if (!m) return 'invalid';
    var y = parseInt(m[1], 10), mo = parseInt(m[2], 10), d = parseInt(m[3], 10);
    var now = new Date();
    var maxYear = now.getFullYear();
    if (y < 1900 || y > maxYear) return 'invalid';
    if (mo < 1 || mo > 12) return 'invalid';
    var leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
    var monthDays = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    if (d < 1 || d > monthDays[mo - 1]) return 'invalid';
    var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    var entered = new Date(y, mo - 1, d);
    if (entered.getTime() > today.getTime()) return 'future';
    return 'ok';
  }

  function validate() {
    var ok = true;
    var tid = topicSel.value;
    var plan = PLANS[planSel.value];

    if (!tid) { setErr('f-topic', t('err.topic') || '원하는 주제를 선택해 주세요.'); ok = false; }
    else setErr('f-topic', '');

    if (!plan || plan.topic !== tid) { setErr('f-plan', t('err.plan') || '등급을 선택해 주세요.'); ok = false; }
    else setErr('f-plan', '');

    if (!form.name.value.trim()) { setErr('f-name', t('err.name') || '이름 또는 호칭을 적어 주세요.'); ok = false; }
    else setErr('f-name', '');

    var gErr = form.querySelector('[data-err="f-gender"]');
    var seg = form.querySelector('.seg[data-seg="gender"]');
    if (!form.querySelector('input[name="gender"]:checked')) {
      if (gErr) gErr.textContent = t('err.gender') || '성별을 선택해 주세요. 대운(순행·역행) 계산에 꼭 필요합니다.';
      if (seg) seg.setAttribute('aria-invalid', 'true');
      ok = false;
    } else {
      if (gErr) gErr.textContent = '';
      if (seg) seg.removeAttribute('aria-invalid');
    }

    var bv = form.birth.value.trim();
    if (!bv) { setErr('f-birth', t('err.birthReq') || '생년월일을 적어 주세요.'); ok = false; }
    else if (!/^\d{4}-\d{2}-\d{2}$/.test(bv)) { setErr('f-birth', t('err.birthFmt') || '1992-08-17 형식으로 적어 주세요.'); ok = false; }
    else {
      var birthCheck = checkBirthDate(bv);
      if (birthCheck === 'invalid') { setErr('f-birth', t('err.birthInvalid') || '달력에 없는 날짜입니다. 생년월일을 다시 확인해 주세요.'); ok = false; }
      else if (birthCheck === 'future') { setErr('f-birth', t('err.birthFuture') || '아직 오지 않은 날짜입니다. 생년월일을 다시 확인해 주세요.'); ok = false; }
      else setErr('f-birth', '');
    }

    if (tid === 'love') {
      if (!relSel.value) { setErr('f-rel', t('err.rel') || '관계 유형을 골라 주세요.'); ok = false; }
      else setErr('f-rel', '');
      /* 상대방 정보(성별·생년월일·양력/음력·태어난 시간)는 모두 선택 입력입니다.
         생년월일을 적은 경우에만 달력에 있는 날짜인지 확인합니다. */
      var pv = partnerBirth ? partnerBirth.value.trim() : '';
      if (!pv) setErr('f-partner-birth', '');
      else if (!/^\d{4}-\d{2}-\d{2}$/.test(pv)) {
        setErr('f-partner-birth', t('err.birthFmt') || '1992-08-17 형식으로 적어 주세요.'); ok = false;
      } else {
        var pcheck = checkBirthDate(pv);
        if (pcheck === 'invalid') { setErr('f-partner-birth', t('err.birthInvalid') || '달력에 없는 날짜입니다. 생년월일을 다시 확인해 주세요.'); ok = false; }
        else if (pcheck === 'future') { setErr('f-partner-birth', t('err.birthFuture') || '아직 오지 않은 날짜입니다. 생년월일을 다시 확인해 주세요.'); ok = false; }
        else setErr('f-partner-birth', '');
      }
    }

    if (tid === 'money') {
      if (!purposeSel.value) { setErr('f-purpose', t('err.purpose') || '세부 목적을 골라 주세요.'); ok = false; }
      else setErr('f-purpose', '');
    }

    if (tid === 'study') {
      if (!univInput.value.trim()) { setErr('f-univ', t('err.univ') || '희망 대학과 캠퍼스를 적어 주세요.'); ok = false; }
      else setErr('f-univ', '');
    }

    if (tid === 'naming') {
      if (!namingTypeSel.value) { setErr('f-naming-type', t('err.namingType') || '구분을 골라 주세요.'); ok = false; }
      else setErr('f-naming-type', '');
      if (!surnameInput.value.trim()) { setErr('f-surname', t('err.surname') || '성씨를 적어 주세요.'); ok = false; }
      else setErr('f-surname', '');
      /* 성씨 한자는 수리격 계산에 필요합니다. 아호·예명은 성씨 없이 지을 수 있어 제외합니다. */
      if (namingTypeSel.value && namingTypeSel.value !== '아호·예명' && !surnameHanjaInput.value.trim()) {
        setErr('f-surname-hanja', t('err.surnameHanja') || '성씨의 한자를 적어 주세요. (예: 金)'); ok = false;
      } else setErr('f-surname-hanja', '');
    }

    /* 리포트(PDF)를 받아 보실 이메일 — 필수. 형식이 아니면 제출하지 않습니다. */
    var cv = emailInput ? emailInput.value.trim() : '';
    if (!cv) { setErr('f-email', t('err.emailReq') || '이메일 주소를 적어 주세요.'); ok = false; }
    else if (!/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(cv)) {
      setErr('f-email', t('err.emailFmt') || '이메일 주소 형식을 확인해 주세요. 예) name@mail.com'); ok = false;
    } else setErr('f-email', '');

    if (!document.getElementById('f-q').value.trim()) { setErr('f-q', t('err.question') || '가장 궁금한 점을 한 줄이라도 적어 주세요.'); ok = false; }
    else setErr('f-q', '');

    if (!form.agree.checked) { setErr('f-agree', t('err.agree') || '개인정보 수집·이용에 동의해 주세요.'); ok = false; }
    else setErr('f-agree', '');

    if (!ok) {
      var first = form.querySelector('[aria-invalid="true"]');
      if (first) first.focus();
    }
    return ok;
  }

  function readForm() {
    var tid = topicSel.value;
    var purpose = purposeSel ? purposeSel.value : '';
    /* 숨겨진 조건부 입력칸(예: 재물에서 목적을 이직으로 바꿔 숨은 '현재 거주 지역')은
       화면에 남은 이전 값이 있어도 전송 payload에 싣지 않습니다. */
    var resideActive = tid === 'money' && (purpose === '이사' || purpose === '종합') && !!(resideWrap && !resideWrap.hidden);
    var isLove = tid === 'love';
    var partner = {
      name: isLove && partnerNameInput ? partnerNameInput.value.trim() : '',
      gender: isLove ? ((form.querySelector('input[name="partnerGender"]:checked') || {}).value || '') : '',
      birth: isLove && partnerBirth ? partnerBirth.value.trim() : '',
      calendar: isLove ? ((form.querySelector('input[name="partnerCal"]:checked') || {}).value || 'solar') : 'solar',
      leap: isLove && partnerLeapBox ? partnerLeapBox.checked : false,
      time: isLove && partnerTimeSel ? partnerTimeSel.value : 'unknown'
    };
    return {
      planId: planSel.value,
      topicId: tid,
      gender: (form.querySelector('input[name="gender"]:checked') || {}).value || '',
      relationship: tid === 'love' && relSel ? relSel.value : '',
      partner: partner,
      purpose: tid === 'money' ? purpose : '',
      company: tid === 'money' && document.getElementById('f-company') ? document.getElementById('f-company').value.trim() : '',
      residence: resideActive && document.getElementById('f-reside') ? document.getElementById('f-reside').value.trim() : '',
      university: tid === 'study' && univInput ? univInput.value.trim() : '',
      namingType: tid === 'naming' && namingTypeSel ? namingTypeSel.value : '',
      surname: tid === 'naming' && surnameInput ? surnameInput.value.trim() : '',
      surnameHanja: tid === 'naming' && surnameHanjaInput ? surnameHanjaInput.value.trim() : '',
      currentName: tid === 'naming' && currentNameInput ? currentNameInput.value.trim() : '',
      namingWish: tid === 'naming' && namingWishInput ? namingWishInput.value.trim() : '',
      method: 'card',
      customerName: form.name.value.trim(),
      customerEmail: emailInput ? emailInput.value.trim() : '',
      birth: form.birth.value.trim(),
      calendar: (form.querySelector('input[name="cal"]:checked') || {}).value || 'solar',
      leap: leapBox.checked,
      birthTime: document.getElementById('f-time').value,
      note: document.getElementById('f-q').value.trim()
    };
  }

  /* 어떤 버튼으로 제출했는지. 엔터키처럼 submitter가 없는 경우에는
     '의뢰서 접수'(이메일 의뢰)를 기본으로 합니다. */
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
     4-b. 의뢰서 접수 — 지음당 자체 주문 API (/api/order)
     --------------------------------------------------------------------------
     Vercel Serverless(`api/order.js`)가 의뢰서 JSON 을 검증해 Upstash Redis 에
     저장합니다. FormSubmit 은 쓰지 않습니다(2026-12-21 500 장애로 전환).
     5분 감시(사이트 의뢰 감시)가 status=pending 주문을 확인합니다.
     ========================================================================== */
  var REQUEST_ENDPOINT = '/api/order'; // 지음당 자체 주문 API (Vercel Serverless + Upstash Redis)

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

  /* 운영(의뢰 메일 파이프라인)에서 읽기 쉬운 한국어 기준 이름 */
  var TOPIC_KO = {
    newyear: '2027 정미년 신년운세',
    love: '관계·2인 궁합 리포트',
    money: '재물·이직·사업·이사운',
    study: '학업·대학 진학운',
    naming: '작명·개명'
  };
  var TOPIC_LABEL = {
    newyear: { ko: '2027 정미년 신년운세', ja: '2027年 丁未 新年の運勢', en: '2027 Jeongmi New Year', zh: '2027 丁未年新年運勢' },
    love: { ko: '관계·2인 궁합 리포트', ja: '関係・二人の相性レポート', en: 'Relationship & two-person match', zh: '關係・雙人合婚報告' },
    money: { ko: '재물·이직·사업·이사운', ja: '財運・転職・事業・引越し運', en: 'Wealth, career & move', zh: '財運・轉職・創業・搬遷運' },
    study: { ko: '학업·대학 진학운', ja: '学業・大学進学運', en: 'Study & university admission', zh: '學業・大學升學運' },
    naming: { ko: '작명·개명 (좋은 이름 짓기)', ja: '名付け・改名（良い名前づくり）', en: 'Naming & rename (good name)', zh: '命名・改名（取個好名字）' }
  };

  function planLabel(planId) {
    var plan = PLANS[planId] || PLANS.ny_standard;
    return (plan.name[current] || plan.name.ko) + ' · ' + (plan.pages[current] || plan.pages.ko) + ' — ' + money(plan.amount);
  }

  function timeLabel(v) {
    if (!v || v === 'unknown') return messageFor('form.timeUnknown', '모름 — 삼주로 풀이');
    return v;
  }

  function calLabel(cal, leap) {
    if (cal === 'lunar') {
      return current === 'ko' ? (leap ? '음력 (윤달)' : '음력') : messageFor('form.lunar', '음력') + (leap ? ((current === 'ja' || current === 'zh') ? '（閏月）' : ' (leap month)') : '');
    }
    return messageFor('form.solar', '양력');
  }

  /* 상대방 정보 요약 — 메일 파이프라인(mailparse.py)이 한 칸에서도 읽을 수 있도록
     한국어 기준 표기로 만듭니다. 예) "여성 · 1993-04-02 · 음력 (윤달) · 시간 모름" */
  function partnerSummary(p) {
    if (!p || !p.birth) return '';
    var parts = [];
    if (p.gender) parts.push(p.gender === 'male' ? '남성' : '여성');
    parts.push(p.birth);
    parts.push(p.calendar === 'lunar' ? (p.leap ? '음력 (윤달)' : '음력') : '양력');
    parts.push(p.time && p.time !== 'unknown' ? p.time : '시간 모름');
    return parts.join(' · ');
  }

  function requestPayload(d) {
    var langName = { ko: '한국어 (ko)', ja: '日本語 (ja)', en: 'English (en)', zh: '繁體中文 (zh-TW)' }[current] || current;
    var topicName = TOPIC_LABEL[d.topicId] ? (current === 'ko' ? TOPIC_LABEL[d.topicId].ko : (TOPIC_LABEL[d.topicId][current] || TOPIC_LABEL[d.topicId].ko)) : '(선택 안 함)';
    var plan = PLANS[d.planId] || PLANS.ny_standard;
    var payload = {
      '접수경로': '지음당 의뢰서 (홈페이지 폼)',
      '이름': d.customerName,
      '성별': d.gender === 'male' ? '남성' : '여성',
      '생년월일': d.birth,
      '양력/음력': calLabel(d.calendar, d.leap),
      '태어난시간': timeLabel(d.birthTime),
      '주제': d.topicId ? (TOPIC_KO[d.topicId] || topicName) : '(선택 안 함)',
      '선택상품': planLabel(d.planId),
      '이메일': d.customerEmail,
      '궁금한점': d.note || '(적지 않음)',
      '언어': langName,
      '_subject': '지음당 의뢰서 — ' + d.customerName + ' · ' + (TOPIC_KO[d.topicId] || '주제 미선택') + ' · ' + plan.name.ko,
      '_template': 'table',
      '_captcha': 'false',
      '_honey': ''
    };
    if (d.topicId === 'love') {
      if (d.relationship) payload['관계유형'] = d.relationship;
      var p = d.partner || {};
      var hasBirth = !!p.birth;
      var hasAny = hasBirth || !!p.name || !!p.gender || (!!p.time && p.time !== 'unknown');
      payload['상대방정보여부'] = hasBirth ? '상대방 생년월일시 기재됨'
        : (hasAny ? '일부만 기재 (생년월일 미기재)' : '미기재 (모름 또는 비워 둠)');
      if (p.name) payload['상대방이름'] = p.name;
      if (hasBirth) {
        payload['상대방성별'] = p.gender === 'male' ? '남성' : (p.gender === 'female' ? '여성' : '미선택');
        payload['상대방생년월일'] = p.birth;
        payload['상대방양력음력'] = calLabel(p.calendar, p.leap);
        payload['상대방태어난시간'] = timeLabel(p.time);
        /* 기존 메일 파이프라인(mailparse.py) 호환용 요약값 */
        payload['상대방생년월일시'] = partnerSummary(p);
      }
    }
    if (d.topicId === 'money') {
      if (d.purpose) payload['세부유형'] = d.purpose;
      if (d.company) payload['회사/상호명'] = d.company;
      if (d.residence) payload['현재거주지역'] = d.residence;
    }
    if (d.topicId === 'study' && d.university) {
      payload['대학/캠퍼스'] = d.university;
    }
    if (d.topicId === 'naming') {
      if (d.namingType) payload['작명구분'] = d.namingType;
      if (d.surname) payload['성씨(한글)'] = d.surname;
      if (d.surnameHanja) payload['성씨(한자)'] = d.surnameHanja;
      if (d.currentName) payload['현재이름'] = d.currentName;
      if (d.namingWish) payload['희망이미지/돌림자/피할글자'] = d.namingWish;
    }
    if (/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(d.customerEmail)) payload._replyto = d.customerEmail;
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
      '성별: ' + (d.gender === 'male' ? '남성' : '여성'),
      '생년월일: ' + d.birth,
      '양력 / 음력: ' + calLabel(d.calendar, d.leap),
      '태어난 시간: ' + timeLabel(d.birthTime),
      '이메일: ' + d.customerEmail,
      '원하는 주제: ' + (TOPIC_KO[d.topicId] || '(선택 안 함)'),
      '선택 상품: ' + planLabel(d.planId),
      '궁금한 점: ' + (d.note || '(적지 않음)')
    ];
    if (d.relationship) lines.push('관계 유형: ' + d.relationship);
    if (d.partner && (d.partner.name || d.partner.birth)) {
      if (d.partner.name) lines.push('상대방 이름: ' + d.partner.name);
      if (d.partner.birth) {
        if (d.partner.gender) lines.push('상대방 성별: ' + (d.partner.gender === 'male' ? '남성' : '여성'));
        lines.push('상대방 생년월일: ' + d.partner.birth);
        lines.push('상대방 양력 / 음력: ' + calLabel(d.partner.calendar, d.partner.leap));
        lines.push('상대방 태어난 시간: ' + timeLabel(d.partner.time));
      }
    }
    if (d.purpose) lines.push('세부 목적: ' + d.purpose);
    if (d.company) lines.push('회사/상호명: ' + d.company);
    if (d.residence) lines.push('현재 거주 지역: ' + d.residence);
    if (d.university) lines.push('대학/캠퍼스: ' + d.university);
    if (d.namingType) lines.push('작명 구분: ' + d.namingType);
    if (d.surname) lines.push('성씨(한글): ' + d.surname);
    if (d.surnameHanja) lines.push('성씨(한자): ' + d.surnameHanja);
    if (d.currentName) lines.push('현재 이름: ' + d.currentName);
    if (d.namingWish) lines.push('희망 이미지·돌림자·피할 글자: ' + d.namingWish);
    var subject = '지음당 의뢰서 — ' + d.customerName + ' · ' + (TOPIC_KO[d.topicId] || '주제 미선택');
    errMail.setAttribute('href', 'mailto:jieumdang@gmail.com?subject=' + encodeURIComponent(subject) +
      '&body=' + encodeURIComponent(lines.join('\n')));
  }

  function sendRequest(d) {
    reqState = 'sending';
    submitting = true;
    syncReqBtn();
    showPanel(okPanel, false);
    showPanel(errPanel, false);
    setErrMail(d);

    /* 페이지 이동 없이 JSON POST — 성공하면 접수 완료 패널(#formOk),
       실패하면 오류 패널(#formErr)을 보여 줍니다. */
    var ctrl = null, timer = null;
    try {
      if (window.AbortController) {
        ctrl = new AbortController();
        timer = setTimeout(function () { try { ctrl.abort(); } catch (err) {} }, 15000);
      }
    } catch (err) { ctrl = null; }

    var opts = {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
      body: JSON.stringify({ source: 'web', fields: requestPayload(d) }),
      credentials: 'same-origin'
    };
    if (ctrl) opts.signal = ctrl.signal;

    fetch(REQUEST_ENDPOINT, opts).then(function (res) {
      return res.json().catch(function () { return null; }).then(function (data) {
        if (!res.ok || !data || data.ok !== true) throw new Error('order_failed');
        return data;
      });
    }).then(function () {
      reqState = 'sent';
      syncReqBtn();
      showPanel(errPanel, false);
      showPanel(okPanel, true);
      setTimeout(function () {
        if (okPanel && okPanel.scrollIntoView) okPanel.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }, 80);
    }).catch(function () {
      reqState = 'idle';
      submitting = false;
      syncReqBtn();
      showPanel(okPanel, false);
      showPanel(errPanel, true);
      setTimeout(function () {
        if (errPanel && errPanel.scrollIntoView) errPanel.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }, 80);
    }).then(function () { if (timer) clearTimeout(timer); });
  }

  /* (이전 FormSubmit 시절의) ?sent=1 주소로 들어온 경우에도 접수 완료를 보여 줍니다. */
  function checkSent() {
    if (!/[?&]sent=1(?:&|$)/.test(location.search)) return;
    reqState = 'sent';
    syncReqBtn();
    showPanel(errPanel, false);
    showPanel(okPanel, true);
    try { history.replaceState(null, '', location.pathname + location.hash); } catch (err) { /* 무시 */ }
    setTimeout(function () {
      if (okPanel && okPanel.scrollIntoView) okPanel.scrollIntoView({ block: 'center', behavior: 'smooth' });
      if (form && form.scrollIntoView) form.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }, 120);
  }

  var okAgain = document.getElementById('formOkAgain');
  if (okAgain) {
    okAgain.addEventListener('click', function () {
      form.reset();
      syncLeap();
      syncPartnerLeap();
      setTopic('newyear', {});
      ['f-topic', 'f-plan', 'f-name', 'f-birth', 'f-email', 'f-q', 'f-agree', 'f-rel', 'f-partner-birth', 'f-purpose', 'f-univ', 'f-naming-type', 'f-surname', 'f-surname-hanja'].forEach(function (id) { setErr(id, ''); });
      var gErr = form.querySelector('[data-err="f-gender"]');
      if (gErr) gErr.textContent = '';
      var seg = form.querySelector('.seg[data-seg="gender"]');
      if (seg) seg.removeAttribute('aria-invalid');
      reqState = 'idle';
      submitting = false;
      syncReqBtn();
      showPanel(okPanel, false);
      showPanel(errPanel, false);
      form.name.focus();
    });
  }

  /* ==========================================================================
     4-c. 무통장 입금 계좌번호 원클릭 복사 (KR)
     --------------------------------------------------------------------------
     의뢰 폼 결제 안내와 접수 완료 화면에 있는 [data-copy-account] 버튼을
     누르면 계좌번호를 클립보드에 넣고 잠시 '복사됨' 으로 바꿔 보여 줍니다.
     ========================================================================== */
  function legacyCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-1000px';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, ta.value.length);
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (err) { ok = false; }
    document.body.removeChild(ta);
    return ok;
  }

  Array.prototype.forEach.call(document.querySelectorAll('[data-copy-account]'), function (btn) {
    var label = btn.textContent;
    btn.addEventListener('click', function () {
      var num = btn.getAttribute('data-copy-account') || '';
      if (!num) return;
      var done = function () {
        btn.textContent = '복사됨';
        btn.classList.add('is-copied');
        clearTimeout(btn._copyTimer);
        btn._copyTimer = setTimeout(function () {
          btn.textContent = label;
          btn.classList.remove('is-copied');
        }, 1800);
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(num).then(done, function () { if (legacyCopy(num)) done(); });
      } else if (legacyCopy(num)) {
        done();
      }
    });
  });

  /* ==========================================================================
     5. 결제 — PG 연동 준비
     --------------------------------------------------------------------------
     지금은 PG 가맹·연동 전이라 준비 안내 모달을 띄웁니다.
     토스페이먼츠(또는 포트원) 계약이 끝나면 아래 PG 객체의 ready / clientKey 값만
     채우면 결제 버튼이 곧바로 실제 결제창을 엽니다. (요청 본문은 이미 규격에 맞춰
     buildPaymentRequest() 에서 만들어 둡니다.)
     ========================================================================== */
  var PLANS = {
    ny_lite:     { topic: 'newyear', amount: 9900,  pages: { ko: '총 10~12쪽', ja: '全10〜12ページ', en: '10–12 pages', zh: '共 10–12 頁' },
                   name: { ko: '라이트', ja: 'ライト', en: 'Lite', zh: '輕量版' } },
    ny_standard: { topic: 'newyear', amount: 24900, pages: { ko: '총 24~25쪽', ja: '全24〜25ページ', en: '24–25 pages', zh: '共 24–25 頁' },
                   name: { ko: '스탠다드', ja: 'スタンダード', en: 'Standard', zh: '標準版' } },
    ny_premium:  { topic: 'newyear', amount: 49000, pages: { ko: '총 35~40쪽', ja: '全35〜40ページ', en: '35–40 pages', zh: '共 35–40 頁' },
                   name: { ko: '프리미엄', ja: 'プレミアム', en: 'Premium', zh: '尊榮版' } },
    mt_single:   { topic: 'love', amount: 15000, pages: { ko: '총 18~20쪽', ja: '全18〜20ページ', en: '18–20 pages', zh: '共 18–20 頁' },
                   name: { ko: '단일 구성', ja: '単一プラン', en: 'One plan', zh: '單一方案' } },
    wm_single:   { topic: 'money', amount: 9900,  pages: { ko: '총 10~12쪽', ja: '全10〜12ページ', en: '10–12 pages', zh: '共 10–12 頁' },
                   name: { ko: '단일 구성', ja: '単一プラン', en: 'One plan', zh: '單一方案' } },
    st_single:   { topic: 'study', amount: 9900,  pages: { ko: '총 10~12쪽', ja: '全10〜12ページ', en: '10–12 pages', zh: '共 10–12 頁' },
                   name: { ko: '단일 구성', ja: '単一プラン', en: 'One plan', zh: '單一方案' } },
    nm_deluxe:   { topic: 'naming', amount: 29000, pages: { ko: '총 10~12쪽', ja: '全10〜12ページ', en: '10–12 pages', zh: '共 10–12 頁' },
                   name: { ko: '디럭스', ja: 'デラックス', en: 'Deluxe', zh: '豪華版' } },
    nm_premium:  { topic: 'naming', amount: 59000, pages: { ko: '총 16~20쪽', ja: '全16〜20ページ', en: '16–20 pages', zh: '共 16–20 頁' },
                   name: { ko: '프리미엄', ja: 'プレミアム', en: 'Premium', zh: '尊榮版' } }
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
    if (current === 'zh') return n + '韓元';
    return n + '원';
  }

  function buildPaymentRequest(input) {
    var plan = PLANS[input.planId] || PLANS.ny_standard;
    return {
      orderId: 'JIEUM-' + Date.now(),                  // 주문번호 (PG 규격: 6~64자)
      orderName: '지음당 사주 리포트 — ' + (plan.name.ko || '') + (input.topicId && TOPIC_KO[input.topicId] ? ' · ' + TOPIC_KO[input.topicId] : ''),
      planId: input.planId,
      amount: plan.amount,
      currency: 'KRW',
      method: input.method || 'card',                  // card | tosspay | kakaopay | naverpay
      customerName: input.customerName || '',
      customerEmail: input.customerEmail || '',
      meta: {
        topic: input.topicId || '',
        gender: input.gender || '',
        partner: partnerSummary(input.partner),
        partnerName: input.partner ? input.partner.name : '',
        partnerGender: input.partner ? input.partner.gender : '',
        partnerBirth: input.partner ? input.partner.birth : '',
        partnerCalendar: input.partner ? input.partner.calendar : '',
        partnerTime: input.partner ? input.partner.time : '',
        birth: input.birth,
        calendar: input.calendar,
        leap: !!input.leap,
        birthTime: input.birthTime,
        note: input.note,
        namingType: input.namingType || '',
        surname: input.surname || '',
        surnameHanja: input.surnameHanja || '',
        currentName: input.currentName || '',
        namingWish: input.namingWish || ''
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
    if (current === 'zh') return '信用卡 · 快速付款';
    return '카드 · 간편결제';
  }

  function renderPaySummary(req) {
    if (!req) return;
    var plan = PLANS[req.planId] || PLANS.ny_standard;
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
  var payModalGoForm = document.getElementById('payModalGoForm');
  if (payModalGoForm) {
    payModalGoForm.addEventListener('click', function () {
      hidePayModal();
      setTimeout(scrollToOrderForm, 80);
    });
  }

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
  syncPartnerLeap();
  setTopic(topicSel.value || 'newyear', {});
  setTopic(topicSel.value || 'newyear', { plan: planSel.value });
  checkSent();

  /* 주소에 #orderForm 이 붙은 채 처음 열린 경우에도 폼 카드 상단으로 정확히 맞춘다. */
  if (location.hash === '#orderForm' || location.hash === '#order') {
    setTimeout(scrollToOrderForm, 60);
    window.addEventListener('load', function () { setTimeout(scrollToOrderForm, 60); });
  }

  /* 바깥(검증 스크립트 등)에서 언어·결제 상태를 확인할 수 있게 열어 둡니다. */
  window.JIEUM = {
    apply: applyLang,
    openLegal: openLegal,
    startPayment: startPayment,
    selectTopic: setTopic,
    readForm: readForm,
    validate: validate,
    payload: requestPayload,
    state: function () {
      return { lang: current, missing: missing.slice(), plans: PLANS, pgReady: PG.ready,
               topic: topicSel ? topicSel.value : '', plan: planSel ? planSel.value : '' };
    }
  };
})();
