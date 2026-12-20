/* ==========================================================================
   study-app-questions-media.js
- 공용 중첩 안전 블러 로딩 오버레이 폴백 (core / feed / questions-media 공유)
- 1:N 연결 일정 기준 질문 분류 (지난 질문 / 답할 질문 / 예정된 질문)
- 질문 카드 인라인 수정·다중 연결 일정 배지·자동 회차 연동 (viewContext별 ID 분리)
- 4인 답변 작성/수정/첨부/녹음, 개별 익명 피드백, 답변 크게 보기 모달(모달 내 수정 지원)
- 미답변 질문 알림 배지 및 팝오버
- OCR 이미지 글자 인식 모달, 즉석 음성 녹음 모달, 타이머/스톱워치
   ========================================================================== */

const ANSWER_PREFIX_RE = /^(?:\[답변:([^\]]+)\]\s*|\[\[Q_ANS::([^\]]+)\]\]\s*)/;
const MEMBER_FB_PREFIX_RE = /^(?:\[피드백->([^\]]+)\]\s*|\[\[Q_FB::([^\]]+)\]\]\s*)/;

if (!window.__questionCardUiState) {
  window.__questionCardUiState = {};
}

/* ==========================================================================
   공용 중첩 안전 블러 로딩 오버레이 폴백 (core / feed / questions-media 공유)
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
        background: rgba(255, 255, 255, 0.42);
        backdrop-filter: blur(4px);
        -webkit-backdrop-filter: blur(4px);
        cursor: wait;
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
        background: #fff;
        border: 2.5px solid #111;
        box-shadow: 5px 5px 0 #111;
        border-radius: 10px;
        color: #111;
        font-weight: 800;
        font-size: 0.92rem;
      }
      .q-save-spinner {
        width: 34px;
        height: 34px;
        border: 4px solid rgba(17, 17, 17, 0.16);
        border-top-color: #111;
        border-radius: 50%;
        animation: qSpin 0.75s linear infinite;
      }
      @keyframes qSpin {
        to { transform: rotate(360deg); }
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

/* ==========================================================================
   질문 DOM ID / 답변 상태 유틸리티
   ========================================================================== */

function makeQuestionDomSafeKey(postId, memberName, viewContext = '') {
  const prefix = viewContext ? `${String(viewContext)}__` : '';
  return encodeURIComponent(`${prefix}${String(postId ?? '')}__${String(memberName ?? '')}`).replace(/%/g, '_');
}

function getQuestionEditorId(postId, memberName, viewContext = '') {
  return `qAnsEditor_${makeQuestionDomSafeKey(postId, memberName, viewContext)}`;
}

window.getQuestionEditorId = getQuestionEditorId;

function getQuestionNoticeId(postId, memberName, viewContext = '') {
  return `qAnsNotice_${makeQuestionDomSafeKey(postId, memberName, viewContext)}`;
}

function normalizeAnswerText(raw) {
  return String(raw ?? '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\u00A0/g, ' ')
    .trim();
}

function hasExistingAnswerOrFiles(ansObj) {
  if (!ansObj) return false;
  const hasText = Boolean(normalizeAnswerText(ansObj.text));
  const hasFiles = Array.isArray(ansObj.files) && ansObj.files.length > 0;
  return hasText || hasFiles;
}

function getCurrentUserIdentity() {
  const session = AppState.session || window.ImyongHub?.getSession?.() || {};
  const userId = String(session.userId || '').trim();
  const name = String(session.name || '').trim();
  const role = String(session.role || '').trim();
  return { userId, name, role };
}

function canEditMemberAnswer(ansObj, memberName) {
  const { userId, name, role } = getCurrentUserIdentity();
  if (role === 'admin') return true;
  const authorId = String(ansObj?.authorId || '').trim();
  const targetMember = String(memberName || '').trim();

  if (authorId && userId) {
    return authorId.toLowerCase() === userId.toLowerCase();
  }
  if (name && targetMember) {
    return name === targetMember;
  }
  return false;
}

function getQuestionMemberUiState(postId, memberName) {
  const key = `${String(postId)}::${String(memberName)}`;
  if (!window.__questionCardUiState[key]) {
    window.__questionCardUiState[key] = {
      viewOpen: false,
      editing: false,
      emptyErrorMsg: '',
      draftText: null,
      stagedFiles: []
    };
  }
  if (!Array.isArray(window.__questionCardUiState[key].stagedFiles)) {
    window.__questionCardUiState[key].stagedFiles = [];
  }
  return window.__questionCardUiState[key];
}

function rerenderAllPostAndQuestionViews() {
  const prevX = window.scrollX || window.pageXOffset || 0;
  const prevY = window.scrollY || window.pageYOffset || 0;
  renderQuestionsOnly();
  window.renderFeed?.();
  window.renderFeedOnly?.();
  if (Math.abs((window.scrollY || window.pageYOffset || 0) - prevY) > 1) {
    window.scrollTo({ left: prevX, top: prevY, behavior: 'auto' });
  }
  requestAnimationFrame(() => {
    const beforeExpandX = window.scrollX || window.pageXOffset || 0;
    const beforeExpandY = window.scrollY || window.pageYOffset || 0;
    window.expandAllAnswerTextareas?.();
    if (Math.abs((window.scrollY || window.pageYOffset || 0) - beforeExpandY) > 1) {
      window.scrollTo({ left: beforeExpandX, top: beforeExpandY, behavior: 'auto' });
    }
  });
}

function setQuestionMemberUiState(postId, memberName, patch, shouldRender = true) {
  const cur = getQuestionMemberUiState(postId, memberName);
  Object.assign(cur, patch);
  if (shouldRender) {
    rerenderAllPostAndQuestionViews();
  }
}

function isElementVisibleInActiveView(el) {
  if (!el || !el.isConnected) return false;
  if (el.closest('.hidden-view')) return false;
  return el.offsetParent !== null || el.getClientRects().length > 0;
}

function isQuestionModalOpenForPost(postId) {
  const modal = document.getElementById('questionAnswerModal');
  return Boolean(
    modal &&
    modal.style.display === 'flex' &&
    String(AppState.modalState?.postId || '') === String(postId) &&
    AppState.modalState?.editingInModal
  );
}

function findQuestionAnswerEditorElement(postId, memberName, sourceEl = null) {
  const escPostId = CSS.escape(String(postId));
  const escMember = CSS.escape(String(memberName));

  if (sourceEl) {
    if (sourceEl.tagName === 'TEXTAREA' && sourceEl.isConnected) {
      return sourceEl;
    }
    const localCard = sourceEl.closest('.q-member-card, .q-modal-card, [data-q-editor-box]');
    if (localCard) {
      const localTa = localCard.querySelector(
        `textarea[data-q-post-id="${escPostId}"][data-q-member="${escMember}"]`
      ) || localCard.querySelector('textarea');
      if (localTa) return localTa;
    }
  }

  if (isQuestionModalOpenForPost(postId)) {
    const modal = document.getElementById('questionAnswerModal');
    const modalTa = modal?.querySelector(
      `textarea[data-q-post-id="${escPostId}"][data-q-member="${escMember}"]`
    );
    if (modalTa) return modalTa;
  }

  const allMatches = Array.from(document.querySelectorAll(
    `textarea[data-q-post-id="${escPostId}"][data-q-member="${escMember}"]`
  ));

  if (allMatches.length > 0) {
    const visibleMatch = allMatches.find(isElementVisibleInActiveView);
    return visibleMatch || allMatches[0];
  }

  const directEl = document.getElementById(getQuestionEditorId(postId, memberName));
  if (directEl) return directEl;

  return null;
}

function findQuestionNoticeElement(postId, memberName, editorEl = null) {
  const escPostId = CSS.escape(String(postId));
  const escMember = CSS.escape(String(memberName));

  const localCard = editorEl?.closest?.('.q-member-card, .q-modal-card, [data-q-editor-box]');
  if (localCard) {
    const localNotice = localCard.querySelector('[data-q-notice="1"]');
    if (localNotice) return localNotice;
  }

  if (isQuestionModalOpenForPost(postId)) {
    const modal = document.getElementById('questionAnswerModal');
    const modalNotice = modal?.querySelector(
      `[data-q-notice="1"][data-q-post-id="${escPostId}"][data-q-member="${escMember}"]`
    );
    if (modalNotice) return modalNotice;
  }

  const allNotices = Array.from(document.querySelectorAll(
    `[data-q-notice="1"][data-q-post-id="${escPostId}"][data-q-member="${escMember}"]`
  ));
  return allNotices.find(isElementVisibleInActiveView) || allNotices[0] || document.getElementById(getQuestionNoticeId(postId, memberName));
}

function setQuestionAnswerEmptyError(postId, memberName, message = '', editorEl = null) {
  const cleanMsg = String(message || '').trim();
  const st = getQuestionMemberUiState(postId, memberName);
  st.emptyErrorMsg = cleanMsg;

  const targetEditor = editorEl || findQuestionAnswerEditorElement(postId, memberName);
  const noticeEl = findQuestionNoticeElement(postId, memberName, targetEditor);

  if (noticeEl) {
    if (cleanMsg) {
      noticeEl.textContent = cleanMsg;
      noticeEl.style.display = 'block';
    } else {
      noticeEl.textContent = '';
      noticeEl.style.display = 'none';
    }
  }

  if (targetEditor) {
    if (cleanMsg) {
      targetEditor.style.borderColor = '#d92d20';
      targetEditor.style.background = '#fffafa';
    } else {
      targetEditor.style.borderColor = '';
      targetEditor.style.background = '';
    }
  }
}

function syncEditorDraftFromDom(postId, memberName, editorEl = null) {
  const el = findQuestionAnswerEditorElement(postId, memberName, editorEl);
  if (!el) return '';
  const currentVal = String(el.value ?? '');
  const st = getQuestionMemberUiState(postId, memberName);
  st.draftText = currentVal;
  if (normalizeAnswerText(currentVal).length > 0) {
    setQuestionAnswerEmptyError(postId, memberName, '', el);
  }
  return currentVal;
}

function onQuestionAnswerEditorInput(postId, memberName, editorEl = null) {
  syncEditorDraftFromDom(postId, memberName, editorEl);
}

function onQuestionAnswerEditorPaste(event, postId, memberName, editorEl = null) {
  const pasted = event?.clipboardData?.getData?.('text/plain') ?? '';
  const resolvedEditor = findQuestionAnswerEditorElement(postId, memberName, editorEl);

  if (normalizeAnswerText(pasted).length > 0) {
    setQuestionAnswerEmptyError(postId, memberName, '', resolvedEditor);
  }

  setTimeout(() => {
    const afterVal = syncEditorDraftFromDom(postId, memberName, resolvedEditor);
    if (!normalizeAnswerText(afterVal) && normalizeAnswerText(pasted) && resolvedEditor) {
      resolvedEditor.value = pasted;
      syncEditorDraftFromDom(postId, memberName, resolvedEditor);
    }
  }, 0);
}

function onQuestionAnswerFilesSelected(inputEl, postId, memberName) {
  const files = Array.from(inputEl?.files || []);
  if (!files.length) return;
  const st = getQuestionMemberUiState(postId, memberName);
  files.forEach(f => {
    st.stagedFiles.push({ file: f, customName: f.name, slot: memberName });
  });
  inputEl.value = '';
  rerenderAllPostAndQuestionViews();
}

function removeQuestionAnswerStagedFile(postId, memberName, index) {
  const st = getQuestionMemberUiState(postId, memberName);
  st.stagedFiles.splice(index, 1);
  rerenderAllPostAndQuestionViews();
}

function toggleQuestionAnswerView(postId, memberName, hasAnswer) {
  const st = getQuestionMemberUiState(postId, memberName);
  if (!hasAnswer) {
    const nextEditing = !st.editing;
    setQuestionMemberUiState(postId, memberName, {
      viewOpen: false,
      editing: nextEditing,
      emptyErrorMsg: '',
      draftText: nextEditing ? (st.draftText ?? '') : null
    });
    return;
  }
  setQuestionMemberUiState(postId, memberName, {
    viewOpen: !st.viewOpen,
    editing: false,
    emptyErrorMsg: '',
    draftText: null
  });
}

function startEditingQuestionAnswer(postId, memberName) {
  const post = (AppState.posts || []).find(p => String(p.id) === String(postId));
  const parsed = post ? parseQuestionAnswersAndFeedback(post) : { answersByMember: {} };
  const ansObj = parsed.answersByMember?.[memberName] || { text: '', files: [], authorId: '' };

  if (hasExistingAnswerOrFiles(ansObj) && !canEditMemberAnswer(ansObj, memberName)) {
    alert('본인이 작성한 답변만 수정할 수 있습니다.');
    return;
  }

  const seedText = normalizeAnswerText(ansObj.text) || '';

  setQuestionMemberUiState(postId, memberName, {
    viewOpen: true,
    editing: true,
    emptyErrorMsg: '',
    draftText: seedText,
    stagedFiles: []
  });
}

function cancelEditingQuestionAnswer(postId, memberName, hasAnswer) {
  setQuestionMemberUiState(postId, memberName, {
    editing: false,
    viewOpen: Boolean(hasAnswer),
    emptyErrorMsg: '',
    draftText: null,
    stagedFiles: []
  });
}

window.toggleQuestionAnswerView = toggleQuestionAnswerView;
window.startEditingQuestionAnswer = startEditingQuestionAnswer;
window.cancelEditingQuestionAnswer = cancelEditingQuestionAnswer;
window.onQuestionAnswerEditorInput = onQuestionAnswerEditorInput;
window.onQuestionAnswerEditorPaste = onQuestionAnswerEditorPaste;
window.onQuestionAnswerFilesSelected = onQuestionAnswerFilesSelected;
window.removeQuestionAnswerStagedFile = removeQuestionAnswerStagedFile;

/* ==========================================================================
   답변·피드백 파싱 및 1:N 일정-질문 날짜 계산/분류
   ========================================================================== */

function normalizeCommentsList(post) {
  if (Array.isArray(post?.comments)) return post.comments;
  if (typeof post?.comments === 'string' && post.comments.trim()) {
    try {
      const parsed = JSON.parse(post.comments);
      if (Array.isArray(parsed)) return parsed;
    } catch (_) {}
  }
  return [];
}

function parseQuestionAnswersAndFeedback(post) {
  const answersByMember = {};
  const fbByMember = {};
  STUDY_MEMBERS.forEach(m => {
    answersByMember[m] = { id: '', text: '', updatedAt: '', authorId: '', files: [] };
    fbByMember[m] = [];
  });

  normalizeCommentsList(post).forEach(c => {
    if (!c) return;
    const rawText = String(c.text ?? '');
    const canView = c.canView !== false;

    const ansMatch = rawText.match(ANSWER_PREFIX_RE);
    if (ansMatch) {
      const targetMember = String(ansMatch[1] || ansMatch[2] || '').trim();
      if (STUDY_MEMBERS.includes(targetMember)) {
        const cleaned = rawText.replace(ANSWER_PREFIX_RE, '').trim();
        const prev = answersByMember[targetMember] || { id: '', text: '', updatedAt: '', authorId: '', files: [] };
        const nextFiles = Array.isArray(c.files) ? c.files : prev.files;
        answersByMember[targetMember] = {
          id: c.id || prev.id || '',
          text: canView ? cleaned : (rawText || prev.text),
          updatedAt: c.createdAt || prev.updatedAt || '',
          authorId: c.authorId || prev.authorId || '',
          files: nextFiles
        };
      }
      return;
    }

    const fbMatch = rawText.match(MEMBER_FB_PREFIX_RE);
    if (fbMatch) {
      const targetMember = String(fbMatch[1] || fbMatch[2] || '').trim();
      if (STUDY_MEMBERS.includes(targetMember)) {
        const cleanedFb = rawText.replace(MEMBER_FB_PREFIX_RE, '').trim();
        fbByMember[targetMember].push({
          id: c.id || '',
          author: c.isAnonymous ? '익명' : (c.author || c.authorId || '스터디원'),
          authorId: c.authorId || '',
          isAnonymous: Boolean(c.isAnonymous),
          text: canView ? cleanedFb : rawText,
          createdAt: c.createdAt || ''
        });
      }
    }
  });

  return { answersByMember, fbByMember };
}

function parseLinkedQuestionIdsForMedia(rawIds) {
  if (typeof window.parseLinkedQuestionIds === 'function') {
    return window.parseLinkedQuestionIds(rawIds);
  }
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

function getEffectiveQuestionDates(post) {
  const dateSet = new Set();
  const addValidIso = (val) => {
    const d = String(val || '').trim().slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(d)) dateSet.add(d);
  };

  if (typeof window.resolvePostLinkedSchedules === 'function') {
    (window.resolvePostLinkedSchedules(post) || []).forEach(entry => addValidIso(entry?.displayDate));
  }

  if (!dateSet.size && typeof window.resolveQuestionTargetDates === 'function') {
    (window.resolveQuestionTargetDates(post) || []).forEach(addValidIso);
  }

  if (!dateSet.size) {
    const schedules = Array.isArray(AppState.schedules) ? AppState.schedules : [];
    const linkedList = typeof window.getLinkedSchedulesForQuestion === 'function'
      ? (window.getLinkedSchedulesForQuestion(post) || [])
      : [];

    if (linkedList.length) {
      linkedList.forEach(sch => {
        const d = window.getFirstOccurrenceDateForSchedule?.(sch) || sch?.date || '';
        addValidIso(d);
      });
    } else {
      const directIds = String(post?.scheduleId || '')
        .split(',')
        .map(s => s.trim())
        .filter(Boolean);
      const postIdStr = String(post?.id || '').trim();
      const matched = [];
      const seenSch = new Set();
      const pushSch = (s) => {
        if (!s) return;
        const sid = String(s.id || '').trim();
        if (!sid || seenSch.has(sid)) return;
        seenSch.add(sid);
        matched.push(s);
      };

      directIds.forEach(id => {
        pushSch(schedules.find(s => String(s?.id || '').trim() === id));
      });
      if (postIdStr) {
        schedules.forEach(s => {
          if (parseLinkedQuestionIdsForMedia(s?.linkedQuestionIds).includes(postIdStr)) {
            pushSch(s);
          }
        });
      }

      matched.forEach(sch => {
        const d = window.getFirstOccurrenceDateForSchedule?.(sch) || sch?.date || '';
        addValidIso(d);
      });
    }
  }

  if (!dateSet.size) {
    addValidIso(post?.scheduleDate);
  }

  return Array.from(dateSet).sort((a, b) => compareIsoDate(a, b));
}

function getEffectiveQuestionDate(post) {
  if (typeof window.resolvePostScheduleDisplay === 'function') {
    const resolvedDate = String(window.resolvePostScheduleDisplay(post)?.displayDate || '').trim().slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(resolvedDate)) {
      return resolvedDate;
    }
  }

  const dates = getEffectiveQuestionDates(post);
  if (!dates.length) return '';

  const today = getTodayKstDateStr();
  const futureDates = dates.filter(d => compareIsoDate(d, today) > 0);
  if (futureDates.length) return futureDates[0];
  return dates[dates.length - 1];
}

function addDaysToIsoDate(isoDate, deltaDays) {
  const m = String(isoDate || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return '';
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + Number(deltaDays || 0)));
  const yyyy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function hasStudyScheduleBetween(startExclusive, endExclusive) {
  const schedules = Array.isArray(AppState.schedules) ? AppState.schedules : [];
  if (!schedules.length || !startExclusive || !endExclusive) return false;

  const firstCheck = addDaysToIsoDate(startExclusive, 1);
  if (!firstCheck || compareIsoDate(firstCheck, endExclusive) >= 0) {
    return false;
  }

  for (const sch of schedules) {
    if (!sch) continue;
    const repeatDays = window.getNormalizedRepeatDays?.(sch.repeatDays) || [];
    const schStart = String(sch.date || '').trim().slice(0, 10);
    const hasValidStart = /^\d{4}-\d{2}-\d{2}$/.test(schStart);

    // 반복 일정은 오늘 다음 날 ~ 연결된 스터디 전날 사이의 실제 발생일(같은 일정의 앞선 회차 포함)을 확인
    if (repeatDays.length > 0 && typeof window.getOccurrencesForScheduleOnDate === 'function') {
      let cur = (hasValidStart && compareIsoDate(schStart, firstCheck) > 0)
        ? schStart
        : firstCheck;
      let steps = 0;
      const MAX_REPEAT_SCAN_DAYS = 3660;
      while (cur && compareIsoDate(cur, endExclusive) < 0 && steps < MAX_REPEAT_SCAN_DAYS) {
        if ((window.getOccurrencesForScheduleOnDate(sch, cur) || []).length > 0) {
          return true;
        }
        cur = addDaysToIsoDate(cur, 1);
        steps += 1;
      }
      continue;
    }

    // 단발 일정
    if (hasValidStart && compareIsoDate(schStart, startExclusive) > 0 && compareIsoDate(schStart, endExclusive) < 0) {
      return true;
    }
  }

  return false;
}

function classifySingleQuestionDate(qDate, today) {
  if (!qDate) return 'upcoming';
  if (compareIsoDate(qDate, today) < 0) return 'past'; // 오늘 이전만 'past'
  if (compareIsoDate(qDate, today) === 0) return 'current'; // 오늘은 무조건 'current'
  if (hasStudyScheduleBetween(today, qDate)) return 'upcoming';
  return 'current';
}


function classifyQuestionByDate(post) {
  const today = getTodayKstDateStr();
  const targetDates = getEffectiveQuestionDates(post);

  // 일정이 연결되지 않음 -> 예정된 질문
  if (!targetDates.length) {
    return 'upcoming';
  }

  // 1:N 연결 일정이 있는 경우 우선순위: 답할 질문(current) > 예정된 질문(upcoming) > 지난 질문(past)
  let hasUpcoming = false;
  for (const d of targetDates) {
    const bucket = classifySingleQuestionDate(d, today);
    if (bucket === 'current') {
      return 'current';
    }
    if (bucket === 'upcoming') {
      hasUpcoming = true;
    }
  }

  return hasUpcoming ? 'upcoming' : 'past';
}

function resolveQuestionScheduleMeta(post) {
  const base = typeof window.resolvePostScheduleDisplay === 'function'
    ? window.resolvePostScheduleDisplay(post)
    : {
        linkedSch: null,
        displayDate: getEffectiveQuestionDate(post),
        displayRound: String(post?.sessionRound || '').trim(),
        isAutoRound: false,
        savedRound: String(post?.sessionRound || '').trim(),
        linkedEntries: []
      };

  const qDate = base.displayDate || getEffectiveQuestionDate(post);
  const computedFallbackRound = (!base.displayRound && typeof window.resolveQuestionComputedRound === 'function')
    ? String(window.resolveQuestionComputedRound(post, qDate) || '').trim()
    : '';
  const displayRound = base.displayRound || computedFallbackRound || String(post?.sessionRound || '').trim();

  return Object.assign({}, base, {
    displayDate: qDate,
    displayRound,
    isAutoRound: Boolean(base.isAutoRound || computedFallbackRound)
  });
}

function getUnansweredQuestions(mode = 'mine') {
  const myName = String(AppState.session?.name || AppState.session?.userId || '문태양').trim();
  const questions = (AppState.posts || []).filter(p => String(p?.category || '').trim() === '질문');

  return questions.filter(q => {
    const { answersByMember } = parseQuestionAnswersAndFeedback(q);
    if (mode === 'all') {
      return STUDY_MEMBERS.some(m => !hasExistingAnswerOrFiles(answersByMember[m]));
    }
    const targetMember = STUDY_MEMBERS.includes(myName) ? myName : '문태양';
    return !hasExistingAnswerOrFiles(answersByMember[targetMember]);
  });
}

function updateUnansweredBadge() {
  const badge = document.getElementById('unansweredCountBadge');
  const btn = document.getElementById('unansweredNotifBtn');
  const mineTab = document.getElementById('unansTabMine');
  const allTab = document.getElementById('unansTabAll');

  const mineList = getUnansweredQuestions('mine');
  const allList = getUnansweredQuestions('all');

  if (mineTab) mineTab.textContent = `내 미답변 (${mineList.length})`;
  if (allTab) allTab.textContent = `전체 미답변 (${allList.length})`;

  const activeCount = AppState.unansweredMode === 'all' ? allList.length : mineList.length;
  if (badge) {
    badge.textContent = String(activeCount);
    badge.classList.toggle('is-zero', activeCount === 0);
  }
  if (btn) {
    btn.classList.toggle('has-unread', activeCount > 0);
  }
  renderUnansweredPopoverList();
}

function toggleUnansweredPopover(event) {
  if (event) event.stopPropagation();
  if (typeof window.closeTopbarMoreMenu === 'function') {
    window.closeTopbarMoreMenu();
  }
  const pop = document.getElementById('unansweredPopover');
  if (!pop) return;
  pop.classList.toggle('is-open');
  renderUnansweredPopoverList();
}

function closeUnansweredPopover() {
  const pop = document.getElementById('unansweredPopover');
  if (pop) pop.classList.remove('is-open');
}

function setUnansweredPopoverMode(mode) {
  AppState.unansweredMode = mode;
  document.getElementById('unansTabMine')?.classList.toggle('is-active', mode === 'mine');
  document.getElementById('unansTabAll')?.classList.toggle('is-active', mode === 'all');
  updateUnansweredBadge();
}

function renderUnansweredPopoverList() {
  const listEl = document.getElementById('unansweredPopoverList');
  if (!listEl) return;
  const items = getUnansweredQuestions(AppState.unansweredMode);
  if (!items.length) {
    listEl.innerHTML = '<div style="font-size:0.78rem; font-weight:800; color:#555; padding:8px;">미답변 질문이 없습니다.</div>';
    return;
  }
  listEl.innerHTML = items.map(q => {
    const qDates = getEffectiveQuestionDates(q);
    const qDate = getEffectiveQuestionDate(q) || qDates[0] || '';
    const dateText = qDate
      ? (qDates.length > 1 ? `일정일: ${qDate} (외 ${qDates.length - 1}건)` : `일정일: ${qDate}`)
      : '일정 미지정';
    const titlePreview = q.title || String(q.content || '').slice(0, 40) || '제목 없는 질문';
    return `
      <button type="button" class="unanswered-item-btn" onclick="closeUnansweredPopover(); openUnansweredQuestionModal('${escapeHtml(q.id)}')">
        <span style="font-size:0.82rem; font-weight:900;">Q. ${escapeHtml(titlePreview)}</span>
        <span style="font-size:0.71rem; font-weight:700; color:#555;">${escapeHtml(dateText)} · ${escapeHtml(q.createdAt || '')}</span>
      </button>
    `;
  }).join('');
}

document.addEventListener('click', (e) => {
  if (!e.target?.closest?.('#unansweredNotifWrap')) {
    closeUnansweredPopover();
  }
});

window.parseQuestionAnswersAndFeedback = parseQuestionAnswersAndFeedback;
window.getEffectiveQuestionDates = getEffectiveQuestionDates;
window.getEffectiveQuestionDate = getEffectiveQuestionDate;
window.classifyQuestionByDate = classifyQuestionByDate;
window.toggleUnansweredPopover = toggleUnansweredPopover;
window.closeUnansweredPopover = closeUnansweredPopover;
window.setUnansweredPopoverMode = setUnansweredPopoverMode;
window.updateUnansweredBadge = updateUnansweredBadge;

/* ==========================================================================
   질문 카드 렌더링 (답변 작성 / 답안 보기 / 답변 수정 분리 · 인라인 수정 · 뷰별 고유 ID)
   ========================================================================== */

function buildQuestionCardHtml(post, viewContext = 'questions') {
  const postId = String(post?.id ?? '');
  const { answersByMember, fbByMember } = parseQuestionAnswersAndFeedback(post);
  const myName = String(AppState.session?.name || AppState.session?.userId || '문태양').trim();
  const isOwnerOrAdmin = AppState.session?.role === 'admin' || (AppState.session?.userId && post.authorId === AppState.session.userId);
  const isEditingThisPost = String(AppState.editingPostId || '') === postId;

  const scheduleMeta = resolveQuestionScheduleMeta(post);
  const qDate = scheduleMeta.displayDate;
  const displayRound = scheduleMeta.displayRound;
  const roundTitleAttr = (scheduleMeta.isAutoRound && scheduleMeta.savedRound && scheduleMeta.savedRound !== displayRound)
    ? ` title="연결 일정 기준 자동 계산 (저장값: ${escapeHtml(scheduleMeta.savedRound)})"`
    : (scheduleMeta.isAutoRound ? ' title="연결 일정 기준 자동 계산됨"' : '');
  const roundPill = displayRound
    ? `<span class="pill round"${roundTitleAttr}>${escapeHtml(displayRound)}</span>`
    : '';

  const renderedMultiBadgesHtml = typeof window.renderPostScheduleBadgesHtml === 'function'
    ? window.renderPostScheduleBadgesHtml(post)
    : '';
  const schBadgeHtml = renderedMultiBadgesHtml
    ? renderedMultiBadgesHtml
    : ((scheduleMeta.linkedSch || qDate)
      ? `<button type="button" class="schedule-link-badge" ${qDate ? `onclick="window.selectCalendarDate('${escapeHtml(qDate)}')"` : 'disabled'}>${escapeHtml(qDate || '날짜 미지정')}${scheduleMeta.linkedSch?.title ? ` · ${escapeHtml(scheduleMeta.linkedSch.title)}` : ''}</button>`
      : '<span class="pill anon">일정 미지정</span>');

  const memberCardsHtml = STUDY_MEMBERS.map(member => {
    const ansObj = answersByMember[member] || { id: '', text: '', updatedAt: '', authorId: '', files: [] };
    const fbs = fbByMember[member] || [];
    const hasAnswer = hasExistingAnswerOrFiles(ansObj);
    const isMe = member === myName;
    const canEditAnswer = canEditMemberAnswer(ansObj, member);
    const uiState = getQuestionMemberUiState(postId, member);

    const safeKey = makeQuestionDomSafeKey(postId, member, viewContext);
    const editorId = getQuestionEditorId(postId, member, viewContext);
    const noticeId = getQuestionNoticeId(postId, member, viewContext);
    const fileInpId = `qAnsFileInp_${safeKey}`;
    const fbInputId = `qFbInput_${safeKey}`;
    const fbAnonId = `qFbAnon_${safeKey}`;

    const actionButtonLabel = hasAnswer
      ? (uiState.viewOpen ? '답안 접기' : '답안 보기')
      : (uiState.editing ? '작성 접기' : '답변 작성');

    const answerViewerHtml = (hasAnswer && uiState.viewOpen && !uiState.editing) ? `
      <div style="display:flex; flex-direction:column; gap:8px; background:#fff; border:1.5px solid var(--black); padding:10px;">
        <div class="q-member-answer-text" style="border:none; background:transparent; padding:0;">${escapeHtml(ansObj.text || '(첨부/녹음 답변)')}</div>
        ${window.renderAttachedFilesHtml?.(ansObj.files || [], postId, ansObj.id || '', !canEditAnswer) || ''}
        <div class="row-actions" style="justify-content:space-between; gap:6px; border-top:1px dashed #ccc; padding-top:8px;">
          <span style="font-size:0.7rem; color:#666; font-weight:700;">${ansObj.updatedAt ? `수정: ${escapeHtml(ansObj.updatedAt)}` : ''}</span>
          <div class="row-actions" style="gap:4px;">
            <button type="button" class="btn sm cyan" style="padding:3px 8px; font-size:0.72rem;" onclick="openQuestionAnswerModal('${escapeHtml(postId)}', '${escapeHtml(member)}')">크게 보기</button>
            ${canEditAnswer ? `<button type="button" class="btn sm yellow" style="padding:3px 8px; font-size:0.72rem;" onclick="startEditingQuestionAnswer('${escapeHtml(postId)}', '${escapeHtml(member)}')">답변 수정</button>` : ''}
          </div>
        </div>
      </div>
    ` : '';

    const defaultDraftText = normalizeAnswerText(ansObj.text) || '';
    const draftToShow = uiState.draftText !== null ? String(uiState.draftText) : defaultDraftText;
    const errMsg = normalizeAnswerText(uiState.emptyErrorMsg);
    const stagedPillsHtml = (uiState.stagedFiles || []).map((it, idx) => `
      <span class="staged-file-pill" style="padding:2px 6px; font-size:0.71rem;">
        <span>${escapeHtml(it.customName)}</span>
        <button type="button" class="staged-file-remove" onclick="removeQuestionAnswerStagedFile('${escapeHtml(postId)}', '${escapeHtml(member)}', ${idx})">×</button>
      </span>
    `).join('');

    const answerEditorHtml = uiState.editing ? `
      <div data-q-editor-box="1" style="display:flex; flex-direction:column; gap:8px; background:#fff; border:2px solid var(--black); padding:10px;">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap;">
          <strong style="font-size:0.78rem;">${escapeHtml(member)} ${hasAnswer ? '답변 수정' : '답변 작성'}</strong>
          <div class="row-actions" style="gap:4px;">
            <button type="button" class="btn sm yellow" style="padding:2px 7px; font-size:0.7rem;" onclick="openOcrModal('q_answer', '${escapeHtml(postId)}', '${escapeHtml(member)}')">OCR</button>
            <button type="button" class="btn sm" style="padding:2px 7px; font-size:0.7rem;" onclick="document.getElementById('${fileInpId}').click()">+ 파일</button>
            <button type="button" class="btn sm" style="padding:2px 7px; font-size:0.7rem; background:#ffd8a8;" onclick="openVoiceRecorderModal({ targetType: 'q_answer', postId: '${escapeHtml(postId)}', memberName: '${escapeHtml(member)}' })">녹음</button>
            <input type="file" id="${fileInpId}" class="sr-file-input" multiple onchange="onQuestionAnswerFilesSelected(this, '${escapeHtml(postId)}', '${escapeHtml(member)}')">
          </div>
        </div>
        <textarea
          id="${editorId}"
          data-q-post-id="${escapeHtml(postId)}"
          data-q-member="${escapeHtml(member)}"
          rows="6"
          oninput="onQuestionAnswerEditorInput('${escapeHtml(postId)}', '${escapeHtml(member)}', this)"
          onpaste="onQuestionAnswerEditorPaste(event, '${escapeHtml(postId)}', '${escapeHtml(member)}', this)"
          placeholder="${escapeHtml(member)} 답변을 입력하세요..."
          style="width:100%; min-height:150px; font-size:0.86rem; line-height:1.55; padding:10px; resize:vertical; ${errMsg ? 'border-color:#d92d20; background:#fffafa;' : ''}"
        >${escapeHtml(draftToShow)}</textarea>
        ${stagedPillsHtml ? `<div class="staged-file-list">${stagedPillsHtml}</div>` : ''}
        ${(ansObj.files && ansObj.files.length) ? (window.renderAttachedFilesHtml?.(ansObj.files, postId, ansObj.id || '', false) || '') : ''}
        <div
          id="${noticeId}"
          data-q-notice="1"
          data-q-post-id="${escapeHtml(postId)}"
          data-q-member="${escapeHtml(member)}"
          role="alert"
          style="display:${errMsg ? 'block' : 'none'}; padding:7px 10px; background:#fff0f3; color:#b42318; border:2px solid var(--black); box-shadow:2px 2px 0 var(--black); font-size:0.77rem; font-weight:900; line-height:1.4;"
        >${escapeHtml(errMsg)}</div>
        <div class="row-actions" style="justify-content:flex-end; gap:6px;">
          <button type="button" class="btn sm" style="padding:4px 10px; font-size:0.75rem;" onclick="cancelEditingQuestionAnswer('${escapeHtml(postId)}', '${escapeHtml(member)}', ${hasAnswer})">취소</button>
          <button type="button" class="btn sm green" style="padding:4px 12px; font-size:0.75rem;" onclick="saveMemberQuestionAnswer('${escapeHtml(postId)}', '${escapeHtml(member)}', event, this)">${escapeHtml(member)} 답변 저장</button>
        </div>
      </div>
    ` : '';

    const fbListHtml = fbs.map(fb => `
      <div class="q-fb-item">
        <div style="display:flex; justify-content:space-between; font-size:0.71rem; color:#555; margin-bottom:2px;">
          <strong>${escapeHtml(fb.author)}</strong>
          <span>${escapeHtml(fb.createdAt)}</span>
        </div>
        <div>${escapeHtml(fb.text)}</div>
      </div>
    `).join('');

    return `
      <div class="q-member-card ${isMe ? 'is-me' : ''}">
        <div class="q-member-head">
          <div class="row-actions" style="gap:5px;">
            <span class="pill" style="background:${hasAnswer ? 'var(--green)' : '#ffd8a8'};">${escapeHtml(member)}</span>
            <span style="font-size:0.72rem; font-weight:800; color:#555;">${hasAnswer ? '작성완료' : '미작성'}</span>
          </div>
          <div class="row-actions" style="gap:4px;">
            <button type="button" class="btn sm ${hasAnswer ? 'cyan' : 'green'}" style="padding:3px 9px; font-size:0.73rem;" onclick="toggleQuestionAnswerView('${escapeHtml(postId)}', '${escapeHtml(member)}', ${hasAnswer})">${escapeHtml(actionButtonLabel)}</button>
          </div>
        </div>

        ${answerViewerHtml}
        ${answerEditorHtml}

        <div class="q-member-fb-box">
          <strong style="font-size:0.74rem;">익명 피드백 (${fbs.length})</strong>
          ${fbListHtml}
          <form class="q-fb-form" onsubmit="handleAddMemberQuestionFeedback(event, '${escapeHtml(postId)}', '${escapeHtml(member)}')">
            <input type="text" id="${fbInputId}" placeholder="${escapeHtml(member)} 답변에 피드백..." style="flex:1 1 120px; padding:5px 7px; font-size:0.78rem;" required>
            <label class="chk-label" style="font-size:0.72rem;"><input type="checkbox" id="${fbAnonId}" checked><span>익명</span></label>
            <button type="submit" class="btn sm" style="padding:3px 7px; font-size:0.72rem;">등록</button>
          </form>
        </div>
      </div>
    `;
  }).join('');

  const questionBannerBodyHtml = (isEditingThisPost && typeof window.buildInlinePostEditorHtml === 'function')
    ? window.buildInlinePostEditorHtml(post, viewContext)
    : `
      <span class="q-question-label">Q. ${escapeHtml(post.title || '면접 질문')}</span>
      <div class="post-body">${escapeHtml(post.content || '')}</div>
    `;

  return `
    <article class="post-card" data-post-card-id="${escapeHtml(postId)}" data-card-context="${escapeHtml(viewContext)}">
      <div class="post-top">
        <div class="row-actions" style="gap:5px;">
          <span class="pill question">질문</span>
          ${roundPill}
          ${schBadgeHtml}
          <span style="font-size:0.74rem; font-weight:700; color:#555;">작성: ${escapeHtml(post.isAnonymous ? '익명' : (post.author || post.authorId || ''))} · ${escapeHtml(post.createdAt || '')}</span>
        </div>
        ${isOwnerOrAdmin ? `
          <div class="row-actions" style="gap:4px;">
            <button type="button" class="btn sm" style="padding:2px 8px; font-size:0.72rem;" onclick="window.editPostById('${escapeHtml(postId)}')">질문/일정 수정</button>
            <button type="button" class="btn sm red" style="padding:2px 8px; font-size:0.72rem;" onclick="window.deletePostById('${escapeHtml(postId)}')">삭제</button>
          </div>
        ` : ''}
      </div>

      <div class="q-question-banner">
        ${questionBannerBodyHtml}
        ${window.renderAttachedFilesHtml?.(post.files || [], postId, '', false) || ''}
      </div>

      <div class="q-members-wrap">
        <div class="q-members-header">
          <span>4인 답변·피드백</span>
          <span style="font-size:0.73rem; color:#555;">기준일: ${escapeHtml(getTodayKstDateStr())}</span>
        </div>
        <div class="q-members-grid">${memberCardsHtml}</div>
      </div>
    </article>
  `;
}

window.buildQuestionCardHtml = buildQuestionCardHtml;

function renderQuestionsOnly() {
  const listEl = document.getElementById('questionsOnlyList');
  if (!listEl) return;

  const questions = (AppState.posts || []).filter(p => String(p?.category || '').trim() === '질문');
  const pastList = [];
  const currentList = [];
  const upcomingList = [];

  questions.forEach(q => {
    const bucket = classifyQuestionByDate(q);
    if (bucket === 'past') pastList.push(q);
    else if (bucket === 'upcoming') upcomingList.push(q);
    else currentList.push(q);
  });

  const renderSafeCards = (items) => items.map(item => {
    try {
      return buildQuestionCardHtml(item, 'questions');
    } catch (err) {
      console.warn('질문 카드 렌더링 오류:', item?.id, err);
      return `<article class="post-card"><strong>Q. ${escapeHtml(item?.title || item?.id || '질문')}</strong><div style="color:#c92a2a; font-size:0.8rem;">카드 표시 중 오류가 발생했습니다.</div></article>`;
    }
  }).join('');

  const renderGroup = (title, badgeColor, items, emptyText) => `
    <div style="display:flex; flex-direction:column; gap:10px;">
      <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; border-bottom:2px solid var(--black); padding-bottom:6px;">
        <div class="row-actions" style="gap:6px;">
          <span class="pill" style="background:${badgeColor};">${escapeHtml(title)}</span>
          <strong style="font-size:0.95rem;">${escapeHtml(title)} (${items.length}개)</strong>
        </div>
        <span style="font-size:0.73rem; font-weight:800; color:#555;">기준일: ${escapeHtml(getTodayKstDateStr())}</span>
      </div>
      ${items.length
        ? renderSafeCards(items)
        : `<div class="post-card" style="color:#666; font-weight:700;">${escapeHtml(emptyText)}</div>`}
    </div>
  `;

  listEl.innerHTML = [
    renderGroup('답할 질문', 'var(--green)', currentList, '오늘 기준 답할 질문이 없습니다.'),
    renderGroup('예정된 질문', 'var(--cyan)', upcomingList, '예정된 질문이 없습니다.'),
    renderGroup('지난 질문', '#e9ecef', pastList, '지난 질문이 없습니다.')
  ].join('');
}

async function persistMemberQuestionAnswer(postId, memberName, finalText, existingAns, newUploadedFiles = []) {
  const fullText = `[답변:${memberName}] ${finalText}`;
  const isUpdate = Boolean(existingAns && (existingAns.id || hasExistingAnswerOrFiles(existingAns)));
  const mergedFiles = [...(existingAns?.files || []), ...(newUploadedFiles || [])];

  if (isUpdate) {
    const payload = {
      postId,
      commentId: existingAns?.id || '',
      memberName,
      text: fullText,
      isAnonymous: false,
      isSecret: false,
      files: mergedFiles,
      replaceFiles: true
    };
    const res = window.ImyongHub?.updateComment
      ? await window.ImyongHub.updateComment(payload)
      : await window.callStudyApi('updateComment', payload);

    if (res && res.error) {
      throw new Error(res.error);
    }
    if (res && res.ok === false) {
      throw new Error(res.error || res.message || '답변 수정에 실패했습니다.');
    }
    if (res) {
      return res;
    }
  }

  return window.callStudyApi('addComment', {
    postId,
    text: fullText,
    isAnonymous: false,
    isSecret: false,
    files: mergedFiles
  });
}

async function saveMemberQuestionAnswer(postId, memberName, event = null, triggerEl = null) {
  if (event) {
    event.preventDefault?.();
    event.stopPropagation?.();
  }

  const fromModal = Boolean(
    triggerEl?.closest?.('#questionAnswerModal') ||
    event?.target?.closest?.('#questionAnswerModal')
  );
  const st = getQuestionMemberUiState(postId, memberName);
  const editor = findQuestionAnswerEditorElement(postId, memberName, triggerEl || event?.target || null);
  const post = (AppState.posts || []).find(p => String(p.id) === String(postId));
  const parsed = post ? parseQuestionAnswersAndFeedback(post) : { answersByMember: {} };
  const existingAns = parsed.answersByMember?.[memberName] || { id: '', text: '', files: [], authorId: '' };

  if (hasExistingAnswerOrFiles(existingAns) && !canEditMemberAnswer(existingAns, memberName)) {
    const denyMsg = '본인이 작성한 답변만 수정할 수 있습니다.';
    setQuestionMemberUiState(postId, memberName, {
      editing: false,
      viewOpen: true,
      emptyErrorMsg: denyMsg,
      draftText: null
    }, true);
    alert(denyMsg);
    return;
  }

  const stagedFiles = Array.isArray(st.stagedFiles) ? [...st.stagedFiles] : [];
  const hasFiles = (Array.isArray(existingAns.files) && existingAns.files.length > 0) || stagedFiles.length > 0;

  let text = '';
  let rawSnapshot = '';
  if (editor) {
    rawSnapshot = String(editor.value ?? '');
    st.draftText = rawSnapshot;
    text = normalizeAnswerText(rawSnapshot);
  } else {
    const draftRaw = st.draftText !== null ? String(st.draftText) : '';
    rawSnapshot = draftRaw;
    text = normalizeAnswerText(draftRaw);
    if (!text && hasExistingAnswerOrFiles(existingAns)) {
      text = normalizeAnswerText(existingAns.text) || `${memberName} 첨부/녹음 답변`;
    }
  }

  if (!text && !hasFiles) {
    const emptyMsg = `${memberName}님의 답변 내용을 입력해 주세요.`;
    setQuestionMemberUiState(postId, memberName, {
      editing: true,
      emptyErrorMsg: emptyMsg,
      draftText: rawSnapshot
    }, true);
    if (fromModal) {
      AppState.modalState.editingInModal = true;
      renderQuestionAnswerModal();
    }
    const reopenedEditor = fromModal
      ? (document.getElementById(getQuestionEditorId(postId, memberName, 'modal')) || findQuestionAnswerEditorElement(postId, memberName))
      : findQuestionAnswerEditorElement(postId, memberName);
    if (reopenedEditor) {
      reopenedEditor.value = rawSnapshot;
    }
    setQuestionAnswerEmptyError(postId, memberName, emptyMsg, reopenedEditor);
    if (reopenedEditor) {
      reopenedEditor.focus({ preventScroll: true });
      if (!fromModal) {
        const rect = reopenedEditor.getBoundingClientRect();
        if (rect.top < 56 || rect.bottom > window.innerHeight - 16) {
          reopenedEditor.scrollIntoView?.({ behavior: 'auto', block: 'nearest' });
        }
      }
    }
    return;
  }

  const finalText = text || `${memberName} 첨부/녹음 답변`;
  setQuestionAnswerEmptyError(postId, memberName, '', editor);

  const saveBtn = (triggerEl && triggerEl.tagName === 'BUTTON') ? triggerEl : null;
  if (saveBtn) saveBtn.disabled = true;

  try {
    await window.withScreenLoading(`${memberName}님 답변 저장 중...`, async () => {
      const uploadedNewFiles = stagedFiles.length && typeof window.uploadStagedItemsToMybox === 'function'
        ? await window.uploadStagedItemsToMybox(stagedFiles, '면접답변첨부', false)
        : [];

      window.updateScreenLoadingText?.(`${memberName}님 답변 저장 중...`);
      await persistMemberQuestionAnswer(postId, memberName, finalText, existingAns, uploadedNewFiles);
      setQuestionMemberUiState(postId, memberName, {
        editing: false,
        viewOpen: true,
        emptyErrorMsg: '',
        draftText: null,
        stagedFiles: []
      }, false);

      window.updateScreenLoadingText?.('목록 새로고침 중...');
      await window.refreshPostsOnly?.();
      rerenderAllPostAndQuestionViews();
      window.updateUnansweredBadge?.();
      if (String(AppState.modalState.postId) === String(postId)) {
        if (fromModal) AppState.modalState.editingInModal = false;
        renderQuestionAnswerModal();
      }
    });
  } catch (err) {
    const failMsg = err?.message || '답변 저장에 실패했습니다.';
    setQuestionMemberUiState(postId, memberName, {
      editing: true,
      emptyErrorMsg: failMsg,
      draftText: text ? finalText : rawSnapshot
    }, true);
    if (fromModal) {
      AppState.modalState.editingInModal = true;
      renderQuestionAnswerModal();
    }
    const reopenedEditor = fromModal
      ? (document.getElementById(getQuestionEditorId(postId, memberName, 'modal')) || findQuestionAnswerEditorElement(postId, memberName))
      : findQuestionAnswerEditorElement(postId, memberName);
    setQuestionAnswerEmptyError(postId, memberName, failMsg, reopenedEditor);
  } finally {
    if (saveBtn && saveBtn.isConnected) saveBtn.disabled = false;
  }
}

async function handleAddMemberQuestionFeedback(event, postId, memberName) {
  event.preventDefault();
  const formEl = event.target;
  const inp = formEl?.querySelector('input[type="text"]') || document.getElementById(`qFbInput_${makeQuestionDomSafeKey(postId, memberName)}`);
  const anonEl = formEl?.querySelector('input[type="checkbox"]') || document.getElementById(`qFbAnon_${makeQuestionDomSafeKey(postId, memberName)}`);
  const submitBtn = formEl?.querySelector('button[type="submit"]');
  const text = normalizeAnswerText(inp?.value || '');
  if (!text) return;

  const isAnonymous = anonEl ? Boolean(anonEl.checked) : true;
  if (submitBtn) submitBtn.disabled = true;

  try {
    await window.withScreenLoading('피드백 등록 중...', async () => {
      await window.callStudyApi('addComment', {
        postId,
        text: `[피드백->${memberName}] ${text}`,
        isAnonymous,
        isSecret: false,
        files: []
      });
      if (inp) inp.value = '';
      window.updateScreenLoadingText?.('목록 새로고침 중...');
      await window.refreshPostsOnly?.();
      rerenderAllPostAndQuestionViews();
      window.renderMyFeedback?.();
      if (String(AppState.modalState.postId) === String(postId)) {
        renderQuestionAnswerModal();
      }
    });
  } catch (err) {
    alert(err.message || '피드백 등록에 실패했습니다.');
  } finally {
    if (submitBtn && submitBtn.isConnected) submitBtn.disabled = false;
  }
}

window.renderQuestionsOnly = renderQuestionsOnly;
window.saveMemberQuestionAnswer = saveMemberQuestionAnswer;
window.handleAddMemberQuestionFeedback = handleAddMemberQuestionFeedback;

/* ==========================================================================
   답변 크게 보기 팝업 (모달 내 직접 답변 작성/수정 포함)
   ========================================================================== */

function openQuestionAnswerModal(postId, memberName = null) {
  const post = (AppState.posts || []).find(p => String(p.id) === String(postId));
  if (!post) return;

  const myName = String(AppState.session?.name || AppState.session?.userId || '문태양').trim();
  AppState.modalState.postId = String(postId);
  AppState.modalState.memberName = memberName || (STUDY_MEMBERS.includes(myName) ? myName : '문태양');
  AppState.modalState.editingInModal = false;

  const modal = document.getElementById('questionAnswerModal');
  if (modal) modal.style.display = 'flex';
  renderQuestionAnswerModal();
}

function closeQuestionAnswerModal() {
  const modal = document.getElementById('questionAnswerModal');
  if (modal) modal.style.display = 'none';
  AppState.modalState.postId = '';
  AppState.modalState.editingInModal = false;
}

function handleQuestionAnswerBackdropClick(event) {
  if (event.target && event.target.id === 'questionAnswerModal') {
    closeQuestionAnswerModal();
  }
}

function setQuestionModalMemberTab(memberName) {
  AppState.modalState.memberName = memberName;
  AppState.modalState.editingInModal = false;
  renderQuestionAnswerModal();
}

function setQuestionModalFontSize(sizeKey) {
  AppState.modalState.fontSize = sizeKey;
  ['md', 'lg', 'xl'].forEach(k => {
    const btn = document.getElementById(`qModalFont${k[0].toUpperCase() + k.slice(1)}Btn`);
    if (btn) btn.classList.toggle('is-active', k === sizeKey);
  });
  renderQuestionAnswerModal();
}

function toggleQuestionModalPrompt() {
  AppState.modalState.questionCollapsed = !AppState.modalState.questionCollapsed;
  renderQuestionAnswerModal();
}

function toggleQuestionModalAnswerEdit(forceState = null) {
  const postId = AppState.modalState.postId;
  const activeMember = AppState.modalState.memberName || '문태양';
  const post = (AppState.posts || []).find(p => String(p.id) === String(postId));
  if (!post) return;
  const { answersByMember } = parseQuestionAnswersAndFeedback(post);
  const ansObj = answersByMember[activeMember] || { text: '', files: [], authorId: '' };

  if (hasExistingAnswerOrFiles(ansObj) && !canEditMemberAnswer(ansObj, activeMember)) {
    alert('본인이 작성한 답변만 수정할 수 있습니다.');
    return;
  }

  const next = forceState !== null ? Boolean(forceState) : !AppState.modalState.editingInModal;
  AppState.modalState.editingInModal = next;
  if (next) {
    const st = getQuestionMemberUiState(postId, activeMember);
    if (st.draftText === null) {
      st.draftText = normalizeAnswerText(ansObj.text);
    }
  }
  renderQuestionAnswerModal();
}

async function saveMemberQuestionAnswerFromModal(triggerBtn = null) {
  const postId = AppState.modalState.postId;
  const activeMember = AppState.modalState.memberName || '문태양';
  await saveMemberQuestionAnswer(postId, activeMember, null, triggerBtn);
  const st = getQuestionMemberUiState(postId, activeMember);
  if (!st.emptyErrorMsg) {
    AppState.modalState.editingInModal = false;
    renderQuestionAnswerModal();
  }
}

window.toggleQuestionModalAnswerEdit = toggleQuestionModalAnswerEdit;
window.saveMemberQuestionAnswerFromModal = saveMemberQuestionAnswerFromModal;

function setQuestionModalSideTab(tabKey) {
  AppState.modalState.sideTab = tabKey;
  ['all', 'fb', 'memo'].forEach(k => {
    const btn = document.getElementById(`qSideTab${k[0].toUpperCase() + k.slice(1)}`);
    if (btn) btn.classList.toggle('is-active', k === tabKey);
  });
  renderQuestionModalSidePanels();
}

function getModalOwnerId() {
  const s = AppState.session || window.ImyongHub?.getSession?.() || {};
  return String(s.userId || s.name || '').trim();
}

function renderQuestionModalSidePanels() {
  const sideTab = AppState.modalState.sideTab;
  const fbPanel = document.getElementById('qModalSideFbPanel');
  const memoPanel = document.getElementById('qModalSideMemoPanel');
  const tempPanel = document.getElementById('qModalSideTempMemoPanel');

  if (fbPanel) fbPanel.style.display = (sideTab === 'all' || sideTab === 'fb') ? 'flex' : 'none';
  if (memoPanel) memoPanel.style.display = (sideTab === 'all' || sideTab === 'memo') ? 'flex' : 'none';
  if (tempPanel) tempPanel.style.display = (sideTab === 'all' || sideTab === 'memo') ? 'flex' : 'none';

  const ownerId = getModalOwnerId();

  const mList = document.getElementById('qModalMemoList');
  if (mList) {
    const ownedMemos = ownerId
      ? (AppState.memos || []).filter(m => {
          const mOwner = String(m?.ownerId || m?.userId || m?.authorId || '').trim();
          return !mOwner || mOwner === ownerId;
        })
      : [];
    mList.innerHTML = ownedMemos.slice(0, 6).map(m => `
      <div class="memo-item" style="padding:7px 9px; margin-bottom:6px;">
        <strong style="font-size:0.78rem;">${escapeHtml(m.title)}</strong>
        <div style="font-size:0.75rem; white-space:pre-line;">${escapeHtml(m.text ?? m.content ?? m.body ?? '')}</div>
      </div>
    `).join('') || '<span style="font-size:0.72rem; color:#666;">개인 메모 없음</span>';
  }

  const tList = document.getElementById('qModalTempMemoList');
  if (tList) {
    const ownedTemps = ownerId
      ? (AppState.tempMemos || []).filter(t => {
          const tOwner = String(t?.ownerId || t?.userId || t?.authorId || '').trim();
          return !tOwner || tOwner === ownerId;
        })
      : [];
    tList.innerHTML = ownedTemps.slice(0, 6).map(t => `
      <div class="temp-memo-box" style="padding:6px 8px; margin-bottom:5px;">
        <span style="font-size:0.75rem; white-space:pre-line;">${escapeHtml(t.text ?? t.content ?? '')}</span>
      </div>
    `).join('') || '<span style="font-size:0.72rem; color:#666;">임시 메모 없음</span>';
  }
}

function renderQuestionAnswerModal() {
  const post = (AppState.posts || []).find(p => String(p.id) === String(AppState.modalState.postId));
  if (!post) return;

  const activeMember = AppState.modalState.memberName || '문태양';
  const { answersByMember, fbByMember } = parseQuestionAnswersAndFeedback(post);
  const ansObj = answersByMember[activeMember] || { id: '', text: '', updatedAt: '', authorId: '', files: [] };
  const fbs = fbByMember[activeMember] || [];
  const hasAns = hasExistingAnswerOrFiles(ansObj);
  const canEdit = !hasAns || canEditMemberAnswer(ansObj, activeMember);
  const uiState = getQuestionMemberUiState(post.id, activeMember);

  const scheduleMeta = resolveQuestionScheduleMeta(post);

  const titleEl = document.getElementById('qAnsModalTitle');
  const metaEl = document.getElementById('qAnsModalMeta');
  const tabsEl = document.getElementById('qAnsModalMemberTabs');
  const qWrap = document.getElementById('qAnsModalQuestionWrap');
  const qTextEl = document.getElementById('qAnsModalQuestionText');
  const ansBodyEl = document.getElementById('qAnsModalAnswerBody');
  const filesEl = document.getElementById('qAnsModalFiles');
  const footerEl = document.getElementById('qAnsModalFooter');
  const fbCountEl = document.getElementById('qAnsModalFbCount');
  const fbListEl = document.getElementById('qAnsModalFeedbackList');
  const attachActionsEl = document.getElementById('qAnsModalAttachActions');

  if (titleEl) titleEl.textContent = `${post.title || '면접 질문'} · ${activeMember} 답변`;
  if (metaEl) {
    const entries = Array.isArray(scheduleMeta.linkedEntries) ? scheduleMeta.linkedEntries : [];
    if (entries.length > 1) {
      metaEl.textContent = entries.map(e => {
        const r = e.displayRound ? `[${e.displayRound}] ` : '';
        const d = e.displayDate || '날짜 미지정';
        return `${r}${d}`;
      }).join(' · ');
    } else {
      const roundLabel = scheduleMeta.displayRound || post.sessionRound || '';
      const dateLabel = scheduleMeta.displayDate || getEffectiveQuestionDate(post) || '일정 미지정';
      metaEl.textContent = `${roundLabel ? `${roundLabel} · ` : ''}${dateLabel}`;
    }
  }

  if (tabsEl) {
    tabsEl.innerHTML = STUDY_MEMBERS.map(m => `
      <button type="button" class="btn sm ${m === activeMember ? 'is-active' : ''}" onclick="setQuestionModalMemberTab('${escapeHtml(m)}')">${escapeHtml(m)}</button>
    `).join('');
  }

  if (qWrap) qWrap.style.display = AppState.modalState.questionCollapsed ? 'none' : 'flex';
  if (qTextEl) qTextEl.textContent = post.content || '';

  if (attachActionsEl) {
    attachActionsEl.innerHTML = canEdit ? `
      <button type="button" class="btn sm ${AppState.modalState.editingInModal ? '' : 'yellow'}" onclick="toggleQuestionModalAnswerEdit()">${AppState.modalState.editingInModal ? '편집 취소' : (hasAns ? '답변 수정' : '답변 작성')}</button>
      <button type="button" class="btn sm" style="background:#ffd8a8;" onclick="openVoiceRecorderModal({ targetType: 'q_answer', postId: '${escapeHtml(post.id)}', memberName: '${escapeHtml(activeMember)}' })">녹음</button>
    ` : '';
  }

  const sizeCls = `is-size-${AppState.modalState.fontSize || 'lg'}`;
  if (ansBodyEl) {
    if (AppState.modalState.editingInModal && canEdit) {
      const draftVal = uiState.draftText !== null ? String(uiState.draftText) : normalizeAnswerText(ansObj.text);
      const errMsg = normalizeAnswerText(uiState.emptyErrorMsg);
      ansBodyEl.className = 'q-modal-answer-large';
      ansBodyEl.style.padding = '12px';
      ansBodyEl.innerHTML = `
        <div data-q-editor-box="1" style="display:flex; flex-direction:column; gap:8px; width:100%;">
          <textarea
            id="${escapeHtml(getQuestionEditorId(post.id, activeMember, 'modal'))}"
            data-q-post-id="${escapeHtml(post.id)}"
            data-q-member="${escapeHtml(activeMember)}"
            rows="7"
            oninput="onQuestionAnswerEditorInput('${escapeHtml(post.id)}', '${escapeHtml(activeMember)}', this)"
            onpaste="onQuestionAnswerEditorPaste(event, '${escapeHtml(post.id)}', '${escapeHtml(activeMember)}', this)"
            placeholder="${escapeHtml(activeMember)} 답변을 입력하세요..."
            style="width:100%; min-height:180px; font-size:0.96rem; line-height:1.6; padding:10px; ${errMsg ? 'border-color:#d92d20; background:#fffafa;' : ''}"
          >${escapeHtml(draftVal)}</textarea>
          <div
            data-q-notice="1"
            data-q-post-id="${escapeHtml(post.id)}"
            data-q-member="${escapeHtml(activeMember)}"
            role="alert"
            style="display:${errMsg ? 'block' : 'none'}; padding:7px 10px; background:#fff0f3; color:#b42318; border:2px solid var(--black); font-size:0.8rem; font-weight:900;"
          >${escapeHtml(errMsg)}</div>
          <div class="row-actions" style="justify-content:flex-end; gap:6px;">
            <button type="button" class="btn sm" onclick="toggleQuestionModalAnswerEdit(false)">취소</button>
            <button type="button" class="btn sm green" onclick="saveMemberQuestionAnswerFromModal(this)">${escapeHtml(activeMember)} 답변 저장</button>
          </div>
        </div>
      `;
    } else {
      ansBodyEl.style.padding = '';
      ansBodyEl.className = `q-modal-answer-large ${sizeCls} ${hasAns ? '' : 'is-empty'}`;
      ansBodyEl.textContent = hasAns ? (ansObj.text || '(첨부/녹음 답변)') : `${activeMember}님의 답변이 아직 등록되지 않았습니다.`;
    }
  }

  if (filesEl) {
    filesEl.innerHTML = window.renderAttachedFilesHtml?.(ansObj.files || [], post.id, ansObj.id || '', !canEdit) || '';
  }

  if (footerEl) {
    footerEl.textContent = ansObj.updatedAt ? `수정: ${ansObj.updatedAt}` : '';
  }

  if (fbCountEl) fbCountEl.textContent = `피드백 (${fbs.length})`;
  if (fbListEl) {
    fbListEl.innerHTML = fbs.length
      ? fbs.map(fb => `
        <div class="q-fb-item">
          <div style="display:flex; justify-content:space-between; font-size:0.72rem; color:#555; margin-bottom:2px;">
            <strong>${escapeHtml(fb.author)}</strong>
            <span>${escapeHtml(fb.createdAt)}</span>
          </div>
          <div>${escapeHtml(fb.text)}</div>
        </div>
      `).join('')
      : '<div style="font-size:0.78rem; color:#666; font-weight:700;">등록된 피드백이 없습니다.</div>';
  }

  renderQuestionModalSidePanels();
}

async function handleAddQuestionFeedbackFromModal(event) {
  event.preventDefault();
  const postId = AppState.modalState.postId;
  const memberName = AppState.modalState.memberName;
  const inp = document.getElementById('qAnsModalFbInput');
  const anonEl = document.getElementById('qAnsModalFbAnon');
  const submitBtn = event.target?.querySelector?.('button[type="submit"]');
  const text = normalizeAnswerText(inp?.value || '');
  if (!postId || !memberName || !text) return;

  if (submitBtn) submitBtn.disabled = true;

  try {
    await window.withScreenLoading('피드백 등록 중...', async () => {
      await window.callStudyApi('addComment', {
        postId,
        text: `[피드백->${memberName}] ${text}`,
        isAnonymous: anonEl ? Boolean(anonEl.checked) : true,
        isSecret: false,
        files: []
      });
      if (inp) inp.value = '';
      window.updateScreenLoadingText?.('목록 새로고침 중...');
      await window.refreshPostsOnly?.();
      rerenderAllPostAndQuestionViews();
      window.renderMyFeedback?.();
      renderQuestionAnswerModal();
    });
  } catch (err) {
    alert(err.message || '피드백 등록에 실패했습니다.');
  } finally {
    if (submitBtn && submitBtn.isConnected) submitBtn.disabled = false;
  }
}

async function handleAddMemoFromModal(event) {
  event.preventDefault();
  const ownerId = getModalOwnerId();
  if (!ownerId) {
    alert('로그인 후 개인 메모를 작성해 주세요.');
    return;
  }

  const tEl = document.getElementById('qModalMemoTitle');
  const bEl = document.getElementById('qModalMemoBody');
  const title = tEl?.value.trim() || '';
  const body = bEl?.value.trim() || '';
  if (!title || !body) return;

  if (!Array.isArray(AppState.memos)) AppState.memos = [];
  AppState.memos.unshift({
    id: `memo_${Date.now()}`,
    ownerId,
    title,
    body,
    createdAt: new Date().toLocaleString('ko-KR')
  });
  if (tEl) tEl.value = '';
  if (bEl) bEl.value = '';
  window.renderMemos?.();
  renderQuestionModalSidePanels();

  if (typeof window.persistPersonalMemos === 'function') {
    try {
      await window.persistPersonalMemos();
    } catch (err) {
      alert(err.message || '개인 메모 저장에 실패했습니다.');
    }
  }
}

async function handleAddTempMemoFromModal(event) {
  event.preventDefault();
  const ownerId = getModalOwnerId();
  if (!ownerId) {
    alert('로그인 후 임시 메모를 작성해 주세요.');
    return;
  }

  const inp = document.getElementById('qModalTempMemoInput');
  const text = inp?.value.trim() || '';
  if (!text) return;

  if (!Array.isArray(AppState.tempMemos)) AppState.tempMemos = [];
  AppState.tempMemos.unshift({
    id: `tmemo_${Date.now()}`,
    ownerId,
    text,
    createdAt: new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })
  });
  if (inp) inp.value = '';
  window.renderTempMemos?.();
  renderQuestionModalSidePanels();

  if (typeof window.persistPersonalMemos === 'function') {
    try {
      await window.persistPersonalMemos();
    } catch (err) {
      console.warn('임시 메모 저장 경고:', err);
    }
  }
}

window.openQuestionAnswerModal = openQuestionAnswerModal;
window.closeQuestionAnswerModal = closeQuestionAnswerModal;
window.handleQuestionAnswerBackdropClick = handleQuestionAnswerBackdropClick;
window.setQuestionModalMemberTab = setQuestionModalMemberTab;
window.setQuestionModalFontSize = setQuestionModalFontSize;
window.toggleQuestionModalPrompt = toggleQuestionModalPrompt;
window.setQuestionModalSideTab = setQuestionModalSideTab;
window.renderQuestionModalSidePanels = renderQuestionModalSidePanels;
window.renderQuestionAnswerModal = renderQuestionAnswerModal;
window.handleAddQuestionFeedbackFromModal = handleAddQuestionFeedbackFromModal;
window.handleAddMemoFromModal = handleAddMemoFromModal;
window.handleAddTempMemoFromModal = handleAddTempMemoFromModal;

/* ==========================================================================
   내 피드백 모음 (받은 / 남긴 / @멘션)
   ========================================================================== */

function switchFeedbackTab(tabKey) {
  AppState.feedbackTab = tabKey;
  ['received', 'given', 'mentioned'].forEach(k => {
    const btn = document.getElementById(`fbTab${k[0].toUpperCase() + k.slice(1)}`);
    if (btn) btn.classList.toggle('is-active', k === tabKey);
  });
  renderMyFeedback();
}

function renderMyFeedback() {
  const listEl = document.getElementById('myFeedbackList');
  if (!listEl) return;

  const myName = String(AppState.session?.name || AppState.session?.userId || '문태양').trim();
  const myId = String(AppState.session?.userId || '').trim();
  const tab = AppState.feedbackTab;
  const items = [];

  (AppState.posts || []).forEach(post => {
    const { fbByMember } = parseQuestionAnswersAndFeedback(post);
    const titlePreview = post.title || String(post.content || '').slice(0, 28) || '게시물';

    if (tab === 'received') {
      const myFbs = fbByMember[myName] || [];
      myFbs.forEach(fb => {
        items.push({
          postId: post.id,
          label: `질문 "${titlePreview}" · ${fb.author}`,
          text: fb.text,
          createdAt: fb.createdAt
        });
      });
    }

    normalizeCommentsList(post).forEach(c => {
      if (!c || c.canView === false) return;
      const rawText = String(c.text ?? '');
      const cleanText = rawText.replace(MEMBER_FB_PREFIX_RE, '').replace(ANSWER_PREFIX_RE, '').trim();
      const isMine = (myId && c.authorId === myId) || c.author === myName;
      const mentionsMe = Boolean(myName) && rawText.includes(`@${myName}`);

      if (tab === 'given' && isMine && !ANSWER_PREFIX_RE.test(rawText)) {
        items.push({
          postId: post.id,
          label: `게시물 "${titlePreview}"`,
          text: cleanText,
          createdAt: c.createdAt || ''
        });
      } else if (tab === 'mentioned' && mentionsMe) {
        items.push({
          postId: post.id,
          label: `${c.isAnonymous ? '익명' : (c.author || '스터디원')} · "${titlePreview}"`,
          text: cleanText,
          createdAt: c.createdAt || ''
        });
      }
    });
  });

  if (!items.length) {
    listEl.innerHTML = '<div class="fb-item" style="color:#666; font-weight:700;">표시할 피드백이 없습니다.</div>';
    return;
  }

  listEl.innerHTML = items.map(it => `
    <div class="fb-item">
      <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
        <button type="button" class="schedule-link-badge" onclick="window.jumpToPost('${escapeHtml(it.postId)}')">${escapeHtml(it.label)}</button>
        <span style="font-size:0.72rem; color:#666; font-weight:700;">${escapeHtml(it.createdAt)}</span>
      </div>
      <div style="font-size:0.84rem; font-weight:700;">${escapeHtml(it.text)}</div>
    </div>
  `).join('');
}

window.switchFeedbackTab = switchFeedbackTab;
window.renderMyFeedback = renderMyFeedback;

/* ==========================================================================
   OCR 이미지 글자 인식 모달 (Tesseract.js 동적 로드)
   ========================================================================== */

function ensureTesseractLoaded() {
  return new Promise((resolve, reject) => {
    if (window.Tesseract) {
      resolve(window.Tesseract);
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
    script.onload = () => resolve(window.Tesseract);
    script.onerror = () => reject(new Error('OCR 엔진(Tesseract.js)을 불러오지 못했습니다.'));
    document.head.appendChild(script);
  });
}

function openOcrModal(target = 'post', postId = '', memberName = '') {
  AppState.ocrState.target = target;
  AppState.ocrState.targetPostId = String(postId || '');
  AppState.ocrState.targetMember = String(memberName || '');

  const labelEl = document.getElementById('ocrTargetLabel');
  if (labelEl) {
    if (target === 'comment') labelEl.textContent = '적용 대상: 댓글 입력칸';
    else if (target === 'q_answer') labelEl.textContent = `적용 대상: ${memberName || '선택 멤버'} 답변 입력칸`;
    else labelEl.textContent = '적용 대상: 스터디 피드 본문';
  }

  const modal = document.getElementById('ocrModal');
  if (modal) modal.style.display = 'flex';
}

function closeOcrModal() {
  const modal = document.getElementById('ocrModal');
  if (modal) modal.style.display = 'none';
}

function handleOcrBackdropClick(event) {
  if (event.target && event.target.id === 'ocrModal') {
    closeOcrModal();
  }
}

function onOcrImageFileSelected(inputEl) {
  const f = inputEl?.files?.[0];
  if (!f) return;
  loadImageFileForOcr(f);
  inputEl.value = '';
}

function onOcrImageDrop(event) {
  event.preventDefault();
  const f = event.dataTransfer?.files?.[0];
  if (f && f.type.startsWith('image/')) {
    loadImageFileForOcr(f);
  }
}

document.addEventListener('paste', event => {
  const modal = document.getElementById('ocrModal');
  if (!modal || modal.style.display !== 'flex') return;
  const items = Array.from(event.clipboardData?.items || []);
  const imgItem = items.find(it => it.type && it.type.startsWith('image/'));
  if (imgItem) {
    const file = imgItem.getAsFile();
    if (file) loadImageFileForOcr(file);
  }
});

function loadImageFileForOcr(file) {
  const reader = new FileReader();
  reader.onload = () => {
    const src = String(reader.result || '');
    AppState.ocrState.imageSrc = src;
    const box = document.getElementById('ocrImagePreviewBox');
    if (box) {
      box.innerHTML = `<img src="${src}" alt="OCR 대상 이미지">`;
    }
    runOcrOnImage(src);
  };
  reader.readAsDataURL(file);
}

function rerunOcrIfReady() {
  if (AppState.ocrState.imageSrc) {
    runOcrOnImage(AppState.ocrState.imageSrc);
  }
}

async function runOcrOnImage(imageSrc) {
  const statusEl = document.getElementById('ocrStatusText');
  const pctEl = document.getElementById('ocrPercentText');
  const fillEl = document.getElementById('ocrProgressBarFill');
  const ta = document.getElementById('ocrResultTextarea');
  const lang = document.getElementById('ocrLangSelect')?.value || 'kor+eng';

  if (statusEl) statusEl.textContent = 'OCR 준비 중...';
  if (pctEl) pctEl.textContent = '0%';
  if (fillEl) fillEl.style.width = '0%';

  try {
    const Tess = await ensureTesseractLoaded();
    const result = await Tess.recognize(imageSrc, lang, {
      logger: m => {
        if (m.status === 'recognizing text' && typeof m.progress === 'number') {
          const pct = Math.round(m.progress * 100);
          if (pctEl) pctEl.textContent = `${pct}%`;
          if (fillEl) fillEl.style.width = `${pct}%`;
          if (statusEl) statusEl.textContent = '글자 인식 중...';
        }
      }
    });

    const text = normalizeAnswerText(result?.data?.text || '');
    AppState.ocrState.lastText = text;
    if (ta) ta.value = text;
    if (pctEl) pctEl.textContent = '100%';
    if (fillEl) fillEl.style.width = '100%';
    if (statusEl) statusEl.textContent = text ? '인식 완료. 내용 확인 후 적용하세요.' : '인식된 글자가 없습니다.';
  } catch (err) {
    if (statusEl) statusEl.textContent = err.message || 'OCR 인식 중 오류가 발생했습니다.';
  }
}

function applyOcrText(mode = 'replace') {
  const ta = document.getElementById('ocrResultTextarea');
  const text = normalizeAnswerText(ta?.value || '');
  if (!text) {
    alert('적용할 텍스트가 없습니다.');
    return;
  }

  let targetEl = null;
  if (AppState.ocrState.target === 'comment') {
    const postKey = String(AppState.ocrState.targetPostId || '');
    const allCmtInputs = Array.from(document.querySelectorAll(`input[data-cmt-post-id="${CSS.escape(postKey)}"]`));
    targetEl = allCmtInputs.find(isElementVisibleInActiveView) || allCmtInputs[0];
  } else if (AppState.ocrState.target === 'q_answer') {
    targetEl = findQuestionAnswerEditorElement(AppState.ocrState.targetPostId, AppState.ocrState.targetMember);
  } else {
    targetEl = document.getElementById('postContent');
  }

  if (targetEl) {
    if (mode === 'append' && normalizeAnswerText(targetEl.value)) {
      targetEl.value = `${normalizeAnswerText(targetEl.value)}\n${text}`;
    } else {
      targetEl.value = text;
    }
    if (AppState.ocrState.target === 'q_answer') {
      syncEditorDraftFromDom(AppState.ocrState.targetPostId, AppState.ocrState.targetMember, targetEl);
    } else if (AppState.ocrState.target === 'comment') {
      window.onCommentInputMention?.(targetEl, AppState.ocrState.targetPostId);
    }
    targetEl.focus({ preventScroll: true });
  }
  closeOcrModal();
}

window.openOcrModal = openOcrModal;
window.closeOcrModal = closeOcrModal;
window.handleOcrBackdropClick = handleOcrBackdropClick;
window.onOcrImageFileSelected = onOcrImageFileSelected;
window.onOcrImageDrop = onOcrImageDrop;
window.rerunOcrIfReady = rerunOcrIfReady;
window.applyOcrText = applyOcrText;

/* ==========================================================================
   즉석 음성 녹음 모달
   ========================================================================== */

function openVoiceRecorderModal(opts = {}) {
  resetVoiceRecorderState();
  AppState.recState.targetType = opts.targetType || 'post';
  AppState.recState.targetPostId = String(opts.postId || '');
  AppState.recState.targetMember = String(opts.memberName || '');
  AppState.recState.slot = String(opts.slot || '');

  const labelEl = document.getElementById('recTargetLabel');
  if (labelEl) {
    if (opts.targetType === 'q_answer') {
      labelEl.textContent = `첨부 대상: ${opts.memberName} 면접 답변`;
    } else if (opts.targetType === 'comment') {
      labelEl.textContent = '첨부 대상: 댓글 첨부파일';
    } else if (opts.slot) {
      labelEl.textContent = `첨부 대상: 멤버 구분 (${opts.slot})`;
    } else if (opts.postId) {
      labelEl.textContent = '첨부 대상: 기존 게시물 추가 첨부';
    } else {
      labelEl.textContent = '첨부 대상: 새 스터디 피드';
    }
  }

  const modal = document.getElementById('voiceRecorderModal');
  if (modal) modal.style.display = 'flex';
}

function closeVoiceRecorderModal() {
  stopVoiceStreamAndTimers();
  const modal = document.getElementById('voiceRecorderModal');
  if (modal) modal.style.display = 'none';
}

function handleVoiceRecorderBackdropClick(event) {
  if (event.target && event.target.id === 'voiceRecorderModal') {
    closeVoiceRecorderModal();
  }
}

function stopVoiceStreamAndTimers() {
  if (AppState.recState.timerId) {
    clearInterval(AppState.recState.timerId);
    AppState.recState.timerId = null;
  }
  if (AppState.recState.rafId) {
    cancelAnimationFrame(AppState.recState.rafId);
    AppState.recState.rafId = null;
  }
  if (AppState.recState.audioStream) {
    AppState.recState.audioStream.getTracks().forEach(t => t.stop());
    AppState.recState.audioStream = null;
  }
  if (AppState.recState.audioCtx) {
    try { AppState.recState.audioCtx.close(); } catch (_) {}
    AppState.recState.audioCtx = null;
  }
  const meter = document.getElementById('recMeterFill');
  if (meter) meter.style.width = '0%';
}

function resetVoiceRecorderState() {
  stopVoiceStreamAndTimers();
  AppState.recState.mediaRecorder = null;
  AppState.recState.chunks = [];
  AppState.recState.elapsedSec = 0;
  AppState.recState.paused = false;
  AppState.recState.recordedBlob = null;

  const timerEl = document.getElementById('recTimerDisplay');
  const badgeEl = document.getElementById('recStateBadge');
  const resSec = document.getElementById('recResultSection');
  const startBtn = document.getElementById('recStartBtn');
  const pauseBtn = document.getElementById('recPauseBtn');
  const stopBtn = document.getElementById('recStopBtn');

  if (timerEl) timerEl.textContent = '00:00';
  if (badgeEl) badgeEl.textContent = '대기 중';
  if (resSec) resSec.style.display = 'none';
  if (startBtn) startBtn.disabled = false;
  if (pauseBtn) { pauseBtn.disabled = true; pauseBtn.textContent = '일시정지'; }
  if (stopBtn) stopBtn.disabled = true;
}

function formatSecMmSs(sec) {
  const s = Math.max(0, Math.floor(sec));
  const mm = String(Math.floor(s / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

async function startVoiceRecording() {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    AppState.recState.audioStream = stream;
    AppState.recState.chunks = [];
    AppState.recState.elapsedSec = 0;
    AppState.recState.paused = false;

    const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
      ? 'audio/webm;codecs=opus'
      : (MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : '');
    AppState.recState.recordedMime = mimeType || 'audio/webm';

    const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
    AppState.recState.mediaRecorder = recorder;

    recorder.ondataavailable = e => {
      if (e.data && e.data.size > 0) AppState.recState.chunks.push(e.data);
    };

    recorder.onstop = () => {
      stopVoiceStreamAndTimers();
      const blob = new Blob(AppState.recState.chunks, { type: AppState.recState.recordedMime });
      AppState.recState.recordedBlob = blob;

      const resSec = document.getElementById('recResultSection');
      const playerWrap = document.getElementById('recPreviewPlayerWrap');
      const nameInp = document.getElementById('recFileNameInput');
      const badgeEl = document.getElementById('recStateBadge');

      if (badgeEl) badgeEl.textContent = '녹음 완료';
      if (resSec) resSec.style.display = 'flex';
      if (playerWrap) {
        const url = URL.createObjectURL(blob);
        playerWrap.innerHTML = `<audio controls src="${url}" style="width:100%;"></audio>`;
      }
      if (nameInp) {
        const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
        nameInp.value = `스터디_녹음_${stamp}.webm`;
      }
    };

    recorder.start(250);

    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      const ctx = new AudioCtx();
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      src.connect(analyser);
      AppState.recState.audioCtx = ctx;
      AppState.recState.analyser = analyser;
      const dataArr = new Uint8Array(analyser.frequencyBinCount);

      const tickMeter = () => {
        if (!AppState.recState.analyser || AppState.recState.paused) return;
        analyser.getByteFrequencyData(dataArr);
        const avg = dataArr.reduce((a, b) => a + b, 0) / dataArr.length;
        const pct = Math.min(100, Math.round((avg / 140) * 100));
        const meter = document.getElementById('recMeterFill');
        if (meter) meter.style.width = `${pct}%`;
        AppState.recState.rafId = requestAnimationFrame(tickMeter);
      };
      AppState.recState.rafId = requestAnimationFrame(tickMeter);
    } catch (_) {}

    AppState.recState.timerId = setInterval(() => {
      if (!AppState.recState.paused) {
        AppState.recState.elapsedSec += 1;
        const el = document.getElementById('recTimerDisplay');
        if (el) el.textContent = formatSecMmSs(AppState.recState.elapsedSec);
      }
    }, 1000);

    const startBtn = document.getElementById('recStartBtn');
    const pauseBtn = document.getElementById('recPauseBtn');
    const stopBtn = document.getElementById('recStopBtn');
    const badgeEl = document.getElementById('recStateBadge');
    if (startBtn) startBtn.disabled = true;
    if (pauseBtn) pauseBtn.disabled = false;
    if (stopBtn) stopBtn.disabled = false;
    if (badgeEl) badgeEl.textContent = '녹음 중...';
  } catch (err) {
    alert('마이크 권한을 허용해 주세요: ' + (err.message || err));
  }
}

function togglePauseVoiceRecording() {
  const rec = AppState.recState.mediaRecorder;
  const pauseBtn = document.getElementById('recPauseBtn');
  const badgeEl = document.getElementById('recStateBadge');
  if (!rec) return;

  if (!AppState.recState.paused && rec.state === 'recording') {
    rec.pause();
    AppState.recState.paused = true;
    if (pauseBtn) pauseBtn.textContent = '재개';
    if (badgeEl) badgeEl.textContent = '일시정지됨';
  } else if (AppState.recState.paused && rec.state === 'paused') {
    rec.resume();
    AppState.recState.paused = false;
    if (pauseBtn) pauseBtn.textContent = '일시정지';
    if (badgeEl) badgeEl.textContent = '녹음 중...';
  }
}

function stopVoiceRecording() {
  const rec = AppState.recState.mediaRecorder;
  if (rec && (rec.state === 'recording' || rec.state === 'paused')) {
    rec.stop();
  }
  const startBtn = document.getElementById('recStartBtn');
  const pauseBtn = document.getElementById('recPauseBtn');
  const stopBtn = document.getElementById('recStopBtn');
  if (startBtn) startBtn.disabled = false;
  if (pauseBtn) pauseBtn.disabled = true;
  if (stopBtn) stopBtn.disabled = true;
}

async function confirmAttachVoiceRecording() {
  const blob = AppState.recState.recordedBlob;
  if (!blob) return;

  let fileName = document.getElementById('recFileNameInput')?.value.trim() || 'voice_recording.webm';
  if (!/\.(webm|mp3|wav|m4a|ogg)$/i.test(fileName)) {
    fileName += '.webm';
  }

  const fileObj = new File([blob], fileName, { type: blob.type || 'audio/webm' });
  const { targetType, targetPostId, targetMember, slot } = AppState.recState;

  try {
    await window.withScreenLoading('녹음 파일 첨부 중...', async () => {
      if (targetType === 'post' && !targetPostId) {
        if (slot) {
          if (!AppState.memberSplitFiles[slot]) AppState.memberSplitFiles[slot] = [];
          AppState.memberSplitFiles[slot].push({ file: fileObj, customName: fileName, slot });
          window.renderMemberSplitSlots?.();
        } else {
          AppState.stagedPostFiles.push({ file: fileObj, customName: fileName, slot: '' });
          window.renderStagedPostFiles?.();
        }
        closeVoiceRecorderModal();
        return;
      }

      if (targetType === 'post' && targetPostId) {
        const uploaded = await window.uploadStagedItemsToMybox?.([{ file: fileObj, customName: fileName, slot: slot || '' }], '음성녹음', false) || [];
        const post = (AppState.posts || []).find(p => String(p.id) === String(targetPostId));
        const merged = [...(Array.isArray(post?.files) ? post.files : []), ...uploaded];
        window.updateScreenLoadingText?.('첨부 목록 저장 중...');
        await window.callStudyApi('updatePostFiles', { postId: targetPostId, commentId: '', files: merged });
        window.updateScreenLoadingText?.('목록 새로고침 중...');
        await window.refreshPostsOnly?.();
        rerenderAllPostAndQuestionViews();
        closeVoiceRecorderModal();
        return;
      }

      if (targetType === 'comment' && targetPostId) {
        if (!AppState.commentStagedFiles[targetPostId]) AppState.commentStagedFiles[targetPostId] = [];
        AppState.commentStagedFiles[targetPostId].push({ file: fileObj, customName: fileName });
        window.renderCommentStagedChip?.(targetPostId);
        closeVoiceRecorderModal();
        return;
      }

      if (targetType === 'q_answer' && targetPostId && targetMember) {
        const post = (AppState.posts || []).find(p => String(p.id) === String(targetPostId));
        const parsed = post ? parseQuestionAnswersAndFeedback(post) : { answersByMember: {} };
        const existingAns = parsed.answersByMember?.[targetMember] || { id: '', text: '', files: [], authorId: '' };

        if (hasExistingAnswerOrFiles(existingAns) && !canEditMemberAnswer(existingAns, targetMember)) {
          alert('본인이 작성한 답변에만 음성 녹음을 첨부할 수 있습니다.');
          return;
        }

        const uploaded = await window.uploadStagedItemsToMybox?.([{ file: fileObj, customName: fileName, slot: targetMember }], '면접답변녹음', false) || [];
        const st = getQuestionMemberUiState(targetPostId, targetMember);
        const editor = findQuestionAnswerEditorElement(targetPostId, targetMember);

        const editorVal = editor ? normalizeAnswerText(editor.value || '') : '';
        const draftVal = st.draftText !== null ? normalizeAnswerText(st.draftText) : '';
        const existingVal = normalizeAnswerText(existingAns.text || '');
        const currentText = editorVal || draftVal || existingVal || `${targetMember} 음성 답변 첨부`;

        window.updateScreenLoadingText?.(`${targetMember}님 음성 답변 저장 중...`);
        await persistMemberQuestionAnswer(targetPostId, targetMember, currentText, existingAns, uploaded);
        setQuestionMemberUiState(targetPostId, targetMember, {
          editing: false,
          viewOpen: true,
          emptyErrorMsg: '',
          draftText: null,
          stagedFiles: []
        }, false);

        window.updateScreenLoadingText?.('목록 새로고침 중...');
        await window.refreshPostsOnly?.();
        rerenderAllPostAndQuestionViews();
        window.updateUnansweredBadge?.();
        if (String(AppState.modalState.postId) === String(targetPostId)) {
          renderQuestionAnswerModal();
        }
        closeVoiceRecorderModal();
      }
    });
  } catch (err) {
    alert(err.message || '녹음 파일 첨부에 실패했습니다.');
  }
}

window.openVoiceRecorderModal = openVoiceRecorderModal;
window.closeVoiceRecorderModal = closeVoiceRecorderModal;
window.handleVoiceRecorderBackdropClick = handleVoiceRecorderBackdropClick;
window.resetVoiceRecorderState = resetVoiceRecorderState;
window.startVoiceRecording = startVoiceRecording;
window.togglePauseVoiceRecording = togglePauseVoiceRecording;
window.stopVoiceRecording = stopVoiceRecording;
window.confirmAttachVoiceRecording = confirmAttachVoiceRecording;

/* ==========================================================================
   타이머 & 스톱워치 & 큰 화면 모달
   ========================================================================== */

if (!AppState.clockState) {
  AppState.clockState = {
    mode: 'timer',
    timerSec: 600,
    defaultTimerSec: 600,
    stopwatchSec: 0,
    running: false,
    timerId: null
  };
}

function formatClockTime(totalSec) {
  const s = Math.max(0, Math.floor(Number(totalSec) || 0));
  if (s >= 3600) {
    const hh = String(Math.floor(s / 3600)).padStart(2, '0');
    const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
    const ss = String(s % 60).padStart(2, '0');
    return `${hh}:${mm}:${ss}`;
  }
  return formatSecMmSs(s);
}

function renderClockDisplay() {
  const cs = AppState.clockState;
  const sec = cs.mode === 'timer'
    ? (cs.timerSec ?? cs.remainingSec ?? 0)
    : (cs.stopwatchSec ?? cs.elapsedSec ?? 0);
  const formatted = formatClockTime(sec);
  const isTimer = cs.mode === 'timer';
  const isWarning = isTimer && sec > 0 && sec <= 30;
  const isFinished = isTimer && sec === 0;

  ['clockDisplay', 'studyClockDisplay', 'clockBigDisplay'].forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    el.textContent = formatted;
    el.classList.toggle('is-warning', isWarning);
    el.classList.toggle('is-finished', isFinished);
  });

  const modeLabel = isTimer ? '타이머' : '스톱워치';
  const stateLabel = cs.running
    ? `${modeLabel} 작동 중`
    : (isFinished ? '시간 종료' : `${modeLabel} 대기`);

  ['clockModeLabel', 'clockBigModeLabel'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.textContent = stateLabel;
  });

  ['clockStartPauseBtn', 'clockBigStartPauseBtn'].forEach(id => {
    const btn = document.getElementById(id);
    if (btn) btn.textContent = cs.running ? '일시정지' : '시작';
  });

  const startBtn = document.getElementById('clockStartBtn');
  const pauseBtn = document.getElementById('clockPauseBtn');
  if (startBtn) startBtn.disabled = Boolean(cs.running);
  if (pauseBtn) pauseBtn.disabled = !cs.running;
}

function playClockFinishBeep() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    [0, 0.22, 0.44].forEach(offset => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = 880;
      gain.gain.setValueAtTime(0.14, ctx.currentTime + offset);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + offset + 0.16);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + offset);
      osc.stop(ctx.currentTime + offset + 0.17);
    });
    setTimeout(() => {
      try { ctx.close(); } catch (_) {}
    }, 900);
  } catch (_) {}
}

function pauseClock() {
  const cs = AppState.clockState;
  if (cs.timerId) {
    clearInterval(cs.timerId);
    cs.timerId = null;
  }
  cs.running = false;
  renderClockDisplay();
}

function startClock() {
  const cs = AppState.clockState;
  if (cs.running) return;

  if (cs.mode === 'timer' && (cs.timerSec ?? 0) <= 0) {
    cs.timerSec = cs.defaultTimerSec || 600;
  }

  cs.running = true;
  renderClockDisplay();

  cs.timerId = setInterval(() => {
    if (cs.mode === 'timer') {
      if ((cs.timerSec ?? 0) > 0) {
        cs.timerSec -= 1;
        renderClockDisplay();
      }
      if ((cs.timerSec ?? 0) <= 0) {
        cs.timerSec = 0;
        pauseClock();
        playClockFinishBeep();
      }
    } else {
      cs.stopwatchSec = (cs.stopwatchSec ?? 0) + 1;
      renderClockDisplay();
    }
  }, 1000);
}

function toggleClock() {
  if (AppState.clockState.running) {
    pauseClock();
  } else {
    startClock();
  }
}

function resetClock() {
  pauseClock();
  const cs = AppState.clockState;
  if (cs.mode === 'timer') {
    cs.timerSec = cs.defaultTimerSec || 600;
  } else {
    cs.stopwatchSec = 0;
  }
  renderClockDisplay();
}

function setClockMode(mode) {
  if (mode !== 'timer' && mode !== 'stopwatch') return;
  pauseClock();
  AppState.clockState.mode = mode;

  document.getElementById('clockTabTimer')?.classList.toggle('is-active', mode === 'timer');
  document.getElementById('clockTabStopwatch')?.classList.toggle('is-active', mode === 'stopwatch');

  const presetWrap = document.getElementById('clockTimerPresetWrap');
  if (presetWrap) {
    presetWrap.style.display = mode === 'timer' ? 'flex' : 'none';
  }
  renderClockDisplay();
}

function setTimerMinutes(minutes) {
  const sec = Math.max(0, Math.round(Number(minutes) * 60));
  pauseClock();
  AppState.clockState.mode = 'timer';
  AppState.clockState.defaultTimerSec = sec || 600;
  AppState.clockState.timerSec = sec;
  setClockMode('timer');
}

function addTimerSeconds(deltaSec) {
  const cs = AppState.clockState;
  if (cs.mode !== 'timer') setClockMode('timer');
  const next = Math.max(0, (cs.timerSec ?? 0) + Number(deltaSec || 0));
  cs.timerSec = next;
  if (!cs.running) {
    cs.defaultTimerSec = next || cs.defaultTimerSec || 600;
  }
  renderClockDisplay();
}

function applyCustomTimerInput() {
  const minInp = document.getElementById('clockCustomMinInput');
  const secInp = document.getElementById('clockCustomSecInput');
  const mins = Math.max(0, parseInt(minInp?.value || '0', 10) || 0);
  const secs = Math.max(0, parseInt(secInp?.value || '0', 10) || 0);
  const total = mins * 60 + secs;
  if (total <= 0) return;

  pauseClock();
  AppState.clockState.defaultTimerSec = total;
  AppState.clockState.timerSec = total;
  setClockMode('timer');
}

function openClockBigModal() {
  const modal = document.getElementById('clockBigModal');
  if (modal) modal.style.display = 'flex';
  renderClockDisplay();
}

function closeClockBigModal() {
  const modal = document.getElementById('clockBigModal');
  if (modal) modal.style.display = 'none';
}

function handleClockBigBackdropClick(event) {
  if (event.target && event.target.id === 'clockBigModal') {
    closeClockBigModal();
  }
}

document.addEventListener('keydown', event => {
  if (event.key === 'Escape') {
    const clockModal = document.getElementById('clockBigModal');
    if (clockModal && clockModal.style.display === 'flex') {
      closeClockBigModal();
    }
  }
});

window.renderClockDisplay = renderClockDisplay;
window.startClock = startClock;
window.pauseClock = pauseClock;
window.toggleClock = toggleClock;
window.resetClock = resetClock;
window.setClockMode = setClockMode;
window.setTimerMinutes = setTimerMinutes;
window.addTimerSeconds = addTimerSeconds;
window.applyCustomTimerInput = applyCustomTimerInput;
window.openClockBigModal = openClockBigModal;
window.closeClockBigModal = closeClockBigModal;
window.handleClockBigBackdropClick = handleClockBigBackdropClick;
