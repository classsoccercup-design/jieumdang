/*!
 * 지음당 1:1 채팅 위젯 · jieumdang-chat.js (v1.0)
 * 외부 의존성 없음. <script src=".../jieumdang-chat.js" data-endpoint="/api/chat" defer></script>
 * - data-endpoint : Vercel Serverless (/api/chat). 비우면 데모 모드로 동작합니다.
 * - data-demo="true" : 강제 데모 모드(서버·네트워크 없이 내장 응답)
 * - 언어는 <html lang="ko|ja|en|zh-Hant"> 을 따라가며 언어 버튼 전환 시 자동으로 바뀝니다.
 *   window.JieumdangChat.setLang('ja') 로 직접 바꿀 수도 있습니다.
 */
(function () {
  'use strict';
  if (window.JieumdangChat && window.JieumdangChat.__mounted) return;

  var script = document.currentScript;
  if (!script) {
    var all = document.querySelectorAll('script[src*="jieumdang-chat.js"]');
    script = all[all.length - 1];
  }
  if (!script) return;
  var ASSET_BASE = script.src.replace(/[?#].*$/, '').replace(/[^/]*$/, '');
  var ENDPOINT = (script.getAttribute('data-endpoint') || '').trim();
  var FORCE_DEMO = script.getAttribute('data-demo') === 'true';
  var DEMO = FORCE_DEMO || !ENDPOINT;
  var STORE_KEY = 'jd_chat_v1';
  var PEEK_KEY = 'jd_chat_peek_v1';
  var POLL_MS = 8000;
  var MAX_LOCAL_MSGS = 80;

  /* ------------------------------------------------------------ 주문 접수 설정 */
  /* 지음당 자체 주문 API(/api/order, Vercel Serverless + Upstash Redis)로 보냅니다.
     다른 주소로 보내려면 <script data-order-endpoint="..."> 로 지정합니다. */
  var ORDER_ENDPOINT = (script.getAttribute('data-order-endpoint') || '/api/order').trim();
  var REL_VALUES = ['연인·배우자', '친구', '직장 상사·동료', '동성 지인·파트너'];
  var PURPOSE_VALUES = ['이직', '사업·창업', '이사', '종합'];
  var NAMING_VALUES = ['신생아 작명', '성인 개명', '아호·예명'];
  /* 메일 파이프라인(mailparse.py)이 읽는 한국어 기준 주제·상품명 — 화면에는 언어별 라벨을 보여 줍니다. */
  var PRODUCTS = [
    { id: 'ny_lite',     topic: 'newyear', mailTopic: '2027 정미년 신년운세',   mailPlan: '라이트 · 총 10~12쪽 — 9,900원',       mailPlanName: '라이트' },
    { id: 'ny_standard', topic: 'newyear', mailTopic: '2027 정미년 신년운세',   mailPlan: '스탠다드 · 총 24~25쪽 — 24,900원', mailPlanName: '스탠다드' },
    { id: 'ny_premium',  topic: 'newyear', mailTopic: '2027 정미년 신년운세',   mailPlan: '프리미엄 · 총 35~40쪽 — 49,000원', mailPlanName: '프리미엄' },
    { id: 'mt_single',   topic: 'love',    mailTopic: '관계·2인 궁합 리포트',    mailPlan: '단일 구성 · 총 18~20쪽 — 15,000원', mailPlanName: '단일 구성' },
    { id: 'wm_single',   topic: 'money',   mailTopic: '재물·이직·사업·이사운',   mailPlan: '단일 구성 · 총 10~12쪽 — 9,900원',   mailPlanName: '단일 구성' },
    { id: 'st_single',   topic: 'study',   mailTopic: '학업·대학 진학운',       mailPlan: '단일 구성 · 총 10~12쪽 — 9,900원',     mailPlanName: '단일 구성' },
    { id: 'nm_deluxe',   topic: 'naming',  mailTopic: '작명·개명',             mailPlan: '디럭스 · 추천 이름 2개 · 총 10~12쪽 — 29,000원',   mailPlanName: '디럭스' },
    { id: 'nm_premium',  topic: 'naming',  mailTopic: '작명·개명',             mailPlan: '프리미엄 · 추천 이름 5개 · 총 16~20쪽 — 59,000원', mailPlanName: '프리미엄' }
  ];
  function productById(id) {
    for (var i = 0; i < PRODUCTS.length; i++) { if (PRODUCTS[i].id === id) return PRODUCTS[i]; }
    return null;
  }

  /* ------------------------------------------------------------------ i18n */
  var I18N = {
    ko: {
      fab_aria: '지음당 1:1 문의 열기',
      peek: '궁금한 점, 편하게 물어보세요',
      title: '지음당',
      subtitle: '1:1 문의',
      status: '확인 후 답변드려요 · 평균 1시간 이내',
      close_aria: '채팅창 닫기',
      today: '오늘',
      bot_name: '지음당',
      welcome: '안녕하세요, 지음당입니다. 사주 상품·생년월일시 입력·발송 후 추가 질문을 남겨 주시면 확인 후 답변드려요.',
      chips: [
        ['order', '📝 사주 주문하기'],
        ['price', '가격·기간'],
        ['birth', '생년월일시 수정'],
        ['followup', '발송 후 질문'],
        ['pay', '입금·결제']
      ],
      placeholder: '궁금한 점을 남겨 주세요',
      input_aria: '메시지 입력',
      send_aria: '보내기',
      contact_toggle: '고객명·이메일 남기기 (선택)',
      contact_saved: '답변 받을 곳: ',
      name_ph: '고객명 (선택)',
      email_ph: '이메일 (name@example.com)',
      note: '남겨 주신 내용은 답변 목적으로만 사용해요. 영업시간 밖 문의는 다음 날 순서대로 답변드려요.',
      err_send: '전송에 실패했어요. 잠시 후 다시 시도해 주세요.',
      typing: '답변 준비 중…',
      order_title: '사주 주문',
      order_back: '대화로 돌아가기',
      order_intro: '채팅으로 주문서를 보내면 접수 후 입금 안내를 바로 드려요.',
      order_product: '주제 · 상품',
      order_product_ph: '상품을 선택해 주세요',
      order_name: '고객명',
      order_name_ph: '고객명',
      order_gender: '성별',
      order_male: '남',
      order_female: '여',
      order_birth: '생년월일',
      order_birth_ph: '예) 1992-08-17',
      order_cal: '양력 / 음력',
      order_solar: '양력',
      order_lunar: '음력',
      order_leap: '음력 윤달에 태어났어요',
      order_leap_short: '윤달',
      order_time: '태어난 시간',
      order_time_unknown: '모름 — 삼주로 풀이',
      order_email: '이메일',
      order_email_ph: 'name@example.com',
      order_q: '궁금한 점',
      order_q_ph: '예) 올해 이직을 해도 될까요? / 3~5월에 계약을 해도 괜찮을지 궁금합니다.',
      order_love_head: '궁합 추가 정보',
      order_rel: '관계 유형',
      order_rel_ph: '관계 유형을 골라 주세요',
      order_rel_opts: ['연인·배우자', '친구', '직장 상사·동료', '동성 지인·파트너'],
      order_partner_head: '상대방 정보 (선택 · 아시는 만큼만)',
      order_pgender: '상대방 성별',
      order_pgender_none: '미선택',
      order_pbirth: '상대방 생년월일',
      order_pbirth_ph: '예) 1993-04-02',
      order_pcal: '상대방 양력 / 음력',
      order_ptime: '상대방 태어난 시간',
      order_partner_note: '상대방 정보는 모두 선택 입력이에요. 생년월일을 모르면 비워 두셔도 괜찮아요.',
      order_money_head: '재물·이사 추가 정보',
      order_purpose: '세부 목적',
      order_purpose_ph: '무엇이 가장 궁금한가요',
      order_purpose_opts: ['이직', '사업·창업', '이사', '종합'],
      order_study_head: '학업·진학 추가 정보',
      order_univ: '희망 대학 · 캠퍼스',
      order_univ_ph: '예) 연세대학교 신촌캠퍼스',
      order_naming_head: '작명·개명 추가 정보',
      order_naming_type: '구분',
      order_naming_type_ph: '구분을 골라 주세요',
      order_naming_type_opts: ['신생아 작명', '성인 개명', '아호·예명'],
      order_surname: '성씨 (한글)',
      order_surname_ph: '예) 김',
      order_surname_hanja: '성씨 (한자)',
      order_surname_hanja_ph: '예) 金',
      order_current_name: '현재 이름 (성인 개명 시 · 선택)',
      order_current_name_ph: '예) 김서연 (한자 포함 가능)',
      order_naming_wish: '희망 이미지 · 돌림자 · 피하고 싶은 글자 (선택)',
      order_naming_wish_ph: '예) 순하고 따뜻한 느낌 / 돌림자 ‘하’ / ‘수’가 들어간 글자는 피하고 싶어요',
      order_naming_note: '성씨 한자는 수리격 계산에 필요해요. 아호·예명은 성씨 한자를 비워 두셔도 괜찮아요. 성인 개명을 고르시면 개명 절차·신고 안내도 리포트 하단에 함께 담겨요.',
      order_agree: '개인정보 수집·이용에 동의해요 — 이름·성별·생년월일시·이메일은 리포트 작성과 전달에만 쓰고 완료 후 파기해요.',
      order_submit: '주문 접수하기',
      order_submitting: '접수 중…',
      order_err_product: '상품을 선택해 주세요.',
      order_err_name: '고객명을 적어 주세요.',
      order_err_gender: '성별을 선택해 주세요. (대운 계산에 필요해요)',
      order_err_birth_req: '생년월일을 적어 주세요.',
      order_err_birth_fmt: '1992-08-17 형식으로 적어 주세요.',
      order_err_birth_invalid: '달력에 없는 날짜예요. 생년월일을 다시 확인해 주세요.',
      order_err_birth_future: '아직 오지 않은 날짜예요. 생년월일을 다시 확인해 주세요.',
      order_err_pbirth: '상대방 생년월일을 1993-04-02 형식으로 적어 주세요.',
      order_err_email_req: '이메일을 적어 주세요.',
      order_err_email_fmt: '이메일 형식을 확인해 주세요. 예) name@example.com',
      order_err_q: '가장 궁금한 점을 한 줄이라도 적어 주세요.',
      order_err_rel: '관계 유형을 골라 주세요.',
      order_err_naming_type: '구분을 골라 주세요.',
      order_err_surname: '성씨를 적어 주세요.',
      order_err_surname_hanja: '성씨의 한자를 적어 주세요. (예: 金)',
      order_err_agree: '개인정보 수집·이용에 동의해 주세요.',
      order_err_send: '접수하지 못했어요. 잠시 후 다시 시도해 주시거나 jieumdang@gmail.com으로 보내 주세요.',
      order_ok_head: '[주문 접수 완료]',
      order_ok_pay: '주문이 접수되었어요! 아래 계좌로 입금해 주시면 확인 후 제작을 시작해요.\n· 전북은행 1021031370297 (예금주 이석민)\n· 해외 고객님은 PayPal: https://www.paypal.me/jieumdang\n입금자명은 고객명과 같게 적어 주시면 확인이 빨라요. 리포트는 입금 확인 후 라이트 12시간, 그 외 1일 안에 이메일로 보내드려요.',
      order_label_topic: '주제',
      order_label_product: '상품',
      order_label_name: '고객명',
      order_label_gender: '성별',
      order_label_birth: '생년월일',
      order_label_time: '태어난 시간',
      order_label_email: '이메일',
      order_label_q: '궁금한 점',
      order_label_rel: '관계 유형',
      order_label_purpose: '세부 목적',
      order_label_univ: '희망 대학·캠퍼스',
      order_label_partner: '상대방',
      order_label_naming_type: '작명 구분',
      order_label_surname: '성씨',
      order_label_current_name: '현재 이름',
      order_label_wish: '희망 이미지·돌림자·피할 글자',
      order_topics: {
        newyear: '2027 신년운세',
        love: '관계·2인 궁합',
        money: '재물·이직·사업·이사운',
        study: '학업·대학 진학운',
        naming: '작명·개명'
      },
      order_products: {
        ny_lite: '2027 신년운세 · 라이트 (10~12쪽) — 9,900원',
        ny_standard: '2027 신년운세 · 스탠다드 (24~25쪽) — 24,900원',
        ny_premium: '2027 신년운세 · 프리미엄 (35~40쪽) — 49,000원',
        mt_single: '관계·2인 궁합 · 단일 (18~20쪽) — 15,000원',
        wm_single: '재물·이직·사업·이사운 · 단일 (10~12쪽) — 9,900원',
        st_single: '학업·대학 진학운 · 단일 (10~12쪽) — 9,900원',
        nm_deluxe: '작명·개명 · 디럭스 (추천 이름 2개 — 29,000원)',
        nm_premium: '작명·개명 · 프리미엄 (추천 이름 5개 — 59,000원)'
      },
      demo: {
        price: '2027 신년운세는 라이트 9,900원(10~12쪽) · 스탠다드 24,900원(24~25쪽) · 프리미엄 49,000원(35~40쪽)이에요.\n관계·2인 궁합은 18~20쪽 15,000원, 재물·이직·사업·이사운과 학업·대학 진학운은 각 10~12쪽 9,900원, 작명·개명(좋은 이름 짓기)은 디럭스(추천 이름 2개) 10~12쪽 29,000원 · 프리미엄(추천 이름 5개) 16~20쪽 59,000원이에요.\n의뢰서를 보내 주시면 라이트는 12시간, 그 외는 1일 안에 PDF 리포트로 보내드려요.',
        birth: '네, 아직 리포트 작업 전이라면 생년월일과 태어난 시간을 바로 고칠 수 있어요.\n의뢰하신 이름과 바꿀 내용을 남겨 주시면 확인 후 처리해 드릴게요.',
        followup: '리포트를 받아 보신 뒤 궁금한 점을 이곳에 남겨 주시면 확인하고 답변드릴게요.\n질문하신 내용과 리포트 이름을 함께 적어 주시면 더 빨리 확인할 수 있어요.',
        pay: '한국은 전북은행 1021031370297 (예금주 이석민)으로 입금해 주시고, 해외 고객님은 PayPal(https://www.paypal.me/jieumdang)로 보내 주세요.\n홈페이지 카드·간편결제는 준비 중이고, 크몽에서도 결제하실 수 있어요(https://kmong.com/gig/921398).\n입금 확인 후 제작을 시작해요.',
        fallback: '확인 후 답변드릴게요. 이메일을 남겨 주시면 답변을 메일로도 보내드려요.'
      }
    },
    ja: {
      fab_aria: '知音堂 1対1お問い合わせを開く',
      peek: 'ご不明な点はお気軽にどうぞ',
      title: '知音堂',
      subtitle: '1対1お問い合わせ',
      status: '確認のうえご返信します · 平均1時間以内',
      close_aria: 'チャットを閉じる',
      today: '今日',
      bot_name: '知音堂',
      welcome: 'こんにちは、知音堂（ジウムダン）です。鑑定商品・生年月日時刻の入力・鑑定書お届け後の追加のご質問などをお書きください。確認のうえご返信いたします。',
      chips: [
        ['order', '📝 鑑定を注文する'],
        ['price', '料金・期間'],
        ['birth', '生年月日時刻を直す'],
        ['followup', '届いた後の質問'],
        ['pay', '入金・支払い']
      ],
      placeholder: 'ご質問をご入力ください',
      input_aria: 'メッセージを入力',
      send_aria: '送信',
      contact_toggle: '顧客名・メールを残す（任意）',
      contact_saved: 'ご返信先: ',
      name_ph: '顧客名（任意）',
      email_ph: 'メール（name@example.com）',
      note: 'お書きいただいた内容はご返信のためだけに使います。営業時間外のご質問は翌日以降に順番にご返信します。',
      err_send: '送信できませんでした。少し時間をおいてお試しください。',
      typing: '返信を準備中…',
      order_title: '鑑定のお申し込み',
      order_back: 'チャットに戻る',
      order_intro: 'チャットから注文書を送ると、受付後に振込先をご案内します。',
      order_product: 'テーマ・商品',
      order_product_ph: '商品をお選びください',
      order_name: '顧客名',
      order_name_ph: '顧客名',
      order_gender: '性別',
      order_male: '男',
      order_female: '女',
      order_birth: '生年月日',
      order_birth_ph: '例）1992-08-17',
      order_cal: '新暦 / 旧暦',
      order_solar: '新暦',
      order_lunar: '旧暦',
      order_leap: '旧暦の閏月に生まれました',
      order_leap_short: '閏月',
      order_time: '出生時刻',
      order_time_unknown: '不明 — 三柱で鑑定',
      order_email: 'メール',
      order_email_ph: 'name@example.com',
      order_q: 'ご質問',
      order_q_ph: '例）今年転職しても大丈夫でしょうか？ / 3〜5月に契約しても良いですか？',
      order_love_head: '相性の追加情報',
      order_rel: '関係の種類',
      order_rel_ph: '関係の種類をお選びください',
      order_rel_opts: ['恋人・配偶者', '友人', '職場の上司・同僚', '同性の知人・パートナー'],
      order_partner_head: '相手の情報（任意・分かる範囲で）',
      order_pgender: '相手の性別',
      order_pgender_none: '未選択',
      order_pbirth: '相手の生年月日',
      order_pbirth_ph: '例）1993-04-02',
      order_pcal: '相手の新暦 / 旧暦',
      order_ptime: '相手の出生時刻',
      order_partner_note: '相手の情報はすべて任意です。生年月日が分からなくても空欄のままで大丈夫です。',
      order_money_head: '財運・引っ越しの追加情報',
      order_purpose: '詳しい目的',
      order_purpose_ph: 'いちばん知りたいことは？',
      order_purpose_opts: ['転職', '起業・開業', '引っ越し', '総合'],
      order_study_head: '学業・進学の追加情報',
      order_univ: '希望大学・キャンパス',
      order_univ_ph: '例）延世大学 新村キャンパス',
      order_naming_head: '名付け・改名の追加情報',
      order_naming_type: '区分',
      order_naming_type_ph: '区分をお選びください',
      order_naming_type_opts: ['新生児の名付け', '成人の改名', '雅号・雅名'],
      order_surname: '姓（ハングル）',
      order_surname_ph: '例）キム',
      order_surname_hanja: '姓（漢字）',
      order_surname_hanja_ph: '例）金',
      order_current_name: '現在の名前（成人の改名の場合・任意）',
      order_current_name_ph: '例）キム・ソヨン（漢字も可）',
      order_naming_wish: '希望するイメージ・回り字・避けたい文字（任意）',
      order_naming_wish_ph: '例）やわらかく温かい感じ / 回り字「ハ」 / 「ス」が入る文字は避けたい',
      order_naming_note: '姓の漢字は数理格の計算に必要です。雅号・雅名の場合は姓の漢字を空欄のままでも大丈夫です。成人の改名をお選びいただくと、改名の手続き・届出の案内もレポート下部に添えます。',
      order_agree: '個人情報の収集・利用に同意します — 名前・性別・生年月日時刻・メールは鑑定書の作成とお届けのみに使用し、完了後に破棄します。',
      order_submit: '注文を送信する',
      order_submitting: '送信中…',
      order_err_product: '商品をお選びください。',
      order_err_name: '顧客名をご入力ください。',
      order_err_gender: '性別をお選びください（大運の計算に必要です）。',
      order_err_birth_req: '生年月日をご入力ください。',
      order_err_birth_fmt: '1992-08-17 の形式でご入力ください。',
      order_err_birth_invalid: '存在しない日付です。生年月日をご確認ください。',
      order_err_birth_future: 'まだ来ていない日付です。生年月日をご確認ください。',
      order_err_pbirth: '相手の生年月日を 1993-04-02 の形式でご入力ください。',
      order_err_email_req: 'メールアドレスをご入力ください。',
      order_err_email_fmt: 'メールアドレスの形式をご確認ください。例）name@example.com',
      order_err_q: 'いちばん知りたいことを一行でもご入力ください。',
      order_err_rel: '関係の種類をお選びください。',
      order_err_naming_type: '区分をお選びください。',
      order_err_surname: '姓をご入力ください。',
      order_err_surname_hanja: '姓の漢字をご入力ください。（例：金）',
      order_err_agree: '個人情報の収集・利用に同意してください。',
      order_err_send: '送信できませんでした。少し時間をおいて再送するか、jieumdang@gmail.com までご連絡ください。',
      order_ok_head: '[注文受付完了]',
      order_ok_pay: 'ご注文を受け付けました！下記口座にお振込みいただければ確認後、作成を開始します。\n· 全北銀行 1021031370297（名義：イ・ソクミン）\n· 海外のお客様は PayPal: https://www.paypal.me/jieumdang\n振込名義は顧客名と同じにしていただくと確認がスムーズです。鑑定書は入金確認後、ライト12時間・その他1日以内にメールでお送りします。',
      order_label_topic: 'テーマ',
      order_label_product: '商品',
      order_label_name: '顧客名',
      order_label_gender: '性別',
      order_label_birth: '生年月日',
      order_label_time: '出生時刻',
      order_label_email: 'メール',
      order_label_q: 'ご質問',
      order_label_rel: '関係の種類',
      order_label_purpose: '詳しい目的',
      order_label_univ: '希望大学・キャンパス',
      order_label_partner: '相手',
      order_label_naming_type: '名付けの区分',
      order_label_surname: '姓',
      order_label_current_name: '現在の名前',
      order_label_wish: '希望イメージ・回り字・避ける文字',
      order_topics: {
        newyear: '2027年 新年運勢',
        love: '関係・二人の相性',
        money: '財運・転職・事業・引っ越し運',
        study: '学業・大学進学運',
        naming: '名付け・改名'
      },
      order_products: {
        ny_lite: '2027年 新年運勢 · ライト（10〜12ページ）— 9,900ウォン',
        ny_standard: '2027年 新年運勢 · スタンダード（24〜25ページ）— 24,900ウォン',
        ny_premium: '2027年 新年運勢 · プレミアム（35〜40ページ）— 49,000ウォン',
        mt_single: '関係・二人の相性 · 単一（18〜20ページ）— 15,000ウォン',
        wm_single: '財運・転職・事業・引っ越し運 · 単一（10〜12ページ）— 9,900ウォン',
        st_single: '学業・大学進学運 · 単一（10〜12ページ）— 9,900ウォン',
        nm_deluxe: '名付け・改名 · デラックス（推薦名2案 — 29,000ウォン）',
        nm_premium: '名付け・改名 · プレミアム（推薦名5案 — 59,000ウォン）'
      },
      demo: {
        price: '2027年 新年運勢は ライト 9,900ウォン（10〜12ページ）・スタンダード 24,900ウォン（24〜25ページ）・プレミアム 49,000ウォン（35〜40ページ）です。\n相性鑑定は 18〜20ページ 15,000ウォン、金運・転職・事業・引っ越し運と学業・大学進学運は各 10〜12ページ 9,900ウォン、名付け・改名（良い名前づくり）は デラックス（推薦名2案）10〜12ページ 29,000ウォン・プレミアム（推薦名5案）16〜20ページ 59,000ウォンです。\nご依頼書をお送りいただければ、ライトは12時間・その他は1日以内にPDF鑑定書をお届けします。',
        birth: 'はい、まだ作成前でしたら生年月日と出生時刻をすぐに修正できます。\nご依頼のお名前と変更内容をお書きください。確認のうえ対応いたします。',
        followup: '鑑定書をお受け取りになった後、ご不明な点をこちらにお書きください。確認してご返信いたします。\nご質問の内容と鑑定書のお名前を添えていただくと、より早く確認できます。',
        pay: '韓国国内は全北銀行 1021031370297（名義：イ・ソクミン）へお振込みください。海外のお客様は PayPal（https://www.paypal.me/jieumdang）をご利用ください。\nサイトでのカード・かんたん決済は準備中で、Kmongでもご決済いただけます（https://kmong.com/gig/921398）。\n入金確認後、作成を開始いたします。',
        fallback: '確認のうえご返信いたします。メールを残していただくと、ご返信をメールでもお送りします。'
      }
    },
    en: {
      fab_aria: 'Open Jieumdang 1:1 chat',
      peek: 'Questions? Ask us anytime',
      title: 'Jieumdang',
      subtitle: '1:1 Chat',
      status: 'We reply after checking · usually within an hour',
      close_aria: 'Close chat',
      today: 'Today',
      bot_name: 'Jieumdang',
      welcome: "Hello, this is Jieumdang. Tell us about our readings, your birth details, or any follow-up question after delivery, and we'll get back to you.",
      chips: [
        ['order', '📝 Order a reading'],
        ['price', 'Pricing & time'],
        ['birth', 'Fix birth details'],
        ['followup', 'After delivery'],
        ['pay', 'Payment']
      ],
      placeholder: 'Type your question',
      input_aria: 'Message',
      send_aria: 'Send',
      contact_toggle: 'Leave customer name & email (optional)',
      contact_saved: 'Reply to: ',
      name_ph: 'Customer name (optional)',
      email_ph: 'Email (name@example.com)',
      note: 'We use your message only to reply. Questions left outside business hours are answered the next day in order.',
      err_send: 'Could not send. Please try again in a moment.',
      typing: 'Preparing a reply…',
      order_title: 'Order a reading',
      order_back: 'Back to chat',
      order_intro: 'Send your order from the chat — we reply with payment details right away.',
      order_product: 'Topic & product',
      order_product_ph: 'Choose a product',
      order_name: 'Customer name',
      order_name_ph: 'Customer name',
      order_gender: 'Gender',
      order_male: 'Male',
      order_female: 'Female',
      order_birth: 'Date of birth',
      order_birth_ph: 'e.g. 1992-08-17',
      order_cal: 'Solar / Lunar',
      order_solar: 'Solar',
      order_lunar: 'Lunar',
      order_leap: 'Born in a leap lunar month',
      order_leap_short: 'leap month',
      order_time: 'Birth time',
      order_time_unknown: 'Unknown (3 pillars)',
      order_email: 'Email',
      order_email_ph: 'name@example.com',
      order_q: 'Your question',
      order_q_ph: 'e.g. Is it a good year to change jobs? / Is signing a contract in March–May okay?',
      order_love_head: 'Compatibility details',
      order_rel: 'Relationship',
      order_rel_ph: 'Choose relationship',
      order_rel_opts: ['Partner / spouse', 'Friend', 'Boss / colleague', 'Same-sex friend / partner'],
      order_partner_head: "Other person's details (optional — only what you know)",
      order_pgender: "Other person's gender",
      order_pgender_none: 'Not selected',
      order_pbirth: "Other person's date of birth",
      order_pbirth_ph: 'e.g. 1993-04-02',
      order_pcal: "Other person's solar / lunar",
      order_ptime: "Other person's birth time",
      order_partner_note: "All details about the other person are optional. If you don't know their date of birth, just leave it blank.",
      order_money_head: 'Wealth & move details',
      order_purpose: 'Main focus',
      order_purpose_ph: 'What are you most curious about?',
      order_purpose_opts: ['Career change', 'Business', 'Moving home', 'Overall'],
      order_study_head: 'Study & admission details',
      order_univ: 'Target university / campus',
      order_univ_ph: 'e.g. Yonsei University, Sinchon campus',
      order_naming_head: 'Naming & rename details',
      order_naming_type: 'Type',
      order_naming_type_ph: 'Choose a type',
      order_naming_type_opts: ['Newborn naming', 'Adult rename', 'Pen name'],
      order_surname: 'Surname (Hangul)',
      order_surname_ph: 'e.g. Kim',
      order_surname_hanja: 'Surname (Hanja)',
      order_surname_hanja_ph: 'e.g. 金',
      order_current_name: 'Current name (adult rename · optional)',
      order_current_name_ph: 'e.g. Kim Seoyeon (Hanja welcome)',
      order_naming_wish: 'Desired feel · shared syllable · letters to avoid (optional)',
      order_naming_wish_ph: 'e.g. soft and warm / shared syllable "Ha" / avoid names with "Su"',
      order_naming_note: 'The Hanja surname is needed for the stroke-count reading. For a pen name, you can leave the Hanja surname blank. If you choose an adult rename, the report also includes a rename procedure and filing guide at the end.',
      order_agree: 'I agree to the collection and use of my details — name, gender, birth date/time and email are used only to prepare and deliver the reading, then deleted.',
      order_submit: 'Send order',
      order_submitting: 'Sending…',
      order_err_product: 'Please choose a product.',
      order_err_name: 'Please enter the customer name.',
      order_err_gender: 'Please choose a gender (needed for the luck-cycle calculation).',
      order_err_birth_req: 'Please enter your date of birth.',
      order_err_birth_fmt: 'Use the format 1992-08-17.',
      order_err_birth_invalid: "That date doesn't exist on the calendar. Please check it.",
      order_err_birth_future: 'That date is in the future. Please check it.',
      order_err_pbirth: "Enter the other person's date of birth as 1993-04-02.",
      order_err_email_req: 'Please enter your email.',
      order_err_email_fmt: 'Check the email format. e.g. name@example.com',
      order_err_q: 'Please write at least one line about what you most want to know.',
      order_err_rel: 'Please choose the relationship.',
      order_err_naming_type: 'Please choose a type.',
      order_err_surname: 'Please enter the surname.',
      order_err_surname_hanja: 'Please enter the Hanja surname. (e.g. 金)',
      order_err_agree: 'Please agree to the privacy terms.',
      order_err_send: 'Could not send. Please try again in a moment, or email jieumdang@gmail.com.',
      order_ok_head: '[Order received]',
      order_ok_pay: 'Your order is in! Once you transfer to the account below, we confirm and start on your reading.\n· Jeonbuk Bank 1021031370297 (holder: Seokmin Lee)\n· From abroad, use PayPal: https://www.paypal.me/jieumdang\nUsing the customer name as the sender helps us confirm faster. Your PDF arrives by email within 12 hours for Lite and 1 day for others after payment is confirmed.',
      order_label_topic: 'Topic',
      order_label_product: 'Product',
      order_label_name: 'Customer name',
      order_label_gender: 'Gender',
      order_label_birth: 'Date of birth',
      order_label_time: 'Birth time',
      order_label_email: 'Email',
      order_label_q: 'Question',
      order_label_rel: 'Relationship',
      order_label_purpose: 'Main focus',
      order_label_univ: 'Target university / campus',
      order_label_partner: 'Other person',
      order_label_naming_type: 'Naming type',
      order_label_surname: 'Surname',
      order_label_current_name: 'Current name',
      order_label_wish: 'Desired feel · shared syllable · avoid',
      order_topics: {
        newyear: '2027 New Year Reading',
        love: 'Relationship & Two-Person Match',
        money: 'Wealth, Career & Move',
        study: 'Study & Admission',
        naming: 'Naming & Rename'
      },
      order_products: {
        ny_lite: '2027 New Year Reading · Lite (10–12 pages) — ₩9,900',
        ny_standard: '2027 New Year Reading · Standard (24–25 pages) — ₩24,900',
        ny_premium: '2027 New Year Reading · Premium (35–40 pages) — ₩49,000',
        mt_single: 'Relationship & Two-Person Match · Single (18–20 pages) — ₩15,000',
        wm_single: 'Wealth, Career & Move · Single (10–12 pages) — ₩9,900',
        st_single: 'Study & Admission · Single (10–12 pages) — ₩9,900',
        nm_deluxe: 'Naming & Rename · Deluxe (2 name options — ₩29,000)',
        nm_premium: 'Naming & Rename · Premium (5 name options — ₩59,000)'
      },
      demo: {
        price: 'The 2027 New Year reading is Lite ₩9,900 (10–12 pages), Standard ₩24,900 (24–25 pages) and Premium ₩49,000 (35–40 pages).\nThe two-person relationship reading is ₩15,000 (18–20 pages), Wealth·Move & Study·Admission are ₩9,900 each (10–12 pages), and Naming & Rename (good name) is Deluxe (2 name options) ₩29,000 (10–12 pages) or Premium (5 name options) ₩59,000 (16–20 pages).\nOnce you send the request form, your PDF reading arrives within 12 hours for Lite and 1 day for others.',
        birth: "Yes — as long as work hasn't started, we can correct your birth date and time right away.\nLeave the name on the request and what should change, and we'll fix it after checking.",
        followup: "After you receive your reading, leave any follow-up question here and we'll check and answer it.\nAdding the reading name and your question helps us reply faster.",
        pay: 'In Korea, please transfer to Jeonbuk Bank 1021031370297 (holder: Seokmin Lee). From abroad, use PayPal (https://www.paypal.me/jieumdang).\nCard and quick payment on this site are coming soon; you can also pay on Kmong (https://kmong.com/gig/921398).\nWe start once the payment is confirmed.',
        fallback: "We'll check and get back to you. If you leave your email, we can also send the reply by mail."
      }
    },
    zh: {
      "fab_aria": "開啟知音堂 1 對 1 諮詢",
      "peek": "有任何問題，歡迎隨時詢問",
      "title": "知音堂",
      "subtitle": "1 對 1 諮詢",
      "status": "確認後回覆 · 平均 1 小時內",
      "close_aria": "關閉聊天室",
      "today": "今天",
      "bot_name": "知音堂",
      "welcome": "您好，這裡是知音堂。關於八字商品、出生年月日時輸入、報告寄送後的追加問題，歡迎留言，我們確認後回覆您。",
      "chips": [
        [
          "order",
          "📝 委託八字命理"
        ],
        [
          "price",
          "價格·時間"
        ],
        [
          "birth",
          "更正出生資料"
        ],
        [
          "followup",
          "收件後提問"
        ],
        [
          "pay",
          "匯款·付款"
        ]
      ],
      "placeholder": "請輸入想問的問題",
      "input_aria": "輸入訊息",
      "send_aria": "傳送",
      "contact_toggle": "留下姓名·Email（選填）",
      "contact_saved": "回覆對象：",
      "name_ph": "姓名（選填）",
      "email_ph": "Email（name@example.com）",
      "note": "您留下的內容僅用於回覆。營業時間外的問題，將於隔天依序回覆。",
      "err_send": "傳送失敗，請稍後再試。",
      "typing": "準備回覆中…",
      "order_title": "委託八字命理",
      "order_back": "回到對話",
      "order_intro": "透過聊天送出委託單，受理後我們會立即引導匯款方式。",
      "order_product": "主題 · 商品",
      "order_product_ph": "請選擇商品",
      "order_name": "姓名",
      "order_name_ph": "姓名",
      "order_gender": "性別",
      "order_male": "男",
      "order_female": "女",
      "order_birth": "出生年月日",
      "order_birth_ph": "例：1992-08-17",
      "order_cal": "國曆 / 農曆",
      "order_solar": "國曆",
      "order_lunar": "農曆",
      "order_leap": "出生於農曆閏月",
      "order_leap_short": "閏月",
      "order_time": "出生時間",
      "order_time_unknown": "不清楚 — 以三柱解讀",
      "order_email": "Email",
      "order_email_ph": "name@example.com",
      "order_q": "想問的問題",
      "order_q_ph": "例：今年適合轉職嗎？／3～5 月簽約適合嗎？",
      "order_love_head": "合婚補充資料",
      "order_rel": "關係類型",
      "order_rel_ph": "請選擇關係類型",
      "order_rel_opts": [
        "戀人·夫妻",
        "朋友",
        "職場上司·同事",
        "同性友人·伴侶"
      ],
      "order_partner_head": "對方資料（選填 · 知道多少寫多少）",
      "order_pgender": "對方性別",
      "order_pgender_none": "未選擇",
      "order_pbirth": "對方出生年月日",
      "order_pbirth_ph": "例：1993-04-02",
      "order_pcal": "對方國曆 / 農曆",
      "order_ptime": "對方出生時間",
      "order_partner_note": "對方資料全部是選填。不知道出生年月日，留空也沒關係。",
      "order_money_head": "財運·搬遷補充資料",
      "order_purpose": "細節目的",
      "order_purpose_ph": "你最想知道的是什麼",
      "order_purpose_opts": [
        "轉職",
        "創業·開店",
        "搬遷",
        "綜合"
      ],
      "order_study_head": "學業·升學補充資料",
      "order_univ": "希望的大學 · 校區",
      "order_univ_ph": "例：延世大學 新村校區",
      "order_naming_head": "命名·改名補充資料",
      "order_naming_type": "類別",
      "order_naming_type_ph": "請選擇類別",
      "order_naming_type_opts": [
        "新生兒命名",
        "成人改名",
        "雅號·藝名"
      ],
      "order_surname": "姓氏（韓文）",
      "order_surname_ph": "例：Kim",
      "order_surname_hanja": "姓氏（漢字）",
      "order_surname_hanja_ph": "例：金",
      "order_current_name": "現在的名字（成人改名時 · 選填）",
      "order_current_name_ph": "例：金瑞妍（可附漢字）",
      "order_naming_wish": "希望的形象 · 輩分字 · 想避開的字（選填）",
      "order_naming_wish_ph": "例：溫柔溫暖的感覺／輩分字「Ha」／想避開含「Su」的字",
      "order_naming_note": "姓氏漢字是計算數理格所需。雅號·藝名可將姓氏漢字留空。選擇成人改名時，報告最後也會附上改名程序·申報說明。",
      "order_agree": "我同意個人資料的蒐集·使用 — 名字·性別·出生年月日時·Email 僅用於撰寫與交付報告，完成後即銷毀。",
      "order_submit": "送出委託單",
      "order_submitting": "傳送中…",
      "order_err_product": "請選擇商品。",
      "order_err_name": "請填寫姓名。",
      "order_err_gender": "請選擇性別。（計算大運時需要）",
      "order_err_birth_req": "請填寫出生年月日。",
      "order_err_birth_fmt": "請以 1992-08-17 的格式填寫。",
      "order_err_birth_invalid": "日曆上不存在的日期，請再確認出生年月日。",
      "order_err_birth_future": "那是還沒到來的日期，請再確認出生年月日。",
      "order_err_pbirth": "請以 1993-04-02 的格式填寫對方出生年月日。",
      "order_err_email_req": "請填寫 Email。",
      "order_err_email_fmt": "請確認 Email 格式，例：name@example.com",
      "order_err_q": "最想知道的問題，請至少寫一行。",
      "order_err_rel": "請選擇關係類型。",
      "order_err_naming_type": "請選擇類別。",
      "order_err_surname": "請填寫姓氏。",
      "order_err_surname_hanja": "請填寫姓氏的漢字。（例：金）",
      "order_err_agree": "請同意個人資料的蒐集·使用。",
      "order_err_send": "未能受理。請稍後再試，或寄至 jieumdang@gmail.com。",
      "order_ok_head": "[委託受理完成]",
      "order_ok_pay": "委託已受理！請匯款至下方帳戶，我們確認後即開始製作。\n· 全北銀行 1021031370297（戶名：Lee Seokmin）\n· 海外顧客請使用 PayPal: https://www.paypal.me/jieumdang\n匯款人名義請與姓名相同，確認會更快。報告於確認匯款後，輕量版 12 小時內、其他方案 1 天內以 Email 寄出。",
      "order_label_topic": "主題",
      "order_label_product": "商品",
      "order_label_name": "姓名",
      "order_label_gender": "性別",
      "order_label_birth": "出生年月日",
      "order_label_time": "出生時間",
      "order_label_email": "Email",
      "order_label_q": "問題",
      "order_label_rel": "關係類型",
      "order_label_purpose": "細節目的",
      "order_label_univ": "希望的大學·校區",
      "order_label_partner": "對方",
      "order_label_naming_type": "命名類別",
      "order_label_surname": "姓氏",
      "order_label_current_name": "現在的名字",
      "order_label_wish": "希望形象·輩分字·避開的字",
      "order_topics": {
        "newyear": "2027 新年運勢",
        "love": "關係·雙人合婚",
        "money": "財運·轉職·創業·搬遷運",
        "study": "學業·大學升學運",
        "naming": "命名·改名"
      },
      "order_products": {
        "ny_lite": "2027 新年運勢 · 輕量版（10–12 頁）— 9,900韓元",
        "ny_standard": "2027 新年運勢 · 標準版（24–25 頁）— 24,900韓元",
        "ny_premium": "2027 新年運勢 · 尊榮版（35–40 頁）— 49,000韓元",
        "mt_single": "關係·雙人合婚 · 單一（18–20 頁）— 15,000韓元",
        "wm_single": "財運·轉職·創業·搬遷運 · 單一（10–12 頁）— 9,900韓元",
        "st_single": "學業·大學升學運 · 單一（10–12 頁）— 9,900韓元",
        "nm_deluxe": "命名·改名 · 豪華版（推薦名字 2 案 — 29,000韓元）",
        "nm_premium": "命名·改名 · 尊榮版（推薦名字 5 案 — 59,000韓元）"
      },
      "demo": {
        "price": "2027 新年運勢：輕量版 9,900韓元（10–12 頁）· 標準版 24,900韓元（24–25 頁）· 尊榮版 49,000韓元（35–40 頁）。\n關係·雙人合婚 18–20 頁 15,000韓元；財運·轉職·創業·搬遷運與學業·大學升學運各 10–12 頁 9,900韓元；命名·改名（取個好名字）豪華版（推薦名字 2 案）10–12 頁 29,000韓元 · 尊榮版（推薦名字 5 案）16–20 頁 59,000韓元。\n送出委託單後，輕量版 12 小時內、其他方案 1 天內，會以 PDF 報告寄給你。",
        "birth": "是的，如果報告還沒開始製作，出生年月日與出生時間都可以馬上更正。\n請留下委託的名字與要修改的內容，我們確認後會為你處理。",
        "followup": "收到報告後，若有任何疑問，歡迎在這裡留言，我們確認後回覆。\n一併寫下問題內容與報告上的名字，我們能更快確認。",
        "pay": "韓國國內請匯款至全北銀行 1021031370297（戶名：Lee Seokmin），海外顧客請使用 PayPal（https://www.paypal.me/jieumdang）。\n官網信用卡·快速付款準備中，Kmong 也可以付款（https://kmong.com/gig/921398）。\n確認匯款後開始製作。",
        "fallback": "我們確認後會回覆您。留下 Email 的話，回覆也會寄到信箱。"
      }
    }
  };
  I18N.ko.foot_brand = '지음당 · 知音堂';
  I18N.ja.foot_brand = '지음당 · 知音堂';
  I18N.en.foot_brand = '지음당 · 知音堂';
  I18N.zh.foot_brand = '知音堂 · JIEUMDANG';

  /* -------------------------------------------------------------- utilities */
  function t(key) {
    var d = I18N[lang] || I18N.ko;
    return d[key] !== undefined ? d[key] : I18N.ko[key];
  }
  function uid(prefix) {
    return (prefix || 'm') + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }
  function fmtTime(ts) {
    var d = new Date(ts);
    var h = d.getHours(), m = d.getMinutes();
    return (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m;
  }
  function detectLang() {
    var l = (document.documentElement.getAttribute('lang') || 'ko').slice(0, 2).toLowerCase();
    return (l === 'ja' || l === 'en' || l === 'zh') ? l : 'ko';
  }
  function safeParse(raw) {
    try { return JSON.parse(raw); } catch (e) { return null; }
  }
  function loadStore() {
    var data = null;
    try { data = safeParse(window.localStorage.getItem(STORE_KEY)); } catch (e) { data = null; }
    if (!data || typeof data !== 'object') data = {};
    if (!Array.isArray(data.messages)) data.messages = [];
    return {
      sid: typeof data.sid === 'string' ? data.sid : '',
      name: typeof data.name === 'string' ? data.name : '',
      email: typeof data.email === 'string' ? data.email : '',
      messages: data.messages,
      lastPollTs: typeof data.lastPollTs === 'number' ? data.lastPollTs : 0
    };
  }
  function saveStore() {
    var keep = state.messages.slice(-MAX_LOCAL_MSGS);
    state.messages = keep;
    try {
      window.localStorage.setItem(STORE_KEY, JSON.stringify({
        sid: state.sid, name: state.name, email: state.email,
        messages: state.messages, lastPollTs: state.lastPollTs
      }));
    } catch (e) { /* 저장 불가(시크릿 모드 등)는 무시 */ }
  }

  /* ---------------------------------------------------------------- 상태 */
  var lang = detectLang();
  var state = loadStore();
  var isOpen = false;
  var sending = false;
  var pollTimer = null;
  var busyPoll = false;
  var typingEl = null;
  var orderOpen = false;
  var orderSending = false;
  var orderErrKey = '';

  /* ---------------------------------------------------------------- DOM */
  var root = document.createElement('div');
  root.className = 'jdc';
  root.setAttribute('data-lang', lang);
  root.innerHTML = [
    '<button type="button" class="jdc-peek" data-jdc="peek" role="status"><i></i><span data-jdc="peek-text"></span></button>',
    '<button type="button" class="jdc-fab" data-jdc="fab" aria-expanded="false" aria-controls="jdc-panel">',
    '  <img class="jdc-fab__emblem" data-jdc="fab-emblem" alt="">',
    '  <img class="jdc-fab__seal" data-jdc="fab-seal" alt="">',
    '  <span class="jdc-fab__x" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></span>',
    '  <span class="jdc-fab__badge" data-jdc="badge" hidden></span>',
    '</button>',
    '<section class="jdc-panel" id="jdc-panel" role="dialog" aria-modal="false" aria-labelledby="jdc-title" hidden>',
    '  <header class="jdc-head">',
    '    <div class="jdc-head__brand">',
    '      <span class="jdc-head__avatar"><img data-jdc="tile" alt=""></span>',
    '      <div class="jdc-head__txt">',
    '        <h2 class="jdc-head__title" id="jdc-title"><b class="jdc-head__name" data-jdc="title"></b><span class="jdc-head__pill" data-jdc="subtitle"></span></h2>',
    '        <p class="jdc-head__status"><i></i><span data-jdc="status"></span></p>',
    '      </div>',
    '    </div>',
    '    <button type="button" class="jdc-close" data-jdc="close"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button>',
    '  </header>',
    '  <div class="jdc-order" data-jdc="order" hidden>',
    '    <div class="jdc-order__top">',
    '      <button type="button" class="jdc-order__back" data-jdc="order-back"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg><span data-o="order_back"></span></button>',
    '      <span class="jdc-order__title" data-o="order_title"></span>',
    '    </div>',
    '    <form class="jdc-oform" data-jdc="oform" novalidate>',
    '      <p class="jdc-order__intro" data-o="order_intro"></p>',
    '      <div class="jdc-of">',
    '        <label class="jdc-of__lb" for="jdc-o-product" data-o="order_product"></label>',
    '        <select class="jdc-ofield" id="jdc-o-product" data-of="product"><option value=""></option></select>',
    '      </div>',
    '      <div class="jdc-ofrow">',
    '        <div class="jdc-of">',
    '          <label class="jdc-of__lb" for="jdc-o-name" data-o="order_name"></label>',
    '          <input class="jdc-ofield" id="jdc-o-name" type="text" maxlength="40" autocomplete="name" data-of="name" data-o-ph="order_name_ph">',
    '        </div>',
    '        <div class="jdc-of">',
    '          <label class="jdc-of__lb" data-o="order_gender"></label>',
    '          <div class="jdc-oseg" role="radiogroup" data-of="gender">',
    '            <label><input type="radio" name="jdc-ogender" value="male"><span data-o="order_male"></span></label>',
    '            <label><input type="radio" name="jdc-ogender" value="female"><span data-o="order_female"></span></label>',
    '          </div>',
    '        </div>',
    '      </div>',
    '      <div class="jdc-of">',
    '        <label class="jdc-of__lb" for="jdc-o-birth" data-o="order_birth"></label>',
    '        <input class="jdc-ofield" id="jdc-o-birth" type="text" inputmode="numeric" maxlength="10" autocomplete="bday" data-of="birth" data-o-ph="order_birth_ph">',
    '      </div>',
    '      <div class="jdc-ofrow">',
    '        <div class="jdc-of">',
    '          <label class="jdc-of__lb" data-o="order_cal"></label>',
    '          <div class="jdc-oseg" role="radiogroup" data-of="cal">',
    '            <label><input type="radio" name="jdc-ocal" value="solar" checked><span data-o="order_solar"></span></label>',
    '            <label><input type="radio" name="jdc-ocal" value="lunar"><span data-o="order_lunar"></span></label>',
    '          </div>',
    '        </div>',
    '        <div class="jdc-of">',
    '          <label class="jdc-of__lb" for="jdc-o-time" data-o="order_time"></label>',
    '          <select class="jdc-ofield" id="jdc-o-time" data-of="time"><option value="unknown" data-o="order_time_unknown"></option></select>',
    '        </div>',
    '      </div>',
    '      <label class="jdc-ocheck" data-of="leap-wrap" hidden><input type="checkbox" data-of="leap"><span data-o="order_leap"></span></label>',
    '      <div class="jdc-osec" data-of="sec-love" hidden>',
    '        <p class="jdc-osec__head" data-o="order_love_head"></p>',
    '        <div class="jdc-of">',
    '          <label class="jdc-of__lb" for="jdc-o-rel" data-o="order_rel"></label>',
    '          <select class="jdc-ofield" id="jdc-o-rel" data-of="rel"><option value="" data-o="order_rel_ph"></option></select>',
    '        </div>',
    '        <p class="jdc-osec__sub" data-o="order_partner_head"></p>',
    '        <div class="jdc-ofrow">',
    '          <div class="jdc-of">',
    '            <label class="jdc-of__lb" data-o="order_pgender"></label>',
    '            <div class="jdc-oseg jdc-oseg--opt" role="radiogroup" data-of="pgender">',
    '              <label><input type="radio" name="jdc-opgender" value="male"><span data-o="order_male"></span></label>',
    '              <label><input type="radio" name="jdc-opgender" value="female"><span data-o="order_female"></span></label>',
    '            </div>',
    '          </div>',
    '          <div class="jdc-of">',
    '            <label class="jdc-of__lb" for="jdc-o-pbirth" data-o="order_pbirth"></label>',
    '            <input class="jdc-ofield" id="jdc-o-pbirth" type="text" inputmode="numeric" maxlength="10" data-of="pbirth" data-o-ph="order_pbirth_ph">',
    '          </div>',
    '        </div>',
    '        <div class="jdc-ofrow">',
    '          <div class="jdc-of">',
    '            <label class="jdc-of__lb" data-o="order_pcal"></label>',
    '            <div class="jdc-oseg jdc-oseg--opt" role="radiogroup" data-of="pcal">',
    '              <label><input type="radio" name="jdc-opcal" value="solar" checked><span data-o="order_solar"></span></label>',
    '              <label><input type="radio" name="jdc-opcal" value="lunar"><span data-o="order_lunar"></span></label>',
    '            </div>',
    '          </div>',
    '          <div class="jdc-of">',
    '            <label class="jdc-of__lb" for="jdc-o-ptime" data-o="order_ptime"></label>',
    '            <select class="jdc-ofield" id="jdc-o-ptime" data-of="ptime"><option value="unknown" data-o="order_time_unknown"></option></select>',
    '          </div>',
    '        </div>',
    '        <label class="jdc-ocheck" data-of="pleap-wrap" hidden><input type="checkbox" data-of="pleap"><span data-o="order_leap"></span></label>',
    '        <p class="jdc-osec__note" data-o="order_partner_note"></p>',
    '      </div>',
    '      <div class="jdc-osec" data-of="sec-money" hidden>',
    '        <p class="jdc-osec__head" data-o="order_money_head"></p>',
    '        <div class="jdc-of">',
    '          <label class="jdc-of__lb" for="jdc-o-purpose" data-o="order_purpose"></label>',
    '          <select class="jdc-ofield" id="jdc-o-purpose" data-of="purpose"><option value="" data-o="order_purpose_ph"></option></select>',
    '        </div>',
    '      </div>',
    '      <div class="jdc-osec" data-of="sec-study" hidden>',
    '        <p class="jdc-osec__head" data-o="order_study_head"></p>',
    '        <div class="jdc-of">',
    '          <label class="jdc-of__lb" for="jdc-o-univ" data-o="order_univ"></label>',
    '          <input class="jdc-ofield" id="jdc-o-univ" type="text" maxlength="80" data-of="univ" data-o-ph="order_univ_ph">',
    '        </div>',
    '      </div>',
    '      <div class="jdc-osec" data-of="sec-naming" hidden>',
    '        <p class="jdc-osec__head" data-o="order_naming_head"></p>',
    '        <div class="jdc-of">',
    '          <label class="jdc-of__lb" for="jdc-o-naming-type" data-o="order_naming_type"></label>',
    '          <select class="jdc-ofield" id="jdc-o-naming-type" data-of="namingType"><option value="" data-o="order_naming_type_ph"></option></select>',
    '        </div>',
    '        <div class="jdc-ofrow">',
    '          <div class="jdc-of">',
    '            <label class="jdc-of__lb" for="jdc-o-surname" data-o="order_surname"></label>',
    '            <input class="jdc-ofield" id="jdc-o-surname" type="text" maxlength="20" data-of="surname" data-o-ph="order_surname_ph">',
    '          </div>',
    '          <div class="jdc-of">',
    '            <label class="jdc-of__lb" for="jdc-o-surname-hanja" data-o="order_surname_hanja"></label>',
    '            <input class="jdc-ofield" id="jdc-o-surname-hanja" type="text" maxlength="10" data-of="surnameHanja" data-o-ph="order_surname_hanja_ph">',
    '          </div>',
    '        </div>',
    '        <div class="jdc-of">',
    '          <label class="jdc-of__lb" for="jdc-o-current-name" data-o="order_current_name"></label>',
    '          <input class="jdc-ofield" id="jdc-o-current-name" type="text" maxlength="40" data-of="currentName" data-o-ph="order_current_name_ph">',
    '        </div>',
    '        <div class="jdc-of">',
    '          <label class="jdc-of__lb" for="jdc-o-naming-wish" data-o="order_naming_wish"></label>',
    '          <textarea class="jdc-ofield jdc-ofield--area" id="jdc-o-naming-wish" rows="2" maxlength="300" data-of="namingWish" data-o-ph="order_naming_wish_ph"></textarea>',
    '        </div>',
    '        <p class="jdc-osec__note" data-o="order_naming_note"></p>',
    '      </div>',
    '      <div class="jdc-of">',
    '        <label class="jdc-of__lb" for="jdc-o-email" data-o="order_email"></label>',
    '        <input class="jdc-ofield" id="jdc-o-email" type="email" inputmode="email" maxlength="80" autocomplete="email" data-of="email" data-o-ph="order_email_ph">',
    '      </div>',
    '      <div class="jdc-of">',
    '        <label class="jdc-of__lb" for="jdc-o-q" data-o="order_q"></label>',
    '        <textarea class="jdc-ofield jdc-ofield--area" id="jdc-o-q" rows="3" maxlength="1000" data-of="q" data-o-ph="order_q_ph"></textarea>',
    '      </div>',
    '      <label class="jdc-ocheck jdc-ocheck--agree"><input type="checkbox" data-of="agree"><span data-o="order_agree"></span></label>',
    '      <p class="jdc-oerr" data-jdc="oerr" role="alert" hidden></p>',
    '      <button type="submit" class="jdc-osubmit" data-jdc="osubmit"><span data-jdc="osubmit-text"></span></button>',
    '    </form>',
    '  </div>',
    '  <div class="jdc-body" data-jdc="body" role="log" aria-live="polite" aria-relevant="additions text" tabindex="-1">',
    '    <div class="jdc-day" data-jdc="day"></div>',
    '    <div class="jdc-msgs" data-jdc="msgs"></div>',
    '  </div>',
    '  <div class="jdc-chips" data-jdc="chips" role="group"></div>',
    '  <form class="jdc-composer" data-jdc="form" novalidate>',
    '    <div class="jdc-contact" data-jdc="contact">',
    '      <button type="button" class="jdc-contact__toggle" data-jdc="contact-toggle" aria-expanded="false">',
    '        <svg viewBox="0 0 24 24"><path d="M20 21a8 8 0 0 0-16 0"/><circle cx="12" cy="8" r="4"/></svg>',
    '        <span data-jdc="contact-text"></span>',
    '      </button>',
    '      <div class="jdc-contact__row" data-jdc="contact-row" hidden>',
    '        <input class="jdc-field" type="text" data-jdc="name" maxlength="40" autocomplete="name">',
    '        <input class="jdc-field" type="email" data-jdc="email" maxlength="80" autocomplete="email" inputmode="email">',
    '      </div>',
    '    </div>',
    '    <div class="jdc-inputrow">',
    '      <textarea class="jdc-input" data-jdc="input" rows="1" maxlength="1000" enterkeyhint="send"></textarea>',
    '      <button type="submit" class="jdc-send" data-jdc="send"><svg viewBox="0 0 24 24"><path d="M21 3L10.5 13.5"/><path d="M21 3l-6.5 18-4-8.5L2 8.5 21 3z"/></svg></button>',
    '    </div>',
    '    <p class="jdc-note" data-jdc="note"></p>',
    '  </form>',
    '  <footer class="jdc-foot"><img data-jdc="seal" alt=""><span data-jdc="foot-brand">지음당 · 知音堂</span></footer>',
    '</section>'
  ].join('\n');

  var $ = function (key) { return root.querySelector('[data-jdc="' + key + '"]'); };
  var o = function (key) { return root.querySelector('[data-of="' + key + '"]'); };
  var els = {
    fab: $('fab'), badge: $('badge'), panel: root.querySelector('.jdc-panel'),
    body: $('body'), msgs: $('msgs'), chips: $('chips'), form: $('form'),
    input: $('input'), send: $('send'), close: $('close'),
    contact: $('contact'), contactToggle: $('contact-toggle'), contactRow: $('contact-row'),
    name: $('name'), email: $('email')
  };
  var ord = {
    view: $('order'), form: $('oform'), back: $('order-back'), err: $('oerr'),
    submit: $('osubmit'), submitText: $('osubmit-text'),
    product: o('product'), name: o('name'), birth: o('birth'), time: o('time'),
    email: o('email'), q: o('q'), leap: o('leap'), leapWrap: o('leap-wrap'),
    rel: o('rel'), pbirth: o('pbirth'), ptime: o('ptime'), pleap: o('pleap'), pleapWrap: o('pleap-wrap'),
    purpose: o('purpose'), univ: o('univ'), agree: o('agree'),
    namingType: o('namingType'), surname: o('surname'), surnameHanja: o('surnameHanja'),
    currentName: o('currentName'), namingWish: o('namingWish'),
    gender: o('gender'), cal: o('cal'), pgender: o('pgender'), pcal: o('pcal'),
    secLove: o('sec-love'), secMoney: o('sec-money'), secStudy: o('sec-study'), secNaming: o('sec-naming')
  };
  function fillTimeOptions(sel) {
    for (var h = 0; h < 24; h++) {
      var v = (h < 10 ? '0' : '') + h + ':00';
      var op = document.createElement('option'); op.value = v; op.textContent = v; sel.appendChild(op);
    }
  }
  fillTimeOptions(ord.time); fillTimeOptions(ord.ptime);
  $('fab-emblem').src = ASSET_BASE + 'mark-emblem.svg';
  $('fab-seal').src = ASSET_BASE + 'seal-jieum.svg';
  $('tile').src = ASSET_BASE + 'mark-tile.svg';
  $('seal').src = ASSET_BASE + 'seal-jieum.svg';

  /* ----------------------------------------------------------- 언어 적용 */
  function applyLang(next) {
    lang = (next === 'ja' || next === 'en' || next === 'zh') ? next : 'ko';
    root.setAttribute('data-lang', lang);
    $('peek-text').textContent = t('peek');
    $('title').textContent = t('title');
    $('subtitle').textContent = t('subtitle');
    $('status').textContent = t('status');
    $('day').textContent = t('today');
    $('close').setAttribute('aria-label', t('close_aria'));
    els.fab.setAttribute('aria-label', t('fab_aria'));
    els.input.setAttribute('placeholder', t('placeholder'));
    els.input.setAttribute('aria-label', t('input_aria'));
    els.send.setAttribute('aria-label', t('send_aria'));
    els.name.setAttribute('placeholder', t('name_ph'));
    els.name.setAttribute('aria-label', t('name_ph'));
    els.email.setAttribute('placeholder', t('email_ph'));
    els.email.setAttribute('aria-label', t('email_ph'));
    $('note').textContent = t('note');
    $('foot-brand').textContent = t('foot_brand');
    updateContactToggle();
    renderChips();
    applyOrderLang();
    renderAllMessages();
    if (typingEl) { var tb = typingEl.querySelector('.jdc-bubble'); if (tb) tb.setAttribute('aria-label', t('typing')); }
  }

  function updateContactToggle() {
    var label = t('contact_toggle');
    if (state.name || state.email) {
      label = t('contact_saved') + (state.name || state.email);
    }
    $('contact-text').textContent = label;
  }

  function renderChips() {
    var chips = t('chips');
    els.chips.innerHTML = '';
    chips.forEach(function (pair) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'jdc-chip' + (pair[0] === 'order' ? ' jdc-chip--order' : '');
      b.setAttribute('data-topic', pair[0]);
      b.textContent = pair[1];
      b.addEventListener('click', function () {
        if (pair[0] === 'order') { openOrder(); return; }
        handleChip(pair[0], pair[1]);
      });
      els.chips.appendChild(b);
    });
  }

  /* --------------------------------------------------------- 메시지 렌더 */
  function resolvedText(msg) {
    return msg && msg.welcome ? t('welcome') : (msg ? msg.text : '');
  }
  function bubbleRow(msg) {
    var row = document.createElement('div');
    var mine = msg.role === 'customer';
    row.className = 'jdc-row ' + (mine ? 'jdc-row--me' : 'jdc-row--bot') + (msg.role === 'staff' ? ' jdc-row--staff' : '') + (msg.role === 'error' ? ' jdc-row--error' : '');
    row.setAttribute('data-mid', msg.id || '');
    if (!mine) {
      if (msg.role !== 'error') {
        var av = document.createElement('span');
        av.className = 'jdc-row__avatar';
        var im = document.createElement('img');
        im.src = ASSET_BASE + 'mark-tile.svg'; im.alt = '';
        av.appendChild(im); row.appendChild(av);
      }
      var bub = document.createElement('div');
      bub.className = 'jdc-bubble';
      if (msg.role !== 'error') {
        var who = document.createElement('div');
        who.className = 'jdc-bubble__who';
        if (msg.role === 'staff') {
          var seal = document.createElement('img');
          seal.src = ASSET_BASE + 'seal-jieum.svg'; seal.alt = '';
          who.appendChild(seal);
        }
        who.appendChild(document.createTextNode(t('bot_name')));
        bub.appendChild(who);
      }
      var tx = document.createElement('span');
      tx.className = 'jdc-bubble__text';
      tx.textContent = resolvedText(msg);
      bub.appendChild(tx);
      row.appendChild(bub);
      var tm = document.createElement('span');
      tm.className = 'jdc-time'; tm.textContent = fmtTime(msg.ts || Date.now());
      row.appendChild(tm);
    } else {
      var tm2 = document.createElement('span');
      tm2.className = 'jdc-time'; tm2.textContent = fmtTime(msg.ts || Date.now());
      row.appendChild(tm2);
      var bub2 = document.createElement('div');
      bub2.className = 'jdc-bubble';
      var tx2 = document.createElement('span');
      tx2.className = 'jdc-bubble__text';
      tx2.textContent = resolvedText(msg);
      bub2.appendChild(tx2);
      row.appendChild(bub2);
    }
    return row;
  }

  function ensureWelcome() {
    var has = state.messages.some(function (m) { return m && m.welcome; });
    if (!has) {
      state.messages.unshift({ id: 'welcome', role: 'bot', welcome: true, ts: Date.now() });
    }
  }

  function renderAllMessages() {
    if (!els.msgs) return;
    els.msgs.innerHTML = '';
    state.messages.forEach(function (m) { els.msgs.appendChild(bubbleRow(m)); });
    scrollToBottom(false);
  }

  function appendMessage(msg, persist) {
    state.messages.push(msg);
    els.msgs.appendChild(bubbleRow(msg));
    if (persist !== false) saveStore();
    scrollToBottom(true);
  }

  function scrollToBottom(smooth) {
    var b = els.body;
    if (!b) return;
    var run = function () {
      try { b.scrollTo({ top: b.scrollHeight, behavior: smooth ? 'smooth' : 'auto' }); }
      catch (e) { b.scrollTop = b.scrollHeight; }
    };
    if (smooth) requestAnimationFrame(run); else run();
  }

  function showTyping() {
    if (typingEl) return;
    typingEl = document.createElement('div');
    typingEl.className = 'jdc-row jdc-row--bot';
    var av = document.createElement('span');
    av.className = 'jdc-row__avatar';
    var im = document.createElement('img'); im.src = ASSET_BASE + 'mark-tile.svg'; im.alt = '';
    av.appendChild(im);
    var bub = document.createElement('div');
    bub.className = 'jdc-bubble';
    bub.setAttribute('aria-label', t('typing'));
    bub.innerHTML = '<span class="jdc-typing" aria-hidden="true"><i></i><i></i><i></i></span>';
    typingEl.appendChild(av); typingEl.appendChild(bub);
    els.msgs.appendChild(typingEl);
    scrollToBottom(true);
  }
  function hideTyping() {
    if (typingEl && typingEl.parentNode) typingEl.parentNode.removeChild(typingEl);
    typingEl = null;
  }

  /* -------------------------------------------------------------- 데모 응답 */
  function demoReply(topic, text) {
    var d = t('demo');
    if (topic && d[topic]) return d[topic];
    var low = (text || '').toLowerCase();
    if (/가격|비용|얼마|기간|며칠|언제|price|cost|how long|turnaround|料金|値段|期間|いくら|價格|價錢|費用|多少|期間|多久|幾頁/.test(low + ' ' + (text || ''))) return d.price;
    if (/생년|출생|시간|날짜|수정|고치|correct|birth|fix|生年月日|時刻|直|生日|出生|日期|修改|更正/.test(low + ' ' + (text || ''))) return d.birth;
    if (/입금|계좌|결제|페이팔|paypal|bank|payment|transfer|振込|入金|支払|匯款|轉帳|付款|銀行|支付/.test(low + ' ' + (text || ''))) return d.pay;
    if (/추가|질문|발송|받았|리포트|follow|question|received|追加|質問|届|追加問題|收到|報告|提問|寄送/.test(low + ' ' + (text || ''))) return d.followup;
    return d.fallback;
  }

  /* --------------------------------------------------------------- API */
  function apiCall(payload) {
    return fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
      body: JSON.stringify(payload),
      credentials: 'omit'
    }).then(function (res) {
      return res.json().catch(function () { return null; }).then(function (data) {
        if (!res.ok || !data || data.ok !== true) {
          var err = new Error((data && data.error) || ('HTTP ' + res.status));
          err.code = data && data.error;
          err.status = res.status;
          throw err;
        }
        return data;
      });
    });
  }

  function handleChip(topic, label) {
    els.input.value = label;
    autoGrow();
    submitText(label, topic);
  }

  function submitText(text, topic) {
    text = (text || '').replace(/\s+$/, '');
    if (!text || sending) return;
    if (isOpen && els.input.value.trim() === text) { els.input.value = ''; autoGrow(); }
    sending = true;
    updateSendDisabled();

    var local = { id: uid('tmp'), role: 'customer', text: text, ts: Date.now() };
    appendMessage(local);
    persistContact();

    if (DEMO) {
      showTyping();
      var reply = demoReply(topic, text);
      window.setTimeout(function () {
        hideTyping();
        appendMessage({ id: uid('bot'), role: 'bot', text: reply, ts: Date.now() });
        sending = false; updateSendDisabled();
      }, 650 + Math.min(900, text.length * 12));
      return;
    }

    var payload = { action: 'send', session_id: state.sid || null, text: text, name: state.name || '', email: state.email || '', lang: lang };
    var tmpId = local.id;
    apiCall(payload).then(function (data) {
      if (data.session_id) state.sid = data.session_id;
      if (data.message && data.message.id) {
        var row = els.msgs.querySelector('[data-mid="' + tmpId + '"]');
        local.id = data.message.id;
        local.ts = data.message.ts || local.ts;
        if (row) {
          row.setAttribute('data-mid', local.id);
          var tm = row.querySelector('.jdc-time');
          if (tm) tm.textContent = fmtTime(local.ts);
        }
      }
      if (data.session && data.session.name && !state.name) state.name = data.session.name;
      saveStore();
    }).catch(function () {
      appendMessage({ id: uid('err'), role: 'error', text: t('err_send'), ts: Date.now() });
    }).then(function () {
      sending = false; updateSendDisabled();
      schedulePoll(1200);
    });
  }

  function pollOnce() {
    if (DEMO || !state.sid || busyPoll) return;
    if (document.visibilityState === 'hidden') return;
    busyPoll = true;
    var since = state.lastPollTs;
    if (!since) {
      var last = state.messages[state.messages.length - 1];
      since = last ? last.ts : 0;
      // 로컬 기록이 비어 있으면 서버 기록 전체를 받아옵니다.
      if (!state.messages.length) since = 0;
    }
    apiCall({ action: 'poll', session_id: state.sid, since: since }).then(function (data) {
      var incoming = Array.isArray(data.messages) ? data.messages : [];
      var maxTs = since;
      incoming.forEach(function (m) {
        if (!m || typeof m.text !== 'string') return;
        if (m.ts > maxTs) maxTs = m.ts;
        if (state.messages.some(function (x) { return x.id === m.id; })) return;
        appendMessage({ id: m.id || uid('s'), role: m.role === 'customer' ? 'customer' : (m.role === 'staff' ? 'staff' : 'bot'), text: m.text, ts: m.ts || Date.now() });
      });
      if (maxTs > state.lastPollTs) { state.lastPollTs = maxTs; saveStore(); }
    }).catch(function () { /* 폴링 실패는 조용히 넘김 */ }).then(function () {
      busyPoll = false;
    });
  }

  function schedulePoll(delay) {
    window.clearTimeout(pollTimer);
    if (DEMO || !state.sid) return;
    pollTimer = window.setTimeout(function loop() {
      pollOnce();
      pollTimer = window.setTimeout(loop, POLL_MS);
    }, delay === undefined ? POLL_MS : delay);
  }

  /* ------------------------------------------------------------ 폼/입력 */
  function autoGrow() {
    var el = els.input;
    el.style.height = 'auto';
    el.style.height = Math.min(96, Math.max(24, el.scrollHeight)) + 'px';
  }
  function updateSendDisabled() {
    var empty = els.input.value.trim().length === 0;
    els.send.disabled = empty || sending;
  }
  function persistContact() {
    var n = els.name.value.trim().slice(0, 40);
    var e = els.email.value.trim().slice(0, 80);
    if (e && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) e = state.email || '';
    var changed = (n !== state.name) || (e !== state.email);
    state.name = n; state.email = e;
    if (changed) { saveStore(); updateContactToggle(); }
  }

  els.input.addEventListener('input', function () { autoGrow(); updateSendDisabled(); });
  els.input.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
      e.preventDefault();
      els.form.requestSubmit ? els.form.requestSubmit() : submitText(els.input.value);
    }
  });
  els.form.addEventListener('submit', function (e) {
    e.preventDefault();
    var text = els.input.value.trim();
    if (!text) return;
    els.input.value = ''; autoGrow(); updateSendDisabled();
    submitText(text);
  });
  els.contactToggle.addEventListener('click', function () {
    var open = els.contactRow.hidden;
    els.contactRow.hidden = !open;
    els.contact.classList.toggle('is-open', open);
    els.contactToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) els.name.focus();
  });
  els.name.addEventListener('change', persistContact);
  els.email.addEventListener('change', persistContact);
  els.name.addEventListener('blur', persistContact);
  els.email.addEventListener('blur', persistContact);

  /* ------------------------------------------------------------ 주문 카드 */
  function applyOrderLang() {
    Array.prototype.forEach.call(root.querySelectorAll('[data-o]'), function (el) {
      var v = t(el.getAttribute('data-o'));
      el.textContent = (v === undefined || v === null) ? '' : v;
    });
    Array.prototype.forEach.call(root.querySelectorAll('[data-o-ph]'), function (el) {
      el.setAttribute('placeholder', t(el.getAttribute('data-o-ph')) || '');
    });
    var pdict = t('order_products') || {};
    var cur = ord.product.value;
    ord.product.innerHTML = '';
    var ph = document.createElement('option'); ph.value = ''; ph.textContent = t('order_product_ph'); ord.product.appendChild(ph);
    PRODUCTS.forEach(function (pr) {
      var op = document.createElement('option'); op.value = pr.id; op.textContent = pdict[pr.id] || pr.id; ord.product.appendChild(op);
    });
    ord.product.value = cur;
    if (ord.product.value !== cur) ord.product.value = '';
    fillOrderSelect(ord.rel, REL_VALUES, t('order_rel_opts') || [], t('order_rel_ph'));
    fillOrderSelect(ord.purpose, PURPOSE_VALUES, t('order_purpose_opts') || [], t('order_purpose_ph'));
    fillOrderSelect(ord.namingType, NAMING_VALUES, t('order_naming_type_opts') || [], t('order_naming_type_ph'));
    syncOrderSubmit();
    if (orderErrKey && !ord.err.hidden) ord.err.textContent = t(orderErrKey) || '';
    syncOrderCond();
  }

  function fillOrderSelect(sel, values, labels, placeholder) {
    var cur = sel.value;
    sel.innerHTML = '';
    var ph = document.createElement('option'); ph.value = ''; ph.textContent = placeholder; sel.appendChild(ph);
    values.forEach(function (v, i) {
      var op = document.createElement('option'); op.value = v; op.textContent = labels[i] || v; sel.appendChild(op);
    });
    sel.value = cur;
    if (sel.value !== cur) sel.value = '';
  }

  function orderRadioVal(key) {
    var el = root.querySelector('[data-of="' + key + '"] input:checked');
    return el ? el.value : '';
  }

  function syncOrderCond() {
    var pr = productById(ord.product.value);
    var topic = pr ? pr.topic : '';
    ord.secLove.hidden = topic !== 'love';
    ord.secMoney.hidden = topic !== 'money';
    ord.secStudy.hidden = topic !== 'study';
    ord.secNaming.hidden = topic !== 'naming';
    var isLunar = orderRadioVal('cal') === 'lunar';
    ord.leapWrap.hidden = !isLunar;
    if (!isLunar) ord.leap.checked = false;
    var pLunar = orderRadioVal('pcal') === 'lunar';
    ord.pleapWrap.hidden = !pLunar;
    if (!pLunar) ord.pleap.checked = false;
  }

  function clearOrderError() {
    orderErrKey = '';
    ord.err.hidden = true;
    ord.err.textContent = '';
  }
  function setOrderError(key, focusEl) {
    orderErrKey = key;
    ord.err.textContent = t(key) || '';
    ord.err.hidden = false;
    if (ord.err.scrollIntoView) {
      try { ord.err.scrollIntoView({ block: 'nearest' }); } catch (e) {}
    }
    if (focusEl && focusEl.focus) {
      try { focusEl.focus({ preventScroll: true }); } catch (e) { focusEl.focus(); }
    }
  }

  function formatOrderBirth(el) {
    var v = el.value.replace(/[^0-9]/g, '').slice(0, 8);
    if (v.length > 4) v = v.slice(0, 4) + '-' + v.slice(4);
    if (v.length > 7) v = v.slice(0, 7) + '-' + v.slice(7);
    el.value = v;
  }

  function orderCheckBirthDate(v) {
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

  function collectOrder() {
    var pr = productById(ord.product.value);
    return {
      productId: pr ? pr.id : '',
      topic: pr ? pr.topic : '',
      name: ord.name.value.trim().slice(0, 40),
      gender: orderRadioVal('gender'),
      birth: ord.birth.value.trim(),
      cal: orderRadioVal('cal') || 'solar',
      leap: !!ord.leap.checked,
      time: ord.time.value || 'unknown',
      email: ord.email.value.trim().slice(0, 80),
      q: ord.q.value.trim().slice(0, 1000),
      agree: !!ord.agree.checked,
      rel: ord.rel.value || '',
      pgender: orderRadioVal('pgender'),
      pbirth: ord.pbirth.value.trim(),
      pcal: orderRadioVal('pcal') || 'solar',
      pleap: !!ord.pleap.checked,
      ptime: ord.ptime.value || 'unknown',
      purpose: ord.purpose.value || '',
      univ: ord.univ.value.trim().slice(0, 80),
      namingType: ord.namingType.value || '',
      surname: ord.surname.value.trim().slice(0, 20),
      surnameHanja: ord.surnameHanja.value.trim().slice(0, 10),
      currentName: ord.currentName.value.trim().slice(0, 40),
      namingWish: ord.namingWish.value.trim().slice(0, 300)
    };
  }

  function validateOrder(d) {
    if (!d.productId) return { key: 'order_err_product', el: ord.product };
    if (!d.name) return { key: 'order_err_name', el: ord.name };
    if (!d.gender) return { key: 'order_err_gender', el: ord.gender.querySelector('input') };
    if (!d.birth) return { key: 'order_err_birth_req', el: ord.birth };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d.birth)) return { key: 'order_err_birth_fmt', el: ord.birth };
    var bc = orderCheckBirthDate(d.birth);
    if (bc === 'invalid') return { key: 'order_err_birth_invalid', el: ord.birth };
    if (bc === 'future') return { key: 'order_err_birth_future', el: ord.birth };
    if (d.topic === 'love') {
      if (!d.rel) return { key: 'order_err_rel', el: ord.rel };
      if (d.pbirth && (!/^\d{4}-\d{2}-\d{2}$/.test(d.pbirth) || orderCheckBirthDate(d.pbirth) !== 'ok')) {
        return { key: 'order_err_pbirth', el: ord.pbirth };
      }
    }
    if (d.topic === 'naming') {
      if (!d.namingType) return { key: 'order_err_naming_type', el: ord.namingType };
      if (!d.surname) return { key: 'order_err_surname', el: ord.surname };
      if (d.namingType !== '아호·예명' && !d.surnameHanja) return { key: 'order_err_surname_hanja', el: ord.surnameHanja };
    }
    if (!d.email) return { key: 'order_err_email_req', el: ord.email };
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(d.email)) return { key: 'order_err_email_fmt', el: ord.email };
    if (!d.q) return { key: 'order_err_q', el: ord.q };
    if (!d.agree) return { key: 'order_err_agree', el: ord.agree };
    return null;
  }

  function orderCalKo(cal, leap) { return cal === 'lunar' ? (leap ? '음력 (윤달)' : '음력') : '양력'; }
  function orderTimeKo(v) { return (!v || v === 'unknown') ? '모름 — 삼주로 풀이' : v; }
  function orderCalText(d) {
    if (d.cal === 'lunar') return t('order_lunar') + (d.leap ? ' (' + t('order_leap_short') + ')' : '');
    return t('order_solar');
  }

  /* 홈페이지 의뢰 폼(app.js requestPayload)과 같은 필드 이름 — 메일 파이프라인이 그대로 읽습니다. */
  function buildOrderPayload(d) {
    var pr = productById(d.productId);
    var langName = { ko: '한국어 (ko)', ja: '日本語 (ja)', en: 'English (en)', zh: '繁體中文 (zh-TW)' }[lang] || '한국어 (ko)';
    var payload = {
      '접수경로': '지음당 채팅 주문 (채팅창 주문 카드)',
      '이름': d.name,
      '성별': d.gender === 'male' ? '남성' : '여성',
      '생년월일': d.birth,
      '양력/음력': orderCalKo(d.cal, d.leap),
      '태어난시간': orderTimeKo(d.time),
      '주제': pr.mailTopic,
      '선택상품': pr.mailPlan,
      '이메일': d.email,
      '궁금한점': d.q || '(적지 않음)',
      '언어': langName,
      '_subject': '지음당 의뢰서 — ' + d.name + ' · ' + pr.mailTopic + ' · ' + pr.mailPlanName,
      '_template': 'table',
      '_captcha': 'false',
      '_honey': ''
    };
    if (d.topic === 'love') {
      if (d.rel) payload['관계유형'] = d.rel;
      var hasBirth = !!d.pbirth;
      var hasAny = hasBirth || !!d.pgender || (d.ptime && d.ptime !== 'unknown');
      payload['상대방정보여부'] = hasBirth ? '상대방 생년월일시 기재됨'
        : (hasAny ? '일부만 기재 (생년월일 미기재)' : '미기재 (모름 또는 비워 둠)');
      if (hasBirth) {
        payload['상대방성별'] = d.pgender === 'male' ? '남성' : (d.pgender === 'female' ? '여성' : '미선택');
        payload['상대방생년월일'] = d.pbirth;
        payload['상대방양력음력'] = orderCalKo(d.pcal, d.pleap);
        payload['상대방태어난시간'] = orderTimeKo(d.ptime);
        payload['상대방생년월일시'] = [
          d.pgender === 'male' ? '남성' : (d.pgender === 'female' ? '여성' : ''),
          d.pbirth, orderCalKo(d.pcal, d.pleap), orderTimeKo(d.ptime)
        ].filter(function (x) { return !!x; }).join(' · ');
      }
    }
    if (d.topic === 'money' && d.purpose) payload['세부유형'] = d.purpose;
    if (d.topic === 'study' && d.univ) payload['대학/캠퍼스'] = d.univ;
    if (d.topic === 'naming') {
      if (d.namingType) payload['작명구분'] = d.namingType;
      if (d.surname) payload['성씨(한글)'] = d.surname;
      if (d.surnameHanja) payload['성씨(한자)'] = d.surnameHanja;
      if (d.currentName) payload['현재이름'] = d.currentName;
      if (d.namingWish) payload['희망이미지/돌림자/피할글자'] = d.namingWish;
    }
    if (/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(d.email)) payload['_replyto'] = d.email;
    return payload;
  }

  function buildOrderSummary(d) {
    var pr = productById(d.productId);
    var pdict = t('order_products') || {};
    var topics = t('order_topics') || {};
    var lines = [];
    lines.push(t('order_ok_head'));
    lines.push(t('order_label_topic') + ': ' + (topics[pr.topic] || pr.mailTopic));
    lines.push(t('order_label_product') + ': ' + (pdict[pr.id] || pr.mailPlan));
    lines.push(t('order_label_name') + ': ' + d.name);
    lines.push(t('order_label_gender') + ': ' + (d.gender === 'male' ? t('order_male') : t('order_female')));
    lines.push(t('order_label_birth') + ': ' + d.birth + ' · ' + orderCalText(d));
    lines.push(t('order_label_time') + ': ' + (d.time === 'unknown' ? t('order_time_unknown') : d.time));
    if (d.topic === 'love') {
      var rels = t('order_rel_opts') || [];
      var ri = REL_VALUES.indexOf(d.rel);
      if (d.rel) lines.push(t('order_label_rel') + ': ' + (ri >= 0 ? rels[ri] : d.rel));
      if (d.pbirth) {
        var parts = [];
        if (d.pgender) parts.push(d.pgender === 'male' ? t('order_male') : t('order_female'));
        parts.push(d.pbirth + ' · ' + (d.pcal === 'lunar' ? (t('order_lunar') + (d.pleap ? ' (' + t('order_leap_short') + ')' : '')) : t('order_solar')));
        parts.push(d.ptime && d.ptime !== 'unknown' ? d.ptime : t('order_time_unknown'));
        lines.push(t('order_label_partner') + ': ' + parts.join(' · '));
      }
    }
    if (d.topic === 'money' && d.purpose) {
      var purs = t('order_purpose_opts') || [];
      var pi = PURPOSE_VALUES.indexOf(d.purpose);
      lines.push(t('order_label_purpose') + ': ' + (pi >= 0 ? purs[pi] : d.purpose));
    }
    if (d.topic === 'study' && d.univ) lines.push(t('order_label_univ') + ': ' + d.univ);
    if (d.topic === 'naming') {
      var nts = t('order_naming_type_opts') || [];
      var ni = NAMING_VALUES.indexOf(d.namingType);
      if (d.namingType) lines.push(t('order_label_naming_type') + ': ' + (ni >= 0 ? nts[ni] : d.namingType));
      if (d.surname || d.surnameHanja) lines.push(t('order_label_surname') + ': ' + [d.surname, d.surnameHanja].filter(function (x) { return !!x; }).join(' · '));
      if (d.currentName) lines.push(t('order_label_current_name') + ': ' + d.currentName);
      if (d.namingWish) lines.push(t('order_label_wish') + ': ' + d.namingWish);
    }
    lines.push(t('order_label_email') + ': ' + d.email);
    lines.push(t('order_label_q') + ': ' + d.q);
    return lines.join('\n');
  }

  function syncOrderSubmit() {
    ord.submit.disabled = orderSending;
    ord.submit.setAttribute('aria-busy', orderSending ? 'true' : 'false');
    ord.submitText.textContent = orderSending ? t('order_submitting') : t('order_submit');
  }

  function sendOrderMail(payload) {
    if (!ORDER_ENDPOINT || !window.fetch) return Promise.resolve(false);
    var ctrl = null, timer = null;
    try {
      if (window.AbortController) {
        ctrl = new AbortController();
        timer = window.setTimeout(function () { try { ctrl.abort(); } catch (e) {} }, 12000);
      }
    } catch (e) { ctrl = null; }
    var opts = { method: 'POST', headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' }, body: JSON.stringify({ source: 'chat', fields: payload }), credentials: 'same-origin' };
    if (ctrl) opts.signal = ctrl.signal;
    return fetch(ORDER_ENDPOINT, opts).then(function (res) {
      return res.json().catch(function () { return null; }).then(function (data) {
        if (!res.ok) return false;
        if (!data) return true;
        return data.success === true || data.success === 'true' || data.ok === true || data.ok === 'true';
      });
    }).catch(function () { return false; }).then(function (ok) {
      if (timer) window.clearTimeout(timer);
      return ok;
    });
  }

  function sendOrderToChat(summary, d) {
    if (DEMO) return Promise.resolve(null);
    return apiCall({ action: 'send', session_id: state.sid || null, text: summary, name: d.name, email: d.email, lang: lang })
      .then(function (data) {
        if (data.session_id) state.sid = data.session_id;
        if (data.session && data.session.name && !state.name) state.name = data.session.name;
        return data;
      }).catch(function () { return null; });
  }

  function submitOrder(e) {
    if (e && e.preventDefault) e.preventDefault();
    if (orderSending) return;
    var d = collectOrder();
    var bad = validateOrder(d);
    if (bad) { setOrderError(bad.key, bad.el); return; }
    clearOrderError();
    orderSending = true;
    syncOrderSubmit();
    var summary = buildOrderSummary(d);

    if (DEMO) {
      window.setTimeout(function () { finishOrder(d, summary, null); }, 700);
      return;
    }

    var payload = buildOrderPayload(d);
    sendOrderMail(payload).then(function (ok) {
      if (!ok) throw new Error('order_failed');
      return sendOrderToChat(summary, d);
    }).then(function (chatData) {
      finishOrder(d, summary, chatData);
    }).catch(function () {
      orderSending = false;
      syncOrderSubmit();
      setOrderError('order_err_send', ord.submit);
    });
  }

  function finishOrder(d, summary, chatData) {
    orderSending = false;
    syncOrderSubmit();
    state.name = d.name; state.email = d.email;
    updateContactToggle();
    var msg = { id: uid('ord'), role: 'customer', text: summary, ts: Date.now() };
    if (chatData && chatData.message && chatData.message.id) {
      msg.id = chatData.message.id;
      msg.ts = chatData.message.ts || msg.ts;
    }
    appendMessage(msg);
    appendMessage({ id: uid('bot'), role: 'bot', text: t('order_ok_pay'), ts: Date.now() });
    resetOrderForm();
    closeOrder(true);
    if (!DEMO) schedulePoll(1200);
  }

  function resetOrderForm() {
    try { ord.form.reset(); } catch (e) {}
    var calSolar = root.querySelector('[data-of="cal"] input[value="solar"]');
    if (calSolar) calSolar.checked = true;
    var pcalSolar = root.querySelector('[data-of="pcal"] input[value="solar"]');
    if (pcalSolar) pcalSolar.checked = true;
    ord.time.value = 'unknown'; ord.ptime.value = 'unknown';
    clearOrderError();
    syncOrderCond();
    syncOrderSubmit();
  }

  function openOrder() {
    if (!isOpen) open();
    orderOpen = true;
    root.classList.add('is-order');
    ord.view.hidden = false;
    clearOrderError();
    syncOrderCond();
    ord.view.scrollTop = 0;
    window.setTimeout(function () {
      if (!orderOpen) return;
      if (!ord.product.value) { try { ord.product.focus({ preventScroll: true }); } catch (e) {} }
    }, 80);
  }
  function closeOrder(silent) {
    orderOpen = false;
    root.classList.remove('is-order');
    ord.view.hidden = true;
    if (!silent) {
      scrollToBottom(false);
      try { els.input.focus({ preventScroll: true }); } catch (e) {}
    }
  }

  ord.back.addEventListener('click', function () { closeOrder(false); });
  ord.form.addEventListener('submit', submitOrder);
  ord.product.addEventListener('change', function () { clearOrderError(); syncOrderCond(); });
  ord.birth.addEventListener('input', function () { formatOrderBirth(ord.birth); });
  ord.pbirth.addEventListener('input', function () { formatOrderBirth(ord.pbirth); });
  Array.prototype.forEach.call(root.querySelectorAll('[data-of="cal"] input, [data-of="pcal"] input'), function (r) {
    r.addEventListener('change', syncOrderCond);
  });
  Array.prototype.forEach.call(ord.form.querySelectorAll('input, select, textarea'), function (el) {
    var clearIfShown = function () { if (!ord.err.hidden) clearOrderError(); };
    el.addEventListener('input', clearIfShown);
    el.addEventListener('change', clearIfShown);
  });

  /* ------------------------------------------------------------ 열고 닫기 */
  function open() {
    if (isOpen) return;
    isOpen = true;
    root.classList.add('is-open');
    root.classList.add('is-peek-off');
    els.panel.hidden = false;
    els.fab.setAttribute('aria-expanded', 'true');
    document.documentElement.style.setProperty('--jdc-open', '1');
    try { window.sessionStorage.setItem(PEEK_KEY, '1'); } catch (e) {}
    window.setTimeout(function () { els.input.focus({ preventScroll: true }); }, 120);
    if (placed) window.setTimeout(reclampPanel, 340);
    pollOnce();
    schedulePoll();
  }
  function close() {
    if (!isOpen) return;
    isOpen = false;
    root.classList.remove('is-open');
    els.fab.setAttribute('aria-expanded', 'false');
    window.clearTimeout(pollTimer);
    window.setTimeout(function () { if (!isOpen) els.panel.hidden = true; }, 320);
    els.fab.focus({ preventScroll: true });
  }
  function toggle() { if (isOpen) close(); else open(); }

  els.fab.addEventListener('click', toggle);
  els.close.addEventListener('click', close);
  root.querySelector('[data-jdc="peek"]').addEventListener('click', open);
  els.panel.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') { e.stopPropagation(); close(); return; }
    if (e.key !== 'Tab') return;
    var f = Array.prototype.filter.call(els.panel.querySelectorAll('button:not([disabled]), textarea, input, [tabindex]:not([tabindex="-1"])'), function (el) {
      return !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
    });
    if (!f.length) return;
    var first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });

  /* ------------------------------------------- PC 헤더 드래그로 패널 위치 이동 */
  /* PC(>600px)에서만 동작. 헤더(닫기 버튼 제외)를 잡고 끌면 패널이 left/top 고정 위치로 바뀌어
     화면 안 · 상단 내비게이션(.hdr) 아래로 클램핑되며 이동합니다. 모바일(≤600px)은 기존 전체 화면 시트 그대로입니다. */
  var DESKTOP_MIN = 601;
  var DRAG_MARGIN = 12;
  var DRAG_GAP_TOP = 12;
  var drag = null;      /* { id, startX, startY, left, top, moved } */
  var placed = false;   /* 드래그로 위치를 옮긴 상태인지 */
  var posLeft = null, posTop = null; /* 마지막으로 옮긴 left/top (패널이 닫혀 숨은 동안에도 보관) */

  function isDesktopViewport() { return window.innerWidth >= DESKTOP_MIN; }

  function dragBounds() {
    var topBar = 0;
    var hdr = document.querySelector('.hdr'); /* 사이트 상단 sticky 내비게이션 */
    if (hdr) {
      var hr = hdr.getBoundingClientRect();
      if (hr.top <= 4 && hr.bottom > 0 && hr.bottom < window.innerHeight * 0.4) topBar = hr.bottom;
    }
    var w = els.panel.offsetWidth || 352, h = els.panel.offsetHeight || 520;
    var minX = DRAG_MARGIN, minY = Math.round(topBar) + DRAG_GAP_TOP;
    var maxX = Math.max(minX, window.innerWidth - w - DRAG_MARGIN);
    var maxY = Math.max(minY, window.innerHeight - h - DRAG_MARGIN);
    return { minX: minX, maxX: maxX, minY: minY, maxY: maxY };
  }

  function clampPanelPos(left, top) {
    var b = dragBounds();
    return {
      left: Math.min(Math.max(left, b.minX), b.maxX),
      top: Math.min(Math.max(top, b.minY), b.maxY)
    };
  }

  function detachPanelToFixed(rect) {
    els.panel.style.position = 'fixed';
    els.panel.style.left = rect.left + 'px';
    els.panel.style.top = rect.top + 'px';
    els.panel.style.right = 'auto';
    els.panel.style.bottom = 'auto';
  }

  function setPanelPos(left, top) {
    var p = clampPanelPos(left, top);
    posLeft = p.left;
    posTop = p.top;
    els.panel.style.left = p.left + 'px';
    els.panel.style.top = p.top + 'px';
  }

  function resetPanelPos() {
    placed = false;
    drag = null;
    posLeft = null;
    posTop = null;
    root.classList.remove('is-dragging');
    els.panel.style.position = '';
    els.panel.style.left = '';
    els.panel.style.top = '';
    els.panel.style.right = '';
    els.panel.style.bottom = '';
  }

  function reclampPanel() {
    if (!isDesktopViewport()) { if (placed) resetPanelPos(); return; }
    if (!placed || posLeft === null) return;
    /* 닫혀 숨은 패널은 getBoundingClientRect 가 0 이므로 보관한 좌표를 현재 화면에 맞춰 다시 클램프 */
    setPanelPos(posLeft, posTop);
  }

  var headEl = els.panel.querySelector('.jdc-head');
  if (headEl) {
    headEl.addEventListener('pointerdown', function (e) {
      if (!isDesktopViewport() || !isOpen) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (e.target && e.target.closest && e.target.closest('.jdc-close')) return;
      var r = els.panel.getBoundingClientRect();
      drag = { id: e.pointerId, startX: e.clientX, startY: e.clientY, left: r.left, top: r.top, moved: false };
      root.classList.add('is-dragging');
      try { headEl.setPointerCapture(e.pointerId); } catch (err) {}
      if (e.preventDefault) e.preventDefault();
    });
    var onMove = function (e) {
      if (!drag || e.pointerId !== drag.id) return;
      var dx = e.clientX - drag.startX, dy = e.clientY - drag.startY;
      if (!drag.moved) { /* 헤더를 살짝 누르기만 한 경우는 위치 고정으로 바꾸지 않음 */
        if (Math.abs(dx) < 2 && Math.abs(dy) < 2) return;
        drag.moved = true;
        placed = true;
        detachPanelToFixed({ left: drag.left, top: drag.top });
      }
      setPanelPos(drag.left + dx, drag.top + dy);
      if (e.preventDefault) e.preventDefault();
    };
    var onEnd = function (e) {
      if (!drag) return;
      if (e && e.pointerId !== undefined && e.pointerId !== drag.id) return;
      var id = drag.id;
      drag = null;
      root.classList.remove('is-dragging');
      try { if (headEl.hasPointerCapture && headEl.hasPointerCapture(id)) headEl.releasePointerCapture(id); } catch (err) {}
    };
    headEl.addEventListener('pointermove', onMove);
    headEl.addEventListener('pointerup', onEnd);
    headEl.addEventListener('pointercancel', onEnd);
    headEl.addEventListener('lostpointercapture', onEnd);
  }
  window.addEventListener('resize', reclampPanel);
  window.addEventListener('orientationchange', reclampPanel);

  /* --------------------------------------------------------------- 마운트 */
  document.body.appendChild(root);
  ensureWelcome();
  applyLang(lang);
  saveStore();

  // 첫 방문(또는 아직 안 연 경우)에만 말풍선 안내 표시
  var peeked = false;
  try { peeked = window.sessionStorage.getItem(PEEK_KEY) === '1'; } catch (e) {}
  if (peeked) root.classList.add('is-peek-off');

  // 사이트 언어 버튼(KR/JP/EN)이 <html lang> 을 바꾸면 위젯도 따라갑니다.
  if (window.MutationObserver) {
    new MutationObserver(function () {
      var l = detectLang();
      if (l !== lang) applyLang(l);
    }).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
  }

  window.JieumdangChat = {
    __mounted: true,
    open: open,
    close: close,
    toggle: toggle,
    openOrder: openOrder,
    closeOrder: closeOrder,
    setLang: function (l) { applyLang(l); },
    getLang: function () { return lang; },
    resetPosition: resetPanelPos,
    reset: function () {
      try { window.localStorage.removeItem(STORE_KEY); } catch (e) {}
      state = loadStore();
      ensureWelcome();
      renderAllMessages();
      updateContactToggle();
    },
    _state: function () { return { lang: lang, open: isOpen, demo: DEMO, sid: state.sid, count: state.messages.length, order: orderOpen }; }
  };
})();
