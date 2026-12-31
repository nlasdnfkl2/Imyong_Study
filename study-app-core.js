/* ==========================================================================
   study-app-core.js
- 전역 상태 관리, 세션 검증, GAS API 통신, 날짜/회차 유틸
- 공용 중첩 안전 로딩 오버레이 (window.__screenLoadingCount / withScreenLoading)
- 스터디 일정(단일·반복) 전역 날짜·시간순 회차 자동 계산 (이전 일정 추가/삭제 시 자동 갱신)
- 피드 게시물 회차 중복 등록 방지
- 스터디 캘린더 렌더링, 일정 저장/삭제, 인라인 스터디 1 : 질문 N 연결 관리 (질문당 최대 1개 일정)
- 질문 상태 분류 (답할 질문 / 예정된 질문 / 지난 질문)
- 답변 입력 textarea 자동 확장 (마지막 줄 + 여백 1줄 + 여유분, 스크롤 점프 차단)
- 개인 메모 수정 기능 & 우측 메모 동행 미니 타이머
- 세로로 긴 화면에서 스크롤 시 상단 기능 바 클래스 전환 (리플로우 없음)
- 초기 로딩 가속(캐시 선반영, 세션 검증 병렬화, 통합 부트스트랩 + 폴백)
- 자동 백그라운드 새로고침 & 우하단 상태 토스트 (변경점 없을 때 재렌더링 생략)
- 네오브루탈리즘 스타일 통일 (노랑 #ffe666 + 검정 #111111 + 흰색 #ffffff/#fffdf8 / 경고·삭제·오류만 빨강 #ff5252/#ffe5e5)
   ========================================================================== */

const STUDY_MEMBERS = ['양승민', '박은정', '이인혜', '문태양', '이윤주'];
const MEMBER_SLOTS = ['양승민', '박은정', '이인혜', '문태양', '이윤주', '공통'];
const WEEKDAY_LABELS = ['일', '월', '화', '수', '목', '금', '토'];

const AppState = {
  session: null,
  posts: [],
  schedules: [],
  selectedDate: '',
  calYear: 2026,
  calMonth: 11, // 0-based (11 = 12월)
  editingScheduleId: null,
  linkingSchedule: null, // { scheduleId, occurrenceDate, roundLabel }
  editingPostId: null,
  editingMemoState: {
    kind: null, // 'memo' | 'temp' | null
    idOrIndex: null
  },
  activeView: 'feed',
  feedCategory: 'ALL',
  feedOnlyCategory: 'ALL',
  feedbackTab: 'received',
  unansweredMode: 'mine',
  memos: [],
  tempMemos: [],
  stagedPostFiles: [],
  memberSplitFiles: {
    '양승민': [],
    '박은정': [],
    '이인혜': [],
    '문태양': [],
    '이윤주': [],
    '공통': []
  },
  commentStagedFiles: {}, // postId -> File[]
  qAnswerStagedFiles: {}, // questionPostId -> File[]
  questionAnswerStagedFiles: {}, // `${postId}::${memberName}` -> [{ file, customName, slot }]
  modalState: {
    postId: '',
    memberName: '문태양',
    fontSize: 'lg',
    sideTab: 'all',
    questionCollapsed: false
  },
  ocrState: {
    target: 'post', // 'post' | 'comment' | 'q_answer'
    targetPostId: '',
    targetMember: '',
    imageSrc: '',
    lastText: '',
    running: false
  },
  recState: {
    targetType: 'post', // 'post' | 'comment' | 'q_answer'
    targetPostId: '',
    targetMember: '',
    mediaRecorder: null,
    audioStream: null,
    audioCtx: null,
    analyser: null,
    rafId: null,
    timerId: null,
    chunks: [],
    elapsedSec: 0,
    paused: false,
    recordedBlob: null,
    recordedMime: 'audio/webm'
  },
  clockState: {
    mode: 'timer', // 'timer' | 'stopwatch'
    running: false,
    remainingSec: 150, // 2분 30초
    elapsedSec: 0,
    lastTickMs: 0,
    intervalId: null,
    laps: []
  }
};

window.AppState = AppState;

/* ==========================================================================
   공용 중첩 안전 블러 로딩 오버레이 (core / feed / questions-media 공유)
   ========================================================================== */

if (typeof window.__screenLoadingCount !== 'number') {
  window.__screenLoadingCount = 0;
}

function ensureSharedLoadingOverlayDom() {
  if (!document.getElementById('qSavingOverlayStyle')) {
    const style = document.createElement('style');
    style.id = 'qSavingOverlayStyle';
    style.textContent = `
      #qSaveLoadingOverlay {
        position: fixed;
        inset: 0;
        z-index: 99999;
        display: none;
        align-items: center;
        justify-content: center;
        background: rgba(255, 253, 248, 0.72);
        backdrop-filter: blur(2px);
        -webkit-backdrop-filter: blur(2px);
        cursor: wait;
      }

      body.theme-dark #qSaveLoadingOverlay {
        background: rgba(10, 12, 16, 0.72);
      }
      body.theme-dark #qSaveLoadingOverlay .q-saving-card,
      body.theme-dark .inline-linker-panel,
      body.theme-dark #floatingMiniTimerWidget {
        background: #1f242c !important;
        color: #f3f4f6 !important;
        border-color: #ffe666 !important;
      }
      body.theme-dark .inline-linker-panel label,
      body.theme-dark .inline-linker-panel button {
        background: #161a20 !important;
        color: #f3f4f6 !important;
        border-color: #6b7280 !important;
      }

      #qSaveLoadingOverlay.is-active {
        display: flex;
      }
      .q-save-spinner-box {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 12px;
        padding: 20px 28px;
        background: #ffffff;
        border: 2.5px solid #111111;
        box-shadow: 5px 5px 0 #111111;
        border-radius: 0;
        color: #111111;
        font-weight: 800;
        font-size: 0.92rem;
      }
      .q-save-spinner {
        width: 32px;
        height: 32px;
        border: 4px solid #ffe666;
        border-top-color: #111111;
        border-radius: 50%;
        animation: qSpin 0.8s linear infinite;
      }
      @keyframes qSpin {
        to { transform: rotate(360deg); }
      }
      @media (prefers-reduced-motion: reduce) {
        .q-save-spinner {
          animation: none;
          border-style: dashed;
        }
      }
    `;
    document.head.appendChild(style);
  }
  let overlay = document.getElementById('qSaveLoadingOverlay');
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.id = 'qSaveLoadingOverlay';
    overlay.setAttribute('role', 'status');
    overlay.setAttribute('aria-live', 'polite');
    overlay.innerHTML = `
      <div class="q-save-spinner-box">
        <div class="q-save-spinner"></div>
        <span id="qSaveLoadingText">처리 중...</span>
      </div>
    `;
    document.body.appendChild(overlay);
  }
  return overlay;
}

if (typeof window.updateScreenLoadingText !== 'function') {
  window.updateScreenLoadingText = function updateScreenLoadingText(labelText = '처리 중...') {
    ensureSharedLoadingOverlayDom();
    const textEl = document.getElementById('qSaveLoadingText');
    if (textEl) textEl.textContent = String(labelText || '처리 중...');
  };
}

if (typeof window.setSaveScreenBlurLoading !== 'function') {
  window.setSaveScreenBlurLoading = function setSaveScreenBlurLoading(isLoading, labelText = '처리 중...', force = false) {
    const overlay = ensureSharedLoadingOverlayDom();
    const curCount = Number(window.__screenLoadingCount || 0);
    if (isLoading) {
      window.__screenLoadingCount = curCount + 1;
      const textEl = document.getElementById('qSaveLoadingText');
      if (textEl) textEl.textContent = String(labelText || '처리 중...');
      overlay.classList.add('is-active');
    } else {
      const nextCount = force ? 0 : Math.max(0, curCount - 1);
      window.__screenLoadingCount = nextCount;
      if (nextCount === 0) {
        overlay.classList.remove('is-active');
      }
    }
  };
}

if (typeof window.withScreenLoading !== 'function') {
  window.withScreenLoading = async function withScreenLoading(labelText, asyncFn) {
    window.setSaveScreenBlurLoading(true, labelText);
    try {
      return await asyncFn();
    } finally {
      window.setSaveScreenBlurLoading(false);
    }
  };
}

let loadingOverlayRefCount = 0;
let isRedirectingToLogin = false;

const AUTH_EXPIRED_CODE_RE = /^(UNAUTHORIZED|UNAUTHENTICATED|SESSION_EXPIRED|INVALID_SESSION|EXPIRED_SESSION|TOKEN_EXPIRED|INVALID_TOKEN|EXPIRED_TOKEN|INVALID_AUTH|TOKEN_REQUIRED|SESSION_REQUIRED|NEED_LOGIN|AUTH_REQUIRED)$/i;
const AUTH_EXPIRED_MSG_RE = /(세션.{0,12}(만료|종료|없|유효|오류|불일치)|토큰.{0,12}(만료|종료|없|유효|오류|불일치)|(유효하지\s*않은|만료된|잘못된)\s*(세션|토큰|인증)|인증.{0,8}(만료|필요)|로그인.{0,6}만료|로그인.{0,3}필요|다시\s*로그인|session\s*(expired|invalid|missing|not\s*found)|token\s*(expired|invalid|missing|not\s*found)|unauthorized|unauthenticated)/i;

function isAnyRedirectingToLogin() {
  return isRedirectingToLogin || Boolean(window.ImyongHub?.isRedirecting?.());
}

function isLoginPage() {
  const page = (window.location.pathname || '').split('/').pop() || 'index.html';
  return page === 'index.html' || page === '';
}

function isAuthExpiredResponse(target) {
  if (typeof window.ImyongHub?.isAuthExpiredResponse === 'function') {
    return window.ImyongHub.isAuthExpiredResponse(target);
  }
  if (!target) return false;
  if (typeof target === 'string') {
    return AUTH_EXPIRED_MSG_RE.test(target);
  }
  if (
    target.expired === true ||
    target.needLogin === true ||
    target.authError === true ||
    target.valid === false
  ) {
    return true;
  }
  const httpStatus = Number(target.httpStatus ?? target.status ?? target.statusCode ?? 0);
  if (httpStatus === 401) {
    return true;
  }
  const code = String(target.code ?? target.errorCode ?? '').trim();
  if (code && AUTH_EXPIRED_CODE_RE.test(code)) {
    return true;
  }
  const msg = String(target.error ?? target.message ?? '').trim();
  return msg ? AUTH_EXPIRED_MSG_RE.test(msg) : false;
}

function forceRedirectToLogin() {
  if (isAnyRedirectingToLogin()) return;

  AppState.session = null;
  const hub = window.ImyongHub;
  if (typeof hub?.forceRedirectToLogin === 'function') {
    hub.forceRedirectToLogin();
    if (hub.isRedirecting?.() || !isLoginPage()) {
      isRedirectingToLogin = true;
    }
    return;
  }

  try {
    if (typeof hub?.clearSession === 'function') {
      hub.clearSession();
    } else if (typeof hub?.removeSession === 'function') {
      hub.removeSession();
    } else {
      localStorage.removeItem('libteacher_study_session_v2');
    }
  } catch (_) {}

  if (isLoginPage()) {
    return;
  }
  isRedirectingToLogin = true;
  window.location.replace('index.html?needLogin=1');
}

window.forceRedirectToLogin = forceRedirectToLogin;

function readJsonStorage(key, fallback = null) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (_) {
    return fallback;
  }
}

function writeJsonStorage(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (_) {}
}

function getGasEndpoint() {
  const hub = window.ImyongHub;
  if (hub && hub.apiUrl) return String(hub.apiUrl).trim();
  if (window.GAS_WEB_APP_URL) return String(window.GAS_WEB_APP_URL).trim();
  return '';
}

function getTodayKstDateStr() {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Seoul',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).formatToParts(new Date());
    const y = parts.find(p => p.type === 'year')?.value || '2026';
    const m = parts.find(p => p.type === 'month')?.value || '01';
    const d = parts.find(p => p.type === 'day')?.value || '01';
    return `${y}-${m}-${d}`;
  } catch (_) {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  }
}

function normalizeIso10(val) {
  const s = String(val || '').trim();
  const m = s.match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : '';
}

function parseIsoDateLocal(dateStr) {
  const m = String(dateStr || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(y, mo - 1, d, 12, 0, 0);
  if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) {
    return null;
  }
  return dt;
}

function formatDateIso(dateObj) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDaysIso(dateStr, deltaDays) {
  const dt = parseIsoDateLocal(dateStr);
  if (!dt) return '';
  dt.setDate(dt.getDate() + Number(deltaDays || 0));
  return formatDateIso(dt);
}

function compareIsoDate(a, b) {
  const sa = String(a || '').slice(0, 10);
  const sb = String(b || '').slice(0, 10);
  if (!sa && !sb) return 0;
  if (!sa) return 1;
  if (!sb) return -1;
  return sa.localeCompare(sb);
}

function normalizeTimeSortKey(timeStr) {
  const s = String(timeStr || '').trim();
  const m = s.match(/^(\d{1,2}):(\d{2})/);
  if (!m) return '99:99';
  const hh = String(Math.min(23, Math.max(0, Number(m[1])))).padStart(2, '0');
  const mm = String(Math.min(59, Math.max(0, Number(m[2])))).padStart(2, '0');
  return `${hh}:${mm}`;
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatFileSize(bytes) {
  const n = Number(bytes || 0);
  if (!n || n <= 0) return '0B';
  if (n < 1024) return `${n}B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)}KB`;
  return `${(n / (1024 * 1024)).toFixed(1)}MB`;
}

function setLoadingOverlay(show, labelText) {
  const overlay = document.getElementById('pageLoadingOverlay');
  const textEl = document.getElementById('pageLoadingText');
  if (!overlay) return;

  if (show) {
    loadingOverlayRefCount += 1;
    if (textEl && labelText && loadingOverlayRefCount === 1) {
      textEl.textContent = labelText;
    }
    overlay.classList.remove('is-hidden');
  } else {
    loadingOverlayRefCount = Math.max(0, loadingOverlayRefCount - 1);
    if (loadingOverlayRefCount === 0) {
      overlay.classList.add('is-hidden');
    }
  }
}

window.setLoadingOverlay = setLoadingOverlay;

/* ==========================================================================
   질문 답변 첨부 파일 병합 헬퍼 (외부 질문 모듈과도 호환)
   ========================================================================== */

function findMemberAnswerCommentForMerge(postId, memberName) {
  const post = (AppState.posts || []).find(p => String(p.id) === String(postId));
  if (!post || !Array.isArray(post.comments)) return null;
  const targetMember = String(memberName || '').trim();
  for (let i = post.comments.length - 1; i >= 0; i--) {
    const c = post.comments[i];
    if (!c) continue;
    const cMember = String(c.memberName || '').trim();
    const rawText = String(c.text || '').trim();
    const m = rawText.match(/^(?:\[답변:([^\]]+)\]\s*|\[\[Q_ANS::([^\]]+)\]\]\s*)/);
    const parsedMember = m ? String(m[1] || m[2] || '').trim() : '';
    if ((targetMember && cMember === targetMember) || (targetMember && parsedMember === targetMember)) {
      return c;
    }
  }
  return null;
}

function dedupeFileList(files) {
  const seen = new Set();
  const result = [];
  (Array.isArray(files) ? files : []).forEach(f => {
    if (!f) return;
    const key = String(f.resourceId || f.fileId || f.id || `${f.name || ''}_${f.size || 0}`);
    if (seen.has(key)) return;
    seen.add(key);
    result.push(f);
  });
  return result;
}

function mergePendingQuestionAnswerFiles(action, payload) {
  const pending = window.__pendingQuestionAnswerAttach;
  if (!pending || pending.merged || !Array.isArray(pending.files) || !pending.files.length) {
    return payload;
  }
  if (action !== 'addComment' && action !== 'updateComment') {
    return payload;
  }
  if (String(payload?.postId || '') !== String(pending.postId || '')) {
    return payload;
  }

  const existingPayloadFiles = Array.isArray(payload?.files) ? payload.files : [];
  let baseExisting = [];
  if (action === 'updateComment') {
    const existingCmt = findMemberAnswerCommentForMerge(pending.postId, pending.memberName);
    if (existingCmt && Array.isArray(existingCmt.files)) {
      baseExisting = existingCmt.files;
    }
  }

  const merged = dedupeFileList([].concat(baseExisting, existingPayloadFiles, pending.files));
  pending.merged = true;
  return Object.assign({}, payload, { files: merged });
}

window.findMemberAnswerCommentForMerge = findMemberAnswerCommentForMerge;
window.dedupeFileList = dedupeFileList;
window.mergePendingQuestionAnswerFiles = mergePendingQuestionAnswerFiles;

async function callStudyApi(action, extraPayload = {}) {
  if (isAnyRedirectingToLogin()) {
    return new Promise(() => {});
  }

  const mergedPayload = mergePendingQuestionAnswerFiles(action, extraPayload);

  const hub = window.ImyongHub;
  const token = mergedPayload?.token || AppState.session?.token || hub?.getSession?.()?.token || '';
  if (!token) {
    forceRedirectToLogin();
    return new Promise(() => {});
  }

  if (hub && typeof hub.callGasApi === 'function') {
    let data;
    try {
      data = await hub.callGasApi(action, mergedPayload, 'POST', {
        fallbackToGetOnError: true,
        silent: action === 'verifySession'
      });
    } catch (err) {
      if (isAnyRedirectingToLogin() || isAuthExpiredResponse(err)) {
        forceRedirectToLogin();
        return new Promise(() => {});
      }
      throw err;
    }

    if (isAnyRedirectingToLogin()) {
      return new Promise(() => {});
    }

    if (!data || data.ok === false || data.valid === false) {
      if (
        (action === 'verifySession' && !data?.networkError && !data?.parseError) ||
        isAuthExpiredResponse(data)
      ) {
        forceRedirectToLogin();
        return new Promise(() => {});
      }
      throw new Error(data?.error || `${action} 처리 중 오류가 발생했습니다.`);
    }
    return data;
  }

  const url = getGasEndpoint();
  if (!url) {
    throw new Error('GAS 웹 앱 URL이 설정되지 않았습니다. common.js를 확인해 주세요.');
  }

  const body = Object.assign({ action, token }, mergedPayload);

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(body),
    redirect: 'follow'
  });

  if (res.status === 401) {
    forceRedirectToLogin();
    return new Promise(() => {});
  }

  if (!res.ok) {
    throw new Error(`서버 응답 오류 (HTTP ${res.status})`);
  }

  const rawText = await res.text();
  let data = null;
  try {
    data = rawText ? JSON.parse(rawText) : null;
  } catch (_) {
    throw new Error(`서버 응답을 해석할 수 없습니다. (${action})`);
  }

  if (!data || data.ok === false || data.valid === false) {
    if (action === 'verifySession' || isAuthExpiredResponse(data)) {
      forceRedirectToLogin();
      return new Promise(() => {});
    }
    throw new Error(data?.error || `${action} 처리 중 오류가 발생했습니다.`);
  }
  return data;
}

window.callStudyApi = callStudyApi;

/* ==========================================================================
   답변 작성 TEXTAREA 자동 높이 확장 (마지막 줄 + 여백 1줄 + 여유분, 스크롤 점프 차단)
   ========================================================================== */

let answerTextareaObserver = null;
let isExpandingTextareas = false;
let expandTextareaRafId = 0;
let lastExpandWinWidth = window.innerWidth;

function runWithTextareaObserverPaused(fn) {
  if (isExpandingTextareas) return;
  isExpandingTextareas = true;
  try {
    fn();
  } finally {
    answerTextareaObserver?.takeRecords();
    isExpandingTextareas = false;
  }
}

function isAnswerTextarea(el) {
  if (!el || el.tagName !== 'TEXTAREA') return false;
  if (el.dataset.noAutoExpand === '1') return false;
  const meta = [
    el.id || '',
    el.name || '',
    el.className || '',
    el.getAttribute('placeholder') || '',
    el.getAttribute('aria-label') || ''
  ].join(' ').toLowerCase();

  return (
    meta.includes('answer') ||
    meta.includes('reply') ||
    meta.includes('답변') ||
    meta.includes('q_answer') ||
    meta.includes('qanswer')
  );
}

function applyAutoExpandToElement(el) {
  if (!isAnswerTextarea(el) || !el.isConnected) return;
  const computed = window.getComputedStyle(el);
  if (el.offsetParent === null && computed.position !== 'fixed') return;

  const curValue = String(el.value ?? '');
  const curWidth = Math.round(el.getBoundingClientRect().width);
  if (
    el.dataset.lastExpandedValue === curValue &&
    Number(el.dataset.lastExpandedWidth || 0) === curWidth &&
    el.style.height
  ) {
    return;
  }

  const scrollParent = el.closest('.q-modal-body-grid, .modal-card');
  const prevParentTop = scrollParent ? scrollParent.scrollTop : 0;
  const prevWinX = window.scrollX || window.pageXOffset || 0;
  const prevWinY = window.scrollY || window.pageYOffset || 0;

  const fontSize = parseFloat(computed.fontSize) || 15;
  const parsedLineHeight = parseFloat(computed.lineHeight);
  const lineHeight = Number.isFinite(parsedLineHeight) ? parsedLineHeight : fontSize * 1.45;
  const paddingTop = parseFloat(computed.paddingTop) || 0;
  const paddingBottom = parseFloat(computed.paddingBottom) || 0;
  const borderTop = parseFloat(computed.borderTopWidth) || 0;
  const borderBottom = parseFloat(computed.borderBottomWidth) || 0;
  const isBorderBox = computed.boxSizing === 'border-box';

  const minRows = Math.max(2, Number(el.dataset.minRows || el.rows || 3));
  const minHeight = isBorderBox
    ? Math.round(minRows * lineHeight + paddingTop + paddingBottom + borderTop + borderBottom)
    : Math.round(minRows * lineHeight);
  const extraBuffer = Math.round(lineHeight * 1.35);

  const prevHeight = el.style.height;
  const prevNumeric = parseFloat(prevHeight) || 0;

  el.style.height = 'auto';
  const measuredContent = isBorderBox
    ? (el.scrollHeight + borderTop + borderBottom)
    : Math.max(0, el.scrollHeight - paddingTop - paddingBottom);
  const targetHeight = Math.max(minHeight, Math.ceil(measuredContent + extraBuffer));

  if (!prevHeight || Math.abs(targetHeight - prevNumeric) > 1) {
    el.style.height = `${targetHeight}px`;
  } else {
    el.style.height = prevHeight;
  }
  if (el.style.overflowY !== 'hidden') {
    el.style.overflowY = 'hidden';
  }

  el.dataset.lastExpandedValue = curValue;
  el.dataset.lastExpandedWidth = String(curWidth);

  if (scrollParent && Math.abs(scrollParent.scrollTop - prevParentTop) > 1) {
    scrollParent.scrollTop = prevParentTop;
  }
  if (Math.abs((window.scrollY || window.pageYOffset || 0) - prevWinY) > 1) {
    window.scrollTo({ left: prevWinX, top: prevWinY, behavior: 'auto' });
  }
}

function autoExpandTextarea(el) {
  if (!isAnswerTextarea(el)) return;
  if (isExpandingTextareas) {
    applyAutoExpandToElement(el);
    return;
  }
  runWithTextareaObserverPaused(() => {
    applyAutoExpandToElement(el);
  });
}

function expandAllAnswerTextareas() {
  runWithTextareaObserverPaused(() => {
    document.querySelectorAll('textarea').forEach(ta => {
      if (isAnswerTextarea(ta)) {
        applyAutoExpandToElement(ta);
      }
    });
  });
}

function scheduleExpandAllAnswerTextareas() {
  if (expandTextareaRafId) return;
  expandTextareaRafId = requestAnimationFrame(() => {
    expandTextareaRafId = 0;
    expandAllAnswerTextareas();
  });
}

function initAutoExpandTextareas() {
  expandAllAnswerTextareas();

  ['input', 'change', 'focusin'].forEach(evtName => {
    document.addEventListener(evtName, event => {
      const target = event.target;
      if (target && target.tagName === 'TEXTAREA' && isAnswerTextarea(target)) {
        autoExpandTextarea(target);
      }
    }, true);
  });

  if (answerTextareaObserver) {
    answerTextareaObserver.disconnect();
  }

  answerTextareaObserver = new MutationObserver(mutations => {
    if (isExpandingTextareas) return;
    let hasNewTextarea = false;
    for (const m of mutations) {
      if (m.type !== 'childList' || !m.addedNodes.length) continue;
      for (const node of m.addedNodes) {
        if (node.nodeType !== 1) continue;
        if (node.tagName === 'TEXTAREA' || node.querySelector?.('textarea')) {
          hasNewTextarea = true;
          break;
        }
      }
      if (hasNewTextarea) break;
    }
    if (hasNewTextarea) {
      scheduleExpandAllAnswerTextareas();
    }
  });

  answerTextareaObserver.observe(document.body, {
    childList: true,
    subtree: true
  });

  window.addEventListener('resize', () => {
    if (window.innerWidth === lastExpandWinWidth) return;
    lastExpandWinWidth = window.innerWidth;
    scheduleExpandAllAnswerTextareas();
  }, { passive: true });
}

window.autoExpandTextarea = autoExpandTextarea;
window.expandAllAnswerTextareas = expandAllAnswerTextareas;

/* ==========================================================================
   세션 확인 및 비밀번호 변경 모달
   ========================================================================== */

async function verifySessionInBackground(cachedSession) {
  const hub = window.ImyongHub;
  const token = cachedSession?.token || hub?.getSession?.()?.token || '';
  if (!token) {
    forceRedirectToLogin();
    return;
  }

  try {
    const verified = await callStudyApi('verifySession', { token });
    if (isAnyRedirectingToLogin()) return;

    if (!verified || verified.valid === false || !verified.user) {
      forceRedirectToLogin();
      return;
    }

    AppState.session = Object.assign({}, cachedSession, verified.user, { token });
    if (typeof hub?.saveSession === 'function') {
      hub.saveSession(AppState.session);
    }
    renderSessionHeader();
    const needsInitial = Boolean(verified.needsInitialPassword);
    if (needsInitial || verified.mustChangePassword) {
      AppState.session.needsInitialPassword = needsInitial;
      AppState.session.mustChangePassword = Boolean(needsInitial || verified.mustChangePassword);
      openPasswordModal(true, needsInitial);
    }
  } catch (err) {
    if (isAnyRedirectingToLogin() || isAuthExpiredResponse(err)) {
      forceRedirectToLogin();
      return;
    }
    console.warn('세션 검증 경고:', err);
  }
}

function renderSessionHeader() {
  const el = document.getElementById('sessionInfoText');
  if (!el) return;
  const u = AppState.session || {};
  const name = u.name || u.userId || '스터디원';
  const roleLabel = u.role === 'admin' ? '관리자' : '스터디원';
  const bdayBadge = u.isBirthdayToday ? ' · 생일 축하합니다' : '';
  el.textContent = `${name} (${roleLabel}) · ${getTodayKstDateStr()}${bdayBadge}`;
}

function openPasswordModal(forceMode = false, isInitialSetup = false) {
  const modal = document.getElementById('passwordModal');
  const notice = document.getElementById('pwForceNotice');
  const closeBtn = document.getElementById('pwModalCloseBtn');
  const curPwInput = document.getElementById('curPwInput');
  if (!modal) return;
  const initialFlag = Boolean(isInitialSetup || AppState.session?.needsInitialPassword);
  modal.dataset.force = forceMode ? '1' : '0';
  modal.dataset.initialSetup = initialFlag ? '1' : '0';
  if (notice) {
    notice.style.display = forceMode ? 'block' : 'none';
    if (initialFlag) {
      notice.textContent = '초기 비밀번호가 아직 설정되지 않았습니다. 새 비밀번호를 먼저 설정해 주세요.';
    }
  }
  if (curPwInput) {
    curPwInput.required = !initialFlag;
    curPwInput.disabled = initialFlag;
    curPwInput.placeholder = initialFlag ? '초기 설정 시 입력 불필요' : '현재 비밀번호';
  }
  if (closeBtn) closeBtn.style.display = forceMode ? 'none' : 'inline-flex';
  modal.style.display = 'flex';
}

function closePasswordModal() {
  const modal = document.getElementById('passwordModal');
  if (!modal) return;
  if (modal.dataset.force === '1') {
    alert('초기 비밀번호를 먼저 변경해 주세요.');
    return;
  }
  modal.style.display = 'none';
  ['curPwInput', 'newPwInput', 'newPwConfirmInput'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = '';
  });
}

async function handleChangePassword(event) {
  event.preventDefault();
  const curPw = document.getElementById('curPwInput')?.value.trim() || '';
  const newPw = document.getElementById('newPwInput')?.value.trim() || '';
  const confirmPw = document.getElementById('newPwConfirmInput')?.value.trim() || '';

  if (newPw.length < 4) {
    alert('새 비밀번호는 4자 이상으로 입력해 주세요.');
    return;
  }
  if (newPw !== confirmPw) {
    alert('새 비밀번호와 확인 비밀번호가 일치하지 않습니다.');
    return;
  }

  const modalEl = document.getElementById('passwordModal');
  const isInitialSetup = modalEl?.dataset?.initialSetup === '1';
  const btn = document.getElementById('pwChangeSubmitBtn');
  if (btn) btn.disabled = true;
  try {
    await window.withScreenLoading(isInitialSetup ? '초기 비밀번호 설정 중...' : '비밀번호 변경 중...', async () => {
      if (isInitialSetup) {
        await callStudyApi('setInitialPassword', {
          newPassword: newPw,
          confirmPassword: confirmPw
        });
      } else {
        await callStudyApi('changeMyPassword', {
          currentPassword: curPw,
          newPassword: newPw
        });
      }
    });
    if (AppState.session) {
      AppState.session.needsInitialPassword = false;
      AppState.session.mustChangePassword = false;
      window.ImyongHub?.saveSession?.(AppState.session);
    }
    alert(isInitialSetup ? '초기 비밀번호가 설정되었습니다.' : '비밀번호가 변경되었습니다.');
    if (modalEl) {
      modalEl.dataset.force = '0';
      modalEl.dataset.initialSetup = '0';
    }
    closePasswordModal();
  } catch (err) {
    alert(err.message || '비밀번호 변경에 실패했습니다.');
  } finally {
    if (btn) btn.disabled = false;
  }
}

window.openPasswordModal = openPasswordModal;
window.closePasswordModal = closePasswordModal;
window.handleChangePassword = handleChangePassword;

/* ==========================================================================
   전역 회차 자동 계산 엔진 (단일·반복 스터디 일정 날짜/시간순 자동 부여)
   ========================================================================== */

let autoRoundCache = {
  signature: '',
  horizonIso: '',
  index: null
};

function normalizeRoundLabel(val) {
  const s = String(val || '').trim();
  if (!s) return '';
  if (s === '자동' || s === '자동계산' || s === '자동 계산') return '';
  const m = s.match(/(\d+)\s*회차?/);
  if (m) return `${Math.max(1, Number(m[1]))}회차`;
  if (/^\d+$/.test(s)) return `${Math.max(1, Number(s))}회차`;
  return s;
}

function extractRoundNumber(val) {
  const m = String(val || '').match(/(\d+)/);
  return m ? Math.max(1, Number(m[1])) : null;
}

function isCustomNonNumericRound(val) {
  const s = String(val || '').trim();
  if (!s) return false;
  if (s === '자동' || s === '자동계산' || s === '자동 계산') return false;
  if (/^\d+\s*회차?$/.test(s)) return false;
  return true;
}

function isStudyScheduleItem(sch) {
  if (!sch) return false;
  const cat = String(sch.category || '').trim();
  const title = String(sch.title || '').trim();
  if (!cat && !title) return true;
  if (cat.includes('스터디') || title.includes('스터디')) return true;
  return !/휴일|공휴일|시험일|발표일/.test(cat + ' ' + title);
}

function getNormalizedRepeatDays(repeatDays) {
  let rawArr = [];
  if (Array.isArray(repeatDays)) {
    rawArr = repeatDays;
  } else if (typeof repeatDays === 'string' && repeatDays.trim()) {
    try {
      const parsed = JSON.parse(repeatDays);
      rawArr = Array.isArray(parsed) ? parsed : repeatDays.split(',');
    } catch (_) {
      rawArr = repeatDays.split(',');
    }
  } else {
    return [];
  }

  return Array.from(
    new Set(
      rawArr
        .filter(v => v !== null && v !== undefined && typeof v !== 'boolean' && String(v).trim() !== '')
        .map(v => Number(String(v).trim()))
        .filter(n => Number.isInteger(n) && n >= 0 && n <= 6)
    )
  ).sort((a, b) => a - b);
}

function isAutoRoundSchedule(sch) {
  if (!sch || !isStudyScheduleItem(sch)) return false;
  const repeatDays = getNormalizedRepeatDays(sch.repeatDays);
  if (repeatDays.length > 0) return true;
  return !isCustomNonNumericRound(sch.roundLabel);
}

function doesScheduleOccurOnDate(sch, targetDateStr) {
  const startIso = normalizeIso10(sch?.date);
  const targetIso = normalizeIso10(targetDateStr);
  if (!sch || !startIso || !targetIso) return false;

  const startDt = parseIsoDateLocal(startIso);
  const targetDt = parseIsoDateLocal(targetIso);
  if (!startDt || !targetDt || targetDt < startDt) return false;

  const endIso = normalizeIso10(sch?.repeatEndDate);
  if (endIso) {
    const endDt = parseIsoDateLocal(endIso);
    if (endDt && targetDt > endDt) return false;
  }

  const repeatDays = getNormalizedRepeatDays(sch.repeatDays);
  if (!repeatDays.length) {
    return targetIso === startIso;
  }
  return repeatDays.includes(targetDt.getDay());
}

function getFirstOccurrenceDateForSchedule(sch) {
  const startIso = normalizeIso10(sch?.date);
  if (!sch || !startIso) return '';

  const repeatDays = getNormalizedRepeatDays(sch.repeatDays);
  if (!repeatDays.length) return startIso;

  const endIso = normalizeIso10(sch?.repeatEndDate);
  const repeatSet = new Set(repeatDays);
  let cursor = startIso;
  let guard = 0;
  while (cursor && guard < 14) {
    if (endIso && compareIsoDate(cursor, endIso) > 0) return '';
    const dt = parseIsoDateLocal(cursor);
    if (dt && repeatSet.has(dt.getDay())) {
      return cursor;
    }
    cursor = addDaysIso(cursor, 1);
    guard += 1;
  }
  return '';
}

function invalidateAutoRoundCache() {
  autoRoundCache = {
    signature: '',
    horizonIso: '',
    index: null
  };
}

function buildSchedulesSignature(schedules) {
  const list = Array.isArray(schedules) ? schedules : [];
  return list.map(s => {
    if (!s) return '';
    const rDays = getNormalizedRepeatDays(s.repeatDays).join(',');
    const labelToken = isCustomNonNumericRound(s.roundLabel) ? String(s.roundLabel).trim() : '#AUTO';
    return `${s.id || ''}|${normalizeIso10(s.date)}|${normalizeTimeSortKey(s.time)}|${s.category || ''}|${s.title || ''}|${normalizeIso10(s.repeatEndDate)}|${rDays}|${labelToken}`;
  }).join(';;');
}

function computeAutoRoundIndex(schedules, upToDateStr = '') {
  const list = Array.isArray(schedules) ? schedules : [];
  const todayStr = getTodayKstDateStr();
  const upToIso = normalizeIso10(upToDateStr);

  let horizonIso = (upToIso && compareIsoDate(upToIso, todayStr) > 0) ? upToIso : todayStr;
  let minStartIso = '';

  const autoSchedules = [];
  list.forEach(sch => {
    if (!isAutoRoundSchedule(sch)) return;
    const startIso = normalizeIso10(sch.date);
    if (!startIso) return;
    autoSchedules.push(sch);

    if (!minStartIso || compareIsoDate(startIso, minStartIso) < 0) {
      minStartIso = startIso;
    }
    if (compareIsoDate(startIso, horizonIso) > 0) {
      horizonIso = startIso;
    }

    const endIso = normalizeIso10(sch.repeatEndDate);
    if (endIso && compareIsoDate(endIso, startIso) >= 0) {
      const safeEndCap = addDaysIso(startIso, 365 * 5);
      const boundedEnd = (safeEndCap && compareIsoDate(endIso, safeEndCap) > 0) ? safeEndCap : endIso;
      if (compareIsoDate(boundedEnd, horizonIso) > 0) {
        horizonIso = boundedEnd;
      }
    }
  });

  if (minStartIso) {
    const absMax = addDaysIso(minStartIso, 3650);
    if (absMax && compareIsoDate(horizonIso, absMax) > 0) {
      horizonIso = absMax;
    }
  }

  const occurrences = [];
  autoSchedules.forEach(sch => {
    const schId = String(sch.id || '').trim();
    const startIso = normalizeIso10(sch.date);
    const timeKey = normalizeTimeSortKey(sch.time);
    const repeatDays = getNormalizedRepeatDays(sch.repeatDays);

    if (!repeatDays.length) {
      if (compareIsoDate(startIso, horizonIso) <= 0) {
        occurrences.push({
          scheduleId: schId,
          date: startIso,
          timeKey,
          schedule: sch,
          isRepeat: false
        });
      }
      return;
    }

    const endIso = normalizeIso10(sch.repeatEndDate);
    const capDate = (endIso && compareIsoDate(endIso, horizonIso) < 0) ? endIso : horizonIso;
    if (compareIsoDate(capDate, startIso) < 0) return;

    const repeatSet = new Set(repeatDays);
    let cursor = startIso;
    let guard = 0;
    while (cursor && compareIsoDate(cursor, capDate) <= 0 && guard < 3660) {
      const dt = parseIsoDateLocal(cursor);
      if (dt && repeatSet.has(dt.getDay())) {
        occurrences.push({
          scheduleId: schId,
          date: cursor,
          timeKey,
          schedule: sch,
          isRepeat: true
        });
      }
      cursor = addDaysIso(cursor, 1);
      guard += 1;
    }
  });

  occurrences.sort((a, b) => {
    const dCmp = compareIsoDate(a.date, b.date);
    if (dCmp !== 0) return dCmp;
    const tCmp = a.timeKey.localeCompare(b.timeKey);
    if (tCmp !== 0) return tCmp;
    return a.scheduleId.localeCompare(b.scheduleId);
  });

  const byOccKey = new Map();
  const firstByScheduleId = new Map();
  const byRoundLabel = new Map();
  let maxRoundNum = 0;

  occurrences.forEach((occ, idx) => {
    const roundNum = idx + 1;
    const roundLabel = `${roundNum}회차`;
    if (roundNum > maxRoundNum) maxRoundNum = roundNum;

    const entry = {
      roundNum,
      roundLabel,
      occurrenceDate: occ.date,
      scheduleId: occ.scheduleId,
      title: String(occ.schedule?.title || ''),
      isRepeat: occ.isRepeat
    };

    byOccKey.set(`${occ.scheduleId}::${occ.date}`, entry);
    if (!firstByScheduleId.has(occ.scheduleId)) {
      firstByScheduleId.set(occ.scheduleId, entry);
    }
    if (!byRoundLabel.has(roundLabel)) {
      byRoundLabel.set(roundLabel, {
        round: roundLabel,
        scheduleId: occ.scheduleId,
        title: entry.title,
        date: occ.date,
        isRepeat: occ.isRepeat
      });
    }
  });

  return {
    horizonIso,
    byOccKey,
    firstByScheduleId,
    byRoundLabel,
    maxRoundNum
  };
}

function getAutoRoundIndex(upToDateStr = '') {
  const schedules = Array.isArray(AppState.schedules) ? AppState.schedules : [];
  const sig = buildSchedulesSignature(schedules);
  const reqIso = normalizeIso10(upToDateStr) || getTodayKstDateStr();

  if (
    autoRoundCache.index &&
    autoRoundCache.signature === sig &&
    autoRoundCache.horizonIso &&
    compareIsoDate(reqIso, autoRoundCache.horizonIso) <= 0
  ) {
    return autoRoundCache.index;
  }

  const nextHorizon = (
    autoRoundCache.signature === sig &&
    autoRoundCache.horizonIso &&
    compareIsoDate(autoRoundCache.horizonIso, reqIso) > 0
  )
    ? autoRoundCache.horizonIso
    : reqIso;

  const built = computeAutoRoundIndex(schedules, nextHorizon);
  autoRoundCache = {
    signature: sig,
    horizonIso: built.horizonIso,
    index: built
  };
  return built;
}

function getComputedRoundForScheduleDate(sch, occurrenceDateStr) {
  if (!sch) return '';
  const targetIso = normalizeIso10(occurrenceDateStr);
  if (!targetIso) return '';
  if (!doesScheduleOccurOnDate(sch, targetIso)) return '';

  if (!isStudyScheduleItem(sch)) return '';
  if (!isAutoRoundSchedule(sch)) {
    return normalizeRoundLabel(sch.roundLabel || '');
  }

  const idx = getAutoRoundIndex(targetIso);
  const key = `${String(sch.id || '').trim()}::${targetIso}`;
  return idx.byOccKey.get(key)?.roundLabel || '';
}

function getFirstOccurrenceRoundForSchedule(sch) {
  if (!sch || !isStudyScheduleItem(sch)) return '';
  if (!isAutoRoundSchedule(sch)) {
    return normalizeRoundLabel(sch.roundLabel || '');
  }
  const firstOccDate = getFirstOccurrenceDateForSchedule(sch);
  if (!firstOccDate) return '';
  const idx = getAutoRoundIndex(firstOccDate);
  return idx.firstByScheduleId.get(String(sch.id || '').trim())?.roundLabel || '';
}

function syncScheduleAutoRoundMetadata() {
  invalidateAutoRoundCache();
  const schedules = Array.isArray(AppState.schedules) ? AppState.schedules : [];
  if (!schedules.length) return;

  let maxFirstDate = getTodayKstDateStr();
  schedules.forEach(sch => {
    if (!isAutoRoundSchedule(sch)) return;
    const firstDate = getFirstOccurrenceDateForSchedule(sch);
    if (firstDate && compareIsoDate(firstDate, maxFirstDate) > 0) {
      maxFirstDate = firstDate;
    }
  });

  const idx = getAutoRoundIndex(maxFirstDate);
  schedules.forEach(sch => {
    if (!sch) return;
    if (!isStudyScheduleItem(sch)) {
      sch.computedRound = '';
      if (!isCustomNonNumericRound(sch.roundLabel)) {
        sch.roundLabel = '';
      }
      return;
    }
    if (!isAutoRoundSchedule(sch)) {
      sch.computedRound = String(sch.roundLabel || '').trim();
      return;
    }
    const firstEntry = idx.firstByScheduleId.get(String(sch.id || '').trim());
    const computed = firstEntry?.roundLabel || '';
    sch.computedRound = computed;
    sch.roundLabel = computed;
  });
}

function previewAutoRoundForCandidate(candidate, excludeScheduleId = '') {
  if (!candidate || !isStudyScheduleItem(candidate)) return { roundLabel: '', isRepeat: false, hasOccurrence: false };
  const startIso = normalizeIso10(candidate.date);
  if (!startIso) return { roundLabel: '', isRepeat: false, hasOccurrence: false };

  const repeatDays = getNormalizedRepeatDays(candidate.repeatDays);
  const previewSch = Object.assign({}, candidate, {
    id: '__PREVIEW_CANDIDATE__',
    date: startIso,
    repeatDays,
    repeatEndDate: normalizeIso10(candidate.repeatEndDate),
    roundLabel: ''
  });

  const firstOccDate = getFirstOccurrenceDateForSchedule(previewSch);
  if (!firstOccDate) {
    return { roundLabel: '', isRepeat: repeatDays.length > 0, hasOccurrence: false };
  }

  const excludeId = String(excludeScheduleId || '').trim();
  const baseList = (AppState.schedules || []).filter(s => !excludeId || String(s?.id || '').trim() !== excludeId);
  baseList.push(previewSch);

  const tempIndex = computeAutoRoundIndex(baseList, firstOccDate);
  const entry = tempIndex.firstByScheduleId.get('__PREVIEW_CANDIDATE__');
  return {
    roundLabel: entry?.roundLabel || '',
    occurrenceDate: entry?.occurrenceDate || firstOccDate,
    isRepeat: repeatDays.length > 0,
    hasOccurrence: Boolean(entry)
  };
}

function getOccurrencesForScheduleOnDate(sch, targetDateStr) {
  const targetIso = normalizeIso10(targetDateStr);
  if (!doesScheduleOccurOnDate(sch, targetIso)) return [];

  const computedRound = getComputedRoundForScheduleDate(sch, targetIso);
  return [{ schedule: sch, occurrenceDate: targetIso, computedRound }];
}

function getRegisteredScheduleRoundsMap(excludeScheduleId = '', upToDateStr = '') {
  const excludeId = String(excludeScheduleId || '').trim();
  const baseList = (AppState.schedules || []).filter(s => {
    if (!s) return false;
    return !excludeId || String(s.id || '').trim() !== excludeId;
  });
  const idx = computeAutoRoundIndex(baseList, upToDateStr || getTodayKstDateStr());
  return idx.byRoundLabel;
}

function getRegisteredPostRoundsMap(excludePostId = '') {
  const map = new Map();
  const excludeId = String(excludePostId || '').trim();

  (AppState.posts || []).forEach(p => {
    if (!p) return;
    if (excludeId && String(p.id || '').trim() === excludeId) return;

    const norm = normalizeRoundLabel(p.sessionRound || '');
    if (norm && !map.has(norm)) {
      map.set(norm, {
        round: norm,
        postId: String(p.id || ''),
        title: String(p.title || ''),
        category: String(p.category || ''),
        createdAt: String(p.createdAt || '')
      });
    }
  });

  return map;
}

function findScheduleRoundConflict() {
  return null;
}

function findPostRoundConflict(roundLabel, excludePostId = '') {
  const norm = normalizeRoundLabel(roundLabel || '');
  if (!norm) return null;

  const usedMap = getRegisteredPostRoundsMap(excludePostId);
  if (usedMap.has(norm)) {
    return {
      round: norm,
      existing: usedMap.get(norm)
    };
  }
  return null;
}

function getSchedulesForDate(dateStr) {
  const targetIso = normalizeIso10(dateStr);
  if (!targetIso) return [];
  const results = [];
  (AppState.schedules || []).forEach(sch => {
    const occs = getOccurrencesForScheduleOnDate(sch, targetIso);
    occs.forEach(o => results.push(o));
  });
  results.sort((a, b) => {
    const tCmp = normalizeTimeSortKey(a.schedule?.time).localeCompare(normalizeTimeSortKey(b.schedule?.time));
    if (tCmp !== 0) return tCmp;
    return String(a.schedule?.id || '').localeCompare(String(b.schedule?.id || ''));
  });
  return results;
}

function getAllScheduleOptions() {
  const list = [];
  (AppState.schedules || []).forEach(sch => {
    if (!sch) return;
    const repeatDays = getNormalizedRepeatDays(sch.repeatDays);
    const occDate = getFirstOccurrenceDateForSchedule(sch) || normalizeIso10(sch.date);
    const normRound = getFirstOccurrenceRoundForSchedule(sch);
    const roundPrefix = normRound
      ? `[${normRound}${repeatDays.length ? '~' : ''}] `
      : '';
    const timePart = sch.time ? ` ${sch.time}` : '';
    const repeatSuffix = repeatDays.length ? ' (반복)' : '';
    list.push({
      id: sch.id,
      date: occDate,
      roundLabel: normRound,
      label: `${occDate}${timePart} · ${roundPrefix}${sch.title || ''}${repeatSuffix}`
    });
  });
  list.sort((a, b) => compareIsoDate(b.date, a.date));
  return list;
}

function refreshRoundDropdowns() {
  const schDateVal = normalizeIso10(document.getElementById('schDate')?.value) || normalizeIso10(AppState.selectedDate) || getTodayKstDateStr();
  const schTimeVal = document.getElementById('schTime')?.value.trim() || '';
  const schCategoryVal = document.getElementById('schCategory')?.value || '스터디';
  const schTitleVal = document.getElementById('schTitle')?.value.trim() || '';
  const schEndVal = normalizeIso10(document.getElementById('schRepeatEnd')?.value);
  const repeatDays = Array.from(document.querySelectorAll('#repeatWeekdayChecks input[type="checkbox"]:checked'))
    .map(cb => Number(cb.value))
    .filter(n => Number.isInteger(n) && n >= 0 && n <= 6)
    .sort((a, b) => a - b);

  const editingSch = AppState.editingScheduleId
    ? (AppState.schedules || []).find(s => String(s?.id || '') === String(AppState.editingScheduleId))
    : null;

  const schRoundSel = document.getElementById('schRound');
  if (schRoundSel) {
    const candidate = {
      date: schDateVal,
      time: schTimeVal,
      category: schCategoryVal,
      title: schTitleVal,
      repeatDays,
      repeatEndDate: schEndVal
    };
    const isStudy = isStudyScheduleItem(candidate);
    const hasCustomExisting = Boolean(
      editingSch &&
      isStudy &&
      repeatDays.length === 0 &&
      isCustomNonNumericRound(editingSch.roundLabel)
    );

    if (!isStudy) {
      schRoundSel.innerHTML = '<option value="">회차 없음</option>';
      schRoundSel.value = '';
    } else {
      const preview = previewAutoRoundForCandidate(candidate, AppState.editingScheduleId || '');
      let autoLabel = '자동 계산';
      if (preview.hasOccurrence && preview.roundLabel) {
        autoLabel = preview.isRepeat
          ? `자동 (${preview.roundLabel}~)`
          : `자동 (${preview.roundLabel})`;
      } else if (preview.isRepeat && !preview.hasOccurrence) {
        autoLabel = '자동 (해당 요일 없음)';
      }

      const optsHtml = [`<option value="">${escapeHtml(autoLabel)}</option>`];
      if (hasCustomExisting) {
        const customVal = String(editingSch.roundLabel).trim();
        optsHtml.push(`<option value="${escapeHtml(customVal)}">${escapeHtml(`${customVal} (커스텀)`)}</option>`);
        schRoundSel.innerHTML = optsHtml.join('');
        schRoundSel.value = customVal;
      } else {
        schRoundSel.innerHTML = optsHtml.join('');
        schRoundSel.value = '';
      }
    }
  }

  const postRoundSel = document.getElementById('postRound');
  if (postRoundSel) {
    const autoIdx = getAutoRoundIndex(schDateVal);
    const usedPostRounds = getRegisteredPostRoundsMap(AppState.editingPostId || '');
    const prevPostRound = normalizeRoundLabel(postRoundSel.value || '');

    let maxRoundNum = autoIdx.maxRoundNum || 0;
    usedPostRounds.forEach((_, key) => {
      const n = extractRoundNumber(key);
      if (n && n > maxRoundNum) maxRoundNum = n;
    });
    const prevNum = extractRoundNumber(prevPostRound);
    if (prevNum && prevNum > maxRoundNum) maxRoundNum = prevNum;

    const maxOptionNum = Math.max(20, maxRoundNum + 5);
    const roundOptions = [''];
    for (let i = 1; i <= maxOptionNum; i++) {
      roundOptions.push(`${i}회차`);
    }

    postRoundSel.innerHTML = roundOptions.map((r, idx) => {
      if (idx === 0) return '<option value="">회차 없음</option>';
      const isUsed = usedPostRounds.has(r);
      return `<option value="${escapeHtml(r)}"${isUsed ? ' disabled' : ''}>${escapeHtml(isUsed ? `${r} (등록됨)` : r)}</option>`;
    }).join('');

    if (prevPostRound && roundOptions.includes(prevPostRound) && !usedPostRounds.has(prevPostRound)) {
      postRoundSel.value = prevPostRound;
    } else {
      postRoundSel.value = '';
    }
  }
}

function refreshPostScheduleDropdown(selectedSchId = '') {
  const sel = document.getElementById('postScheduleSelect');
  if (!sel) return;
  const current = String(selectedSchId || sel.value || '').trim();
  const opts = getAllScheduleOptions();
  sel.innerHTML = '<option value="">스터디 일정 선택</option>' + opts.map(o =>
    `<option value="${escapeHtml(o.id)}" data-date="${escapeHtml(o.date)}" data-round="${escapeHtml(o.roundLabel)}">${escapeHtml(o.label)}</option>`
  ).join('');
  if (current && opts.some(o => String(o.id) === current)) {
    sel.value = current;
  } else {
    sel.value = '';
  }
}

function syncScheduleDateFromSelect() {
  const sel = document.getElementById('postScheduleSelect');
  const dateInput = document.getElementById('postScheduleDate');
  const roundSel = document.getElementById('postRound');
  if (!sel) return;
  const opt = sel.options[sel.selectedIndex];
  const schId = String(sel.value || '').trim();
  const sch = schId ? (AppState.schedules || []).find(s => String(s?.id || '') === schId) : null;

  const d = normalizeIso10(opt?.dataset?.date || '') || (sch ? getFirstOccurrenceDateForSchedule(sch) : '');
  const r = sch
    ? getComputedRoundForScheduleDate(sch, d)
    : normalizeRoundLabel(opt?.dataset?.round || '');

  if (d && dateInput) dateInput.value = d;
  if (r && roundSel) {
    const conflict = findPostRoundConflict(r, AppState.editingPostId || '');
    if (conflict) {
      roundSel.value = '';
      window.ImyongHub?.showNotice?.(`피드에 이미 "${r}"가 등록되어 회차 선택을 비웠습니다.`, 'info');
    } else {
      roundSel.value = r;
    }
  }
}

window.normalizeRoundLabel = normalizeRoundLabel;
window.extractRoundNumber = extractRoundNumber;
window.isStudyScheduleItem = isStudyScheduleItem;
window.isAutoRoundSchedule = isAutoRoundSchedule;
window.getNormalizedRepeatDays = getNormalizedRepeatDays;
window.getFirstOccurrenceDateForSchedule = getFirstOccurrenceDateForSchedule;
window.getComputedRoundForScheduleDate = getComputedRoundForScheduleDate;
window.getFirstOccurrenceRoundForSchedule = getFirstOccurrenceRoundForSchedule;
window.invalidateAutoRoundCache = invalidateAutoRoundCache;
window.syncScheduleAutoRoundMetadata = syncScheduleAutoRoundMetadata;
window.getOccurrencesForScheduleOnDate = getOccurrencesForScheduleOnDate;
window.getSchedulesForDate = getSchedulesForDate;
window.getRegisteredScheduleRoundsMap = getRegisteredScheduleRoundsMap;
window.getRegisteredPostRoundsMap = getRegisteredPostRoundsMap;
window.findScheduleRoundConflict = findScheduleRoundConflict;
window.findPostRoundConflict = findPostRoundConflict;
window.getAllScheduleOptions = getAllScheduleOptions;
window.refreshPostScheduleDropdown = refreshPostScheduleDropdown;

/* ==========================================================================
   질문-일정 연결 조회 (스터디 1 : 질문 N, 질문당 최대 1개 일정) 및 질문 상태 분류
   ========================================================================== */

function parseLinkedQuestionIds(rawIds) {
  if (Array.isArray(rawIds)) {
    return Array.from(new Set(rawIds.map(id => String(id ?? '').trim()).filter(Boolean)));
  }
  if (typeof rawIds === 'string' && rawIds.trim()) {
    const trimmed = rawIds.trim();
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) {
          return Array.from(new Set(parsed.map(id => String(id ?? '').trim()).filter(Boolean)));
        }
      } catch (_) {}
    }
    return Array.from(new Set(trimmed.split(',').map(s => s.trim()).filter(Boolean)));
  }
  return [];
}


function parseLinkedQuestionsByDate(raw) {
  if (!raw) return {};
  let obj = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return {};
    try {
      obj = JSON.parse(trimmed);
    } catch {
      return {};
    }
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return {};
  const result = {};
  Object.keys(obj).forEach(dateKey => {
    const iso = normalizeIso10(dateKey);
    if (!iso) return;
    const ids = parseLinkedQuestionIds(obj[dateKey]);
    if (ids.length) result[iso] = ids;
  });
  return result;
}

function flattenLinkedQuestionsByDate(dateMap) {
  const safeMap = parseLinkedQuestionsByDate(dateMap);
  const all = [];
  const seen = new Set();
  Object.keys(safeMap).forEach(dateKey => {
    safeMap[dateKey].forEach(id => {
      const s = String(id || '').trim();
      if (s && !seen.has(s)) {
        seen.add(s);
        all.push(s);
      }
    });
  });
  return all;
}

function getLinkedQuestionIdsForDate(sch, occurrenceDate = '') {
  const dateMap = parseLinkedQuestionsByDate(sch?.linkedQuestionsByDate);
  const hasDateMap = Object.keys(dateMap).length > 0;
  const targetIso = normalizeIso10(occurrenceDate);
  if (hasDateMap) {
    if (targetIso) return Array.isArray(dateMap[targetIso]) ? dateMap[targetIso] : [];
    return flattenLinkedQuestionsByDate(dateMap);
  }
  return parseLinkedQuestionIds(sch?.linkedQuestionIds);
}

function getLinkedSchedulesForQuestionRaw(question) {
  const schedules = Array.isArray(AppState.schedules) ? AppState.schedules : [];
  const qId = String(question?.id || '').trim();
  const seen = new Set();
  const matched = [];

  const pushSch = (sch) => {
    if (!sch) return;
    const sId = String(sch.id || '').trim();
    if (!sId || seen.has(sId)) return;
    seen.add(sId);
    matched.push(sch);
  };

  const directRaw = String(question?.scheduleId || '').trim();
  if (directRaw) {
    directRaw.split(',').map(s => s.trim()).filter(Boolean).forEach(dirId => {
      pushSch(schedules.find(s => String(s?.id || '').trim() === dirId));
    });
  }

  if (qId) {
    schedules.forEach(s => {
      const inFlat = parseLinkedQuestionIds(s?.linkedQuestionIds).includes(qId);
      const inMap = flattenLinkedQuestionsByDate(s?.linkedQuestionsByDate).includes(qId);
      if (inFlat || inMap) {
        pushSch(s);
      }
    });
  }

  return matched;
}

function getLinkedSchedulesForQuestion(question) {
  const allMatched = getLinkedSchedulesForQuestionRaw(question);
  return allMatched.length <= 1 ? allMatched : [allMatched[0]];
}

function isQuestionLinkedToAnySchedule(question) {
  return getLinkedSchedulesForQuestionRaw(question).length > 0;
}

function getLinkedScheduleIdsForQuestion(question) {
  return getLinkedSchedulesForQuestion(question)
    .map(s => String(s.id || '').trim())
    .filter(Boolean);
}

function resolveDateForQuestionSchedule(question, sch) {
  if (!question || !sch) return '';
  const qId = String(question?.id || '').trim();
  if (qId) {
    const dateMap = parseLinkedQuestionsByDate(sch.linkedQuestionsByDate);
    const mappedDate = Object.keys(dateMap).sort().find(d => dateMap[d].includes(qId));
    if (mappedDate) return mappedDate;
  }
  const todayStr = getTodayKstDateStr();
  const directDate = normalizeIso10(question.scheduleDate);
  const isRecurring = getNormalizedRepeatDays(sch.repeatDays).length > 0;

  if (isRecurring && directDate && doesScheduleOccurOnDate(sch, directDate)) {
    return directDate;
  }
  if (directDate && compareIsoDate(directDate, todayStr) >= 0) {
    return directDate;
  }
  if (isRecurring && doesScheduleOccurOnDate(sch, todayStr)) {
    return todayStr;
  }
  return getFirstOccurrenceDateForSchedule(sch);
}

function getRepresentativeScheduleEntryForQuestion(question, todayOverride = '') {
  const linked = getLinkedSchedulesForQuestion(question);
  if (!linked.length) return null;

  const todayStr = normalizeIso10(todayOverride) || getTodayKstDateStr();
  const entries = linked.map(sch => ({
    schedule: sch,
    scheduleId: String(sch.id || '').trim(),
    targetDate: resolveDateForQuestionSchedule(question, sch)
  }));

  entries.sort((a, b) => {
    const dCmp = compareIsoDate(a.targetDate, b.targetDate);
    if (dCmp !== 0) return dCmp;
    return a.scheduleId.localeCompare(b.scheduleId);
  });

  const futureEntries = entries.filter(e => e.targetDate && compareIsoDate(e.targetDate, todayStr) > 0);
  if (futureEntries.length) return futureEntries[0];

  const pastEntries = entries.filter(e => e.targetDate && compareIsoDate(e.targetDate, todayStr) <= 0);
  if (pastEntries.length) return pastEntries[pastEntries.length - 1];

  return entries[0];
}

function getLinkedScheduleObjForQuestion(question) {
  return getRepresentativeScheduleEntryForQuestion(question)?.schedule || null;
}

function getLinkedScheduleIdForQuestion(question) {
  const rep = getRepresentativeScheduleEntryForQuestion(question);
  if (rep && rep.scheduleId) return rep.scheduleId;
  return String(question?.scheduleId || '').trim();
}

function resolveQuestionTargetDates(question) {
  const linked = getLinkedSchedulesForQuestion(question);
  if (linked.length) {
    const dates = linked
      .map(sch => resolveDateForQuestionSchedule(question, sch))
      .filter(Boolean);
    if (dates.length) return Array.from(new Set(dates)).sort(compareIsoDate);
  }

  const directDate = normalizeIso10(question?.scheduleDate);
  return directDate ? [directDate] : [];
}

function resolveQuestionTargetDate(question) {
  const rep = getRepresentativeScheduleEntryForQuestion(question);
  if (rep && rep.targetDate) return rep.targetDate;
  return normalizeIso10(question?.scheduleDate);
}

function resolveQuestionComputedRound(question) {
  const rep = getRepresentativeScheduleEntryForQuestion(question);
  if (!rep || !rep.schedule) return normalizeRoundLabel(question?.sessionRound || '');

  const sch = rep.schedule;
  const targetDate = rep.targetDate;
  if (!targetDate) {
    return getFirstOccurrenceRoundForSchedule(sch);
  }
  const computed = getComputedRoundForScheduleDate(sch, targetDate);
  if (computed) return computed;
  return getFirstOccurrenceRoundForSchedule(sch);
}

function hasStudyBetweenDates(startExclusiveIso, endExclusiveIso) {
  const startIso = normalizeIso10(startExclusiveIso);
  const endIso = normalizeIso10(endExclusiveIso);
  if (!startIso || !endIso) return false;
  if (compareIsoDate(startIso, endIso) >= 0) return false;

  const studySchedules = (AppState.schedules || []).filter(isStudyScheduleItem);
  if (!studySchedules.length) return false;

  let cursor = addDaysIso(startIso, 1);
  let guard = 0;
  while (cursor && compareIsoDate(cursor, endIso) < 0 && guard < 3660) {
    if (studySchedules.some(sch => doesScheduleOccurOnDate(sch, cursor))) {
      return true;
    }
    cursor = addDaysIso(cursor, 1);
    guard += 1;
  }
  return false;
}

function classifyQuestionStatus(question, todayOverride = '') {
  const todayStr = normalizeIso10(todayOverride) || getTodayKstDateStr();
  const targetDates = resolveQuestionTargetDates(question);

  if (!targetDates.length) {
    return 'scheduled';
  }

  const upcomingOrTodayDates = targetDates.filter(d => compareIsoDate(d, todayStr) >= 0);
  if (upcomingOrTodayDates.length) {
    const nextDate = upcomingOrTodayDates[0];
    if (compareIsoDate(nextDate, todayStr) === 0) {
      return 'answerable';
    }
    if (hasStudyBetweenDates(todayStr, nextDate)) {
      return 'scheduled';
    }
    return 'answerable';
  }

  return 'past';
}

function getQuestionStatusLabel(status) {
  if (status === 'answerable') return '답할 질문';
  if (status === 'past') return '지난 질문';
  return '예정된 질문';
}

function syncQuestionClassificationMetadata() {
  const todayStr = getTodayKstDateStr();
  (AppState.posts || []).forEach(p => {
    if (String(p?.category || '').trim() !== '질문') return;
    const status = classifyQuestionStatus(p, todayStr);
    p.questionStatus = status;
    p.questionStatusLabel = getQuestionStatusLabel(status);
    p.linkedScheduleIds = getLinkedScheduleIdsForQuestion(p);
    p.linkedTargetDates = resolveQuestionTargetDates(p);
    p.linkedComputedRound = resolveQuestionComputedRound(p);
  });
}

window.parseLinkedQuestionIds = parseLinkedQuestionIds;
window.getLinkedSchedulesForQuestionRaw = getLinkedSchedulesForQuestionRaw;
window.getLinkedSchedulesForQuestion = getLinkedSchedulesForQuestion;
window.isQuestionLinkedToAnySchedule = isQuestionLinkedToAnySchedule;
window.getLinkedScheduleIdsForQuestion = getLinkedScheduleIdsForQuestion;
window.getLinkedScheduleIdForQuestion = getLinkedScheduleIdForQuestion;
window.resolveQuestionTargetDate = resolveQuestionTargetDate;
window.resolveQuestionTargetDates = resolveQuestionTargetDates;
window.resolveQuestionComputedRound = resolveQuestionComputedRound;
window.hasStudyBetweenDates = hasStudyBetweenDates;
window.classifyQuestionStatus = classifyQuestionStatus;
window.getQuestionStatusLabel = getQuestionStatusLabel;

/* ==========================================================================
   개인 메모 수정 기능 (메모 & 임시 메모 인라인 편집 + 저장/취소)
   ========================================================================== */

function extractMemoText(item) {
  if (typeof item === 'string') return item;
  if (!item || typeof item !== 'object') return '';
  return String(item.text ?? item.content ?? item.memo ?? item.body ?? item.title ?? '');
}

function applyMemoText(item, newText, ownerKey) {
  const nowIso = new Date().toISOString();
  if (typeof item === 'string') {
    return {
      id: `memo_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      text: newText,
      content: newText,
      ownerId: ownerKey,
      updatedAt: nowIso
    };
  }
  return Object.assign({}, item, {
    text: newText,
    content: newText,
    ownerId: ownerKey,
    updatedAt: nowIso
  });
}

function findMemoIndex(list, idOrIndex) {
  if (!Array.isArray(list) || !list.length) return -1;
  if (typeof idOrIndex === 'number' && Number.isInteger(idOrIndex)) {
    return idOrIndex >= 0 && idOrIndex < list.length ? idOrIndex : -1;
  }
  const strKey = String(idOrIndex ?? '').trim();
  if (/^\d+$/.test(strKey)) {
    const idx = Number(strKey);
    if (idx >= 0 && idx < list.length) {
      const item = list[idx];
      if (!item || item.id === undefined || String(item.id) === strKey) return idx;
    }
  }
  return list.findIndex(item => item && String(item.id ?? '') === strKey);
}

async function persistPersonalMemos() {
  const { ownerKey, memosKey } = getScopedCacheKeys();
  const normalized = normalizeMemoBundle({
    memos: AppState.memos,
    tempMemos: AppState.tempMemos
  }, ownerKey);
  AppState.memos = normalized.memos;
  AppState.tempMemos = normalized.tempMemos;

  writeJsonStorage(memosKey, {
    ownerId: ownerKey,
    memos: AppState.memos,
    tempMemos: AppState.tempMemos
  });

  try {
    await callStudyApi('saveUserData', {
      dataKey: 'personal_memos_v1',
      ownerUserId: ownerKey,
      data: {
        ownerId: ownerKey,
        memos: AppState.memos,
        tempMemos: AppState.tempMemos
      }
    });
  } catch (err) {
    console.warn('메모 서버 동기화 경고:', err);
  }
}

function renderMemoEditEditors() {
  const state = AppState.editingMemoState;
  document.querySelectorAll('.js-inline-memo-editor').forEach(el => el.remove());

  if (!state || !state.kind) return;

  const targetList = state.kind === 'temp' ? AppState.tempMemos : AppState.memos;
  const idx = findMemoIndex(targetList, state.idOrIndex);
  if (idx < 0) return;

  const item = targetList[idx];
  const currentText = extractMemoText(item);
  const containerId = state.kind === 'temp' ? 'tempMemoList' : 'memoList';
  const container = document.getElementById(containerId);
  if (!container) return;

  const rowEl =
    container.querySelector(`[data-memo-id="${CSS.escape(String(item?.id ?? idx))}"]`) ||
    container.querySelector(`[data-memo-index="${idx}"]`) ||
    container.children[idx] ||
    null;

  const editor = document.createElement('div');
  editor.className = 'js-inline-memo-editor';
  editor.style.cssText = [
    'margin-top:6px',
    'padding:8px',
    'background:#fffdf8',
    'border:2px solid #111111',
    'border-radius:0',
    'box-shadow:3px 3px 0 #111111',
    'display:flex',
    'flex-direction:column',
    'gap:6px'
  ].join(';');

  editor.innerHTML = `
    <textarea class="js-memo-edit-textarea" rows="3" style="width:100%; box-sizing:border-box; padding:6px; font-size:0.82rem; font-weight:700; color:#111111; background:#ffffff; border:1.5px solid #111111; border-radius:0; resize:vertical;">${escapeHtml(currentText)}</textarea>
    <div style="display:flex; gap:6px; justify-content:flex-end;">
      <button type="button" class="btn sm js-memo-edit-save" style="padding:3px 9px; font-size:0.74rem; font-weight:800; background:#ffe666; color:#111111; border:1.5px solid #111111; border-radius:0;">수정 저장</button>
      <button type="button" class="btn sm js-memo-edit-cancel" style="padding:3px 9px; font-size:0.74rem; font-weight:800; background:#ffffff; color:#111111; border:1.5px solid #111111; border-radius:0;">취소</button>
    </div>
  `;

  const ta = editor.querySelector('.js-memo-edit-textarea');
  const saveBtn = editor.querySelector('.js-memo-edit-save');
  saveBtn?.addEventListener('click', async () => {
    if (saveBtn) saveBtn.disabled = true;
    try {
      await saveEditedMemo(state.kind, state.idOrIndex, ta ? ta.value : currentText);
    } finally {
      if (saveBtn && saveBtn.isConnected) saveBtn.disabled = false;
    }
  });
  editor.querySelector('.js-memo-edit-cancel')?.addEventListener('click', () => {
    cancelEditMemo();
  });

  if (rowEl && rowEl.parentNode) {
    rowEl.insertAdjacentElement('afterend', editor);
  } else {
    container.appendChild(editor);
  }

  if (ta) {
    setTimeout(() => {
      ta.focus({ preventScroll: true });
      ta.setSelectionRange(ta.value.length, ta.value.length);
    }, 20);
  }
}

function startEditMemo(kindOrId, maybeIdOrIndex) {
  let kind = 'memo';
  let idOrIndex = kindOrId;

  if (kindOrId === 'memo' || kindOrId === 'temp') {
    kind = kindOrId;
    idOrIndex = maybeIdOrIndex;
  } else {
    const inTemp = findMemoIndex(AppState.tempMemos, kindOrId);
    if (inTemp >= 0 && findMemoIndex(AppState.memos, kindOrId) < 0) {
      kind = 'temp';
    }
  }

  AppState.editingMemoState = { kind, idOrIndex };
  if (kind === 'temp') {
    window.renderTempMemos?.();
  } else {
    window.renderMemos?.();
  }
  requestAnimationFrame(renderMemoEditEditors);
}

function cancelEditMemo() {
  AppState.editingMemoState = { kind: null, idOrIndex: null };
  document.querySelectorAll('.js-inline-memo-editor').forEach(el => el.remove());
  window.renderMemos?.();
  window.renderTempMemos?.();
}

async function saveEditedMemo(kind, idOrIndex, newText) {
  const cleaned = String(newText ?? '').trim();
  if (!cleaned) {
    alert('메모 내용을 입력해 주세요.');
    return;
  }

  const { ownerKey } = getScopedCacheKeys();
  const targetList = kind === 'temp' ? AppState.tempMemos : AppState.memos;
  const idx = findMemoIndex(targetList, idOrIndex);
  if (idx < 0) return;

  targetList[idx] = applyMemoText(targetList[idx], cleaned, ownerKey);
  AppState.editingMemoState = { kind: null, idOrIndex: null };

  await persistPersonalMemos();

  if (kind === 'temp') {
    window.renderTempMemos?.();
  } else {
    window.renderMemos?.();
  }
  requestAnimationFrame(renderMemoEditEditors);
}

function initMemoEditDelegation() {
  document.addEventListener('click', event => {
    const editBtn = event.target.closest('[data-edit-memo-id], [data-edit-temp-memo-id], .js-edit-memo-btn, .js-edit-temp-memo-btn');
    if (!editBtn) return;

    if (editBtn.hasAttribute('data-edit-temp-memo-id') || editBtn.classList.contains('js-edit-temp-memo-btn')) {
      const key = editBtn.getAttribute('data-edit-temp-memo-id') ?? editBtn.dataset.memoIndex ?? editBtn.dataset.memoId;
      if (key !== undefined && key !== null) {
        startEditMemo('temp', key);
      }
      return;
    }

    const key = editBtn.getAttribute('data-edit-memo-id') ?? editBtn.dataset.memoIndex ?? editBtn.dataset.memoId;
    if (key !== undefined && key !== null) {
      startEditMemo('memo', key);
    }
  });
}

window.persistPersonalMemos = persistPersonalMemos;
window.startEditMemo = startEditMemo;
window.cancelEditMemo = cancelEditMemo;
window.saveEditedMemo = saveEditedMemo;
window.renderMemoEditEditors = renderMemoEditEditors;

/* ==========================================================================
   캘린더 & 일정 CRUD + 인라인 질문 연결 패널 (스터디 1 : 질문 N, 질문당 최대 1개 일정)
   ========================================================================== */

function getLinkedQuestionsForSchedule(sch, occurrenceDate = '') {
  const schId = String(sch?.id || '').trim();
  const targetIso = normalizeIso10(occurrenceDate);
  const dateMap = parseLinkedQuestionsByDate(sch?.linkedQuestionsByDate);
  const hasDateMap = Object.keys(dateMap).length > 0;
  const explicitIds = getLinkedQuestionIdsForDate(sch, targetIso);
  const posts = AppState.posts || [];

  const matched = posts.filter(p => {
    if (String(p?.category || '').trim() !== '질문') return false;
    const pId = String(p.id);
    if (explicitIds.includes(pId)) return true;
    if (hasDateMap && targetIso) {
      return normalizeIso10(p.scheduleDate) === targetIso && String(p.scheduleId || '').split(',').map(s => s.trim()).includes(schId);
    }
    const directIds = String(p.scheduleId || '')
      .split(',')
      .map(s => s.trim())
      .filter(Boolean);
    if (schId && directIds.includes(schId)) {
      if (targetIso && normalizeIso10(p.scheduleDate)) {
        return normalizeIso10(p.scheduleDate) === targetIso;
      }
      return true;
    }
    return false;
  });

  const seen = new Set();
  return matched.filter(q => {
    if (seen.has(q.id)) return false;
    seen.add(q.id);
    return true;
  });
}

function renderCalendar() {
  const grid = document.getElementById('calDaysGrid');
  const titleEl = document.getElementById('calMonthTitle');
  const selLabel = document.getElementById('selectedDateLabel');
  const dayHeading = document.getElementById('dayScheduleHeading');
  if (!grid || !titleEl) return;

  if (!AppState.selectedDate) {
    AppState.selectedDate = getTodayKstDateStr();
  }

  const year = AppState.calYear;
  const month = AppState.calMonth;
  titleEl.textContent = `${year}년 ${month + 1}월`;

  const todayStr = getTodayKstDateStr();
  if (selLabel) selLabel.textContent = `선택일: ${AppState.selectedDate}`;
  if (dayHeading) dayHeading.textContent = `${AppState.selectedDate} 일정`;

  const firstDayOfMonth = new Date(year, month, 1);
  const startDow = firstDayOfMonth.getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const prevMonthDays = new Date(year, month, 0).getDate();

  const cells = [];
  for (let i = startDow - 1; i >= 0; i--) {
    const dNum = prevMonthDays - i;
    const prevY = month === 0 ? year - 1 : year;
    const prevM = month === 0 ? 11 : month - 1;
    const iso = formatDateIso(new Date(prevY, prevM, dNum, 12, 0, 0));
    cells.push({ iso, dayNum: dNum, muted: true });
  }
  for (let d = 1; d <= daysInMonth; d++) {
    const iso = formatDateIso(new Date(year, month, d, 12, 0, 0));
    cells.push({ iso, dayNum: d, muted: false });
  }
  const totalCells = cells.length <= 35 ? 35 : 42;
  let nextDay = 1;
  while (cells.length < totalCells) {
    const nextY = month === 11 ? year + 1 : year;
    const nextM = month === 11 ? 0 : month + 1;
    const iso = formatDateIso(new Date(nextY, nextM, nextDay, 12, 0, 0));
    cells.push({ iso, dayNum: nextDay, muted: true });
    nextDay += 1;
  }

  const lastVisibleIso = cells.length ? cells[cells.length - 1].iso : todayStr;
  getAutoRoundIndex(lastVisibleIso);

  grid.innerHTML = cells.map(c => {
    const occs = getSchedulesForDate(c.iso);
    const isToday = c.iso === todayStr;
    const isSelected = c.iso === AppState.selectedDate;
    const cls = [
      'cal-day-btn',
      c.muted ? 'is-muted' : '',
      isToday ? 'is-today' : '',
      isSelected ? 'is-selected' : ''
    ].filter(Boolean).join(' ');

    const pillsHtml = occs.slice(0, 2).map(o => {
      const roundLabel = String(o.computedRound || '').trim();
      const roundTag = roundLabel ? `${roundLabel} ` : '';
      return `<span class="cal-dot-item">${escapeHtml(roundTag + (o.schedule?.title || ''))}</span>`;
    }).join('');

    const moreHtml = occs.length > 2
      ? `<span style="font-size:0.65rem; font-weight:900; color:#111111;">+${occs.length - 2}건</span>`
      : '';

    return `
      <button type="button" class="${cls}" onclick="selectCalendarDate('${c.iso}')">
        <span class="cal-day-num">${c.dayNum}</span>
        ${pillsHtml}
        ${moreHtml}
      </button>
    `;
  }).join('');

  renderDayScheduleList();
}

function selectCalendarDate(isoDate) {
  AppState.selectedDate = isoDate;
  const dt = parseIsoDateLocal(isoDate);
  if (dt) {
    AppState.calYear = dt.getFullYear();
    AppState.calMonth = dt.getMonth();
  }
  const schDateEl = document.getElementById('schDate');
  if (schDateEl && !AppState.editingScheduleId) {
    schDateEl.value = isoDate;
  }
  refreshRoundDropdowns();
  renderCalendar();
}

function shiftMonth(delta) {
  const dt = new Date(AppState.calYear, AppState.calMonth + Number(delta || 0), 1, 12, 0, 0);
  AppState.calYear = dt.getFullYear();
  AppState.calMonth = dt.getMonth();
  renderCalendar();
}

function goToday() {
  const today = getTodayKstDateStr();
  selectCalendarDate(today);
}

function buildInlineLinkerPanelHtml(sch, occurrenceDate, computedRound) {
  const linking = AppState.linkingSchedule;
  if (!linking || String(linking.scheduleId) !== String(sch.id)) return '';

  const candidates = (AppState.posts || []).filter(p => {
    if (String(p?.category || '').trim() !== '질문') return false;
    return !isQuestionLinkedToAnySchedule(p);
  });

  if (!candidates.length) {
    return `
      <div class="inline-linker-panel" style="margin-top:8px; padding:8px; background:#fffdf8; border:2px solid #111111; border-radius:0; display:flex; flex-direction:column; gap:6px;">
        <div style="font-size:0.76rem; font-weight:800; color:#111111;">연결 가능한 미연결 질문이 없습니다.</div>
        <div class="row-actions" style="gap:4px;">
          <button type="button" class="btn sm" style="padding:2px 8px; font-size:0.72rem; background:#ffffff; color:#111111; border:1.5px solid #111111; border-radius:0;" onclick="cancelScheduleQuestionLinker()">닫기</button>
        </div>
      </div>
    `;
  }

  const checkIdPrefix = `linkQ_${sch.id}`;
  const itemsHtml = candidates.map((q, idx) => {
    const dateInfo = q.scheduleDate ? ` (${q.scheduleDate})` : '';
    const titleText = q.title || String(q.content || '').slice(0, 40);
    return `
      <label style="display:flex; align-items:flex-start; gap:6px; font-size:0.76rem; font-weight:700; padding:4px 6px; background:#ffffff; border:1.5px solid #111111; border-radius:0; cursor:pointer; color:#111111;">
        <input type="checkbox" class="js-linker-q-cb" value="${escapeHtml(q.id)}" id="${escapeHtml(`${checkIdPrefix}_${idx}`)}" style="margin-top:2px; accent-color:#111111;">
        <span style="overflow-wrap:anywhere;">Q. ${escapeHtml(titleText)}${escapeHtml(dateInfo)}</span>
      </label>
    `;
  }).join('');

  return `
    <div id="inlineLinkerBox_${escapeHtml(sch.id)}" class="inline-linker-panel" style="margin-top:8px; padding:8px; background:#fff7cc; border:2px solid #111111; border-radius:0; display:flex; flex-direction:column; gap:6px;">
      <div style="font-size:0.76rem; font-weight:900; color:#111111;">연결할 질문 선택 (미연결 · 복수 선택)</div>
      <div style="display:flex; flex-direction:column; gap:4px; max-height:170px; overflow-y:auto;">
        ${itemsHtml}
      </div>
      <div class="row-actions" style="gap:6px; justify-content:flex-end;">
        <button type="button" class="btn sm" style="padding:3px 9px; font-size:0.72rem; background:#ffe666; color:#111111; border:1.5px solid #111111; border-radius:0;" onclick="submitInlineQuestionLinks('${escapeHtml(sch.id)}', '${escapeHtml(occurrenceDate || sch.date)}', '${escapeHtml(computedRound || '')}')">연결 저장</button>
        <button type="button" class="btn sm" style="padding:3px 9px; font-size:0.72rem; background:#ffffff; color:#111111; border:1.5px solid #111111; border-radius:0;" onclick="cancelScheduleQuestionLinker()">취소</button>
      </div>
    </div>
  `;
}

function renderDayScheduleList() {
  const listEl = document.getElementById('dayScheduleList');
  if (!listEl) return;

  const targetDate = AppState.selectedDate || getTodayKstDateStr();
  const occs = getSchedulesForDate(targetDate);

  if (!occs.length) {
    listEl.innerHTML = `<div style="font-size:0.78rem; font-weight:700; color:#111111; background:#fffdf8; border:1.5px dashed #111111; border-radius:0; padding:8px 10px;">등록된 일정이 없습니다.</div>`;
    return;
  }

  listEl.innerHTML = occs.map(occ => {
    const sch = occ.schedule;
    const isEditing = String(AppState.editingScheduleId || '') === String(sch.id);
    const formattedRound = String(occ.computedRound || '').trim();
    const roundTitleAttr = isAutoRoundSchedule(sch) ? ' title="일정 순서 기준 자동 계산"' : '';
    const roundBadge = formattedRound
      ? `<span class="pill round"${roundTitleAttr} style="background:#ffe666; color:#111111; border:1.5px solid #111111; border-radius:0;">${escapeHtml(formattedRound)}</span>`
      : '';
    const timeText = sch.time ? ` · ${escapeHtml(sch.time)}` : '';
    const repeatDays = getNormalizedRepeatDays(sch.repeatDays);
    const repeatEndPart = repeatDays.length && sch.repeatEndDate
      ? ` ~ ${escapeHtml(normalizeIso10(sch.repeatEndDate))}`
      : '';
    const repeatText = repeatDays.length
      ? ` · 반복(${repeatDays.map(d => WEEKDAY_LABELS[d]).join(',')}${repeatEndPart})`
      : '';

    const linkedQuestions = getLinkedQuestionsForSchedule(sch, occ.occurrenceDate);
    const inlineLinkerHtml = buildInlineLinkerPanelHtml(sch, occ.occurrenceDate, formattedRound);

    const linkedHtml = `
      <div class="sch-linked-questions-box">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:6px;">
          <strong style="font-size:0.75rem; color:#111111;">연결된 질문 (${linkedQuestions.length})</strong>
          <button type="button" class="btn sm" style="padding:2px 6px; font-size:0.68rem; background:#ffe666; color:#111111; border:1.5px solid #111111; border-radius:0;" onclick="openScheduleQuestionLinker('${escapeHtml(sch.id)}', '${escapeHtml(occ.occurrenceDate)}', '${escapeHtml(formattedRound)}')">+ 질문 연결</button>
        </div>
        ${linkedQuestions.length ? linkedQuestions.map(q => `
          <div class="sch-linked-q-item">
            <button type="button" class="sch-linked-q-link" onclick="jumpToPost('${escapeHtml(q.id)}', 'questions')">Q. ${escapeHtml(q.title || String(q.content || '').slice(0, 40))}</button>
            <button type="button" class="btn sm red" style="padding:1px 6px; font-size:0.66rem; background:#ffe5e5; color:#111111; border:1.5px solid #ff5252; border-radius:0;" onclick="unlinkQuestionFromSchedule('${escapeHtml(sch.id)}', '${escapeHtml(q.id)}')">해제</button>
          </div>
        `).join('') : '<span style="font-size:0.72rem; font-weight:700; color:#444444;">연결된 질문이 없습니다.</span>'}
        ${inlineLinkerHtml}
      </div>
    `;

    return `
      <div class="sch-card ${isEditing ? 'is-highlight' : ''}">
        <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:6px; flex-wrap:wrap;">
          <div style="min-width:0;">
            <span class="pill" style="background:#111111; color:#ffffff; border:1.5px solid #111111; border-radius:0;">${escapeHtml(sch.category || '스터디')}</span>
            ${roundBadge}
            <strong style="font-size:0.88rem; margin-left:4px; overflow-wrap:anywhere; color:#111111;">${escapeHtml(sch.title || '')}</strong>
            <div style="font-size:0.73rem; font-weight:700; color:#333333; margin-top:2px;">${escapeHtml(occ.occurrenceDate)}${timeText}${repeatText}</div>
          </div>
          <div class="row-actions" style="gap:4px;">
            <button type="button" class="btn sm" style="padding:2px 7px; font-size:0.72rem; background:#ffffff; color:#111111; border:1.5px solid #111111; border-radius:0;" onclick="editScheduleById('${escapeHtml(sch.id)}')">수정</button>
            <button type="button" class="btn sm red" style="padding:2px 7px; font-size:0.72rem; background:#ffe5e5; color:#111111; border:1.5px solid #ff5252; border-radius:0;" onclick="deleteScheduleById('${escapeHtml(sch.id)}')">삭제</button>
          </div>
        </div>
        ${sch.memo ? `<div style="font-size:0.78rem; font-weight:700; color:#111111; white-space:pre-line; overflow-wrap:anywhere;">${escapeHtml(sch.memo)}</div>` : ''}
        ${linkedHtml}
      </div>
    `;
  }).join('');
}

function startNewSchedule() {
  AppState.editingScheduleId = null;
  const idEl = document.getElementById('schId');
  const dateEl = document.getElementById('schDate');
  const timeEl = document.getElementById('schTime');
  const catEl = document.getElementById('schCategory');
  const roundEl = document.getElementById('schRound');
  const titleEl = document.getElementById('schTitle');
  const endEl = document.getElementById('schRepeatEnd');
  const memoEl = document.getElementById('schMemo');
  const saveBtn = document.getElementById('schSaveBtn');

  if (idEl) idEl.value = '';
  if (dateEl) dateEl.value = AppState.selectedDate || getTodayKstDateStr();
  if (timeEl) timeEl.value = '';
  if (catEl) catEl.value = '스터디';
  if (roundEl) roundEl.value = '';
  if (titleEl) titleEl.value = '';
  if (endEl) endEl.value = '';
  if (memoEl) memoEl.value = '';
  if (saveBtn) saveBtn.textContent = '일정 저장';

  document.querySelectorAll('#repeatWeekdayChecks input[type="checkbox"]').forEach(cb => {
    cb.checked = false;
  });
  refreshRoundDropdowns();
  renderDayScheduleList();
}

function editScheduleById(schId) {
  const sch = (AppState.schedules || []).find(s => String(s.id) === String(schId));
  if (!sch) return;

  AppState.editingScheduleId = sch.id;
  AppState.linkingSchedule = null;

  const idEl = document.getElementById('schId');
  const dateEl = document.getElementById('schDate');
  const timeEl = document.getElementById('schTime');
  const catEl = document.getElementById('schCategory');
  const titleEl = document.getElementById('schTitle');
  const endEl = document.getElementById('schRepeatEnd');
  const memoEl = document.getElementById('schMemo');
  const saveBtn = document.getElementById('schSaveBtn');

  if (idEl) idEl.value = sch.id;
  if (dateEl) dateEl.value = normalizeIso10(sch.date) || normalizeIso10(AppState.selectedDate) || getTodayKstDateStr();
  if (timeEl) timeEl.value = sch.time || '';
  if (catEl) catEl.value = sch.category || '스터디';
  if (titleEl) titleEl.value = sch.title || '';
  if (endEl) endEl.value = normalizeIso10(sch.repeatEndDate);
  if (memoEl) memoEl.value = sch.memo || '';
  if (saveBtn) saveBtn.textContent = '수정 저장';

  const repeatSet = new Set(getNormalizedRepeatDays(sch.repeatDays));
  document.querySelectorAll('#repeatWeekdayChecks input[type="checkbox"]').forEach(cb => {
    cb.checked = repeatSet.has(Number(cb.value));
  });

  refreshRoundDropdowns();
  renderDayScheduleList();
}

async function handleSaveSchedule(event) {
  event.preventDefault();
  const id = document.getElementById('schId')?.value.trim() || '';
  const date = normalizeIso10(document.getElementById('schDate')?.value);
  const time = document.getElementById('schTime')?.value.trim() || '';
  const category = document.getElementById('schCategory')?.value || '스터디';
  const rawRoundLabel = String(document.getElementById('schRound')?.value || '').trim();
  const title = document.getElementById('schTitle')?.value.trim() || '';
  const repeatEndDate = normalizeIso10(document.getElementById('schRepeatEnd')?.value);
  const memo = document.getElementById('schMemo')?.value.trim() || '';

  const repeatDays = Array.from(document.querySelectorAll('#repeatWeekdayChecks input[type="checkbox"]:checked'))
    .map(cb => Number(cb.value))
    .filter(n => Number.isInteger(n) && n >= 0 && n <= 6)
    .sort((a, b) => a - b);

  if (!title || !date) {
    alert('제목과 날짜를 입력해 주세요.');
    return;
  }

  if (repeatDays.length && repeatEndDate && compareIsoDate(repeatEndDate, date) < 0) {
    alert('반복 종료일은 시작일보다 빠를 수 없습니다.');
    document.getElementById('schRepeatEnd')?.focus({ preventScroll: true });
    return;
  }

  const isStudy = isStudyScheduleItem({ category, title });
  const keepCustomRound = isStudy && repeatDays.length === 0 && isCustomNonNumericRound(rawRoundLabel);
  const roundLabelToSave = keepCustomRound ? rawRoundLabel : '';

  const existingSch = id
    ? (AppState.schedules || []).find(s => String(s?.id || '') === String(id))
    : null;
  const actionLabel = id ? '일정 수정 중...' : '일정 등록 중...';

  const btn = document.getElementById('schSaveBtn');
  if (btn) btn.disabled = true;

  try {
    await window.withScreenLoading(actionLabel, async () => {
      const res = await callStudyApi('saveSchedule', {
        id,
        date,
        time,
        category,
        roundLabel: roundLabelToSave,
        title,
        repeatDays,
        repeatEndDate,
        memo,
        linkedQuestionIds: parseLinkedQuestionIds(existingSch?.linkedQuestionIds),
        linkedQuestionsByDate: parseLinkedQuestionsByDate(existingSch?.linkedQuestionsByDate)
      });

      if (res.schedule) {
        const hasReturnedLinks = Array.isArray(res.schedule.linkedQuestionIds)
          || (typeof res.schedule.linkedQuestionIds === 'string' && res.schedule.linkedQuestionIds.trim() !== '');
        const hasReturnedMap = Boolean(res.schedule.linkedQuestionsByDate && typeof res.schedule.linkedQuestionsByDate === 'object');
        const savedSch = Object.assign({}, res.schedule, {
          linkedQuestionIds: hasReturnedLinks
            ? parseLinkedQuestionIds(res.schedule.linkedQuestionIds)
            : parseLinkedQuestionIds(existingSch?.linkedQuestionIds),
          linkedQuestionsByDate: hasReturnedMap
            ? parseLinkedQuestionsByDate(res.schedule.linkedQuestionsByDate)
            : parseLinkedQuestionsByDate(existingSch?.linkedQuestionsByDate)
        });
        const idx = (AppState.schedules || []).findIndex(s => String(s.id) === String(savedSch.id));
        if (idx >= 0) {
          AppState.schedules[idx] = savedSch;
        } else {
          AppState.schedules.push(savedSch);
        }
      }

      syncScheduleAutoRoundMetadata();

      const { schedulesKey } = getScopedCacheKeys();
      writeJsonStorage(schedulesKey, AppState.schedules);

      AppState.selectedDate = date;
      const savedDt = parseIsoDateLocal(date);
      if (savedDt) {
        AppState.calYear = savedDt.getFullYear();
        AppState.calMonth = savedDt.getMonth();
      }
      AppState.editingScheduleId = null;
      startNewSchedule();

      window.updateScreenLoadingText?.('목록 새로고침 중...');
      try {
        await refreshPostsOnly();
      } catch (refreshErr) {
        console.warn('일정 저장 후 게시물 새로고침 경고:', refreshErr);
      }

      syncQuestionClassificationMetadata();
      refreshPostScheduleDropdown();
      refreshRoundDropdowns();
      renderCalendar();
      window.renderFeed?.();
      window.renderFeedOnly?.();
      window.renderQuestionsOnly?.();
      window.updateUnansweredBadge?.();
    });
  } catch (err) {
    alert(err.message || '일정 저장에 실패했습니다.');
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function deleteScheduleById(schId) {
  if (!confirm('일정을 삭제하시겠습니까?')) return;
  try {
    await window.withScreenLoading('일정 삭제 중...', async () => {
      await callStudyApi('deleteSchedule', { id: schId });
      const delIdStr = String(schId || '').trim();
      AppState.schedules = (AppState.schedules || []).filter(s => String(s.id) !== delIdStr);

      (AppState.posts || []).forEach(p => {
        if (!p || !p.scheduleId) return;
        const remainingIds = String(p.scheduleId)
          .split(',')
          .map(s => s.trim())
          .filter(id => id && id !== delIdStr);
        p.scheduleId = remainingIds.join(',');
      });

      syncScheduleAutoRoundMetadata();

      const { schedulesKey, postsKey } = getScopedCacheKeys();
      writeJsonStorage(schedulesKey, AppState.schedules);
      writeJsonStorage(postsKey, AppState.posts);

      if (String(AppState.editingScheduleId || '') === delIdStr) {
        startNewSchedule();
      }
      if (AppState.linkingSchedule && String(AppState.linkingSchedule.scheduleId) === delIdStr) {
        AppState.linkingSchedule = null;
      }

      window.updateScreenLoadingText?.('목록 새로고침 중...');
      try {
        await refreshPostsOnly();
      } catch (refreshErr) {
        console.warn('일정 삭제 후 게시물 새로고침 경고:', refreshErr);
      }

      syncQuestionClassificationMetadata();
      refreshPostScheduleDropdown();
      refreshRoundDropdowns();
      renderCalendar();
      window.renderFeed?.();
      window.renderFeedOnly?.();
      window.renderQuestionsOnly?.();
      window.updateUnansweredBadge?.();
    });
  } catch (err) {
    alert(err.message || '일정 삭제에 실패했습니다.');
  }
}

function openScheduleQuestionLinker(scheduleId, occurrenceDate, roundLabel) {
  const sch = (AppState.schedules || []).find(s => String(s.id) === String(scheduleId));
  if (!sch) return;

  if (AppState.linkingSchedule && String(AppState.linkingSchedule.scheduleId) === String(scheduleId)) {
    AppState.linkingSchedule = null;
  } else {
    const targetDate = normalizeIso10(occurrenceDate) || normalizeIso10(sch.date);
    AppState.linkingSchedule = {
      scheduleId: sch.id,
      occurrenceDate: targetDate,
      roundLabel: getComputedRoundForScheduleDate(sch, targetDate) || normalizeRoundLabel(roundLabel || '')
    };
  }
  renderDayScheduleList();
}

function cancelScheduleQuestionLinker() {
  AppState.linkingSchedule = null;
  renderDayScheduleList();
}

async function submitInlineQuestionLinks(scheduleId, occurrenceDate, roundLabel) {
  const sch = (AppState.schedules || []).find(s => String(s.id) === String(scheduleId));
  if (!sch) return;

  const box = document.getElementById(`inlineLinkerBox_${String(scheduleId)}`);
  const checkedBoxes = box
    ? Array.from(box.querySelectorAll('input.js-linker-q-cb:checked'))
    : [];
  const newlyPickedIds = checkedBoxes.map(cb => String(cb.value)).filter(Boolean);

  if (!newlyPickedIds.length) {
    alert('연결할 질문을 하나 이상 선택해 주세요.');
    return;
  }

  const alreadyLinkedElsewhere = newlyPickedIds.filter(qId => {
    const post = (AppState.posts || []).find(p => String(p?.id || '').trim() === qId);
    if (!post) return false;
    return getLinkedSchedulesForQuestionRaw(post).some(s => String(s?.id || '').trim() !== String(scheduleId));
  });
  if (alreadyLinkedElsewhere.length) {
    const titles = alreadyLinkedElsewhere.map(qId => {
      const post = (AppState.posts || []).find(p => String(p?.id || '').trim() === qId);
      return `"${post?.title || qId}"`;
    }).join(', ');
    alert(`이미 다른 일정에 연결된 질문입니다: ${titles}\n질문당 1개 일정만 연결할 수 있습니다.`);
    renderDayScheduleList();
    return;
  }

  const targetDate = normalizeIso10(occurrenceDate) || getFirstOccurrenceDateForSchedule(sch) || normalizeIso10(sch.date);
  const existingForDate = getLinkedQuestionIdsForDate(sch, targetDate);
  const chosenIds = Array.from(new Set([...existingForDate, ...newlyPickedIds]));
  const nextDateMap = parseLinkedQuestionsByDate(sch.linkedQuestionsByDate);
  if (targetDate) nextDateMap[targetDate] = chosenIds;
  const resolvedRound = getComputedRoundForScheduleDate(sch, targetDate) || normalizeRoundLabel(roundLabel || '');
  const panelButtons = box ? Array.from(box.querySelectorAll('button')) : [];
  panelButtons.forEach(b => { b.disabled = true; });

  try {
    await window.withScreenLoading('질문 연결 중...', async () => {
      const res = await callStudyApi('linkQuestionsToSchedule', {
        scheduleId,
        questionIds: chosenIds,
        targetDate,
        occurrenceDate: targetDate,
        linkedQuestionsByDate: nextDateMap,
        roundLabel: resolvedRound
      });
      const hasReturnedMap = Boolean(res.linkedQuestionsByDate && typeof res.linkedQuestionsByDate === 'object');
      sch.linkedQuestionsByDate = hasReturnedMap
        ? parseLinkedQuestionsByDate(res.linkedQuestionsByDate)
        : nextDateMap;
      const hasReturnedLinks = Array.isArray(res.linkedQuestionIds)
        || (typeof res.linkedQuestionIds === 'string' && res.linkedQuestionIds.trim() !== '');
      sch.linkedQuestionIds = hasReturnedLinks
        ? parseLinkedQuestionIds(res.linkedQuestionIds)
        : flattenLinkedQuestionsByDate(sch.linkedQuestionsByDate);

      newlyPickedIds.forEach(qId => {
        const post = (AppState.posts || []).find(p => String(p?.id || '').trim() === qId);
        if (post) {
          post.scheduleId = String(scheduleId);
          if (targetDate) post.scheduleDate = targetDate;
        }
      });

      const { schedulesKey, postsKey } = getScopedCacheKeys();
      writeJsonStorage(schedulesKey, AppState.schedules);
      writeJsonStorage(postsKey, AppState.posts);
      AppState.linkingSchedule = null;

      window.updateScreenLoadingText?.('목록 새로고침 중...');
      try {
        await refreshPostsOnly();
      } catch (refreshErr) {
        console.warn('질문 연결 후 게시물 새로고침 경고:', refreshErr);
      }

      syncQuestionClassificationMetadata();
      renderCalendar();
      window.renderFeed?.();
      window.renderFeedOnly?.();
      window.renderQuestionsOnly?.();
      window.updateUnansweredBadge?.();
    });
  } catch (err) {
    alert(err.message || '질문 연결에 실패했습니다.');
  } finally {
    panelButtons.forEach(b => { if (b.isConnected) b.disabled = false; });
  }
}

async function unlinkQuestionFromSchedule(scheduleId, questionId, occurrenceDate = '') {
  const post = (AppState.posts || []).find(p => String(p?.id || '') === String(questionId));
  const otherSchedules = post
    ? getLinkedSchedulesForQuestionRaw(post).filter(s => String(s?.id || '').trim() !== String(scheduleId))
    : [];
  const confirmMsg = otherSchedules.length > 0
    ? `질문 연결을 해제하시겠습니까?\n(중복 연결된 다른 일정 ${otherSchedules.length}개는 별도로 해제해 주세요.)`
    : '질문 연결을 해제하시겠습니까?';

  if (!confirm(confirmMsg)) return;
  try {
    await window.withScreenLoading('질문 연결 해제 중...', async () => {
      const targetDate = normalizeIso10(occurrenceDate) || normalizeIso10(AppState.selectedDate);
      const res = await callStudyApi('unlinkQuestionFromSchedule', {
        scheduleId,
        questionId,
        targetDate,
        occurrenceDate: targetDate
      });
      const sch = (AppState.schedules || []).find(s => String(s.id) === String(scheduleId));
      if (sch) {
        if (res.linkedQuestionsByDate && typeof res.linkedQuestionsByDate === 'object') {
          sch.linkedQuestionsByDate = parseLinkedQuestionsByDate(res.linkedQuestionsByDate);
        } else if (targetDate && sch.linkedQuestionsByDate) {
          const nextMap = parseLinkedQuestionsByDate(sch.linkedQuestionsByDate);
          if (Array.isArray(nextMap[targetDate])) {
            nextMap[targetDate] = nextMap[targetDate].filter(id => String(id) !== String(questionId));
            if (!nextMap[targetDate].length) delete nextMap[targetDate];
          }
          sch.linkedQuestionsByDate = nextMap;
        }
        const hasReturnedLinks = Array.isArray(res.linkedQuestionIds)
          || (typeof res.linkedQuestionIds === 'string' && res.linkedQuestionIds.trim() !== '');
        sch.linkedQuestionIds = hasReturnedLinks
          ? parseLinkedQuestionIds(res.linkedQuestionIds)
          : flattenLinkedQuestionsByDate(sch.linkedQuestionsByDate).length
            ? flattenLinkedQuestionsByDate(sch.linkedQuestionsByDate)
            : parseLinkedQuestionIds(sch.linkedQuestionIds).filter(id => String(id) !== String(questionId));
      }

      const targetPost = (AppState.posts || []).find(p => String(p?.id || '') === String(questionId));
      if (targetPost) {
        const remainingIds = String(targetPost.scheduleId || '')
          .split(',')
          .map(s => s.trim())
          .filter(id => id && id !== String(scheduleId));
        targetPost.scheduleId = remainingIds.join(',');
      }

      const { schedulesKey, postsKey } = getScopedCacheKeys();
      writeJsonStorage(schedulesKey, AppState.schedules);
      writeJsonStorage(postsKey, AppState.posts);

      window.updateScreenLoadingText?.('목록 새로고침 중...');
      try {
        await refreshPostsOnly();
      } catch (refreshErr) {
        console.warn('질문 연결 해제 후 게시물 새로고침 경고:', refreshErr);
      }

      syncQuestionClassificationMetadata();
      renderCalendar();
      window.renderFeed?.();
      window.renderFeedOnly?.();
      window.renderQuestionsOnly?.();
      window.updateUnansweredBadge?.();
    });
  } catch (err) {
    alert(err.message || '질문 연결 해제에 실패했습니다.');
  }
}

window.renderCalendar = renderCalendar;
window.selectCalendarDate = selectCalendarDate;
window.shiftMonth = shiftMonth;
window.goToday = goToday;
window.startNewSchedule = startNewSchedule;
window.editScheduleById = editScheduleById;
window.handleSaveSchedule = handleSaveSchedule;
window.deleteScheduleById = deleteScheduleById;
window.openScheduleQuestionLinker = openScheduleQuestionLinker;
window.cancelScheduleQuestionLinker = cancelScheduleQuestionLinker;
window.submitInlineQuestionLinks = submitInlineQuestionLinks;
window.unlinkQuestionFromSchedule = unlinkQuestionFromSchedule;
window.syncScheduleDateFromSelect = syncScheduleDateFromSelect;
window.refreshRoundDropdowns = refreshRoundDropdowns;

/* ==========================================================================
   미니 타이머 (우측 메모 동행 + 세로 화면 스크롤 상단 바)
   ========================================================================== */

let floatingTimerTickId = null;
let floatingTimerLastMs = 0;

function formatClockSec(sec) {
  const total = Math.max(0, Math.floor(Number(sec || 0)));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function syncMiniTimerUi() {
  const cs = AppState.clockState;
  const displaySec = cs.mode === 'stopwatch' ? cs.elapsedSec : cs.remainingSec;
  const formatted = formatClockSec(displaySec);

  const timeEl = document.getElementById('miniTimerDisplay');
  if (timeEl) timeEl.textContent = formatted;

  const modeBadge = document.getElementById('miniTimerModeBtn');
  if (modeBadge) {
    modeBadge.textContent = cs.mode === 'stopwatch' ? '스톱워치' : '타이머';
  }

  const toggleBtn = document.getElementById('miniTimerToggleBtn');
  if (toggleBtn) {
    toggleBtn.textContent = cs.running ? '일시정지' : '시작';
  }

  const topBarTimerBtn = document.getElementById('portraitBarTimerBtn');
  if (topBarTimerBtn) {
    topBarTimerBtn.textContent = `타이머 ${formatted}`;
    topBarTimerBtn.classList.toggle('is-active', AppState.activeView === 'timer' || cs.running);
  }
}

function stepFloatingClock() {
  const cs = AppState.clockState;
  const now = Date.now();
  if (!cs.running) {
    floatingTimerLastMs = now;
    return;
  }
  if (!floatingTimerLastMs) {
    floatingTimerLastMs = now;
  }
  const deltaSec = Math.floor((now - floatingTimerLastMs) / 1000);
  if (deltaSec >= 1) {
    floatingTimerLastMs += deltaSec * 1000;
    if (cs.mode === 'stopwatch') {
      cs.elapsedSec += deltaSec;
    } else {
      cs.remainingSec = Math.max(0, cs.remainingSec - deltaSec);
      if (cs.remainingSec === 0) {
        cs.running = false;
      }
    }
    syncMiniTimerUi();
    window.renderClockDisplay?.();
  }
}

function ensureFloatingClockLoop() {
  if (floatingTimerTickId) return;
  floatingTimerLastMs = Date.now();
  floatingTimerTickId = window.setInterval(stepFloatingClock, 250);
}

function toggleMiniTimerRunning() {
  const cs = AppState.clockState;
  if (!cs.running && cs.mode === 'timer' && cs.remainingSec <= 0) {
    cs.remainingSec = 150;
  }
  cs.running = !cs.running;
  floatingTimerLastMs = Date.now();
  ensureFloatingClockLoop();
  syncMiniTimerUi();
  window.renderClockDisplay?.();
}

function resetMiniTimer() {
  const cs = AppState.clockState;
  cs.running = false;
  if (cs.mode === 'stopwatch') {
    cs.elapsedSec = 0;
    cs.laps = [];
  } else {
    cs.remainingSec = 150;
  }
  floatingTimerLastMs = Date.now();
  syncMiniTimerUi();
  window.renderClockDisplay?.();
}

function toggleMiniTimerMode() {
  const cs = AppState.clockState;
  cs.running = false;
  cs.mode = cs.mode === 'timer' ? 'stopwatch' : 'timer';
  if (cs.mode === 'timer' && cs.remainingSec <= 0) {
    cs.remainingSec = 150;
  }
  syncMiniTimerUi();
  window.renderClockDisplay?.();
}

function setMiniTimerPreset(sec) {
  const cs = AppState.clockState;
  cs.mode = 'timer';
  cs.remainingSec = Math.max(10, Number(sec || 150));
  floatingTimerLastMs = Date.now();
  syncMiniTimerUi();
  window.renderClockDisplay?.();
}

window.toggleMiniTimerRunning = toggleMiniTimerRunning;
window.resetMiniTimer = resetMiniTimer;
window.toggleMiniTimerMode = toggleMiniTimerMode;
window.setMiniTimerPreset = setMiniTimerPreset;
window.syncMiniTimerUi = syncMiniTimerUi;

function ensureFloatingMiniTimerInMemoCol() {
  const col = document.getElementById('memoFloatingCol');
  if (!col || document.getElementById('floatingMiniTimerWidget')) return;

  const widget = document.createElement('div');
  widget.id = 'floatingMiniTimerWidget';
  widget.style.cssText = [
    'margin-top:12px',
    'padding:10px 12px',
    'background:#fffdf8',
    'border:2px solid #111111',
    'border-radius:0',
    'box-shadow:3px 3px 0 #111111',
    'display:flex',
    'flex-direction:column',
    'gap:8px'
  ].join(';');

  widget.innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:center; gap:6px;">
      <button type="button" id="miniTimerModeBtn" class="btn sm" style="padding:2px 7px; font-size:0.72rem; font-weight:800; background:#ffffff; color:#111111; border:1.5px solid #111111; border-radius:0;" onclick="toggleMiniTimerMode()">타이머</button>
      <span id="miniTimerDisplay" style="font-size:1.15rem; font-weight:900; letter-spacing:0.04em; font-variant-numeric:tabular-nums; color:#111111;">02:30</span>
    </div>
    <div style="display:flex; gap:4px; flex-wrap:wrap;">
      <button type="button" id="miniTimerToggleBtn" class="btn sm" style="flex:1; padding:3px 6px; font-size:0.74rem; font-weight:800; background:#ffe666; color:#111111; border:1.5px solid #111111; border-radius:0;" onclick="toggleMiniTimerRunning()">시작</button>
      <button type="button" class="btn sm" style="padding:3px 6px; font-size:0.74rem; font-weight:800; background:#ffffff; color:#111111; border:1.5px solid #111111; border-radius:0;" onclick="resetMiniTimer()">초기화</button>
      <button type="button" class="btn sm" style="padding:3px 6px; font-size:0.72rem; font-weight:800; background:#ffffff; color:#111111; border:1.5px solid #111111; border-radius:0;" onclick="setMiniTimerPreset(150)">2:30</button>
      <button type="button" class="btn sm" style="padding:3px 6px; font-size:0.72rem; font-weight:800; background:#ffffff; color:#111111; border:1.5px solid #111111; border-radius:0;" onclick="setMiniTimerPreset(300)">5:00</button>
    </div>
  `;

  col.appendChild(widget);
  ensureFloatingClockLoop();
  syncMiniTimerUi();
}

/* ==========================================================================
   뷰 전환 & 점프 내비게이션 & 우측 메모 스크롤 추종 & 세로 화면 스크롤 상단 바
   ========================================================================== */

const VIEW_IDS = ['view-feed', 'view-feedonly', 'view-questions', 'view-myfeedback', 'view-timer'];
let isTopUtilityBarShown = false;
let lastTopBarIsPortrait = false;

function isPortraitLongScreen() {
  return window.matchMedia('(max-width: 768px), (max-aspect-ratio: 20/23)').matches;
}

function getCurrentScrollTop() {
  return window.scrollY || window.pageYOffset || document.documentElement.scrollTop || 0;
}

function focusMemoSection() {
  const memoCol = document.getElementById('memoFloatingCol');
  const memoTarget = memoCol || document.querySelector('.memo-panel, #memoList, #tempMemoList');
  if (memoTarget) {
    memoTarget.scrollIntoView({ behavior: 'smooth', block: 'start' });
    const input = memoTarget.querySelector('textarea, input[type="text"]');
    if (input) {
      setTimeout(() => input.focus({ preventScroll: true }), 220);
    }
  }
}

window.focusMemoSection = focusMemoSection;

function ensurePortraitTopUtilityBar() {
  const bar = document.getElementById('portraitTopUtilityBar');
  if (!bar) return;

  const isPortrait = isPortraitLongScreen();
  const scrollTop = getCurrentScrollTop();
  const shouldShow = isTopUtilityBarShown ? scrollTop > 70 : scrollTop > 120;
  if (shouldShow === isTopUtilityBarShown && isPortrait === lastTopBarIsPortrait) return;

  isTopUtilityBarShown = shouldShow;
  lastTopBarIsPortrait = isPortrait;
  document.body.classList.toggle('has-portrait-top-bar', isPortrait && shouldShow);
  document.body.classList.toggle('show-top-utility-bar', !isPortrait && shouldShow);
  syncMiniTimerUi();
}

function switchView(viewName, triggerBtn = null, options = {}) {
  const nextView = VIEW_IDS.includes(`view-${viewName}`) ? viewName : 'feed';
  AppState.activeView = nextView;

  if (!options.skipSave) {
    window.ImyongHub?.saveViewState?.({ activeView: nextView });
  }

  VIEW_IDS.forEach(id => {
    const sec = document.getElementById(id);
    if (!sec) return;
    if (id === `view-${nextView}`) {
      sec.classList.remove('hidden-view');
    } else {
      sec.classList.add('hidden-view');
    }
  });

  document.querySelectorAll('.nav-card-btn').forEach(btn => {
    btn.classList.toggle('is-active', btn.dataset.view === nextView);
  });
  if (triggerBtn && triggerBtn.classList) {
    triggerBtn.classList.add('is-active');
  }

  if (nextView === 'feed') {
    window.renderFeed?.();
  } else if (nextView === 'feedonly') {
    window.renderFeedOnly?.();
  } else if (nextView === 'questions') {
    window.renderQuestionsOnly?.();
  } else if (nextView === 'myfeedback') {
    window.renderMyFeedback?.();
  } else if (nextView === 'timer') {
    window.renderClockDisplay?.();
  }

  syncMiniTimerUi();
  requestAnimationFrame(() => {
    expandAllAnswerTextareas();
    window.enhanceQuestionAnswerEditors?.();
  });
}

function jumpToPost(postId, preferredView = null) {
  const targetId = String(postId || '');
  const post = (AppState.posts || []).find(p => String(p.id) === targetId);
  if (!post) return;

  let targetView = preferredView;
  if (!targetView) {
    targetView = String(post?.category || '').trim() === '질문' ? 'questions' : 'feed';
  }
  if (targetView === 'feed' && AppState.feedCategory !== 'ALL' && AppState.feedCategory !== post.category) {
    AppState.feedCategory = 'ALL';
    document.querySelectorAll('[data-cat]').forEach(b => b.classList.toggle('is-active', b.dataset.cat === 'ALL'));
  }

  const navBtn = document.querySelector(`.nav-card-btn[data-view="${targetView}"]`);
  switchView(targetView, navBtn);

  setTimeout(() => {
    const card = document.querySelector(`[data-post-card-id="${CSS.escape(targetId)}"]`);
    if (card) {
      card.scrollIntoView({ behavior: 'smooth', block: 'center' });
      card.classList.add('is-jump-target');
      setTimeout(() => card.classList.remove('is-jump-target'), 1800);
    }
  }, 80);
}

function initFloatingMemoColumn() {
  const col = document.getElementById('memoFloatingCol');
  const grid = document.getElementById('workspaceGrid');
  ensureFloatingMiniTimerInMemoCol();
  ensurePortraitTopUtilityBar();

  const updateFollow = () => {
    ensureFloatingMiniTimerInMemoCol();
    ensurePortraitTopUtilityBar();

    const hasTopBar =
      document.body.classList.contains('has-portrait-top-bar') ||
      document.body.classList.contains('show-top-utility-bar');
    const topBarOffset = hasTopBar ? 54 : 18;

    if (!col || !grid || window.innerWidth <= 980) {
      if (col) {
        col.style.transform = 'none';
        col.classList.remove('is-following');
      }
      return;
    }

    const gridRect = grid.getBoundingClientRect();
    const colHeight = col.offsetHeight;
    const gridHeight = grid.offsetHeight;

    let clamped = 0;
    if (gridHeight > colHeight + 24) {
      const rawShift = Math.max(0, -gridRect.top + topBarOffset);
      const maxShift = Math.max(0, gridHeight - colHeight);
      clamped = Math.min(rawShift, maxShift);
    }

    col.style.transform = `translateY(${clamped}px)`;
    col.classList.toggle('is-following', clamped > 4);
  };

  window.addEventListener('scroll', updateFollow, { passive: true });
  window.addEventListener('resize', updateFollow, { passive: true });
  setTimeout(updateFollow, 150);
}

/* ==========================================================================
   전체 데이터 로드 · 자동 백그라운드 새로고침 · 우하단 토스트
   ========================================================================== */

function getCurrentMemoOwnerKey() {
  const s = AppState.session || window.ImyongHub?.getSession?.() || {};
  const rawId = String(s.userId || s.name || '').trim();
  return rawId || 'guest_only';
}

function getScopedCacheKeys() {
  const ownerKey = getCurrentMemoOwnerKey();
  return {
    ownerKey,
    postsKey: `study_posts_cache_v1__${ownerKey}`,
    schedulesKey: `study_schedules_cache_v1__${ownerKey}`,
    memosKey: `personal_memos_v1__${ownerKey}`
  };
}

function normalizeMemoBundle(rawData, ownerKey) {
  let parsed = rawData;
  if (typeof parsed === 'string' && parsed.trim()) {
    try {
      parsed = JSON.parse(parsed);
    } catch (_) {
      parsed = null;
    }
  }

  const filterOwned = (arr) => {
    if (!Array.isArray(arr)) return [];
    const out = [];
    arr.forEach((item, idx) => {
      if (typeof item === 'string') {
        const trimmed = item.trim();
        if (!trimmed) return;
        out.push({
          id: `memo_legacy_${idx}`,
          text: trimmed,
          content: trimmed,
          ownerId: ownerKey
        });
        return;
      }
      if (!item || typeof item !== 'object') return;
      const itemOwner = String(item.ownerId || item.userId || item.authorId || '').trim();
      if (itemOwner && itemOwner !== ownerKey) return;
      out.push(Object.assign({}, item, { ownerId: ownerKey }));
    });
    return out;
  };

  if (Array.isArray(parsed)) {
    return {
      memos: filterOwned(parsed),
      tempMemos: []
    };
  }

  if (parsed && typeof parsed === 'object') {
    return {
      memos: filterOwned(parsed.memos),
      tempMemos: filterOwned(parsed.tempMemos)
    };
  }

  return { memos: [], tempMemos: [] };
}

function applySavedViewFromStorage() {
  const saved = window.ImyongHub?.getSavedViewState?.();
  if (saved && saved.activeView && VIEW_IDS.includes(`view-${saved.activeView}`)) {
    const btn = document.querySelector(`.nav-card-btn[data-view="${saved.activeView}"]`);
    switchView(saved.activeView, btn, { skipSave: true });
  }
}

function applyCachedSnapshotToUi() {
  const { ownerKey, postsKey, schedulesKey, memosKey } = getScopedCacheKeys();
  const cachedPosts = readJsonStorage(postsKey, null);
  const cachedSchedules = readJsonStorage(schedulesKey, null);
  const cachedMemos = readJsonStorage(memosKey, null);

  let renderedAny = false;
  if (Array.isArray(cachedPosts)) {
    AppState.posts = cachedPosts;
    renderedAny = true;
  }
  if (Array.isArray(cachedSchedules)) {
    AppState.schedules = cachedSchedules;
    renderedAny = true;
  }
  if (cachedMemos) {
    const norm = normalizeMemoBundle(cachedMemos, ownerKey);
    AppState.memos = norm.memos;
    AppState.tempMemos = norm.tempMemos;
    renderedAny = true;
  }

  if (!AppState.selectedDate) {
    AppState.selectedDate = getTodayKstDateStr();
    const dt = parseIsoDateLocal(AppState.selectedDate);
    if (dt) {
      AppState.calYear = dt.getFullYear();
      AppState.calMonth = dt.getMonth();
    }
  }

  if (renderedAny) {
    syncScheduleAutoRoundMetadata();
    syncQuestionClassificationMetadata();
    refreshRoundDropdowns();
    refreshPostScheduleDropdown();
    renderCalendar();
    window.renderFeed?.();
    window.renderFeedOnly?.();
    window.renderQuestionsOnly?.();
    window.renderMyFeedback?.();
    window.renderMemos?.();
    window.renderTempMemos?.();
    window.updateUnansweredBadge?.();
    applySavedViewFromStorage();
    requestAnimationFrame(() => {
      expandAllAnswerTextareas();
      renderMemoEditEditors();
      window.enhanceQuestionAnswerEditors?.();
    });
  }
  return renderedAny;
}

async function fetchInitialBundle() {
  const ownerKey = getCurrentMemoOwnerKey();

  const [postsRes, schRes, memoRes] = await Promise.all([
    callStudyApi('listPosts', { category: 'ALL' }),
    callStudyApi('listSchedules'),
    callStudyApi('loadUserData', { dataKey: 'personal_memos_v1', ownerUserId: ownerKey }).catch(err => {
      if (isAnyRedirectingToLogin() || isAuthExpiredResponse(err)) {
        forceRedirectToLogin();
        return new Promise(() => {});
      }
      return {};
    })
  ]);

  return {
    posts: Array.isArray(postsRes?.posts) ? postsRes.posts : [],
    schedules: Array.isArray(schRes?.schedules) ? schRes.schedules : [],
    itemsMap: (memoRes && typeof memoRes.items === 'object') ? memoRes.items : {}
  };
}

async function refreshPostsOnly() {
  if (isAnyRedirectingToLogin()) return;
  const { postsKey } = getScopedCacheKeys();
  const res = await callStudyApi('listPosts', { category: 'ALL' });
  if (isAnyRedirectingToLogin()) return;
  AppState.posts = Array.isArray(res?.posts) ? res.posts : [];
  syncQuestionClassificationMetadata();
  writeJsonStorage(postsKey, AppState.posts);
  refreshRoundDropdowns();
  window.updateUnansweredBadge?.();
}

async function refreshSchedulesOnly() {
  if (isAnyRedirectingToLogin()) return;
  const { schedulesKey } = getScopedCacheKeys();
  const res = await callStudyApi('listSchedules');
  if (isAnyRedirectingToLogin()) return;
  AppState.schedules = Array.isArray(res?.schedules) ? res.schedules : [];
  syncScheduleAutoRoundMetadata();
  syncQuestionClassificationMetadata();
  writeJsonStorage(schedulesKey, AppState.schedules);
  refreshPostScheduleDropdown();
  refreshRoundDropdowns();
}

async function refreshPersonalMemos() {
  const { ownerKey, memosKey } = getScopedCacheKeys();
  const cached = readJsonStorage(memosKey, null);

  if (cached) {
    const normCached = normalizeMemoBundle(cached, ownerKey);
    AppState.memos = normCached.memos;
    AppState.tempMemos = normCached.tempMemos;
    window.renderMemos?.();
    window.renderTempMemos?.();
  } else {
    AppState.memos = [];
    AppState.tempMemos = [];
  }

  try {
    const res = await callStudyApi('loadUserData', {
      dataKey: 'personal_memos_v1',
      ownerUserId: ownerKey
    });

    const itemsMap = (res && typeof res.items === 'object' && res.items) ? res.items : {};
    const candidateKeys = ['personal_memos_v1', 'imyong2_memos'];
    let pickedPayload = null;

    for (const k of candidateKeys) {
      const entry = itemsMap[k];
      if (!entry) continue;
      const entryUser = String(entry.userId || entry.ownerId || '').trim();
      if (entryUser && entryUser !== ownerKey) {
        continue;
      }
      if (entry.data !== undefined && entry.data !== null) {
        pickedPayload = entry.data;
        break;
      }
    }

    if (pickedPayload !== null) {
      const normalized = normalizeMemoBundle(pickedPayload, ownerKey);
      AppState.memos = normalized.memos;
      AppState.tempMemos = normalized.tempMemos;
      writeJsonStorage(memosKey, {
        ownerId: ownerKey,
        memos: AppState.memos,
        tempMemos: AppState.tempMemos
      });
    }
  } catch (err) {
    if (isAnyRedirectingToLogin() || isAuthExpiredResponse(err)) {
      forceRedirectToLogin();
      return;
    }
    console.warn('개인 메모 로드 실패:', err);
  }
}

let lastBundleSigs = { posts: '', schedules: '', memos: '' };
let bgRefreshTimerId = null;
let bgLastAttemptMs = 0;
let bgToastHideTimer = null;
let __userScrolledSinceLoad = false;
window.__userScrolledSinceLoad = false;

['wheel', 'touchmove', 'pointerdown'].forEach(evt => {
  window.addEventListener(evt, () => {
    __userScrolledSinceLoad = true;
    window.__userScrolledSinceLoad = true;
  }, { passive: true, once: true });
});

function formatNowHm() {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function showBgRefreshToast(message, variant = 'info', durationMs = 2000) {
  const el = document.getElementById('bgRefreshToast');
  if (!el) return;
  if (bgToastHideTimer) {
    clearTimeout(bgToastHideTimer);
    bgToastHideTimer = null;
  }
  el.textContent = String(message || '');
  el.className = 'is-show';
  if (variant === 'ok') el.classList.add('is-ok');
  if (variant === 'err') el.classList.add('is-err');

  if (durationMs > 0) {
    bgToastHideTimer = setTimeout(() => {
      el.classList.remove('is-show');
    }, durationMs);
  }
}

function isUserBusyForBgRefresh() {
  if (AppState.editingPostId || AppState.editingScheduleId || AppState.linkingSchedule || AppState.editingMemoState?.kind) {
    return true;
  }
  if (Object.values(window.__questionCardUiState || {}).some(s => s && s.editing)) {
    return true;
  }
  const active = document.activeElement;
  if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.tagName === 'SELECT' || active.isContentEditable)) {
    return true;
  }
  const openModalIds = [
    'topCalendarModal', 'topClockModal', 'topMemoModal',
    'questionAnswerModal', 'ocrModal', 'voiceRecorderModal',
    'filePreviewModal', 'passwordModal', 'clockBigModal'
  ];
  if (openModalIds.some(id => document.getElementById(id)?.style.display === 'flex')) {
    return true;
  }
  if (document.getElementById('qAdminAnswerBackdrop')?.classList.contains('is-open')) {
    return true;
  }
  const draftIds = ['postTitle', 'postContent', 'memoTitle', 'memoBody', 'tempMemoInput', 'schTitle', 'schMemo'];
  if (draftIds.some(id => String(document.getElementById(id)?.value || '').trim().length > 0)) {
    return true;
  }
  return false;
}

async function runBackgroundRefresh(force = false) {
  if (isAnyRedirectingToLogin() || !navigator.onLine) return;
  if (document.visibilityState !== 'visible') return;
  if (activeRefreshAllPromise) return;
  if (isUserBusyForBgRefresh()) return;

  const now = Date.now();
  if (!force && now - bgLastAttemptMs < 15000) return;
  bgLastAttemptMs = now;

  showBgRefreshToast('새로고침 중...', 'info', 0);
  try {
    await refreshAllData(false, {
      skipCacheApply: true,
      skipSavedView: true,
      silentBackground: true
    });
    showBgRefreshToast(`최신 상태 · ${formatNowHm()}`, 'ok', 2000);
  } catch (_) {
    showBgRefreshToast('새로고침 실패', 'err', 3000);
  }
}

function initBackgroundAutoRefresh() {
  if (bgRefreshTimerId) return;
  bgRefreshTimerId = window.setInterval(() => runBackgroundRefresh(false), 60000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') runBackgroundRefresh(false);
  });
  window.addEventListener('focus', () => runBackgroundRefresh(false));
  window.addEventListener('online', () => runBackgroundRefresh(true));
}

window.showBgRefreshToast = showBgRefreshToast;
window.runBackgroundRefresh = runBackgroundRefresh;

let activeRefreshAllPromise = null;

async function refreshAllData(showOverlay = false, options = {}) {
  if (isAnyRedirectingToLogin()) return;
  if (activeRefreshAllPromise) {
    return activeRefreshAllPromise;
  }

  const skipCacheApply = Boolean(options?.skipCacheApply);
  const skipSavedView = Boolean(options?.skipSavedView);
  const silentBackground = Boolean(options?.silentBackground);

  activeRefreshAllPromise = (async () => {
    const hasCachedUi = skipCacheApply
      ? (AppState.posts.length > 0 || AppState.schedules.length > 0 || AppState.memos.length > 0 || AppState.tempMemos.length > 0)
      : applyCachedSnapshotToUi();

    let didShowOverlay = false;
    if (showOverlay && !hasCachedUi && !silentBackground) {
      setLoadingOverlay(true, '데이터 불러오는 중...');
      didShowOverlay = true;
    }

    try {
      const { ownerKey, postsKey, schedulesKey, memosKey } = getScopedCacheKeys();
      const bundle = await fetchInitialBundle();
      if (isAnyRedirectingToLogin()) return;

      bgLastAttemptMs = Date.now();

      const candidateKeys = ['personal_memos_v1', 'imyong2_memos'];
      let pickedPayload = null;
      for (const k of candidateKeys) {
        const entry = bundle.itemsMap?.[k];
        if (!entry) continue;
        const entryUser = String(entry.userId || entry.ownerId || '').trim();
        if (entryUser && entryUser !== ownerKey) continue;
        if (entry.data !== undefined && entry.data !== null) {
          pickedPayload = entry.data;
          break;
        }
      }

      const nextPostsSig = JSON.stringify(bundle.posts || []);
      const nextSchedulesSig = JSON.stringify(bundle.schedules || []);
      const pickedRawForSig = pickedPayload !== null ? JSON.stringify(pickedPayload) : lastBundleSigs.memos;

      const postsChanged = nextPostsSig !== lastBundleSigs.posts;
      const schedulesChanged = nextSchedulesSig !== lastBundleSigs.schedules;
      const memosChanged = pickedRawForSig !== lastBundleSigs.memos;

      lastBundleSigs = {
        posts: nextPostsSig,
        schedules: nextSchedulesSig,
        memos: pickedRawForSig
      };

      if (silentBackground && !postsChanged && !schedulesChanged && !memosChanged) {
        return;
      }

      const prevScrollX = window.scrollX || window.pageXOffset || 0;
      const prevScrollY = window.scrollY || window.pageYOffset || 0;

      AppState.posts = bundle.posts;
      AppState.schedules = bundle.schedules;
      syncScheduleAutoRoundMetadata();
      syncQuestionClassificationMetadata();
      writeJsonStorage(postsKey, AppState.posts);
      writeJsonStorage(schedulesKey, AppState.schedules);

      if (pickedPayload !== null) {
        const norm = normalizeMemoBundle(pickedPayload, ownerKey);
        AppState.memos = norm.memos;
        AppState.tempMemos = norm.tempMemos;
        writeJsonStorage(memosKey, {
          ownerId: ownerKey,
          memos: AppState.memos,
          tempMemos: AppState.tempMemos
        });
      }

      if (!AppState.selectedDate) {
        AppState.selectedDate = getTodayKstDateStr();
        const dt = parseIsoDateLocal(AppState.selectedDate);
        if (dt) {
          AppState.calYear = dt.getFullYear();
          AppState.calMonth = dt.getMonth();
        }
      }

      refreshRoundDropdowns();
      refreshPostScheduleDropdown();
      renderCalendar();
      window.renderFeed?.();
      window.renderFeedOnly?.();
      window.renderQuestionsOnly?.();
      window.renderMyFeedback?.();
      window.renderMemos?.();
      window.renderTempMemos?.();
      window.updateUnansweredBadge?.();
      if (!skipSavedView) {
        applySavedViewFromStorage();
      }

      if (silentBackground && Math.abs((window.scrollY || window.pageYOffset || 0) - prevScrollY) > 1) {
        window.scrollTo({ left: prevScrollX, top: prevScrollY, behavior: 'auto' });
      }

      requestAnimationFrame(() => {
        const rPrevX = window.scrollX || window.pageXOffset || 0;
        const rPrevY = window.scrollY || window.pageYOffset || 0;
        expandAllAnswerTextareas();
        renderMemoEditEditors();
        window.enhanceQuestionAnswerEditors?.();
        if (silentBackground && Math.abs((window.scrollY || window.pageYOffset || 0) - rPrevY) > 1) {
          window.scrollTo({ left: rPrevX, top: rPrevY, behavior: 'auto' });
        }
      });
    } catch (err) {
      if (isAnyRedirectingToLogin() || isAuthExpiredResponse(err)) {
        forceRedirectToLogin();
        return;
      }
      if (silentBackground) {
        throw err;
      }
      console.error('데이터 로딩 오류:', err);
      if (!hasCachedUi) {
        alert(err.message || '데이터를 불러오는 중 오류가 발생했습니다.');
      }
    } finally {
      if (didShowOverlay && !isAnyRedirectingToLogin()) setLoadingOverlay(false);
      activeRefreshAllPromise = null;
    }
  })();

  return activeRefreshAllPromise;
}

window.refreshAllData = refreshAllData;
window.refreshPostsOnly = refreshPostsOnly;
window.refreshSchedulesOnly = refreshSchedulesOnly;
window.refreshPersonalMemos = refreshPersonalMemos;
window.switchView = switchView;
window.jumpToPost = jumpToPost;

window.addEventListener('DOMContentLoaded', async function () {
  const hub = window.ImyongHub;
  const cachedSession = hub?.getSession?.() || null;
  if (!cachedSession || !cachedSession.token) {
    forceRedirectToLogin();
    return;
  }

  window.initMemberSplitSlots?.();
  window.initPostDropzone?.();
  initFloatingMemoColumn();
  initAutoExpandTextareas();
  initMemoEditDelegation();
  window.installQuestionAnswerEnhancer?.();

  ['schDate', 'schTime', 'schRepeatEnd', 'schCategory'].forEach(elId => {
    const el = document.getElementById(elId);
    if (el && el.dataset.roundRefreshBound !== '1') {
      el.dataset.roundRefreshBound = '1';
      el.addEventListener('change', () => refreshRoundDropdowns());
    }
  });
  const schTitleEl = document.getElementById('schTitle');
  if (schTitleEl && schTitleEl.dataset.roundRefreshBound !== '1') {
    schTitleEl.dataset.roundRefreshBound = '1';
    schTitleEl.addEventListener('change', () => refreshRoundDropdowns());
  }
  const repeatChecksEl = document.getElementById('repeatWeekdayChecks');
  if (repeatChecksEl && repeatChecksEl.dataset.roundRefreshBound !== '1') {
    repeatChecksEl.dataset.roundRefreshBound = '1';
    repeatChecksEl.addEventListener('change', event => {
      if (event.target?.matches('input[type="checkbox"]')) {
        refreshRoundDropdowns();
      }
    });
  }

  AppState.session = cachedSession;
  renderSessionHeader();
  const hasCachedUi = applyCachedSnapshotToUi();

  if (!hasCachedUi) {
    setLoadingOverlay(true, '세션 및 데이터 준비 중...');
  }

  try {
    await Promise.all([
      verifySessionInBackground(cachedSession),
      refreshAllData(false, { skipCacheApply: true, skipSavedView: true })
    ]);
  } finally {
    if (isAnyRedirectingToLogin()) return;
    setLoadingOverlay(false);
    applySavedViewFromStorage();
    if (!__userScrolledSinceLoad) {
      window.ImyongHub?.restoreSavedScrollPosition?.();
    }
    initBackgroundAutoRefresh();
    syncMiniTimerUi();
    requestAnimationFrame(() => {
      expandAllAnswerTextareas();
      renderMemoEditEditors();
      window.enhanceQuestionAnswerEditors?.();
    });
  }
});

/* ==========================================================================
   미답변 알림 -> 질문/멤버별 답안 팝업 (기본 접힘 + 팝업 내 즉시 입력/저장)
   ========================================================================== */

function ensureUnansweredQuestionModalDom() {
  if (!document.getElementById('unansweredQModalStyle')) {
    const style = document.createElement('style');
    style.id = 'unansweredQModalStyle';
    style.textContent = `
      #unansweredQModal {
        position: fixed;
        inset: 0;
        z-index: 9990;
        display: none;
        align-items: center;
        justify-content: center;
        padding: 16px;
        background: rgba(17, 17, 17, 0.55);
        backdrop-filter: blur(2px);
      }
      #unansweredQModal.is-open { display: flex; }
      .uq-modal-card {
        width: min(760px, 100%);
        max-height: 88vh;
        display: flex;
        flex-direction: column;
        background: #ffffff;
        border: 2.5px solid #111111;
        border-radius: 0;
        box-shadow: 6px 6px 0 #111111;
        overflow: hidden;
      }
      .uq-modal-header {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 10px;
        padding: 12px 16px;
        background: #ffe666;
        border-bottom: 2px solid #111111;
      }
      .uq-modal-body {
        padding: 14px 16px;
        overflow-y: auto;
        display: flex;
        flex-direction: column;
        gap: 12px;
        background: #fffdf8;
      }
      .uq-question-box {
        padding: 12px;
        background: #ffffff;
        border: 2px solid #111111;
        border-radius: 0;
      }
      .uq-member-list {
        display: flex;
        flex-direction: column;
        gap: 8px;
      }
      .uq-member-acc {
        border: 2px solid #111111;
        border-radius: 0;
        background: #ffffff;
      }
      .uq-member-summary {
        list-style: none;
        cursor: pointer;
        padding: 9px 12px;
        display: flex;
        justify-content: space-between;
        align-items: center;
        font-weight: 800;
        font-size: 0.88rem;
        background: #ffffff;
        color: #111111;
      }
      .uq-member-summary::-webkit-details-marker { display: none; }
      .uq-member-acc[open] .uq-member-summary {
        border-bottom: 1.5px solid #111111;
        background: #fff7cc;
      }
      .uq-member-body {
        padding: 10px 12px;
        display: flex;
        flex-direction: column;
        gap: 8px;
        background: #fffdf8;
      }
      .uq-answer-ta {
        width: 100%;
        box-sizing: border-box;
        padding: 8px 10px;
        border: 1.5px solid #111111;
        border-radius: 0;
        background: #ffffff;
        color: #111111;
        font-size: 0.88rem;
        line-height: 1.45;
        resize: vertical;
        min-height: 84px;
      }
      .uq-badge {
        font-size: 0.72rem;
        padding: 2px 7px;
        border: 1.5px solid #111111;
        border-radius: 0;
        font-weight: 900;
        background: #ffffff;
        color: #111111;
      }
      .uq-badge.is-done {
        background: #ffe666;
        border-color: #111111;
        color: #111111;
      }
      .uq-badge.is-empty {
        background: #ffe5e5;
        border-color: #ff5252;
        color: #111111;
      }
    `;
    document.head.appendChild(style);
  }

  let modal = document.getElementById('unansweredQModal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'unansweredQModal';
    modal.innerHTML = `
      <div class="uq-modal-card" role="dialog" aria-modal="true" aria-labelledby="uqModalTitle">
        <div class="uq-modal-header">
          <div style="min-width:0;">
            <strong id="uqModalTitle" style="font-size:0.96rem; display:block; overflow-wrap:anywhere; color:#111111;">질문 보기</strong>
            <span id="uqModalMeta" style="font-size:0.75rem; font-weight:700; color:#111111;"></span>
          </div>
          <div style="display:flex; gap:6px; flex-shrink:0;">
            <button type="button" class="btn sm" id="uqOpenInFeedBtn" style="background:#ffffff; color:#111111; border:1.5px solid #111111; border-radius:0;">목록에서 보기</button>
            <button type="button" class="btn sm red" id="uqCloseBtn" style="background:#ffe5e5; color:#111111; border:1.5px solid #ff5252; border-radius:0;">닫기</button>
          </div>
        </div>
        <div class="uq-modal-body">
          <div class="uq-question-box">
            <div id="uqQuestionContent" style="font-size:0.9rem; font-weight:700; white-space:pre-wrap; overflow-wrap:anywhere; line-height:1.5; color:#111111;"></div>
          </div>
          <div style="font-size:0.8rem; font-weight:900; color:#111111;">멤버별 답안 (클릭해서 펼치기)</div>
          <div id="uqMemberAnswersList" class="uq-member-list"></div>
        </div>
      </div>
    `;
    document.body.appendChild(modal);

    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeUnansweredQuestionModal();
    });
    modal.querySelector('#uqCloseBtn')?.addEventListener('click', closeUnansweredQuestionModal);
  }
  return modal;
}

function stripAnswerPrefix(rawText) {
  return String(rawText || '')
    .replace(/^(?:\[답변:[^\]]+\]\s*|\[\[Q_ANS::[^\]]+\]\]\s*)/, '')
    .trim();
}

function renderUnansweredQuestionModalBody(postId) {
  const modal = ensureUnansweredQuestionModalDom();
  const post = (AppState.posts || []).find(p => String(p.id) === String(postId));
  if (!post) return;

  const titleEl = modal.querySelector('#uqModalTitle');
  const metaEl = modal.querySelector('#uqModalMeta');
  const contentEl = modal.querySelector('#uqQuestionContent');
  const listEl = modal.querySelector('#uqMemberAnswersList');
  const openInFeedBtn = modal.querySelector('#uqOpenInFeedBtn');

  const roundLabel = post.linkedComputedRound || post.sessionRound || '';
  const dateLabel = post.scheduleDate || '';
  if (titleEl) titleEl.textContent = `Q. ${post.title || '질문'}`;
  if (metaEl) metaEl.textContent = [roundLabel, dateLabel, post.authorName].filter(Boolean).join(' · ');
  if (contentEl) contentEl.textContent = post.content || post.title || '';
  if (openInFeedBtn) {
    openInFeedBtn.onclick = () => {
      closeUnansweredQuestionModal();
      jumpToPost(post.id, 'questions');
    };
  }

  const members = Array.isArray(STUDY_MEMBERS) ? STUDY_MEMBERS : ['양승민', '박은정', '이인혜', '문태양', '이윤주'];
  if (listEl) {
    listEl.innerHTML = members.map(member => {
      const cmt = findMemberAnswerCommentForMerge(post.id, member);
      const answerText = cmt ? stripAnswerPrefix(cmt.text || cmt.content || '') : '';
      const hasAnswer = Boolean(answerText);
      const badgeClass = hasAnswer ? 'uq-badge is-done' : 'uq-badge is-empty';
      const badgeText = hasAnswer ? '작성됨' : '미작성';
      const safeMember = escapeHtml(member);
      const safePostId = escapeHtml(post.id);
      const safeCmtId = escapeHtml(cmt?.id || '');

      return `
        <details class="uq-member-acc" data-member="${safeMember}">
          <summary class="uq-member-summary">
            <span>${safeMember} 답안</span>
            <span class="${badgeClass}">${badgeText}</span>
          </summary>
          <div class="uq-member-body">
            <textarea
              class="uq-answer-ta"
              data-uq-answer="1"
              data-post-id="${safePostId}"
              data-member="${safeMember}"
              data-comment-id="${safeCmtId}"
              placeholder="${safeMember} 답안을 입력하세요..."
            >${escapeHtml(answerText)}</textarea>
            <div style="display:flex; justify-content:flex-end; gap:6px;">
              <button
                type="button"
                class="btn sm js-uq-save-btn"
                style="background:#ffe666; color:#111111; border:1.5px solid #111111; border-radius:0;"
                data-post-id="${safePostId}"
                data-member="${safeMember}"
                data-comment-id="${safeCmtId}"
              >${hasAnswer ? '답안 수정 저장' : '답안 저장'}</button>
            </div>
          </div>
        </details>
      `;
    }).join('');

    listEl.querySelectorAll('.js-uq-save-btn').forEach(btn => {
      btn.addEventListener('click', () => saveUnansweredModalAnswer(btn));
    });
    listEl.querySelectorAll('details.uq-member-acc').forEach(det => {
      det.addEventListener('toggle', () => {
        if (det.open) {
          const ta = det.querySelector('textarea');
          if (ta) autoExpandTextarea(ta);
        }
      });
    });
  }
}

async function saveUnansweredModalAnswer(btn) {
  const postId = btn.dataset.postId || '';
  const memberName = btn.dataset.member || '';
  const existingCommentId = btn.dataset.commentId || '';
  const bodyEl = btn.closest('.uq-member-body');
  const ta = bodyEl?.querySelector('textarea.uq-answer-ta');
  const rawText = String(ta?.value || '').trim();

  if (!rawText) {
    alert('답안 내용을 입력해 주세요.');
    ta?.focus();
    return;
  }

  btn.disabled = true;
  try {
    await window.withScreenLoading(`${memberName} 답안 저장 중...`, async () => {
      const payloadText = `[답변:${memberName}] ${rawText}`;
      if (existingCommentId) {
        await callStudyApi('updateComment', {
          postId,
          commentId: existingCommentId,
          memberName,
          text: payloadText
        });
      } else {
        await callStudyApi('addComment', {
          postId,
          memberName,
          text: payloadText
        });
      }

      await refreshPostsOnly();
      renderUnansweredQuestionModalBody(postId);
      window.renderQuestionsOnly?.();
      window.renderFeed?.();
      window.updateUnansweredBadge?.();
    });
  } catch (err) {
    alert(err.message || '답안 저장에 실패했습니다.');
  } finally {
    if (btn && btn.isConnected) btn.disabled = false;
  }
}

function openUnansweredQuestionModal(postId) {
  const post = (AppState.posts || []).find(p => String(p.id) === String(postId));
  if (!post) return;
  const modal = ensureUnansweredQuestionModalDom();
  renderUnansweredQuestionModalBody(postId);
  modal.classList.add('is-open');
}

function closeUnansweredQuestionModal() {
  const modal = document.getElementById('unansweredQModal');
  if (modal) modal.classList.remove('is-open');
}

window.openUnansweredQuestionModal = openUnansweredQuestionModal;
window.closeUnansweredQuestionModal = closeUnansweredQuestionModal;
