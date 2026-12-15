/* ==========================================================================
   study-app-questions-media.js
- 현재 날짜 기준 질문 분류 (지난 질문 / 답할 질문 / 예정된 질문)
- 4인 답변 작성/수정/첨부/녹음, 개별 익명 피드백, 답변 크게 보기 모달
- 미답변 질문 알림 배지 및 팝오버
- OCR 이미지 글자 인식 모달, 즉석 음성 녹음 모달, 타이머/스톱워치
   ========================================================================== */

const ANSWER_PREFIX_RE = /^(?:\[답변:([^\]]+)\]\s*|\[\[Q_ANS::([^\]]+)\]\]\s*)/;
const MEMBER_FB_PREFIX_RE = /^(?:\[피드백->([^\]]+)\]\s*|\[\[Q_FB::([^\]]+)\]\]\s*)/;

if (!window.__questionCardUiState) {
  window.__questionCardUiState = {};
}

function ensureSavingOverlayStyles() {
  if (document.getElementById('qSavingOverlayStyle')) return;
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
      background: rgba(255, 255, 255, 0.35);
      backdrop-filter: blur(4px);
      -webkit-backdrop-filter: blur(4px);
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

function setSaveScreenBlurLoading(isLoading, labelText = '답변 저장 중...') {
  ensureSavingOverlayStyles();
  let overlay = document.getElementById('qSaveLoadingOverlay');
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.id = 'qSaveLoadingOverlay';
    overlay.setAttribute('role', 'status');
    overlay.setAttribute('aria-live', 'polite');
    overlay.innerHTML = `
      <div class="q-save-spinner-box">
        <div class="q-save-spinner"></div>
        <span id="qSaveLoadingText">${escapeHtml(labelText)}</span>
      </div>
    `;
    document.body.appendChild(overlay);
  }
  const textEl = document.getElementById('qSaveLoadingText');
  if (textEl) textEl.textContent = labelText;
  overlay.classList.toggle('is-active', Boolean(isLoading));
}

function makeQuestionDomSafeKey(postId, memberName) {
  return encodeURIComponent(`${String(postId ?? '')}__${String(memberName ?? '')}`).replace(/%/g, '_');
}

function getQuestionEditorId(postId, memberName) {
  return `qAnsEditor_${makeQuestionDomSafeKey(postId, memberName)}`;
}

window.getQuestionEditorId = getQuestionEditorId;

function getQuestionNoticeId(postId, memberName) {
  return `qAnsNotice_${makeQuestionDomSafeKey(postId, memberName)}`;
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
  return { userId, name };
}

function canEditMemberAnswer(ansObj, memberName) {
  const { userId, name } = getCurrentUserIdentity();
  const authorId = String(ansObj?.authorId || '').trim();
  const targetMember = String(memberName || '').trim();

  if (authorId && userId) {
    return authorId === userId;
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
      draftText: null
    };
  }
  return window.__questionCardUiState[key];
}

function setQuestionMemberUiState(postId, memberName, patch, shouldRender = true) {
  const cur = getQuestionMemberUiState(postId, memberName);
  Object.assign(cur, patch);
  if (shouldRender) {
    renderQuestionsOnly();
    window.renderFeed?.();
    window.renderFeedOnly?.();
  }
}

function findQuestionAnswerEditorElement(postId, memberName) {
  const directEl = document.getElementById(getQuestionEditorId(postId, memberName));
  if (directEl) return directEl;

  const byAttr = document.querySelector(
    `textarea[data-q-post-id="${CSS.escape(String(postId))}"][data-q-member="${CSS.escape(String(memberName))}"]`
  );
  if (byAttr) return byAttr;

  const cardEl = document.querySelector(`[data-post-card-id="${CSS.escape(String(postId))}"]`);
  if (cardEl) {
    const textareas = Array.from(cardEl.querySelectorAll('textarea'));
    if (textareas.length === 1) return textareas[0];
    const matched = textareas.find(ta =>
      String(ta.dataset?.qMember || '') === String(memberName) ||
      String(ta.placeholder || '').includes(String(memberName))
    );
    if (matched) return matched;
  }

  return null;
}

function setQuestionAnswerEmptyError(postId, memberName, message = '') {
  const cleanMsg = String(message || '').trim();
  const st = getQuestionMemberUiState(postId, memberName);
  st.emptyErrorMsg = cleanMsg;

  const noticeEl = document.getElementById(getQuestionNoticeId(postId, memberName));
  const editorEl = findQuestionAnswerEditorElement(postId, memberName);

  if (noticeEl) {
    if (cleanMsg) {
      noticeEl.textContent = cleanMsg;
      noticeEl.style.display = 'block';
    } else {
      noticeEl.textContent = '';
      noticeEl.style.display = 'none';
    }
  }

  if (editorEl) {
    if (cleanMsg) {
      editorEl.style.borderColor = '#d92d20';
      editorEl.style.background = '#fffafa';
    } else {
      editorEl.style.borderColor = '';
      editorEl.style.background = '';
    }
  }
}

function syncEditorDraftFromDom(postId, memberName, editorEl = null) {
  const el = editorEl || findQuestionAnswerEditorElement(postId, memberName);
  if (!el) return '';
  const currentVal = String(el.value ?? '');
  const st = getQuestionMemberUiState(postId, memberName);
  st.draftText = currentVal;
  if (normalizeAnswerText(currentVal).length > 0) {
    setQuestionAnswerEmptyError(postId, memberName, '');
  }
  return currentVal;
}

function onQuestionAnswerEditorInput(postId, memberName) {
  const editorEl = findQuestionAnswerEditorElement(postId, memberName);
  syncEditorDraftFromDom(postId, memberName, editorEl);
}

function onQuestionAnswerEditorPaste(event, postId, memberName) {
  const pasted = event?.clipboardData?.getData?.('text/plain') ?? '';
  const editorEl = findQuestionAnswerEditorElement(postId, memberName);

  if (normalizeAnswerText(pasted).length > 0) {
    setQuestionAnswerEmptyError(postId, memberName, '');
  }

  setTimeout(() => {
    const afterVal = syncEditorDraftFromDom(postId, memberName, editorEl);
    if (!normalizeAnswerText(afterVal) && normalizeAnswerText(pasted) && editorEl) {
      editorEl.value = pasted;
      syncEditorDraftFromDom(postId, memberName, editorEl);
    }
  }, 0);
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

  const seedText = normalizeAnswerText(ansObj.text) || (Array.isArray(ansObj.files) && ansObj.files.length > 0 ? `${memberName} 첨부/녹음 답변` : '');

  setQuestionMemberUiState(postId, memberName, {
    viewOpen: true,
    editing: true,
    emptyErrorMsg: '',
    draftText: seedText
  });
}

function cancelEditingQuestionAnswer(postId, memberName, hasAnswer) {
  setQuestionMemberUiState(postId, memberName, {
    editing: false,
    viewOpen: Boolean(hasAnswer),
    emptyErrorMsg: '',
    draftText: null
  });
}

window.toggleQuestionAnswerView = toggleQuestionAnswerView;
window.startEditingQuestionAnswer = startEditingQuestionAnswer;
window.cancelEditingQuestionAnswer = cancelEditingQuestionAnswer;
window.onQuestionAnswerEditorInput = onQuestionAnswerEditorInput;
window.onQuestionAnswerEditorPaste = onQuestionAnswerEditorPaste;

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
        const nextFiles = Array.isArray(c.files) && c.files.length > 0 ? c.files : prev.files;
        answersByMember[targetMember] = {
          id: c.id || prev.id || '',
          text: canView ? (cleaned || prev.text) : (rawText || prev.text),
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

function getEffectiveQuestionDate(post) {
  const directDate = String(post?.scheduleDate || '').trim().slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(directDate)) {
    return directDate;
  }

  const schedules = Array.isArray(AppState.schedules) ? AppState.schedules : [];
  if (post?.scheduleId) {
    const sch = schedules.find(s => String(s.id) === String(post.scheduleId));
    const schDate = String(sch?.date || '').trim().slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(schDate)) {
      return schDate;
    }
  }

  const postIdStr = String(post?.id || '').trim();
  if (postIdStr) {
    const linkedSch = schedules.find(s =>
      Array.isArray(s.linkedQuestionIds) && s.linkedQuestionIds.map(String).includes(postIdStr)
    );
    const linkedDate = String(linkedSch?.date || '').trim().slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(linkedDate)) {
      return linkedDate;
    }
  }

  return '';
}

function classifyQuestionByDate(post) {
  const today = getTodayKstDateStr();
  const qDate = getEffectiveQuestionDate(post);

  if (!qDate) {
    return 'current';
  }
  const cmp = compareIsoDate(qDate, today);
  if (cmp < 0) return 'past';
  return 'current';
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
    listEl.innerHTML = '<div style="font-size:0.78rem; font-weight:800; color:#555; padding:8px;">미답변 질문이 없습니다. 🎉</div>';
    return;
  }
  listEl.innerHTML = items.map(q => {
    const qDate = getEffectiveQuestionDate(q);
    const titlePreview = q.title || String(q.content || '').slice(0, 40) || '제목 없는 질문';
    return `
      <button type="button" class="unanswered-item-btn" onclick="closeUnansweredPopover(); window.jumpToPost('${escapeHtml(q.id)}', 'questions')">
        <span style="font-size:0.82rem; font-weight:900;">Q. ${escapeHtml(titlePreview)}</span>
        <span style="font-size:0.71rem; font-weight:700; color:#555;">${qDate ? `일정일: ${escapeHtml(qDate)}` : '일정 미지정'} · ${escapeHtml(q.createdAt || '')}</span>
      </button>
    `;
  }).join('');
}

document.addEventListener('click', () => closeUnansweredPopover());

window.toggleUnansweredPopover = toggleUnansweredPopover;
window.closeUnansweredPopover = closeUnansweredPopover;
window.setUnansweredPopoverMode = setUnansweredPopoverMode;
window.updateUnansweredBadge = updateUnansweredBadge;

/* ==========================================================================
   질문 카드 렌더링 (답변 작성 / 답안 보기 / 답변 수정 분리)
   ========================================================================== */

function buildQuestionCardHtml(post) {
  const postId = String(post?.id ?? '');
  const { answersByMember, fbByMember } = parseQuestionAnswersAndFeedback(post);
  const myName = String(AppState.session?.name || AppState.session?.userId || '문태양').trim();
  const isOwnerOrAdmin = AppState.session?.role === 'admin' || (AppState.session?.userId && post.authorId === AppState.session.userId);
  const qDate = getEffectiveQuestionDate(post);

  const memberCardsHtml = STUDY_MEMBERS.map(member => {
    const ansObj = answersByMember[member] || { id: '', text: '', updatedAt: '', authorId: '', files: [] };
    const fbs = fbByMember[member] || [];
    const hasAnswer = hasExistingAnswerOrFiles(ansObj);
    const isMe = member === myName;
    const canEditAnswer = canEditMemberAnswer(ansObj, member);
    const uiState = getQuestionMemberUiState(postId, member);

    const editorId = getQuestionEditorId(postId, member);
    const noticeId = getQuestionNoticeId(postId, member);
    const fbInputId = `qFbInput_${makeQuestionDomSafeKey(postId, member)}`;
    const fbAnonId = `qFbAnon_${makeQuestionDomSafeKey(postId, member)}`;

    const actionButtonLabel = hasAnswer
      ? (uiState.viewOpen ? '답안 접기' : '답안 보기')
      : (uiState.editing ? '작성 접기' : '답변 작성');

    const answerViewerHtml = (hasAnswer && uiState.viewOpen && !uiState.editing) ? `
      <div style="display:flex; flex-direction:column; gap:8px; background:#fff; border:1.5px solid var(--black); padding:10px;">
        <div class="q-member-answer-text" style="border:none; background:transparent; padding:0;">${escapeHtml(ansObj.text || '(첨부/녹음 답변)')}</div>
        ${window.renderAttachedFilesHtml?.(ansObj.files || [], postId, '', true) || ''}
        <div class="row-actions" style="justify-content:space-between; gap:6px; border-top:1px dashed #ccc; padding-top:8px;">
          <span style="font-size:0.7rem; color:#666; font-weight:700;">${ansObj.updatedAt ? `수정일: ${escapeHtml(ansObj.updatedAt)}` : ''}</span>
          <div class="row-actions" style="gap:4px;">
            <button type="button" class="btn sm cyan" style="padding:3px 8px; font-size:0.72rem;" onclick="openQuestionAnswerModal('${escapeHtml(postId)}', '${escapeHtml(member)}')">크게 보기</button>
            ${canEditAnswer ? `<button type="button" class="btn sm yellow" style="padding:3px 8px; font-size:0.72rem;" onclick="startEditingQuestionAnswer('${escapeHtml(postId)}', '${escapeHtml(member)}')">답변 수정</button>` : ''}
          </div>
        </div>
      </div>
    ` : '';

    const defaultDraftText = normalizeAnswerText(ansObj.text) || (Array.isArray(ansObj.files) && ansObj.files.length > 0 ? `${member} 첨부/녹음 답변` : '');
    const draftToShow = uiState.draftText !== null ? String(uiState.draftText) : defaultDraftText;
    const errMsg = normalizeAnswerText(uiState.emptyErrorMsg);

    const answerEditorHtml = uiState.editing ? `
      <div style="display:flex; flex-direction:column; gap:8px; background:#fff; border:2px solid var(--black); padding:10px;">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap;">
          <strong style="font-size:0.78rem;">${escapeHtml(member)} ${hasAnswer ? '답변 수정' : '답변 작성'}</strong>
          <button type="button" class="btn sm" style="padding:2px 8px; font-size:0.7rem; background:#ffd8a8;" onclick="openVoiceRecorderModal({ targetType: 'q_answer', postId: '${escapeHtml(postId)}', memberName: '${escapeHtml(member)}' })">🎙️ 녹음</button>
        </div>
        <textarea
          id="${editorId}"
          data-q-post-id="${escapeHtml(postId)}"
          data-q-member="${escapeHtml(member)}"
          rows="6"
          oninput="onQuestionAnswerEditorInput('${escapeHtml(postId)}', '${escapeHtml(member)}')"
          onpaste="onQuestionAnswerEditorPaste(event, '${escapeHtml(postId)}', '${escapeHtml(member)}')"
          placeholder="${escapeHtml(member)} 답변을 입력하세요..."
          style="width:100%; min-height:150px; font-size:0.86rem; line-height:1.55; padding:10px; resize:vertical; ${errMsg ? 'border-color:#d92d20; background:#fffafa;' : ''}"
        >${escapeHtml(draftToShow)}</textarea>
        <div
          id="${noticeId}"
          role="alert"
          style="display:${errMsg ? 'block' : 'none'}; padding:7px 10px; background:#fff0f3; color:#b42318; border:2px solid var(--black); box-shadow:2px 2px 0 var(--black); font-size:0.77rem; font-weight:900; line-height:1.4;"
        >${escapeHtml(errMsg)}</div>
        <div class="row-actions" style="justify-content:flex-end; gap:6px;">
          <button type="button" class="btn sm" style="padding:4px 10px; font-size:0.75rem;" onclick="cancelEditingQuestionAnswer('${escapeHtml(postId)}', '${escapeHtml(member)}', ${hasAnswer})">취소</button>
          <button type="button" class="btn sm green" style="padding:4px 12px; font-size:0.75rem;" onclick="saveMemberQuestionAnswer('${escapeHtml(postId)}', '${escapeHtml(member)}', event)">${escapeHtml(member)} 답변 저장</button>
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

  return `
    <article class="post-card" data-post-card-id="${escapeHtml(postId)}">
      <div class="post-top">
        <div class="row-actions" style="gap:5px;">
          <span class="pill question">질문</span>
          ${post.sessionRound ? `<span class="pill round">${escapeHtml(post.sessionRound)}</span>` : ''}
          ${qDate ? `<button type="button" class="schedule-link-badge" onclick="window.selectCalendarDate('${escapeHtml(qDate)}')">📅 ${escapeHtml(qDate)}</button>` : '<span class="pill anon">일정 미지정</span>'}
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
        <span class="q-question-label">Q. ${escapeHtml(post.title || '면접 질문')}</span>
        <div class="post-body">${escapeHtml(post.content || '')}</div>
        ${window.renderAttachedFilesHtml?.(post.files || [], postId, '', false) || ''}
      </div>

      <div class="q-members-wrap">
        <div class="q-members-header">
          <span>스터디원 4인 답변 및 개별 피드백</span>
          <span style="font-size:0.73rem; color:#555;">현재 기준일: ${escapeHtml(getTodayKstDateStr())}</span>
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
      return buildQuestionCardHtml(item);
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

async function persistMemberQuestionAnswer(postId, memberName, finalText, existingAns, files = []) {
  const fullText = `[답변:${memberName}] ${finalText}`;
  const isUpdate = Boolean(existingAns && (existingAns.id || hasExistingAnswerOrFiles(existingAns)));
  const mergedFiles = files.length ? files : (existingAns?.files || []);

  if (isUpdate) {
    const res = window.ImyongHub?.updateComment
      ? await window.ImyongHub.updateComment({
          postId,
          commentId: existingAns?.id || '',
          memberName,
          text: fullText,
          isAnonymous: false,
          isSecret: false,
          files: mergedFiles
        })
      : await window.callStudyApi('updateComment', {
          postId,
          commentId: existingAns?.id || '',
          memberName,
          text: fullText,
          isAnonymous: false,
          isSecret: false,
          files: mergedFiles
        });

    if (res && res.ok) {
      return res;
    }
    if (res && res.error) {
      throw new Error(res.error);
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

async function saveMemberQuestionAnswer(postId, memberName, event = null) {
  if (event) {
    event.preventDefault?.();
    event.stopPropagation?.();
  }

  const st = getQuestionMemberUiState(postId, memberName);
  const editor = findQuestionAnswerEditorElement(postId, memberName);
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

  const hasFiles = Array.isArray(existingAns.files) && existingAns.files.length > 0;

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
    const reopenedEditor = findQuestionAnswerEditorElement(postId, memberName);
    if (reopenedEditor) {
      reopenedEditor.value = rawSnapshot;
    }
    setQuestionAnswerEmptyError(postId, memberName, emptyMsg);
    reopenedEditor?.focus();
    reopenedEditor?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
    return;
  }

  const finalText = text || `${memberName} 첨부/녹음 답변`;
  setQuestionAnswerEmptyError(postId, memberName, '');
  setSaveScreenBlurLoading(true, `${memberName}님 답변 저장 중...`);

  try {
    await persistMemberQuestionAnswer(postId, memberName, finalText, existingAns, []);
    setQuestionMemberUiState(postId, memberName, {
      editing: false,
      viewOpen: true,
      emptyErrorMsg: '',
      draftText: null
    }, false);
    await window.refreshPostsOnly?.();
    renderQuestionsOnly();
    window.renderFeed?.();
    window.renderFeedOnly?.();
    window.updateUnansweredBadge?.();
    if (AppState.modalState.postId === postId) {
      renderQuestionAnswerModal();
    }
  } catch (err) {
    const failMsg = err?.message || '답변 저장에 실패했습니다.';
    setQuestionMemberUiState(postId, memberName, {
      editing: true,
      emptyErrorMsg: failMsg,
      draftText: finalText
    }, true);
    setQuestionAnswerEmptyError(postId, memberName, failMsg);
  } finally {
    setSaveScreenBlurLoading(false);
  }
}

async function handleAddMemberQuestionFeedback(event, postId, memberName) {
  event.preventDefault();
  const inp = document.getElementById(`qFbInput_${makeQuestionDomSafeKey(postId, memberName)}`);
  const anonEl = document.getElementById(`qFbAnon_${makeQuestionDomSafeKey(postId, memberName)}`);
  const text = normalizeAnswerText(inp?.value || '');
  if (!text) return;

  const isAnonymous = anonEl ? Boolean(anonEl.checked) : true;
  setSaveScreenBlurLoading(true, '피드백 등록 중...');
  try {
    await window.callStudyApi('addComment', {
      postId,
      text: `[피드백->${memberName}] ${text}`,
      isAnonymous,
      isSecret: false,
      files: []
    });
    if (inp) inp.value = '';
    await window.refreshPostsOnly?.();
    renderQuestionsOnly();
    window.renderFeed?.();
    window.renderFeedOnly?.();
    window.renderMyFeedback?.();
    if (AppState.modalState.postId === postId) {
      renderQuestionAnswerModal();
    }
  } catch (err) {
    alert(err.message || '피드백 등록에 실패했습니다.');
  } finally {
    setSaveScreenBlurLoading(false);
  }
}

window.renderQuestionsOnly = renderQuestionsOnly;
window.saveMemberQuestionAnswer = saveMemberQuestionAnswer;
window.handleAddMemberQuestionFeedback = handleAddMemberQuestionFeedback;

/* ==========================================================================
   답변 크게 보기 팝업
   ========================================================================== */

function openQuestionAnswerModal(postId, memberName = null) {
  const post = (AppState.posts || []).find(p => String(p.id) === String(postId));
  if (!post) return;

  const myName = String(AppState.session?.name || AppState.session?.userId || '문태양').trim();
  AppState.modalState.postId = postId;
  AppState.modalState.memberName = memberName || (STUDY_MEMBERS.includes(myName) ? myName : '문태양');

  const modal = document.getElementById('questionAnswerModal');
  if (modal) modal.style.display = 'flex';
  renderQuestionAnswerModal();
}

function closeQuestionAnswerModal() {
  const modal = document.getElementById('questionAnswerModal');
  if (modal) modal.style.display = 'none';
  AppState.modalState.postId = '';
}

function handleQuestionAnswerBackdropClick(event) {
  if (event.target && event.target.id === 'questionAnswerModal') {
    closeQuestionAnswerModal();
  }
}

function setQuestionModalMemberTab(memberName) {
  AppState.modalState.memberName = memberName;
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

function setQuestionModalSideTab(tabKey) {
  AppState.modalState.sideTab = tabKey;
  ['all', 'fb', 'memo'].forEach(k => {
    const btn = document.getElementById(`qSideTab${k[0].toUpperCase() + k.slice(1)}`);
    if (btn) btn.classList.toggle('is-active', k === tabKey);
  });
  renderQuestionModalSidePanels();
}

function renderQuestionModalSidePanels() {
  const sideTab = AppState.modalState.sideTab;
  const fbPanel = document.getElementById('qModalSideFbPanel');
  const memoPanel = document.getElementById('qModalSideMemoPanel');
  const tempPanel = document.getElementById('qModalSideTempMemoPanel');

  if (fbPanel) fbPanel.style.display = (sideTab === 'all' || sideTab === 'fb') ? 'flex' : 'none';
  if (memoPanel) memoPanel.style.display = (sideTab === 'all' || sideTab === 'memo') ? 'flex' : 'none';
  if (tempPanel) tempPanel.style.display = (sideTab === 'all' || sideTab === 'memo') ? 'flex' : 'none';

  const mList = document.getElementById('qModalMemoList');
  if (mList) {
    mList.innerHTML = (AppState.memos || []).slice(0, 6).map(m => `
      <div class="memo-item" style="padding:7px 9px; margin-bottom:6px;">
        <strong style="font-size:0.78rem;">${escapeHtml(m.title)}</strong>
        <div style="font-size:0.75rem; white-space:pre-line;">${escapeHtml(m.body)}</div>
      </div>
    `).join('') || '<span style="font-size:0.72rem; color:#666;">개인 메모 없음</span>';
  }

  const tList = document.getElementById('qModalTempMemoList');
  if (tList) {
    tList.innerHTML = (AppState.tempMemos || []).slice(0, 6).map(t => `
      <div class="temp-memo-box" style="padding:6px 8px; margin-bottom:5px;">
        <span style="font-size:0.75rem; white-space:pre-line;">${escapeHtml(t.text)}</span>
      </div>
    `).join('') || '<span style="font-size:0.72rem; color:#666;">임시 메모 없음</span>';
  }
}

function renderQuestionAnswerModal() {
  const post = (AppState.posts || []).find(p => String(p.id) === String(AppState.modalState.postId));
  if (!post) return;

  const activeMember = AppState.modalState.memberName || '문태양';
  const { answersByMember, fbByMember } = parseQuestionAnswersAndFeedback(post);
  const ansObj = answersByMember[activeMember] || { text: '', updatedAt: '', files: [] };
  const fbs = fbByMember[activeMember] || [];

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
  if (metaEl) metaEl.textContent = `${post.sessionRound ? `${post.sessionRound} · ` : ''}${getEffectiveQuestionDate(post) || '일정 미지정'}`;

  if (tabsEl) {
    tabsEl.innerHTML = STUDY_MEMBERS.map(m => `
      <button type="button" class="btn sm ${m === activeMember ? 'is-active' : ''}" onclick="setQuestionModalMemberTab('${escapeHtml(m)}')">${escapeHtml(m)}</button>
    `).join('');
  }

  if (qWrap) qWrap.style.display = AppState.modalState.questionCollapsed ? 'none' : 'flex';
  if (qTextEl) qTextEl.textContent = post.content || '';

  if (attachActionsEl) {
    attachActionsEl.innerHTML = `
      <button type="button" class="btn sm" style="background:#ffd8a8;" onclick="openVoiceRecorderModal({ targetType: 'q_answer', postId: '${escapeHtml(post.id)}', memberName: '${escapeHtml(activeMember)}' })">🎙️ 즉석 녹음</button>
    `;
  }

  const sizeCls = `is-size-${AppState.modalState.fontSize || 'lg'}`;
  const hasAns = hasExistingAnswerOrFiles(ansObj);
  if (ansBodyEl) {
    ansBodyEl.className = `q-modal-answer-large ${sizeCls} ${hasAns ? '' : 'is-empty'}`;
    ansBodyEl.textContent = hasAns ? (ansObj.text || '(첨부/녹음 답변)') : `${activeMember}님의 답변이 아직 등록되지 않았습니다.`;
  }

  if (filesEl) {
    filesEl.innerHTML = window.renderAttachedFilesHtml?.(ansObj.files || [], post.id, '', true) || '';
  }

  if (footerEl) {
    footerEl.textContent = ansObj.updatedAt ? `최종 업데이트: ${ansObj.updatedAt}` : '';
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
  const text = normalizeAnswerText(inp?.value || '');
  if (!postId || !memberName || !text) return;

  setSaveScreenBlurLoading(true, '피드백 등록 중...');
  try {
    await window.callStudyApi('addComment', {
      postId,
      text: `[피드백->${memberName}] ${text}`,
      isAnonymous: anonEl ? Boolean(anonEl.checked) : true,
      isSecret: false,
      files: []
    });
    if (inp) inp.value = '';
    await window.refreshPostsOnly?.();
    renderQuestionsOnly();
    window.renderFeed?.();
    window.renderFeedOnly?.();
    window.renderMyFeedback?.();
    renderQuestionAnswerModal();
  } catch (err) {
    alert(err.message || '피드백 등록에 실패했습니다.');
  } finally {
    setSaveScreenBlurLoading(false);
  }
}

async function handleAddMemoFromModal(event) {
  event.preventDefault();
  const ownerId = String(AppState.session?.userId || AppState.session?.name || '').trim();
  if (!ownerId) {
    alert('로그인 후 개인 메모를 작성해 주세요.');
    return;
  }

  const tEl = document.getElementById('qModalMemoTitle');
  const bEl = document.getElementById('qModalMemoBody');
  const title = tEl?.value.trim() || '';
  const body = bEl?.value.trim() || '';
  if (!title || !body) return;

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
    await window.persistPersonalMemos();
  }
}

async function handleAddTempMemoFromModal(event) {
  event.preventDefault();
  const ownerId = String(AppState.session?.userId || AppState.session?.name || '').trim();
  if (!ownerId) {
    alert('로그인 후 임시 메모를 작성해 주세요.');
    return;
  }

  const inp = document.getElementById('qModalTempMemoInput');
  const text = inp?.value.trim() || '';
  if (!text) return;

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
    await window.persistPersonalMemos();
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
      const mentionsMe = new RegExp(`@${myName}`).test(rawText);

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
        <button type="button" class="schedule-link-badge" onclick="window.jumpToPost('${escapeHtml(it.postId)}')">🔗 ${escapeHtml(it.label)}</button>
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
  AppState.ocrState.targetPostId = postId;
  AppState.ocrState.targetMember = memberName;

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

  if (statusEl) statusEl.textContent = '글자 인식 엔진 준비 중...';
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
          if (statusEl) statusEl.textContent = '이미지에서 글자를 인식하는 중...';
        }
      }
    });

    const text = normalizeAnswerText(result?.data?.text || '');
    AppState.ocrState.lastText = text;
    if (ta) ta.value = text;
    if (pctEl) pctEl.textContent = '100%';
    if (fillEl) fillEl.style.width = '100%';
    if (statusEl) statusEl.textContent = text ? '글자 인식 완료! 내용을 확인·편집 후 적용하세요.' : '인식된 글자가 없습니다.';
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
    targetEl = document.getElementById(`cmtInput_${CSS.escape(AppState.ocrState.targetPostId)}`);
  } else if (AppState.ocrState.target === 'q_answer') {
    targetEl = findQuestionAnswerEditorElement(AppState.ocrState.targetPostId, AppState.ocrState.targetMember);
    if (targetEl) {
      syncEditorDraftFromDom(AppState.ocrState.targetPostId, AppState.ocrState.targetMember, targetEl);
    }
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
    }
    targetEl.focus();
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
  AppState.recState.targetPostId = opts.postId || '';
  AppState.recState.targetMember = opts.memberName || '';
  AppState.recState.slot = opts.slot || '';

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
  if (badgeEl) badgeEl.textContent = '녹음 준비 완료';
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

      if (badgeEl) badgeEl.textContent = '녹음 완료 · 미리듣기 가능';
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

    document.getElementById('recStartBtn').disabled = true;
    document.getElementById('recPauseBtn').disabled = false;
    document.getElementById('recStopBtn').disabled = false;
    document.getElementById('recStateBadge').textContent = '● 녹음 진행 중...';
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
    if (badgeEl) badgeEl.textContent = '● 녹음 진행 중...';
  }
}

function stopVoiceRecording() {
  const rec = AppState.recState.mediaRecorder;
  if (rec && (rec.state === 'recording' || rec.state === 'paused')) {
    rec.stop();
  }
  document.getElementById('recStartBtn').disabled = false;
  document.getElementById('recPauseBtn').disabled = true;
  document.getElementById('recStopBtn').disabled = true;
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

  setSaveScreenBlurLoading(true, '녹음 파일 첨부 중...');
  try {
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
      const merged = [...(post?.files || []), ...uploaded];
      await window.callStudyApi('updatePostFiles', { postId: targetPostId, commentId: '', files: merged });
      await window.refreshPostsOnly?.();
      window.renderFeed?.();
      window.renderFeedOnly?.();
      renderQuestionsOnly();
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
      const uploaded = await window.uploadStagedItemsToMybox?.([{ file: fileObj, customName: fileName, slot: targetMember }], '면접답변녹음', false) || [];
      const editor = findQuestionAnswerEditorElement(targetPostId, targetMember);
      const post = (AppState.posts || []).find(p => String(p.id) === String(targetPostId));
      const parsed = post ? parseQuestionAnswersAndFeedback(post) : { answersByMember: {} };
      const existingAns = parsed.answersByMember?.[targetMember] || { id: '', text: '', files: [] };
      const currentText = normalizeAnswerText(editor?.value || '') || `${targetMember} 음성 답변 첨부`;
      await persistMemberQuestionAnswer(targetPostId, targetMember, currentText, existingAns, uploaded);
      setQuestionMemberUiState(targetPostId, targetMember, {
        editing: false,
        viewOpen: true,
        emptyErrorMsg: '',
        draftText: null
      });
      await window.refreshPostsOnly?.();
      renderQuestionsOnly();
      window.renderFeed?.();
      window.renderFeedOnly?.();
      if (AppState.modalState.postId === targetPostId) {
        renderQuestionAnswerModal();
      }
      closeVoiceRecorderModal();
    }
  } catch (err) {
    alert(err.message || '녹음 파일 첨부에 실패했습니다.');
  } finally {
    setSaveScreenBlurLoading(false);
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

function renderClockDisplay() {
  const sec = AppState.clockState.mode === 'timer'
    ? AppState.clockState.remainingSec
    : AppState.clockState.elapsedSec;
  const formatted = formatSecMmSs(sec);
  const modeText = AppState.clockState.mode === 'timer' ? 'TIMER MODE' : 'STOPWATCH MODE';
  const btnText = AppState.clockState.running ? '일시정지' : '시작';

  ['clockDisplay', 'modalClockDisplay'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.textContent = formatted;
  });
  ['clockModeLabel', 'modalClockModeLabel'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.textContent = modeText;
  });
  ['clockStartBtn', 'modalClockStartBtn'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.textContent = btnText;
  });

  const lapEl = document.getElementById('lapList');
  if (lapEl) {
    lapEl.innerHTML = (AppState.clockState.laps || []).map((l, i) =>
      `<div>랩 #${i + 1}: ${escapeHtml(l)}</div>`
    ).join('');
  }
}

function setClockMode(mode) {
  pauseClock();
  AppState.clockState.mode = mode === 'stopwatch' ? 'stopwatch' : 'timer';
  const isTimer = AppState.clockState.mode === 'timer';
  ['modeTimerBtn', 'modalModeTimerBtn'].forEach(id => document.getElementById(id)?.classList.toggle('is-active', isTimer));
  ['modeStopwatchBtn', 'modalModeStopwatchBtn'].forEach(id => document.getElementById(id)?.classList.toggle('is-active', !isTimer));
  renderClockDisplay();
}

function setTimerMinutes(mins) {
  pauseClock();
  AppState.clockState.mode = 'timer';
  AppState.clockState.remainingSec = Math.max(1, Math.round(Number(mins) * 60));
  ['modeTimerBtn', 'modalModeTimerBtn'].forEach(id => document.getElementById(id)?.classList.add('is-active'));
  ['modeStopwatchBtn', 'modalModeStopwatchBtn'].forEach(id => document.getElementById(id)?.classList.remove('is-active'));
  renderClockDisplay();
}

function pauseClock() {
  AppState.clockState.running = false;
  if (AppState.clockState.intervalId) {
    clearInterval(AppState.clockState.intervalId);
    AppState.clockState.intervalId = null;
  }
  renderClockDisplay();
}

function toggleClockRun() {
  if (AppState.clockState.running) {
    pauseClock();
    return;
  }
  AppState.clockState.running = true;
  AppState.clockState.lastTickMs = Date.now();
  AppState.clockState.intervalId = setInterval(() => {
    const now = Date.now();
    const delta = Math.max(1, Math.round((now - AppState.clockState.lastTickMs) / 1000));
    AppState.clockState.lastTickMs = now;

    if (AppState.clockState.mode === 'timer') {
      AppState.clockState.remainingSec = Math.max(0, AppState.clockState.remainingSec - delta);
      if (AppState.clockState.remainingSec <= 0) {
        pauseClock();
        alert('설정한 시간이 종료되었습니다!');
      }
    } else {
      AppState.clockState.elapsedSec += delta;
    }
    renderClockDisplay();
  }, 250);
  renderClockDisplay();
}

function resetClock() {
  pauseClock();
  if (AppState.clockState.mode === 'timer') {
    AppState.clockState.remainingSec = 150;
  } else {
    AppState.clockState.elapsedSec = 0;
  }
  AppState.clockState.laps = [];
  renderClockDisplay();
}

function recordLap() {
  const sec = AppState.clockState.mode === 'timer'
    ? AppState.clockState.remainingSec
    : AppState.clockState.elapsedSec;
  AppState.clockState.laps.push(formatSecMmSs(sec));
  renderClockDisplay();
}

function openBigClockModal() {
  const m = document.getElementById('bigClockModal');
  if (m) m.style.display = 'flex';
  renderClockDisplay();
}

function closeBigClockModal() {
  const m = document.getElementById('bigClockModal');
  if (m) m.style.display = 'none';
}

window.renderClockDisplay = renderClockDisplay;
window.setClockMode = setClockMode;
window.setTimerMinutes = setTimerMinutes;
window.toggleClockRun = toggleClockRun;
window.resetClock = resetClock;
window.recordLap = recordLap;
window.openBigClockModal = openBigClockModal;
window.closeBigClockModal = closeBigClockModal;
