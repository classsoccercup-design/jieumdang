/* ==========================================================================
   지음당 (知音堂) — 히어로 광고 영상 소리 토글
   --------------------------------------------------------------------------
   · 기본은 음소거 자동 재생(muted autoplay loop playsinline)
   · 카드 모서리 버튼으로 소리만 켜고 끈다.
   · 버튼 라벨(🔊 소리 켜기 / 🔇 음소거)은 i18n 엔진이 [data-t]로 번역하고,
     이 스크립트는 .is-on 클래스와 aria-pressed 만 바꾼다.
   ========================================================================== */
(function () {
  'use strict';

  var video = document.getElementById('heroVideo');
  var btn = document.getElementById('heroVideoSound');
  if (!video || !btn) return;

  function sync() {
    var on = !video.muted;
    btn.classList.toggle('is-on', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  }

  function tryPlay() {
    var p = video.play();
    if (p && typeof p.catch === 'function') p.catch(function () {});
  }

  btn.addEventListener('click', function () {
    video.muted = !video.muted;
    if (!video.muted) tryPlay();
    sync();
  });

  video.addEventListener('volumechange', sync);

  // 자동 재생 시작. 일부 브라우저(저전력 모드 등)가 막으면 첫 입력 때 한 번 더 시도한다.
  sync();
  if (video.paused) {
    tryPlay();
    var kick = function () {
      if (video.paused) tryPlay();
      window.removeEventListener('pointerdown', kick, true);
      window.removeEventListener('touchstart', kick, true);
      window.removeEventListener('keydown', kick, true);
    };
    window.addEventListener('pointerdown', kick, true);
    window.addEventListener('touchstart', kick, true);
    window.addEventListener('keydown', kick, true);
  }
})();
