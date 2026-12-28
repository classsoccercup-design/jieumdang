# 지음당 · 2027 정미년 사주풀이 홈페이지 (KR · JP · EN · ZH)

크몽 「2027 정미년 신년운세 사주 PDF 리포트」 판매를 위한 **원페이지 랜딩형 홈페이지**입니다.
HTML/CSS/JS 만으로 만들었고 외부 라이브러리·CDN을 쓰지 않습니다. 폰트·이미지·스크립트가 모두 `assets/` 안에 있어
폴더째 올리면 그대로 동작합니다.

- 브랜드: **지음당 / 知音堂 · JIEUMDANG**
- 언어: **한국어(KR) · 日本語(JP) · English(EN) · 繁體中文(繁中)** — 상단 오른쪽 `KR JP EN 繁中` 버튼 또는 `?lang=zh`(`?lang=zh-TW` 도 인식)로 전환
- 결제: **홈페이지 바로 결제(카드·간편결제)는 "준비 중"** 상태로 표시하고, 지금은 **크몽 안전결제**(`https://kmong.com/gig/921398`)와 무통장 입금(전북은행)·해외 PayPal로 결제합니다
- 푸터: 사업자 정보 + **이용약관 · 개인정보처리방침 · 환불규정** 모달 (PG 심사 요건 반영)

## `/mini/` — 사주 미니앱 웹 버전

`https://jieumdang.vercel.app/mini/` 는 앱인토스 미니앱 「지음당 사주운세」를 일반 웹에서도 쓰도록
다시 빌드한 것입니다(와플 `waffleweb.co` 등록용). 소스는 `/workspace/apps-in-toss-jieumdang/` 에 하나로
두고, 웹 빌드만 이 폴더의 `mini/` 로 나옵니다. **이 폴더는 빌드 산출물이므로 직접 고치지 마세요.**

```bash
# 이 작업 환경엔 node가 PATH에 없어서, 받아 둔 런타임을 앞에 붙입니다.
export PATH=/workspace/.node/x/node-v26.15.0-linux-x64/bin:$PATH
cd /workspace/apps-in-toss-jieumdang
npm run build:web     # vite build --config vite.web.config.ts --mode web → ../saju-deploy/mini/
cd /workspace/saju-deploy && git add mini && git commit -m "미니사주 웹 빌드" && git push origin main
```

- 앱인토스 SDK(`@apps-in-toss/web-framework`)는 `src/web/bridge-shim.ts` 로 대체됩니다
  (Storage→localStorage, SafeArea/Screen/Analytics/graniteEvent→브라우저 no-op).
- `base` 는 `/mini/` 이고, 리포트 탭의 토스 안내 문구 대신 지음당 홈페이지·메일 안내가 나옵니다.
- 만세력 계산은 미니앱과 같은 `manseryeok` 2.0.0 (KASI 데이터) 입니다.

## 여는 방법

- `index.html` 을 더블클릭하면 바로 열립니다. (이미지·폰트·스크립트가 `assets/` 안에 함께 있음)
- 로컬 서버로 볼 때: `python3 -m http.server 8000` → `http://localhost:8000`
- 확인한 환경: Chromium (1440px PC, 390px 모바일), 한국어·일본어·영어 3개 언어

## 파일 구조

```
saju-homepage/
├─ index.html                     # 마크업 + CSS (단일 파일)
├─ README.md
└─ assets/
   ├─ i18n.js                     # 일본어·영어 번역 사전 + 법적 고지 원문(JA/EN)
   ├─ app.js                      # 언어 전환 엔진 · 폼 검증 · 결제 · 모달
   ├─ fonts/
   │  ├─ NotoSerifKR.woff2        # 제목용 명조 (한국어 서브셋)
   │  ├─ NotoSansKR.woff2         # 본문용 고딕 (한국어 서브셋)
   │  ├─ NotoSerifJP-subset.woff2 # 일본어·한자 보조 명조 (페이지에 쓰인 글자만)
   │  └─ NotoSansJP-subset.woff2  # 일본어·한자 보조 고딕
   └─ img/
      ├─ sample-cover.png         # 히어로 표지
      ├─ sample-4p-p1.png         # 샘플 1페이지 (표지·의뢰인 정보·목차)
      ├─ sample-summary.png       # 샘플 1장 요약
      ├─ sample-page3.png         # 샘플 3페이지 (총운·영역별)
      ├─ sample-page4.png         # 샘플 4페이지 (월별 흐름표·실천 가이드)
      └─ logo-eden.png            # 파비콘
```

## 다국어 방식 (수정할 때)

1. 한국어는 `index.html` 의 원문이 그대로 쓰입니다. 문구를 고치려면 HTML 을 고치면 됩니다.
2. 일본어·영어는 `assets/i18n.js` 의 `ja` / `en` 객체에서 고칩니다.
   키 이름은 HTML 의 `data-t="..."`(텍스트) · `data-th="..."`(HTML 조각) · `data-t-ph`(placeholder) ·
   `data-t-aria`(aria-label) · `data-t-alt`(alt) 와 같습니다.
3. 새 문구를 추가할 때는 HTML 에 `data-t="새키"` 를 달고 `i18n.js` 의 ja/en 에 같은 키를 넣으면 됩니다.
   번역이 없으면 한국어로 표시되고, 검증 스크립트가 누락 키를 알려 줍니다.
4. 브랜드 표기: 한국어 `지음당` / 부제 `知音堂 · JIEUMDANG`, 일본어 `知音堂` / 부제 `JIEUMDANG`,
   영어 `JIEUMDANG` / 부제 `知音堂` (키: `brand.name`, `brand.sub`).
5. 언어 선택은 `localStorage` 에 저장되고, 처음 방문 시 브라우저 언어(ja/en)를 감지합니다.

## 결제 (PG 연동 준비 상태)

- 의뢰 신청 폼 아래에 결제 버튼 두 개가 나란히 있습니다.
  * **홈페이지 바로 결제 (카드 · 간편결제)** — 지금은 `준비 중` 배지가 붙어 있고, 누르면 "홈페이지 카드 결제는 준비 중" 안내 모달이 뜨며 크몽 결제 버튼이 함께 나옵니다.
  * **크몽에서 결제하기** — 크몽 승인 상품 `https://kmong.com/gig/921398` 로 새 탭 이동(2026-12-23 승인 반영).
- 해외 카드 결제(Visa · Mastercard · JCB)는 의뢰 섹션에 `준비 중` 으로 표시해 두었고, 지금은 PayPal로 결제합니다 (키: `pay.overseas`).
- PG 연동이 끝나면 `assets/app.js` 의 아래 값만 채우면 버튼이 곧바로 실제 결제창을 엽니다.

```js
var PG = {
  provider: 'toss',        // 'toss' | 'portone'
  ready: false,            // ← true 로 바꾸면 실제 결제창이 열립니다
  clientKey: '',           // 토스페이먼츠 클라이언트 키
  toss: { successUrl: '/payment/success', failUrl: '/payment/fail' },
  portone: { storeId: '', channelKey: '' }
};
```

- 결제 요청 본문은 `buildPaymentRequest()` 가 PG 규격(orderId · orderName · amount · currency · customerName)에 맞춰 만듭니다.
  금액은 `PLANS` 의 값(라이트 9,900 / 스탠다드 24,900 / 프리미엄 49,000원 등)에서 오므로 폼에서 고른 상품과 어긋나지 않습니다.
- 결제 성공/실패 페이지(`successUrl`·`failUrl`)와 서버 검증(승인 API)은 PG 계약 후 붙이면 됩니다.
- 사업자등록·통신판매업 신고가 끝난 뒤 `PG.ready = true` 로 전환하는 순서를 권합니다.

## 실제 오픈 전에 채울 것

1. **사업자 정보 (푸터)** — 지금은 상호 `지음당`, 대표자 `이석민` 만 채워져 있고 나머지는 자리표시자입니다.
   사업자등록증 기준으로 아래를 바꿔 주세요. (키: `ft.biz.*`)
   - 사업자등록번호 `000-00-00000`
   - 통신판매업신고번호 `제2026-○○○-0000호`
   - 주소 `서울특별시 ○○구 ○○로 00, 0층`
2. **크몽 상품 URL** — `https://kmong.com/gig/921398` 로 연결되어 있습니다(의뢰 섹션 결제 버튼, 결제 모달, 푸터 3곳).
3. **약관 시행일** — 푸터·모달 하단 `시행일 2026년 12월 1일` (키: `legal.foot`).
4. **가격·기간** — 홈페이지 요금표와 크몽 등록안이 같아야 합니다(라이트 9,900 / 스탠다드 24,900 / 프리미엄 49,000원, 궁합 15,000원, 재물·학업 9,900원, 작명·개명 디럭스 29,000 / 프리미엄 59,000원; 제작 기간 라이트 12시간, 그 외 1일).
5. **문의 메일** — `jieumdang@gmail.com` (푸터·FAQ·약관).

## 검증 · 스크린샷

```bash
TMPDIR=/workspace/.tmp PLAYWRIGHT_BROWSERS_PATH=/workspace/.browsers \
LD_LIBRARY_PATH=/workspace/.libs python3 scripts/shoot_saju.py
```

스크립트가 확인하는 것: 콘솔 에러 0 · 실패 요청 0 · 깨진 이미지 0 · 가로 스크롤/텍스트 잘림 없음 ·
KR/JP/EN 전환 시 `<html lang>`·제목·핵심 문구 일치 · 번역 누락 0 · 결제 모달 금액 · 폼 검증 ·
약관 모달 · 라이트박스 · 모바일 헤더/언어 버튼.

산출물:

| 파일 | 내용 |
|---|---|
| `downloads/saju_jieumdang_ko.png` | 한국어 히어로 |
| `downloads/saju_jieumdang_jp.png` | 일본어 히어로 |
| `downloads/saju_jieumdang_en.png` | 영어 히어로 |
| `downloads/saju_jieumdang_pay_section.png` | 결제 버튼 · 신청 폼 · 푸터 |
| `downloads/saju_jieumdang_full_{ko,jp,en}.png` | 언어별 전체 페이지 (참고) |
| `downloads/saju_jieumdang_mobile_full.png` | 모바일 전체 페이지 (참고) |
| `downloads/saju_jieumdang_qa.json` | 검증 결과 원본 |

## 참고

- 폰트는 Google Fonts의 **Noto Sans KR / Noto Serif KR · Noto Sans JP / Noto Serif JP** (SIL Open Font License 1.1)로 상업적 사용이 가능합니다.
  일본어 서체는 페이지에 쓰인 글자만 남긴 서브셋입니다. 일본어 문구를 크게 늘리면 서브셋을 다시 만들어야 그 글자가 서체 그대로 나옵니다.
- 샘플 속 인물(김서연 · 1992.08.17 · 시간 미상)은 상품 소개용 가상 인물이며, 페이지 하단에 그 사실을 표기했습니다.
- 사주 풀이는 참고 자료이며 의료·법률·투자 판단을 대신하지 않는다는 고지를 푸터에 넣었습니다.
