/* ==========================================================================
   study-app-features-pack.js (v9 - Full Integrated)
   - 문제 인쇄 개편: 문제별 선택 체크박스 + 상단 일괄 인쇄 버튼 + 진짜 문제(제목/본문)만 깔끔하게 배치
   - 미답변 본인 계정 인식: 임의 폴백 제거(미인식 시 ''), 폴백 상황에서는 미답변 필터 미작동(전체 표시)
   - 개구리 파인더 이동 강화: 앱 탭/뷰 전환 훅 + 텍스트/속성 다중 매칭 + 내부 스크롤 컨테이너 지원
   - "글꼴 및 보기 설정": 글꼴 버튼(각 글꼴 적용 표시) + 글자/화면 배율 조정(슬라이더 + 숫자 입력)
   - 입력 중 '개구리' 실시간 초록 이펙트 자동 강조 (textarea/input 미러 하이라이트)
   - 모바일(세로로 긴) 환경: 플로팅 위젯 숨김, 상단 바 버튼 클릭 시 팝업 표시
   - 데스크톱: 우하단 플로팅 파이형 위젯 표시 (헤더 드래그, 관성 미끄러짐, 화면 가장자리 충돌/반사)
   ========================================================================== */

(function () {
  if (window.__studyFeaturesPackInstalled) return;
  window.__studyFeaturesPackInstalled = true;

  /* ------------------------------------------------------------------------
     0. 오픈소스 글꼴팩 목록 (Google Fonts + jsDelivr/Noonnu CDN)
     ------------------------------------------------------------------------ */
  const FONT_PACKS = [
    {
      id: 'default',
      group: '기본',
      label: '기본 시스템',
      family: "system-ui, -apple-system, 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif",
      href: ''
    },
    {
      id: 'pretendard',
      group: '깔끔/고딕',
      label: 'Pretendard',
      family: "'Pretendard Variable', 'Pretendard', system-ui, sans-serif",
      href: 'https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css'
    },
    {
      id: 'suit',
      group: '깔끔/고딕',
      label: 'SUIT',
      family: "'SUIT Variable', 'SUIT', system-ui, sans-serif",
      href: 'https://cdn.jsdelivr.net/gh/sun-typeface/SUIT/fonts/variable/woff2/SUIT-Variable.css'
    },
    {
      id: 'wanted',
      group: '깔끔/고딕',
      label: 'Wanted Sans',
      family: "'Wanted Sans Variable', 'Wanted Sans', system-ui, sans-serif",
      href: 'https://cdn.jsdelivr.net/gh/wanteddev/wanted-sans@v1.0.3/packages/wanted-sans/fonts/webfonts/variable/split/WantedSansVariable.min.css'
    },
    {
      id: 'noto-sans',
      group: '깔끔/고딕',
      label: 'Noto Sans KR',
      family: "'Noto Sans KR', sans-serif",
      href: 'https://fonts.googleapis.com/css2?family=Noto+Sans+KR:wght@400;500;700;900&display=swap'
    },
    {
      id: 'ibm-plex',
      group: '깔끔/고딕',
      label: 'IBM Plex Sans KR',
      family: "'IBM Plex Sans KR', sans-serif",
      href: 'https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+KR:wght@400;700&display=swap'
    },
    {
      id: 'gowun-dodum',
      group: '돋움/굴림',
      label: '고운돋움 (돋움)',
      family: "'Gowun Dodum', sans-serif",
      href: 'https://fonts.googleapis.com/css2?family=Gowun+Dodum&display=swap'
    },
    {
      id: 'nanum-gothic',
      group: '돋움/굴림',
      label: '나눔고딕',
      family: "'Nanum Gothic', sans-serif",
      href: 'https://fonts.googleapis.com/css2?family=Nanum+Gothic:wght@400;700;800&display=swap'
    },
    {
      id: 'gulim',
      group: '돋움/굴림',
      label: '굴림 스타일 (Gulim)',
      family: "'Gulim', '굴림', 'Jua', 'Gowun Dodum', sans-serif",
      href: 'https://fonts.googleapis.com/css2?family=Gowun+Dodum&display=swap'
    },
    {
      id: 'gowun-batang',
      group: '바탕/명조',
      label: '고운바탕 (바탕)',
      family: "'Gowun Batang', serif",
      href: 'https://fonts.googleapis.com/css2?family=Gowun+Batang:wght@400;700&display=swap'
    },
    {
      id: 'noto-serif',
      group: '바탕/명조',
      label: 'Noto Serif KR (명조)',
      family: "'Noto Serif KR', serif",
      href: 'https://fonts.googleapis.com/css2?family=Noto+Serif+KR:wght@400;600;700;900&display=swap'
    },
    {
      id: 'maruburi',
      group: '바탕/명조',
      label: '마루부리 (명조)',
      family: "'MaruBuri', 'Noto Serif KR', serif",
      href: 'https://hangeul.pstatic.net/hangeul_static/css/maru-buri.css'
    },
    {
      id: 'kopub-batang',
      group: '바탕/명조',
      label: 'KoPub 바탕',
      family: "'KoPubWorldBatang', 'Gowun Batang', serif",
      href: 'https://cdn.jsdelivr.net/npm/font-kopubworld@1.0.3/batang.min.css'
    },
    {
      id: 'd2coding',
      group: '고정폭',
      label: 'D2Coding',
      family: "'D2Coding', monospace",
      href: 'https://cdn.jsdelivr.net/gh/joungkyun/font-d2coding/d2coding.css'
    }
  ];

  const FONT_STORAGE_KEY = 'study_pack_font_id';
  const TEXT_SCALE_STORAGE_KEY = 'study_pack_text_scale';
  const VIEW_SCALE_STORAGE_KEY = 'study_pack_view_scale';

  const QUESTION_TYPE_RULES = [
    { key: '레시피 연습', label: '레시피 연습', match: '레시피 연습' },
    { key: '답변 연습', label: '답변 연습', match: '답변 연습' },
    { key: '레시피 모의고사', label: '레시피 모의고사', match: '레시피 모의고사' },
    { key: '트로이카 모의고사', label: '트로이카 모의고사', match: '트로이카 모의고사' },
    { key: '초등 기출', label: '초등', match: '초등 기출' },
    { key: '중등 교과 기출', label: '중등(교과)', match: '중등 교과 기출' },
    { key: '중등 비교과 기출', label: '중등(비교과)', match: '중등 비교과 기출' }
  ];

  /**
   * 로그인한 본인 계정 인식.
   * 확실하게 인식되지 않으면 임의 폴백 없이 '' (빈 문자열) 반환.
   */
  function resolveCurrentMember() {
    const members = Array.isArray(window.STUDY_MEMBERS)
      ? window.STUDY_MEMBERS
      : ['양승민', '박은정', '이인혜', '문태양'];

    const matchMember = (val) => {
      const s = String(val || '').trim();
      if (!s) return '';
      if (members.includes(s)) return s;
      return members.find((m) => s.includes(m) || (s.length >= 2 && m.includes(s))) || '';
    };

    const candidates = [
      window.AppState?.currentUser?.name,
      window.AppState?.currentUser?.member,
      window.AppState?.currentUser?.displayName,
      window.AppState?.currentUser?.nickname,
      window.AppState?.currentUser,
      window.AppState?.user?.name,
      window.AppState?.user?.displayName,
      window.AppState?.profile?.name,
      window.AppState?.currentMember,
      window.AppState?.member,
      window.AppState?.loginUser,
      window.currentMember,
      window.currentUser?.name,
      window.currentUser,
      document.querySelector('[data-current-member]')?.dataset?.currentMember,
      document.querySelector('[data-current-user]')?.dataset?.currentUser,
      document.querySelector('[data-user-name]')?.dataset?.userName
    ];

    for (const c of candidates) {
      const found = matchMember(c);
      if (found) return found;
    }

    const storageKeyHint = /(member|user|login|account|profile|auth|me|name|current)/i;
    for (const store of [localStorage, sessionStorage]) {
      try {
        for (let i = 0; i < store.length; i += 1) {
          const k = store.key(i) || '';
          if (!storageKeyHint.test(k)) continue;
          const raw = store.getItem(k) || '';
          const found = matchMember(raw);
          if (found) return found;
        }
      } catch (_) {}
    }

    const domCandidates = [
      document.querySelector('.user-info, .profile, #userInfo, #currentUser, header .user-name, .topbar .user-name')?.textContent,
      document.querySelector('select[name*="member" i], select[id*="member" i], select[name*="user" i], select[id*="user" i]')?.value
    ];
    for (const txt of domCandidates) {
      const found = matchMember(txt);
      if (found) return found;
    }

    // 폴백 없음: 본인 계정을 확실히 못 찾으면 빈 문자열 반환
    return '';
  }

  function clampNumber(val, min, max, fallback) {
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, Math.round(n)));
  }

  const savedFontId = localStorage.getItem(FONT_STORAGE_KEY) || 'pretendard';
  const savedTextScale = clampNumber(localStorage.getItem(TEXT_SCALE_STORAGE_KEY), 70, 160, 100);
  const savedViewScale = clampNumber(localStorage.getItem(VIEW_SCALE_STORAGE_KEY), 70, 150, 100);

  const FeatureState = {
    fontId: FONT_PACKS.some((f) => f.id === savedFontId) ? savedFontId : 'default',
    textScale: savedTextScale,
    viewScale: savedViewScale,
    fontPopupOpen: false,
    frogFinderOpen: false,
    statusFilter: 'ALL',
    typeFilter: 'ALL',
    roundFilter: 'ALL',
    memberFilter: resolveCurrentMember(), // 미인식 시 ''
    memberFilterInitialized: false,
    searchQuery: '',
    floatingCollapsed: false,
    mobilePiePopupOpen: false,
    selectedPrintIds: new Set() // 인쇄 선택된 질문 ID 목록
  };

  window.StudyFeatureState = FeatureState;

  function syncMemberFilterToCurrentUser() {
    if (FeatureState.memberFilterInitialized) return;
    FeatureState.memberFilter = resolveCurrentMember();
  }

  /* ------------------------------------------------------------------------
     1. 스타일 주입
     ------------------------------------------------------------------------ */
  function injectFeatureStyles() {
    if (document.getElementById('studyFeaturesPackStyle')) return;
    const style = document.createElement('style');
    style.id = 'studyFeaturesPackStyle';
    style.textContent = `
      .q-pack-reset,
      .q-pack-reset * {
        box-sizing: border-box;
      }
      .q-pack-btn,
      .q-pack-search {
        -webkit-appearance: none;
        -moz-appearance: none;
        appearance: none;
        font-family: inherit;
        outline: none;
      }
      .q-feature-toolbar {
        display: flex;
        flex-direction: column;
        gap: 8px;
        padding: 12px;
        margin-bottom: 12px;
        background: #ffffff;
        border: 2px solid #111827;
        box-shadow: 3px 3px 0 #111827;
      }
      .q-filter-row {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        align-items: center;
      }
      .q-pack-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        padding: 5px 10px;
        font-size: 0.76rem;
        font-weight: 800;
        line-height: 1.2;
        color: #111827;
        background: #f3f4f6;
        border: 1.5px solid #111827;
        border-radius: 6px;
        cursor: pointer;
        user-select: none;
        transition: background-color 0.12s ease, transform 0.12s ease;
      }
      .q-pack-btn:hover {
        background: #e5e7eb;
      }
      .q-pack-btn.is-active {
        background: #16a34a;
        color: #ffffff;
        box-shadow: 2px 2px 0 #111827;
      }
      .q-pack-btn.is-active-alt {
        background: #facc15;
        color: #111827;
        box-shadow: 2px 2px 0 #111827;
      }
      .q-pack-btn.is-print-primary {
        background: #111827;
        color: #ffffff;
        box-shadow: 2px 2px 0 #22c55e;
      }
      .q-pack-btn:disabled {
        opacity: 0.45;
        cursor: not-allowed;
        box-shadow: none;
      }
      .q-pack-search {
        flex: 1 1 170px;
        min-width: 140px;
        padding: 5px 10px;
        font-size: 0.78rem;
        font-weight: 700;
        color: #111827;
        background: #ffffff;
        border: 1.5px solid #111827;
        border-radius: 6px;
      }
      .q-pack-search::-webkit-search-cancel-button {
        -webkit-appearance: none;
        appearance: none;
      }
      .q-print-select-label {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        padding: 4px 8px;
        font-size: 0.75rem;
        font-weight: 800;
        color: #111827;
        background: #fef9c3;
        border: 1.5px solid #111827;
        border-radius: 6px;
        cursor: pointer;
        user-select: none;
      }
      .q-print-select-label input[type="checkbox"] {
        width: 14px;
        height: 14px;
        margin: 0;
        accent-color: #111827;
        cursor: pointer;
      }
      .q-type-badge {
        display: inline-flex;
        align-items: center;
        padding: 2px 7px;
        margin-right: 6px;
        font-size: 0.72rem;
        font-weight: 900;
        border: 1.5px solid #111827;
        background: #e0f2fe;
        color: #0f172a;
        border-radius: 4px;
        vertical-align: middle;
      }
      .teacher-name-bold {
        font-weight: 900;
        color: #0f172a;
        background: rgba(250, 204, 21, 0.32);
        padding: 0 2px;
        border-radius: 2px;
      }
      .frog-loud-effect {
        display: inline-block;
        font-weight: 900;
        color: #052e16;
        background: linear-gradient(90deg, #4ade80, #16a34a, #86efac, #15803d);
        background-size: 240% 100%;
        padding: 0 5px;
        border: 2px solid #14532d;
        border-radius: 6px;
        box-shadow: 0 0 10px rgba(34, 197, 94, 0.85), 2px 2px 0 #14532d;
        text-shadow: 0 0 6px rgba(187, 247, 208, 0.95);
        animation: frogLoudBounce 0.9s ease-in-out infinite, frogGradientShift 1.8s linear infinite;
      }
      @keyframes frogLoudBounce {
        0%, 100% { transform: translateY(0) rotate(-1.5deg) scale(1); }
        50% { transform: translateY(-2.5px) rotate(2deg) scale(1.08); }
      }
      @keyframes frogGradientShift {
        0% { background-position: 0% 50%; }
        100% { background-position: 100% 50%; }
      }

      .frog-jump-highlight {
        outline: 4px solid #22c55e !important;
        box-shadow: 0 0 24px rgba(34, 197, 94, 0.95) !important;
        transition: box-shadow 0.25s ease, outline-color 0.25s ease;
      }

      .frog-input-wrap {
        position: relative;
        display: block;
        width: 100%;
      }
      .frog-input-backdrop {
        position: absolute;
        inset: 0;
        pointer-events: none;
        overflow: hidden;
        white-space: pre-wrap;
        word-wrap: break-word;
        color: transparent;
        z-index: 1;
        border-color: transparent !important;
        background: transparent !important;
      }
      .frog-input-backdrop mark.frog-live-mark {
        background: linear-gradient(90deg, rgba(74, 222, 128, 0.65), rgba(34, 197, 94, 0.72));
        color: transparent;
        border-radius: 4px;
        box-shadow: 0 0 8px rgba(34, 197, 94, 0.85), inset 0 0 0 1px rgba(20, 83, 45, 0.6);
      }
      .frog-input-wrap > textarea.frog-live-target,
      .frog-input-wrap > input.frog-live-target {
        position: relative;
        z-index: 2;
        background-color: transparent !important;
      }

      .q-pack-modal-backdrop {
        display: none;
        position: fixed;
        inset: 0;
        z-index: 99996;
        background: rgba(0, 0, 0, 0.55);
        align-items: center;
        justify-content: center;
        padding: 16px;
      }
      .q-pack-modal-backdrop.is-open {
        display: flex;
      }
      .q-pack-modal-card {
        width: min(580px, 100%);
        max-height: 85vh;
        overflow: auto;
        background: #ffffff;
        color: #111827;
        border: 3px solid #111827;
        box-shadow: 8px 8px 0 #111827;
        border-radius: 10px;
        padding: 16px;
      }

      .q-scale-panel {
        display: flex;
        flex-direction: column;
        gap: 10px;
        margin: 12px 0;
        padding: 12px;
        background: #f8fafc;
        border: 2px solid #111827;
        border-radius: 8px;
      }
      .q-scale-row {
        display: flex;
        align-items: center;
        gap: 10px;
        flex-wrap: wrap;
      }
      .q-scale-label {
        min-width: 78px;
        font-size: 0.82rem;
        font-weight: 900;
        color: #111827;
      }
      .q-scale-slider {
        flex: 1 1 160px;
        -webkit-appearance: none;
        appearance: none;
        height: 8px;
        border-radius: 999px;
        background: #cbd5e1;
        border: 1.5px solid #111827;
        cursor: pointer;
      }
      .q-scale-slider::-webkit-slider-thumb {
        -webkit-appearance: none;
        appearance: none;
        width: 18px;
        height: 18px;
        border-radius: 50%;
        background: #16a34a;
        border: 2px solid #111827;
        cursor: pointer;
      }
      .q-scale-slider::-moz-range-thumb {
        width: 18px;
        height: 18px;
        border-radius: 50%;
        background: #16a34a;
        border: 2px solid #111827;
        cursor: pointer;
      }
      .q-scale-number {
        width: 68px;
        padding: 4px 6px;
        font-size: 0.82rem;
        font-weight: 800;
        text-align: right;
        color: #111827;
        background: #ffffff;
        border: 1.5px solid #111827;
        border-radius: 6px;
      }

      .q-font-group-title {
        font-size: 0.74rem;
        font-weight: 900;
        color: #475569;
        margin: 10px 0 6px;
      }
      .q-font-grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
        gap: 6px;
      }
      .q-font-choice {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: 2px;
        padding: 8px 10px;
        text-align: left;
        background: #f8fafc;
        border: 1.5px solid #111827;
        border-radius: 6px;
        cursor: pointer;
      }
      .q-font-choice.is-selected {
        background: #dcfce7;
        border-width: 2px;
        box-shadow: 2px 2px 0 #111827;
      }
      .q-frog-list {
        display: flex;
        flex-direction: column;
        gap: 8px;
        margin-top: 10px;
      }
      .q-frog-hit {
        display: flex;
        flex-direction: column;
        gap: 4px;
        text-align: left;
        padding: 10px;
        background: #f0fdf4;
        border: 2px solid #14532d;
        border-radius: 8px;
        cursor: pointer;
      }
      .q-frog-hit:hover {
        background: #dcfce7;
      }

      .q-topbar-pie-btn {
        display: none;
      }

      .q-floating-widget {
        position: fixed;
        right: 18px;
        bottom: 18px;
        z-index: 99990;
        width: 280px;
        background: #111827;
        color: #f8fafc;
        border: 3px solid #111827;
        box-shadow: 6px 6px 0 #22c55e, 10px 10px 0 #111827;
        border-radius: 12px;
        padding: 12px;
        touch-action: none;
        will-change: left, top, transform;
      }
      .q-floating-widget.is-collapsed .q-floating-body {
        display: none;
      }
      .q-floating-header {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 8px;
        margin-bottom: 8px;
        cursor: grab;
        user-select: none;
        touch-action: none;
      }
      .q-floating-widget.is-dragging .q-floating-header {
        cursor: grabbing;
      }
      .q-floating-widget.is-bouncing {
        transform: scale(0.985);
      }
      .q-graffiti-title {
        font-size: 0.86rem;
        font-weight: 900;
        letter-spacing: -0.02em;
        color: #4ade80;
        text-shadow: 2px 2px 0 #000, -1px -1px 0 #ec4899;
        transform: skewX(-8deg) rotate(-1.5deg);
      }
      .q-floating-grid {
        display: grid;
        grid-template-columns: repeat(2, 1fr);
        gap: 8px;
      }
      .q-pie-item {
        background: rgba(255, 255, 255, 0.06);
        border: 1.5px solid rgba(255, 255, 255, 0.16);
        border-radius: 8px;
        padding: 8px 6px;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 4px;
      }
      .q-pie-name {
        font-size: 0.76rem;
        font-weight: 800;
        color: #e2e8f0;
      }
      .q-graffiti-pct {
        font-size: 0.95rem;
        font-weight: 900;
        line-height: 1;
        color: #fde047;
        text-shadow: 2px 2px 0 #000, 0 0 8px rgba(236, 72, 153, 0.65);
        transform: skewX(-10deg) rotate(-2deg);
      }
      .q-pie-sub {
        font-size: 0.68rem;
        color: #94a3b8;
        font-weight: 700;
      }

      @media (max-width: 768px) and (orientation: portrait) {
        .q-floating-widget {
          display: none !important;
        }
        .q-topbar-pie-btn {
          display: inline-flex;
        }
      }

      /* 일괄 문제 인쇄 전용 컨테이너 */
      #qBatchPrintContainer {
        display: none;
      }
      .q-batch-print-item {
        padding: 14px 0;
        border-bottom: 1.5px solid #111827;
        page-break-inside: avoid;
        break-inside: avoid;
      }
      .q-batch-print-item:last-child {
        border-bottom: none;
      }
      .q-batch-print-meta {
        font-size: 0.78rem;
        font-weight: 800;
        color: #334155;
        margin-bottom: 4px;
      }
      .q-batch-print-title {
        font-size: 1.12rem;
        font-weight: 900;
        color: #111827;
        margin: 0 0 8px;
      }
      .q-batch-print-body {
        font-size: 0.96rem;
        line-height: 1.65;
        color: #111827;
        white-space: pre-line;
      }

      @media print {
        body.q-printing-batch-questions > *:not(#qBatchPrintContainer) {
          display: none !important;
        }
        body.q-printing-batch-questions #qBatchPrintContainer {
          display: block !important;
          width: 100%;
          padding: 0;
          margin: 0;
          background: #ffffff;
        }
      }
    `;
    document.head.appendChild(style);
  }

  /* ------------------------------------------------------------------------
     1-B. 글꼴 및 보기 설정 (글꼴 + 글자 배율 + 화면 배율)
     ------------------------------------------------------------------------ */
  function loadFontStylesheet(font) {
    if (!font || !font.href) return;
    const linkId = `qFontLink_${font.id}`;
    if (document.getElementById(linkId)) return;
    const link = document.createElement('link');
    link.id = linkId;
    link.rel = 'stylesheet';
    link.href = font.href;
    document.head.appendChild(link);
  }

  function applyDisplayScales() {
    const textScale = clampNumber(FeatureState.textScale, 70, 160, 100);
    const viewScale = clampNumber(FeatureState.viewScale, 70, 150, 100);
    FeatureState.textScale = textScale;
    FeatureState.viewScale = viewScale;

    try {
      localStorage.setItem(TEXT_SCALE_STORAGE_KEY, String(textScale));
      localStorage.setItem(VIEW_SCALE_STORAGE_KEY, String(viewScale));
    } catch (_) {}

    let scaleStyle = document.getElementById('studyForceDisplayScaleStyle');
    if (!scaleStyle) {
      scaleStyle = document.createElement('style');
      scaleStyle.id = 'studyForceDisplayScaleStyle';
      document.head.appendChild(scaleStyle);
    }

    const zoomVal = (viewScale / 100).toFixed(2);
    scaleStyle.textContent = `
      html {
        font-size: ${textScale}% !important;
      }
      body {
        zoom: ${zoomVal};
      }
    `;

    const tRange = document.getElementById('qTextScaleRange');
    const tNum = document.getElementById('qTextScaleNumber');
    const vRange = document.getElementById('qViewScaleRange');
    const vNum = document.getElementById('qViewScaleNumber');
    if (tRange) tRange.value = String(textScale);
    if (tNum) tNum.value = String(textScale);
    if (vRange) vRange.value = String(viewScale);
    if (vNum) vNum.value = String(viewScale);
  }

  window.setDisplayScale = function setDisplayScale(kind, value) {
    if (kind === 'text') {
      FeatureState.textScale = clampNumber(value, 70, 160, 100);
    } else if (kind === 'view') {
      FeatureState.viewScale = clampNumber(value, 70, 150, 100);
    }
    applyDisplayScales();
  };

  window.resetDisplayScales = function resetDisplayScales() {
    FeatureState.textScale = 100;
    FeatureState.viewScale = 100;
    applyDisplayScales();
  };

  function applyGlobalFontPack(fontId) {
    const font = FONT_PACKS.find((f) => f.id === fontId) || FONT_PACKS[0];
    FeatureState.fontId = font.id;
    try {
      localStorage.setItem(FONT_STORAGE_KEY, font.id);
    } catch (_) {}

    loadFontStylesheet(font);

    let forceStyle = document.getElementById('studyForceFontPackStyle');
    if (!forceStyle) {
      forceStyle = document.createElement('style');
      forceStyle.id = 'studyForceFontPackStyle';
      document.head.appendChild(forceStyle);
    }

    forceStyle.textContent = `
      html, body, body *:not(svg):not(svg *):not(.q-graffiti-title):not(.q-graffiti-pct):not([data-keep-font]) {
        font-family: ${font.family} !important;
      }
    `;

    const btn = document.getElementById('qTopbarFontBtn');
    if (btn) btn.textContent = '글꼴 및 보기 설정';

    renderFontPackModalBody();
  }

  window.applyGlobalFontPack = applyGlobalFontPack;

  function ensureFontPackModal() {
    let backdrop = document.getElementById('qFontPackBackdrop');
    if (backdrop) return backdrop;

    backdrop = document.createElement('div');
    backdrop.id = 'qFontPackBackdrop';
    backdrop.className = 'q-pack-modal-backdrop q-pack-reset';
    backdrop.innerHTML = `
      <div class="q-pack-modal-card">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; padding-bottom:10px; border-bottom:2px solid #111827;">
          <strong style="font-size:1rem;">글꼴 및 보기 설정</strong>
          <button type="button" class="q-pack-btn is-active-alt" onclick="window.closeFontPackModal()">닫기</button>
        </div>
        <div id="qFontPackModalBody"></div>
      </div>
    `;
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) window.closeFontPackModal();
    });
    document.body.appendChild(backdrop);
    return backdrop;
  }

  function renderFontPackModalBody() {
    const bodyEl = document.getElementById('qFontPackModalBody');
    if (!bodyEl) return;

    const groups = Array.from(new Set(FONT_PACKS.map((f) => f.group)));
    bodyEl.innerHTML = `
      <div class="q-scale-panel">
        <div class="q-scale-row">
          <span class="q-scale-label">글자 배율</span>
          <input id="qTextScaleRange" class="q-scale-slider" type="range" min="70" max="160" step="1"
            value="${FeatureState.textScale}"
            oninput="window.setDisplayScale('text', this.value)">
          <input id="qTextScaleNumber" class="q-scale-number" type="number" min="70" max="160" step="1"
            value="${FeatureState.textScale}"
            onchange="window.setDisplayScale('text', this.value)">
          <span style="font-size:0.78rem; font-weight:800;">%</span>
        </div>
        <div class="q-scale-row">
          <span class="q-scale-label">화면 배율</span>
          <input id="qViewScaleRange" class="q-scale-slider" type="range" min="70" max="150" step="1"
            value="${FeatureState.viewScale}"
            oninput="window.setDisplayScale('view', this.value)">
          <input id="qViewScaleNumber" class="q-scale-number" type="number" min="70" max="150" step="1"
            value="${FeatureState.viewScale}"
            onchange="window.setDisplayScale('view', this.value)">
          <span style="font-size:0.78rem; font-weight:800;">%</span>
        </div>
        <div style="display:flex; justify-content:flex-end;">
          <button type="button" class="q-pack-btn" onclick="window.resetDisplayScales()">배율 100% 초기화</button>
        </div>
      </div>
      ${groups.map((group) => {
        const items = FONT_PACKS.filter((f) => f.group === group);
        return `
          <div class="q-font-group-title">${escapeForRichText(group)}</div>
          <div class="q-font-grid">
            ${items.map((f) => `
              <button type="button"
                class="q-font-choice ${FeatureState.fontId === f.id ? 'is-selected' : ''}"
                data-keep-font="1"
                style="font-family:${f.family} !important;"
                onclick="window.applyGlobalFontPack('${f.id}')">
                <span data-keep-font="1" style="font-size:0.86rem; font-weight:800; font-family:${f.family} !important;">${escapeForRichText(f.label)}</span>
                <span data-keep-font="1" style="font-size:0.72rem; color:#475569; font-family:${f.family} !important;">가나다라마 123 ABC</span>
              </button>
            `).join('')}
          </div>
        `;
      }).join('')}
    `;
  }

  window.openFontPackModal = function openFontPackModal() {
    FeatureState.fontPopupOpen = true;
    const backdrop = ensureFontPackModal();
    FONT_PACKS.forEach(loadFontStylesheet);
    renderFontPackModalBody();
    backdrop.classList.add('is-open');
  };

  window.closeFontPackModal = function closeFontPackModal() {
    FeatureState.fontPopupOpen = false;
    const backdrop = document.getElementById('qFontPackBackdrop');
    if (backdrop) backdrop.classList.remove('is-open');
  };

  /* ------------------------------------------------------------------------
     1-C. 개구리 파인더 (전체 조회 + 뷰 전환 + 다중 매칭 + 접힘 해제 + 스크롤)
     ------------------------------------------------------------------------ */
  function collectFrogHits() {
    const hits = [];
    const seen = new Set();

    const posts = Array.isArray(window.AppState?.posts) ? window.AppState.posts : [];
    posts.forEach((post) => {
      const postId = String(post.id || '');
      const title = String(post.title || '');
      const content = String(post.content || '');
      if (title.includes('개구리') || content.includes('개구리')) {
        const key = `post:${postId}`;
        if (!seen.has(key)) {
          seen.add(key);
          hits.push({
            kind: '질문/게시글',
            postId,
            member: '',
            title: title || '(제목 없음)',
            snippet: (title.includes('개구리') ? title : content).slice(0, 140)
          });
        }
      }

      if (typeof window.parseQuestionAnswersAndFeedback === 'function') {
        const parsed = window.parseQuestionAnswersAndFeedback(post);
        const answersByMember = parsed.answersByMember || {};
        Object.keys(answersByMember).forEach((member) => {
          const text = String(answersByMember[member]?.text || '');
          if (text.includes('개구리')) {
            const key = `ans:${postId}:${member}`;
            if (!seen.has(key)) {
              seen.add(key);
              hits.push({
                kind: `답변 (${member})`,
                postId,
                member,
                title: title || '(질문)',
                snippet: text.slice(0, 140)
              });
            }
          }
        });
      }
    });

    document.querySelectorAll('.post-card[data-post-card-id]').forEach((card) => {
      const postId = String(card.dataset.postCardId || '');
      const text = card.textContent || '';
      if (!text.includes('개구리')) return;
      const key = `post:${postId}`;
      if (!seen.has(key)) {
        seen.add(key);
        const titleEl = card.querySelector('.post-title');
        hits.push({
          kind: '화면 항목',
          postId,
          member: '',
          title: (titleEl?.textContent || '').trim() || '(항목)',
          snippet: text.trim().slice(0, 140)
        });
      }
    });

    return hits;
  }

  function expandCollapsedAncestors(el) {
    let curr = el;
    while (curr && curr !== document.body) {
      if (curr.tagName === 'DETAILS' && !curr.open) {
        curr.open = true;
      }
      if (curr.classList?.contains('is-collapsed')) {
        curr.classList.remove('is-collapsed');
      }
      if (curr.hidden) {
        curr.hidden = false;
      }
      if (curr.style && curr.style.display === 'none') {
        curr.style.display = '';
      }
      curr = curr.parentElement;
    }
  }

  function findPostCardElement(postId) {
    const id = String(postId || '').trim();
    if (!id) return null;

    const esc = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(id) : id.replace(/"/g, '\\"');
    const selectors = [
      `article.post-card[data-post-card-id="${esc}"]`,
      `[data-post-card-id="${esc}"]`,
      `[data-post-id="${esc}"]`,
      `[data-id="${esc}"]`,
      `#post-${esc}`
    ];
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (el) return el;
    }

    const post = (window.AppState?.posts || []).find((p) => String(p.id) === id);
    if (post) {
      const titleNeedle = String(post.title || '').trim().slice(0, 30);
      const cards = Array.from(document.querySelectorAll('article.post-card, .post-card, [data-post-card-id], [data-post-id]'));
      if (titleNeedle) {
        const matched = cards.find((c) => (c.textContent || '').includes(titleNeedle));
        if (matched) return matched;
      }
    }
    return null;
  }

  function ensureQuestionsTabVisible() {
    const hookNames = ['showQuestionsView', 'openQuestionsTab', 'switchMainTab', 'switchTab', 'setActiveTab'];
    for (const fnName of hookNames) {
      if (typeof window[fnName] === 'function') {
        try {
          window[fnName]('questions');
        } catch (_) {}
      }
    }

    const listEl = document.getElementById('questionsOnlyList');
    if (listEl && listEl.offsetParent !== null) return;

    const tabCandidates = Array.from(document.querySelectorAll('button, [role="tab"], a'));
    const qTab = tabCandidates.find((el) => {
      const txt = (el.textContent || '').trim();
      return /질문/.test(txt) && el.closest('nav, .tabs, .tab-bar, .sub-tabs, header, .topbar');
    });
    if (qTab) qTab.click();
  }

  function expandMemberAnswerSection(card, member) {
    expandCollapsedAncestors(card);

    const toggleSelectors = [
      '[aria-expanded="false"]',
      '.q-toggle-btn',
      '.answer-toggle',
      '.accordion-trigger',
      'summary'
    ];
    card.querySelectorAll(toggleSelectors.join(',')).forEach((btn) => {
      const scopeText = btn.closest('[data-member], .q-member-block, details, .post-card')?.textContent || '';
      if (!member || scopeText.includes(member) || (btn.textContent || '').includes('개구리')) {
        if (btn.tagName === 'SUMMARY') {
          const d = btn.closest('details');
          if (d) d.open = true;
        } else if (btn.getAttribute('aria-expanded') === 'false') {
          btn.click();
        }
      }
    });

    card.querySelectorAll('*').forEach((el) => {
      if (el === card) return;
      const cls = String(el.className || '');
      if (/(collapsed|is-closed|is-hidden|folded|accordion-collapse)/i.test(cls)) {
        el.classList.remove('collapsed', 'is-collapsed', 'is-closed', 'is-hidden', 'folded', 'show');
        if (/accordion-collapse/i.test(cls)) el.classList.add('show');
      }
      if (el.style && (el.style.display === 'none' || el.style.maxHeight === '0px')) {
        if (!member || (el.textContent || '').includes(member) || (el.textContent || '').includes('개구리')) {
          el.style.display = '';
          el.style.maxHeight = 'none';
        }
      }
    });
  }

  function scrollElementIntoViewAnywhere(target) {
    if (!target) return;
    target.scrollIntoView({ behavior: 'smooth', block: 'center' });

    let parent = target.parentElement;
    while (parent && parent !== document.body && parent !== document.documentElement) {
      const cs = window.getComputedStyle(parent);
      const canScrollY = /(auto|scroll|overlay)/.test(cs.overflowY) && parent.scrollHeight > parent.clientHeight;
      if (canScrollY) {
        const pRect = parent.getBoundingClientRect();
        const tRect = target.getBoundingClientRect();
        const offset = tRect.top - pRect.top - (pRect.height / 2) + (tRect.height / 2);
        parent.scrollBy({ top: offset, behavior: 'smooth' });
      }
      parent = parent.parentElement;
    }
  }

  function jumpToFrogHit(postId, member) {
    window.closeFrogFinderModal();
    ensureQuestionsTabVisible();

    const needsReset =
      FeatureState.statusFilter !== 'ALL' ||
      FeatureState.typeFilter !== 'ALL' ||
      FeatureState.roundFilter !== 'ALL' ||
      Boolean(FeatureState.searchQuery);

    if (needsReset) {
      FeatureState.statusFilter = 'ALL';
      FeatureState.typeFilter = 'ALL';
      FeatureState.roundFilter = 'ALL';
      FeatureState.searchQuery = '';
      window.renderQuestionsOnly?.();
    }

    let attempts = 0;
    const maxAttempts = 16;

    const tryScroll = () => {
      attempts += 1;
      const card = findPostCardElement(postId);

      if (!card) {
        if (attempts === 2) ensureQuestionsTabVisible();
        if (attempts < maxAttempts) {
          requestAnimationFrame(() => setTimeout(tryScroll, 90));
        }
        return;
      }

      card.style.display = '';
      expandMemberAnswerSection(card, member);

      let target = card;
      if (member) {
        const answerEls = Array.from(
          card.querySelectorAll('.q-member-answer, .q-member-answer-text, [data-member], .q-member-block, details')
        );
        const matched = answerEls.find(
          (el) => (el.textContent || '').includes(member) && (el.textContent || '').includes('개구리')
        );
        if (matched) {
          target = matched;
          expandCollapsedAncestors(target);
        }
      }

      scrollElementIntoViewAnywhere(target);
      target.classList.remove('frog-jump-highlight');
      void target.offsetWidth;
      target.classList.add('frog-jump-highlight');
      setTimeout(() => target.classList.remove('frog-jump-highlight'), 2400);
    };

    requestAnimationFrame(() => setTimeout(tryScroll, 60));
  }

  window.jumpToFrogHit = jumpToFrogHit;

  function ensureFrogFinderModal() {
    let backdrop = document.getElementById('qFrogFinderBackdrop');
    if (backdrop) return backdrop;

    backdrop = document.createElement('div');
    backdrop.id = 'qFrogFinderBackdrop';
    backdrop.className = 'q-pack-modal-backdrop q-pack-reset';
    backdrop.innerHTML = `
      <div class="q-pack-modal-card">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; padding-bottom:10px; border-bottom:2px solid #14532d;">
          <strong style="font-size:1rem; color:#14532d;">🐸 개구리 파인더</strong>
          <button type="button" class="q-pack-btn is-active-alt" onclick="window.closeFrogFinderModal()">닫기</button>
        </div>
        <div id="qFrogFinderBody"></div>
      </div>
    `;
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) window.closeFrogFinderModal();
    });
    document.body.appendChild(backdrop);
    return backdrop;
  }

  window.openFrogFinderModal = function openFrogFinderModal() {
    FeatureState.frogFinderOpen = true;
    const backdrop = ensureFrogFinderModal();
    const bodyEl = document.getElementById('qFrogFinderBody');
    const hits = collectFrogHits();

    if (bodyEl) {
      if (!hits.length) {
        bodyEl.innerHTML = `<div style="padding:18px 0; text-align:center; font-weight:800; color:#475569;">개구리가 포함된 문장이나 답변이 아직 없습니다.</div>`;
      } else {
        bodyEl.innerHTML = `
          <div style="margin-top:8px; font-size:0.78rem; font-weight:800; color:#15803d;">총 ${hits.length}건 발견 (클릭하면 접힌 답변도 자동으로 펼쳐 이동합니다)</div>
          <div class="q-frog-list">
            ${hits.map((h) => `
              <button type="button" class="q-frog-hit"
                onclick="window.jumpToFrogHit('${escapeForRichText(h.postId)}', '${escapeForRichText(h.member)}')">
                <div style="font-size:0.72rem; font-weight:900; color:#166534;">[${escapeForRichText(h.kind)}] ${escapeForRichText(h.title)}</div>
                <div style="font-size:0.82rem; line-height:1.45; color:#111827;">${decorateStudyRichText(h.snippet)}</div>
              </button>
            `).join('')}
          </div>
        `;
      }
    }

    backdrop.classList.add('is-open');
  };

  window.closeFrogFinderModal = function closeFrogFinderModal() {
    FeatureState.frogFinderOpen = false;
    const backdrop = document.getElementById('qFrogFinderBackdrop');
    if (backdrop) backdrop.classList.remove('is-open');
  };

  /* ------------------------------------------------------------------------
     1-D. 입력 중 '개구리' 실시간 초록 이펙트 강조 (textarea / input)
     ------------------------------------------------------------------------ */
  function syncFrogLiveBackdrop(el, backdrop) {
    const cs = window.getComputedStyle(el);
    const props = [
      'fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'letterSpacing',
      'lineHeight', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft',
      'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth',
      'borderRadius', 'textAlign', 'boxSizing'
    ];
    props.forEach((p) => {
      backdrop.style[p] = cs[p];
    });
    backdrop.style.width = `${el.offsetWidth}px`;
    backdrop.style.height = `${el.offsetHeight}px`;

    const raw = String(el.value || '');
    const highlighted = escapeForRichText(raw)
      .replace(/개구리/g, '<mark class="frog-live-mark">개구리</mark>')
      .replace(/\n$/g, '\n ');
    backdrop.innerHTML = highlighted;
    backdrop.scrollTop = el.scrollTop;
    backdrop.scrollLeft = el.scrollLeft;
  }

  function enhanceFrogLiveInputs() {
    const candidates = document.querySelectorAll('textarea, input[type="text"], input[type="search"]');
    candidates.forEach((el) => {
      if (el.dataset.frogLiveBound === '1') return;
      if (el.closest('.q-pack-modal-backdrop')) return;
      el.dataset.frogLiveBound = '1';

      const wrap = document.createElement('div');
      wrap.className = 'frog-input-wrap';
      const parent = el.parentNode;
      if (!parent) return;

      parent.insertBefore(wrap, el);
      const backdrop = document.createElement('div');
      backdrop.className = 'frog-input-backdrop';
      wrap.appendChild(backdrop);
      wrap.appendChild(el);
      el.classList.add('frog-live-target');

      const update = () => syncFrogLiveBackdrop(el, backdrop);
      el.addEventListener('input', update);
      el.addEventListener('scroll', update);
      el.addEventListener('keyup', update);
      el.addEventListener('focus', update);
      requestAnimationFrame(update);
    });
  }

  /* ------------------------------------------------------------------------
     2. 텍스트 데코레이터
     ------------------------------------------------------------------------ */
  function escapeForRichText(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function decorateStudyRichText(rawText) {
    const tokens = [];
    const stash = (html) => {
      const idx = tokens.length;
      tokens.push(html);
      return `\u0000TOK${idx}\u0000`;
    };

    let text = String(rawText ?? '');

    text = text.replace(/@(양승민|박은정|이인혜|문태양)/g, (_, name) =>
      stash(`<span class="mention-tag">@${escapeForRichText(name)}</span>`)
    );

    text = text.replace(/개구리/g, (match) =>
      stash(`<span class="frog-loud-effect">🐸 ${escapeForRichText(match)}</span>`)
    );

    text = text.replace(/(문\s*교사|박\s*교사|이\s*교사|양\s*교사)/g, (match) =>
      stash(`<strong class="teacher-name-bold">${escapeForRichText(match)}</strong>`)
    );

    text = text.replace(/(승민|인혜|은정|태양)/g, (match) =>
      stash(`<strong class="teacher-name-bold">${escapeForRichText(match)}</strong>`)
    );

    let escaped = escapeForRichText(text);
    escaped = escaped.replace(/\u0000TOK(\d+)\u0000/g, (_, idx) => tokens[Number(idx)] || '');
    return escaped;
  }

  window.decorateStudyRichText = decorateStudyRichText;

  /* ------------------------------------------------------------------------
     3. 질문 분류
     ------------------------------------------------------------------------ */
  function classifyQuestionByTitle(question) {
    const title = String(question?.title || '');
    for (const rule of QUESTION_TYPE_RULES) {
      if (title.includes(rule.match)) {
        return { key: rule.key, label: rule.label };
      }
    }
    return { key: '기타', label: '기타' };
  }

  window.classifyQuestionByTitle = classifyQuestionByTitle;

  /* ------------------------------------------------------------------------
     4. 개인별 달성도 계산 + 파이 차트 HTML
     ------------------------------------------------------------------------ */
  function computeMemberAchievement(questions) {
    const members = Array.isArray(window.STUDY_MEMBERS)
      ? window.STUDY_MEMBERS
      : ['양승민', '박은정', '이인혜', '문태양'];
    const totalQ = questions.length;

    return members.map((member, idx) => {
      let done = 0;
      questions.forEach((q) => {
        const parsed = typeof window.parseQuestionAnswersAndFeedback === 'function'
          ? window.parseQuestionAnswersAndFeedback(q)
          : { answersByMember: {} };
        const ans = parsed.answersByMember?.[member];
        const hasText = Boolean(String(ans?.text || '').trim());
        const hasFiles = Array.isArray(ans?.files) && ans.files.length > 0;
        if (hasText || hasFiles) done += 1;
      });
      const rateNum = totalQ > 0 ? (done / totalQ) * 100 : 0;
      const colors = ['#22c55e', '#38bdf8', '#f472b6', '#fb923c'];
      return {
        member,
        done,
        total: totalQ,
        rateNum,
        rateText: rateNum.toFixed(1),
        color: colors[idx % colors.length]
      };
    });
  }

  function buildPieSvg(rateNum, color) {
    const r = 18;
    const c = 2 * Math.PI * r;
    const clamped = Math.max(0, Math.min(100, rateNum));
    const dash = (clamped / 100) * c;
    return `
      <svg width="46" height="46" viewBox="0 0 46 46" aria-hidden="true">
        <circle cx="23" cy="23" r="${r}" fill="#1f2937" stroke="#111" stroke-width="2"></circle>
        <circle cx="23" cy="23" r="${r}" fill="transparent"
          stroke="${color}" stroke-width="10"
          stroke-dasharray="${dash.toFixed(2)} ${c.toFixed(2)}"
          transform="rotate(-90 23 23)"></circle>
      </svg>
    `;
  }

  function buildPieGridHtml(questions) {
    const stats = computeMemberAchievement(questions);
    return `
      <div class="q-floating-grid">
        ${stats.map((s) => `
          <div class="q-pie-item">
            <div class="q-pie-name">${escapeForRichText(s.member)}</div>
            ${buildPieSvg(s.rateNum, s.color)}
            <div class="q-graffiti-pct">${s.rateText}%</div>
            <div class="q-pie-sub">${s.done}/${s.total}</div>
          </div>
        `).join('')}
      </div>
    `;
  }

  /* ------------------------------------------------------------------------
     4-B. 데스크톱 플로팅 위젯 드래그 + 관성 + 가장자리 충돌 물리
     ------------------------------------------------------------------------ */
  const FloatingPhysics = {
    x: null,
    y: null,
    vx: 0,
    vy: 0,
    dragging: false,
    pointerId: null,
    offsetX: 0,
    offsetY: 0,
    lastClientX: 0,
    lastClientY: 0,
    lastTime: 0,
    rafId: 0,
    initialized: false,
    friction: 0.92,
    bounce: 0.45,
    minSpeed: 0.08
  };

  function isPortraitMobileMode() {
    return window.matchMedia('(max-width: 768px) and (orientation: portrait)').matches;
  }

  function getWidgetBounds(widget) {
    const margin = 10;
    const rect = widget.getBoundingClientRect();
    const maxX = Math.max(margin, window.innerWidth - rect.width - margin);
    const maxY = Math.max(margin, window.innerHeight - rect.height - margin);
    return { margin, maxX, maxY, width: rect.width, height: rect.height };
  }

  function applyFloatingPosition(widget, x, y) {
    widget.style.left = `${Math.round(x)}px`;
    widget.style.top = `${Math.round(y)}px`;
    widget.style.right = 'auto';
    widget.style.bottom = 'auto';
  }

  function initFloatingPositionIfNeeded(widget) {
    if (FloatingPhysics.initialized || isPortraitMobileMode()) return;
    const rect = widget.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    FloatingPhysics.x = rect.left;
    FloatingPhysics.y = rect.top;
    FloatingPhysics.initialized = true;
    applyFloatingPosition(widget, FloatingPhysics.x, FloatingPhysics.y);
  }

  function triggerBounceFeedback(widget) {
    widget.classList.add('is-bouncing');
    clearTimeout(widget._bounceTimer);
    widget._bounceTimer = setTimeout(() => widget.classList.remove('is-bouncing'), 90);
  }

  function stepFloatingPhysics() {
    const widget = document.getElementById('qFloatingAchievementWidget');
    if (!widget || FloatingPhysics.dragging || isPortraitMobileMode()) {
      FloatingPhysics.rafId = 0;
      return;
    }

    const { margin, maxX, maxY } = getWidgetBounds(widget);
    FloatingPhysics.x += FloatingPhysics.vx;
    FloatingPhysics.y += FloatingPhysics.vy;

    let hit = false;
    if (FloatingPhysics.x < margin) {
      FloatingPhysics.x = margin;
      FloatingPhysics.vx = -FloatingPhysics.vx * FloatingPhysics.bounce;
      hit = true;
    } else if (FloatingPhysics.x > maxX) {
      FloatingPhysics.x = maxX;
      FloatingPhysics.vx = -FloatingPhysics.vx * FloatingPhysics.bounce;
      hit = true;
    }

    if (FloatingPhysics.y < margin) {
      FloatingPhysics.y = margin;
      FloatingPhysics.vy = -FloatingPhysics.vy * FloatingPhysics.bounce;
      hit = true;
    } else if (FloatingPhysics.y > maxY) {
      FloatingPhysics.y = maxY;
      FloatingPhysics.vy = -FloatingPhysics.vy * FloatingPhysics.bounce;
      hit = true;
    }

    if (hit) triggerBounceFeedback(widget);

    FloatingPhysics.vx *= FloatingPhysics.friction;
    FloatingPhysics.vy *= FloatingPhysics.friction;

    applyFloatingPosition(widget, FloatingPhysics.x, FloatingPhysics.y);

    const speed = Math.hypot(FloatingPhysics.vx, FloatingPhysics.vy);
    if (speed > FloatingPhysics.minSpeed) {
      FloatingPhysics.rafId = requestAnimationFrame(stepFloatingPhysics);
    } else {
      FloatingPhysics.vx = 0;
      FloatingPhysics.vy = 0;
      FloatingPhysics.rafId = 0;
    }
  }

  function bindFloatingDragPhysics(widget) {
    const header = widget.querySelector('.q-floating-header');
    if (!header || header.dataset.physicsBound === '1') return;
    header.dataset.physicsBound = '1';

    header.addEventListener('pointerdown', (e) => {
      if (isPortraitMobileMode()) return;
      if (e.target.closest('button')) return;
      if (e.button !== 0 && e.pointerType === 'mouse') return;

      initFloatingPositionIfNeeded(widget);
      if (FloatingPhysics.rafId) {
        cancelAnimationFrame(FloatingPhysics.rafId);
        FloatingPhysics.rafId = 0;
      }

      const rect = widget.getBoundingClientRect();
      FloatingPhysics.dragging = true;
      FloatingPhysics.pointerId = e.pointerId;
      FloatingPhysics.offsetX = e.clientX - rect.left;
      FloatingPhysics.offsetY = e.clientY - rect.top;
      FloatingPhysics.lastClientX = e.clientX;
      FloatingPhysics.lastClientY = e.clientY;
      FloatingPhysics.lastTime = performance.now();
      FloatingPhysics.vx = 0;
      FloatingPhysics.vy = 0;

      widget.classList.add('is-dragging');
      header.setPointerCapture?.(e.pointerId);
    });

    header.addEventListener('pointermove', (e) => {
      if (!FloatingPhysics.dragging || e.pointerId !== FloatingPhysics.pointerId) return;

      const now = performance.now();
      const dt = Math.max(8, now - FloatingPhysics.lastTime);
      const dx = e.clientX - FloatingPhysics.lastClientX;
      const dy = e.clientY - FloatingPhysics.lastClientY;

      const { margin, maxX, maxY } = getWidgetBounds(widget);
      let nextX = e.clientX - FloatingPhysics.offsetX;
      let nextY = e.clientY - FloatingPhysics.offsetY;

      if (nextX < margin) nextX = margin;
      if (nextX > maxX) nextX = maxX;
      if (nextY < margin) nextY = margin;
      if (nextY > maxY) nextY = maxY;

      FloatingPhysics.x = nextX;
      FloatingPhysics.y = nextY;
      applyFloatingPosition(widget, nextX, nextY);

      const instVx = (dx / dt) * 16.67;
      const instVy = (dy / dt) * 16.67;
      FloatingPhysics.vx = FloatingPhysics.vx * 0.35 + Math.max(-42, Math.min(42, instVx)) * 0.65;
      FloatingPhysics.vy = FloatingPhysics.vy * 0.35 + Math.max(-42, Math.min(42, instVy)) * 0.65;

      FloatingPhysics.lastClientX = e.clientX;
      FloatingPhysics.lastClientY = e.clientY;
      FloatingPhysics.lastTime = now;
    });

    const finishDrag = (e) => {
      if (!FloatingPhysics.dragging || e.pointerId !== FloatingPhysics.pointerId) return;
      FloatingPhysics.dragging = false;
      FloatingPhysics.pointerId = null;
      widget.classList.remove('is-dragging');
      header.releasePointerCapture?.(e.pointerId);

      if (!isPortraitMobileMode() && Math.hypot(FloatingPhysics.vx, FloatingPhysics.vy) > FloatingPhysics.minSpeed) {
        FloatingPhysics.rafId = requestAnimationFrame(stepFloatingPhysics);
      }
    };

    header.addEventListener('pointerup', finishDrag);
    header.addEventListener('pointercancel', finishDrag);
  }

  window.addEventListener('resize', () => {
    const widget = document.getElementById('qFloatingAchievementWidget');
    if (!widget || !FloatingPhysics.initialized || isPortraitMobileMode()) return;
    const { margin, maxX, maxY } = getWidgetBounds(widget);
    FloatingPhysics.x = Math.min(Math.max(FloatingPhysics.x, margin), maxX);
    FloatingPhysics.y = Math.min(Math.max(FloatingPhysics.y, margin), maxY);
    applyFloatingPosition(widget, FloatingPhysics.x, FloatingPhysics.y);
  });

  /* ------------------------------------------------------------------------
     4-C. 상단 바 버튼 (글꼴 및 보기 설정 / 개구리 파인더 / 모바일 달성도)
     ------------------------------------------------------------------------ */
  function ensureTopBarButtons() {
    const topBar = document.querySelector(
      'header .row-actions, .topbar .row-actions, .app-header .row-actions, header, .topbar'
    );
    if (!topBar) return;

    if (!document.getElementById('qTopbarFontBtn')) {
      const fontBtn = document.createElement('button');
      fontBtn.type = 'button';
      fontBtn.id = 'qTopbarFontBtn';
      fontBtn.className = 'q-pack-btn';
      fontBtn.textContent = '글꼴 및 보기 설정';
      fontBtn.onclick = () => window.openFontPackModal();
      topBar.appendChild(fontBtn);
    }

    if (!document.getElementById('qTopbarFrogBtn')) {
      const frogBtn = document.createElement('button');
      frogBtn.type = 'button';
      frogBtn.id = 'qTopbarFrogBtn';
      frogBtn.className = 'q-pack-btn is-active';
      frogBtn.textContent = '🐸 개구리 파인더';
      frogBtn.onclick = () => window.openFrogFinderModal();
      topBar.appendChild(frogBtn);
    }

    if (!document.getElementById('qTopbarPieBtn')) {
      const pieBtn = document.createElement('button');
      pieBtn.type = 'button';
      pieBtn.id = 'qTopbarPieBtn';
      pieBtn.className = 'q-pack-btn is-active-alt q-topbar-pie-btn';
      pieBtn.textContent = '달성도';
      pieBtn.onclick = () => window.openMobilePiePopup();
      topBar.appendChild(pieBtn);
    }
  }

  function ensureMobilePiePopup() {
    let backdrop = document.getElementById('qMobilePieBackdrop');
    if (backdrop) return backdrop;

    backdrop = document.createElement('div');
    backdrop.id = 'qMobilePieBackdrop';
    backdrop.className = 'q-pack-modal-backdrop q-pack-reset';
    backdrop.innerHTML = `
      <div class="q-floating-widget" style="position:static; width:min(340px, 100%); box-shadow:6px 6px 0 #22c55e;">
        <div class="q-floating-header" style="cursor:default;">
          <span class="q-graffiti-title" id="qMobilePieTitle">PIE</span>
          <button type="button" class="q-pack-btn is-active-alt" onclick="window.closeMobilePiePopup()">닫기</button>
        </div>
        <div id="qMobilePieBody"></div>
      </div>
    `;
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) window.closeMobilePiePopup();
    });
    document.body.appendChild(backdrop);
    return backdrop;
  }

  window.openMobilePiePopup = function openMobilePiePopup() {
    FeatureState.mobilePiePopupOpen = true;
    const allQuestions = (window.AppState?.posts || []).filter(
      (p) => String(p?.category || '').trim() === '질문'
    );
    const backdrop = ensureMobilePiePopup();
    const titleEl = document.getElementById('qMobilePieTitle');
    const bodyEl = document.getElementById('qMobilePieBody');
    if (titleEl) titleEl.textContent = `PIE ${allQuestions.length}Q`;
    if (bodyEl) bodyEl.innerHTML = buildPieGridHtml(allQuestions);
    backdrop.classList.add('is-open');
  };

  window.closeMobilePiePopup = function closeMobilePiePopup() {
    FeatureState.mobilePiePopupOpen = false;
    const backdrop = document.getElementById('qMobilePieBackdrop');
    if (backdrop) backdrop.classList.remove('is-open');
  };

  function renderFloatingAchievementWidget(questions) {
    ensureTopBarButtons();

    let widget = document.getElementById('qFloatingAchievementWidget');
    if (!widget) {
      widget = document.createElement('aside');
      widget.id = 'qFloatingAchievementWidget';
      widget.className = 'q-floating-widget q-pack-reset';
      document.body.appendChild(widget);
    }
    widget.classList.toggle('is-collapsed', FeatureState.floatingCollapsed);

    widget.innerHTML = `
      <div class="q-floating-header">
        <span class="q-graffiti-title">PIE ${questions.length}Q</span>
        <button type="button" class="q-pack-btn is-active-alt" onclick="window.toggleFloatingAchievementWidget()">
          ${FeatureState.floatingCollapsed ? '열기' : '접기'}
        </button>
      </div>
      <div class="q-floating-body">
        ${buildPieGridHtml(questions)}
      </div>
    `;

    bindFloatingDragPhysics(widget);
    initFloatingPositionIfNeeded(widget);

    if (FeatureState.mobilePiePopupOpen) {
      const titleEl = document.getElementById('qMobilePieTitle');
      const bodyEl = document.getElementById('qMobilePieBody');
      if (titleEl) titleEl.textContent = `PIE ${questions.length}Q`;
      if (bodyEl) bodyEl.innerHTML = buildPieGridHtml(questions);
    }
  }

  window.toggleFloatingAchievementWidget = function toggleFloatingAchievementWidget() {
    FeatureState.floatingCollapsed = !FeatureState.floatingCollapsed;
    const allQuestions = (window.AppState?.posts || []).filter(
      (p) => String(p?.category || '').trim() === '질문'
    );
    renderFloatingAchievementWidget(allQuestions);
  };

  /* ------------------------------------------------------------------------
     5. 질문 분류 툴바(버튼형 + 일괄 인쇄 버튼) & 필터링
     ------------------------------------------------------------------------ */
  function getQuestionRoundLabel(q) {
    if (typeof window.resolveQuestionComputedRound === 'function') {
      const r = window.resolveQuestionComputedRound(q);
      if (r) return String(r).trim();
    }
    return String(q?.sessionRound || '').trim();
  }

  /**
   * 미답변 여부 판단.
   * memberFilter가 빈 문자열('')이면 계정을 인식하지 못한 상태이므로
   * 필터를 작동시키지 않고 항상 true(전체 통과)를 반환한다.
   */
  function isQuestionUnansweredForFilter(q, memberFilter) {
    if (!memberFilter) return true;

    const parsed = typeof window.parseQuestionAnswersAndFeedback === 'function'
      ? window.parseQuestionAnswersAndFeedback(q)
      : { answersByMember: {} };
    const members = Array.isArray(window.STUDY_MEMBERS)
      ? window.STUDY_MEMBERS
      : ['양승민', '박은정', '이인혜', '문태양'];

    const targets = memberFilter !== 'ALL' ? [memberFilter] : members;
    return targets.some((m) => {
      const ans = parsed.answersByMember?.[m];
      const hasText = Boolean(String(ans?.text || '').trim());
      const hasFiles = Array.isArray(ans?.files) && ans.files.length > 0;
      return !hasText && !hasFiles;
    });
  }

  function updateBatchPrintToolbarButton() {
    const printBtn = document.getElementById('qBatchPrintBtn');
    const count = FeatureState.selectedPrintIds.size;
    if (printBtn) {
      printBtn.textContent = count > 0 ? `선택 문제 인쇄 (${count})` : '선택 문제 인쇄';
      printBtn.disabled = count === 0;
    }
  }

  window.toggleQuestionPrintSelection = function toggleQuestionPrintSelection(postId, checked) {
    const id = String(postId || '');
    if (!id) return;
    if (checked) {
      FeatureState.selectedPrintIds.add(id);
    } else {
      FeatureState.selectedPrintIds.delete(id);
    }
    updateBatchPrintToolbarButton();
  };

  window.selectAllVisibleQuestionsForPrint = function selectAllVisibleQuestionsForPrint() {
    const listEl = document.getElementById('questionsOnlyList');
    if (!listEl) return;
    listEl.querySelectorAll('article.post-card[data-post-card-id]').forEach((card) => {
      if (card.style.display === 'none') return;
      const postId = String(card.dataset.postCardId || '');
      if (!postId) return;
      FeatureState.selectedPrintIds.add(postId);
      const chk = card.querySelector('.js-q-print-chk');
      if (chk) chk.checked = true;
    });
    updateBatchPrintToolbarButton();
  };

  window.clearQuestionPrintSelection = function clearQuestionPrintSelection() {
    FeatureState.selectedPrintIds.clear();
    document.querySelectorAll('.js-q-print-chk').forEach((chk) => {
      chk.checked = false;
    });
    updateBatchPrintToolbarButton();
  };

  function ensureQuestionToolbar(listEl, allQuestions) {
    syncMemberFilterToCurrentUser();

    let toolbar = document.getElementById('qFeatureToolbar');
    if (!toolbar) {
      toolbar = document.createElement('div');
      toolbar.id = 'qFeatureToolbar';
      toolbar.className = 'q-feature-toolbar q-pack-reset';
      listEl.parentNode.insertBefore(toolbar, listEl);
    }

    const rounds = Array.from(new Set(
      allQuestions.map(getQuestionRoundLabel).filter(Boolean)
    )).sort();

    const members = Array.isArray(window.STUDY_MEMBERS)
      ? window.STUDY_MEMBERS
      : ['양승민', '박은정', '이인혜', '문태양'];

    const statusButtons = [
      ['ALL', '전체'],
      ['current', '답할 질문'],
      ['upcoming', '예정된 질문'],
      ['past', '지난 질문'],
      ['unanswered', '미답변']
    ];

    const typeButtons = [
      ['ALL', '전체 분류'],
      ...QUESTION_TYPE_RULES.map((r) => [r.key, r.label]),
      ['기타', '기타']
    ];

    const selectedCount = FeatureState.selectedPrintIds.size;

    toolbar.innerHTML = `
      <div class="q-filter-row" style="justify-content:space-between; border-bottom:1.5px dashed #cbd5e1; padding-bottom:8px;">
        <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">
          <button type="button" id="qBatchPrintBtn" class="q-pack-btn is-print-primary"
            ${selectedCount === 0 ? 'disabled' : ''}
            onclick="window.printSelectedQuestions()">
            ${selectedCount > 0 ? `선택 문제 인쇄 (${selectedCount})` : '선택 문제 인쇄'}
          </button>
          <button type="button" class="q-pack-btn" onclick="window.selectAllVisibleQuestionsForPrint()">보이는 문제 전체 선택</button>
          <button type="button" class="q-pack-btn" onclick="window.clearQuestionPrintSelection()">선택 해제</button>
        </div>
        ${FeatureState.statusFilter === 'unanswered' && !FeatureState.memberFilter
          ? `<span style="font-size:0.72rem; font-weight:800; color:#b45309;">※ 로그인 계정 미인식: 미답변 필터 미적용(전체 표시)</span>`
          : ''}
      </div>
      <div class="q-filter-row">
        ${statusButtons.map(([key, label]) => `
          <button type="button" class="q-pack-btn ${FeatureState.statusFilter === key ? 'is-active' : ''}"
            onclick="window.setQuestionFeatureFilter('status', '${key}')">${label}</button>
        `).join('')}
      </div>
      <div class="q-filter-row">
        ${typeButtons.map(([key, label]) => `
          <button type="button" class="q-pack-btn ${FeatureState.typeFilter === key ? 'is-active-alt' : ''}"
            onclick="window.setQuestionFeatureFilter('type', '${escapeForRichText(key)}')">${escapeForRichText(label)}</button>
        `).join('')}
      </div>
      <div class="q-filter-row">
        ${members.map((m) => `
          <button type="button" class="q-pack-btn ${FeatureState.memberFilter === m ? 'is-active' : ''}"
            onclick="window.setQuestionFeatureFilter('member', '${escapeForRichText(m)}')">미답변:${escapeForRichText(m)}</button>
        `).join('')}
        <button type="button" class="q-pack-btn ${FeatureState.memberFilter === 'ALL' ? 'is-active' : ''}"
          onclick="window.setQuestionFeatureFilter('member', 'ALL')">미답변:전체</button>
      </div>
      <div class="q-filter-row">
        <button type="button" class="q-pack-btn ${FeatureState.roundFilter === 'ALL' ? 'is-active-alt' : ''}"
          onclick="window.setQuestionFeatureFilter('round', 'ALL')">전체 회차</button>
        ${rounds.map((r) => `
          <button type="button" class="q-pack-btn ${FeatureState.roundFilter === r ? 'is-active-alt' : ''}"
            onclick="window.setQuestionFeatureFilter('round', '${escapeForRichText(r)}')">${escapeForRichText(r)}</button>
        `).join('')}
        <input type="search" class="q-pack-search" value="${escapeForRichText(FeatureState.searchQuery)}"
          placeholder="검색"
          oninput="window.setQuestionFeatureFilter('search', this.value)">
      </div>
    `;
  }

  window.setQuestionFeatureFilter = function setQuestionFeatureFilter(kind, value) {
    if (kind === 'status') FeatureState.statusFilter = value;
    if (kind === 'type') FeatureState.typeFilter = value;
    if (kind === 'round') FeatureState.roundFilter = value;
    if (kind === 'member') {
      FeatureState.memberFilter = value;
      FeatureState.memberFilterInitialized = true;
    }
    if (kind === 'search') FeatureState.searchQuery = String(value || '');
    window.renderQuestionsOnly?.();
  };

  /* ------------------------------------------------------------------------
     6. 선택한 진짜 문제만 일괄 인쇄
     ------------------------------------------------------------------------ */
  function ensureBatchPrintContainer() {
    let container = document.getElementById('qBatchPrintContainer');
    if (!container) {
      container = document.createElement('section');
      container.id = 'qBatchPrintContainer';
      container.className = 'q-pack-reset';
      document.body.appendChild(container);
    }
    return container;
  }

  window.printSelectedQuestions = function printSelectedQuestions() {
    const selectedIds = Array.from(FeatureState.selectedPrintIds);
    if (!selectedIds.length) {
      alert('인쇄할 문제를 먼저 선택해 주세요.');
      return;
    }

    const allQuestions = (window.AppState?.posts || []).filter(
      (p) => String(p?.category || '').trim() === '질문'
    );
    const targets = allQuestions.filter((q) => selectedIds.includes(String(q.id)));
    if (!targets.length) {
      alert('선택된 질문을 찾을 수 없습니다.');
      return;
    }

    const container = ensureBatchPrintContainer();
    container.innerHTML = targets.map((post, idx) => {
      const typeInfo = classifyQuestionByTitle(post);
      const roundLabel = getQuestionRoundLabel(post);
      const dateLabel = typeof window.getEffectiveQuestionDate === 'function'
        ? window.getEffectiveQuestionDate(post)
        : (post.scheduleDate || '');

      return `
        <article class="q-batch-print-item">
          <div class="q-batch-print-meta">
            [${escapeForRichText(typeInfo.label)}]${roundLabel ? ` · ${escapeForRichText(roundLabel)}` : ''}${dateLabel ? ` · ${escapeForRichText(dateLabel)}` : ''}
          </div>
          <h2 class="q-batch-print-title">${idx + 1}. ${escapeForRichText(post.title || '')}</h2>
          <div class="q-batch-print-body">${escapeForRichText(post.content || '')}</div>
        </article>
      `;
    }).join('');

    const cleanup = () => {
      document.body.classList.remove('q-printing-batch-questions');
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);

    document.body.classList.add('q-printing-batch-questions');
    setTimeout(() => window.print(), 60);
  };

  /* ------------------------------------------------------------------------
     7. DOM 보강 및 렌더 훅
     ------------------------------------------------------------------------ */
  function enhanceQuestionCardsDom() {
    const allQuestions = (window.AppState?.posts || []).filter(
      (p) => String(p?.category || '').trim() === '질문'
    );
    renderFloatingAchievementWidget(allQuestions);
    enhanceFrogLiveInputs();

    const listEl = document.getElementById('questionsOnlyList');
    if (!listEl) return;

    ensureQuestionToolbar(listEl, allQuestions);

    listEl.querySelectorAll('article.post-card[data-post-card-id]').forEach((card) => {
      const postId = String(card.dataset.postCardId || '');
      const post = allQuestions.find((p) => String(p.id) === postId);
      if (!post) return;

      const typeInfo = classifyQuestionByTitle(post);

      const titleEl = card.querySelector('.post-title');
      if (titleEl && !titleEl.querySelector('.q-type-badge')) {
        const badge = document.createElement('span');
        badge.className = 'q-type-badge';
        badge.textContent = typeInfo.label;
        titleEl.prepend(badge);
      }

      // 각 문제 카드 상단에는 '인쇄 선택' 체크박스만 배치
      const topActions = card.querySelector('.post-top .row-actions:last-child') || card.querySelector('.post-top');
      if (topActions && !card.querySelector('.js-q-print-chk')) {
        const label = document.createElement('label');
        label.className = 'q-print-select-label';
        const chk = document.createElement('input');
        chk.type = 'checkbox';
        chk.className = 'js-q-print-chk';
        chk.checked = FeatureState.selectedPrintIds.has(postId);
        chk.addEventListener('change', (e) => {
          window.toggleQuestionPrintSelection(postId, e.target.checked);
        });
        const text = document.createElement('span');
        text.textContent = '인쇄 선택';
        label.appendChild(chk);
        label.appendChild(text);
        topActions.appendChild(label);
      }

      const bucket = typeof window.classifyQuestionByDate === 'function'
        ? window.classifyQuestionByDate(post)
        : 'current';
      const roundLabel = getQuestionRoundLabel(post);
      const query = FeatureState.searchQuery.trim().toLowerCase();

      let matches = true;
      if (FeatureState.statusFilter === 'unanswered') {
        matches = isQuestionUnansweredForFilter(post, FeatureState.memberFilter);
      } else if (FeatureState.statusFilter !== 'ALL') {
        matches = bucket === FeatureState.statusFilter;
      }

      if (matches && FeatureState.typeFilter !== 'ALL') {
        matches = typeInfo.key === FeatureState.typeFilter;
      }

      if (matches && FeatureState.roundFilter !== 'ALL') {
        matches = roundLabel === FeatureState.roundFilter;
      }

      if (matches && query) {
        const hay = `${post.title || ''} ${post.content || ''}`.toLowerCase();
        matches = hay.includes(query);
      }

      card.style.display = matches ? '' : 'none';
    });

    updateBatchPrintToolbarButton();

    const targets = document.querySelectorAll(
      '#questionsOnlyList .post-title, #questionsOnlyList .post-body, #questionsOnlyList .q-member-answer-text, #feedList .post-title, #feedList .post-body, #feedOnlyList .post-title, #feedOnlyList .post-body'
    );
    targets.forEach((el) => {
      if (el.dataset.richDecorated === '1') return;
      const badge = el.querySelector('.q-type-badge');
      const badgeHtml = badge ? badge.outerHTML : '';
      const raw = badge ? Array.from(el.childNodes).filter((n) => n !== badge).map((n) => n.textContent).join('') : el.textContent;
      el.innerHTML = `${badgeHtml}${decorateStudyRichText(raw || '')}`;
      el.dataset.richDecorated = '1';
    });
  }

  function installHooks() {
    injectFeatureStyles();
    applyGlobalFontPack(FeatureState.fontId);
    applyDisplayScales();
    syncMemberFilterToCurrentUser();

    const origRenderQuestions = window.renderQuestionsOnly;
    if (typeof origRenderQuestions === 'function' && !origRenderQuestions.__wrapped) {
      const wrapped = function wrappedRenderQuestionsOnly(...args) {
        const res = origRenderQuestions.apply(this, args);
        requestAnimationFrame(enhanceQuestionCardsDom);
        return res;
      };
      wrapped.__wrapped = true;
      window.renderQuestionsOnly = wrapped;
    }

    const origRenderFeed = window.renderFeed;
    if (typeof origRenderFeed === 'function' && !origRenderFeed.__wrapped) {
      const wrappedFeed = function wrappedRenderFeed(...args) {
        const res = origRenderFeed.apply(this, args);
        requestAnimationFrame(enhanceQuestionCardsDom);
        return res;
      };
      wrappedFeed.__wrapped = true;
      window.renderFeed = wrappedFeed;
    }

    requestAnimationFrame(enhanceQuestionCardsDom);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', installHooks);
  } else {
    installHooks();
  }
})();
