/* ==========================================================================
   study-app-features-pack.js (v14 - ImyongHub / common (1).js Integrated)
   - common (1).js 연동: ImyongHub.getSession() 기반 계정 인식 + addComment/updateComment 서버 저장
   - 답변 접두사 정규화: [[Q_ANS::이름]] 및 [답변:이름] 호환·중복 방지
   - 관리자(문태양) 전용 기능: 다른 유저 답변 수정/추가/비우기/원본 복원 모달 + 실시간 반영
   - "답할 질문" vs "답변한 질문": 이번 회차라도 내가 답변한 질문은 "답변한 질문"으로 분류
   - 검색 최적화: 한글 자모 조합(IME) 중 재렌더링 방지 + 디바운스 + 검색 input DOM 보존
   - 툴바 정리: 인물별 미답변 필터 행 제거 (상태 버튼 '미답변'은 본인 기준 작동)
   - 인쇄 레이아웃: A4 가로 용지 1페이지 3문제(세로로 긴 3단 문제지) + 점선 테두리/구분선/필기선
   - 개구리 파인더 제거 (본문/입력 중 '개구리' 실시간 초록 강조 효과는 유지)
   - 선택 문제 인쇄 버튼: 상단 메뉴 팝오버(#topbarPackSlot) 및 단일 고정 상단 바 연동
   - 네오 브루탈리즘 스타일: 분류 버튼/필터 툴바/배지/상단 버튼/선택 체크박스/관리자 UI 전체 적용
   - 미답변 본인 계정 인식: 임의 폴백 제거(미인식 시 ''), 폴백 상황에서는 필터 미작동(전체 표시)
   - "글꼴 및 보기 설정": 글꼴 버튼(각 글꼴 적용 표시) + 글자/화면 배율 조정(슬라이더 + 숫자 입력)
   - 모바일(세로로 긴) 환경: 플로팅 위젯 숨김, 상단 바/메뉴 버튼 클릭 시 팝업 표시
   - 데스크톱: 우하단 플로팅 파이형 위젯 표시 (헤더 드래그, 관성 미끄러짐, 화면 배율 대응 가장자리 충돌/반사)
   ========================================================================== */

(function () {
  if (window.__studyFeaturesPackInstalled) return;
  window.__studyFeaturesPackInstalled = true;

  /* ------------------------------------------------------------------------
     0. 기본 상수 및 오픈소스 글꼴팩 목록
     ------------------------------------------------------------------------ */
  const ADMIN_MEMBER_NAME = '문태양';
  const AUTH_STORAGE_KEY = 'libteacher_study_session_v2';
  const FONT_STORAGE_KEY = 'study_pack_font_id';
  const TEXT_SCALE_STORAGE_KEY = 'study_pack_text_scale';
  const VIEW_SCALE_STORAGE_KEY = 'study_pack_view_scale';
  const ADMIN_OVERRIDES_STORAGE_KEY = 'study_pack_admin_answer_overrides_v1';
  const ANSWER_PREFIX_RE = /^(?:\s*\[답변:([^\]]+)\]\s*|\s*\[\[Q_ANS::([^\]]+)\]\]\s*)/;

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

  const QUESTION_TYPE_RULES = [
    { key: '레시피 연습', label: '레시피 연습', match: '레시피 연습' },
    { key: '답변 연습', label: '답변 연습', match: '답변 연습' },
    { key: '레시피 모의고사', label: '레시피 모의고사', match: '레시피 모의고사' },
    { key: '트로이카 모의고사', label: '트로이카 모의고사', match: '트로이카 모의고사' },
    { key: '초등 기출', label: '초등', match: '초등 기출' },
    { key: '중등 교과 기출', label: '중등(교과)', match: '중등 교과 기출' },
    { key: '중등 비교과 기출', label: '중등(비교과)', match: '중등 비교과 기출' }
  ];

  function getPostId(post) {
    return String(post?.id || post?.postId || '');
  }

  function stripAnswerPrefix(raw) {
    let text = String(raw ?? '');
    while (ANSWER_PREFIX_RE.test(text)) {
      text = text.replace(ANSWER_PREFIX_RE, '');
    }
    return text;
  }

  function getImyongSession() {
    try {
      if (window.ImyongHub && typeof window.ImyongHub.getSession === 'function') {
        const s = window.ImyongHub.getSession();
        if (s && typeof s === 'object') return s;
      }
    } catch (_) {}

    try {
      const raw = localStorage.getItem(AUTH_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : null;
      if (parsed && typeof parsed === 'object') return parsed;
    } catch (_) {}

    return null;
  }

  function getStudyMembers() {
    return Array.isArray(window.STUDY_MEMBERS) && window.STUDY_MEMBERS.length
      ? window.STUDY_MEMBERS
      : ['양승민', '박은정', '이인혜', '문태양'];
  }

  function getMemberAnswerEntry(answersByMember, member) {
    if (!answersByMember || !member) return null;
    if (Object.prototype.hasOwnProperty.call(answersByMember, member)) {
      return answersByMember[member];
    }
    const target = String(member).trim();
    const matchedKey = Object.keys(answersByMember).find((k) => String(k).trim() === target);
    return matchedKey ? answersByMember[matchedKey] : null;
  }

  function getRawParsedQuestion(post) {
    const fn = window.parseQuestionAnswersAndFeedback;
    if (typeof fn !== 'function') {
      return { answersByMember: {}, fbByMember: {} };
    }
    const rawFn = fn.__orig || fn;
    return rawFn.call(window, post) || { answersByMember: {}, fbByMember: {} };
  }

  /**
   * 로그인한 본인 계정 인식.
   * ImyongHub 세션(libteacher_study_session_v2)을 최우선으로 확인하고,
   * 확실하게 인식되지 않으면 임의 폴백 없이 '' (빈 문자열) 반환.
   */
  function resolveCurrentMember() {
    const members = getStudyMembers();

    const matchMember = (val) => {
      const s = String(val || '').trim();
      if (!s) return '';
      if (members.includes(s)) return s;
      return members.find((m) => s.includes(m) || (s.length >= 2 && m.includes(s))) || '';
    };

    // 1) common (1).js (ImyongHub) 공식 세션 최우선 확인
    const hubSession = getImyongSession();
    if (hubSession) {
      const fromSession = matchMember(hubSession.name) || matchMember(hubSession.userId);
      if (fromSession) return fromSession;
    }

    // 2) 호스트 전역 상태 및 데이터 속성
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

    // 3) 보조 스토리지 탐색 (캐시/뷰 상태/본 팩 키 제외)
    const storageKeyHint = /(member|user|login|account|profile|auth|me|name|current)/i;
    for (const store of [localStorage, sessionStorage]) {
      try {
        for (let i = 0; i < store.length; i += 1) {
          const k = store.key(i) || '';
          if (
            !k ||
            k.startsWith('study_pack_') ||
            k.startsWith('libteacher_cache_v2_') ||
            k === 'libteacher_study_view_state_v2'
          ) {
            continue;
          }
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

  function isAdminUser() {
    return resolveCurrentMember() === ADMIN_MEMBER_NAME;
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

  let isSearchComposing = false;
  let searchDebounceTimer = 0;

  function syncMemberFilterToCurrentUser() {
    if (FeatureState.memberFilterInitialized) return;
    FeatureState.memberFilter = resolveCurrentMember();
  }

  /* ------------------------------------------------------------------------
     0-A. 화면 배율(body zoom) 보정 헬퍼
     ------------------------------------------------------------------------ */
  function getBodyZoomFactor() {
    const z = Number(FeatureState.viewScale) / 100;
    return Number.isFinite(z) && z > 0 ? z : 1;
  }

  function getFloatingWidgetScaleStyle(viewScale) {
    const z = Number(viewScale) / 100;
    if (!Number.isFinite(z) || z <= 0) return '';
    // 확대(100% 초과) 시 위젯이 과도하게 커지지 않도록 역보정
    // 축소(100% 미만) 시에는 화면 비율에 맞춰 자연스럽게 유지하되 너무 작아지지 않게 하한선 설정
    const inverse = z > 1 ? (1 / z) : Math.min(1.08, Math.max(0.95, 1 / z * 0.96));
    const maxW = Math.round(Math.max(190, Math.min(280, window.innerWidth - 24)));
    return `
      #qFloatingAchievementWidget {
        zoom: ${inverse.toFixed(4)};
        max-width: ${maxW}px;
      }
    `;
  }

  /* ------------------------------------------------------------------------
     0-B. 관리자(문태양) 답변 수정 저장소 및 ImyongHub(GAS) 연동 유틸
     ------------------------------------------------------------------------ */
  function loadAdminOverrides() {
    try {
      const raw = localStorage.getItem(ADMIN_OVERRIDES_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (_) {
      return {};
    }
  }

  let AdminAnswerOverrides = loadAdminOverrides();
  const LastSessionOriginals = new Map(); // 서버 저장 완료 후에도 같은 세션 내 원본 복원 지원

  function saveAdminOverrides() {
    try {
      localStorage.setItem(ADMIN_OVERRIDES_STORAGE_KEY, JSON.stringify(AdminAnswerOverrides));
    } catch (_) {}
  }

  function getAdminOverride(postId, member) {
    const pid = String(postId || '');
    const m = String(member || '').trim();
    if (!pid || !m) return null;
    return AdminAnswerOverrides[pid]?.[m] || null;
  }

  function setAdminOverrideRecord(postId, member, record) {
    const pid = String(postId || '');
    const m = String(member || '').trim();
    if (!pid || !m) return;
    if (!AdminAnswerOverrides[pid] || typeof AdminAnswerOverrides[pid] !== 'object') {
      AdminAnswerOverrides[pid] = {};
    }
    AdminAnswerOverrides[pid][m] = record;
    saveAdminOverrides();
  }

  function removeAdminOverrideRecord(postId, member) {
    const pid = String(postId || '');
    const m = String(member || '').trim();
    if (!pid || !m || !AdminAnswerOverrides[pid]) return;
    delete AdminAnswerOverrides[pid][m];
    if (Object.keys(AdminAnswerOverrides[pid]).length === 0) {
      delete AdminAnswerOverrides[pid];
    }
    saveAdminOverrides();
  }

  function getCommentRawText(comment) {
    if (!comment || typeof comment !== 'object') return '';
    return String(comment.text ?? comment.content ?? comment.body ?? '');
  }

  function getCommentId(comment) {
    if (!comment || typeof comment !== 'object') return '';
    return String(comment.commentId || comment.answerId || comment.id || '').trim();
  }

  function findExistingCommentRecord(post, member, prevAns) {
    const pid = getPostId(post);
    const targetMember = String(member || '').trim();
    const targetId = String(prevAns?.commentId || prevAns?.answerId || prevAns?.id || '').trim();

    const lists = [];
    if (Array.isArray(post?.comments)) lists.push(post.comments);
    if (Array.isArray(window.AppState?.comments)) {
      lists.push(window.AppState.comments.filter((c) => {
        const cPid = String(c?.postId || c?.targetPostId || '');
        return !pid || !cPid || cPid === pid;
      }));
    }

    // 1) commentId 직접 일치
    if (targetId) {
      for (const list of lists) {
        const hit = list.find((c) => getCommentId(c) === targetId);
        if (hit) return { comment: hit, commentId: getCommentId(hit) };
      }
      return { comment: null, commentId: targetId };
    }

    // 2) [[Q_ANS::이름]] / [답변:이름] / memberName 기준 최신 답변 댓글 탐색
    for (const list of lists) {
      for (let i = list.length - 1; i >= 0; i -= 1) {
        const c = list[i];
        if (!c || c.isAnonymous || c.isSecret) continue;

        const cMemberName = String(c.memberName || '').trim();
        if (cMemberName && cMemberName === targetMember) {
          return { comment: c, commentId: getCommentId(c) };
        }

        const raw = getCommentRawText(c);
        const m = raw.match(ANSWER_PREFIX_RE);
        const detected = m ? String(m[1] || m[2] || '').trim() : '';
        if (detected && detected === targetMember) {
          return { comment: c, commentId: getCommentId(c) };
        }
      }
    }

    return { comment: null, commentId: '' };
  }

  function applyAdminEditToPostMemory(post, member, newText, prevAns, updatedAt, returnedCommentId) {
    if (!post || !member) return false;
    const bodyOnly = stripAnswerPrefix(newText).trim();
    const formattedCommentText = bodyOnly ? `[[Q_ANS::${member}]] ${bodyOnly}` : '';
    let mutated = false;

    // 1) post.answers가 멤버 키 기반 객체인 경우
    if (post.answers && !Array.isArray(post.answers) && typeof post.answers === 'object') {
      if (Object.prototype.hasOwnProperty.call(post.answers, member)) {
        const curr = post.answers[member];
        if (typeof curr === 'string') {
          post.answers[member] = bodyOnly;
        } else if (curr && typeof curr === 'object') {
          post.answers[member] = {
            ...curr,
            text: bodyOnly,
            updatedAt,
            updatedBy: ADMIN_MEMBER_NAME
          };
        }
        mutated = true;
      }
    }

    // 2) post.answers가 배열인 경우
    if (!mutated && Array.isArray(post.answers)) {
      const idx = post.answers.findIndex((item) => {
        const owner = String(item?.member || item?.author || item?.user || item?.writer || '').trim();
        return owner === member;
      });
      if (idx >= 0) {
        const curr = post.answers[idx];
        post.answers[idx] = {
          ...curr,
          text: bodyOnly,
          content: Object.prototype.hasOwnProperty.call(curr, 'content') ? bodyOnly : curr.content,
          body: Object.prototype.hasOwnProperty.call(curr, 'body') ? bodyOnly : curr.body,
          updatedAt,
          updatedBy: ADMIN_MEMBER_NAME
        };
        mutated = true;
      } else if (bodyOnly) {
        post.answers.push({
          member,
          author: member,
          text: bodyOnly,
          content: bodyOnly,
          updatedAt,
          updatedBy: ADMIN_MEMBER_NAME
        });
        mutated = true;
      }
    }

    // 3) post.comments / AppState.comments (common (1).js의 [[Q_ANS::이름]] 포맷)
    const found = findExistingCommentRecord(post, member, prevAns);
    if (found.comment) {
      const hit = found.comment;
      if (Object.prototype.hasOwnProperty.call(hit, 'text')) hit.text = formattedCommentText;
      if (Object.prototype.hasOwnProperty.call(hit, 'content')) hit.content = formattedCommentText;
      if (Object.prototype.hasOwnProperty.call(hit, 'body')) hit.body = formattedCommentText;
      if (!Object.prototype.hasOwnProperty.call(hit, 'text') &&
          !Object.prototype.hasOwnProperty.call(hit, 'content') &&
          !Object.prototype.hasOwnProperty.call(hit, 'body')) {
        hit.text = formattedCommentText;
      }
      hit.memberName = member;
      hit.updatedAt = updatedAt;
      hit.updatedBy = ADMIN_MEMBER_NAME;
      if (returnedCommentId && !hit.id && !hit.commentId) {
        hit.id = returnedCommentId;
        hit.commentId = returnedCommentId;
      }
      mutated = true;
    } else if (bodyOnly && Array.isArray(post.comments)) {
      const tempId = returnedCommentId || `local_ans_${Date.now()}`;
      post.comments.push({
        id: tempId,
        commentId: tempId,
        postId: getPostId(post),
        memberName: member,
        author: member,
        text: formattedCommentText,
        createdAt: updatedAt,
        updatedAt,
        updatedBy: ADMIN_MEMBER_NAME
      });
      mutated = true;
    }

    return mutated;
  }

  async function trySaveViaImyongHub(payload) {
    const hub = window.ImyongHub;
    const hasHub = Boolean(
      hub &&
      typeof hub.updateComment === 'function' &&
      typeof hub.addComment === 'function'
    );
    const configured = hasHub && (typeof hub.isGasConfigured !== 'function' || hub.isGasConfigured());
    if (!hasHub || !configured) {
      return { hooked: false, persisted: false };
    }

    const bodyOnly = stripAnswerPrefix(payload.text).trim();
    const formattedText = bodyOnly ? `[[Q_ANS::${payload.member}]] ${bodyOnly}` : '';

    if (payload.commentId) {
      const res = await hub.updateComment({
        postId: payload.postId,
        commentId: payload.commentId,
        id: payload.commentId,
        memberName: payload.member,
        author: payload.member,
        text: formattedText,
        adminOverride: true,
        editor: ADMIN_MEMBER_NAME
      });
      if (!res || !res.ok) {
        throw new Error((res && res.error) || '서버 댓글 수정(updateComment) 요청이 실패했습니다.');
      }
      return {
        hooked: true,
        hookName: 'ImyongHub.updateComment',
        persisted: true,
        response: res,
        commentId: String(res?.comment?.commentId || res?.comment?.id || res?.commentId || payload.commentId)
      };
    }

    if (!bodyOnly) {
      return {
        hooked: true,
        hookName: 'ImyongHub (신규 없음)',
        persisted: true,
        response: { ok: true },
        commentId: ''
      };
    }

    const res = await hub.addComment({
      postId: payload.postId,
      memberName: payload.member,
      author: payload.member,
      text: formattedText,
      adminOverride: true,
      editor: ADMIN_MEMBER_NAME
    });
    if (!res || !res.ok) {
      throw new Error((res && res.error) || '서버 답변 등록(addComment) 요청이 실패했습니다.');
    }
    return {
      hooked: true,
      hookName: 'ImyongHub.addComment',
      persisted: true,
      response: res,
      commentId: String(res?.comment?.commentId || res?.comment?.id || res?.commentId || '')
    };
  }

  async function callHostAdminSaveHook(payload) {
    const customHookNames = ['adminSaveMemberAnswer', 'saveMemberAnswer', 'updateMemberAnswer'];
    let matchedHookName = '';
    for (const name of customHookNames) {
      if (typeof window[name] === 'function') {
        matchedHookName = name;
        break;
      }
    }

    window.dispatchEvent(new CustomEvent('study:adminAnswerUpdated', { detail: payload }));

    if (matchedHookName) {
      const result = await Promise.resolve(window[matchedHookName](payload));
      if (result === false || (result && result.ok === false)) {
        throw new Error((result && result.error) || `${matchedHookName} 저장 요청이 실패했습니다.`);
      }
      return {
        hooked: true,
        hookName: matchedHookName,
        persisted: Boolean(result?.persisted ?? true),
        response: result,
        commentId: String(result?.commentId || payload.commentId || '')
      };
    }

    return trySaveViaImyongHub(payload);
  }

  /* ------------------------------------------------------------------------
     1. 스타일 주입 (네오 브루탈리즘 + 가로 A4 3단 점선 문제지 + 관리자 수정 UI)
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

      /* 상단 메뉴 팝오버 내부 버튼 그룹 (세로 배치) */
      .q-topbar-print-group {
        display: flex;
        flex-direction: column;
        align-items: stretch;
        gap: 6px;
        width: 100%;
      }

      /* 네오 브루탈리즘 필터 툴바 */
      .q-feature-toolbar {
        display: flex;
        flex-direction: column;
        gap: 9px;
        padding: 12px;
        margin-bottom: 14px;
        background: #fffdf5;
        border: 3px solid #111827;
        border-radius: 0;
        box-shadow: 5px 5px 0 #111827;
      }
      .q-filter-row {
        display: flex;
        flex-wrap: wrap;
        gap: 7px;
        align-items: center;
      }
      .q-filter-tag {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        min-width: 48px;
        padding: 4px 7px;
        font-size: 0.7rem;
        font-weight: 900;
        letter-spacing: 0.02em;
        color: #ffffff;
        background: #111827;
        border: 2px solid #111827;
        border-radius: 0;
        user-select: none;
      }

      /* 네오 브루탈리즘 공통 버튼 */
      .q-pack-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        padding: 5px 10px;
        font-size: 0.76rem;
        font-weight: 900;
        line-height: 1.2;
        letter-spacing: -0.01em;
        color: #111827;
        background: #ffffff;
        border: 2px solid #111827;
        border-radius: 0;
        box-shadow: 2.5px 2.5px 0 #111827;
        cursor: pointer;
        user-select: none;
        white-space: nowrap;
        transition: transform 0.1s ease, box-shadow 0.1s ease, background-color 0.1s ease;
      }
      .q-pack-btn:hover:not(:disabled) {
        background: #fef9c3;
        transform: translate(-1px, -1px);
        box-shadow: 3.5px 3.5px 0 #111827;
      }
      .q-pack-btn:active:not(:disabled) {
        transform: translate(2px, 2px);
        box-shadow: 0 0 0 #111827;
      }
      .q-pack-btn.is-active {
        background: #22c55e;
        color: #052e16;
        box-shadow: 3px 3px 0 #111827;
        transform: translate(-0.5px, -0.5px);
      }
      .q-pack-btn.is-active-alt {
        background: #facc15;
        color: #111827;
        box-shadow: 3px 3px 0 #111827;
        transform: translate(-0.5px, -0.5px);
      }

      /* 분류 버튼 강조 변형 (네오 브루탈리즘) */
      .q-pack-btn.q-cat-btn {
        background: #ffffff;
        border-width: 2.5px;
        box-shadow: 3px 3px 0 #111827;
      }
      .q-pack-btn.q-cat-btn:hover:not(:disabled) {
        background: #e0f2fe;
        transform: translate(-1px, -1px);
        box-shadow: 4px 4px 0 #111827;
      }
      .q-pack-btn.q-cat-btn.is-active {
        background: #22c55e;
        color: #052e16;
        box-shadow: 3px 3px 0 #111827;
      }
      .q-pack-btn.q-cat-btn.is-active-alt {
        background: #facc15;
        color: #111827;
        box-shadow: 3px 3px 0 #111827;
      }
      .q-pack-btn.q-cat-btn.is-active-round {
        background: #7dd3fc;
        color: #0f172a;
        box-shadow: 3px 3px 0 #111827;
      }

      .q-pack-btn.is-print-primary {
        background: #111827;
        color: #fef08a;
        border: 2px solid #111827;
        box-shadow: 3px 3px 0 #22c55e;
      }
      .q-pack-btn.is-print-primary:hover:not(:disabled) {
        background: #1f2937;
        color: #fde047;
        box-shadow: 4px 4px 0 #22c55e;
      }
      .q-pack-btn.is-admin-btn {
        background: #ddd6fe;
        color: #2e1065;
        border: 2px solid #111827;
        box-shadow: 2.5px 2.5px 0 #111827;
      }
      .q-pack-btn.is-admin-btn:hover:not(:disabled) {
        background: #c4b5fd;
        color: #1e1b4b;
      }
      .q-pack-btn.is-admin-btn.is-inline-sm {
        padding: 2px 7px;
        font-size: 0.69rem;
        margin-left: 6px;
        box-shadow: 1.5px 1.5px 0 #111827;
      }
      .q-pack-btn.is-danger-btn {
        background: #fecaca;
        color: #7f1d1d;
      }
      .q-pack-btn.is-danger-btn:hover:not(:disabled) {
        background: #fca5a5;
      }
      .q-pack-btn:disabled {
        opacity: 0.45;
        cursor: not-allowed;
        box-shadow: none;
        transform: none;
      }

      .q-admin-edited-badge {
        display: inline-flex;
        align-items: center;
        padding: 1px 6px;
        margin-left: 5px;
        font-size: 0.66rem;
        font-weight: 900;
        color: #2e1065;
        background: #ede9fe;
        border: 1.5px solid #111827;
        border-radius: 0;
        vertical-align: middle;
      }
      .q-admin-cleared-text {
        color: #64748b;
        font-style: italic;
        font-weight: 700;
      }

      .q-pack-search {
        flex: 1 1 170px;
        min-width: 140px;
        padding: 5px 10px;
        font-size: 0.78rem;
        font-weight: 800;
        color: #111827;
        background: #ffffff;
        border: 2.5px solid #111827;
        border-radius: 0;
        box-shadow: 2.5px 2.5px 0 #111827;
      }
      .q-pack-search:focus {
        background: #fefce8;
        box-shadow: 3.5px 3.5px 0 #111827;
      }
      .q-pack-search::-webkit-search-cancel-button {
        -webkit-appearance: none;
        appearance: none;
      }

      .q-print-select-label {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 4px 9px;
        font-size: 0.74rem;
        font-weight: 900;
        color: #111827;
        background: #fef08a;
        border: 2px solid #111827;
        border-radius: 0;
        box-shadow: 2.5px 2.5px 0 #111827;
        cursor: pointer;
        user-select: none;
      }
      .q-print-select-label:hover {
        background: #fde047;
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
        font-size: 0.71rem;
        font-weight: 900;
        border: 2px solid #111827;
        border-radius: 0;
        box-shadow: 2px 2px 0 #111827;
        background: #bae6fd;
        color: #0f172a;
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

      /* 입력 중 '개구리' 실시간 강조 미러 */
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

      /* 공통 모달 */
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
        background: #fffdf5;
        color: #111827;
        border: 3px solid #111827;
        box-shadow: 8px 8px 0 #111827;
        border-radius: 0;
        padding: 16px;
      }
      .q-pack-modal-card.is-admin-wide {
        width: min(650px, 100%);
      }

      /* 관리자 답변 수정 모달 내부 */
      .q-admin-qmeta {
        margin: 10px 0;
        padding: 8px 10px;
        background: #f5f3ff;
        border: 2px solid #111827;
        font-size: 0.8rem;
        line-height: 1.45;
      }
      .q-admin-member-tabs {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        margin: 10px 0;
      }
      .q-admin-member-tab {
        display: inline-flex;
        align-items: center;
        gap: 5px;
      }
      .q-admin-tab-dot {
        display: inline-block;
        padding: 1px 4px;
        font-size: 0.64rem;
        font-weight: 900;
        border: 1.5px solid #111827;
        background: #ffffff;
        color: #111827;
      }
      .q-admin-tab-dot.is-done {
        background: #bbf7d0;
      }
      .q-admin-tab-dot.is-edited {
        background: #ddd6fe;
      }
      .q-admin-info-bar {
        display: flex;
        flex-wrap: wrap;
        justify-content: space-between;
        align-items: center;
        gap: 6px;
        font-size: 0.74rem;
        font-weight: 800;
        color: #334155;
        margin-bottom: 6px;
      }
      .q-admin-textarea {
        width: 100%;
        min-height: 210px;
        padding: 10px;
        font-family: inherit;
        font-size: 0.88rem;
        font-weight: 600;
        line-height: 1.6;
        color: #111827;
        background: #ffffff;
        border: 2.5px solid #111827;
        border-radius: 0;
        box-shadow: 3px 3px 0 #111827;
        resize: vertical;
        outline: none;
      }
      .q-admin-textarea:focus {
        background: #fefce8;
      }
      .q-admin-files-note {
        margin-top: 8px;
        padding: 6px 8px;
        font-size: 0.74rem;
        font-weight: 800;
        color: #334155;
        background: #f1f5f9;
        border: 1.5px dashed #475569;
      }
      .q-admin-actions {
        display: flex;
        flex-wrap: wrap;
        justify-content: space-between;
        align-items: center;
        gap: 8px;
        margin-top: 12px;
      }
      .q-admin-status {
        display: none;
        margin-top: 10px;
        padding: 7px 10px;
        font-size: 0.76rem;
        font-weight: 800;
        line-height: 1.45;
        border: 2px solid #111827;
      }
      .q-admin-status.is-visible {
        display: block;
      }
      .q-admin-status.is-ok {
        background: #dcfce7;
        color: #14532d;
      }
      .q-admin-status.is-warn {
        background: #fef3c7;
        color: #92400e;
      }
      .q-admin-status.is-err {
        background: #fee2e2;
        color: #7f1d1d;
      }

      .q-scale-panel {
        display: flex;
        flex-direction: column;
        gap: 10px;
        margin: 12px 0;
        padding: 12px;
        background: #ffffff;
        border: 2.5px solid #111827;
        border-radius: 0;
        box-shadow: 3px 3px 0 #111827;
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
        border-radius: 0;
        background: #e2e8f0;
        border: 2px solid #111827;
        cursor: pointer;
      }
      .q-scale-slider::-webkit-slider-thumb {
        -webkit-appearance: none;
        appearance: none;
        width: 18px;
        height: 18px;
        border-radius: 0;
        background: #22c55e;
        border: 2px solid #111827;
        cursor: pointer;
      }
      .q-scale-slider::-moz-range-thumb {
        width: 18px;
        height: 18px;
        border-radius: 0;
        background: #22c55e;
        border: 2px solid #111827;
        cursor: pointer;
      }
      .q-scale-number {
        width: 68px;
        padding: 4px 6px;
        font-size: 0.82rem;
        font-weight: 900;
        text-align: right;
        color: #111827;
        background: #ffffff;
        border: 2px solid #111827;
        border-radius: 0;
      }

      .q-font-group-title {
        font-size: 0.74rem;
        font-weight: 900;
        color: #111827;
        margin: 12px 0 6px;
      }
      .q-font-grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
        gap: 7px;
      }
      .q-font-choice {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: 2px;
        padding: 8px 10px;
        text-align: left;
        background: #ffffff;
        border: 2px solid #111827;
        border-radius: 0;
        box-shadow: 2.5px 2.5px 0 #111827;
        cursor: pointer;
        transition: transform 0.1s ease, box-shadow 0.1s ease;
      }
      .q-font-choice:hover {
        transform: translate(-1px, -1px);
        box-shadow: 3.5px 3.5px 0 #111827;
      }
      .q-font-choice.is-selected {
        background: #bbf7d0;
        border-width: 2.5px;
        box-shadow: 3px 3px 0 #111827;
      }

      .q-topbar-pie-btn {
        display: none;
      }

      .q-floating-widget {
        position: fixed;
        right: 18px;
        bottom: 18px;
        z-index: 99990;
        width: 268px;
        max-width: calc(100vw - 20px);
        max-height: calc(100vh - 20px);
        overflow: auto;
        background: #111827;
        color: #f8fafc;
        border: 3px solid #111827;
        box-shadow: 6px 6px 0 #22c55e, 10px 10px 0 #111827;
        border-radius: 0;
        padding: 10px;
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
      .q-floating-widget.is-collapsed .q-floating-header {
        margin-bottom: 0;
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
        border-radius: 0;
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

      /* 일괄 문제 인쇄 전용 컨테이너: 가로 용지 + 세로로 긴 3단 점선 문제지 */
      #qBatchPrintContainer {
        display: none;
      }
      .q-print-page {
        width: 100%;
        height: 191mm;
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 4.5mm;
        page-break-after: always;
        break-after: page;
        overflow: hidden;
        background: #ffffff;
      }
      .q-print-page:last-child {
        page-break-after: auto;
        break-after: auto;
      }
      .q-batch-print-item {
        display: flex;
        flex-direction: column;
        height: 100%;
        padding: 4mm 4.5mm;
        border: 1.4pt dashed #111827;
        background: #ffffff;
        color: #111827;
        overflow: hidden;
        page-break-inside: avoid;
        break-inside: avoid;
      }
      .q-batch-print-empty {
        visibility: hidden;
      }
      .q-batch-print-head {
        padding-bottom: 2.8mm;
        margin-bottom: 3mm;
        border-bottom: 1.1pt dashed #334155;
      }
      .q-batch-print-meta {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 4px;
        font-size: 7.4pt;
        font-weight: 800;
        color: #334155;
        margin-bottom: 1.8mm;
      }
      .q-batch-print-title {
        font-size: 10.2pt;
        font-weight: 900;
        line-height: 1.35;
        color: #111827;
        margin: 0;
        word-break: keep-all;
        overflow-wrap: break-word;
      }
      .q-batch-print-body {
        flex: 0 0 auto;
        font-size: 9pt;
        line-height: 1.5;
        color: #111827;
        white-space: pre-line;
        word-break: keep-all;
        overflow-wrap: break-word;
      }
      .q-batch-print-memo {
        flex: 1 1 auto;
        min-height: 14mm;
        margin-top: 3.5mm;
        padding-top: 1.5mm;
        border-top: 1pt dashed #64748b;
        display: flex;
        flex-direction: column;
        overflow: hidden;
      }
      .q-batch-print-memo-line {
        flex: 0 0 7.5mm;
        border-bottom: 0.75pt dashed #94a3b8;
      }

      @media print {
        body.q-printing-batch-questions {
          zoom: 1 !important;
          margin: 0 !important;
          padding: 0 !important;
          background: #ffffff !important;
        }
        body.q-printing-batch-questions > *:not(#qBatchPrintContainer) {
          display: none !important;
        }
        body.q-printing-batch-questions #qBatchPrintContainer {
          display: block !important;
          width: 100% !important;
          margin: 0 !important;
          padding: 0 !important;
          background: #ffffff !important;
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
    const zoomRule = viewScale !== 100
      ? `\n        body {\n          zoom: ${zoomVal};\n        }`
      : '';
    const widgetScaleRule = getFloatingWidgetScaleStyle(viewScale);

    scaleStyle.textContent = `
      @media screen {
        html {
          font-size: ${textScale}% !important;
        }${zoomRule}
        ${widgetScaleRule}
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

    // 배율 변경 직후 플로팅 위젯이 화면 밖으로 나가지 않게 즉시 보정
    requestAnimationFrame(() => clampFloatingWidgetToViewport());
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
    if (btn) btn.textContent = '보기 설정';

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
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; padding-bottom:10px; border-bottom:2.5px solid #111827;">
          <strong style="font-size:1rem; font-weight:900;">글꼴 및 보기 설정</strong>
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
          <span style="font-size:0.78rem; font-weight:900;">%</span>
        </div>
        <div class="q-scale-row">
          <span class="q-scale-label">화면 배율</span>
          <input id="qViewScaleRange" class="q-scale-slider" type="range" min="70" max="150" step="1"
            value="${FeatureState.viewScale}"
            oninput="window.setDisplayScale('view', this.value)">
          <input id="qViewScaleNumber" class="q-scale-number" type="number" min="70" max="150" step="1"
            value="${FeatureState.viewScale}"
            onchange="window.setDisplayScale('view', this.value)">
          <span style="font-size:0.78rem; font-weight:900;">%</span>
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
     1-C. 입력 중 '개구리' 실시간 초록 이펙트 강조 (textarea / input)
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
    const candidates = document.querySelectorAll('textarea, input[type="text"]');
    candidates.forEach((el) => {
      if (document.activeElement === el) return;
      if (el.dataset.frogLiveBound === '1') return;
      if (el.closest('#qFontPackBackdrop, #qMobilePieBackdrop, #qFeatureToolbar')) return;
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
      el._updateFrogBackdrop = update;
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
      stash(`<span class="frog-loud-effect">${escapeForRichText(match)}</span>`)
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
    const members = getStudyMembers();
    const totalQ = questions.length;

    return members.map((member, idx) => {
      let done = 0;
      questions.forEach((q) => {
        const parsed = typeof window.parseQuestionAnswersAndFeedback === 'function'
          ? window.parseQuestionAnswersAndFeedback(q)
          : { answersByMember: {} };
        const ans = getMemberAnswerEntry(parsed?.answersByMember, member);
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
     4-B. 데스크톱 플로팅 위젯 드래그 + 관성 + 배율 대응 가장자리 충돌 물리
     ------------------------------------------------------------------------ */
  const FloatingPhysics = {
    x: null, // viewport 기준 실제 px 좌표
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

  /* ------------------------------------------------------------------------
     4-B. 데스크톱 플로팅 위젯 드래그 + 관성 + 배율 대응 가장자리 충돌 물리 (수정본)
     ------------------------------------------------------------------------ */
  function getWidgetBounds(widget) {
    const margin = 10;
    const zoom = getBodyZoomFactor(); // body zoom (예: 1.25)
    // 위젯 자체에 걸린 역보정 zoom (예: 1 / 1.25 = 0.8)
    const widgetZoom = parseFloat(window.getComputedStyle(widget).zoom) || 1;

    // 실제 화면(viewport) 기준 위젯 픽셀 크기
    const visualWidth = widget.offsetWidth * widgetZoom * zoom;
    const visualHeight = widget.offsetHeight * widgetZoom * zoom;

    const viewW = document.documentElement.clientWidth || window.innerWidth;
    const viewH = document.documentElement.clientHeight || window.innerHeight;

    const maxX = Math.max(margin, viewW - visualWidth - margin);
    const maxY = Math.max(margin, viewH - visualHeight - margin);

    return {
      margin,
      maxX,
      maxY,
      width: visualWidth,
      height: visualHeight
    };
  }

  function applyFloatingPosition(widget, viewX, viewY) {
    const zoom = getBodyZoomFactor();
    const widgetZoom = parseFloat(window.getComputedStyle(widget).zoom) || 1;
    // style.left / top은 (body zoom * widget zoom)의 영향을 받으므로 두 값의 곱으로 나눔
    const effectiveZoom = zoom * widgetZoom;

    widget.style.left = `${Math.round(viewX / effectiveZoom)}px`;
    widget.style.top = `${Math.round(viewY / effectiveZoom)}px`;
    widget.style.right = 'auto';
    widget.style.bottom = 'auto';
  }


  function clampFloatingWidgetToViewport() {
    const widget = document.getElementById('qFloatingAchievementWidget');
    if (!widget || isPortraitMobileMode()) return;
    if (!FloatingPhysics.initialized) {
      initFloatingPositionIfNeeded(widget);
      return;
    }
    const { margin, maxX, maxY } = getWidgetBounds(widget);
    FloatingPhysics.x = Math.min(Math.max(FloatingPhysics.x, margin), maxX);
    FloatingPhysics.y = Math.min(Math.max(FloatingPhysics.y, margin), maxY);
    applyFloatingPosition(widget, FloatingPhysics.x, FloatingPhysics.y);
  }

  function initFloatingPositionIfNeeded(widget) {
    if (FloatingPhysics.initialized || isPortraitMobileMode()) return;
    const rect = widget.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const { margin, maxX, maxY } = getWidgetBounds(widget);
    FloatingPhysics.x = Math.min(Math.max(rect.left, margin), maxX);
    FloatingPhysics.y = Math.min(Math.max(rect.top, margin), maxY);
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
    clampFloatingWidgetToViewport();
  });

  /* ------------------------------------------------------------------------
     4-C. 상단 메뉴 팝오버 버튼 삽입 (이중 고정 상단 바 제거)
     ------------------------------------------------------------------------ */
  function ensureStickyFixedBar() {
    document.getElementById('qStickyFixedPrintBar')?.remove();
    return null;
  }

  function updateStickyPrintBarVisibility() {
    document.getElementById('qStickyFixedPrintBar')?.remove();
  }

  function ensureTopBarButtons() {
    ensureStickyFixedBar();

    const topBar = document.getElementById('topbarPackSlot') || document.querySelector(
      'header .row-actions, .topbar .row-actions, .app-header .row-actions, header, .topbar, .app-header'
    );
    if (!topBar) return;

    if (!document.getElementById('qTopbarPrintGroup')) {
      const group = document.createElement('div');
      group.id = 'qTopbarPrintGroup';
      group.className = 'q-topbar-print-group q-pack-reset';

      const printBtn = document.createElement('button');
      printBtn.type = 'button';
      printBtn.id = 'qTopbarPrintBtn';
      printBtn.className = 'q-pack-btn is-print-primary';
      printBtn.textContent = '선택 인쇄';
      printBtn.disabled = true;
      printBtn.onclick = () => {
        window.closeTopbarMoreMenu?.();
        window.printSelectedQuestions();
      };

      const selectAllBtn = document.createElement('button');
      selectAllBtn.type = 'button';
      selectAllBtn.id = 'qTopbarSelectAllBtn';
      selectAllBtn.className = 'q-pack-btn';
      selectAllBtn.textContent = '전체 선택';
      selectAllBtn.style.display = 'none';
      selectAllBtn.onclick = () => {
        window.closeTopbarMoreMenu?.();
        window.selectAllVisibleQuestionsForPrint();
      };

      const clearBtn = document.createElement('button');
      clearBtn.type = 'button';
      clearBtn.id = 'qTopbarClearBtn';
      clearBtn.className = 'q-pack-btn';
      clearBtn.textContent = '선택 해제';
      clearBtn.style.display = 'none';
      clearBtn.onclick = () => {
        window.closeTopbarMoreMenu?.();
        window.clearQuestionPrintSelection();
      };

      group.appendChild(printBtn);
      group.appendChild(selectAllBtn);
      group.appendChild(clearBtn);
      topBar.appendChild(group);
    }

    if (!document.getElementById('qTopbarFontBtn')) {
      const fontBtn = document.createElement('button');
      fontBtn.type = 'button';
      fontBtn.id = 'qTopbarFontBtn';
      fontBtn.className = 'q-pack-btn';
      fontBtn.textContent = '보기 설정';
      fontBtn.onclick = () => {
        window.closeTopbarMoreMenu?.();
        window.openFontPackModal();
      };
      topBar.appendChild(fontBtn);
    }

    if (!document.getElementById('qTopbarPieBtn')) {
      const pieBtn = document.createElement('button');
      pieBtn.type = 'button';
      pieBtn.id = 'qTopbarPieBtn';
      pieBtn.className = 'q-pack-btn is-active-alt q-topbar-pie-btn';
      pieBtn.textContent = '달성도';
      pieBtn.onclick = () => {
        window.closeTopbarMoreMenu?.();
        window.openMobilePiePopup();
      };
      topBar.appendChild(pieBtn);
    }

    updateBatchPrintButtons();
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
    clampFloatingWidgetToViewport();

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
     5. 질문 분류 툴바(순수 필터 + 네오 브루탈리즘 버튼) & 필터링
     ------------------------------------------------------------------------ */
  function getQuestionRoundLabel(q) {
    if (typeof window.resolveQuestionComputedRound === 'function') {
      const r = window.resolveQuestionComputedRound(q);
      if (r) return String(r).trim();
    }
    return String(q?.sessionRound || '').trim();
  }

  /**
   * 내가 답변(텍스트 또는 첨부파일)을 작성한 질문인지 판별
   */
  function isQuestionAnsweredByMe(q, currentMember) {
    if (!q || !currentMember) return false;
    const parsed = typeof window.parseQuestionAnswersAndFeedback === 'function'
      ? window.parseQuestionAnswersAndFeedback(q)
      : { answersByMember: {} };
    const ans = getMemberAnswerEntry(parsed?.answersByMember, currentMember);
    const hasText = Boolean(String(ans?.text || '').trim());
    const hasFiles = Array.isArray(ans?.files) && ans.files.length > 0;
    return hasText || hasFiles;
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
    const members = getStudyMembers();

    const targets = memberFilter !== 'ALL' ? [memberFilter] : members;
    return targets.some((m) => {
      const ans = getMemberAnswerEntry(parsed?.answersByMember, m);
      const hasText = Boolean(String(ans?.text || '').trim());
      const hasFiles = Array.isArray(ans?.files) && ans.files.length > 0;
      return !hasText && !hasFiles;
    });
  }

  function updateBatchPrintButtons() {
    const count = FeatureState.selectedPrintIds.size;
    const label = count > 0 ? `선택 인쇄 (${count})` : '선택 인쇄';
    const hasQuestionsList = Boolean(document.getElementById('questionsOnlyList'));

    const topBtn = document.getElementById('qTopbarPrintBtn');
    if (topBtn) {
      topBtn.textContent = label;
      topBtn.disabled = count === 0;
    }

    const topSelectAllBtn = document.getElementById('qTopbarSelectAllBtn');
    if (topSelectAllBtn) {
      topSelectAllBtn.style.display = hasQuestionsList ? 'inline-flex' : 'none';
    }
    const topClearBtn = document.getElementById('qTopbarClearBtn');
    if (topClearBtn) {
      topClearBtn.style.display = count > 0 ? 'inline-flex' : 'none';
    }

    const barPrintBtn = document.getElementById('portraitBarPrintBtn');
    if (barPrintBtn) {
      barPrintBtn.style.display = count > 0 ? 'inline-flex' : 'none';
      barPrintBtn.textContent = `인쇄 ${count}`;
    }

    const moreBtn = document.getElementById('topbarMoreBtn');
    if (moreBtn) {
      moreBtn.textContent = count > 0 ? `메뉴 (${count})` : '메뉴';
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
    updateBatchPrintButtons();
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
    updateBatchPrintButtons();
  };

  window.clearQuestionPrintSelection = function clearQuestionPrintSelection() {
    FeatureState.selectedPrintIds.clear();
    document.querySelectorAll('.js-q-print-chk').forEach((chk) => {
      chk.checked = false;
    });
    updateBatchPrintButtons();
  };

  function bindSearchInputEvents(inputEl) {
    if (!inputEl || inputEl.dataset.searchBound === '1') return;
    inputEl.dataset.searchBound = '1';

    inputEl.addEventListener('compositionstart', () => {
      isSearchComposing = true;
    });

    inputEl.addEventListener('compositionend', (e) => {
      isSearchComposing = false;
      clearTimeout(searchDebounceTimer);
      FeatureState.searchQuery = String(e.target.value || '');
      applyQuestionFiltersOnly();
    });

    inputEl.addEventListener('input', (e) => {
      // 한글 자모 조합 중에는 DOM 필터링/재렌더링 건너뛰기
      if (isSearchComposing || e.isComposing) return;
      const nextVal = String(e.target.value || '');
      clearTimeout(searchDebounceTimer);
      searchDebounceTimer = setTimeout(() => {
        FeatureState.searchQuery = nextVal;
        applyQuestionFiltersOnly();
      }, 180);
    });

    inputEl.addEventListener('search', (e) => {
      clearTimeout(searchDebounceTimer);
      FeatureState.searchQuery = String(e.target.value || '');
      applyQuestionFiltersOnly();
    });
  }

  function getQuestionFilterBucket(post) {
    // 1. core에서 동기화해 둔 메타데이터가 있으면 최우선 사용 (개수 계산과 100% 일치 보장)
    const status = typeof window.classifyQuestionStatus === 'function'
      ? window.classifyQuestionStatus(post)
      : post?.questionStatus;

    if (status === 'answerable') return 'current';
    if (status === 'scheduled') return 'upcoming';
    if (status === 'past') return 'past';

    return 'current';
  }

  function applyQuestionFiltersOnly() {
    const listEl = document.getElementById('questionsOnlyList');
    if (!listEl) return;

    const allQuestions = (window.AppState?.posts || []).filter(
      (p) => String(p?.category || '').trim() === '질문'
    );
    const currentMember = resolveCurrentMember();
    const query = FeatureState.searchQuery.trim().toLowerCase();

    const cards = Array.from(listEl.querySelectorAll('article.post-card[data-post-card-id]'));
    const cardState = [];

    cards.forEach((card, origIdx) => {
      const postId = String(card.dataset.postCardId || '');
      const post = allQuestions.find((p) => getPostId(p) === postId);
      if (!post) return;

      const typeInfo = classifyQuestionByTitle(post);
      const bucket = getQuestionFilterBucket(post);
      const roundLabel = getQuestionRoundLabel(post);
      const answeredByMe = isQuestionAnsweredByMe(post, currentMember);

      let matches = true;
      if (FeatureState.statusFilter === 'unanswered') {
        matches = isQuestionUnansweredForFilter(post, currentMember);
      } else if (FeatureState.statusFilter === 'current') {
        // 답할 질문(current): 답변 여부와 관계없이 모두 표시하되 미답변을 위로 정렬
        matches = bucket === 'current';
      } else if (FeatureState.statusFilter === 'answered') {
        // 내가 답변한 질문(이번 회차 포함)만 표시
        matches = answeredByMe;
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
        const hay = `${post.title || ''} ${post.content || ''} ${typeInfo.label} ${roundLabel}`.toLowerCase();
        matches = hay.includes(query);
      }

      card.style.display = matches ? '' : 'none';
      cardState.push({ card, origIdx, bucket, answeredByMe });
    });

    const sectionHeaders = Array.from(listEl.children).filter(
      (el) => !el.matches('article.post-card[data-post-card-id]')
    );

    if (sectionHeaders.length === 0) {
      // 섹션 헤더가 없는 경우에만 기존처럼 listEl 맨 뒤로 재정렬
      const bucketOrder = {
        current: 0,  // 답할 질문
        upcoming: 1, // 예정된 질문
        past: 2      // 지난 질문
      };

      if (FeatureState.statusFilter === 'ALL') {
        cardState.sort((a, b) => {
          const orderA = bucketOrder[a.bucket] ?? 99;
          const orderB = bucketOrder[b.bucket] ?? 99;
          if (orderA !== orderB) {
            return orderA - orderB;
          }
          if (a.answeredByMe !== b.answeredByMe) {
            return a.answeredByMe ? 1 : -1;
          }
          return a.origIdx - b.origIdx;
        });
        cardState.forEach(({ card }) => listEl.appendChild(card));
      } else if (
        FeatureState.statusFilter === 'current' ||
        FeatureState.statusFilter === 'upcoming' ||
        FeatureState.statusFilter === 'past'
      ) {
        cardState.sort((a, b) => {
          if (a.answeredByMe !== b.answeredByMe) {
            return a.answeredByMe ? 1 : -1;
          }
          return a.origIdx - b.origIdx;
        });
        cardState.forEach(({ card }) => listEl.appendChild(card));
      }
      return;
    }

    // 섹션 헤더가 있는 경우: 각 헤더 텍스트에 맞춰 바로 아래에 카드 배치 (미답변 우선)
    const findHeader = (keyword) =>
      sectionHeaders.find((el) => (el.textContent || '').includes(keyword));

    const hCurrent = findHeader('답할 질문');
    const hUpcoming = findHeader('예정된 질문');
    const hPast = findHeader('지난 질문');

    const appendAfterHeader = (headerEl, items) => {
      if (!headerEl || !items.length) return;
      items.sort((a, b) => {
        if (a.answeredByMe !== b.answeredByMe) {
          return a.answeredByMe ? 1 : -1;
        }
        return a.origIdx - b.origIdx;
      });
      let anchor = headerEl;
      items.forEach(({ card }) => {
        anchor.insertAdjacentElement('afterend', card);
        anchor = card;
      });
    };

    appendAfterHeader(hCurrent, cardState.filter((c) => c.bucket === 'current'));
    appendAfterHeader(hUpcoming, cardState.filter((c) => c.bucket === 'upcoming'));
    appendAfterHeader(hPast, cardState.filter((c) => c.bucket === 'past'));
  }


  function ensureQuestionToolbar(listEl, allQuestions) {
    syncMemberFilterToCurrentUser();

    let toolbar = document.getElementById('qFeatureToolbar');
    if (!toolbar) {
      toolbar = document.createElement('div');
      toolbar.id = 'qFeatureToolbar';
      toolbar.className = 'q-feature-toolbar q-pack-reset';
      listEl.parentNode.insertBefore(toolbar, listEl);
    }

    // 검색창에 포커스가 있거나 한글 조합 중이면 툴바 DOM을 재생성하지 않음
    const existingSearch = toolbar.querySelector('.q-pack-search');
    if (existingSearch && (document.activeElement === existingSearch || isSearchComposing)) {
      return;
    }

    const rounds = Array.from(new Set(
      allQuestions.map(getQuestionRoundLabel).filter(Boolean)
    )).sort();

    const statusButtons = [
      ['ALL', '전체'],
      ['current', '답할 질문'],
      ['answered', '답변한 질문'],
      ['upcoming', '예정된 질문'],
      ['past', '지난 질문'],
      ['unanswered', '미답변']
    ];

    const typeButtons = [
      ['ALL', '전체 분류'],
      ...QUESTION_TYPE_RULES.map((r) => [r.key, r.label]),
      ['기타', '기타']
    ];

    const isUnansweredActive = FeatureState.statusFilter === 'unanswered';
    const currentMember = resolveCurrentMember();

    toolbar.innerHTML = `
      ${isUnansweredActive && !currentMember
        ? `<div style="font-size:0.74rem; font-weight:900; color:#92400e; background:#fef3c7; border:2px solid #111827; padding:5px 8px;">※ 로그인 계정 미인식: 미답변 필터 미적용 (전체 표시)</div>`
        : ''}
      <div class="q-filter-row">
        <span class="q-filter-tag">상태</span>
        ${statusButtons.map(([key, label]) => `
          <button type="button" class="q-pack-btn q-cat-btn ${FeatureState.statusFilter === key ? 'is-active' : ''}"
            onclick="window.setQuestionFeatureFilter('status', '${key}')">${label}</button>
        `).join('')}
      </div>
      <div class="q-filter-row">
        <span class="q-filter-tag">분류</span>
        ${typeButtons.map(([key, label]) => `
          <button type="button" class="q-pack-btn q-cat-btn ${FeatureState.typeFilter === key ? 'is-active-alt' : ''}"
            onclick="window.setQuestionFeatureFilter('type', '${escapeForRichText(key)}')">${escapeForRichText(label)}</button>
        `).join('')}
      </div>
      <div class="q-filter-row">
        <span class="q-filter-tag">회차</span>
        <button type="button" class="q-pack-btn q-cat-btn ${FeatureState.roundFilter === 'ALL' ? 'is-active-round' : ''}"
          onclick="window.setQuestionFeatureFilter('round', 'ALL')">전체 회차</button>
        ${rounds.map((r) => `
          <button type="button" class="q-pack-btn q-cat-btn ${FeatureState.roundFilter === r ? 'is-active-round' : ''}"
            onclick="window.setQuestionFeatureFilter('round', '${escapeForRichText(r)}')">${escapeForRichText(r)}</button>
        `).join('')}
        <input type="search" class="q-pack-search" value="${escapeForRichText(FeatureState.searchQuery)}"
          placeholder="질문 검색">
      </div>
    `;

    bindSearchInputEvents(toolbar.querySelector('.q-pack-search'));
  }

  window.setQuestionFeatureFilter = function setQuestionFeatureFilter(kind, value) {
    if (kind === 'status') FeatureState.statusFilter = value;
    if (kind === 'type') FeatureState.typeFilter = value;
    if (kind === 'round') FeatureState.roundFilter = value;
    if (kind === 'member') {
      FeatureState.memberFilter = value;
      FeatureState.memberFilterInitialized = true;
      FeatureState.statusFilter = 'unanswered';
    }
    if (kind === 'search') {
      FeatureState.searchQuery = String(value || '');
      applyQuestionFiltersOnly();
      return;
    }

    if (typeof window.renderQuestionsOnly === 'function') {
      window.renderQuestionsOnly();
      if (!window.renderQuestionsOnly.__wrapped) {
        enhanceQuestionCardsDom();
      }
    } else {
      enhanceQuestionCardsDom();
    }
  };

  /* ------------------------------------------------------------------------
     6. 선택한 진짜 문제만 일괄 인쇄 (A4 가로 + 1페이지 3단 세로 문제지 + 점선)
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

  function buildMemoLinesHtml(count) {
    return Array.from({ length: count }, () => '<div class="q-batch-print-memo-line"></div>').join('');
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
    const targets = allQuestions.filter((q) => selectedIds.includes(getPostId(q)));
    if (!targets.length) {
      alert('선택된 질문을 찾을 수 없습니다.');
      return;
    }

    const totalCount = targets.length;
    const pagesHtml = [];
    const memoLines = buildMemoLinesHtml(22);

    for (let i = 0; i < totalCount; i += 3) {
      const slice = targets.slice(i, i + 3);
      const colsHtml = slice.map((post, localIdx) => {
        const globalIdx = i + localIdx + 1;
        const typeInfo = classifyQuestionByTitle(post);
        const roundLabel = getQuestionRoundLabel(post);
        const dateLabel = typeof window.resolveQuestionTargetDates === 'function'
          ? (window.resolveQuestionTargetDates(post)[0] || post.scheduleDate || '')
          : (typeof window.getEffectiveQuestionDate === 'function'
              ? window.getEffectiveQuestionDate(post)
              : (post.scheduleDate || ''));
        const metaText = `[${escapeForRichText(typeInfo.label)}]${roundLabel ? ` · ${escapeForRichText(roundLabel)}` : ''}${dateLabel ? ` · ${escapeForRichText(dateLabel)}` : ''}`;

        return `
          <article class="q-batch-print-item">
            <div class="q-batch-print-head">
              <div class="q-batch-print-meta">
                <span>${metaText}</span>
                <span>#${globalIdx}/${totalCount}</span>
              </div>
              <h2 class="q-batch-print-title">${globalIdx}. ${escapeForRichText(post.title || '')}</h2>
            </div>
            <div class="q-batch-print-body">${escapeForRichText(post.content || '')}</div>
            <div class="q-batch-print-memo" aria-hidden="true">${memoLines}</div>
          </article>
        `;
      });

      while (colsHtml.length < 3) {
        colsHtml.push('<div class="q-batch-print-item q-batch-print-empty" aria-hidden="true"></div>');
      }

      pagesHtml.push(`<div class="q-print-page">${colsHtml.join('')}</div>`);
    }

    const container = ensureBatchPrintContainer();
    container.innerHTML = pagesHtml.join('');

    let pageStyle = document.getElementById('qBatchPageOrientationStyle');
    if (!pageStyle) {
      pageStyle = document.createElement('style');
      pageStyle.id = 'qBatchPageOrientationStyle';
      document.head.appendChild(pageStyle);
    }
    pageStyle.textContent = '@page { size: A4 landscape; margin: 7mm 8mm; }';

    const cleanup = () => {
      document.body.classList.remove('q-printing-batch-questions');
      const ps = document.getElementById('qBatchPageOrientationStyle');
      if (ps) ps.remove();
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);

    document.body.classList.add('q-printing-batch-questions');
    setTimeout(() => window.print(), 60);
  };

  /* ------------------------------------------------------------------------
     6-B. 관리자(문태양) 전용 타 유저 답변 수정 모달 및 카드 버튼 주입
     ------------------------------------------------------------------------ */
  const AdminModalState = {
    postId: '',
    member: '',
    dirty: false
  };

  function getPostById(postId) {
    const id = String(postId || '');
    return (window.AppState?.posts || []).find((p) => getPostId(p) === id) || null;
  }

  function showAdminModalStatus(message, level) {
    const el = document.getElementById('qAdminAnswerStatus');
    if (!el) return;
    el.textContent = message;
    el.className = `q-admin-status is-visible ${
      level === 'ok' ? 'is-ok' : level === 'err' ? 'is-err' : 'is-warn'
    }`;
  }

  function hideAdminModalStatus() {
    const el = document.getElementById('qAdminAnswerStatus');
    if (!el) return;
    el.textContent = '';
    el.className = 'q-admin-status';
  }

  function ensureAdminAnswerModal() {
    let backdrop = document.getElementById('qAdminAnswerBackdrop');
    if (backdrop) return backdrop;

    backdrop = document.createElement('div');
    backdrop.id = 'qAdminAnswerBackdrop';
    backdrop.className = 'q-pack-modal-backdrop q-pack-reset';
    backdrop.innerHTML = `
      <div class="q-pack-modal-card is-admin-wide" role="dialog" aria-modal="true" aria-label="관리자 답변 수정">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; padding-bottom:10px; border-bottom:2.5px solid #111827;">
          <strong style="font-size:1rem; font-weight:900;">관리자 답변 수정 <span style="font-size:0.78rem; color:#5b21b6;">(${ADMIN_MEMBER_NAME} 전용)</span></strong>
          <button type="button" class="q-pack-btn is-active-alt" id="qAdminModalCloseBtn">닫기</button>
        </div>
        <div id="qAdminAnswerQMeta" class="q-admin-qmeta"></div>
        <div id="qAdminAnswerMemberTabs" class="q-admin-member-tabs"></div>
        <div id="qAdminAnswerInfoBar" class="q-admin-info-bar"></div>
        <textarea id="qAdminAnswerTextarea" class="q-admin-textarea" placeholder="수정할 답변 내용을 입력하세요. (비우고 저장하면 미답변 상태로 처리됩니다)"></textarea>
        <div id="qAdminAnswerFilesNote" class="q-admin-files-note" style="display:none;"></div>
        <div class="q-admin-actions">
          <div style="display:flex; flex-wrap:wrap; gap:6px;">
            <button type="button" class="q-pack-btn is-danger-btn" id="qAdminModalClearBtn">답변 비우기</button>
            <button type="button" class="q-pack-btn" id="qAdminModalRestoreBtn" disabled>원본 복원</button>
          </div>
          <div style="display:flex; flex-wrap:wrap; gap:6px;">
            <button type="button" class="q-pack-btn" id="qAdminModalCancelBtn">취소</button>
            <button type="button" class="q-pack-btn is-active" id="qAdminModalSaveBtn">저장 (Ctrl+Enter)</button>
          </div>
        </div>
        <div id="qAdminAnswerStatus" class="q-admin-status"></div>
      </div>
    `;

    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) window.closeAdminAnswerEditor();
    });

    document.body.appendChild(backdrop);

    document.getElementById('qAdminModalCloseBtn').addEventListener('click', () => window.closeAdminAnswerEditor());
    document.getElementById('qAdminModalCancelBtn').addEventListener('click', () => window.closeAdminAnswerEditor());
    document.getElementById('qAdminModalClearBtn').addEventListener('click', () => {
      const ta = document.getElementById('qAdminAnswerTextarea');
      if (!ta) return;
      ta.value = '';
      AdminModalState.dirty = true;
      ta._updateFrogBackdrop?.();
      ta.focus({ preventScroll: true });
    });
    document.getElementById('qAdminModalRestoreBtn').addEventListener('click', () => restoreAdminAnswerOriginal());
    document.getElementById('qAdminModalSaveBtn').addEventListener('click', () => saveAdminAnswerEdit());

    const ta = document.getElementById('qAdminAnswerTextarea');
    ta.addEventListener('input', () => {
      AdminModalState.dirty = true;
    });
    ta.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        saveAdminAnswerEdit();
      }
    });

    return backdrop;
  }

  function renderAdminAnswerModalContents() {
    const post = getPostById(AdminModalState.postId);
    if (!post) return;
    const pid = getPostId(post);

    const members = getStudyMembers();
    if (!members.includes(AdminModalState.member)) {
      AdminModalState.member = members.find((m) => m !== ADMIN_MEMBER_NAME) || members[0] || '';
    }

    const typeInfo = classifyQuestionByTitle(post);
    const roundLabel = getQuestionRoundLabel(post);
    const metaEl = document.getElementById('qAdminAnswerQMeta');
    if (metaEl) {
      metaEl.innerHTML = `
        <div style="font-weight:900; color:#4c1d95;">[${escapeForRichText(typeInfo.label)}]${roundLabel ? ` · ${escapeForRichText(roundLabel)}` : ''}</div>
        <div style="font-weight:900; color:#111827; margin-top:2px;">Q. ${escapeForRichText(post.title || '(제목 없음)')}</div>
      `;
    }

    const effectiveParsed = typeof window.parseQuestionAnswersAndFeedback === 'function'
      ? window.parseQuestionAnswersAndFeedback(post)
      : { answersByMember: {} };

    const tabsEl = document.getElementById('qAdminAnswerMemberTabs');
    if (tabsEl) {
      tabsEl.innerHTML = '';
      members.forEach((m) => {
        const ans = getMemberAnswerEntry(effectiveParsed?.answersByMember, m);
        const ov = getAdminOverride(pid, m);
        const hasContent = Boolean(String(ans?.text || '').trim()) || (Array.isArray(ans?.files) && ans.files.length > 0);
        const isCurrent = m === AdminModalState.member;

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `q-pack-btn q-admin-member-tab ${isCurrent ? 'is-active-alt' : ''}`;

        const nameSpan = document.createElement('span');
        nameSpan.textContent = m === ADMIN_MEMBER_NAME ? `${m}(본인)` : m;
        btn.appendChild(nameSpan);

        const dot = document.createElement('span');
        if (ov) {
          dot.className = 'q-admin-tab-dot is-edited';
          dot.textContent = ov.syncedToServer ? '동기화' : '로컬수정';
        } else if (hasContent) {
          dot.className = 'q-admin-tab-dot is-done';
          dot.textContent = '완료';
        } else {
          dot.className = 'q-admin-tab-dot';
          dot.textContent = '미작성';
        }
        btn.appendChild(dot);

        btn.addEventListener('click', () => {
          if (m === AdminModalState.member) return;
          if (AdminModalState.dirty && !confirm('저장하지 않은 수정 내용이 있습니다. 다른 멤버로 이동하시겠습니까?')) {
            return;
          }
          AdminModalState.member = m;
          AdminModalState.dirty = false;
          hideAdminModalStatus();
          renderAdminAnswerModalContents();
        });

        tabsEl.appendChild(btn);
      });
    }

    const activeMember = AdminModalState.member;
    const effectiveAns = getMemberAnswerEntry(effectiveParsed?.answersByMember, activeMember);
    const ov = getAdminOverride(pid, activeMember);
    const foundComment = findExistingCommentRecord(post, activeMember, effectiveAns);
    const rawText = stripAnswerPrefix(
      ov ? String(ov.text ?? '') : String(effectiveAns?.text || '')
    );

    const sessionOriginalKey = `${pid}::${activeMember}`;
    const hasOriginal = Boolean(ov) || LastSessionOriginals.has(sessionOriginalKey);

    const infoBar = document.getElementById('qAdminAnswerInfoBar');
    if (infoBar) {
      const updatedLabel = ov?.updatedAt
        ? ` (${String(ov.updatedAt).slice(0, 16).replace('T', ' ')} · ${ov.updatedBy || ADMIN_MEMBER_NAME})`
        : '';
      const modeTag = foundComment.commentId ? '기존 댓글 수정' : '신규 답변 등록';
      const statusText = ov
        ? (ov.syncedToServer
            ? `관리자 수정본 서버 반영됨${updatedLabel}`
            : `로컬 관리자 수정본 적용 중${updatedLabel}`)
        : (rawText.trim() ? `원본 불러옴 (${modeTag})` : `미작성 (${modeTag})`);
      infoBar.innerHTML = `
        <span>대상 유저: <strong style="color:#4c1d95;">${escapeForRichText(activeMember)}</strong></span>
        <span>${escapeForRichText(statusText)}</span>
      `;
    }

    const ta = document.getElementById('qAdminAnswerTextarea');
    if (ta) {
      ta.value = rawText;
      AdminModalState.dirty = false;
      requestAnimationFrame(() => ta._updateFrogBackdrop?.());
    }

    const filesNote = document.getElementById('qAdminAnswerFilesNote');
    const files = Array.isArray(effectiveAns?.files) ? effectiveAns.files : [];
    if (filesNote) {
      if (files.length) {
        const names = files.map((f) => f?.name || f?.title || f?.filename || '첨부파일').join(', ');
        filesNote.style.display = 'block';
        filesNote.textContent = `첨부 파일(${files.length}개)은 그대로 유지됩니다: ${names}`;
      } else {
        filesNote.style.display = 'none';
        filesNote.textContent = '';
      }
    }

    const restoreBtn = document.getElementById('qAdminModalRestoreBtn');
    if (restoreBtn) {
      restoreBtn.disabled = !hasOriginal;
    }
  }

  window.openAdminAnswerEditor = function openAdminAnswerEditor(postId, targetMember) {
    if (!isAdminUser()) {
      alert(`관리자(${ADMIN_MEMBER_NAME}) 계정으로 로그인했을 때만 다른 유저의 답변을 수정할 수 있습니다.`);
      return;
    }
    const post = getPostById(postId);
    if (!post) {
      alert('해당 질문을 찾을 수 없습니다.');
      return;
    }

    const members = getStudyMembers();
    AdminModalState.postId = getPostId(post);
    AdminModalState.member = (targetMember && members.includes(targetMember))
      ? targetMember
      : (members.find((m) => m !== ADMIN_MEMBER_NAME) || members[0] || '');
    AdminModalState.dirty = false;

    const backdrop = ensureAdminAnswerModal();
    enhanceFrogLiveInputs();
    hideAdminModalStatus();
    renderAdminAnswerModalContents();
    backdrop.classList.add('is-open');

    requestAnimationFrame(() => {
      const ta = document.getElementById('qAdminAnswerTextarea');
      ta?._updateFrogBackdrop?.();
      ta?.focus({ preventScroll: true });
    });
  };

  window.closeAdminAnswerEditor = function closeAdminAnswerEditor() {
    if (AdminModalState.dirty && !confirm('저장하지 않은 수정 내용이 있습니다. 창을 닫으시겠습니까?')) {
      return;
    }
    AdminModalState.dirty = false;
    const backdrop = document.getElementById('qAdminAnswerBackdrop');
    if (backdrop) backdrop.classList.remove('is-open');
  };

  function rerenderAfterAdminAnswerChange(postId) {
    document.querySelectorAll('article.post-card[data-post-card-id]').forEach((card) => {
      if (String(card.dataset.postCardId || '') !== String(postId)) return;
      card.querySelectorAll('.q-member-answer-text').forEach((el) => {
        delete el.dataset.richDecorated;
        delete el.dataset.adminAppliedAt;
      });
      if (!AdminAnswerOverrides[String(postId)]) {
        card.querySelectorAll('.q-admin-edited-badge').forEach((b) => b.remove());
      }
    });

    if (typeof window.renderQuestionsOnly === 'function') {
      window.renderQuestionsOnly();
      if (!window.renderQuestionsOnly.__wrapped) enhanceQuestionCardsDom();
    } else {
      enhanceQuestionCardsDom();
    }
    if (typeof window.renderFeed === 'function') {
      window.renderFeed();
    }
  }

  async function saveAdminAnswerEdit() {
    if (!isAdminUser()) {
      showAdminModalStatus(`관리자(${ADMIN_MEMBER_NAME}) 권한이 확인되지 않아 저장할 수 없습니다.`, 'err');
      return;
    }
    const post = getPostById(AdminModalState.postId);
    const member = AdminModalState.member;
    const ta = document.getElementById('qAdminAnswerTextarea');
    const saveBtn = document.getElementById('qAdminModalSaveBtn');
    if (!post || !member || !ta) return;

    const pid = getPostId(post);
    const sessionOriginalKey = `${pid}::${member}`;
    const newText = stripAnswerPrefix(ta.value ?? '');
    const rawParsed = getRawParsedQuestion(post);
    const rawAns = getMemberAnswerEntry(rawParsed?.answersByMember, member);
    const foundComment = findExistingCommentRecord(post, member, rawAns);
    const existingOv = getAdminOverride(pid, member);

    const originalText = existingOv
      ? stripAnswerPrefix(existingOv.originalText ?? '')
      : LastSessionOriginals.has(sessionOriginalKey)
        ? LastSessionOriginals.get(sessionOriginalKey)
        : stripAnswerPrefix(rawAns?.text || '');
    const updatedAt = new Date().toISOString();

    if (!LastSessionOriginals.has(sessionOriginalKey)) {
      LastSessionOriginals.set(sessionOriginalKey, originalText);
    }

    const record = {
      text: newText,
      cleared: !newText.trim(),
      originalText,
      updatedAt,
      updatedBy: ADMIN_MEMBER_NAME,
      syncedToServer: false
    };

    const payload = {
      postId: pid,
      commentId: foundComment.commentId,
      post,
      member,
      text: newText,
      previousText: existingOv ? String(existingOv.text ?? '') : stripAnswerPrefix(rawAns?.text || ''),
      originalText,
      files: Array.isArray(rawAns?.files) ? rawAns.files : [],
      editor: ADMIN_MEMBER_NAME,
      updatedAt,
      adminOverride: true,
      mode: 'edit'
    };

    if (saveBtn) saveBtn.disabled = true;
    try {
      setAdminOverrideRecord(pid, member, record);
      applyAdminEditToPostMemory(post, member, newText, rawAns, updatedAt, '');

      const hookRes = await callHostAdminSaveHook(payload);
      if (hookRes.hooked && hookRes.persisted) {
        applyAdminEditToPostMemory(post, member, newText, rawAns, updatedAt, hookRes.commentId);
        // 서버 영구 반영 완료: 이후 해당 유저가 다른 기기에서 수정한 내용을 덮어쓰지 않도록 로컬 오버라이드 정리
        removeAdminOverrideRecord(pid, member);
        AdminModalState.dirty = false;
        renderAdminAnswerModalContents();
        rerenderAfterAdminAnswerChange(pid);

        if (typeof window.refreshAllData === 'function') {
          try {
            await Promise.resolve(window.refreshAllData(false));
          } catch (_) {}
          renderAdminAnswerModalContents();
        }

        showAdminModalStatus(
          `${member}님의 답변이 서버(${hookRes.hookName})에 저장되었습니다.`,
          'ok'
        );
      } else {
        AdminModalState.dirty = false;
        renderAdminAnswerModalContents();
        rerenderAfterAdminAnswerChange(pid);
        showAdminModalStatus(
          `${member}님의 답변이 화면과 브라우저(localStorage)에만 반영되었습니다. (ImyongHub 또는 GAS URL 미연결)`,
          'warn'
        );
      }
    } catch (err) {
      AdminModalState.dirty = false;
      renderAdminAnswerModalContents();
      rerenderAfterAdminAnswerChange(pid);
      showAdminModalStatus(
        `서버 저장 실패 — 현재 브라우저(로컬 수정본)에만 반영되었습니다: ${err?.message || err}`,
        'err'
      );
    } finally {
      if (saveBtn) saveBtn.disabled = false;
    }
  }

  async function restoreAdminAnswerOriginal() {
    if (!isAdminUser()) return;
    const post = getPostById(AdminModalState.postId);
    const member = AdminModalState.member;
    if (!post || !member) return;

    const pid = getPostId(post);
    const sessionOriginalKey = `${pid}::${member}`;
    const ov = getAdminOverride(pid, member);
    if (!ov && !LastSessionOriginals.has(sessionOriginalKey)) return;

    if (!confirm(`${member}님의 답변을 관리자 수정 이전 원본으로 복원하시겠습니까?`)) return;

    const rawParsed = getRawParsedQuestion(post);
    const rawAns = getMemberAnswerEntry(rawParsed?.answersByMember, member);
    const foundComment = findExistingCommentRecord(post, member, rawAns);
    const restoreText = stripAnswerPrefix(
      ov ? (ov.originalText ?? '') : LastSessionOriginals.get(sessionOriginalKey)
    );
    const updatedAt = new Date().toISOString();

    const wasLocalOnly = Boolean(ov && !ov.syncedToServer);
    removeAdminOverrideRecord(pid, member);
    applyAdminEditToPostMemory(post, member, restoreText, rawAns, updatedAt, '');

    let serverRestoreError = '';
    if (!wasLocalOnly || foundComment.commentId) {
      try {
        await callHostAdminSaveHook({
          postId: pid,
          commentId: foundComment.commentId,
          post,
          member,
          text: restoreText,
          previousText: String(ov?.text ?? rawAns?.text ?? ''),
          originalText: restoreText,
          files: Array.isArray(rawAns?.files) ? rawAns.files : [],
          editor: ADMIN_MEMBER_NAME,
          updatedAt,
          adminOverride: true,
          mode: 'restore'
        });
      } catch (err) {
        serverRestoreError = err?.message || String(err);
      }
    }

    LastSessionOriginals.delete(sessionOriginalKey);
    AdminModalState.dirty = false;
    renderAdminAnswerModalContents();
    rerenderAfterAdminAnswerChange(pid);

    if (serverRestoreError) {
      showAdminModalStatus(
        `로컬은 복원되었으나 서버 원본 복원 요청에 실패했습니다: ${serverRestoreError}`,
        'err'
      );
    } else {
      if (!wasLocalOnly && typeof window.refreshAllData === 'function') {
        try {
          await Promise.resolve(window.refreshAllData(false));
        } catch (_) {}
      }
      showAdminModalStatus(`${member}님의 답변이 수정 이전 원본으로 복원되었습니다.`, 'ok');
    }
  }

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const adminModal = document.getElementById('qAdminAnswerBackdrop');
    if (adminModal?.classList.contains('is-open')) {
      window.closeAdminAnswerEditor();
    }
  });

  function findMemberBlockInCard(card, member) {
    const target = String(member || '').trim();
    if (!target) return null;

    const esc = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(target) : target.replace(/"/g, '\\"');
    const byAttr = card.querySelector(`[data-member="${esc}"]`);
    if (byAttr) return byAttr;

    const candidates = card.querySelectorAll(
      '.q-member-block, .q-member-answer, .answer-item, .member-answer-card, .q-answer-item, .q-answer-card'
    );
    for (const block of candidates) {
      const headerEl = block.querySelector(
        '.q-member-name, .answer-author, .member-name, .q-member-header, .answer-header, summary, strong, h4, h5'
      );
      const headerText = String(headerEl?.textContent || '').trim();
      if (headerText && (headerText === target || headerText.includes(target))) {
        return block;
      }
    }
    return null;
  }

  function applyAdminOverrideDomPatch(card, postId) {
    const postOverrides = AdminAnswerOverrides[String(postId || '')];
    if (!postOverrides || typeof postOverrides !== 'object') {
      card.querySelectorAll('.q-admin-edited-badge').forEach((b) => b.remove());
      return;
    }

    Object.entries(postOverrides).forEach(([member, ov]) => {
      if (!ov) return;
      const block = findMemberBlockInCard(card, member);
      if (!block) return;

      const textEl = block.querySelector('.q-member-answer-text') ||
        (block.classList.contains('q-member-answer-text') ? block : null);
      if (textEl && textEl.dataset.adminAppliedAt !== String(ov.updatedAt || '')) {
        const nextText = stripAnswerPrefix(ov.text ?? '');
        if (!nextText.trim()) {
          textEl.innerHTML = '<span class="q-admin-cleared-text">(관리자에 의해 답변이 비워졌습니다)</span>';
        } else {
          textEl.innerHTML = decorateStudyRichText(nextText);
        }
        textEl.dataset.adminAppliedAt = String(ov.updatedAt || '');
        textEl.dataset.richDecorated = '1';
      }

      const headerHost = block.querySelector(
        '.q-member-header, .answer-header, .q-member-name, .answer-author, .member-name, summary'
      );
      if (headerHost && !headerHost.querySelector(`.q-admin-edited-badge[data-member-badge="${member}"]`)) {
        const badge = document.createElement('span');
        badge.className = 'q-admin-edited-badge';
        badge.dataset.memberBadge = member;
        badge.textContent = ov.syncedToServer ? '관리자 수정됨' : '로컬 수정됨';
        headerHost.appendChild(badge);
      }
    });
  }

  function syncAdminControlsOnCard(card, postId) {
    const adminActive = isAdminUser();

    if (!adminActive) {
      card.querySelectorAll('.js-admin-edit-btn, .js-admin-card-btn').forEach((el) => el.remove());
      return;
    }

    // 1) 질문 카드 상단 버튼 (미작성 멤버 답변도 수정/추가 가능)
    const topActions = card.querySelector('.post-top .row-actions:last-child') || card.querySelector('.post-top');
    if (topActions && !card.querySelector('.js-admin-card-btn')) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'q-pack-btn is-admin-btn js-admin-card-btn';
      btn.textContent = '답변 관리(수정)';
      btn.addEventListener('click', () => window.openAdminAnswerEditor(postId, ''));
      topActions.appendChild(btn);
    }

    // 2) 각 타 유저 답변 블록 내부에 인라인 '관리자 수정' 버튼 추가
    const members = getStudyMembers();
    members.forEach((member) => {
      if (member === ADMIN_MEMBER_NAME) return;
      const block = findMemberBlockInCard(card, member);
      if (!block) return;

      const existingBtn = block.querySelector(`.js-admin-edit-btn[data-edit-member="${member}"]`);
      if (existingBtn) return;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'q-pack-btn is-admin-btn is-inline-sm js-admin-edit-btn';
      btn.dataset.editMember = member;
      btn.textContent = '관리자 수정';
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        window.openAdminAnswerEditor(postId, member);
      });

      const headerHost = block.querySelector(
        '.q-member-header, .answer-header, .q-member-name, .answer-author, .member-name, summary'
      );
      if (headerHost) {
        headerHost.appendChild(btn);
      } else {
        block.prepend(btn);
      }
    });
  }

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
    if (!listEl) {
      updateBatchPrintButtons();
      return;
    }

    ensureQuestionToolbar(listEl, allQuestions);

    listEl.querySelectorAll('article.post-card[data-post-card-id]').forEach((card) => {
      const postId = String(card.dataset.postCardId || '');
      const post = allQuestions.find((p) => getPostId(p) === postId);
      if (!post) return;

      const typeInfo = classifyQuestionByTitle(post);

      const titleEl = card.querySelector('.post-title');
      if (titleEl && !titleEl.querySelector('.q-type-badge')) {
        const badge = document.createElement('span');
        badge.className = 'q-type-badge';
        badge.textContent = typeInfo.label;
        titleEl.prepend(badge);
      }

      // 각 문제 카드 상단에는 '인쇄 선택' 체크박스 배치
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

      // 관리자(문태양) 수정 오버라이드 반영 + 수정 버튼 동기화
      applyAdminOverrideDomPatch(card, postId);
      syncAdminControlsOnCard(card, postId);
    });

    applyQuestionFiltersOnly();
    updateBatchPrintButtons();
    updateStickyPrintBarVisibility();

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

  /* ------------------------------------------------------------------------
     8. 호스트 함수 래핑 (지연 로딩 포함)
     ------------------------------------------------------------------------ */
  function tryWrapHostFunctions() {
    const origParse = window.parseQuestionAnswersAndFeedback;
    if (typeof origParse === 'function' && !origParse.__adminWrapped) {
      const wrappedParse = function wrappedParseQuestionAnswersAndFeedback(post, ...rest) {
        const parsed = origParse.call(this, post, ...rest);
        if (!post || !parsed) return parsed;

        const pid = getPostId(post);
        const postOverrides = AdminAnswerOverrides[pid];
        if (!postOverrides || typeof postOverrides !== 'object') return parsed;

        const nextAnswers = { ...(parsed.answersByMember || {}) };
        Object.entries(postOverrides).forEach(([member, ov]) => {
          if (!ov) return;
          const prev = getMemberAnswerEntry(nextAnswers, member) || {};
          nextAnswers[member] = {
            ...prev,
            text: stripAnswerPrefix(ov.text ?? ''),
            files: Array.isArray(prev.files) ? prev.files : [],
            adminEdited: true,
            adminEditedBy: ov.updatedBy || ADMIN_MEMBER_NAME,
            adminEditedAt: ov.updatedAt || ''
          };
        });

        return {
          ...parsed,
          answersByMember: nextAnswers
        };
      };
      wrappedParse.__adminWrapped = true;
      wrappedParse.__orig = origParse;
      window.parseQuestionAnswersAndFeedback = wrappedParse;
    }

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

    return Boolean(
      window.parseQuestionAnswersAndFeedback?.__adminWrapped &&
      window.renderQuestionsOnly?.__wrapped &&
      window.renderFeed?.__wrapped
    );
  }

  function installHooks() {
    injectFeatureStyles();
    applyGlobalFontPack(FeatureState.fontId);
    applyDisplayScales();
    syncMemberFilterToCurrentUser();

    let allWrapped = tryWrapHostFunctions();
    requestAnimationFrame(enhanceQuestionCardsDom);

    if (!allWrapped) {
      let retries = 0;
      const timer = setInterval(() => {
        retries += 1;
        allWrapped = tryWrapHostFunctions();
        enhanceQuestionCardsDom();
        if (allWrapped || retries >= 6) {
          clearInterval(timer);
        }
      }, 350);
    }

    window.addEventListener('load', () => {
      tryWrapHostFunctions();
      enhanceQuestionCardsDom();
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', installHooks);
  } else {
    installHooks();
  }
})();
