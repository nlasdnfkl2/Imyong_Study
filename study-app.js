const hub = window.ImyongHub;
let session = hub.requireSessionOrRedirect();
let sheetPosts = [];
let schedules = [];
let userMemos = [];
let tempMemos = [];
let studyMembers = ['양승민', '박은정', '이인혜', '문태양'];
const MEMBER_SPLIT_SLOTS = ['양승민', '박은정', '이인혜', '문태양', '공통'];
const QUESTION_MEMBERS = ['양승민', '박은정', '이인혜', '문태양'];
const Q_ANS_PREFIX_RE = /^\[\[Q_ANS::([^\]]+)\]\]\s*([\s\S]*)$/;
const Q_FB_PREFIX_RE = /^\[\[Q_FB::([^\]]+)\]\]\s*([\s\S]*)$/;
const UI_DEMO_RESTRICTION_MSG = 'UI 체험 모드로, 피드를 남기거나 볼 수 없습니다.';
const UI_DEMO_MEMO_RESTRICTION_MSG = 'UI 체험 모드로, 메모를 남기거나 볼 수 없습니다.';
const activeQuestionEditors = new Set();
const expandedQuestionAnswers = new Set();
const editingQuestionPosts = new Set();
let activeQuestionModalState = null;
let qModalFontSize = 'lg';
let qModalPromptCollapsed = false;
let qModalSideTab = 'all';
let questionViewFilterMode = 'all'; // 'all' | 'past' | 'to_answer' | 'upcoming' | 'my_answered'
let multiQuestionPickerOpen = false;
const selectedBulkQuestionIds = new Set();

const localFileStore = new Map();
let stagedPostFiles = [];
let stagedMemberSplitFiles = createEmptyMemberSplitMap();
const stagedCommentFiles = new Map();
const stagedQuestionAnswerFiles = new Map();

let currentFeedFilter = 'ALL';
let currentFeedOnlyFilter = 'ALL';
let currentFeedbackTab = 'received';
let unansweredPopoverMode = 'mine';
let isForcedPasswordChange = false;
let lastLoginPasswordUsed = '';

const nowObj = new Date();
let calYear = nowObj.getFullYear();
let calMonth = nowObj.getMonth();
let selectedDateStr = hub.toDateYmd(nowObj);
let highlightedScheduleId = '';

let clockMode = 'timer';
let timerInitialSec = 150;
let remainingSec = 150;
let stopwatchSec = 0;
let clockRunning = false;
let clockInterval = null;
let laps = [];

let activePreviewObjectUrl = '';
let activePreviewAudioEl = null;
let activePreviewRafId = null;
const PREVIEWABLE_EXTS = ['txt', 'jpg', 'jpeg', 'png', 'mp3', 'wav', 'm4a', 'webm', 'ogg', 'mp4'];

/* 로딩 오버레이 최소 표시 시간 관리 */
let pageLoadingTimer = null;
let pageLoadingShownAt = 0;
const MIN_LOADING_VISIBLE_MS = 250;

/* OCR 상태 */
let ocrContext = { targetType: 'post', postId: '', memberName: '' };
let ocrCurrentImageFile = null;
let ocrCurrentPreviewUrl = '';

/* 즉석 녹음기 상태 */
let voiceRecContext = { targetType: 'post', postId: '', slotName: '', memberName: '' };
let voiceMediaStream = null;
let voiceMediaRecorder = null;
let voiceAudioChunks = [];
let voiceRecordedBlob = null;
let voiceRecordedMime = 'audio/webm';
let voiceRecordedExt = 'webm';
let voiceRecTimerId = null;
let voiceRecElapsedSec = 0;
let voiceAudioCtx = null;
let voiceAnalyser = null;
let voiceMeterRafId = null;

function isUiDemoUser() {
  if (!session) return false;
  const uid = String(session.userId || '').trim().toLowerCase();
  const uname = String(session.name || '').trim().toLowerCase();
  return uid === 'user' || uname === 'user';
}

function insertDemoBanner(targetInputId, bannerId, message) {
  const inputEl = document.getElementById(targetInputId);
  const formEl = inputEl ? inputEl.closest('form') : null;
  if (!formEl || document.getElementById(bannerId)) return;
  const banner = document.createElement('div');
  banner.id = bannerId;
  banner.style.cssText = 'padding:8px 12px; border:2px solid #111; background:#fff3cd; font-size:0.82rem; font-weight:900; margin-bottom:8px;';
  banner.textContent = message;
  formEl.insertBefore(banner, formEl.firstChild);
}

function applyUiDemoModeNotice() {
  if (!isUiDemoUser()) return;
  insertDemoBanner('postContent', 'uiDemoComposerBanner', UI_DEMO_RESTRICTION_MSG);
  insertDemoBanner('memoTitle', 'uiDemoMemoBanner', UI_DEMO_MEMO_RESTRICTION_MSG);
  insertDemoBanner('tempMemoInput', 'uiDemoTempMemoBanner', UI_DEMO_MEMO_RESTRICTION_MSG);
}

function setPageLoading(visible, message = '피드를 불러오는 중...') {
  const overlay = document.getElementById('pageLoadingOverlay');
  const textEl = document.getElementById('pageLoadingText');
  if (textEl && message) textEl.textContent = message;
  if (!overlay) return;

  if (pageLoadingTimer) {
    clearTimeout(pageLoadingTimer);
    pageLoadingTimer = null;
  }

  if (visible) {
    pageLoadingShownAt = Date.now();
    overlay.classList.remove('is-hidden');
    overlay.style.display = 'flex';
  } else {
    const elapsed = Date.now() - pageLoadingShownAt;
    const remain = Math.max(0, MIN_LOADING_VISIBLE_MS - elapsed);
    pageLoadingTimer = setTimeout(() => {
      overlay.classList.add('is-hidden');
      overlay.style.display = 'none';
      pageLoadingTimer = null;
    }, remain);
  }
}

function createEmptyMemberSplitMap() {
  const map = {};
  MEMBER_SPLIT_SLOTS.forEach((s) => { map[s] = []; });
  return map;
}

function ensureValidCalendarState() {
  const fallback = new Date();
  if (!Number.isFinite(calYear)) calYear = fallback.getFullYear();
  if (!Number.isFinite(calMonth)) calMonth = fallback.getMonth();
  while (calMonth < 0) { calMonth += 12; calYear -= 1; }
  while (calMonth > 11) { calMonth -= 12; calYear += 1; }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(selectedDateStr || ''))) {
    selectedDateStr = hub.toDateYmd(fallback);
  }
}

/* ==================== 질문-일정 다 대 1(N:1) 연결 & 연결 일정 회차 연동 ==================== */
function getScheduleLinkedQuestionIds(sch, targetDate = '') {
  if (!sch) return [];
  const ids = new Set();
  if (Array.isArray(sch.linkedQuestionIds)) {
    sch.linkedQuestionIds.forEach((id) => { if (id) ids.add(String(id).trim()); });
  }
  if (sch.questionId) ids.add(String(sch.questionId).trim());
  if (sch.sourceQuestionId) ids.add(String(sch.sourceQuestionId).trim());

  const allIds = Array.from(ids);
  if (!targetDate) return allIds;

  const isRecurring = Array.isArray(sch.repeatDays) && sch.repeatDays.length > 0;
  const dateMap = (sch.linkedQuestionDates && typeof sch.linkedQuestionDates === 'object')
    ? sch.linkedQuestionDates
    : null;

  if (!isRecurring || !dateMap) return allIds;

  return allIds.filter((qId) => {
    const mappedDate = String(dateMap[qId] || sch.date || '').trim();
    return !mappedDate || mappedDate === targetDate;
  });
}

/* 캘린더/일정 목록에 표시되는 실제 일정 목록 (별도 '질문' 전용 일정 카드는 목록에서 제외) */
function getDisplaySchedulesForDate(ymdStr) {
  return getSchedulesForDate(ymdStr).filter((s) => {
    const isLegacyQuestionCard = String(s.category || '').trim() === '질문'
      || /^\[질문\s*(묶음|\d+개)?\]/i.test(String(s.title || '').trim());
    return !isLegacyQuestionCard;
  });
}

function isQuestionAlreadyLinkedToSchedule(post) {
  if (!post || String(post.category || '').trim() !== '질문') return false;
  const qId = String(post.id || '').trim();
  const hasDirectSchedule = Boolean(String(post.scheduleId || '').trim() || String(post.scheduleDate || '').trim());
  if (hasDirectSchedule) return true;

  return (Array.isArray(schedules) ? schedules : []).some((sch) => {
    if (!sch) return false;
    const linkedIds = getScheduleLinkedQuestionIds(sch);
    return Boolean(qId && linkedIds.includes(qId));
  });
}

function getLinkedScheduleForQuestionPost(post) {
  if (!post) return null;
  const schId = String(post.scheduleId || '').trim();
  if (schId) {
    const byId = schedules.find((s) => String(s.id) === schId);
    if (byId) return byId;
  }
  const qId = String(post.id || '').trim();
  if (qId) {
    const byLinkedId = schedules.find((s) => getScheduleLinkedQuestionIds(s).includes(qId));
    if (byLinkedId) return byLinkedId;
  }
  const schDate = String(post.scheduleDate || '').trim();
  if (schDate) {
    const daySchs = getDisplaySchedulesForDate(schDate);
    if (daySchs.length) return daySchs[0];
  }
  return null;
}

/* 질문 회차는 연결된 날짜의 일정 회차를 참고해서 반환 */
function getLinkedScheduleRoundForPost(post) {
  if (!post) return '';
  const linkedSch = getLinkedScheduleForQuestionPost(post);
  const qId = String(post.id || '').trim();
  const mappedDate = (qId && linkedSch?.linkedQuestionDates && linkedSch.linkedQuestionDates[qId])
    ? String(linkedSch.linkedQuestionDates[qId]).trim()
    : '';
  const schDate = String(post.scheduleDate || mappedDate || linkedSch?.date || selectedDateStr || '').trim();

  if (linkedSch) {
    return getScheduleRoundForDate(linkedSch, schDate) || linkedSch.roundLabel || '';
  }

  if (schDate) {
    const daySchs = getDisplaySchedulesForDate(schDate);
    for (const s of daySchs) {
      const r = getScheduleRoundForDate(s, schDate) || s.roundLabel || '';
      if (r) return r;
    }
  }

  return '';
}

function getEffectivePostRound(post) {
  if (!post) return '';
  if (String(post.category || '').trim() === '질문') {
    return getLinkedScheduleRoundForPost(post);
  }
  return String(post.sessionRound || '').trim();
}

/* ==================== 지난 질문 / 답할 질문 / 예정된 질문 분류 ==================== */
function extractYmdFromText(raw) {
  const m = String(raw || '').match(/(\d{4}[-./]\d{1,2}[-./]\d{1,2})/);
  if (!m) return '';
  const parts = m[1].split(/[-./]/).map(Number);
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) return '';
  return `${String(parts[0]).padStart(4, '0')}-${String(parts[1]).padStart(2, '0')}-${String(parts[2]).padStart(2, '0')}`;
}

function getQuestionReferenceDate(post) {
  const linkedSch = getLinkedScheduleForQuestionPost(post);
  const qId = String(post?.id || '').trim();
  const mappedDate = (qId && linkedSch?.linkedQuestionDates && linkedSch.linkedQuestionDates[qId])
    ? extractYmdFromText(linkedSch.linkedQuestionDates[qId])
    : '';
  const schDate = extractYmdFromText(post?.scheduleDate) || mappedDate || extractYmdFromText(linkedSch?.date);
  if (schDate) return schDate;
  return extractYmdFromText(post?.createdAt) || hub.toDateYmd(new Date());
}

function getMissingMembersForQuestion(post) {
  const { answers } = parseQuestionPostData(post);
  return QUESTION_MEMBERS.filter((m) => {
    const a = answers[m];
    const hasText = Boolean((a?.text || '').trim());
    const hasFiles = Array.isArray(a?.files) && a.files.length > 0;
    return !hasText && !hasFiles;
  });
}

function isQuestionToAnswerNow(post) {
  const missingMembers = getMissingMembersForQuestion(post);
  if (!missingMembers.length) return false;
  if (isUiDemoUser()) return true;
  const myName = String(session?.name || '').trim();
  if (QUESTION_MEMBERS.includes(myName)) {
    return missingMembers.includes(myName);
  }
  return true;
}

function classifyQuestionTimelineBucket(post, todayYmd = hub.toDateYmd(new Date())) {
  const refDate = getQuestionReferenceDate(post);
  if (refDate < todayYmd) return 'past';
  if (refDate > todayYmd) return 'upcoming';
  return isQuestionToAnswerNow(post) ? 'to_answer' : 'past';
}

function getQuestionTimelineBuckets() {
  const todayYmd = hub.toDateYmd(new Date());
  const allQuestions = getAllQuestionPosts();
  const past = [];
  const toAnswer = [];
  const upcoming = [];

  allQuestions.forEach((post) => {
    const bucket = classifyQuestionTimelineBucket(post, todayYmd);
    if (bucket === 'past') {
      past.push(post);
    } else if (bucket === 'upcoming') {
      upcoming.push(post);
      if (isQuestionToAnswerNow(post)) toAnswer.push(post);
    } else {
      if (isQuestionToAnswerNow(post)) toAnswer.push(post);
      else past.push(post);
    }
  });

  return { all: allQuestions, past, toAnswer, upcoming };
}

function getQuestionBucketBadgeHtml(post) {
  const todayYmd = hub.toDateYmd(new Date());
  const refDate = getQuestionReferenceDate(post);
  const needsAnswer = isQuestionToAnswerNow(post);

  if (refDate > todayYmd) {
    return `<span class="pill" style="background:#e0f2fe; color:#0c4a6e;">예정된 질문 · ${hub.escapeHtml(refDate)}</span>`;
  }
  if (needsAnswer) {
    return `<span class="pill" style="background:#fef08a; color:#111;">답할 질문 · ${hub.escapeHtml(refDate)}</span>`;
  }
  return `<span class="pill" style="background:#e5e7eb; color:#374151;">지난 질문 · ${hub.escapeHtml(refDate)}</span>`;
}

/* 기존 질문(단일 드롭다운 + 다중 선택) -> 선택된 캘린더 날짜의 기존 일정에 다 대 1 연결 */
function ensureQuickQuestionScheduleBar() {
  const calSection = document.getElementById('mainCalendarSection');
  if (!calSection) return;

  if (!document.getElementById('quickQuestionScheduleBar')) {
    const bar = document.createElement('div');
    bar.id = 'quickQuestionScheduleBar';
    bar.style.cssText = 'display:flex; flex-direction:column; gap:8px; padding:10px 12px; margin-bottom:10px; border:2px solid #111; background:#f8fafc; width:100%; box-sizing:border-box;';
    bar.innerHTML = `
      <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
        <span style="font-size:0.78rem; font-weight:900; white-space:nowrap;">질문 일정 연결</span>
        <select id="quickQuestionScheduleSelect" style="flex:1 1 180px; min-width:150px; padding:6px 8px; font-size:0.8rem; font-weight:700; border:2px solid #111; background:#fff;">
          <option value="">미연결 질문 선택 (선택일 일정에 연결)</option>
        </select>
        <button type="button" class="btn sm green" id="quickQuestionScheduleBtn" style="white-space:nowrap;" onclick="handleQuickAddQuestionToSchedule()">선택일 일정에 연결</button>
        <button type="button" class="btn sm yellow" id="toggleMultiQuestionBtn" style="white-space:nowrap;" onclick="toggleMultiQuestionPicker()">여러 질문 선택</button>
      </div>
      <div id="multiQuestionPickerPanel" style="display:none; flex-direction:column; gap:8px; padding:8px 10px; border:2px solid #111; background:#fff;">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
          <span id="multiQuestionCountLabel" style="font-size:0.76rem; font-weight:900;">선택된 질문: 0개</span>
          <div style="display:flex; gap:6px; flex-wrap:wrap;">
            <button type="button" class="btn sm" style="padding:3px 8px; font-size:0.72rem;" onclick="selectAllBulkQuestions(true)">전체 선택</button>
            <button type="button" class="btn sm" style="padding:3px 8px; font-size:0.72rem;" onclick="selectAllBulkQuestions(false)">선택 해제</button>
            <button type="button" class="btn sm green" id="bulkAddQuestionsBtn" style="padding:3px 9px; font-size:0.72rem;" onclick="handleBulkAddQuestionsToSchedule()">선택일 일정에 함께 연결</button>
          </div>
        </div>
        <div id="multiQuestionCheckboxList" style="display:flex; flex-direction:column; gap:5px; max-height:190px; overflow-y:auto;"></div>
      </div>
    `;
    const dayHeading = document.getElementById('dayScheduleHeading');
    if (dayHeading && dayHeading.parentElement) {
      dayHeading.parentElement.insertBefore(bar, dayHeading);
    } else {
      calSection.appendChild(bar);
    }
  }

  const panel = document.getElementById('multiQuestionPickerPanel');
  if (panel) panel.style.display = multiQuestionPickerOpen ? 'flex' : 'none';
  populateQuickQuestionScheduleSelect();
  renderMultiQuestionPickerList();
}

function toggleMultiQuestionPicker() {
  if (isUiDemoUser()) {
    return hub.showNotice(UI_DEMO_RESTRICTION_MSG, 'err');
  }
  multiQuestionPickerOpen = !multiQuestionPickerOpen;
  const panel = document.getElementById('multiQuestionPickerPanel');
  if (panel) panel.style.display = multiQuestionPickerOpen ? 'flex' : 'none';
  if (multiQuestionPickerOpen) renderMultiQuestionPickerList();
}

function getAllQuestionPosts() {
  return (Array.isArray(sheetPosts) ? sheetPosts : []).filter((p) => String(p.category || '').trim() === '질문');
}

/* 이미 일정에 연결된 질문을 제외한 미연결 질문 목록 */
function getUnlinkedQuestionPosts() {
  return getAllQuestionPosts().filter((q) => !isQuestionAlreadyLinkedToSchedule(q));
}

function formatQuestionOptionText(q) {
  const cleanSnippet = String(q.content || '').replace(/\s+/g, ' ').trim();
  const shortSnippet = cleanSnippet.length > 38 ? `${cleanSnippet.slice(0, 38)}...` : cleanSnippet;
  return `${q.title || '임용 질문'}${shortSnippet ? ` — ${shortSnippet}` : ''}`;
}

function populateQuickQuestionScheduleSelect() {
  const sel = document.getElementById('quickQuestionScheduleSelect');
  if (!sel) return;
  const prevVal = sel.value;

  if (isUiDemoUser()) {
    sel.innerHTML = '<option value="">UI 체험 모드에서는 질문을 불러올 수 없습니다</option>';
    return;
  }

  const availableQuestions = getUnlinkedQuestionPosts();
  if (!availableQuestions.length) {
    sel.innerHTML = '<option value="">연결 가능한 미연결 질문이 없습니다</option>';
    return;
  }

  sel.innerHTML = [
    '<option value="">미연결 질문 선택 (선택일 일정에 연결)</option>',
    ...availableQuestions.map((q) => `<option value="${hub.escapeHtml(q.id)}">${hub.escapeHtml(formatQuestionOptionText(q))}</option>`)
  ].join('');

  if (prevVal && availableQuestions.some((q) => String(q.id) === String(prevVal))) {
    sel.value = prevVal;
  } else {
    sel.value = '';
  }
}

function renderMultiQuestionPickerList() {
  const listEl = document.getElementById('multiQuestionCheckboxList');
  const countEl = document.getElementById('multiQuestionCountLabel');
  if (!listEl) return;

  const availableQuestions = getUnlinkedQuestionPosts();
  const validIds = new Set(availableQuestions.map((q) => String(q.id)));
  Array.from(selectedBulkQuestionIds).forEach((id) => {
    if (!validIds.has(id)) selectedBulkQuestionIds.delete(id);
  });

  if (countEl) {
    countEl.textContent = `선택된 질문: ${selectedBulkQuestionIds.size}개`;
  }

  if (!availableQuestions.length) {
    listEl.innerHTML = '<div style="font-size:0.76rem; color:#666; font-weight:700;">일정에 연결할 수 있는 미연결 질문이 없습니다.</div>';
    return;
  }

  listEl.innerHTML = availableQuestions.map((q) => {
    const qId = String(q.id);
    const checked = selectedBulkQuestionIds.has(qId) ? 'checked' : '';
    return `
      <label style="display:flex; align-items:flex-start; gap:7px; padding:5px 7px; border:1px solid #ccc; background:#fafafa; cursor:pointer; font-size:0.78rem; font-weight:700;">
        <input type="checkbox" ${checked} onchange="toggleBulkQuestionSelection('${hub.escapeHtml(qId)}', this.checked)" style="margin-top:2px;">
        <span style="line-height:1.35; overflow-wrap:anywhere;">${hub.escapeHtml(formatQuestionOptionText(q))}</span>
      </label>`;
  }).join('');
}

function toggleBulkQuestionSelection(qId, checked) {
  const key = String(qId);
  if (checked) selectedBulkQuestionIds.add(key);
  else selectedBulkQuestionIds.delete(key);
  const countEl = document.getElementById('multiQuestionCountLabel');
  if (countEl) countEl.textContent = `선택된 질문: ${selectedBulkQuestionIds.size}개`;
}

function selectAllBulkQuestions(selectAll) {
  selectedBulkQuestionIds.clear();
  if (selectAll) {
    getUnlinkedQuestionPosts().forEach((q) => selectedBulkQuestionIds.add(String(q.id)));
  }
  renderMultiQuestionPickerList();
}

/* 여러 질문 -> 대상 날짜의 기존 일정 1개에 다 대 1(N:1) 연결 (Code.gs linkScheduleQuestions 우선 사용 + saveSchedule 폴백) */
async function linkQuestionsToDateSchedule(postsToAdd, targetDate) {
  const validPosts = (Array.isArray(postsToAdd) ? postsToAdd : []).filter((p) => p && !isQuestionAlreadyLinkedToSchedule(p));
  if (!validPosts.length) return { scheduleId: '', roundLabel: '', count: 0 };

  const daySchedules = getDisplaySchedulesForDate(targetDate);
  const targetSch = daySchedules[0] || null;
  if (!targetSch) {
    throw new Error(`${targetDate}에 연결할 일정이 없습니다. 먼저 해당 날짜에 일정을 등록해 주세요.`);
  }

  const newPostIds = validPosts.map((p) => String(p.id));
  const mergedIds = Array.from(new Set([...getScheduleLinkedQuestionIds(targetSch), ...newPostIds]));
  const nextDateMap = Object.assign(
    {},
    (targetSch.linkedQuestionDates && typeof targetSch.linkedQuestionDates === 'object') ? targetSch.linkedQuestionDates : {}
  );
  newPostIds.forEach((qid) => { nextDateMap[qid] = targetDate; });
  const scheduleRound = getScheduleRoundForDate(targetSch, targetDate) || targetSch.roundLabel || '';

  if (hub.isGasConfigured()) {
    let linkedVia dedicated = false;
    if (typeof hub.callGasApi === 'function') {
      try {
        const linkRes = await hub.callGasApi('linkScheduleQuestions', {
          token: session?.token || '',
          scheduleId: targetSch.id,
          scheduleDate: targetDate,
          roundLabel: scheduleRound,
          postIds: newPostIds
        }, 'POST');
        if (linkRes?.ok) {
          linkedViaDedicated = true;
        } else if (linkRes && linkRes.ok === false && !/unknown action|unsupported|not found/i.test(String(linkRes.error || ''))) {
          throw new Error(linkRes.error || '일정 연결에 실패했습니다.');
        }
      } catch (apiErr) {
        if (!/unknown action|unsupported|not found/i.test(String(apiErr?.message || ''))) {
          throw apiErr;
        }
      }
    }

    if (!linkedViaDedicated) {
      const updatedPayload = Object.assign({}, targetSch, {
        id: targetSch.id,
        linkedQuestionIds: mergedIds,
        linkedQuestionDates: nextDateMap
      });
      const res = await hub.saveSchedule(updatedPayload);
      if (!res?.ok) throw new Error(res?.error || '일정 연결에 실패했습니다.');
    }
  } else {
    const idx = schedules.findIndex((s) => String(s.id) === String(targetSch.id));
    if (idx >= 0) {
      schedules[idx] = Object.assign({}, schedules[idx], {
        linkedQuestionIds: mergedIds,
        linkedQuestionDates: nextDateMap
      });
    }
  }

  targetSch.linkedQuestionIds = mergedIds;
  targetSch.linkedQuestionDates = nextDateMap;

  validPosts.forEach((p) => {
    p.scheduleId = targetSch.id;
    p.scheduleDate = targetDate;
    p.sessionRound = scheduleRound;
  });

  return { scheduleId: targetSch.id, roundLabel: scheduleRound, count: validPosts.length };
}

async function unlinkQuestionFromSchedule(scheduleId, postId) {
  if (isUiDemoUser()) {
    return hub.showNotice(UI_DEMO_RESTRICTION_MSG, 'err');
  }
  const sch = schedules.find((s) => String(s.id) === String(scheduleId));
  const post = sheetPosts.find((p) => String(p.id) === String(postId));

  try {
    if (hub.isGasConfigured()) {
      let unlinkedViaDedicated = false;
      if (typeof hub.callGasApi === 'function') {
        try {
          const res = await hub.callGasApi('unlinkScheduleQuestion', {
            token: session?.token || '',
            scheduleId,
            postId
          }, 'POST');
          if (res?.ok) {
            unlinkedViaDedicated = true;
          } else if (res && res.ok === false && !/unknown action|unsupported|not found/i.test(String(res.error || ''))) {
            throw new Error(res.error || '질문 연동 해제에 실패했습니다.');
          }
        } catch (apiErr) {
          if (!/unknown action|unsupported|not found/i.test(String(apiErr?.message || ''))) {
            throw apiErr;
          }
        }
      }

      if (!unlinkedViaDedicated && sch) {
        const nextIds = getScheduleLinkedQuestionIds(sch).filter((id) => id !== String(postId));
        const nextDateMap = Object.assign({}, sch.linkedQuestionDates || {});
        delete nextDateMap[String(postId)];
        const saveRes = await hub.saveSchedule(Object.assign({}, sch, {
          id: sch.id,
          linkedQuestionIds: nextIds,
          linkedQuestionDates: nextDateMap
        }));
        if (!saveRes?.ok) throw new Error(saveRes?.error || '질문 연동 해제에 실패했습니다.');
      }
    }

    if (sch) {
      sch.linkedQuestionIds = getScheduleLinkedQuestionIds(sch).filter((id) => id !== String(postId));
      if (sch.linkedQuestionDates && typeof sch.linkedQuestionDates === 'object') {
        delete sch.linkedQuestionDates[String(postId)];
      }
    }
    if (post) {
      post.scheduleId = '';
      post.scheduleDate = '';
      post.sessionRound = '';
    }

    if (hub.isGasConfigured()) {
      await Promise.all([loadSchedulesFromSheet(), loadPostsFromSheet()]);
    } else {
      refreshRoundDropdowns(true);
      renderCalendar();
      populatePostScheduleSelect();
      renderAllPostViews();
    }
    hub.showNotice('일정에서 질문 연결이 해제되었습니다.', 'ok');
  } catch (err) {
    hub.showNotice(err?.message || '질문 연결 해제 중 오류가 발생했습니다.', 'err');
  }
}

function jumpToLinkedQuestionCard(postId) {
  const qNavBtn = document.querySelector('.nav-card-btn[data-view="questions"]');
  switchView('questions', qNavBtn);
  if (isUiDemoUser()) {
    hub.showNotice(UI_DEMO_RESTRICTION_MSG, 'err');
    return;
  }
  questionViewFilterMode = 'all';
  renderQuestionsOnly();
  setTimeout(() => {
    const scope = document.getElementById('questionsOnlyList') || document;
    const card = scope.querySelector(`#post_card_${CSS.escape(String(postId))}`);
    if (!card) return;
    document.querySelectorAll('.post-card.is-jump-target').forEach((el) => el.classList.remove('is-jump-target'));
    card.classList.add('is-jump-target');
    card.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setTimeout(() => card.classList.remove('is-jump-target'), 2200);
  }, 60);
}

async function handleQuickAddQuestionToSchedule() {
  if (isUiDemoUser()) {
    return hub.showNotice(UI_DEMO_RESTRICTION_MSG, 'err');
  }
  const sel = document.getElementById('quickQuestionScheduleSelect');
  const btn = document.getElementById('quickQuestionScheduleBtn');
  const postId = String(sel?.value || '').trim();
  if (!postId) {
    return hub.showNotice('일정에 연결할 미연결 질문을 먼저 선택해 주세요.', 'err');
  }
  const post = sheetPosts.find((p) => String(p.id) === postId);
  if (!post || isQuestionAlreadyLinkedToSchedule(post)) {
    populateQuickQuestionScheduleSelect();
    renderMultiQuestionPickerList();
    return hub.showNotice('이미 일정에 연결된 질문입니다.', 'err');
  }

  ensureValidCalendarState();
  const targetDate = selectedDateStr || hub.toDateYmd(new Date());

  if (btn) btn.disabled = true;
  try {
    const { scheduleId, roundLabel } = await linkQuestionsToDateSchedule([post], targetDate);
    highlightedScheduleId = scheduleId || '';
    if (sel) sel.value = '';
    if (hub.isGasConfigured()) {
      await Promise.all([loadSchedulesFromSheet(), loadPostsFromSheet()]);
    } else {
      refreshRoundDropdowns(true);
      renderCalendar();
      populatePostScheduleSelect();
      renderAllPostViews();
    }
    hub.showNotice(`질문이 ${targetDate} 일정${roundLabel ? `(${roundLabel})` : ''}에 연결되었습니다.`, 'ok');
  } catch (err) {
    hub.showNotice(err?.message || '질문 일정 연결 중 오류가 발생했습니다.', 'err');
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function handleBulkAddQuestionsToSchedule() {
  if (isUiDemoUser()) {
    return hub.showNotice(UI_DEMO_RESTRICTION_MSG, 'err');
  }
  const selectedPosts = getUnlinkedQuestionPosts().filter((q) => selectedBulkQuestionIds.has(String(q.id)));
  if (!selectedPosts.length) {
    return hub.showNotice('연결할 미연결 질문을 1개 이상 선택해 주세요.', 'err');
  }

  ensureValidCalendarState();
  const targetDate = selectedDateStr || hub.toDateYmd(new Date());
  const btn = document.getElementById('bulkAddQuestionsBtn');
  if (btn) btn.disabled = true;

  try {
    const { scheduleId, roundLabel, count } = await linkQuestionsToDateSchedule(selectedPosts, targetDate);
    highlightedScheduleId = scheduleId || '';
    selectedBulkQuestionIds.clear();
    multiQuestionPickerOpen = false;
    if (hub.isGasConfigured()) {
      await Promise.all([loadSchedulesFromSheet(), loadPostsFromSheet()]);
    } else {
      refreshRoundDropdowns(true);
      renderCalendar();
      populatePostScheduleSelect();
      renderAllPostViews();
    }
    hub.showNotice(`질문 ${count}개가 ${targetDate} 일정${roundLabel ? `(${roundLabel})` : ''}에 연결되었습니다.`, 'ok');
  } catch (err) {
    hub.showNotice(err?.message || '여러 질문 일정 연결 중 오류가 발생했습니다.', 'err');
  } finally {
    if (btn) btn.disabled = false;
  }
}

(async function boot() {
  if (!session) return;
  setPageLoading(true, '피드를 불러오는 중...');
  try {
    renderSessionHeader();
    applyUiDemoModeNotice();
    const schDateEl = document.getElementById('schDate');
    if (schDateEl) schDateEl.value = selectedDateStr;
    updateClockDisplays();
    refreshRoundDropdowns();
    renderCalendar();
    ensureQuickQuestionScheduleBar();
    setupPostDropzone();
    renderMemberSplitComposerSlots();
    onPostCategoryChange();
    initFloatingMemoFollower();

    try {
      lastLoginPasswordUsed = sessionStorage.getItem('imyong_last_pw') || '';
      sessionStorage.removeItem('imyong_last_pw');
    } catch (_) {}

    if (session.token && hub.isGasConfigured()) {
      try {
        const verify = await hub.callGasApi('verifySession', { token: session.token }, 'POST');
        if (!verify.ok) {
          hub.showNotice('세션이 만료되어 다시 로그인합니다.', 'err');
          setTimeout(() => hub.logout(), 800);
          return;
        }
        session = Object.assign({}, session, verify.user, { isBirthdayToday: Boolean(verify.isBirthdayToday) });
        hub.saveSession(session);
        renderSessionHeader();
        applyUiDemoModeNotice();
      } catch (_) {}
    }

    if (session.mustChangePassword || session.isBirthdayPassword || isBirthdayPasswordFormat(lastLoginPasswordUsed)) {
      openPasswordModal(true, lastLoginPasswordUsed);
    }
    await refreshAllData();
  } finally {
    setPageLoading(false);
  }
})();

window.addEventListener('DOMContentLoaded', () => {
  if (typeof renderCalendar === 'function') {
    renderCalendar();
  }
  ensureQuickQuestionScheduleBar();
});

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    const recModal = document.getElementById('voiceRecorderModal');
    if (recModal && recModal.style.display === 'flex') { closeVoiceRecorderModal(); return; }
    const ocrModal = document.getElementById('ocrModal');
    if (ocrModal && ocrModal.style.display === 'flex') { closeOcrModal(); return; }
    const qModal = document.getElementById('questionAnswerModal');
    if (qModal && qModal.style.display === 'flex') { closeQuestionAnswerModal(); return; }
    const pModal = document.getElementById('filePreviewModal');
    if (pModal && pModal.style.display === 'flex') { closeFilePreviewModal(); return; }
    closeUnansweredPopover();
  }
});

document.addEventListener('click', (e) => {
  const wrap = document.getElementById('unansweredNotifWrap');
  if (wrap && !wrap.contains(e.target)) {
    closeUnansweredPopover();
  }
});

document.addEventListener('paste', (e) => {
  const ocrModal = document.getElementById('ocrModal');
  if (!ocrModal || ocrModal.style.display !== 'flex') return;
  const items = e.clipboardData?.items || [];
  for (const item of items) {
    if (item.type && item.type.startsWith('image/')) {
      const file = item.getAsFile();
      if (file) {
        e.preventDefault();
        loadOcrImageFile(file);
        break;
      }
    }
  }
});

async function refreshAllData() {
  await Promise.all([loadSchedulesFromSheet(), loadPostsFromSheet(), loadMemosFromSheet(), loadTempMemosFromSheet()]);
  ensureQuickQuestionScheduleBar();
}

function renderSessionHeader() {
  const infoEl = document.getElementById('sessionInfoText');
  if (!infoEl) return;
  const bdayBadge = session.isBirthdayToday ? ' · 오늘 생일 축하합니다!' : '';
  const roleLabel = isUiDemoUser() ? 'UI 체험 모드' : (session.role === 'admin' ? '관리자' : '스터디원');
  infoEl.textContent = `${session.name} · ${roleLabel}${bdayBadge}`;
}

/* ==================== 우측 메모 2종 부드러운 스크롤 추적 ==================== */
function initFloatingMemoFollower() {
  const memoCol = document.getElementById('memoFloatingCol');
  const gridEl = document.getElementById('workspaceGrid');
  if (!memoCol || !gridEl) return;

  let currentY = 0;

  function step() {
    if (window.innerWidth <= 980) {
      if (currentY !== 0) {
        currentY = 0;
        memoCol.style.transform = '';
        memoCol.classList.remove('is-following');
      }
      requestAnimationFrame(step);
      return;
    }

    const gridRect = gridEl.getBoundingClientRect();
    const gridHeight = gridEl.offsetHeight;
    const colHeight = memoCol.offsetHeight;
    const maxOffset = Math.max(0, gridHeight - colHeight);

    let desiredY = 0;
    if (gridRect.top < 16 && maxOffset > 0) {
      const scrolledPastTop = 16 - gridRect.top;
      const viewportAllowance = Math.max(120, window.innerHeight - 32);
      if (colHeight > viewportAllowance) {
        const overflowHeight = colHeight - viewportAllowance;
        const progress = Math.min(1, scrolledPastTop / Math.max(1, maxOffset + overflowHeight));
        desiredY = Math.min(maxOffset, Math.max(0, scrolledPastTop - overflowHeight * progress));
      } else {
        desiredY = Math.min(maxOffset, scrolledPastTop);
      }
    }

    currentY += (desiredY - currentY) * 0.14;
    if (Math.abs(desiredY - currentY) < 0.15) currentY = desiredY;

    memoCol.style.transform = currentY > 0.1 ? `translate3d(0, ${currentY.toFixed(1)}px, 0)` : '';
    memoCol.classList.toggle('is-following', currentY > 4);
    requestAnimationFrame(step);
  }

  requestAnimationFrame(step);
}

/* ==================== 답변 안 한 질문 모아보기 (알림 + 개수 배지) ==================== */
function getUnansweredQuestionsData() {
  if (isUiDemoUser()) return { mine: [], all: [], isMember: false };
  const myName = String(session?.name || '').trim();
  const isMember = QUESTION_MEMBERS.includes(myName);
  const mine = [];
  const all = [];

  (Array.isArray(sheetPosts) ? sheetPosts : []).forEach((post) => {
    if (String(post.category || '').trim() !== '질문') return;
    const missingMembers = getMissingMembersForQuestion(post);

    if (missingMembers.length > 0) {
      all.push({ post, missingMembers });
    }
    if (isMember && missingMembers.includes(myName)) {
      mine.push({ post, missingMembers });
    }
  });

  return { mine, all, isMember };
}

function updateUnansweredNotificationUI() {
  const badgeEl = document.getElementById('unansweredCountBadge');
  const btnEl = document.getElementById('unansweredNotifBtn');
  const listEl = document.getElementById('unansweredPopoverList');
  const tabMineEl = document.getElementById('unansTabMine');
  const tabAllEl = document.getElementById('unansTabAll');
  if (!badgeEl || !btnEl || !listEl) return;

  const { mine, all, isMember } = getUnansweredQuestionsData();
  if (!isMember && unansweredPopoverMode === 'mine') {
    unansweredPopoverMode = 'all';
  }

  const badgeCount = isMember ? mine.length : all.length;
  badgeEl.textContent = String(badgeCount);
  badgeEl.classList.toggle('is-zero', badgeCount === 0);
  btnEl.classList.toggle('has-unread', badgeCount > 0);

  if (tabMineEl) {
    tabMineEl.style.display = isMember ? 'inline-flex' : 'none';
    tabMineEl.textContent = `내 미답변 (${mine.length})`;
    tabMineEl.classList.toggle('is-active', unansweredPopoverMode === 'mine');
  }
  if (tabAllEl) {
    tabAllEl.textContent = `전체 미답변 (${all.length})`;
    tabAllEl.classList.toggle('is-active', unansweredPopoverMode === 'all');
  }

  const targetList = unansweredPopoverMode === 'mine' ? mine : all;
  if (!targetList.length) {
    listEl.innerHTML = `<div style="font-size:0.8rem; font-weight:700; color:#555; padding:12px 6px; text-align:center;">${
      unansweredPopoverMode === 'mine'
        ? '답변하지 않은 내 질문이 없습니다!'
        : '모든 스터디원이 답변을 완료했습니다!'
    }</div>`;
    return;
  }

  listEl.innerHTML = targetList.map(({ post, missingMembers }) => {
    const snippet = String(post.content || '').replace(/\s+/g, ' ').trim();
    const shortSnippet = snippet.length > 68 ? `${snippet.slice(0, 68)}...` : snippet;
    const effectiveRound = getEffectivePostRound(post);
    return `
      <button type="button" class="unanswered-item-btn" onclick="jumpToUnansweredQuestion('${hub.escapeHtml(post.id)}')">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap;">
          <div class="row-actions" style="gap:4px;">
            <span class="pill question" style="padding:1px 6px; font-size:0.68rem;">질문</span>
            ${effectiveRound ? `<span class="pill round" style="padding:1px 6px; font-size:0.68rem;">${hub.escapeHtml(effectiveRound)}</span>` : ''}
            <strong style="font-size:0.82rem;">${hub.escapeHtml(post.title || '임용 스터디')}</strong>
          </div>
          <span style="font-size:0.68rem; color:#666; font-weight:700;">${hub.escapeHtml(post.createdAt || '')}</span>
        </div>
        <div style="font-size:0.78rem; font-weight:700; color:#222; overflow-wrap:anywhere;">${hub.escapeHtml(shortSnippet)}</div>
        <div style="font-size:0.71rem; font-weight:800; color:#b00020;">미답변: ${hub.escapeHtml(missingMembers.join(', '))}</div>
      </button>`;
  }).join('');
}

function toggleUnansweredPopover(e) {
  if (e) e.stopPropagation();
  const pop = document.getElementById('unansweredPopover');
  if (!pop) return;
  updateUnansweredNotificationUI();
  pop.classList.toggle('is-open');
}

function closeUnansweredPopover() {
  document.getElementById('unansweredPopover')?.classList.remove('is-open');
}

function setUnansweredPopoverMode(mode) {
  unansweredPopoverMode = mode;
  updateUnansweredNotificationUI();
}

function jumpToUnansweredQuestion(postId) {
  closeUnansweredPopover();
  const qNavBtn = document.querySelector('.nav-card-btn[data-view="questions"]');
  switchView('questions', qNavBtn);
  if (isUiDemoUser()) {
    hub.showNotice(UI_DEMO_RESTRICTION_MSG, 'err');
    return;
  }

  const myName = String(session?.name || '').trim();
  if (QUESTION_MEMBERS.includes(myName)) {
    activeQuestionEditors.add(`${postId}::${myName}`);
  }
  renderQuestionsOnly();

  setTimeout(() => {
    const scope = document.getElementById('questionsOnlyList') || document;
    const card = scope.querySelector(`#post_card_${CSS.escape(String(postId))}`);
    if (!card) return;
    document.querySelectorAll('.post-card.is-jump-target').forEach((el) => el.classList.remove('is-jump-target'));
    card.classList.add('is-jump-target');
    card.scrollIntoView({ behavior: 'smooth', block: 'center' });
    const myTa = document.getElementById(`qAnsTextarea_${postId}_${myName}`);
    if (myTa) myTa.focus();
    setTimeout(() => card.classList.remove('is-jump-target'), 2400);
  }, 60);
}

/* ==================== OCR 텍스트 추출 & 편집 ==================== */
async function ensureTesseractLoaded() {
  if (window.Tesseract) return window.Tesseract;
  await new Promise((resolve, reject) => {
    const existing = document.querySelector('script[src*="tesseract.min.js"]');
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('OCR 엔진을 불러오지 못했습니다.')), { once: true });
      return;
    }
    const s = document.createElement('script');
    s.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('OCR 엔진을 불러오지 못했습니다.'));
    document.head.appendChild(s);
  });
  return window.Tesseract;
}

function openOcrModal(targetType = 'post', postId = '', memberName = '') {
  if (isUiDemoUser()) return hub.showNotice(UI_DEMO_RESTRICTION_MSG, 'err');
  ocrContext = { targetType, postId: String(postId || ''), memberName: String(memberName || '') };
  const labelEl = document.getElementById('ocrTargetLabel');
  if (labelEl) {
    labelEl.textContent = targetType === 'q_answer'
      ? `적용 대상: [${memberName}] 면접 답변 입력란`
      : '적용 대상: 스터디 피드 본문 입력란';
  }
  document.getElementById('ocrResultTextarea').value = '';
  document.getElementById('ocrStatusText').textContent = '이미지를 선택하면 자동으로 글자를 인식합니다.';
  document.getElementById('ocrPercentText').textContent = '0%';
  document.getElementById('ocrProgressBarFill').style.width = '0%';
  if (ocrCurrentPreviewUrl) {
    try { URL.revokeObjectURL(ocrCurrentPreviewUrl); } catch (_) {}
    ocrCurrentPreviewUrl = '';
  }
  ocrCurrentImageFile = null;
  document.getElementById('ocrImagePreviewBox').innerHTML =
    '<span style="font-size:0.8rem; font-weight:800; color:#555;">이미지를 선택하거나 여기에 드래그 / Ctrl+V 붙여넣기 하세요.</span>';
  document.getElementById('ocrModal').style.display = 'flex';
}

function closeOcrModal() {
  if (ocrCurrentPreviewUrl) {
    try { URL.revokeObjectURL(ocrCurrentPreviewUrl); } catch (_) {}
    ocrCurrentPreviewUrl = '';
  }
  ocrCurrentImageFile = null;
  document.getElementById('ocrModal').style.display = 'none';
}

function handleOcrBackdropClick(e) {
  if (e.target?.id === 'ocrModal') closeOcrModal();
}

function onOcrImageFileSelected(inputEl) {
  const file = inputEl.files?.[0];
  inputEl.value = '';
  if (file) loadOcrImageFile(file);
}

function onOcrImageDrop(e) {
  e.preventDefault();
  const file = e.dataTransfer?.files?.[0];
  if (file && file.type.startsWith('image/')) loadOcrImageFile(file);
}

function rerunOcrIfReady() {
  if (ocrCurrentImageFile) runOcrRecognition(ocrCurrentImageFile);
}

async function loadOcrImageFile(file) {
  if (!file || !file.type.startsWith('image/')) {
    return hub.showNotice('이미지 파일(JPG, PNG 등)만 OCR 인식이 가능합니다.', 'err');
  }
  ocrCurrentImageFile = file;
  if (ocrCurrentPreviewUrl) {
    try { URL.revokeObjectURL(ocrCurrentPreviewUrl); } catch (_) {}
  }
  ocrCurrentPreviewUrl = URL.createObjectURL(file);
  const previewBox = document.getElementById('ocrImagePreviewBox');
  previewBox.innerHTML = `<img src="${ocrCurrentPreviewUrl}" alt="OCR 대상 이미지">`;
  await runOcrRecognition(file);
}

async function runOcrRecognition(file) {
  const statusEl = document.getElementById('ocrStatusText');
  const pctEl = document.getElementById('ocrPercentText');
  const fillEl = document.getElementById('ocrProgressBarFill');
  const resultTa = document.getElementById('ocrResultTextarea');
  const lang = document.getElementById('ocrLangSelect')?.value || 'kor+eng';

  statusEl.textContent = 'OCR 엔진 준비 및 텍스트 인식 중...';
  pctEl.textContent = '5%';
  fillEl.style.width = '5%';

  try {
    const TesseractLib = await ensureTesseractLoaded();
    const res = await TesseractLib.recognize(file, lang, {
      logger: (m) => {
        if (m && typeof m.progress === 'number') {
          const pct = Math.max(5, Math.min(100, Math.round(m.progress * 100)));
          pctEl.textContent = `${pct}%`;
          fillEl.style.width = `${pct}%`;
          if (m.status) statusEl.textContent = `인식 진행: ${m.status}`;
        }
      }
    });
    const extracted = String(res?.data?.text || '').trim();
    resultTa.value = extracted;
    pctEl.textContent = '100%';
    fillEl.style.width = '100%';
    statusEl.textContent = extracted
      ? '인식 완료! 아래 입력칸에서 내용을 자유롭게 수정·편집한 뒤 적용하세요.'
      : '인식된 텍스트가 없습니다. 이미지를 다시 확인하거나 직접 입력해 주세요.';
    resultTa.focus();
  } catch (err) {
    statusEl.textContent = 'OCR 인식 중 오류가 발생했습니다. 텍스트를 직접 입력해 적용할 수 있습니다.';
    hub.showNotice(err?.message || 'OCR 인식 실패', 'err');
  }
}

function applyOcrText(mode = 'replace') {
  const text = document.getElementById('ocrResultTextarea')?.value || '';
  if (!text.trim()) return hub.showNotice('적용할 텍스트를 입력하거나 OCR로 먼저 추출해 주세요.', 'err');

  let targetEl = null;
  if (ocrContext.targetType === 'q_answer') {
    targetEl = document.getElementById(`qAnsTextarea_${ocrContext.postId}_${ocrContext.memberName}`);
  } else {
    targetEl = document.getElementById('postContent');
  }

  if (!targetEl) {
    closeOcrModal();
    return hub.showNotice('입력 대상 칸을 찾지 못했습니다.', 'err');
  }

  if (mode === 'append' && targetEl.value.trim()) {
    targetEl.value = `${targetEl.value.trim()}\n\n${text.trim()}`;
  } else {
    targetEl.value = text.trim();
  }

  closeOcrModal();
  targetEl.focus();
  hub.showNotice('OCR 텍스트가 입력칸에 적용되었습니다. 계속 자유롭게 편집할 수 있습니다.', 'ok');
}

/* ==================== 즉석 음성 녹음기 (일반 피드 · 멤버 구분 · 댓글 · 질문 답변) ==================== */
function getRecorderTargetLabel(ctx) {
  if (ctx.targetType === 'post') return '첨부 대상: 일반 피드 본문';
  if (ctx.targetType === 'post_slot') return `첨부 대상: 멤버 구분 [${ctx.slotName || '공통'}] 칸`;
  if (ctx.targetType === 'post_append') return ctx.slotName ? `첨부 대상: 기존 게시물 [${ctx.slotName}] 칸` : '첨부 대상: 기존 게시물 본문';
  if (ctx.targetType === 'comment') return '첨부 대상: 게시물 댓글';
  if (ctx.targetType === 'q_answer') return `첨부 대상: [${ctx.memberName}] 면접 답변`;
  return '첨부 대상: 스터디 파일';
}

function openVoiceRecorderModal(context) {
  if (isUiDemoUser()) return hub.showNotice(UI_DEMO_RESTRICTION_MSG, 'err');
  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function' || typeof MediaRecorder === 'undefined') {
    return hub.showNotice('이 브라우저에서는 마이크 즉석 녹음 기능을 지원하지 않습니다.', 'err');
  }
  voiceRecContext = Object.assign({ targetType: 'post', postId: '', slotName: '', memberName: '' }, context || {});
  document.getElementById('recTargetLabel').textContent = getRecorderTargetLabel(voiceRecContext);
  resetVoiceRecorderState();
  document.getElementById('voiceRecorderModal').style.display = 'flex';
}

function cleanupVoiceRecorderResources() {
  if (voiceRecTimerId) { clearInterval(voiceRecTimerId); voiceRecTimerId = null; }
  if (voiceMeterRafId) { cancelAnimationFrame(voiceMeterRafId); voiceMeterRafId = null; }
  if (voiceMediaStream) {
    try { voiceMediaStream.getTracks().forEach((t) => t.stop()); } catch (_) {}
    voiceMediaStream = null;
  }
  if (voiceAudioCtx) {
    try { voiceAudioCtx.close(); } catch (_) {}
    voiceAudioCtx = null;
  }
  voiceAnalyser = null;
  voiceMediaRecorder = null;
}

function resetVoiceRecorderState() {
  cleanupVoiceRecorderResources();
  voiceAudioChunks = [];
  voiceRecordedBlob = null;
  voiceRecElapsedSec = 0;

  document.getElementById('recStateBadge').textContent = '녹음 준비 완료';
  document.getElementById('recTimerDisplay').textContent = '00:00';
  document.getElementById('recMeterFill').style.width = '0%';
  document.getElementById('recStartBtn').disabled = false;
  document.getElementById('recPauseBtn').disabled = true;
  document.getElementById('recPauseBtn').textContent = '일시정지';
  document.getElementById('recStopBtn').disabled = true;
  document.getElementById('recResultSection').style.display = 'none';
  document.getElementById('recPreviewPlayerWrap').innerHTML = '';
}

function closeVoiceRecorderModal() {
  cleanupVoiceRecorderResources();
  document.getElementById('recPreviewPlayerWrap').innerHTML = '';
  document.getElementById('voiceRecorderModal').style.display = 'none';
}

function handleVoiceRecorderBackdropClick(e) {
  if (e.target?.id === 'voiceRecorderModal') closeVoiceRecorderModal();
}

function pickSupportedAudioMime() {
  const candidates = [
    { mime: 'audio/mp4', ext: 'm4a' },
    { mime: 'audio/webm;codecs=opus', ext: 'webm' },
    { mime: 'audio/webm', ext: 'webm' },
    { mime: 'audio/ogg;codecs=opus', ext: 'ogg' }
  ];
  for (const c of candidates) {
    if (typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported(c.mime)) {
      return c;
    }
  }
  return { mime: '', ext: 'webm' };
}

function buildDefaultRecordingName(ext) {
  const d = new Date();
  const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}_${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}${String(d.getSeconds()).padStart(2, '0')}`;
  const tag = voiceRecContext.memberName || voiceRecContext.slotName || session?.name || '음성';
  return `녹음_${tag}_${stamp}.${ext}`;
}

async function startVoiceRecording() {
  try {
    resetVoiceRecorderState();
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    voiceMediaStream = stream;

    const chosen = pickSupportedAudioMime();
    voiceRecordedMime = chosen.mime || 'audio/webm';
    voiceRecordedExt = chosen.ext;

    const recorder = chosen.mime ? new MediaRecorder(stream, { mimeType: chosen.mime }) : new MediaRecorder(stream);
    voiceMediaRecorder = recorder;
    voiceAudioChunks = [];

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) voiceAudioChunks.push(ev.data);
    };

    recorder.onstop = () => {
      const finalMime = recorder.mimeType || voiceRecordedMime || 'audio/webm';
      voiceRecordedBlob = new Blob(voiceAudioChunks, { type: finalMime });
      cleanupVoiceRecorderResources();

      document.getElementById('recStateBadge').textContent = '녹음 완료! 아래에서 미리듣기 후 첨부하세요.';
      document.getElementById('recStartBtn').disabled = false;
      document.getElementById('recPauseBtn').disabled = true;
      document.getElementById('recStopBtn').disabled = true;

      const defaultName = buildDefaultRecordingName(voiceRecordedExt);
      document.getElementById('recFileNameInput').value = defaultName;

      const previewUrl = URL.createObjectURL(voiceRecordedBlob);
      const wrap = document.getElementById('recPreviewPlayerWrap');
      wrap.innerHTML = '';
      wrap.appendChild(buildCustomAudioPlayer(previewUrl, defaultName));
      document.getElementById('recResultSection').style.display = 'flex';
    };

    try {
      const AudioContextCls = window.AudioContext || window.webkitAudioContext;
      if (AudioContextCls) {
        voiceAudioCtx = new AudioContextCls();
        const src = voiceAudioCtx.createMediaStreamSource(stream);
        voiceAnalyser = voiceAudioCtx.createAnalyser();
        voiceAnalyser.fftSize = 256;
        src.connect(voiceAnalyser);
        const dataArr = new Uint8Array(voiceAnalyser.frequencyBinCount);
        const updateMeter = () => {
          if (!voiceAnalyser) return;
          voiceAnalyser.getByteFrequencyData(dataArr);
          let sum = 0;
          for (let i = 0; i < dataArr.length; i++) sum += dataArr[i];
          const avg = sum / dataArr.length;
          const pct = Math.min(100, Math.round((avg / 128) * 100));
          document.getElementById('recMeterFill').style.width = `${pct}%`;
          voiceMeterRafId = requestAnimationFrame(updateMeter);
        };
        updateMeter();
      }
    } catch (_) {}

    recorder.start(250);
    document.getElementById('recStateBadge').textContent = '● 녹음 중...';
    document.getElementById('recStartBtn').disabled = true;
    document.getElementById('recPauseBtn').disabled = false;
    document.getElementById('recStopBtn').disabled = false;

    voiceRecElapsedSec = 0;
    document.getElementById('recTimerDisplay').textContent = '00:00';
    voiceRecTimerId = setInterval(() => {
      if (voiceMediaRecorder && voiceMediaRecorder.state === 'recording') {
        voiceRecElapsedSec += 1;
        document.getElementById('recTimerDisplay').textContent = formatSec(voiceRecElapsedSec);
      }
    }, 1000);
  } catch (err) {
    cleanupVoiceRecorderResources();
    hub.showNotice('마이크 권한을 허용해야 즉석 녹음을 사용할 수 있습니다.', 'err');
  }
}

function togglePauseVoiceRecording() {
  if (!voiceMediaRecorder) return;
  const pauseBtn = document.getElementById('recPauseBtn');
  if (voiceMediaRecorder.state === 'recording') {
    voiceMediaRecorder.pause();
    document.getElementById('recStateBadge').textContent = '❚❚ 일시정지됨';
    pauseBtn.textContent = '계속 녹음';
  } else if (voiceMediaRecorder.state === 'paused') {
    voiceMediaRecorder.resume();
    document.getElementById('recStateBadge').textContent = '● 녹음 중...';
    pauseBtn.textContent = '일시정지';
  }
}

function stopVoiceRecording() {
  if (voiceMediaRecorder && (voiceMediaRecorder.state === 'recording' || voiceMediaRecorder.state === 'paused')) {
    voiceMediaRecorder.stop();
  }
}

async function confirmAttachVoiceRecording() {
  if (!voiceRecordedBlob) return;
  const rawName = document.getElementById('recFileNameInput')?.value.trim() || buildDefaultRecordingName(voiceRecordedExt);
  const finalName = normalizeRenamedFileName(rawName, `recording.${voiceRecordedExt}`);
  const fileObj = new File([voiceRecordedBlob], finalName, { type: voiceRecordedBlob.type || voiceRecordedMime, lastModified: Date.now() });

  const ctx = Object.assign({}, voiceRecContext);
  const confirmBtn = document.getElementById('recAttachConfirmBtn');
  if (confirmBtn) confirmBtn.disabled = true;

  try {
    if (ctx.targetType === 'post') {
      addPostFiles([fileObj]);
      closeVoiceRecorderModal();
      hub.showNotice(`녹음 파일("${finalName}")이 본문 첨부에 추가되었습니다.`, 'ok');
      return;
    }

    if (ctx.targetType === 'post_slot') {
      addMemberSplitFiles(ctx.slotName || '공통', [fileObj]);
      closeVoiceRecorderModal();
      hub.showNotice(`[${ctx.slotName || '공통'}] 칸에 녹음 파일("${finalName}")이 추가되었습니다.`, 'ok');
      return;
    }

    if (ctx.targetType === 'comment') {
      const cur = stagedCommentFiles.get(ctx.postId) || [];
      cur.push(buildStagedEntry(fileObj, ''));
      stagedCommentFiles.set(ctx.postId, cur);
      renderStagedCommentFiles(ctx.postId);
      closeVoiceRecorderModal();
      hub.showNotice(`댓글 첨부에 녹음 파일("${finalName}")이 추가되었습니다.`, 'ok');
      return;
    }

    if (ctx.targetType === 'post_append') {
      closeVoiceRecorderModal();
      await appendFilesDirectlyToPost(ctx.postId, [fileObj], ctx.slotName || '');
      return;
    }

    if (ctx.targetType === 'q_answer') {
      const key = `${ctx.postId}::${ctx.memberName}`;
      if (activeQuestionEditors.has(key)) {
        const cur = stagedQuestionAnswerFiles.get(key) || [];
        cur.push(buildStagedEntry(fileObj, ''));
        stagedQuestionAnswerFiles.set(key, cur);
        renderQuestionsOnly();
        renderFeed();
        closeVoiceRecorderModal();
        hub.showNotice(`[${ctx.memberName}] 답변 편집 칸에 녹음 파일이 추가되었습니다. '답변 저장'을 눌러 완료하세요.`, 'ok');
      } else {
        closeVoiceRecorderModal();
        await attachFilesDirectlyToQuestionAnswer(ctx.postId, ctx.memberName, [fileObj]);
      }
    }
  } finally {
    if (confirmBtn) confirmBtn.disabled = false;
  }
}

/* ==================== 회차 · 일정 반복 계산 ==================== */
function parseRoundNumber(label) {
  const m = String(label || '').trim().match(/(\d+)\s*회차/);
  return m ? Number(m[1]) : 0;
}

function formatRoundLabel(num) {
  return Number(num || 0) > 0 ? `${Number(num)}회차` : '';
}

function addDaysToYmd(ymdStr, days) {
  const [y, m, d] = String(ymdStr || '').split('-').map(Number);
  if (!y || !m || !d) return '';
  return hub.toDateYmd(new Date(y, m - 1, d + Number(days || 0)));
}

function getOccurrenceIndexOnDate(sch, ymdStr) {
  if (!sch || !sch.date || !ymdStr) return 0;
  const repeatDays = Array.isArray(sch.repeatDays)
    ? Array.from(new Set(sch.repeatDays.map(Number))).sort((a, b) => a - b)
    : [];
  if (!repeatDays.length) return sch.date === ymdStr ? 1 : 0;
  if (ymdStr < sch.date || (sch.repeatEndDate && ymdStr > sch.repeatEndDate)) return 0;

  const [ty, tm, td] = ymdStr.split('-').map(Number);
  const targetDt = new Date(ty, tm - 1, td);
  if (!repeatDays.includes(targetDt.getDay())) return 0;

  const [sy, sm, sd] = sch.date.split('-').map(Number);
  const startDt = new Date(sy, sm - 1, sd);
  const diffDays = Math.round((targetDt - startDt) / 86400000);
  if (diffDays < 0) return 0;

  let count = Math.floor(diffDays / 7) * repeatDays.length;
  const startDow = startDt.getDay();
  for (let offset = 0; offset <= diffDays % 7; offset++) {
    if (repeatDays.includes((startDow + offset) % 7)) count += 1;
  }
  return count;
}

function getScheduleRoundForDate(sch, ymdStr) {
  if (!sch) return '';
  const repeatDays = Array.isArray(sch.repeatDays) ? sch.repeatDays : [];
  const baseNum = parseRoundNumber(sch.roundLabel);
  if (!repeatDays.length) return sch.roundLabel || '';
  const occIdx = getOccurrenceIndexOnDate(sch, ymdStr);
  if (occIdx <= 0) return sch.roundLabel || '';
  return formatRoundLabel((baseNum > 0 ? baseNum : 1) + (occIdx - 1));
}

function getMaxRoundFromSchedule(sch) {
  if (!sch) return 0;
  const repeatDays = Array.isArray(sch.repeatDays) ? sch.repeatDays : [];
  const baseNum = parseRoundNumber(sch.roundLabel);
  if (!repeatDays.length) return baseNum;
  const startRoundNum = baseNum > 0 ? baseNum : 1;
  const endLimit = sch.repeatEndDate || addDaysToYmd(sch.date, 84);
  if (!endLimit || endLimit < sch.date) return startRoundNum;

  const [sy, sm, sd] = sch.date.split('-').map(Number);
  const [ey, em, ed] = endLimit.split('-').map(Number);
  const spanDays = Math.max(0, Math.round((new Date(ey, em - 1, ed) - new Date(sy, sm - 1, sd)) / 86400000));
  const daySet = new Set(repeatDays.map(Number));
  let occurrences = 0;
  for (let i = 0; i <= spanDays; i++) {
    if (daySet.has(new Date(sy, sm - 1, sd + i).getDay())) occurrences += 1;
  }
  return occurrences > 0 ? startRoundNum + occurrences - 1 : startRoundNum;
}

function getLatestScheduleRoundNumber() {
  let maxN = 0;
  (Array.isArray(schedules) ? schedules : []).forEach((s) => {
    maxN = Math.max(maxN, parseRoundNumber(s && s.roundLabel), getMaxRoundFromSchedule(s));
  });
  return Number.isFinite(maxN) && maxN >= 0 ? maxN : 0;
}

function findScheduleByRoundLabel(roundLabel, preferredDate = '') {
  const target = String(roundLabel || '').trim();
  if (!target) return null;

  const matches = [];
  (Array.isArray(schedules) ? schedules : []).forEach((sch) => {
    if (!sch) return;
    if (String(sch.roundLabel || '').trim() === target) {
      matches.push({ schedule: sch, date: sch.date || '' });
    }
    const repeatDays = Array.isArray(sch.repeatDays) ? sch.repeatDays : [];
    if (repeatDays.length && sch.date) {
      const endLimit = sch.repeatEndDate || addDaysToYmd(sch.date, 180);
      const [sy, sm, sd] = sch.date.split('-').map(Number);
      const [ey, em, ed] = endLimit.split('-').map(Number);
      const spanDays = Math.max(0, Math.min(365, Math.round((new Date(ey, em - 1, ed) - new Date(sy, sm - 1, sd)) / 86400000)));
      for (let i = 0; i <= spanDays; i++) {
        const ymd = addDaysToYmd(sch.date, i);
        if (getScheduleRoundForDate(sch, ymd) === target) {
          matches.push({ schedule: sch, date: ymd });
        }
      }
    }
  });

  if (!matches.length) return null;
  if (preferredDate) {
    const exactDate = matches.find((m) => m.date === preferredDate || m.schedule.date === preferredDate);
    if (exactDate) return exactDate;
  }
  if (selectedDateStr) {
    const nearSelected = matches.find((m) => m.date === selectedDateStr);
    if (nearSelected) return nearSelected;
  }
  return matches[0];
}

function populateScheduleRoundSelect(selectEl, { preserveValue = null, selectNextByDefault = true } = {}) {
  if (!selectEl) return;
  const nextN = Math.max(1, getLatestScheduleRoundNumber() + 1);
  const nextLabel = formatRoundLabel(nextN);
  const maxShow = Math.max(20, nextN + 15);
  const roundOptions = Array.from({ length: maxShow }, (_, i) => `${i + 1}회차`);
  if (preserveValue && !roundOptions.includes(preserveValue)) {
    roundOptions.unshift(preserveValue);
  }
  selectEl.innerHTML = [
    '<option value="">회차 없음</option>',
    ...roundOptions.map((r) => `<option value="${hub.escapeHtml(r)}">${hub.escapeHtml(r)}</option>`)
  ].join('');

  if (preserveValue !== null && preserveValue !== '') {
    selectEl.value = preserveValue;
  } else if (selectNextByDefault) {
    selectEl.value = nextLabel;
  } else {
    selectEl.value = '';
  }
}

function populatePostRoundSelect(selectEl, { preserveValue = null } = {}) {
  if (!selectEl) return;
  const roundSet = new Set();
  for (let i = 1; i <= 30; i++) roundSet.add(`${i}회차`);
  (Array.isArray(schedules) ? schedules : []).forEach((s) => {
    if (s && s.roundLabel) roundSet.add(String(s.roundLabel).trim());
  });
  (Array.isArray(sheetPosts) ? sheetPosts : []).forEach((p) => {
    const r = getEffectivePostRound(p);
    if (r) roundSet.add(r);
  });
  if (preserveValue) roundSet.add(String(preserveValue).trim());

  const sortedRounds = Array.from(roundSet).sort((a, b) => {
    const na = parseRoundNumber(a);
    const nb = parseRoundNumber(b);
    if (na && nb && na !== nb) return na - nb;
    return a.localeCompare(b, 'ko');
  });

  selectEl.innerHTML = [
    '<option value="">회차 없음</option>',
    ...sortedRounds.map((r) => `<option value="${hub.escapeHtml(r)}">${hub.escapeHtml(r)}</option>`)
  ].join('');

  if (preserveValue !== null && preserveValue !== '') {
    selectEl.value = preserveValue;
  } else {
    selectEl.value = '';
  }
}

function refreshRoundDropdowns(keepValues = false) {
  const schSel = document.getElementById('schRound');
  const postSel = document.getElementById('postRound');
  populateScheduleRoundSelect(schSel, keepValues ? { preserveValue: schSel ? schSel.value : '' } : { selectNextByDefault: true });
  populatePostRoundSelect(postSel, keepValues ? { preserveValue: postSel ? postSel.value : '' } : { preserveValue: '' });
}

/* ==================== 비밀번호 변경 ==================== */
function isBirthdayPasswordFormat(pw) {
  const s = String(pw || '').trim();
  return /^(0[1-9]|1[0-2])(0[1-9]|[12][0-9]|3[01])$/.test(s)
    || /^(19|20)\d{2}[-./]?(0[1-9]|1[0-2])[-./]?(0[1-9]|[12][0-9]|3[01])$/.test(s);
}

function isSameAsBirthday(pw, currentPw) {
  const clean = String(pw || '').trim().replace(/[^0-9]/g, '');
  const cleanCur = String(currentPw || '').trim().replace(/[^0-9]/g, '');
  if (isBirthdayPasswordFormat(pw)) return true;
  if (cleanCur && clean && clean === cleanCur && isBirthdayPasswordFormat(currentPw)) return true;
  return clean.length === 8 && isBirthdayPasswordFormat(clean.slice(4));
}

function openPasswordModal(forced = false, presetCurPw = '') {
  isForcedPasswordChange = Boolean(forced);
  document.getElementById('pwModalTitle').textContent = isForcedPasswordChange ? '비밀번호 필수 변경 (생일 로그인)' : '비밀번호 변경';
  document.getElementById('pwForceNotice').style.display = isForcedPasswordChange ? 'block' : 'none';
  document.getElementById('pwModalCloseBtn').style.display = isForcedPasswordChange ? 'none' : 'inline-flex';
  document.getElementById('curPwInput').value = presetCurPw || '';
  document.getElementById('newPwInput').value = '';
  document.getElementById('newPwConfirmInput').value = '';
  document.getElementById('passwordModal').style.display = 'flex';
  document.getElementById(presetCurPw ? 'newPwInput' : 'curPwInput').focus();
}

function closePasswordModal() {
  if (isForcedPasswordChange) return hub.showNotice('생일 비밀번호를 변경한 뒤 이용해 주세요.', 'err');
  document.getElementById('passwordModal').style.display = 'none';
}

async function handleChangePassword(e) {
  e.preventDefault();
  const currentPassword = document.getElementById('curPwInput').value.trim();
  const newPassword = document.getElementById('newPwInput').value.trim();
  const confirmPassword = document.getElementById('newPwConfirmInput').value.trim();
  if (newPassword !== confirmPassword) return hub.showNotice('새 비밀번호 확인이 일치하지 않습니다.', 'err');
  if (isSameAsBirthday(newPassword, currentPassword)) return hub.showNotice('생일은 새 비밀번호로 등록할 수 없습니다.', 'err');

  const btn = document.getElementById('pwChangeSubmitBtn');
  btn.disabled = true;
  const res = await hub.callGasApi('changeMyPassword', {
    token: session?.token || '',
    currentPassword,
    newPassword
  }, 'POST');
  btn.disabled = false;
  if (!res?.ok) return hub.showNotice(res?.error || '비밀번호 변경에 실패했습니다.', 'err');

  isForcedPasswordChange = false;
  session.mustChangePassword = false;
  session.isBirthdayPassword = false;
  hub.saveSession(session);
  document.getElementById('passwordModal').style.display = 'none';
  hub.showNotice('비밀번호가 변경되었습니다.', 'ok');
}

/* ==================== 멘션 & 캘린더 ==================== */
function refreshMentionMembers() {
  const set = new Set(['양승민', '박은정', '이인혜', '문태양']);
  if (session?.name && !isUiDemoUser()) set.add(String(session.name).trim());
  schedules.forEach((s) => { if (s.authorName) set.add(String(s.authorName).trim()); });
  sheetPosts.forEach((p) => {
    if (p.author && !p.isAnonymous) set.add(String(p.author).trim());
    (p.comments || []).forEach((c) => { if (c.author && !c.isAnonymous) set.add(String(c.author).trim()); });
  });
  studyMembers = Array.from(set).filter(Boolean);
}

function onCommentInput(inputEl, postId) {
  const bar = document.getElementById(`mentionBar_${postId}`);
  if (!bar) return;
  const match = inputEl.value.match(/(?:^|\s)@([가-힣a-zA-Z0-9_-]*)$/);
  if (!match) return bar.classList.remove('is-show');
  const q = match[1].toLowerCase();
  const candidates = studyMembers.filter((m) => m.toLowerCase().includes(q));
  if (!candidates.length) return bar.classList.remove('is-show');
  bar.innerHTML = `<span style="font-size:0.72rem; font-weight:900;">멘션:</span>` +
    candidates.map((name) => `<button type="button" class="mention-pick-btn" onclick="insertMention('${postId}', '${hub.escapeHtml(name)}')">@${hub.escapeHtml(name)}</button>`).join('');
  bar.classList.add('is-show');
}

function insertMention(postId, memberName) {
  const input = document.getElementById(`commentForm_${postId}`)?.querySelector('input[type="text"]');
  if (!input) return;
  const updated = input.value.replace(/(?:^|\s)@[가-힣a-zA-Z0-9_-]*$/, (full) => `${full.startsWith(' ') ? ' ' : ''}@${memberName} `);
  input.value = updated === input.value ? `${input.value}@${memberName} ` : updated;
  document.getElementById(`mentionBar_${postId}`)?.classList.remove('is-show');
  input.focus();
}

function formatTextWithMentions(rawText) {
  return hub.escapeHtml(rawText || '').replace(/(^|\s)@([가-힣a-zA-Z0-9_-]{2,20})/g, (_, sp, name) => `${sp}<span class="mention-tag">@${name}</span>`);
}

function extractMentionedNames(text) {
  const names = [];
  const regex = /(?:^|\s)@([가-힣a-zA-Z0-9_-]{2,20})/g;
  let m;
  while ((m = regex.exec(String(text || ''))) !== null) names.push(m[1]);
  return names;
}

function getSchedulesForDate(ymdStr) {
  return schedules.filter((s) => getOccurrenceIndexOnDate(s, ymdStr) > 0);
}

function shiftMonth(delta) {
  ensureValidCalendarState();
  calMonth += Number(delta || 0);
  ensureValidCalendarState();
  renderCalendar();
}

function goToday() {
  const d = new Date();
  calYear = d.getFullYear();
  calMonth = d.getMonth();
  selectCalendarDate(hub.toDateYmd(d));
}

function selectCalendarDate(ymdStr, focusScheduleId = '') {
  selectedDateStr = ymdStr;
  highlightedScheduleId = focusScheduleId || '';
  const [y, m] = String(ymdStr || '').split('-').map(Number);
  if (y && m) {
    calYear = y;
    calMonth = m - 1;
  }
  ensureValidCalendarState();
  const schDateEl = document.getElementById('schDate');
  if (schDateEl) schDateEl.value = selectedDateStr;
  renderCalendar();
}

function renderCalendar() {
  ensureValidCalendarState();
  const daysGridEl = document.getElementById('calDaysGrid');
  if (!daysGridEl) return;

  const monthNames = ['1월', '2월', '3월', '4월', '5월', '6월', '7월', '8월', '9월', '10월', '11월', '12월'];
  const monthTitleEl = document.getElementById('calMonthTitle');
  const selLabelEl = document.getElementById('selectedDateLabel');
  if (monthTitleEl) monthTitleEl.textContent = `${calYear}년 ${monthNames[calMonth]}`;
  if (selLabelEl) selLabelEl.textContent = `선택일: ${selectedDateStr}`;

  const todayStr = hub.toDateYmd(new Date());
  const gridStart = new Date(calYear, calMonth, 1 - new Date(calYear, calMonth, 1).getDay());
  const cells = [];

  for (let i = 0; i < 42; i++) {
    const cur = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i);
    const ymd = hub.toDateYmd(cur);
    const cls = ['cal-day-btn'];
    if (cur.getMonth() !== calMonth) cls.push('is-muted');
    if (ymd === todayStr) cls.push('is-today');
    if (ymd === selectedDateStr) cls.push('is-selected');
    const dayItems = getDisplaySchedulesForDate(ymd);
    const badges = dayItems.slice(0, 2).map((item) => {
      const r = getScheduleRoundForDate(item, ymd);
      return `<div class="cal-dot-item">${r ? `[${hub.escapeHtml(r)}] ` : ''}${hub.escapeHtml(item.title)}</div>`;
    }).join('');
    const extra = dayItems.length > 2 ? `<div style="font-size:0.66rem; font-weight:900;">+${dayItems.length - 2}건</div>` : '';
    cells.push(`<button type="button" class="${cls.join(' ')}" onclick="selectCalendarDate('${ymd}')"><span class="cal-day-num">${cur.getDate()}</span>${badges}${extra}</button>`);
  }
  daysGridEl.innerHTML = cells.join('');
  renderDaySchedules();
}

function renderDaySchedules() {
  ensureQuickQuestionScheduleBar();
  const wdNames = ['일', '월', '화', '수', '목', '금', '토'];
  const [y, m, d] = selectedDateStr.split('-').map(Number);
  const headingEl = document.getElementById('dayScheduleHeading');
  const container = document.getElementById('dayScheduleList');
  if (!headingEl || !container) return;

  const headingText = `${selectedDateStr} (${wdNames[new Date(y, m - 1, d).getDay()]}) 일정`;
  headingEl.textContent = headingText;
  headingEl.style.whiteSpace = 'nowrap';
  headingEl.style.flexShrink = '0';

  if (headingEl.parentElement) {
    headingEl.parentElement.style.display = 'flex';
    headingEl.parentElement.style.justifyContent = 'space-between';
    headingEl.parentElement.style.alignItems = 'center';
    headingEl.parentElement.style.gap = '8px';
    headingEl.parentElement.style.flexWrap = 'wrap';
    headingEl.parentElement.style.width = '100%';
  }

  const newSchBtn = document.querySelector('#mainCalendarSection button[onclick*="startNewSchedule"]');
  if (newSchBtn) {
    newSchBtn.style.whiteSpace = 'nowrap';
    newSchBtn.style.flexShrink = '0';
    newSchBtn.style.writingMode = 'horizontal-tb';
    newSchBtn.style.width = 'auto';
  }

  const list = getDisplaySchedulesForDate(selectedDateStr);
  if (!list.length) {
    container.innerHTML = '<div style="font-size:0.8rem; color:#555; font-weight:700;">등록된 일정이 없습니다. 아래 폼에서 일정을 먼저 저장해 보세요.</div>';
    return;
  }
  container.innerHTML = list.map((s) => {
    const wdLabel = (s.repeatDays || []).map((idx) => wdNames[idx]).join(',');
    const occRound = getScheduleRoundForDate(s, selectedDateStr);
    const isHi = highlightedScheduleId && s.id === highlightedScheduleId;
    const linkedIds = getScheduleLinkedQuestionIds(s, selectedDateStr);
    const linkedPosts = linkedIds
      .map((qid) => sheetPosts.find((p) => String(p.id) === String(qid)))
      .filter(Boolean);

    const linkedQuestionsHtml = linkedPosts.length
      ? `<div style="display:flex; flex-direction:column; gap:4px; padding:6px 8px; border:1.5px solid #111; background:#fff;">
          <div style="font-size:0.72rem; font-weight:900; color:#333;">연결된 면접 질문 (${linkedPosts.length})</div>
          ${linkedPosts.map((qp) => `
            <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; font-size:0.76rem; padding:3px 5px; background:#f8fafc; border:1px solid #ddd;">
              <button type="button" style="text-align:left; font-weight:800; color:#111; background:none; border:none; padding:0; cursor:pointer; overflow-wrap:anywhere;" onclick="jumpToLinkedQuestionCard('${hub.escapeHtml(qp.id)}')">
                Q. ${hub.escapeHtml(formatQuestionOptionText(qp))}
              </button>
              <button type="button" class="btn sm red" style="padding:1px 6px; font-size:0.68rem; flex-shrink:0;" onclick="unlinkQuestionFromSchedule('${hub.escapeHtml(s.id)}', '${hub.escapeHtml(qp.id)}')">해제</button>
            </div>
          `).join('')}
        </div>`
      : '';

    return `
      <div class="sch-card ${isHi ? 'is-highlight' : ''}">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap;">
          <div><span class="pill">${hub.escapeHtml(s.category)}</span>${occRound ? `<span class="pill round">${hub.escapeHtml(occRound)}</span>` : ''}${linkedIds.length > 0 ? `<span class="pill study">연결 질문 ${linkedIds.length}개</span>` : ''}<strong style="font-size:0.88rem; margin-left:4px;">${hub.escapeHtml(s.title)}</strong></div>
          <span style="font-size:0.72rem; font-weight:800;">${hub.escapeHtml(s.time || '')} · ${hub.escapeHtml(wdLabel ? `매주 ${wdLabel} 반복` : `단일(${s.date})`)}</span>
        </div>
        ${s.memo ? `<div style="font-size:0.78rem; font-weight:700; color:#333; white-space:pre-line;">${hub.escapeHtml(s.memo)}</div>` : ''}
        ${linkedQuestionsHtml}
        <div class="row-actions">
          <button type="button" class="btn sm cyan" onclick="editSchedule('${s.id}')">편집</button>
          <button type="button" class="btn sm yellow" onclick="applyScheduleToPost('${s.id}', '${selectedDateStr}')">글쓰기에 연결</button>
          <button type="button" class="btn sm red" onclick="deleteSchedule('${s.id}')">삭제</button>
        </div>
      </div>`;
  }).join('');
}

function startNewSchedule() {
  document.getElementById('schId').value = '';
  document.getElementById('schDate').value = selectedDateStr;
  ['schTime', 'schTitle', 'schRepeatEnd', 'schMemo'].forEach((id) => { document.getElementById(id).value = ''; });
  document.getElementById('schCategory').value = '스터디';
  document.querySelectorAll('#repeatWeekdayChecks input[type="checkbox"]').forEach((c) => { c.checked = false; });
  populateScheduleRoundSelect(document.getElementById('schRound'), { selectNextByDefault: true });
}

function editSchedule(schId) {
  const s = schedules.find((x) => x.id === schId);
  if (!s) return;
  document.getElementById('schId').value = s.id;
  document.getElementById('schDate').value = s.date || selectedDateStr;
  document.getElementById('schTime').value = s.time || '';
  document.getElementById('schCategory').value = s.category || '스터디';
  document.getElementById('schTitle').value = s.title || '';
  document.getElementById('schRepeatEnd').value = s.repeatEndDate || '';
  document.getElementById('schMemo').value = s.memo || '';
  const set = new Set(s.repeatDays || []);
  document.querySelectorAll('#repeatWeekdayChecks input[type="checkbox"]').forEach((c) => { c.checked = set.has(Number(c.value)); });
  populateScheduleRoundSelect(document.getElementById('schRound'), { preserveValue: getScheduleRoundForDate(s, selectedDateStr) || s.roundLabel || '' });
  document.getElementById('schTitle').focus();
}

async function handleSaveSchedule(e) {
  e.preventDefault();
  const repeatDays = Array.from(document.querySelectorAll('#repeatWeekdayChecks input[type="checkbox"]:checked')).map((c) => Number(c.value));
  let roundLabel = document.getElementById('schRound').value.trim();
  if (repeatDays.length > 0 && !roundLabel) roundLabel = formatRoundLabel(getLatestScheduleRoundNumber() + 1);

  const schIdVal = document.getElementById('schId').value.trim();
  const existingSch = schIdVal ? schedules.find((x) => x.id === schIdVal) : null;

  const btn = document.getElementById('schSaveBtn');
  btn.disabled = true;
  const res = await hub.saveSchedule({
    id: schIdVal,
    date: document.getElementById('schDate').value.trim(),
    time: document.getElementById('schTime').value.trim(),
    category: document.getElementById('schCategory').value,
    roundLabel,
    title: document.getElementById('schTitle').value.trim(),
    repeatDays,
    repeatEndDate: document.getElementById('schRepeatEnd').value.trim(),
    memo: document.getElementById('schMemo').value.trim(),
    linkedQuestionIds: existingSch ? getScheduleLinkedQuestionIds(existingSch) : [],
    linkedQuestionDates: (existingSch && existingSch.linkedQuestionDates && typeof existingSch.linkedQuestionDates === 'object')
      ? existingSch.linkedQuestionDates
      : {}
  });
  btn.disabled = false;
  if (!res?.ok) return hub.showNotice(res?.error || '일정 저장에 실패했습니다.', 'err');
  hub.showNotice('일정이 저장되었습니다.', 'ok');
  startNewSchedule();
  await loadSchedulesFromSheet();
  renderAllPostViews();
}

async function deleteSchedule(schId) {
  const res = await hub.deleteSchedule(schId);
  if (!res?.ok) return hub.showNotice(res?.error || '일정 삭제에 실패했습니다.', 'err');
  hub.showNotice('일정이 삭제되었습니다.', 'ok');
  await Promise.all([loadSchedulesFromSheet(), loadPostsFromSheet()]);
}

async function loadSchedulesFromSheet() {
  if (!hub.isGasConfigured()) { refreshRoundDropdowns(); renderCalendar(); return; }
  try {
    const res = await hub.listSchedules();
    if (res?.ok) {
      schedules = Array.isArray(res.schedules) ? res.schedules : [];
      refreshMentionMembers(); refreshRoundDropdowns(); renderCalendar(); populatePostScheduleSelect();
    } else {
      refreshRoundDropdowns(); renderCalendar();
    }
  } catch (_) {
    refreshRoundDropdowns(); renderCalendar();
  }
}

function populatePostScheduleSelect() {
  const sel = document.getElementById('postScheduleSelect');
  if (!sel) return;
  const prev = sel.value;
  sel.innerHTML = ['<option value="">연결할 스터디 일정 선택 (선택)</option>', ...schedules.map((s) => {
    const r = getScheduleRoundForDate(s, selectedDateStr) || s.roundLabel || '';
    return `<option value="${hub.escapeHtml(s.id)}" data-date="${hub.escapeHtml(s.date)}" data-round="${hub.escapeHtml(r)}">${hub.escapeHtml(`${s.date}${r ? ` · ${r}` : ''} — ${s.title}`)}</option>`;
  })].join('');
  if (prev) sel.value = prev;
}

function syncScheduleDateFromSelect() {
  const sel = document.getElementById('postScheduleSelect');
  const opt = sel?.options[sel.selectedIndex];
  const isQuestion = String(document.getElementById('postCategory')?.value || '').trim() === '질문';
  if (!opt?.value) {
    if (isQuestion) populatePostRoundSelect(document.getElementById('postRound'), { preserveValue: '' });
    return;
  }
  const s = schedules.find((x) => x.id === opt.value);
  const d = opt.getAttribute('data-date') || '';
  if (d) document.getElementById('postScheduleDate').value = d;
  const r = s ? (getScheduleRoundForDate(s, d || selectedDateStr) || s.roundLabel || '') : (opt.getAttribute('data-round') || '');
  if (r) populatePostRoundSelect(document.getElementById('postRound'), { preserveValue: r });
  else if (isQuestion) populatePostRoundSelect(document.getElementById('postRound'), { preserveValue: '' });
}

function onPostRoundChange() {
  const isQuestion = String(document.getElementById('postCategory')?.value || '').trim() === '질문';
  const roundVal = document.getElementById('postRound')?.value.trim() || '';
  const schSel = document.getElementById('postScheduleSelect');
  const schDateEl = document.getElementById('postScheduleDate');
  if (!schSel || !schDateEl) return;

  if (isQuestion && !schSel.value && !schDateEl.value) {
    if (roundVal) {
      document.getElementById('postRound').value = '';
      hub.showNotice('질문 회차는 연결된 일정의 회차를 기준으로만 표시됩니다.', 'info', 2200);
    }
    return;
  }

  if (!roundVal) return;
  const matched = findScheduleByRoundLabel(roundVal, schDateEl.value);
  if (matched && matched.schedule) {
    schSel.value = matched.schedule.id;
    if (matched.date) schDateEl.value = matched.date;
    hub.showNotice(`${roundVal} 일정("${matched.schedule.title}") 정보를 불러왔습니다.`, 'info', 2000);
  }
}

function applyScheduleToPost(schId, ymdStr) {
  if (isUiDemoUser()) {
    switchView('feed', document.querySelector('.nav-card-btn[data-view="feed"]'));
    hub.showNotice(UI_DEMO_RESTRICTION_MSG, 'err');
    return;
  }
  const s = schedules.find((x) => x.id === schId);
  if (!s) return;
  const targetYmd = ymdStr || s.date;
  const occRound = getScheduleRoundForDate(s, targetYmd) || s.roundLabel || '';
  switchView('feed', document.querySelector('.nav-card-btn[data-view="feed"]'));
  document.getElementById('postScheduleSelect').value = s.id;
  document.getElementById('postScheduleDate').value = targetYmd;
  if (occRound) populatePostRoundSelect(document.getElementById('postRound'), { preserveValue: occRound });
  hub.showNotice(`"${s.title}" 일정(${targetYmd}${occRound ? ` · ${occRound}` : ''})이 연결되었습니다.`, 'ok');
  document.getElementById('postTitle').focus();
}

function jumpToScheduleLink(scheduleId, scheduleDate) {
  selectCalendarDate(scheduleDate || hub.toDateYmd(new Date()), scheduleId || '');
  document.getElementById('mainCalendarSection')?.scrollIntoView({ behavior: 'smooth' });
}

function jumpToPost(postId) {
  switchView('feed', document.querySelector('.nav-card-btn[data-view="feed"]'));
  if (isUiDemoUser()) {
    hub.showNotice(UI_DEMO_RESTRICTION_MSG, 'err');
    return;
  }
  currentFeedFilter = 'ALL';
  document.querySelectorAll('[data-cat]').forEach((b) => b.classList.toggle('is-active', b.getAttribute('data-cat') === 'ALL'));
  renderFeed();
  setTimeout(() => {
    const scope = document.getElementById('feedList') || document;
    const card = scope.querySelector(`#post_card_${CSS.escape(String(postId))}`);
    if (!card) return;
    document.querySelectorAll('.post-card.is-jump-target').forEach((el) => el.classList.remove('is-jump-target'));
    card.classList.add('is-jump-target');
    card.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setTimeout(() => card.classList.remove('is-jump-target'), 2200);
  }, 60);
}

/* ==================== 뷰 전환 & 질문 작성 안내 ==================== */
function onPostCategoryChange() {
  const cat = document.getElementById('postCategory')?.value || '';
  const isQuestion = String(cat).trim() === '질문';
  const hintBox = document.getElementById('questionComposerHint');
  const contentEl = document.getElementById('postContent');
  if (hintBox) hintBox.style.display = isQuestion ? 'block' : 'none';
  if (contentEl) {
    contentEl.placeholder = isQuestion
      ? '임용 면접 질문을 입력하세요. (회차는 연결된 날짜의 일정 회차를 참고합니다.)'
      : '연습 내용, 질문, 공유할 생각을 입력하세요.';
  }
  if (isQuestion) {
    const schId = document.getElementById('postScheduleSelect')?.value || '';
    const schDate = document.getElementById('postScheduleDate')?.value || '';
    const linkedRound = getLinkedScheduleRoundForPost({ category: '질문', scheduleId: schId, scheduleDate: schDate });
    populatePostRoundSelect(document.getElementById('postRound'), { preserveValue: linkedRound });
  }
}

function openQuestionComposer() {
  switchView('feed', document.querySelector('.nav-card-btn[data-view="feed"]'));
  if (isUiDemoUser()) {
    hub.showNotice(UI_DEMO_RESTRICTION_MSG, 'err');
    return;
  }
  const catEl = document.getElementById('postCategory');
  if (catEl) {
    catEl.value = '질문';
    onPostCategoryChange();
  }
  const contentEl = document.getElementById('postContent');
  if (contentEl) {
    contentEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    contentEl.focus();
  }
}

function switchView(viewName, btnEl) {
  ['feed', 'feedonly', 'questions', 'myfeedback', 'timer'].forEach((v) => {
    const el = document.getElementById(`view-${v}`);
    if (el) el.classList.toggle('hidden-view', v !== viewName);
  });
  document.querySelectorAll('.nav-card-btn').forEach((b) => b.classList.remove('is-active'));
  if (btnEl) btnEl.classList.add('is-active');
  if (viewName === 'feed') renderFeed();
  if (viewName === 'feedonly') renderFeedOnly();
  if (viewName === 'questions') renderQuestionsOnly();
  if (viewName === 'myfeedback') renderMyFeedback();
}

function filterFeed(cat, btnEl) {
  currentFeedFilter = cat;
  document.querySelectorAll('[data-cat]').forEach((b) => b.classList.remove('is-active'));
  if (btnEl) btnEl.classList.add('is-active');
  renderFeed();
}

function filterFeedOnly(cat, btnEl) {
  currentFeedOnlyFilter = cat;
  document.querySelectorAll('[data-feedonly-cat]').forEach((b) => b.classList.remove('is-active'));
  if (btnEl) btnEl.classList.add('is-active');
  renderFeedOnly();
}

function setQuestionFilterMode(mode) {
  const validModes = ['all', 'past', 'to_answer', 'upcoming', 'my_answered'];
  questionViewFilterMode = validModes.includes(mode) ? mode : 'all';
  renderQuestionsOnly();
}

function canEditQuestionPost(post) {
  if (!post || !session || isUiDemoUser()) return false;
  if (session.role === 'admin') return true;
  if (post.authorId && String(post.authorId) === String(session.userId)) return true;
  return Boolean(!post.isAnonymous && post.author && session.name && String(post.author).trim() === String(session.name).trim());
}

function toggleQuestionEdit(postId, open) {
  if (isUiDemoUser()) return hub.showNotice(UI_DEMO_RESTRICTION_MSG, 'err');
  const post = sheetPosts.find((p) => String(p.id) === String(postId));
  if (!post) return;
  if (open && !canEditQuestionPost(post)) {
    return hub.showNotice('작성자 또는 관리자만 질문을 수정할 수 있습니다.', 'err');
  }
  const key = String(post.id);
  if (open) editingQuestionPosts.add(key);
  else editingQuestionPosts.delete(key);

  renderAllPostViews();
  if (open) {
    setTimeout(() => {
      document.getElementById(`qEditContent_${post.id}`)?.focus();
    }, 30);
  }
}

async function handleSaveQuestionEdit(postId) {
  if (isUiDemoUser()) return hub.showNotice(UI_DEMO_RESTRICTION_MSG, 'err');
  const post = sheetPosts.find((p) => String(p.id) === String(postId));
  if (!post || !canEditQuestionPost(post)) {
    return hub.showNotice('질문 수정 권한이 없습니다.', 'err');
  }

  const titleEl = document.getElementById(`qEditTitle_${postId}`);
  const contentEl = document.getElementById(`qEditContent_${postId}`);
  const saveBtn = document.getElementById(`qEditSaveBtn_${postId}`);

  const nextTitle = String(titleEl?.value || '').trim() || '임용 스터디';
  const nextContent = String(contentEl?.value || '').trim();
  const syncedRound = getLinkedScheduleRoundForPost(post);

  if (!nextContent) {
    return hub.showNotice('질문 내용을 입력해 주세요.', 'err');
  }

  if (saveBtn) saveBtn.disabled = true;
  try {
    if (hub.isGasConfigured() && typeof hub.callGasApi === 'function') {
      try {
        const res = await hub.callGasApi('updatePost', {
          token: session?.token || '',
          postId: post.id,
          title: nextTitle,
          sessionRound: syncedRound,
          scheduleId: post.scheduleId || '',
          scheduleDate: post.scheduleDate || '',
          content: nextContent
        }, 'POST');
        if (res && res.ok === false) {
          throw new Error(res.error || '질문 수정에 실패했습니다.');
        }
      } catch (apiErr) {
        if (!/unknown action|unsupported|not found/i.test(String(apiErr?.message || ''))) {
          throw apiErr;
        }
      }
    }

    post.title = nextTitle;
    post.sessionRound = syncedRound;
    post.content = nextContent;
    editingQuestionPosts.delete(String(post.id));
    populateQuickQuestionScheduleSelect();
    renderMultiQuestionPickerList();
    refreshRoundDropdowns(true);
    hub.showNotice('질문이 수정되었습니다.', 'ok');
    renderAllPostViews();
  } catch (err) {
    hub.showNotice(err?.message || '질문 수정 중 오류가 발생했습니다.', 'err');
  } finally {
    if (saveBtn) saveBtn.disabled = false;
  }
}

function renderAllPostViews() {
  renderFeed();
  renderFeedOnly();
  renderQuestionsOnly();
  renderMyFeedback();
  updateUnansweredNotificationUI();
  populateQuickQuestionScheduleSelect();
  renderMultiQuestionPickerList();
  if (activeQuestionModalState) {
    openQuestionAnswerModal(activeQuestionModalState.postId, activeQuestionModalState.memberName);
  }
}

/* ==================== 파일 스테이징 ==================== */
const getFileExt = (name) => String(name || '').toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] || '';
const isPreviewSupported = (name) => PREVIEWABLE_EXTS.includes(getFileExt(name));
const formatFileSize = (bytes) => {
  const n = Number(bytes || 0);
  return !n ? '0B' : n < 1024 ? `${n}B` : n < 1048576 ? `${(n / 1024).toFixed(1)}KB` : `${(n / 1048576).toFixed(1)}MB`;
};

function normalizeRenamedFileName(rawInput, originalName) {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) return originalName;
  const origExt = getFileExt(originalName);
  return origExt && !getFileExt(trimmed) ? `${trimmed}.${origExt}` : trimmed;
}

function getActionIconSvg(type) {
  if (type === 'eye') return `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M1.5 12s4-7 10.5-7 10.5 7 10.5 7-4 7-10.5 7S1.5 12 1.5 12z"></path><circle cx="12" cy="12" r="3"></circle></svg>`;
  if (type === 'rename') return `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="1"></rect><line x1="8.5" y1="7.5" x2="15.5" y2="7.5"></line><line x1="12" y1="7.5" x2="12" y2="16.5"></line><line x1="8.5" y1="16.5" x2="15.5" y2="16.5"></line></svg>`;
  if (type === 'download') return `<svg viewBox="0 0 24 24" aria-hidden="true"><line x1="12" y1="4" x2="12" y2="15"></line><polyline points="7 11 12 16 17 11"></polyline><line x1="5" y1="20" x2="19" y2="20"></line></svg>`;
  return `<svg viewBox="0 0 24 24" aria-hidden="true"><line x1="6" y1="6" x2="18" y2="18"></line><line x1="18" y1="6" x2="6" y2="18"></line></svg>`;
}

function getFullscreenIconSvg() {
  return `<svg viewBox="0 0 24 24" aria-hidden="true"><polyline points="15 3 21 3 21 9"></polyline><polyline points="9 21 3 21 3 15"></polyline><polyline points="21 15 21 21 15 21"></polyline><polyline points="3 9 3 3 9 3"></polyline></svg>`;
}

const buildStagedEntry = (file, slot = '') => ({ id: `staged_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`, file, customName: file.name, slot });

function onTogglePostMemberSplit(checked) {
  const dz = document.getElementById('postDropzone');
  const splitDz = document.getElementById('memberSplitDropzone');
  if (dz) dz.style.display = checked ? 'none' : 'flex';
  if (splitDz) splitDz.style.display = checked ? 'flex' : 'none';
  if (checked) renderMemberSplitComposerSlots();
}

function renderMemberSplitComposerSlots() {
  const grid = document.getElementById('memberSplitSlotsGrid');
  if (!grid) return;
  grid.innerHTML = MEMBER_SPLIT_SLOTS.map((slotName, sIdx) => {
    const items = stagedMemberSplitFiles[slotName] || [];
    const pillsHtml = items.length
      ? items.map((entry, fIdx) => `<span class="staged-file-pill"><span>${hub.escapeHtml(entry.customName)}</span><span style="color:#666;">(${formatFileSize(entry.file.size)})</span><button type="button" class="staged-file-rename" onclick="renameMemberSplitFile('${hub.escapeHtml(slotName)}', ${fIdx})">이름 지정</button><button type="button" class="staged-file-remove" onclick="removeMemberSplitFile('${hub.escapeHtml(slotName)}', ${fIdx})">✕</button></span>`).join('')
      : '<span style="font-size:0.72rem; color:#555; font-weight:700;">첨부된 파일 없음</span>';
    return `
      <div class="member-slot-box ${slotName === '공통' ? 'is-common' : ''}" id="memberSlotBox_${sIdx}"
           ondragenter="onMemberSlotDragOver(event, ${sIdx}, true)" ondragover="onMemberSlotDragOver(event, ${sIdx}, true)"
           ondragleave="onMemberSlotDragOver(event, ${sIdx}, false)" ondrop="onMemberSlotDrop(event, '${hub.escapeHtml(slotName)}', ${sIdx})">
        <div class="member-slot-head">
          <span class="member-slot-badge">${hub.escapeHtml(slotName)}</span>
          <div class="row-actions" style="gap:4px;">
            <button type="button" class="custom-file-btn" style="padding:3px 8px; font-size:0.72rem;" onclick="document.getElementById('memberSlotInput_${sIdx}').click()">+ 파일</button>
            <button type="button" class="custom-file-btn rec" style="padding:3px 8px; font-size:0.72rem;" onclick="openVoiceRecorderModal({ targetType: 'post_slot', slotName: '${hub.escapeHtml(slotName)}' })">🎙️ 녹음</button>
          </div>
          <input type="file" id="memberSlotInput_${sIdx}" class="sr-file-input" multiple onchange="addMemberSplitFiles('${hub.escapeHtml(slotName)}', this.files); this.value='';">
        </div>
        <div class="staged-file-list">${pillsHtml}</div>
      </div>`;
  }).join('');
}

function addMemberSplitFiles(slotName, fileList) {
  if (isUiDemoUser()) {
    hub.showNotice(UI_DEMO_RESTRICTION_MSG, 'err');
    return;
  }
  if (!MEMBER_SPLIT_SLOTS.includes(slotName)) return;
  const incoming = Array.from(fileList || []).map((f) => buildStagedEntry(f, slotName));
  if (!incoming.length) return;
  stagedMemberSplitFiles[slotName] = (stagedMemberSplitFiles[slotName] || []).concat(incoming);
  renderMemberSplitComposerSlots();
}

function onMemberSlotDragOver(e, sIdx, active) {
  e.preventDefault(); e.stopPropagation();
  document.getElementById(`memberSlotBox_${sIdx}`)?.classList.toggle('is-dragover', Boolean(active));
}

function onMemberSlotDrop(e, slotName, sIdx) {
  e.preventDefault(); e.stopPropagation();
  document.getElementById(`memberSlotBox_${sIdx}`)?.classList.remove('is-dragover');
  if (e.dataTransfer?.files) addMemberSplitFiles(slotName, e.dataTransfer.files);
}

function renameMemberSplitFile(slotName, fIdx) {
  const item = (stagedMemberSplitFiles[slotName] || [])[fIdx];
  if (!item) return;
  const next = prompt(`[${slotName}] 파일 이름을 입력하세요 (기본값 유지 가능):`, item.customName);
  if (next !== null) { item.customName = normalizeRenamedFileName(next, item.file.name); renderMemberSplitComposerSlots(); }
}

function removeMemberSplitFile(slotName, fIdx) {
  stagedMemberSplitFiles[slotName]?.splice(fIdx, 1);
  renderMemberSplitComposerSlots();
}

function clearAllMemberSplitFiles() {
  stagedMemberSplitFiles = createEmptyMemberSplitMap();
  renderMemberSplitComposerSlots();
}

const triggerPostFilePicker = () => {
  if (isUiDemoUser()) {
    hub.showNotice(UI_DEMO_RESTRICTION_MSG, 'err');
    return;
  }
  document.getElementById('postFiles')?.click();
};

function addPostFiles(fileList) {
  if (isUiDemoUser()) {
    hub.showNotice(UI_DEMO_RESTRICTION_MSG, 'err');
    return;
  }
  const arr = Array.from(fileList || []).map((f) => buildStagedEntry(f, ''));
  if (!arr.length) return;
  stagedPostFiles = stagedPostFiles.concat(arr);
  renderStagedPostFiles();
}

function onStagedPostFilesChange(inputEl) { addPostFiles(inputEl.files); inputEl.value = ''; }

function renameStagedPostFile(idx) {
  const item = stagedPostFiles[idx];
  if (!item) return;
  const next = prompt('업로드할 파일 이름을 입력하세요 (기본값 유지 가능):', item.customName);
  if (next !== null) { item.customName = normalizeRenamedFileName(next, item.file.name); renderStagedPostFiles(); }
}

function removeStagedPostFile(idx) { stagedPostFiles.splice(idx, 1); renderStagedPostFiles(); }

function clearStagedPostFiles() {
  stagedPostFiles = [];
  const fileEl = document.getElementById('postFiles');
  if (fileEl) fileEl.value = '';
  renderStagedPostFiles();
}

function renderStagedPostFiles() {
  const box = document.getElementById('stagedPostFilesList');
  if (!box) return;
  if (!stagedPostFiles.length) {
    box.innerHTML = '<span style="font-size:0.74rem; color:#444; font-weight:700;">선택된 파일이 없습니다. (기본 파일명으로 업로드되며 필요 시 이름 지정 가능)</span>';
    return;
  }
  box.innerHTML = stagedPostFiles.map((entry, idx) => `<span class="staged-file-pill"><span>${hub.escapeHtml(entry.customName)}</span><span style="color:#666;">(${formatFileSize(entry.file.size)})</span><button type="button" class="staged-file-rename" onclick="renameStagedPostFile(${idx})">이름 지정</button><button type="button" class="staged-file-remove" onclick="removeStagedPostFile(${idx})">✕</button></span>`).join('');
}

function setupPostDropzone() {
  const dz = document.getElementById('postDropzone');
  if (!dz) return;
  ['dragenter', 'dragover'].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.add('is-dragover'); }));
  ['dragleave', 'drop'].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.remove('is-dragover'); }));
  dz.addEventListener('drop', (e) => { if (e.dataTransfer?.files) addPostFiles(e.dataTransfer.files); });
  const postRoundEl = document.getElementById('postRound');
  if (postRoundEl) postRoundEl.addEventListener('change', onPostRoundChange);
}

function triggerCommentFilePicker(postId) {
  if (isUiDemoUser()) return hub.showNotice(UI_DEMO_RESTRICTION_MSG, 'err');
  document.getElementById(`commentFileInput_${postId}`)?.click();
}

function onCommentFilesChange(inputEl, postId) {
  if (isUiDemoUser()) {
    inputEl.value = '';
    return hub.showNotice(UI_DEMO_RESTRICTION_MSG, 'err');
  }
  const incoming = Array.from(inputEl.files || []).map((f) => buildStagedEntry(f, ''));
  inputEl.value = '';
  if (!incoming.length) return;
  stagedCommentFiles.set(postId, (stagedCommentFiles.get(postId) || []).concat(incoming));
  renderStagedCommentFiles(postId);
}

function renameStagedCommentFile(postId, idx) {
  const item = (stagedCommentFiles.get(postId) || [])[idx];
  if (!item) return;
  const next = prompt('댓글 첨부 파일 이름을 입력하세요 (기본값 유지 가능):', item.customName);
  if (next !== null) { item.customName = normalizeRenamedFileName(next, item.file.name); renderStagedCommentFiles(postId); }
}

function removeStagedCommentFile(postId, idx) {
  const cur = stagedCommentFiles.get(postId) || [];
  cur.splice(idx, 1);
  stagedCommentFiles.set(postId, cur);
  renderStagedCommentFiles(postId);
}

function renderStagedCommentFiles(postId) {
  const box = document.getElementById(`stagedCommentFiles_${postId}`);
  if (!box) return;
  const cur = stagedCommentFiles.get(postId) || [];
  box.innerHTML = cur.map((entry, idx) => `<span class="staged-file-pill"><span>${hub.escapeHtml(entry.customName)}</span><button type="button" class="staged-file-rename" onclick="renameStagedCommentFile('${postId}', ${idx})">이름 지정</button><button type="button" class="staged-file-remove" onclick="removeStagedCommentFile('${postId}', ${idx})">✕</button></span>`).join('');
}

/* ==================== 파일 조회 · 미리보기 · 업로드 ==================== */
function findFileRecord(fileId, commentId = '') {
  for (const p of sheetPosts) {
    if (!commentId) {
      const hit = (p.files || []).find((f) => [f.id, f.resourceId, f.fileId].some((v) => v && String(v) === String(fileId)));
      if (hit) return hit;
    } else {
      const c = (p.comments || []).find((cm) => String(cm.id) === String(commentId));
      const hit = (c?.files || []).find((f) => [f.id, f.resourceId, f.fileId].some((v) => v && String(v) === String(fileId)));
      if (hit) return hit;
    }
  }
  return null;
}

function base64ToBlob(base64Str, mimeType = '') {
  const clean = String(base64Str || '').replace(/^data:[^;]+;base64,/, '').trim();
  if (!clean) return null;
  const bin = atob(clean);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mimeType || 'application/octet-stream' });
}

const formatMediaClock = (sec) => (!isFinite(sec) || sec < 0) ? '00:00' : `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(Math.floor(sec) % 60).padStart(2, '0')}`;

function cleanupPreviewMedia() {
  if (activePreviewRafId) { cancelAnimationFrame(activePreviewRafId); activePreviewRafId = null; }
  if (activePreviewAudioEl) {
    try { activePreviewAudioEl.pause(); activePreviewAudioEl.removeAttribute('src'); activePreviewAudioEl.load(); } catch (_) {}
    activePreviewAudioEl = null;
  }
  document.getElementById('previewModalBody')?.querySelectorAll('audio, video').forEach((m) => {
    try { m.pause(); m.removeAttribute('src'); m.load(); } catch (_) {}
  });
  if (activePreviewObjectUrl) {
    try { URL.revokeObjectURL(activePreviewObjectUrl); } catch (_) {}
    activePreviewObjectUrl = '';
  }
}

async function requestRemoteFileUrl(fileObj, fileId, fileName, fallbackUrl = '') {
  const targetFileId = String((fileObj?.resourceId || fileObj?.fileId || fileObj?.id) || fileId || '').trim();
  if (typeof hub.getMyboxDownloadUrl === 'function') {
    try {
      const urlFromHub = await hub.getMyboxDownloadUrl(Object.assign({}, fileObj || {}, {
        id: targetFileId, resourceId: targetFileId, fileId: targetFileId,
        name: fileName || fileObj?.name || '', url: fallbackUrl || fileObj?.url || ''
      }));
      if (urlFromHub) return String(urlFromHub).trim();
    } catch (_) {}
  }
  if (targetFileId && hub.isGasConfigured()) {
    try {
      const apiRes = await hub.callGasApi('proxyMyboxDownloadUrl', {
        token: session?.token || '',
        fileId: targetFileId,
        resourceId: targetFileId,
        fileName: fileName || fileObj?.name || '',
        path: fileObj?.path || ''
      }, 'POST');
      if (apiRes?.ok && apiRes.downloadUrl) return String(apiRes.downloadUrl).trim();
    } catch (_) {}
  }
  return String(fileObj?.url || fileObj?.downloadUrl || fileObj?.webContentLink || fallbackUrl || '').trim();
}

async function resolveFileSource(fileObj, fileId, fileName, fallbackUrl = '') {
  const ext = getFileExt(fileName || fileObj?.name || '');
  const mimeMap = {
    txt: 'text/plain; charset=utf-8',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    mp3: 'audio/mpeg',
    wav: 'audio/wav',
    m4a: 'audio/mp4',
    webm: 'audio/webm',
    ogg: 'audio/ogg',
    mp4: 'video/mp4'
  };
  const mime = fileObj?.mimeType || fileObj?.type || mimeMap[ext] || '';
  const targetFileId = String((fileObj?.resourceId || fileObj?.fileId || fileObj?.id) || fileId || '').trim();

  const localFileObj = localFileStore.get(fileId) || localFileStore.get(targetFileId) || null;
  if (localFileObj instanceof File || localFileObj instanceof Blob) {
    return { url: URL.createObjectURL(localFileObj), isObjectUrl: true, blobOrFile: localFileObj };
  }
  if (fileObj?.dataUrl?.startsWith('data:')) return { url: String(fileObj.dataUrl), isObjectUrl: false, blobOrFile: null };
  if (fileObj?.base64) {
    const blob = base64ToBlob(fileObj.base64, mime);
    if (blob) return { url: URL.createObjectURL(blob), isObjectUrl: true, blobOrFile: blob };
  }

  const resolvedUrl = await requestRemoteFileUrl(fileObj, fileId, fileName, fallbackUrl);
  if (resolvedUrl) {
    try {
      const resp = await fetch(resolvedUrl, { mode: 'cors' });
      if (resp.ok) {
        const rawBlob = await resp.blob();
        const typedBlob = mime && !rawBlob.type ? new Blob([rawBlob], { type: mime }) : rawBlob;
        return { url: URL.createObjectURL(typedBlob), isObjectUrl: true, blobOrFile: typedBlob };
      }
    } catch (_) {}
  }

  if (typeof hub.getMyboxFileBlob === 'function') {
    try {
      const proxied = await hub.getMyboxFileBlob(fileObj || { id: targetFileId, resourceId: targetFileId, fileId: targetFileId });
      if (proxied?.blob) {
        const typedProxiedBlob = mime && !proxied.blob.type ? new Blob([proxied.blob], { type: mime }) : proxied.blob;
        return { url: URL.createObjectURL(typedProxiedBlob), isObjectUrl: true, blobOrFile: typedProxiedBlob };
      }
    } catch (_) {}
  }

  if (targetFileId && hub.isGasConfigured() && typeof hub.callGasApi === 'function') {
    try {
      const contentRes = await hub.callGasApi('proxyMyboxFileContent', {
        token: session?.token || '',
        fileId: targetFileId,
        resourceId: targetFileId
      }, 'POST');
      if (contentRes?.ok && contentRes.base64Data) {
        const blob = base64ToBlob(contentRes.base64Data, contentRes.mimeType || mime);
        if (blob) return { url: URL.createObjectURL(blob), isObjectUrl: true, blobOrFile: blob };
      }
    } catch (_) {}
  }

  return { url: resolvedUrl, isObjectUrl: false, blobOrFile: null };
}

async function downloadAttachedFile(fileId, fileName, fallbackUrl = '', commentId = '') {
  if (isUiDemoUser()) return hub.showNotice(UI_DEMO_RESTRICTION_MSG, 'err');
  const fileObj = findFileRecord(fileId, commentId);
  const targetName = fileName || fileObj?.name || 'download_file';
  const resolved = await resolveFileSource(fileObj, fileId, targetName, fallbackUrl);
  if (!resolved.url) return hub.showNotice('다운로드할 파일 소스를 찾지 못했습니다.', 'err');

  const a = document.createElement('a');
  a.href = resolved.url; a.download = targetName; a.rel = 'noopener';
  if (!resolved.isObjectUrl) a.target = '_blank';
  document.body.appendChild(a); a.click(); a.remove();
  if (resolved.isObjectUrl) setTimeout(() => { try { URL.revokeObjectURL(resolved.url); } catch (_) {} }, 1500);
  hub.showNotice(`"${targetName}" 다운로드를 시작했습니다.`, 'ok');
}

function buildCustomAudioPlayer(srcUrl, fileName) {
  const audio = new Audio();
  audio.preload = 'metadata'; audio.src = srcUrl;
  activePreviewAudioEl = audio;

  const wrap = document.createElement('div');
  wrap.className = 'nb-audio-player';
  wrap.innerHTML = `
    <div class="nb-audio-top"><div class="nb-audio-title">${hub.escapeHtml(fileName || '오디오 파일')}</div><div class="nb-audio-time" id="nbAudioTimeText">00:00 / 00:00</div></div>
    <div class="nb-audio-controls">
      <button type="button" class="nb-play-btn" id="nbAudioPlayBtn"><span id="nbAudioPlayIcon">▶</span><span id="nbAudioPlayLabel">재생</span></button>
      <div class="nb-seek-wrap"><input type="range" class="nb-seek-bar" id="nbAudioSeek" min="0" max="1000" value="0" step="1" aria-label="오디오 재생 위치"></div>
      <button type="button" class="nb-mute-btn" id="nbAudioMuteBtn" title="음소거" aria-label="음소거"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path><path d="M19.07 4.93a10 10 0 0 1 0 14.14"></path></svg></button>
    </div>`;

  const playBtn = wrap.querySelector('#nbAudioPlayBtn');
  const playIcon = wrap.querySelector('#nbAudioPlayIcon');
  const playLabel = wrap.querySelector('#nbAudioPlayLabel');
  const seekBar = wrap.querySelector('#nbAudioSeek');
  const timeText = wrap.querySelector('#nbAudioTimeText');
  const muteBtn = wrap.querySelector('#nbAudioMuteBtn');
  let isSeeking = false;

  const syncTimeAndSeek = () => {
    const cur = audio.currentTime || 0;
    const dur = isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0;
    timeText.textContent = `${formatMediaClock(cur)} / ${formatMediaClock(dur)}`;
    if (!isSeeking) seekBar.value = dur > 0 ? String(Math.round((cur / dur) * 1000)) : '0';
  };
  const syncPlayState = () => {
    const playing = !audio.paused && !audio.ended;
    playBtn.classList.toggle('is-playing', playing);
    playIcon.textContent = playing ? '❚❚' : '▶';
    playLabel.textContent = playing ? '일시정지' : '재생';
  };
  const tickProgress = () => {
    syncTimeAndSeek();
    activePreviewRafId = (!audio.paused && !audio.ended) ? requestAnimationFrame(tickProgress) : null;
  };

  playBtn.addEventListener('click', async () => {
    if (audio.paused || audio.ended) {
      try { await audio.play(); syncPlayState(); tickProgress(); } catch (_) { hub.showNotice('오디오 재생을 시작할 수 없습니다.', 'err'); }
    } else { audio.pause(); syncPlayState(); }
  });
  seekBar.addEventListener('input', () => {
    isSeeking = true;
    const dur = isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0;
    if (dur > 0) timeText.textContent = `${formatMediaClock(dur * (Number(seekBar.value) / 1000))} / ${formatMediaClock(dur)}`;
  });
  seekBar.addEventListener('change', () => {
    const dur = isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0;
    if (dur > 0) audio.currentTime = dur * (Number(seekBar.value) / 1000);
    isSeeking = false; syncTimeAndSeek();
  });
  muteBtn.addEventListener('click', () => { audio.muted = !audio.muted; muteBtn.classList.toggle('is-muted', audio.muted); });
  ['loadedmetadata', 'durationchange', 'ended'].forEach((ev) => audio.addEventListener(ev, () => { syncPlayState(); syncTimeAndSeek(); }));
  audio.addEventListener('play', () => { syncPlayState(); tickProgress(); });
  audio.addEventListener('pause', syncPlayState);
  audio.addEventListener('error', () => { playLabel.textContent = '재생 오류'; hub.showNotice('오디오 파일 형식을 디코딩할 수 없습니다.', 'err'); });
  return wrap;
}

async function uploadFileListToStudy(entriesOrFiles, isAnonymous, categoryLabel) {
  if (isUiDemoUser()) throw new Error(UI_DEMO_RESTRICTION_MSG);
  const uploadedList = [];
  for (const raw of Array.from(entriesOrFiles || [])) {
    const isStaged = raw?.file instanceof File;
    const originalFile = isStaged ? raw.file : raw;
    const targetName = isStaged ? (raw.customName || originalFile.name) : originalFile.name;
    const slotName = isStaged && raw.slot ? raw.slot : '';
    const fileForUpload = targetName !== originalFile.name
      ? new File([originalFile], targetName, { type: originalFile.type, lastModified: originalFile.lastModified })
      : originalFile;

    if (hub.isGasConfigured()) {
      if (typeof hub.uploadFileToMyboxStudy !== 'function') throw new Error('common.js에 uploadFileToMyboxStudy가 없습니다.');
      const uploaded = await hub.uploadFileToMyboxStudy(fileForUpload, { author: session.name, isAnonymous, category: categoryLabel, slot: slotName });
      const fileId = String(uploaded.resourceId || uploaded.fileId || uploaded.id || '').trim();
      if (!fileId) throw new Error(`"${targetName}" 업로드 응답에 Mybox 파일 ID가 없습니다.`);
      localFileStore.set(fileId, fileForUpload);
      uploadedList.push(Object.assign({}, uploaded, { id: fileId, resourceId: fileId, fileId, name: targetName, slot: slotName }));
    } else {
      const localId = `file_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      localFileStore.set(localId, fileForUpload);
      uploadedList.push({ id: localId, name: targetName, size: fileForUpload.size, mimeType: fileForUpload.type || '', uploadedBy: session.name, uploadedById: session.userId, isAnonymous: Boolean(isAnonymous), slot: slotName, createdAt: hub.formatNow() });
    }
  }
  return uploadedList;
}

function buildFilesBySlotMap(files) {
  const map = createEmptyMemberSplitMap();
  (Array.isArray(files) ? files : []).forEach((f) => { map[MEMBER_SPLIT_SLOTS.includes(f.slot) ? f.slot : '공통'].push(f); });
  return map;
}

async function openFilePreviewModal(fileId, fileName, fallbackUrl = '', commentId = '') {
  if (isUiDemoUser()) return hub.showNotice(UI_DEMO_RESTRICTION_MSG, 'err');
  const ext = getFileExt(fileName);
  if (!PREVIEWABLE_EXTS.includes(ext)) return hub.showNotice('txt, jpg, png, mp3, wav, m4a, webm, ogg, mp4 파일만 내장 미리보기를 지원합니다.', 'err');
  cleanupPreviewMedia();

  const modal = document.getElementById('filePreviewModal');
  const titleEl = document.getElementById('previewModalTitle');
  const metaEl = document.getElementById('previewModalMeta');
  const bodyEl = document.getElementById('previewModalBody');
  const dlLink = document.getElementById('previewDownloadLink');

  titleEl.textContent = fileName || '파일 미리보기';
  metaEl.textContent = `형식: .${ext.toUpperCase()} · 사이트 내장 팝업`;
  bodyEl.innerHTML = '<div style="font-size:0.86rem; font-weight:800;">미리보기 불러오는 중...</div>';
  dlLink.style.display = 'none';
  modal.style.display = 'flex';

  const resolved = await resolveFileSource(findFileRecord(fileId, commentId), fileId, fileName, fallbackUrl);
  if (resolved.isObjectUrl) activePreviewObjectUrl = resolved.url;
  if (resolved.url) {
    dlLink.href = resolved.url; dlLink.download = fileName || `preview.${ext}`;
    dlLink.target = resolved.isObjectUrl ? '_self' : '_blank'; dlLink.style.display = 'inline-flex';
  }

  if (ext === 'txt') {
    try {
      const textContent = resolved.blobOrFile ? await resolved.blobOrFile.text() : (resolved.url ? await (await fetch(resolved.url)).text() : '이 환경에서 텍스트 파일 내용을 불러올 수 없습니다.');
      const pre = document.createElement('pre');
      pre.className = 'preview-text-pre'; pre.textContent = textContent;
      bodyEl.innerHTML = ''; bodyEl.appendChild(pre);
    } catch (_) { bodyEl.innerHTML = '<div style="font-size:0.86rem; font-weight:800;">텍스트 파일을 읽는 중 오류가 발생했습니다.</div>'; }
    return;
  }
  if (['jpg', 'jpeg', 'png'].includes(ext)) {
    bodyEl.innerHTML = resolved.url ? `<img src="${hub.escapeHtml(resolved.url)}" alt="${hub.escapeHtml(fileName)}" class="preview-img">` : '<div style="font-size:0.86rem; font-weight:800;">이미지를 표시할 소스를 찾지 못했습니다.</div>';
    return;
  }
  if (['mp3', 'wav', 'm4a', 'webm', 'ogg'].includes(ext)) {
    if (!resolved.url) { bodyEl.innerHTML = '<div style="font-size:0.86rem; font-weight:800;">오디오 파일을 재생할 소스를 찾지 못했습니다.</div>'; return; }
    bodyEl.innerHTML = ''; bodyEl.appendChild(buildCustomAudioPlayer(resolved.url, fileName));
    return;
  }
  if (ext === 'mp4') {
    bodyEl.innerHTML = resolved.url ? `<video controls autoplay class="preview-video"><source src="${hub.escapeHtml(resolved.url)}" type="video/mp4"></video>` : '<div style="font-size:0.86rem; font-weight:800;">동영상 파일을 재생할 소스를 찾지 못했습니다.</div>';
  }
}

function closeFilePreviewModal() {
  cleanupPreviewMedia();
  const bodyEl = document.getElementById('previewModalBody');
  if (bodyEl) bodyEl.innerHTML = '';
  document.getElementById('filePreviewModal').style.display = 'none';
}

function handlePreviewBackdropClick(e) { if (e.target?.id === 'filePreviewModal') closeFilePreviewModal(); }

function canManageAttachedFile(fileObj, fallbackOwnerId) {
  if (!session || isUiDemoUser()) return false;
  if (session.role === 'admin') return true;
  const ownerId = fileObj?.uploadedById || fileObj?.authorId || fallbackOwnerId || '';
  if (ownerId && String(ownerId) === String(session.userId)) return true;
  const ownerName = fileObj?.uploadedBy || fileObj?.author || '';
  return Boolean(!fileObj?.isAnonymous && ownerName && session.name && String(ownerName).trim() === String(session.name).trim());
}

const syncPostFilesBySlot = (post) => { if (post?.memberSplit) post.filesBySlot = buildFilesBySlotMap(post.files || []); };

async function handleRenameAttachedFile(postId, commentId, fileId) {
  if (isUiDemoUser()) return hub.showNotice(UI_DEMO_RESTRICTION_MSG, 'err');
  const post = sheetPosts.find((p) => p.id === postId);
  if (!post) return;
  const targetFiles = commentId ? (post.comments || []).find((c) => c.id === commentId)?.files : post.files;
  const targetFile = (targetFiles || []).find((f) => [f.id, f.resourceId, f.fileId].some((v) => v && String(v) === String(fileId)));
  if (!targetFile) return;
  if (!canManageAttachedFile(targetFile, post.authorId)) return hub.showNotice('본인이 올린 파일만 이름을 수정할 수 있습니다.', 'err');

  const nextRaw = prompt('새 파일 이름을 입력하세요:', targetFile.name);
  if (nextRaw === null) return;
  const nextName = normalizeRenamedFileName(nextRaw, targetFile.name);
  if (!nextName || nextName === targetFile.name) return;

  const targetResId = String(targetFile.resourceId || targetFile.fileId || targetFile.id || fileId).trim();
  if (typeof hub.renameMyboxResource === 'function') {
    try { await hub.renameMyboxResource(targetFile, nextName); } catch (_) {}
  } else if (targetResId && hub.isGasConfigured() && typeof hub.callGasApi === 'function') {
    try {
      await hub.callGasApi('proxyMyboxRename', {
        token: session?.token || '',
        resourceId: targetResId,
        name: nextName
      }, 'POST');
    } catch (_) {}
  }

  targetFile.name = nextName;
  if (!commentId) syncPostFilesBySlot(post);
  if (hub.isGasConfigured() && typeof hub.updatePostFiles === 'function') {
    try { await hub.updatePostFiles({ postId, commentId: commentId || '', files: targetFiles, filesBySlot: !commentId && post.memberSplit ? post.filesBySlot : undefined }); } catch (_) {}
  }
  hub.showNotice(`파일 이름이 "${nextName}"(으)로 수정되었습니다.`, 'ok');
  renderAllPostViews();
}

async function handleDeleteAttachedFile(postId, commentId, fileId) {
  if (isUiDemoUser()) return hub.showNotice(UI_DEMO_RESTRICTION_MSG, 'err');
  const post = sheetPosts.find((p) => p.id === postId);
  if (!post) return;
  const cmt = commentId ? (post.comments || []).find((c) => c.id === commentId) : null;
  const targetFile = (commentId ? cmt?.files : post.files)?.find((f) => [f.id, f.resourceId, f.fileId].some((v) => v && String(v) === String(fileId)));
  if (!targetFile) return;
  if (!canManageAttachedFile(targetFile, post.authorId)) return hub.showNotice('본인이 올린 파일만 삭제할 수 있습니다.', 'err');

  const targetResId = String(targetFile.resourceId || targetFile.fileId || targetFile.id || fileId).trim();
  if (typeof hub.deleteMyboxResource === 'function') {
    try { await hub.deleteMyboxResource(targetFile); } catch (_) {}
  } else if (targetResId && hub.isGasConfigured() && typeof hub.callGasApi === 'function') {
    try {
      await hub.callGasApi('proxyMyboxDelete', {
        token: session?.token || '',
        resourceId: targetResId
      }, 'POST');
    } catch (_) {}
  }

  localFileStore.delete(fileId);
  if (targetResId) localFileStore.delete(targetResId);

  const isSameFile = (f) => [f.id, f.resourceId, f.fileId].some((v) => v && (String(v) === String(fileId) || String(v) === targetResId));
  if (commentId) { if (cmt) cmt.files = (cmt.files || []).filter((f) => !isSameFile(f)); }
  else { post.files = (post.files || []).filter((f) => !isSameFile(f)); syncPostFilesBySlot(post); }

  if (hub.isGasConfigured() && typeof hub.updatePostFiles === 'function') {
    try {
      await hub.updatePostFiles({
        postId, commentId: commentId || '',
        files: commentId ? (cmt?.files || []) : (post.files || []),
        filesBySlot: !commentId && post.memberSplit ? post.filesBySlot : undefined
      });
    } catch (_) {}
  }
  hub.showNotice(`"${targetFile.name}" 파일이 삭제되었습니다.`, 'ok');
  renderAllPostViews();
}

function triggerAppendPostFilePicker(postId, slotIdx = '') {
  if (isUiDemoUser()) return hub.showNotice(UI_DEMO_RESTRICTION_MSG, 'err');
  document.getElementById(`appendPostFileInput_${postId}${slotIdx !== '' ? `_${slotIdx}` : ''}`)?.click();
}

async function appendFilesDirectlyToPost(postId, files, slotName = '') {
  if (!files || !files.length) return;
  const post = sheetPosts.find((p) => p.id === postId);
  if (!post) return;
  try {
    const targetSlot = slotName || (post.memberSplit ? '공통' : '');
    const uploaded = await uploadFileListToStudy(files.map((f) => buildStagedEntry(f, targetSlot)), false, post.category || '본문추가');
    post.files = (post.files || []).concat(uploaded);
    syncPostFilesBySlot(post);
    if (hub.isGasConfigured() && typeof hub.updatePostFiles === 'function') {
      const updRes = await hub.updatePostFiles({ postId, commentId: '', files: post.files, filesBySlot: post.memberSplit ? post.filesBySlot : undefined });
      if (!updRes?.ok) throw new Error(updRes?.error || '게시물 파일 목록 저장에 실패했습니다.');
    }
    hub.showNotice(targetSlot ? `[${targetSlot}] 칸에 파일 ${uploaded.length}건이 추가되었습니다.` : `본문에 파일 ${uploaded.length}건이 추가되었습니다.`, 'ok');
    renderAllPostViews();
  } catch (err) {
    hub.showNotice(err?.message || '파일 추가 업로드 중 오류가 발생했습니다.', 'err');
  }
}

async function onAppendPostFilesChange(inputEl, postId, slotName = '') {
  if (isUiDemoUser()) {
    inputEl.value = '';
    return hub.showNotice(UI_DEMO_RESTRICTION_MSG, 'err');
  }
  const files = Array.from(inputEl.files || []);
  inputEl.value = '';
  await appendFilesDirectlyToPost(postId, files, slotName);
}

/* ==================== 질문 탭 4인 답변 (텍스트 + 첨부파일/녹음) · 개별 익명 피드백 · 크게 보기 팝업 ==================== */
function parseQuestionPostData(post) {
  const answers = {};
  const feedbacks = {};
  QUESTION_MEMBERS.forEach((m) => {
    answers[m] = { commentId: '', text: '', files: [], updatedAt: '', editor: '', authorId: '' };
    feedbacks[m] = [];
  });
  const generalComments = [];

  (Array.isArray(post?.comments) ? post.comments : []).forEach((c) => {
    const raw = String(c.text || '');
    const ansMatch = raw.match(Q_ANS_PREFIX_RE);
    if (ansMatch && QUESTION_MEMBERS.includes(ansMatch[1])) {
      const member = ansMatch[1];
      const prevFiles = Array.isArray(answers[member]?.files) ? answers[member].files : [];
      const curFiles = Array.isArray(c.files) ? c.files : [];
      answers[member] = {
        commentId: c.id || '',
        text: String(ansMatch[2] || '').trim(),
        files: curFiles.length ? curFiles : prevFiles,
        updatedAt: c.createdAt || '',
        editor: c.isAnonymous ? '익명' : (c.author || c.authorId || ''),
        authorId: c.authorId || ''
      };
      return;
    }
    const fbMatch = raw.match(Q_FB_PREFIX_RE);
    if (fbMatch && QUESTION_MEMBERS.includes(fbMatch[1])) {
      const member = fbMatch[1];
      feedbacks[member].push({
        id: c.id,
        author: c.author,
        authorId: c.authorId,
        isAnonymous: Boolean(c.isAnonymous),
        isSecret: Boolean(c.isSecret),
        canView: c.canView !== false,
        text: String(fbMatch[2] || '').trim(),
        createdAt: c.createdAt || ''
      });
      return;
    }
    generalComments.push(c);
  });

  return { answers, feedbacks, generalComments };
}

function hasMyAnswerInQuestion(post) {
  const myName = String(session?.name || '').trim();
  const myId = String(session?.userId || '').trim().toLowerCase();
  if (!myName && !myId) return false;

  const { answers } = parseQuestionPostData(post);
  if (QUESTION_MEMBERS.includes(myName)) {
    const a = answers[myName];
    if (Boolean((a?.text || '').trim()) || (Array.isArray(a?.files) && a.files.length > 0)) {
      return true;
    }
  }

  return (Array.isArray(post?.comments) ? post.comments : []).some((c) => {
    if (!Q_ANS_PREFIX_RE.test(String(c.text || ''))) return false;
    const cAuthor = String(c.author || '').trim();
    const cAuthorId = String(c.authorId || '').trim().toLowerCase();
    return (myName && cAuthor === myName) || (myId && cAuthorId === myId);
  });
}

function triggerQuestionAnswerFilePicker(postId, memberName) {
  if (isUiDemoUser()) return hub.showNotice(UI_DEMO_RESTRICTION_MSG, 'err');
  document.getElementById(`qAnsFileInput_${postId}_${memberName}`)?.click();
}

async function onQuestionAnswerFilesChange(inputEl, postId, memberName) {
  if (isUiDemoUser()) {
    inputEl.value = '';
    return hub.showNotice(UI_DEMO_RESTRICTION_MSG, 'err');
  }
  const files = Array.from(inputEl.files || []);
  inputEl.value = '';
  if (!files.length) return;

  const key = `${postId}::${memberName}`;
  if (activeQuestionEditors.has(key)) {
    const cur = stagedQuestionAnswerFiles.get(key) || [];
    stagedQuestionAnswerFiles.set(key, cur.concat(files.map((f) => buildStagedEntry(f, ''))));
    renderFeed();
    renderFeedOnly();
    renderQuestionsOnly();
  } else {
    await attachFilesDirectlyToQuestionAnswer(postId, memberName, files);
  }
}

function renameStagedQuestionAnswerFile(postId, memberName, idx) {
  const key = `${postId}::${memberName}`;
  const item = (stagedQuestionAnswerFiles.get(key) || [])[idx];
  if (!item) return;
  const next = prompt(`[${memberName}] 답변 첨부 파일 이름을 입력하세요:`, item.customName);
  if (next !== null) {
    item.customName = normalizeRenamedFileName(next, item.file.name);
    renderFeed();
    renderFeedOnly();
    renderQuestionsOnly();
  }
}

function removeStagedQuestionAnswerFile(postId, memberName, idx) {
  const key = `${postId}::${memberName}`;
  const cur = stagedQuestionAnswerFiles.get(key) || [];
  cur.splice(idx, 1);
  stagedQuestionAnswerFiles.set(key, cur);
  renderFeed();
  renderFeedOnly();
  renderQuestionsOnly();
}

async function attachFilesDirectlyToQuestionAnswer(postId, memberName, files) {
  const post = sheetPosts.find((p) => String(p.id) === String(postId));
  if (!post || !files.length) return;

  try {
    const { answers } = parseQuestionPostData(post);
    const prevAns = answers[memberName] || { commentId: '', text: '', files: [] };
    const uploaded = await uploadFileListToStudy(files.map((f) => buildStagedEntry(f, '')), false, `질문답변:${memberName}`);
    const mergedFiles = (prevAns.files || []).concat(uploaded);
    const encodedText = `[[Q_ANS::${memberName}]] ${prevAns.text || ''}`;

    if (hub.isGasConfigured()) {
      const res = await hub.addComment({ postId, text: encodedText, isAnonymous: false, isSecret: false, files: mergedFiles });
      if (!res?.ok) throw new Error(res?.error || '답변 파일 첨부에 실패했습니다.');
      hub.showNotice(`${memberName} 답변에 파일 ${uploaded.length}건이 첨부되었습니다.`, 'ok');
      await loadPostsFromSheet();
    } else {
      post.comments = Array.isArray(post.comments) ? post.comments : [];
      post.comments.push({
        id: `cmt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        author: session.name,
        authorId: session.userId,
        text: encodedText,
        isAnonymous: false,
        isSecret: false,
        canView: true,
        files: mergedFiles,
        createdAt: hub.formatNow()
      });
      hub.showNotice(`${memberName} 답변에 파일 ${uploaded.length}건이 첨부되었습니다.`, 'ok');
      renderAllPostViews();
    }
  } catch (err) {
    hub.showNotice(err?.message || '답변 파일 업로드 중 오류가 발생했습니다.', 'err');
  }
}

function toggleQuestionAnswerExpand(postId, memberName, expand) {
  const key = `${postId}::${memberName}`;
  const nextState = typeof expand === 'boolean' ? expand : !expandedQuestionAnswers.has(key);
  if (nextState) expandedQuestionAnswers.add(key);
  else expandedQuestionAnswers.delete(key);
  renderFeed();
  renderFeedOnly();
  renderQuestionsOnly();
}

function setQuestionModalFontSize(sizeKey) {
  qModalFontSize = ['md', 'lg', 'xl'].includes(sizeKey) ? sizeKey : 'lg';
  const bodyEl = document.getElementById('qAnsModalAnswerBody');
  if (bodyEl) {
    bodyEl.classList.remove('is-size-md', 'is-size-lg', 'is-size-xl');
    bodyEl.classList.add(`is-size-${qModalFontSize}`);
  }
  document.getElementById('qModalFontMdBtn')?.classList.toggle('is-active', qModalFontSize === 'md');
  document.getElementById('qModalFontLgBtn')?.classList.toggle('is-active', qModalFontSize === 'lg');
  document.getElementById('qModalFontXlBtn')?.classList.toggle('is-active', qModalFontSize === 'xl');
}

function toggleQuestionModalPrompt() {
  qModalPromptCollapsed = !qModalPromptCollapsed;
  const wrap = document.getElementById('qAnsModalQuestionWrap');
  if (wrap) wrap.style.display = qModalPromptCollapsed ? 'none' : 'flex';
}

function setQuestionModalSideTab(tabKey) {
  qModalSideTab = ['all', 'fb', 'memo'].includes(tabKey) ? tabKey : 'all';
  document.getElementById('qSideTabAll')?.classList.toggle('is-active', qModalSideTab === 'all');
  document.getElementById('qSideTabFb')?.classList.toggle('is-active', qModalSideTab === 'fb');
  document.getElementById('qSideTabMemo')?.classList.toggle('is-active', qModalSideTab === 'memo');

  const fbPanel = document.getElementById('qModalSideFbPanel');
  const memoPanel = document.getElementById('qModalSideMemoPanel');
  const tempPanel = document.getElementById('qModalSideTempMemoPanel');
  if (fbPanel) fbPanel.style.display = (qModalSideTab === 'all' || qModalSideTab === 'fb') ? 'flex' : 'none';
  if (memoPanel) memoPanel.style.display = (qModalSideTab === 'all' || qModalSideTab === 'memo') ? 'flex' : 'none';
  if (tempPanel) tempPanel.style.display = (qModalSideTab === 'all' || qModalSideTab === 'memo') ? 'flex' : 'none';
}

function renderQuestionModalMemos() {
  const memoListEl = document.getElementById('qModalMemoList');
  const tempListEl = document.getElementById('qModalTempMemoList');
  const memoForm = document.getElementById('qModalMemoForm');
  const tempForm = document.getElementById('qModalTempMemoForm');

  if (isUiDemoUser()) {
    if (memoForm) memoForm.style.display = 'none';
    if (tempForm) tempForm.style.display = 'none';
    if (memoListEl) memoListEl.innerHTML = `<div class="memo-item" style="font-size:0.78rem;"><strong>${UI_DEMO_MEMO_RESTRICTION_MSG}</strong></div>`;
    if (tempListEl) tempListEl.innerHTML = `<div class="temp-memo-box" style="font-size:0.78rem;"><strong>${UI_DEMO_MEMO_RESTRICTION_MSG}</strong></div>`;
    return;
  }

  if (memoForm) memoForm.style.display = 'flex';
  if (tempForm) tempForm.style.display = 'flex';

  if (memoListEl) {
    memoListEl.innerHTML = userMemos.length
      ? userMemos.map((m) => `
          <div class="memo-item" style="padding:8px 9px; margin-bottom:6px;">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:6px;">
              <strong style="font-size:0.8rem;">${hub.escapeHtml(m.title)}</strong>
              <button type="button" class="btn sm red" style="padding:2px 6px; font-size:0.68rem;" onclick="deleteMemo('${m.id}')">삭제</button>
            </div>
            <div style="font-size:0.78rem; font-weight:600; white-space:pre-line;">${hub.escapeHtml(m.body)}</div>
          </div>`).join('')
      : '<div style="font-size:0.75rem; color:#666; font-weight:700;">저장된 개인 피드백 메모가 없습니다.</div>';
  }

  if (tempListEl) {
    tempListEl.innerHTML = tempMemos.length
      ? tempMemos.map((m) => `
          <div class="temp-memo-box" style="padding:7px 9px; margin-bottom:6px;">
            <div style="font-size:0.79rem; font-weight:700; white-space:pre-line;">${hub.escapeHtml(m.text)}</div>
            <div style="display:flex; justify-content:space-between; align-items:center; gap:6px;">
              <span style="font-size:0.67rem; color:#555;">${hub.escapeHtml(m.updatedAt || '')}</span>
              <button type="button" class="btn sm red" style="padding:2px 6px; font-size:0.68rem;" onclick="deleteTempMemo('${m.id}')">삭제</button>
            </div>
          </div>`).join('')
      : '<div style="font-size:0.75rem; color:#666; font-weight:700;">작성된 임시 메모가 없습니다.</div>';
  }
}

async function handleAddMemoFromModal(e) {
  e.preventDefault();
  if (isUiDemoUser()) return hub.showNotice(UI_DEMO_MEMO_RESTRICTION_MSG, 'err');
  const titleEl = document.getElementById('qModalMemoTitle');
  const bodyEl = document.getElementById('qModalMemoBody');
  const title = titleEl.value.trim();
  const body = bodyEl.value.trim();
  if (!title || !body) return;
  userMemos.unshift({ id: `memo_${Date.now()}`, title, body, updatedAt: hub.formatNow() });
  try { await saveScopedUserList('imyong2_memos', userMemos); } catch (_) {}
  titleEl.value = '';
  bodyEl.value = '';
  hub.showNotice('개인 저장용 피드백 메모가 저장되었습니다.', 'ok');
  renderMemos();
  renderQuestionModalMemos();
}

async function handleAddTempMemoFromModal(e) {
  e.preventDefault();
  if (isUiDemoUser()) return hub.showNotice(UI_DEMO_MEMO_RESTRICTION_MSG, 'err');
  const input = document.getElementById('qModalTempMemoInput');
  const text = input.value.trim();
  if (!text) return;
  tempMemos.unshift({ id: `tmemo_${Date.now()}`, text, updatedAt: hub.formatNow() });
  try { await saveScopedUserList('imyong2_temp_memos', tempMemos); } catch (_) {}
  input.value = '';
  hub.showNotice('개인 임시 메모가 저장되었습니다.', 'ok');
  renderTempMemos();
  renderQuestionModalMemos();
}

function openQuestionAnswerModal(postId, memberName) {
  const post = sheetPosts.find((p) => String(p.id) === String(postId));
  if (!post) return;
  activeQuestionModalState = { postId: String(post.id), memberName: String(memberName) };

  const { answers, feedbacks } = parseQuestionPostData(post);
  const ansObj = answers[memberName] || { commentId: '', text: '', files: [], updatedAt: '', editor: '', authorId: '' };
  const fbList = feedbacks[memberName] || [];
  const effectiveRound = getEffectivePostRound(post);

  const modal = document.getElementById('questionAnswerModal');
  const titleEl = document.getElementById('qAnsModalTitle');
  const metaEl = document.getElementById('qAnsModalMeta');
  const tabsEl = document.getElementById('qAnsModalMemberTabs');
  const questionEl = document.getElementById('qAnsModalQuestionText');
  const bodyEl = document.getElementById('qAnsModalAnswerBody');
  const filesEl = document.getElementById('qAnsModalFiles');
  const attachActionsEl = document.getElementById('qAnsModalAttachActions');
  const footerEl = document.getElementById('qAnsModalFooter');
  const fbCountEl = document.getElementById('qAnsModalFbCount');
  const fbListEl = document.getElementById('qAnsModalFeedbackList');
  const fbFormEl = document.getElementById('qAnsModalFeedbackForm');
  const fbInputEl = document.getElementById('qAnsModalFbInput');

  if (!modal || !titleEl || !bodyEl) return;

  titleEl.textContent = `${memberName} 면접 답변 크게 보기`;
  metaEl.textContent = `${post.title || '임용 스터디'}${effectiveRound ? ` · ${effectiveRound}` : ''}`;

  if (tabsEl) {
    tabsEl.innerHTML = QUESTION_MEMBERS.map((m) => {
      const hasContent = Boolean((answers[m]?.text || '').trim() || (answers[m]?.files || []).length);
      const activeCls = m === memberName ? 'is-active' : '';
      return `<button type="button" class="btn sm ${activeCls}" onclick="openQuestionAnswerModal('${hub.escapeHtml(post.id)}', '${hub.escapeHtml(m)}')">${hub.escapeHtml(m)}${hasContent ? '' : ' (미작성)'}</button>`;
    }).join('');
  }

  if (questionEl) {
    questionEl.innerHTML = formatTextWithMentions(post.content || '');
  }

  if (ansObj.text) {
    bodyEl.classList.remove('is-empty');
    bodyEl.innerHTML = formatTextWithMentions(ansObj.text);
  } else {
    bodyEl.classList.add('is-empty');
    bodyEl.textContent = `${memberName}의 텍스트 답변이 아직 작성되지 않았습니다.`;
  }

  if (attachActionsEl) {
    attachActionsEl.innerHTML = !isUiDemoUser() ? `
      <button type="button" class="custom-file-btn" style="padding:3px 9px; font-size:0.73rem;" onclick="triggerQuestionAnswerFilePicker('${hub.escapeHtml(post.id)}', '${hub.escapeHtml(memberName)}')">+ 파일 첨부</button>
      <button type="button" class="custom-file-btn rec" style="padding:3px 9px; font-size:0.73rem;" onclick="openVoiceRecorderModal({ targetType: 'q_answer', postId: '${hub.escapeHtml(post.id)}', memberName: '${hub.escapeHtml(memberName)}' })">🎙️ 즉석 녹음</button>
    ` : '';
  }

  if (filesEl) {
    filesEl.innerHTML = (ansObj.files && ansObj.files.length)
      ? renderFileChips(ansObj.files, post.id, ansObj.commentId || '', ansObj.authorId || post.authorId)
      : '';
  }

  if (footerEl) {
    footerEl.textContent = ansObj.updatedAt
      ? `최근 저장: ${ansObj.updatedAt} · 글자 수: ${ansObj.text.length}자 · 첨부: ${(ansObj.files || []).length}건`
      : `글자 수: ${ansObj.text.length}자 · 첨부: ${(ansObj.files || []).length}건`;
  }

  if (fbCountEl) {
    fbCountEl.textContent = `${memberName} 답변 피드백 (${fbList.length})`;
  }

  if (fbListEl) {
    fbListEl.innerHTML = fbList.length
      ? fbList.map((fb) => `
          <div class="q-fb-item">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:4px; flex-wrap:wrap; margin-bottom:3px;">
              <div>
                ${fb.isAnonymous ? '<span class="pill anon" style="padding:0 5px; font-size:0.66rem;">익명</span> ' : ''}
                <strong>${hub.escapeHtml(fb.isAnonymous ? '익명' : (fb.author || fb.authorId))}</strong>
              </div>
              <span style="font-size:0.67rem; color:#666;">${hub.escapeHtml(fb.createdAt)}</span>
            </div>
            <div>${fb.canView !== false ? formatTextWithMentions(fb.text) : `<em style="color:#666;">${hub.escapeHtml(fb.text)}</em>`}</div>
          </div>`).join('')
      : '<div style="font-size:0.78rem; color:#666; font-weight:700; padding:6px 2px;">아직 등록된 피드백이 없습니다. 아래에서 첫 피드백을 남겨보세요.</div>';
  }

  if (fbFormEl) {
    fbFormEl.style.display = isUiDemoUser() ? 'none' : 'flex';
  }
  if (fbInputEl) {
    fbInputEl.placeholder = `${memberName} 답변에 대한 피드백을 작성하세요...`;
  }

  setQuestionModalFontSize(qModalFontSize);
  setQuestionModalSideTab(qModalSideTab);
  renderQuestionModalMemos();
  modal.style.display = 'flex';
}

function closeQuestionAnswerModal() {
  activeQuestionModalState = null;
  const modal = document.getElementById('questionAnswerModal');
  if (modal) modal.style.display = 'none';
}

function handleQuestionAnswerBackdropClick(e) {
  if (e.target?.id === 'questionAnswerModal') closeQuestionAnswerModal();
}

async function submitQuestionFeedbackEntry(postId, memberName, fbText, isAnonymous) {
  const encodedText = `[[Q_FB::${memberName}]] ${fbText}`;
  if (hub.isGasConfigured()) {
    const res = await hub.addComment({ postId, text: encodedText, isAnonymous, isSecret: false, files: [] });
    if (!res?.ok) throw new Error(res?.error || '피드백 등록에 실패했습니다.');
    hub.showNotice(`${memberName} 답변에 ${isAnonymous ? '익명 ' : ''}피드백이 등록되었습니다.`, 'ok');
    await loadPostsFromSheet();
  } else {
    const post = sheetPosts.find((p) => String(p.id) === String(postId));
    if (post) {
      post.comments = Array.isArray(post.comments) ? post.comments : [];
      post.comments.push({
        id: `cmt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        author: session.name,
        authorId: session.userId,
        text: encodedText,
        isAnonymous,
        isSecret: false,
        canView: true,
        files: [],
        createdAt: hub.formatNow()
      });
    }
    hub.showNotice(`${memberName} 답변에 ${isAnonymous ? '익명 ' : ''}피드백이 등록되었습니다.`, 'ok');
    renderAllPostViews();
  }
}

async function handleAddQuestionFeedbackFromModal(e) {
  e.preventDefault();
  if (isUiDemoUser()) return hub.showNotice(UI_DEMO_RESTRICTION_MSG, 'err');
  if (!activeQuestionModalState) return;
  const { postId, memberName } = activeQuestionModalState;
  const input = document.getElementById('qAnsModalFbInput');
  const anonChk = document.getElementById('qAnsModalFbAnon');
  const btn = document.getElementById('qAnsModalFbSubmitBtn');
  const fbText = String(input?.value || '').trim();
  if (!fbText) return;

  const isAnonymous = anonChk ? Boolean(anonChk.checked) : true;
  if (btn) btn.disabled = true;
  try {
    await submitQuestionFeedbackEntry(postId, memberName, fbText, isAnonymous);
    if (input) input.value = '';
  } catch (err) {
    hub.showNotice(err?.message || '피드백 등록 중 오류가 발생했습니다.', 'err');
  } finally {
    if (btn) btn.disabled = false;
  }
}

function toggleQuestionAnswerEditor(postId, memberName, open) {
  if (isUiDemoUser()) return hub.showNotice(UI_DEMO_RESTRICTION_MSG, 'err');
  const key = `${postId}::${memberName}`;
  if (open) {
    activeQuestionEditors.add(key);
  } else {
    activeQuestionEditors.delete(key);
    stagedQuestionAnswerFiles.delete(key);
  }
  renderFeed();
  renderFeedOnly();
  renderQuestionsOnly();
  if (open) {
    setTimeout(() => {
      document.getElementById(`qAnsTextarea_${postId}_${memberName}`)?.focus();
    }, 30);
  }
}

async function handleSaveQuestionAnswer(postId, memberName) {
  if (isUiDemoUser()) return hub.showNotice(UI_DEMO_RESTRICTION_MSG, 'err');
  const ta = document.getElementById(`qAnsTextarea_${postId}_${memberName}`);
  if (!ta) return;
  const answerText = ta.value.trim();
  const key = `${postId}::${memberName}`;
  const pendingEntries = stagedQuestionAnswerFiles.get(key) || [];
  const btn = document.getElementById(`qAnsSaveBtn_${postId}_${memberName}`);
  if (btn) btn.disabled = true;

  try {
    const post = sheetPosts.find((p) => String(p.id) === String(postId));
    const prevAns = post ? (parseQuestionPostData(post).answers[memberName] || { files: [] }) : { files: [] };
    const uploadedFiles = pendingEntries.length
      ? await uploadFileListToStudy(pendingEntries, false, `질문답변:${memberName}`)
      : [];
    const mergedFiles = (prevAns.files || []).concat(uploadedFiles);
    const encodedText = `[[Q_ANS::${memberName}]] ${answerText}`;

    if (hub.isGasConfigured()) {
      const res = await hub.addComment({ postId, text: encodedText, isAnonymous: false, isSecret: false, files: mergedFiles });
      if (!res?.ok) throw new Error(res?.error || '답변 저장에 실패했습니다.');
      stagedQuestionAnswerFiles.delete(key);
      activeQuestionEditors.delete(key);
      hub.showNotice(`${memberName} 답변이 저장되었습니다.`, 'ok');
      await loadPostsFromSheet();
    } else {
      if (post) {
        post.comments = Array.isArray(post.comments) ? post.comments : [];
        post.comments.push({
          id: `cmt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          author: session.name,
          authorId: session.userId,
          text: encodedText,
          isAnonymous: false,
          isSecret: false,
          canView: true,
          files: mergedFiles,
          createdAt: hub.formatNow()
        });
      }
      stagedQuestionAnswerFiles.delete(key);
      activeQuestionEditors.delete(key);
      hub.showNotice(`${memberName} 답변이 저장되었습니다.`, 'ok');
      renderAllPostViews();
    }
  } catch (err) {
    hub.showNotice(err?.message || '답변 저장 중 오류가 발생했습니다.', 'err');
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function handleAddQuestionFeedback(e, postId, memberName) {
  e.preventDefault();
  if (isUiDemoUser()) return hub.showNotice(UI_DEMO_RESTRICTION_MSG, 'err');
  const form = e.target;
  const input = form.querySelector('.q-fb-input');
  const anonChk = form.querySelector('.chk-qfb-anon');
  const btn = form.querySelector('button[type="submit"]');
  const fbText = String(input?.value || '').trim();
  if (!fbText) return;

  const isAnonymous = anonChk ? Boolean(anonChk.checked) : true;
  if (btn) btn.disabled = true;

  try {
    await submitQuestionFeedbackEntry(postId, memberName, fbText, isAnonymous);
  } catch (err) {
    hub.showNotice(err?.message || '피드백 등록 중 오류가 발생했습니다.', 'err');
  } finally {
    if (btn) btn.disabled = false;
  }
}

function renderQuestionMembersSection(post, interactive = true) {
  const { answers, feedbacks } = parseQuestionPostData(post);
  const myName = String(session?.name || '').trim();

  return `
    <div class="q-members-wrap">
      <div class="q-members-header">
        <span>멤버별 면접 답변 작성 · 첨부/녹음 및 개별 익명 피드백 (4인)</span>
        <span style="font-size:0.72rem; font-weight:700; color:#444;">작성된 답변은 기본 접힘 상태이며 버튼을 눌러 펼치거나 크게 볼 수 있습니다</span>
      </div>
      <div class="q-members-grid">
        ${QUESTION_MEMBERS.map((memberName) => {
          const ansObj = answers[memberName] || { commentId: '', text: '', files: [], updatedAt: '', editor: '', authorId: '' };
          const fbList = feedbacks[memberName] || [];
          const isMe = myName === memberName;
          const editorKey = `${post.id}::${memberName}`;
          const isEditing = interactive && activeQuestionEditors.has(editorKey);
          const isExpanded = expandedQuestionAnswers.has(editorKey);
          const ansFiles = Array.isArray(ansObj.files) ? ansObj.files : [];
          const hasAnyAnswer = Boolean(ansObj.text || ansFiles.length);
          const stagedAnsEntries = stagedQuestionAnswerFiles.get(editorKey) || [];

          const fbListHtml = fbList.length
            ? fbList.map((fb) => `
                <div class="q-fb-item">
                  <div style="display:flex; justify-content:space-between; align-items:center; gap:4px; flex-wrap:wrap; margin-bottom:2px;">
                    <div>
                      ${fb.isAnonymous ? '<span class="pill anon" style="padding:0 5px; font-size:0.66rem;">익명</span> ' : ''}
                      <strong>${hub.escapeHtml(fb.isAnonymous ? '익명' : (fb.author || fb.authorId))}</strong>
                    </div>
                    <span style="font-size:0.67rem; color:#666;">${hub.escapeHtml(fb.createdAt)}</span>
                  </div>
                  <div>${fb.canView !== false ? formatTextWithMentions(fb.text) : `<em style="color:#666;">${hub.escapeHtml(fb.text)}</em>`}</div>
                </div>`).join('')
            : '<div style="font-size:0.73rem; color:#666; font-weight:700;">등록된 피드백이 없습니다.</div>';

          const fbFormHtml = interactive ? `
            <form class="q-fb-form" onsubmit="handleAddQuestionFeedback(event, '${hub.escapeHtml(post.id)}', '${hub.escapeHtml(memberName)}')">
              <input type="text" class="q-fb-input" placeholder="${hub.escapeHtml(memberName)} 답변에 피드백..." style="flex:1 1 130px; min-width:0; padding:5px 7px; font-size:0.76rem;">
              <label class="chk-label" style="font-size:0.74rem; gap:4px;"><input type="checkbox" class="chk-qfb-anon" checked><span>익명</span></label>
              <button type="submit" class="btn sm cyan" style="padding:4px 8px; font-size:0.73rem;">피드백</button>
            </form>` : '';

          const hiddenFileInputHtml = interactive
            ? `<input type="file" id="qAnsFileInput_${hub.escapeHtml(post.id)}_${hub.escapeHtml(memberName)}" class="sr-file-input" multiple onchange="onQuestionAnswerFilesChange(this, '${hub.escapeHtml(post.id)}', '${hub.escapeHtml(memberName)}')">`
            : '';

          let answerAreaHtml = '';
          if (isEditing) {
            const stagedPillsHtml = stagedAnsEntries.map((entry, idx) => `
              <span class="staged-file-pill">
                <span>${hub.escapeHtml(entry.customName)}</span>
                <button type="button" class="staged-file-rename" onclick="renameStagedQuestionAnswerFile('${hub.escapeHtml(post.id)}', '${hub.escapeHtml(memberName)}', ${idx})">이름 지정</button>
                <button type="button" class="staged-file-remove" onclick="removeStagedQuestionAnswerFile('${hub.escapeHtml(post.id)}', '${hub.escapeHtml(memberName)}', ${idx})">✕</button>
              </span>`).join('');

            answerAreaHtml = `
              <div style="display:flex; flex-direction:column; gap:6px;">
                <div class="row-actions" style="gap:5px;">
                  <button type="button" class="btn sm yellow" style="padding:3px 8px; font-size:0.72rem;" onclick="openOcrModal('q_answer', '${hub.escapeHtml(post.id)}', '${hub.escapeHtml(memberName)}')">📷 OCR 입력</button>
                  <button type="button" class="custom-file-btn" style="padding:3px 8px; font-size:0.72rem;" onclick="triggerQuestionAnswerFilePicker('${hub.escapeHtml(post.id)}', '${hub.escapeHtml(memberName)}')">+ 파일 첨부</button>
                  <button type="button" class="custom-file-btn rec" style="padding:3px 8px; font-size:0.72rem;" onclick="openVoiceRecorderModal({ targetType: 'q_answer', postId: '${hub.escapeHtml(post.id)}', memberName: '${hub.escapeHtml(memberName)}' })">🎙️ 즉석 녹음</button>
                </div>
                <textarea id="qAnsTextarea_${hub.escapeHtml(post.id)}_${hub.escapeHtml(memberName)}" rows="4" placeholder="${hub.escapeHtml(memberName)}의 면접 답변을 작성하거나 OCR·녹음을 추가하세요..." style="font-size:0.83rem; padding:7px 9px;">${hub.escapeHtml(ansObj.text)}</textarea>
                ${stagedPillsHtml ? `<div class="staged-file-list">${stagedPillsHtml}</div>` : ''}
                ${ansFiles.length ? renderFileChips(ansFiles, post.id, ansObj.commentId || '', ansObj.authorId || post.authorId) : ''}
                <div class="row-actions" style="justify-content:flex-end;">
                  <button type="button" class="btn sm" onclick="toggleQuestionAnswerEditor('${hub.escapeHtml(post.id)}', '${hub.escapeHtml(memberName)}', false)">취소</button>
                  <button type="button" class="btn sm green" id="qAnsSaveBtn_${hub.escapeHtml(post.id)}_${hub.escapeHtml(memberName)}" onclick="handleSaveQuestionAnswer('${hub.escapeHtml(post.id)}', '${hub.escapeHtml(memberName)}')">답변 저장</button>
                </div>
              </div>`;
          } else if (!hasAnyAnswer) {
            answerAreaHtml = `
              <div class="q-member-answer-text is-empty">아직 작성된 답변이 없습니다. 답변을 작성하거나 파일·녹음을 바로 첨부해 주세요.</div>
              ${interactive ? `
                <div class="row-actions" style="gap:5px;">
                  <button type="button" class="custom-file-btn" style="padding:3px 8px; font-size:0.71rem;" onclick="triggerQuestionAnswerFilePicker('${hub.escapeHtml(post.id)}', '${hub.escapeHtml(memberName)}')">+ 파일 첨부</button>
                  <button type="button" class="custom-file-btn rec" style="padding:3px 8px; font-size:0.71rem;" onclick="openVoiceRecorderModal({ targetType: 'q_answer', postId: '${hub.escapeHtml(post.id)}', memberName: '${hub.escapeHtml(memberName)}' })">🎙️ 즉석 녹음</button>
                </div>` : ''}`;
          } else if (!isExpanded) {
            answerAreaHtml = `
              <div class="q-answer-collapsed-box">
                <span style="font-size:0.77rem; font-weight:800; color:#333;">답변 접힘 (${ansObj.text.length}자 · 첨부 ${ansFiles.length}건)</span>
                <div class="row-actions" style="gap:5px;">
                  <button type="button" class="btn sm cyan" style="padding:3px 9px; font-size:0.73rem;" onclick="toggleQuestionAnswerExpand('${hub.escapeHtml(post.id)}', '${hub.escapeHtml(memberName)}', true)">▼ 답변 펼치기</button>
                  <button type="button" class="icon-btn fullscreen" title="답변 크게 보기 (팝업)" aria-label="답변 크게 보기 (팝업)" onclick="openQuestionAnswerModal('${hub.escapeHtml(post.id)}', '${hub.escapeHtml(memberName)}')">${getFullscreenIconSvg()}</button>
                </div>
              </div>
              ${ansObj.updatedAt ? `<div style="font-size:0.68rem; color:#555; font-weight:700; text-align:right;">최근 저장: ${hub.escapeHtml(ansObj.updatedAt)}</div>` : ''}`;
          } else {
            answerAreaHtml = `
              <div class="q-answer-toolbar">
                <button type="button" class="btn sm" style="padding:3px 9px; font-size:0.73rem;" onclick="toggleQuestionAnswerExpand('${hub.escapeHtml(post.id)}', '${hub.escapeHtml(memberName)}', false)">▲ 답변 접기</button>
                <div class="row-actions" style="gap:4px;">
                  ${interactive ? `
                    <button type="button" class="custom-file-btn" style="padding:2px 7px; font-size:0.7rem;" onclick="triggerQuestionAnswerFilePicker('${hub.escapeHtml(post.id)}', '${hub.escapeHtml(memberName)}')">+ 파일</button>
                    <button type="button" class="custom-file-btn rec" style="padding:2px 7px; font-size:0.7rem;" onclick="openVoiceRecorderModal({ targetType: 'q_answer', postId: '${hub.escapeHtml(post.id)}', memberName: '${hub.escapeHtml(memberName)}' })">🎙️ 녹음</button>
                  ` : ''}
                  <button type="button" class="icon-btn fullscreen" title="답변 크게 보기 (팝업)" aria-label="답변 크게 보기 (팝업)" onclick="openQuestionAnswerModal('${hub.escapeHtml(post.id)}', '${hub.escapeHtml(memberName)}')">${getFullscreenIconSvg()}</button>
                </div>
              </div>
              ${ansObj.text ? `<div class="q-member-answer-text">${formatTextWithMentions(ansObj.text)}</div>` : ''}
              ${ansFiles.length ? renderFileChips(ansFiles, post.id, ansObj.commentId || '', ansObj.authorId || post.authorId) : ''}
              ${ansObj.updatedAt ? `<div style="font-size:0.68rem; color:#555; font-weight:700; text-align:right;">최근 저장: ${hub.escapeHtml(ansObj.updatedAt)}</div>` : ''}`;
          }

          return `
            <div class="q-member-card ${isMe ? 'is-me' : ''}">
              <div class="q-member-head">
                <div class="row-actions" style="gap:5px;">
                  <span class="member-slot-badge">${hub.escapeHtml(memberName)}</span>
                  ${isMe ? '<span class="pill study" style="padding:1px 6px; font-size:0.68rem;">내 칸</span>' : ''}
                  ${hasAnyAnswer
                    ? '<span class="pill" style="padding:1px 6px; font-size:0.68rem; background:var(--green);">답변 완료</span>'
                    : '<span class="pill anon" style="padding:1px 6px; font-size:0.68rem;">미작성</span>'}
                </div>
                ${interactive && !isEditing
                  ? `<button type="button" class="btn sm ${hasAnyAnswer ? 'yellow' : 'green'}" style="padding:3px 8px; font-size:0.72rem;" onclick="toggleQuestionAnswerEditor('${hub.escapeHtml(post.id)}', '${hub.escapeHtml(memberName)}', true)">${hasAnyAnswer ? '답변 수정' : '답변 작성'}</button>`
                  : ''}
              </div>
              ${hiddenFileInputHtml}
              ${answerAreaHtml}

              <div class="q-member-fb-box">
                <div style="font-size:0.73rem; font-weight:900;">피드백 (${fbList.length})</div>
                ${fbListHtml}
                ${fbFormHtml}
              </div>
            </div>`;
        }).join('')}
      </div>
    </div>`;
}

/* ==================== 피드 · 댓글 · 메모 · 시계 ==================== */
async function loadPostsFromSheet() {
  if (isUiDemoUser()) {
    sheetPosts = [];
    refreshRoundDropdowns();
    renderAllPostViews();
    return;
  }
  const container = document.getElementById('feedList');
  if (!hub.isGasConfigured()) {
    refreshRoundDropdowns();
    if (container) container.innerHTML = '<div class="post-card">아직 등록된 게시물이 없습니다. 위 폼에서 첫 게시물을 작성해 보세요.</div>';
    const feedOnlyEl = document.getElementById('feedOnlyList');
    if (feedOnlyEl) feedOnlyEl.innerHTML = '<div class="post-card">표시할 피드 게시물이 없습니다.</div>';
    renderQuestionsOnly();
    updateUnansweredNotificationUI();
    populateQuickQuestionScheduleSelect();
    renderMultiQuestionPickerList();
    return renderMyFeedback();
  }
  try {
    const res = await hub.callGasApi('listPosts', {
      token: session?.token || '',
      category: 'ALL',
      viewerId: session.userId
    }, 'POST');
    if (res?.ok) {
      sheetPosts = (Array.isArray(res.posts) ? res.posts : []).map((p) => {
        const cleanCategory = String(p.category || '').trim();
        const isSplit = Boolean(p.memberSplit || (Array.isArray(p.files) && p.files.some((f) => Boolean(f.slot))));
        return Object.assign({}, p, {
          category: cleanCategory,
          memberSplit: isSplit,
          filesBySlot: isSplit ? buildFilesBySlotMap(p.files || []) : undefined
        });
      });
      refreshMentionMembers(); refreshRoundDropdowns(); renderAllPostViews();
    } else {
      if (container) container.innerHTML = `<div class="post-card">조회 오류: ${hub.escapeHtml(res?.error || '')}</div>`;
      renderQuestionsOnly();
      updateUnansweredNotificationUI();
      populateQuickQuestionScheduleSelect();
      renderMultiQuestionPickerList();
    }
  } catch (_) {
    if (container) container.innerHTML = '<div class="post-card">게시물을 불러오지 못했습니다.</div>';
    renderQuestionsOnly();
    updateUnansweredNotificationUI();
    populateQuickQuestionScheduleSelect();
    renderMultiQuestionPickerList();
  }
}

async function handleCreatePost(e) {
  e.preventDefault();
  if (isUiDemoUser()) {
    hub.showNotice(UI_DEMO_RESTRICTION_MSG, 'err');
    return;
  }
  const category = String(document.getElementById('postCategory').value || '').trim();
  const scheduleId = document.getElementById('postScheduleSelect').value.trim();
  const scheduleDate = document.getElementById('postScheduleDate').value.trim();
  const rawRound = document.getElementById('postRound').value.trim();
  const sessionRound = category === '질문'
    ? getLinkedScheduleRoundForPost({ category: '질문', scheduleId, scheduleDate })
    : rawRound;
  const title = document.getElementById('postTitle').value.trim() || '임용 스터디';
  const content = document.getElementById('postContent').value.trim();
  const memberSplit = document.getElementById('postMemberSplit').checked;
  const isAnonymous = document.getElementById('postAnon').checked;
  const submitBtn = document.getElementById('postSubmitBtn');
  if (!content) return;

  submitBtn.disabled = true;
  try {
    let attachedFiles = [];
    let filesBySlot;
    if (memberSplit) {
      filesBySlot = createEmptyMemberSplitMap();
      for (const slotName of MEMBER_SPLIT_SLOTS) {
        const uploadedSlotFiles = await uploadFileListToStudy(stagedMemberSplitFiles[slotName] || [], isAnonymous, `${category}:${slotName}`);
        filesBySlot[slotName] = uploadedSlotFiles;
        attachedFiles = attachedFiles.concat(uploadedSlotFiles);
      }
    } else {
      attachedFiles = await uploadFileListToStudy(stagedPostFiles, isAnonymous, category);
    }

    const payload = { category, sessionRound, title, content, scheduleId, scheduleDate, memberSplit, filesBySlot, isAnonymous, files: attachedFiles };
    let createdId = `post_${Date.now()}`;
    if (hub.isGasConfigured()) {
      const res = await hub.createPost(payload);
      if (!res?.ok) throw new Error(res?.error || '게시물 등록에 실패했습니다.');
      if (res.post?.id) createdId = res.post.id;
    } else {
      sheetPosts.unshift(Object.assign({ id: createdId, author: session.name, authorId: session.userId, createdAt: hub.formatNow(), comments: [] }, payload));
    }

    if (category === '질문' && scheduleId) {
      const targetSch = schedules.find((s) => String(s.id) === String(scheduleId));
      if (targetSch) {
        targetSch.linkedQuestionIds = Array.from(new Set([...getScheduleLinkedQuestionIds(targetSch), String(createdId)]));
        targetSch.linkedQuestionDates = Object.assign({}, targetSch.linkedQuestionDates || {}, {
          [String(createdId)]: scheduleDate || targetSch.date || ''
        });
      }
    }

    clearStagedPostFiles(); clearAllMemberSplitFiles();
    document.getElementById('postMemberSplit').checked = false;
    onTogglePostMemberSplit(false);
    ['postTitle', 'postContent', 'postScheduleSelect', 'postScheduleDate'].forEach((id) => { document.getElementById(id).value = ''; });
    document.getElementById('postAnon').checked = false;
    onPostCategoryChange();
    refreshRoundDropdowns();
    hub.showNotice('게시물이 저장되었습니다.', 'ok');
    if (hub.isGasConfigured()) await Promise.all([loadSchedulesFromSheet(), loadPostsFromSheet()]);
    else { refreshMentionMembers(); renderAllPostViews(); }
  } catch (err) {
    hub.showNotice(err?.message || '게시물 업로드 중 오류가 발생했습니다.', 'err');
  } finally {
    submitBtn.disabled = false;
  }
}

async function handleDeletePost(postId) {
  if (isUiDemoUser()) return hub.showNotice(UI_DEMO_RESTRICTION_MSG, 'err');
  if (hub.isGasConfigured()) {
    const res = await hub.deletePost(postId);
    if (!res?.ok) return hub.showNotice(res?.error || '삭제 권한이 없습니다.', 'err');
    hub.showNotice('게시물이 삭제되었습니다.', 'ok');
    await Promise.all([loadSchedulesFromSheet(), loadPostsFromSheet()]);
  } else {
    sheetPosts = sheetPosts.filter((p) => p.id !== postId);
    schedules.forEach((s) => {
      s.linkedQuestionIds = getScheduleLinkedQuestionIds(s).filter((id) => id !== String(postId));
      if (s.linkedQuestionDates && typeof s.linkedQuestionDates === 'object') {
        delete s.linkedQuestionDates[String(postId)];
      }
    });
    hub.showNotice('게시물이 삭제되었습니다.', 'ok');
    refreshRoundDropdowns(); renderCalendar(); renderAllPostViews();
  }
}

async function handleAddComment(e, postId) {
  e.preventDefault();
  if (isUiDemoUser()) return hub.showNotice(UI_DEMO_RESTRICTION_MSG, 'err');
  const form = e.target;
  const textInput = form.querySelector('input[type="text"]');
  const isAnonymous = Boolean(form.querySelector('.chk-anon')?.checked);
  const isSecret = Boolean(form.querySelector('.chk-secret')?.checked);
  const btn = form.querySelector('button[type="submit"]');
  const pendingEntries = stagedCommentFiles.get(postId) || [];
  if (!textInput.value.trim() && !pendingEntries.length) return;

  btn.disabled = true;
  try {
    const attachedFiles = pendingEntries.length ? await uploadFileListToStudy(pendingEntries, isAnonymous, '댓글첨부') : [];
    const text = textInput.value.trim() || attachedFiles.map((f) => `[첨부파일: ${f.name}]`).join(' ');
    if (!text) return;

    if (hub.isGasConfigured()) {
      const res = await hub.addComment({ postId, text, isAnonymous, isSecret, files: attachedFiles });
      if (!res?.ok) throw new Error(res?.error || '댓글 등록에 실패했습니다.');
    } else {
      sheetPosts.find((p) => p.id === postId)?.comments?.push({
        id: `cmt_${Date.now()}`, author: session.name, authorId: session.userId, text, isAnonymous, isSecret, canView: true, files: attachedFiles, createdAt: hub.formatNow()
      });
    }

    textInput.value = '';
    stagedCommentFiles.delete(postId);
    renderStagedCommentFiles(postId);
    document.getElementById(`mentionBar_${postId}`)?.classList.remove('is-show');
    hub.showNotice('댓글이 저장되었습니다.', 'ok');
    if (hub.isGasConfigured()) await loadPostsFromSheet();
    else { refreshMentionMembers(); renderAllPostViews(); }
  } catch (err) {
    hub.showNotice(err?.message || '댓글 업로드 중 오류가 발생했습니다.', 'err');
  } finally {
    btn.disabled = false;
  }
}

function renderFileChips(files, postId, commentId = '', fallbackOwnerId = '') {
  if (!Array.isArray(files) || !files.length) return '';
  return `<div class="attached-files-wrap">${files.map((f) => {
    const canManage = canManageAttachedFile(f, fallbackOwnerId);
    const fid = f.id || f.resourceId || f.fileId || '';
    return `<span class="attached-file-chip"><span>${hub.escapeHtml(f.name)}</span>` +
      (isPreviewSupported(f.name) ? `<button type="button" class="icon-btn" title="미리보기" aria-label="미리보기" onclick="openFilePreviewModal('${hub.escapeHtml(fid)}', '${hub.escapeHtml(f.name || '')}', '${hub.escapeHtml(f.url || '')}', '${hub.escapeHtml(commentId || '')}')">${getActionIconSvg('eye')}</button>` : '') +
      `<button type="button" class="icon-btn dl" title="다운로드" aria-label="다운로드" onclick="downloadAttachedFile('${hub.escapeHtml(fid)}', '${hub.escapeHtml(f.name || '')}', '${hub.escapeHtml(f.url || '')}', '${hub.escapeHtml(commentId || '')}')">${getActionIconSvg('download')}</button>` +
      (canManage ? `<button type="button" class="icon-btn rename" title="이름 수정" aria-label="이름 수정" onclick="handleRenameAttachedFile('${hub.escapeHtml(postId)}', '${hub.escapeHtml(commentId || '')}', '${hub.escapeHtml(fid)}')">${getActionIconSvg('rename')}</button><button type="button" class="icon-btn del" title="삭제" aria-label="삭제" onclick="handleDeleteAttachedFile('${hub.escapeHtml(postId)}', '${hub.escapeHtml(commentId || '')}', '${hub.escapeHtml(fid)}')">${getActionIconSvg('delete')}</button>` : '') +
      `</span>`;
  }).join('')}</div>`;
}

function renderPostFilesSection(post, showAppendControls = true) {
  const hasSlotData = Boolean(post.memberSplit || post.files?.some((f) => Boolean(f.slot)));
  if (!hasSlotData) {
    const filesHtml = renderFileChips(post.files, post.id, '', post.authorId);
    const appendHtml = showAppendControls ? `
      <div class="post-append-box">
        <button type="button" class="custom-file-btn" style="padding:3px 8px; font-size:0.72rem;" onclick="triggerAppendPostFilePicker('${post.id}')">+ 본문에 파일 추가</button>
        <button type="button" class="custom-file-btn rec" style="padding:3px 8px; font-size:0.72rem;" onclick="openVoiceRecorderModal({ targetType: 'post_append', postId: '${post.id}' })">🎙️ 본문에 녹음 추가</button>
        <input type="file" id="appendPostFileInput_${post.id}" class="sr-file-input" multiple onchange="onAppendPostFilesChange(this, '${post.id}')">
        <span style="font-size:0.71rem; color:#444; font-weight:700;">누구나 본문 파일·녹음 추가 가능 · 본인 업로드 파일 이름 수정·삭제 가능</span>
      </div>` : '';
    return `${filesHtml}${appendHtml}`;
  }
  const slotMap = post.filesBySlot || buildFilesBySlotMap(post.files || []);
  return `<div class="member-slots-grid">${MEMBER_SPLIT_SLOTS.map((slotName, sIdx) => {
    const slotFiles = slotMap[slotName] || [];
    const addBtn = showAppendControls ? `
      <div class="row-actions" style="gap:4px;">
        <button type="button" class="custom-file-btn" style="padding:2px 7px; font-size:0.7rem;" onclick="triggerAppendPostFilePicker('${post.id}', ${sIdx})">+ 추가</button>
        <button type="button" class="custom-file-btn rec" style="padding:2px 7px; font-size:0.7rem;" onclick="openVoiceRecorderModal({ targetType: 'post_append', postId: '${post.id}', slotName: '${hub.escapeHtml(slotName)}' })">🎙️ 녹음</button>
      </div>
      <input type="file" id="appendPostFileInput_${post.id}_${sIdx}" class="sr-file-input" multiple onchange="onAppendPostFilesChange(this, '${post.id}', '${hub.escapeHtml(slotName)}')">` : '';
    return `<div class="member-slot-box ${slotName === '공통' ? 'is-common' : ''}"><div class="member-slot-head"><span class="member-slot-badge">${hub.escapeHtml(slotName)}</span>${addBtn}</div>${slotFiles.length ? renderFileChips(slotFiles, post.id, '', post.authorId) : '<div style="font-size:0.72rem; color:#666; font-weight:700;">파일 없음</div>'}</div>`;
  }).join('')}</div>`;
}

function buildPostCardHtml(post, showCommentForm = true) {
  const canDelete = session && !isUiDemoUser() && (session.role === 'admin' || session.userId === post.authorId);
  const canEditQ = canEditQuestionPost(post);
  const matchedSch = getLinkedScheduleForQuestionPost(post) || schedules.find((s) => s.id === post.scheduleId);
  const linkDate = post.scheduleDate || matchedSch?.date || '';
  const linkRound = matchedSch ? getScheduleRoundForDate(matchedSch, linkDate || selectedDateStr) : '';
  const linkLabel = matchedSch
    ? `연결 일정: ${linkDate}${linkRound ? ` · ${linkRound}` : ''} — ${matchedSch.title}`
    : (linkDate ? `연결 일정: ${linkDate}` : '');
  const scheduleLinkBtn = (matchedSch?.id || post.scheduleId || linkDate)
    ? `<button type="button" class="schedule-link-badge" onclick="jumpToScheduleLink('${hub.escapeHtml(matchedSch?.id || post.scheduleId || '')}', '${hub.escapeHtml(linkDate)}')">${hub.escapeHtml(linkLabel || '연결 일정 보기')}</button>`
    : '';
  const isSplitPost = Boolean(post.memberSplit || post.files?.some((f) => Boolean(f.slot)));
  const isQuestionPost = String(post.category || '').trim() === '질문';
  const effectiveRound = getEffectivePostRound(post);
  const isEditingQ = isQuestionPost && showCommentForm && editingQuestionPosts.has(String(post.id));
  const qBucketBadge = isQuestionPost ? getQuestionBucketBadgeHtml(post) : '';

  const visibleComments = isQuestionPost
    ? parseQuestionPostData(post).generalComments
    : (post.comments || []);

  const commentsHtml = visibleComments.map((c) => `<div class="comment-item"><div>${c.isSecret ? '<span class="pill secret">비밀댓글</span> ' : ''}${c.isAnonymous ? '<span class="pill anon">익명</span> ' : ''}<strong>${hub.escapeHtml(c.isAnonymous ? '익명' : (c.author || c.authorId))}</strong> · <span style="color:#666;">${hub.escapeHtml(c.createdAt)}</span></div><div style="margin-top:3px;">${c.canView !== false ? formatTextWithMentions(c.text) : `<em style="color:#666;">${hub.escapeHtml(c.text)}</em>`}</div>${c.canView !== false ? renderFileChips(c.files, post.id, c.id || '', c.authorId) : ''}</div>`).join('');

  const formHtml = showCommentForm ? `
    <form class="comment-form" id="commentForm_${post.id}" onsubmit="handleAddComment(event, '${post.id}')">
      <input type="text" placeholder="@이름 멘션 · 댓글 또는 비밀 피드백 입력..." oninput="onCommentInput(this, '${post.id}')" style="flex:1; min-width:190px; padding:6px 9px; font-size:0.82rem;">
      <label class="chk-label"><input type="checkbox" class="chk-anon"><span>익명</span></label>
      <label class="chk-label"><input type="checkbox" class="chk-secret"><span>비밀댓글</span></label>
      <button type="submit" class="btn sm cyan">등록</button>
      <div class="comment-file-row">
        <button type="button" class="custom-file-btn" style="padding:3px 8px; font-size:0.72rem;" onclick="triggerCommentFilePicker('${post.id}')">+ 댓글 파일 선택</button>
        <button type="button" class="custom-file-btn rec" style="padding:3px 8px; font-size:0.72rem;" onclick="openVoiceRecorderModal({ targetType: 'comment', postId: '${post.id}' })">🎙️ 댓글 녹음</button>
        <input type="file" id="commentFileInput_${post.id}" class="sr-file-input" multiple onchange="onCommentFilesChange(this, '${post.id}')">
        <div class="staged-file-list" id="stagedCommentFiles_${post.id}"></div>
      </div>
    </form>
    <div class="mention-suggest-bar" id="mentionBar_${post.id}"></div>` : '';

  const catPillClass = post.category === '스터디' ? 'study' : (isQuestionPost ? 'question' : '');
  const editQuestionBtnHtml = (isQuestionPost && showCommentForm && canEditQ && !isEditingQ)
    ? `<button type="button" class="btn sm yellow" onclick="toggleQuestionEdit('${hub.escapeHtml(post.id)}', true)">질문 수정</button>`
    : '';

  const bodyHtml = isQuestionPost
    ? (isEditingQ
      ? `
        <div class="q-question-banner" style="display:flex; flex-direction:column; gap:8px;">
          <div class="q-question-label">Q. 임용 면접 질문 수정${effectiveRound ? ` · 연결 일정 회차: ${hub.escapeHtml(effectiveRound)}` : ' · 연결 일정 회차 없음'}</div>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <input type="text" id="qEditTitle_${hub.escapeHtml(post.id)}" value="${hub.escapeHtml(post.title || '임용 스터디')}" placeholder="질문 제목" style="flex:1 1 220px; padding:6px 9px; font-size:0.84rem; font-weight:700; border:2px solid #111; background:#fff;">
          </div>
          <textarea id="qEditContent_${hub.escapeHtml(post.id)}" rows="4" style="font-size:0.86rem; padding:8px 10px; border:2px solid #111; background:#fff;">${hub.escapeHtml(post.content || '')}</textarea>
          <div class="row-actions" style="justify-content:flex-end;">
            <button type="button" class="btn sm" onclick="toggleQuestionEdit('${hub.escapeHtml(post.id)}', false)">취소</button>
            <button type="button" class="btn sm green" id="qEditSaveBtn_${hub.escapeHtml(post.id)}" onclick="handleSaveQuestionEdit('${hub.escapeHtml(post.id)}')">질문 저장</button>
          </div>
        </div>
        ${renderQuestionMembersSection(post, showCommentForm)}`
      : `<div class="q-question-banner"><div class="q-question-label">Q. 임용 면접 질문</div><div class="post-body">${formatTextWithMentions(post.content)}</div></div>${renderQuestionMembersSection(post, showCommentForm)}`)
    : `<div class="post-body">${formatTextWithMentions(post.content)}</div>`;

  return `
    <article class="post-card" id="post_card_${post.id}">
      <div class="post-top">
        <div class="row-actions">
          <span class="pill ${catPillClass}">${hub.escapeHtml(post.category)}</span>
          ${qBucketBadge}
          ${effectiveRound ? `<span class="pill round">${hub.escapeHtml(effectiveRound)}</span>` : ''}
          ${isSplitPost ? '<span class="pill split">멤버 구분(5칸)</span>' : ''}${scheduleLinkBtn}
          ${post.isAnonymous ? '<span class="pill anon">익명</span>' : ''}<strong style="font-size:0.86rem;">${hub.escapeHtml(post.isAnonymous ? '익명' : (post.author || post.authorId))}</strong>
        </div>
        <div class="row-actions"><span style="font-size:0.76rem; font-weight:700; color:#555;">${hub.escapeHtml(post.createdAt)}</span>${editQuestionBtnHtml}${canDelete ? `<button type="button" class="btn sm red" onclick="handleDeletePost('${post.id}')">삭제</button>` : ''}</div>
      </div>
      <div class="post-title">${hub.escapeHtml(post.title || '임용 스터디')}</div>
      ${bodyHtml}
      ${renderPostFilesSection(post, showCommentForm)}
      <div class="comments-box"><div style="font-size:0.78rem; font-weight:900;">${isQuestionPost ? '질문 전체 의견·댓글' : '댓글'} (${visibleComments.length})</div>${commentsHtml || '<div style="font-size:0.78rem; color:#666;">@이름 으로 멘션하거나 피드백·파일을 남겨보세요.</div>'}${formHtml}</div>
    </article>`;
}

function renderFeed() {
  const container = document.getElementById('feedList');
  if (!container) return;
  if (isUiDemoUser()) {
    container.innerHTML = `<div class="post-card"><strong>${UI_DEMO_RESTRICTION_MSG}</strong></div>`;
    return;
  }
  const list = sheetPosts.filter((p) => currentFeedFilter === 'ALL' || String(p.category || '').trim() === currentFeedFilter);
  container.innerHTML = list.length ? list.map((p) => buildPostCardHtml(p, true)).join('') : '<div class="post-card">표시할 게시물이 없습니다.</div>';
  list.forEach((p) => renderStagedCommentFiles(p.id));
}

function renderFeedOnly() {
  const container = document.getElementById('feedOnlyList');
  if (!container) return;
  if (isUiDemoUser()) {
    container.innerHTML = `<div class="post-card"><strong>${UI_DEMO_RESTRICTION_MSG}</strong></div>`;
    return;
  }
  const list = sheetPosts.filter((p) => currentFeedOnlyFilter === 'ALL' || String(p.category || '').trim() === currentFeedOnlyFilter);
  container.innerHTML = list.length ? list.map((p) => buildPostCardHtml(p, false)).join('') : '<div class="post-card">표시할 피드 게시물이 없습니다.</div>';
}

function renderQuestionsOnly() {
  const container = document.getElementById('questionsOnlyList');
  if (!container) return;
  if (isUiDemoUser()) {
    container.innerHTML = `<div class="post-card"><strong>${UI_DEMO_RESTRICTION_MSG}</strong></div>`;
    return;
  }

  const { all, past, toAnswer, upcoming } = getQuestionTimelineBuckets();
  const myAnsweredQuestions = all.filter((p) => hasMyAnswerInQuestion(p));

  const modeMap = {
    all: all,
    past: past,
    to_answer: toAnswer,
    upcoming: upcoming,
    my_answered: myAnsweredQuestions
  };
  const filteredList = modeMap[questionViewFilterMode] || all;

  const filterBarHtml = `
    <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:10px; padding:8px 10px; border:2px solid #111; background:#f8fafc;">
      <div class="row-actions" style="gap:6px; flex-wrap:wrap;">
        <button type="button" class="btn sm ${questionViewFilterMode === 'all' ? 'cyan is-active' : ''}" onclick="setQuestionFilterMode('all')">전체 질문 (${all.length})</button>
        <button type="button" class="btn sm ${questionViewFilterMode === 'to_answer' ? 'yellow is-active' : ''}" onclick="setQuestionFilterMode('to_answer')">답할 질문 (${toAnswer.length})</button>
        <button type="button" class="btn sm ${questionViewFilterMode === 'upcoming' ? 'cyan is-active' : ''}" onclick="setQuestionFilterMode('upcoming')">예정된 질문 (${upcoming.length})</button>
        <button type="button" class="btn sm ${questionViewFilterMode === 'past' ? 'is-active' : ''}" onclick="setQuestionFilterMode('past')">지난 질문 (${past.length})</button>
        <button type="button" class="btn sm ${questionViewFilterMode === 'my_answered' ? 'green is-active' : ''}" onclick="setQuestionFilterMode('my_answered')">내 답변 완료 (${myAnsweredQuestions.length})</button>
      </div>
      <button type="button" class="btn sm yellow" onclick="openQuestionComposer()">+ 새 면접 질문 작성</button>
    </div>`;

  if (!all.length) {
    container.innerHTML = `
      ${filterBarHtml}
      <div class="post-card" style="align-items:flex-start;">
        <div style="font-weight:800;">아직 등록된 임용 면접 질문 게시물이 없습니다.</div>
        <button type="button" class="btn sm green" onclick="openQuestionComposer()">+ 첫 면접 질문 작성하기</button>
      </div>`;
    return;
  }

  if (!filteredList.length) {
    const emptyTextMap = {
      past: '지난 질문이 없습니다.',
      to_answer: '현재 답할 질문이 없습니다!',
      upcoming: '예정된 질문이 없습니다.',
      my_answered: '아직 답변을 남긴 질문이 없습니다. \'답할 질문\'이나 \'전체 질문\'에서 답변을 작성해 보세요.',
      all: '표시할 질문이 없습니다.'
    };
    container.innerHTML = `
      ${filterBarHtml}
      <div class="post-card" style="align-items:flex-start;">
        <div style="font-weight:800;">${emptyTextMap[questionViewFilterMode] || '표시할 질문이 없습니다.'}</div>
        <button type="button" class="btn sm cyan" onclick="setQuestionFilterMode('all')">전체 질문 보기</button>
      </div>`;
    return;
  }

  container.innerHTML = `${filterBarHtml}${filteredList.map((p) => buildPostCardHtml(p, true)).join('')}`;
  filteredList.forEach((p) => renderStagedCommentFiles(p.id));
}

function switchFeedbackTab(tab) {
  currentFeedbackTab = tab;
  ['received', 'given', 'mentioned'].forEach((t) => {
    document.getElementById(`fbTab${t[0].toUpperCase() + t.slice(1)}`)?.classList.toggle('is-active', tab === t);
  });
  renderMyFeedback();
}

function renderMyFeedback() {
  const container = document.getElementById('myFeedbackList');
  if (!container) return;
  if (isUiDemoUser()) {
    container.innerHTML = `<div class="fb-item"><strong>${UI_DEMO_RESTRICTION_MSG}</strong></div>`;
    return;
  }
  const myNameLower = String(session.name || '').trim().toLowerCase();
  const myIdLower = String(session.userId || '').trim().toLowerCase();
  const items = [];

  sheetPosts.forEach((p) => {
    (p.comments || []).forEach((c) => {
      const rawText = String(c.text || '');
      if (Q_ANS_PREFIX_RE.test(rawText)) return;

      let displayText = rawText;
      let targetMember = '';
      const qFbMatch = rawText.match(Q_FB_PREFIX_RE);
      if (qFbMatch) {
        targetMember = qFbMatch[1];
        displayText = String(qFbMatch[2] || '').trim();
      }

      const mentioned = extractMentionedNames(displayText).map((n) => n.toLowerCase());
      const isMentionedMe = mentioned.includes(myNameLower) || mentioned.includes(myIdLower);
      const isMyPost = String(p.authorId || '').toLowerCase() === myIdLower;
      const isMyComment = String(c.authorId || '').toLowerCase() === myIdLower;
      const isMyAnswerTarget = targetMember && targetMember.toLowerCase() === myNameLower;

      const isReceived = !isMyComment && (targetMember ? isMyAnswerTarget : isMyPost);
      if ((currentFeedbackTab === 'received' && isReceived) || (currentFeedbackTab === 'given' && isMyComment) || (currentFeedbackTab === 'mentioned' && isMentionedMe)) {
        items.push({ postId: p.id, postTitle: p.title || '임용 스터디', who: c.isAnonymous ? '익명 작성자' : c.author, category: p.category, text: displayText, targetMember, createdAt: c.createdAt, isMentionedMe });
      }
    });
  });

  if (!items.length) {
    const emptyMsg = { received: '받은 피드백이 아직 없습니다.', given: '남긴 피드백이 아직 없습니다.', mentioned: '@멘션된 피드백이 아직 없습니다.' }[currentFeedbackTab];
    container.innerHTML = `<div class="fb-item">${emptyMsg}</div>`;
    return;
  }
  container.innerHTML = items.map((f) => `<div class="fb-item"><div style="display:flex; justify-content:space-between; gap:8px; flex-wrap:wrap; align-items:center;"><div class="row-actions"><span class="pill">${hub.escapeHtml(f.category)}</span>${f.targetMember ? `<span class="pill round">대상: ${hub.escapeHtml(f.targetMember)}</span>` : ''}${f.isMentionedMe ? '<span class="pill mention">@멘션</span>' : ''}<strong>${hub.escapeHtml(f.who)}</strong></div><span style="font-size:0.75rem; color:#555;">${hub.escapeHtml(f.createdAt)}</span></div><div style="font-size:0.88rem; font-weight:700;">${formatTextWithMentions(f.text)}</div><div class="row-actions" style="justify-content:space-between; margin-top:2px;"><span style="font-size:0.76rem; font-weight:800; color:#444;">게시물: ${hub.escapeHtml(f.postTitle)}</span><button type="button" class="btn sm cyan" onclick="jumpToPost('${f.postId}')">해당 게시물 보기</button></div></div>`).join('');
}

/* ==================== 계정별 개인 메모 격리 저장/로드 ==================== */
function getScopedUserCacheKey(dataKey) {
  const uid = String(session?.userId || session?.name || 'guest').trim();
  return `libteacher_cache_v2_${uid}_${dataKey}`;
}

function purgeUnscopedMemoCaches() {
  ['libteacher_cache_v2_imyong2_memos', 'libteacher_cache_v2_imyong2_temp_memos'].forEach((k) => {
    try { localStorage.removeItem(k); } catch (_) {}
  });
}

async function loadScopedUserList(dataKey) {
  if (isUiDemoUser()) return [];
  purgeUnscopedMemoCaches();
  const cacheKey = getScopedUserCacheKey(dataKey);

  if (hub.isGasConfigured() && session?.token) {
    try {
      const res = await hub.callGasApi('loadUserData', { token: session.token, dataKey }, 'POST');
      if (res?.ok) {
        const rawData = res.items && Object.prototype.hasOwnProperty.call(res.items, dataKey)
          ? res.items[dataKey]?.data
          : [];
        const list = Array.isArray(rawData) ? rawData : [];
        try { localStorage.setItem(cacheKey, JSON.stringify(list)); } catch (_) {}
        return list;
      }
    } catch (_) {}
  }

  try {
    const cached = JSON.parse(localStorage.getItem(cacheKey) || '[]');
    return Array.isArray(cached) ? cached : [];
  } catch (_) {
    return [];
  }
}

async function saveScopedUserList(dataKey, list) {
  if (isUiDemoUser()) return;
  purgeUnscopedMemoCaches();
  const safeList = Array.isArray(list) ? list : [];
  const cacheKey = getScopedUserCacheKey(dataKey);
  try { localStorage.setItem(cacheKey, JSON.stringify(safeList)); } catch (_) {}

  if (hub.isGasConfigured() && session?.token) {
    await hub.callGasApi('saveUserData', { token: session.token, dataKey, data: safeList }, 'POST');
  }
}

async function loadMemosFromSheet() {
  if (isUiDemoUser()) {
    userMemos = [];
    renderMemos();
    return;
  }
  userMemos = await loadScopedUserList('imyong2_memos');
  renderMemos();
}

async function handleAddMemo(e) {
  e.preventDefault();
  if (isUiDemoUser()) {
    hub.showNotice(UI_DEMO_MEMO_RESTRICTION_MSG, 'err');
    return;
  }
  const title = document.getElementById('memoTitle').value.trim();
  const body = document.getElementById('memoBody').value.trim();
  if (!title || !body) return;
  userMemos.unshift({ id: `memo_${Date.now()}`, title, body, updatedAt: hub.formatNow() });
  try { await saveScopedUserList('imyong2_memos', userMemos); } catch (_) {}
  document.getElementById('memoTitle').value = '';
  document.getElementById('memoBody').value = '';
  hub.showNotice('개인 저장용 피드백 메모가 저장되었습니다.', 'ok');
  renderMemos();
}

async function deleteMemo(id) {
  if (isUiDemoUser()) {
    hub.showNotice(UI_DEMO_MEMO_RESTRICTION_MSG, 'err');
    return;
  }
  userMemos = userMemos.filter((m) => m.id !== id);
  try { await saveScopedUserList('imyong2_memos', userMemos); } catch (_) {}
  renderMemos();
}

function renderMemos() {
  const container = document.getElementById('memoList');
  if (container) {
    if (isUiDemoUser()) {
      container.innerHTML = `<div class="memo-item"><strong>${UI_DEMO_MEMO_RESTRICTION_MSG}</strong></div>`;
    } else {
      container.innerHTML = userMemos.length
        ? userMemos.map((m) => `<div class="memo-item"><div style="display:flex; justify-content:space-between; align-items:center; gap:8px;"><div><span class="pill anon">개인 저장용</span><strong style="margin-left:4px;">${hub.escapeHtml(m.title)}</strong></div><button type="button" class="btn sm red" onclick="deleteMemo('${m.id}')">삭제</button></div><div style="font-size:0.82rem; font-weight:600; white-space:pre-line;">${hub.escapeHtml(m.body)}</div><div style="font-size:0.72rem; color:#555;">${hub.escapeHtml(m.updatedAt || '')}</div></div>`).join('')
        : '<div class="memo-item">저장된 개인 피드백 메모가 없습니다.</div>';
    }
  }
  if (activeQuestionModalState) renderQuestionModalMemos();
}

async function loadTempMemosFromSheet() {
  if (isUiDemoUser()) {
    tempMemos = [];
    renderTempMemos();
    return;
  }
  tempMemos = await loadScopedUserList('imyong2_temp_memos');
  renderTempMemos();
}

async function handleAddTempMemo(e) {
  e.preventDefault();
  if (isUiDemoUser()) {
    hub.showNotice(UI_DEMO_MEMO_RESTRICTION_MSG, 'err');
    return;
  }
  const input = document.getElementById('tempMemoInput');
  const text = input.value.trim();
  if (!text) return;
  tempMemos.unshift({ id: `tmemo_${Date.now()}`, text, updatedAt: hub.formatNow() });
  try { await saveScopedUserList('imyong2_temp_memos', tempMemos); } catch (_) {}
  input.value = '';
  hub.showNotice('개인 임시 메모가 저장되었습니다.', 'ok');
  renderTempMemos();
}

async function deleteTempMemo(id) {
  if (isUiDemoUser()) {
    hub.showNotice(UI_DEMO_MEMO_RESTRICTION_MSG, 'err');
    return;
  }
  tempMemos = tempMemos.filter((m) => m.id !== id);
  try { await saveScopedUserList('imyong2_temp_memos', tempMemos); } catch (_) {}
  renderTempMemos();
}

async function clearAllTempMemos() {
  if (isUiDemoUser()) {
    hub.showNotice(UI_DEMO_MEMO_RESTRICTION_MSG, 'err');
    return;
  }
  if (!tempMemos.length) return;
  tempMemos = [];
  try { await saveScopedUserList('imyong2_temp_memos', tempMemos); } catch (_) {}
  hub.showNotice('임시 메모를 모두 비웠습니다.', 'ok');
  renderTempMemos();
}

function renderTempMemos() {
  const container = document.getElementById('tempMemoList');
  if (container) {
    if (isUiDemoUser()) {
      container.innerHTML = `<div class="temp-memo-box" style="font-size:0.8rem;"><strong>${UI_DEMO_MEMO_RESTRICTION_MSG}</strong></div>`;
    } else {
      container.innerHTML = tempMemos.length
        ? tempMemos.map((m) => `<div class="temp-memo-box"><div style="font-size:0.84rem; font-weight:700; white-space:pre-line;">${hub.escapeHtml(m.text)}</div><div style="display:flex; justify-content:space-between; align-items:center; gap:8px;"><span style="font-size:0.7rem; color:#555;">${hub.escapeHtml(m.updatedAt || '')}</span><button type="button" class="btn sm red" onclick="deleteTempMemo('${m.id}')">삭제</button></div></div>`).join('')
        : '<div class="temp-memo-box" style="font-size:0.8rem; color:#555;">작성된 개인 임시 메모가 없습니다.</div>';
    }
  }
  if (activeQuestionModalState) renderQuestionModalMemos();
}

/* ==================== 타이머 · 스톱워치 ==================== */
function formatSec(sec) {
  const s = Math.max(0, Math.floor(sec));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

function updateClockDisplays() {
  const text = clockMode === 'timer' ? formatSec(remainingSec) : formatSec(stopwatchSec);
  const label = clockMode === 'timer' ? 'TIMER MODE' : 'STOPWATCH MODE';
  ['clockDisplay', 'modalClockDisplay'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  });
  ['clockModeLabel', 'modalClockModeLabel'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.textContent = label;
  });
  const btnText = clockRunning ? '일시정지' : '시작';
  ['clockStartBtn', 'modalClockStartBtn'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.textContent = btnText;
  });
}

function setClockMode(mode) {
  stopClockInterval();
  clockMode = mode;
  document.getElementById('modeTimerBtn')?.classList.toggle('is-active', mode === 'timer');
  document.getElementById('modeStopwatchBtn')?.classList.toggle('is-active', mode === 'stopwatch');
  document.getElementById('modalModeTimerBtn')?.classList.toggle('is-active', mode === 'timer');
  document.getElementById('modalModeStopwatchBtn')?.classList.toggle('is-active', mode === 'stopwatch');
  updateClockDisplays();
}

function setTimerMinutes(mins) {
  stopClockInterval();
  timerInitialSec = Math.round(Number(mins) * 60);
  remainingSec = timerInitialSec;
  setClockMode('timer');
}

function stopClockInterval() {
  clockRunning = false;
  if (clockInterval) { clearInterval(clockInterval); clockInterval = null; }
  updateClockDisplays();
}

function toggleClockRun() {
  if (clockRunning) return stopClockInterval();
  if (clockMode === 'timer' && remainingSec <= 0) remainingSec = timerInitialSec;
  clockRunning = true;
  updateClockDisplays();
  clockInterval = setInterval(() => {
    if (clockMode === 'timer') {
      remainingSec -= 1;
      if (remainingSec <= 0) { remainingSec = 0; stopClockInterval(); hub.showNotice('타이머 시간이 종료되었습니다!', 'ok', 4000); }
    } else { stopwatchSec += 1; }
    updateClockDisplays();
  }, 1000);
}

function resetClock() {
  stopClockInterval();
  if (clockMode === 'timer') remainingSec = timerInitialSec; else stopwatchSec = 0;
  laps = [];
  const lapEl = document.getElementById('lapList');
  if (lapEl) lapEl.innerHTML = '';
  updateClockDisplays();
}

function recordLap() {
  const stamp = clockMode === 'timer' ? formatSec(remainingSec) : formatSec(stopwatchSec);
  laps.unshift(`#${laps.length + 1} · ${stamp}`);
  const lapEl = document.getElementById('lapList');
  if (lapEl) lapEl.innerHTML = laps.map((l) => `<div>${hub.escapeHtml(l)}</div>`).join('');
  hub.showNotice(`랩 기록: ${stamp}`, 'info', 1800);
}

function openBigClockModal() {
  const modal = document.getElementById('bigClockModal');
  if (modal) modal.style.display = 'flex';
  updateClockDisplays();
}

function closeBigClockModal() {
  const modal = document.getElementById('bigClockModal');
  if (modal) modal.style.display = 'none';
}
