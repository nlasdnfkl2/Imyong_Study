/* ==========================================================================
   study-app-feed.js (v3-studio-aligned)
   - 공용 중첩 안전 블러 로딩 오버레이 폴백 (core / feed / questions-media 공유)
   - 피드 및 피드 모아보기 렌더링, 게시물 작성/인라인 수정/삭제
   - 1:N 연결 일정 기준 자동 회차·반복 발생일 실시간 반영 (linkedQuestionIds 포함)
   - 다중 파일 스테이징, 멤버 구분 6칸(멤버 5명+공통), 네이버 마이박스 업로드/이름변경/삭제/미리보기
   - 뷰별 고유 ID·데이터 속성 분리 (인라인 수정 / 댓글 / @멘션 / OCR 연동)
   - 작성자별 개인 메모 및 개인별 임시 메모 + InterviewApp 랩 기록 연동
   ========================================================================== */

const MYBOX_FOLDER_DEFAULT = '/study';
const PERSONAL_MEMOS_DATA_KEY = 'personal_memos_v1';
const STUDIO_LAP_STORAGE_KEY = 'InterviewApp_v3_laps';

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
        border-radius: 0;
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

function isElementVisibleInFeedView(el) {
  if (!el || !el.isConnected) return false;
  if (el.closest('.hidden-view')) return false;
  return el.offsetParent !== null || el.getClientRects().length > 0;
}

function syncValueAfterPaste(event, targetEl, onSynced) {
  if (!targetEl) return;
  const pasted = event?.clipboardData?.getData?.('text/plain') ?? '';
  setTimeout(() => {
    const curVal = String(targetEl.value ?? '');
    if (!curVal.trim() && pasted.trim()) {
      targetEl.value = pasted;
    }
    if (typeof onSynced === 'function') {
      onSynced(String(targetEl.value ?? ''));
    }
  }, 0);
}

function onPostCategoryChange() {
  const cat = document.getElementById('postCategory')?.value || '면접';
  const hint = document.getElementById('questionComposerHint');
  if (hint) {
    hint.style.display = cat === '질문' ? 'block' : 'none';
  }
}

function openQuestionComposer() {
  const feedBtn = document.querySelector('.nav-card-btn[data-view="feed"]');
  window.switchView?.('feed', feedBtn);
  const catSel = document.getElementById('postCategory');
  if (catSel) {
    catSel.value = '질문';
    onPostCategoryChange();
  }
  const titleInput = document.getElementById('postTitle');
  if (titleInput) {
    titleInput.focus({ preventScroll: true });
    titleInput.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
}

function getLocalTodayIsoForFeed() {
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

function parseLinkedQuestionIdsFallback(rawIds) {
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

function resolvePostLinkedSchedules(post) {
  const schedules = Array.isArray(AppState.schedules) ? AppState.schedules : [];
  const savedDate = String(post?.scheduleDate || '').trim().slice(0, 10);
  const savedRound = String(post?.sessionRound || '').trim();
  const directSchIds = String(post?.scheduleId || '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);

  let matchedSchedules = [];
  if (typeof window.getLinkedSchedulesForQuestion === 'function') {
    matchedSchedules = window.getLinkedSchedulesForQuestion(post) || [];
  } else {
    const seen = new Set();
    const pushUnique = (sch) => {
      if (!sch) return;
      const sId = String(sch.id || '').trim();
      if (!sId || seen.has(sId)) return;
      seen.add(sId);
      matchedSchedules.push(sch);
    };

    directSchIds.forEach(dirId => {
      pushUnique(schedules.find(s => String(s?.id || '').trim() === dirId));
    });

    const postIdStr = String(post?.id || '').trim();
    if (postIdStr) {
      schedules.forEach(s => {
        if (parseLinkedQuestionIdsFallback(s?.linkedQuestionIds).includes(postIdStr)) {
          pushUnique(s);
        }
      });
    }
  }

  const entries = matchedSchedules.map(linkedSch => {
    const schId = String(linkedSch?.id || '').trim();
    const isDirectMatch = directSchIds.includes(schId);
    const repeatDays = window.getNormalizedRepeatDays?.(linkedSch.repeatDays) || [];
    const hasValidSavedOcc = Boolean(
      isDirectMatch &&
      repeatDays.length &&
      savedDate &&
      (window.getOccurrencesForScheduleOnDate?.(linkedSch, savedDate) || []).length > 0
    );
    const firstOccDate = window.getFirstOccurrenceDateForSchedule?.(linkedSch) || '';
    const schStartDate = String(linkedSch.date || '').trim().slice(0, 10);
    const displayDate = hasValidSavedOcc
      ? savedDate
      : (firstOccDate || schStartDate || (isDirectMatch ? savedDate : ''));

    const isAuto = Boolean(window.isAutoRoundSchedule?.(linkedSch));
    const computedRound = (
      (displayDate && window.getComputedRoundForScheduleDate?.(linkedSch, displayDate)) ||
      window.getFirstOccurrenceRoundForSchedule?.(linkedSch) ||
      ''
    );

    return {
      linkedSch,
      scheduleId: schId,
      displayDate,
      displayRound: computedRound || (isDirectMatch ? savedRound : ''),
      isAutoRound: Boolean(isAuto && computedRound),
      savedRound
    };
  });

  entries.sort((a, b) => {
    if (a.displayDate && b.displayDate) {
      const cmp = a.displayDate.localeCompare(b.displayDate);
      if (cmp !== 0) return cmp;
    } else if (a.displayDate && !b.displayDate) {
      return -1;
    } else if (!a.displayDate && b.displayDate) {
      return 1;
    }
    return a.scheduleId.localeCompare(b.scheduleId);
  });

  return entries;
}

function resolvePostScheduleDisplay(post) {
  const savedDate = String(post?.scheduleDate || '').trim().slice(0, 10);
  const savedRound = String(post?.sessionRound || '').trim();
  const entries = resolvePostLinkedSchedules(post);

  if (!entries.length) {
    return {
      linkedSch: null,
      displayDate: savedDate,
      displayRound: savedRound,
      isAutoRound: false,
      savedRound,
      linkedEntries: []
    };
  }

  const todayStr = getLocalTodayIsoForFeed();
  const futureEntries = entries.filter(e => e.displayDate && e.displayDate.localeCompare(todayStr) > 0);
  const pastEntries = entries.filter(e => e.displayDate && e.displayDate.localeCompare(todayStr) <= 0);
  const rep = futureEntries.length
    ? futureEntries[0]
    : (pastEntries.length ? pastEntries[pastEntries.length - 1] : entries[0]);

  return Object.assign({}, rep, { linkedEntries: entries });
}

function renderPostScheduleBadgesHtml(post) {
  const { linkedEntries, displayDate } = resolvePostScheduleDisplay(post);
  if (!linkedEntries || !linkedEntries.length) {
    return displayDate
      ? `<button type="button" class="schedule-link-badge" onclick="selectCalendarDate('${escapeHtml(displayDate)}')">${escapeHtml(displayDate)}</button>`
      : '';
  }

  const isMulti = linkedEntries.length > 1;
  return linkedEntries.map(entry => {
    const d = String(entry.displayDate || '').trim();
    const title = String(entry.linkedSch?.title || '').trim();
    const roundPrefix = (isMulti && entry.displayRound) ? `[${entry.displayRound}] ` : '';
    const label = `${roundPrefix}${d || '날짜 미지정'}${title ? ` · ${title}` : ''}`;
    const titleAttr = entry.isAutoRound ? ' title="연결 일정 기준 자동 계산 회차"' : '';
    return `<button type="button" class="schedule-link-badge"${titleAttr} ${d ? `onclick="selectCalendarDate('${escapeHtml(d)}')"` : 'disabled'}>${escapeHtml(label)}</button>`;
  }).join('');
}

function readStudioLapHistory() {
  try {
    const raw = localStorage.getItem(STUDIO_LAP_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch (_) {
    return [];
  }
}

window.onPostCategoryChange = onPostCategoryChange;
window.openQuestionComposer = openQuestionComposer;
window.resolvePostLinkedSchedules = resolvePostLinkedSchedules;
window.resolvePostScheduleDisplay = resolvePostScheduleDisplay;
window.renderPostScheduleBadgesHtml = renderPostScheduleBadgesHtml;
window.readStudioLapHistory = readStudioLapHistory;

/* ==========================================================================
   파일 스테이징 & 멤버 구분 6칸(멤버 5명+공통) & 즉석 녹음 연결
   ========================================================================== */

function triggerPostFilePicker() {
  const inp = document.getElementById('postFiles');
  if (inp) inp.click();
}

function onStagedPostFilesChange(inputEl) {
  const files = Array.from(inputEl?.files || []);
  if (!files.length) return;
  files.forEach(f => {
    AppState.stagedPostFiles.push({ file: f, customName: f.name, slot: '' });
  });
  inputEl.value = '';
  renderStagedPostFiles();
}

function clearStagedPostFiles() {
  AppState.stagedPostFiles = [];
  renderStagedPostFiles();
}

function renameStagedPostFile(index) {
  const item = AppState.stagedPostFiles[index];
  if (!item) return;
  const nextName = prompt('첨부 파일 이름을 입력하세요:', item.customName || item.file.name);
  if (nextName && nextName.trim()) {
    item.customName = nextName.trim();
    renderStagedPostFiles();
  }
}

function removeStagedPostFile(index) {
  AppState.stagedPostFiles.splice(index, 1);
  renderStagedPostFiles();
}

function renderStagedPostFiles() {
  const listEl = document.getElementById('stagedPostFilesList');
  if (!listEl) return;
  if (!AppState.stagedPostFiles.length) {
    listEl.innerHTML = '<span style="font-size:0.74rem; color:#444; font-weight:700;">선택된 파일이 없습니다.</span>';
    return;
  }
  listEl.innerHTML = AppState.stagedPostFiles.map((item, idx) => `
    <span class="staged-file-pill">
      <span>${escapeHtml(item.customName)} (${escapeHtml(formatFileSize(item.file.size))})</span>
      <button type="button" class="staged-file-rename" onclick="renameStagedPostFile(${idx})">이름 지정</button>
      <button type="button" class="staged-file-remove" onclick="removeStagedPostFile(${idx})">×</button>
    </span>
  `).join('');
}

function initPostDropzone() {
  const dz = document.getElementById('postDropzone');
  if (!dz || dz.dataset.bound === '1') return;
  dz.dataset.bound = '1';

  dz.addEventListener('dragover', e => {
    e.preventDefault();
    dz.classList.add('is-dragover');
  });
  dz.addEventListener('dragleave', () => dz.classList.remove('is-dragover'));
  dz.addEventListener('drop', e => {
    e.preventDefault();
    dz.classList.remove('is-dragover');
    const dropped = Array.from(e.dataTransfer?.files || []);
    dropped.forEach(f => {
      AppState.stagedPostFiles.push({ file: f, customName: f.name, slot: '' });
    });
    renderStagedPostFiles();
  });
}

function onTogglePostMemberSplit(checked) {
  const box = document.getElementById('memberSplitDropzone');
  if (box) box.style.display = checked ? 'flex' : 'none';
  if (checked) renderMemberSplitSlots();
}

function initMemberSplitSlots() {
  renderMemberSplitSlots();
}

function renderMemberSplitSlots() {
  const grid = document.getElementById('memberSplitSlotsGrid');
  if (!grid) return;

  grid.innerHTML = MEMBER_SLOTS.map(slotName => {
    const isCommon = slotName === '공통';
    const items = AppState.memberSplitFiles[slotName] || [];
    const safeId = `splitInput_${slotName}`;

    const pills = items.length
      ? items.map((it, i) => `
        <span class="staged-file-pill">
          <span>${escapeHtml(it.customName)} (${escapeHtml(formatFileSize(it.file.size))})</span>
          <button type="button" class="staged-file-rename" onclick="renameMemberSplitFile('${escapeHtml(slotName)}', ${i})">이름 지정</button>
          <button type="button" class="staged-file-remove" onclick="removeMemberSplitFile('${escapeHtml(slotName)}', ${i})">×</button>
        </span>
      `).join('')
      : '<span style="font-size:0.72rem; color:#666; font-weight:700;">등록된 파일 없음</span>';

    return `
      <div class="member-slot-box ${isCommon ? 'is-common' : ''}" data-slot="${escapeHtml(slotName)}"
           ondragover="event.preventDefault(); this.classList.add('is-dragover')"
           ondragleave="this.classList.remove('is-dragover')"
           ondrop="onMemberSplitDrop(event, '${escapeHtml(slotName)}', this)">
        <div class="member-slot-head">
          <span class="member-slot-badge">${escapeHtml(slotName)}</span>
          <div class="row-actions" style="gap:4px;">
            <button type="button" class="custom-file-btn" style="padding:3px 8px; font-size:0.72rem;" onclick="document.getElementById('${escapeHtml(safeId)}').click()">+ 파일</button>
            <button type="button" class="custom-file-btn rec" style="padding:3px 8px; font-size:0.72rem;" onclick="openVoiceRecorderModal({ targetType: 'post', slot: '${escapeHtml(slotName)}' })">녹음</button>
            <input type="file" id="${escapeHtml(safeId)}" class="sr-file-input" multiple onchange="onMemberSplitFilesSelected(this, '${escapeHtml(slotName)}')">
          </div>
        </div>
        <div class="staged-file-list">${pills}</div>
      </div>
    `;
  }).join('');
}

function onMemberSplitFilesSelected(inputEl, slotName) {
  const files = Array.from(inputEl?.files || []);
  if (!files.length) return;
  if (!AppState.memberSplitFiles[slotName]) AppState.memberSplitFiles[slotName] = [];
  files.forEach(f => AppState.memberSplitFiles[slotName].push({ file: f, customName: f.name, slot: slotName }));
  inputEl.value = '';
  renderMemberSplitSlots();
}

function onMemberSplitDrop(event, slotName, boxEl) {
  event.preventDefault();
  if (boxEl) boxEl.classList.remove('is-dragover');
  const files = Array.from(event.dataTransfer?.files || []);
  if (!files.length) return;
  if (!AppState.memberSplitFiles[slotName]) AppState.memberSplitFiles[slotName] = [];
  files.forEach(f => AppState.memberSplitFiles[slotName].push({ file: f, customName: f.name, slot: slotName }));
  renderMemberSplitSlots();
}

function renameMemberSplitFile(slotName, index) {
  const arr = AppState.memberSplitFiles[slotName] || [];
  if (!arr[index]) return;
  const nextName = prompt('파일 이름을 입력하세요:', arr[index].customName || arr[index].file.name);
  if (nextName && nextName.trim()) {
    arr[index].customName = nextName.trim();
    renderMemberSplitSlots();
  }
}

function removeMemberSplitFile(slotName, index) {
  const arr = AppState.memberSplitFiles[slotName] || [];
  arr.splice(index, 1);
  renderMemberSplitSlots();
}

function clearAllMemberSplitFiles() {
  MEMBER_SLOTS.forEach(s => { AppState.memberSplitFiles[s] = []; });
  renderMemberSplitSlots();
}

function readFileAsBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = String(reader.result || '');
      resolve(res.includes(',') ? res.split(',')[1] : res);
    };
    reader.onerror = () => reject(new Error('파일을 읽는 중 오류가 발생했습니다.'));
    reader.readAsDataURL(file);
  });
}

async function uploadStagedItemsToMybox(stagedItems, category, isAnonymous) {
  if (!Array.isArray(stagedItems) || !stagedItems.length) return [];

  return window.withScreenLoading(`파일 업로드 중... (0/${stagedItems.length})`, async () => {
    const uploadedRecords = [];
    for (let i = 0; i < stagedItems.length; i++) {
      const item = stagedItems[i];
      const fileObj = item.file;
      const finalName = String(item.customName || fileObj.name || 'file').trim();
      const mimeType = fileObj.type || 'application/octet-stream';

      window.updateScreenLoadingText?.(`파일 업로드 중... (${i + 1}/${stagedItems.length})`);
      const base64Data = await readFileAsBase64(fileObj);

      const upRes = await window.callStudyApi('proxyMyboxUpload', {
        fileName: finalName,
        mimeType,
        base64Data,
        folderPath: MYBOX_FOLDER_DEFAULT,
        isAnonymous: Boolean(isAnonymous),
        category: category || '스터디',
        slot: item.slot || ''
      });

      uploadedRecords.push(Object.assign({}, upRes, {
        name: finalName,
        size: fileObj.size,
        mimeType,
        slot: item.slot || ''
      }));
    }
    return uploadedRecords;
  });
}

window.triggerPostFilePicker = triggerPostFilePicker;
window.onStagedPostFilesChange = onStagedPostFilesChange;
window.clearStagedPostFiles = clearStagedPostFiles;
window.renameStagedPostFile = renameStagedPostFile;
window.removeStagedPostFile = removeStagedPostFile;
window.renderStagedPostFiles = renderStagedPostFiles;
window.initPostDropzone = initPostDropzone;
window.onTogglePostMemberSplit = onTogglePostMemberSplit;
window.initMemberSplitSlots = initMemberSplitSlots;
window.renderMemberSplitSlots = renderMemberSplitSlots;
window.onMemberSplitFilesSelected = onMemberSplitFilesSelected;
window.onMemberSplitDrop = onMemberSplitDrop;
window.renameMemberSplitFile = renameMemberSplitFile;
window.removeMemberSplitFile = removeMemberSplitFile;
window.clearAllMemberSplitFiles = clearAllMemberSplitFiles;
window.readFileAsBase64 = readFileAsBase64;
window.uploadStagedItemsToMybox = uploadStagedItemsToMybox;

/* ==========================================================================
   게시물 작성 / 인라인 수정 / 삭제
   ========================================================================== */

async function handleCreatePost(event) {
  event.preventDefault();
  const titleInput = document.getElementById('postTitle');
  const contentInput = document.getElementById('postContent');
  const roundEl = document.getElementById('postRound');
  const category = document.getElementById('postCategory')?.value || '면접';
  const rawSessionRound = roundEl?.value || '';
  const sessionRound = window.normalizeRoundLabel
    ? window.normalizeRoundLabel(rawSessionRound)
    : String(rawSessionRound).trim();
  const title = String(titleInput?.value ?? '').trim();
  const content = String(contentInput?.value ?? '').trim();
  const scheduleId = document.getElementById('postScheduleSelect')?.value || '';
  let scheduleDate = String(document.getElementById('postScheduleDate')?.value || '').trim().slice(0, 10);
  const memberSplit = Boolean(document.getElementById('postMemberSplit')?.checked);
  const isAnonymous = Boolean(document.getElementById('postAnon')?.checked);

  if (!title || !content) {
    alert('제목과 내용을 모두 입력해 주세요.');
    return;
  }

  if (sessionRound && typeof window.findPostRoundConflict === 'function') {
    const conflict = window.findPostRoundConflict(sessionRound, '');
    if (conflict) {
      const existing = conflict.existing || {};
      alert(`이미 피드에 등록된 회차입니다: ${conflict.round}${existing.title ? `\n기존 게시물: ${existing.title}` : ''}\n다른 회차를 선택해 주세요.`);
      roundEl?.focus();
      return;
    }
  }

  if (scheduleId && !scheduleDate) {
    const schObj = (AppState.schedules || []).find(s => String(s?.id || '') === String(scheduleId));
    if (schObj) {
      scheduleDate = window.getFirstOccurrenceDateForSchedule?.(schObj)
        || String(schObj.date || '').trim().slice(0, 10);
    }
  }

  const submitBtn = document.getElementById('postSubmitBtn');
  if (submitBtn) submitBtn.disabled = true;

  try {
    await window.withScreenLoading('게시물 등록 중...', async () => {
      const allStaged = [...AppState.stagedPostFiles];
      if (memberSplit) {
        MEMBER_SLOTS.forEach(slot => {
          (AppState.memberSplitFiles[slot] || []).forEach(it => allStaged.push(Object.assign({}, it, { slot })));
        });
      }

      const uploadedFiles = allStaged.length
        ? await uploadStagedItemsToMybox(allStaged, category, isAnonymous)
        : [];

      window.updateScreenLoadingText?.('게시물 등록 중...');
      await window.callStudyApi('createPost', {
        category,
        sessionRound,
        title,
        content,
        scheduleId,
        scheduleDate,
        memberSplit,
        isAnonymous,
        files: uploadedFiles
      });

      if (titleInput) titleInput.value = '';
      if (contentInput) contentInput.value = '';
      if (roundEl) roundEl.value = '';
      const schSel = document.getElementById('postScheduleSelect');
      const schDate = document.getElementById('postScheduleDate');
      const anonEl = document.getElementById('postAnon');
      const splitEl = document.getElementById('postMemberSplit');
      if (schSel) schSel.value = '';
      if (schDate) schDate.value = '';
      if (anonEl) anonEl.checked = false;
      if (splitEl) splitEl.checked = false;
      onTogglePostMemberSplit(false);
      clearStagedPostFiles();
      clearAllMemberSplitFiles();

      window.updateScreenLoadingText?.('목록 새로고침 중...');
      await window.refreshPostsOnly();
      rerenderActivePostViews();
    });
  } catch (err) {
    alert(err.message || '게시물 등록에 실패했습니다.');
  } finally {
    if (submitBtn) submitBtn.disabled = false;
  }
}

function rerenderActivePostViews() {
  window.renderCalendar?.();
  renderFeed();
  renderFeedOnly();
  window.renderQuestionsOnly?.();
  window.renderMyFeedback?.();
  window.updateUnansweredBadge?.();
  requestAnimationFrame(() => window.expandAllAnswerTextareas?.());
}

function editPostById(postId) {
  const post = (AppState.posts || []).find(p => String(p.id) === String(postId));
  if (!post) return;
  AppState.editingPostId = String(post.id);
  rerenderActivePostViews();
}

function cancelEditPostById() {
  AppState.editingPostId = null;
  rerenderActivePostViews();
}

function findInlineEditorContainer(postId, triggerEl = null) {
  const domId = String(postId);
  if (triggerEl && typeof triggerEl.closest === 'function') {
    const localBox = triggerEl.closest('[data-inline-post-editor]');
    if (localBox) return localBox;
  }
  const allBoxes = Array.from(document.querySelectorAll(`[data-inline-post-editor="${CSS.escape(domId)}"]`));
  if (allBoxes.length) {
    return allBoxes.find(isElementVisibleInFeedView) || allBoxes[0];
  }
  return null;
}

async function submitInlinePostEdit(postId, triggerEl = null) {
  const post = (AppState.posts || []).find(p => String(p.id) === String(postId));
  if (!post) return;

  const domId = String(post.id);
  const editorBox = findInlineEditorContainer(domId, triggerEl);
  const titleEl = editorBox?.querySelector('[data-edit-field="title"]') || document.getElementById(`editPostTitle_${domId}`);
  const contentEl = editorBox?.querySelector('[data-edit-field="content"]') || document.getElementById(`editPostContent_${domId}`);
  const roundEl = editorBox?.querySelector('[data-edit-field="round"]') || document.getElementById(`editPostRound_${domId}`);
  const schSelEl = editorBox?.querySelector('[data-edit-field="schedule"]') || document.getElementById(`editPostSch_${domId}`);

  const nextTitle = String(titleEl?.value ?? post.title ?? '').trim() || post.title;
  const nextContent = String(contentEl?.value ?? post.content ?? '').trim() || post.content;
  const rawRound = String(roundEl?.value ?? post.sessionRound ?? '').trim();
  const nextRound = window.normalizeRoundLabel ? window.normalizeRoundLabel(rawRound) : rawRound;

  if (nextRound && typeof window.findPostRoundConflict === 'function') {
    const conflict = window.findPostRoundConflict(nextRound, post.id);
    if (conflict) {
      const existing = conflict.existing || {};
      alert(`이미 다른 게시물에 등록된 회차입니다: ${conflict.round}${existing.title ? `\n기존 게시물: ${existing.title}` : ''}\n다른 회차를 입력하거나 비워 주세요.`);
      roundEl?.focus();
      return;
    }
  }

  const { linkedSch: prevLinkedSch } = resolvePostScheduleDisplay(post);
  const prevSchId = prevLinkedSch ? String(prevLinkedSch.id || '') : String(post.scheduleId || '');
  const chosenSchId = schSelEl?.value || '';
  let nextScheduleId = '';
  let nextScheduleDate = '';
  if (chosenSchId) {
    const schObj = (AppState.schedules || []).find(s => String(s.id) === String(chosenSchId));
    nextScheduleId = chosenSchId;
    if (schObj) {
      const savedDate = String(post.scheduleDate || '').trim().slice(0, 10);
      const repeatDays = window.getNormalizedRepeatDays?.(schObj.repeatDays) || [];
      const keepSavedOcc = Boolean(
        String(prevSchId) === String(chosenSchId) &&
        repeatDays.length &&
        savedDate &&
        (window.getOccurrencesForScheduleOnDate?.(schObj, savedDate) || []).length > 0
      );
      nextScheduleDate = keepSavedOcc
        ? savedDate
        : (window.getFirstOccurrenceDateForSchedule?.(schObj) || String(schObj.date || '').trim().slice(0, 10) || savedDate);
    } else {
      nextScheduleDate = String(post.scheduleDate || '').trim().slice(0, 10);
    }
  }

  const editorButtons = editorBox ? Array.from(editorBox.querySelectorAll('button')) : [];
  editorButtons.forEach(b => { b.disabled = true; });

  try {
    await window.withScreenLoading('게시물 수정 중...', async () => {
      await window.callStudyApi('updatePost', {
        postId: post.id,
        title: nextTitle,
        content: nextContent,
        sessionRound: nextRound,
        scheduleId: nextScheduleId,
        scheduleDate: nextScheduleDate
      });

      AppState.editingPostId = null;
      window.updateScreenLoadingText?.('목록 새로고침 중...');
      await window.refreshPostsOnly();
      rerenderActivePostViews();
    });
  } catch (err) {
    alert(err.message || '게시물 수정에 실패했습니다.');
  } finally {
    editorButtons.forEach(b => { if (b.isConnected) b.disabled = false; });
  }
}

function buildInlinePostEditorHtml(post, viewContext = '') {
  const domId = escapeHtml(String(post.id));
  const ctxPrefix = viewContext && viewContext !== 'feed' ? `${escapeHtml(String(viewContext))}__` : '';
  const { linkedSch, linkedEntries } = resolvePostScheduleDisplay(post);
  const effectiveSchId = linkedSch ? String(linkedSch.id || '') : String(post.scheduleId || '');
  const schOptions = window.getAllScheduleOptions?.() || [];
  const multiSchNote = linkedEntries && linkedEntries.length > 1
    ? ` (현재 ${linkedEntries.length}개 일정에 연결됨 — 개별 일정 연결/해제는 캘린더에서 관리하세요)`
    : '';
  const schSelectHtml = `
    <select id="editPostSch_${ctxPrefix}${domId}" data-edit-field="schedule" style="font-size:0.78rem; padding:5px 8px;">
      <option value="">연결 일정 없음</option>
      ${schOptions.map(o => `
        <option value="${escapeHtml(o.id)}" ${effectiveSchId === String(o.id) ? 'selected' : ''}>${escapeHtml(o.label)}</option>
      `).join('')}
    </select>
  `;

  return `
    <div data-inline-post-editor="${domId}" style="margin-top:8px; padding:10px; background:#fff9db; border:2px solid var(--black); display:flex; flex-direction:column; gap:8px;">
      <div style="font-size:0.78rem; font-weight:900;">게시물 인라인 수정</div>
      <input type="text" id="editPostTitle_${ctxPrefix}${domId}" data-edit-field="title" value="${escapeHtml(post.title || '')}" placeholder="제목 입력" style="font-size:0.84rem; padding:6px 8px;">
      <textarea id="editPostContent_${ctxPrefix}${domId}" data-edit-field="content" rows="4" onpaste="syncValueAfterPaste(event, this)" placeholder="내용 입력" style="font-size:0.82rem; padding:6px 8px;">${escapeHtml(post.content || '')}</textarea>
      <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
        <input type="text" id="editPostRound_${ctxPrefix}${domId}" data-edit-field="round" value="${escapeHtml(post.sessionRound || '')}" placeholder="회차 (예: 1회차)" style="width:130px; font-size:0.78rem; padding:5px 8px;">
        ${schSelectHtml}
      </div>
      <div style="font-size:0.72rem; color:#555; font-weight:700;">※ 스터디 일정이 연결된 게시물은 화면의 회차 배지가 연결 일정의 자동 계산 회차에 맞춰 표시됩니다.${escapeHtml(multiSchNote)}</div>
      <div class="row-actions" style="gap:6px; justify-content:flex-end;">
        <button type="button" class="btn sm green" style="padding:4px 10px; font-size:0.75rem;" onclick="submitInlinePostEdit('${escapeHtml(post.id)}', this)">수정 저장</button>
        <button type="button" class="btn sm" style="padding:4px 10px; font-size:0.75rem;" onclick="cancelEditPostById()">취소</button>
      </div>
    </div>
  `;
}

async function deletePostById(postId) {
  if (!confirm('이 게시물을 삭제하시겠습니까? 연결된 댓글도 함께 삭제됩니다.')) return;
  try {
    await window.withScreenLoading('게시물 삭제 중...', async () => {
      await window.callStudyApi('deletePost', { postId });
      if (String(AppState.editingPostId) === String(postId)) {
        AppState.editingPostId = null;
      }
      window.updateScreenLoadingText?.('목록 새로고침 중...');
      await window.refreshPostsOnly();
      rerenderActivePostViews();
    });
  } catch (err) {
    alert(err.message || '게시물 삭제에 실패했습니다.');
  }
}

window.handleCreatePost = handleCreatePost;
window.editPostById = editPostById;
window.cancelEditPostById = cancelEditPostById;
window.submitInlinePostEdit = submitInlinePostEdit;
window.buildInlinePostEditorHtml = buildInlinePostEditorHtml;
window.deletePostById = deletePostById;
window.syncValueAfterPaste = syncValueAfterPaste;

/* ==========================================================================
   첨부파일 렌더링 · 미리보기 · 이름변경 · 삭제 · 추가첨부
   ========================================================================== */

function getFileResourceId(file) {
  return String(file?.resourceId || file?.fileId || file?.id || '').trim();
}

function renderAttachedFilesHtml(files, postId, commentId = '', readOnly = false) {
  if (!Array.isArray(files) || !files.length) return '';
  const meId = AppState.session?.userId || '';
  const isAdmin = AppState.session?.role === 'admin';

  return `<div class="attached-files-wrap">${files.map((f, idx) => {
    const resId = getFileResourceId(f);
    const slotTag = f.slot ? `<span class="pill" style="padding:1px 6px; font-size:0.68rem;">${escapeHtml(f.slot)}</span>` : '';
    const canModify = !readOnly && (isAdmin || !f.authorId || f.authorId === meId);
    const encodedFile = encodeURIComponent(JSON.stringify(f));

    return `
      <span class="attached-file-chip">
        ${slotTag}
        <span>${escapeHtml(f.name)}</span>
        <span style="color:#555; font-size:0.7rem;">(${escapeHtml(formatFileSize(f.size))})</span>
        <button type="button" class="icon-btn" title="미리보기" onclick="previewMyboxFile('${encodedFile}')">
          <svg viewBox="0 0 24 24"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
        </button>
        <button type="button" class="icon-btn dl" title="다운로드" onclick="downloadMyboxFile('${encodedFile}')">
          <svg viewBox="0 0 24 24"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
        </button>
        ${canModify && resId ? `
          <button type="button" class="icon-btn rename" title="파일 이름 변경" onclick="renameAttachedFile('${escapeHtml(postId)}', '${escapeHtml(commentId)}', ${idx})">
            <svg viewBox="0 0 24 24"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>
          </button>
          <button type="button" class="icon-btn del" title="파일 삭제" onclick="removeAttachedFile('${escapeHtml(postId)}', '${escapeHtml(commentId)}', ${idx})">
            <svg viewBox="0 0 24 24"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>
          </button>
        ` : ''}
      </span>
    `;
  }).join('')}</div>`;
}

function parseFileParam(encodedStr) {
  try {
    return JSON.parse(decodeURIComponent(encodedStr));
  } catch (_) {
    return null;
  }
}

async function previewMyboxFile(encodedStr) {
  const file = parseFileParam(encodedStr);
  if (!file) return;
  const resId = getFileResourceId(file);
  const modal = document.getElementById('filePreviewModal');
  const titleEl = document.getElementById('previewModalTitle');
  const metaEl = document.getElementById('previewModalMeta');
  const bodyEl = document.getElementById('previewModalBody');
  const dlLink = document.getElementById('previewDownloadLink');

  if (titleEl) titleEl.textContent = file.name || '파일 미리보기';
  if (metaEl) metaEl.textContent = `${file.mimeType || '알 수 없는 형식'} · ${formatFileSize(file.size)}`;
  if (bodyEl) bodyEl.innerHTML = '<span style="font-weight:800;">파일을 불러오는 중입니다...</span>';
  if (dlLink) {
    dlLink.style.display = 'none';
    dlLink.removeAttribute('href');
  }
  if (modal) modal.style.display = 'flex';

  try {
    const info = await window.callStudyApi('proxyMyboxFileContent', { fileId: resId });
    if (info.downloadUrl && dlLink) {
      dlLink.href = info.downloadUrl;
      dlLink.download = file.name || 'download';
      dlLink.style.display = 'inline-flex';
    }

    const mime = String(info.mimeType || file.mimeType || '').toLowerCase();
    const lowerName = String(file.name || '').toLowerCase();

    if (!info.base64Data) {
      bodyEl.innerHTML = `<div style="font-weight:800;">${escapeHtml(info.error || '미리보기를 지원하지 않는 용량입니다. 상단 [파일 저장] 버튼을 이용하세요.')}</div>`;
      return;
    }

    const dataUrl = `data:${mime || 'application/octet-stream'};base64,${info.base64Data}`;

    if (mime.startsWith('image/') || /\.(png|jpg|jpeg|gif|webp|bmp)$/i.test(lowerName)) {
      bodyEl.innerHTML = `<img src="${dataUrl}" alt="${escapeHtml(file.name)}" class="preview-img">`;
    } else if (mime.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|webm|aac)$/i.test(lowerName)) {
      bodyEl.innerHTML = `
        <div class="nb-audio-player">
          <div class="nb-audio-top">
            <span class="nb-audio-title">${escapeHtml(file.name)}</span>
            <span class="nb-audio-time">${escapeHtml(formatFileSize(file.size))}</span>
          </div>
          <audio controls autoplay src="${dataUrl}" style="width:100%;"></audio>
        </div>
      `;
    } else if (mime.startsWith('video/') || /\.(mp4|webm|mov|m4v)$/i.test(lowerName)) {
      bodyEl.innerHTML = `<video controls autoplay src="${dataUrl}" class="preview-video"></video>`;
    } else if (mime.startsWith('text/') || /\.(txt|md|csv|json|xml|html|js|css|log)$/i.test(lowerName)) {
      const binStr = atob(info.base64Data);
      const bytes = new Uint8Array(binStr.length);
      for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
      const decodedText = new TextDecoder('utf-8').decode(bytes);
      bodyEl.innerHTML = `<pre class="preview-text-pre">${escapeHtml(decodedText)}</pre>`;
    } else {
      bodyEl.innerHTML = `<div style="font-weight:800;">이 파일 형식은 브라우저 내 직접 미리보기를 지원하지 않습니다. 상단의 <strong>[파일 저장]</strong> 버튼을 눌러 다운로드해 주세요.</div>`;
    }
  } catch (err) {
    if (bodyEl) {
      bodyEl.innerHTML = `<div style="color:#c92a2a; font-weight:800;">${escapeHtml(err.message || '파일 미리보기 중 오류가 발생했습니다.')}</div>`;
    }
  }
}

async function downloadMyboxFile(encodedStr) {
  const file = parseFileParam(encodedStr);
  if (!file) return;
  const resId = getFileResourceId(file);
  try {
    await window.withScreenLoading('다운로드 링크 준비 중...', async () => {
      const res = await window.callStudyApi('proxyMyboxDownloadUrl', { fileId: resId });
      if (res.downloadUrl) {
        const a = document.createElement('a');
        a.href = res.downloadUrl;
        a.download = file.name || 'download';
        a.target = '_blank';
        document.body.appendChild(a);
        a.click();
        a.remove();
      }
    });
  } catch (err) {
    alert(err.message || '다운로드 URL 생성에 실패했습니다.');
  }
}

function handlePreviewBackdropClick(event) {
  if (event.target && event.target.id === 'filePreviewModal') {
    closeFilePreviewModal();
  }
}

function closeFilePreviewModal() {
  const modal = document.getElementById('filePreviewModal');
  const bodyEl = document.getElementById('previewModalBody');
  if (bodyEl) bodyEl.innerHTML = '';
  if (modal) modal.style.display = 'none';
}

function getTargetFilesArray(postId, commentId = '') {
  const post = (AppState.posts || []).find(p => String(p.id) === String(postId));
  if (!post) return [];
  if (commentId) {
    let comments = Array.isArray(post.comments) ? post.comments : [];
    if (!comments.length && typeof post.comments === 'string' && post.comments.trim()) {
      try {
        const parsed = JSON.parse(post.comments);
        if (Array.isArray(parsed)) comments = parsed;
      } catch (_) {}
    }
    const cmt = comments.find(c => String(c.id) === String(commentId));
    return Array.isArray(cmt?.files) ? [...cmt.files] : [];
  }
  return Array.isArray(post.files) ? [...post.files] : [];
}

async function renameAttachedFile(postId, commentId, fileIdx) {
  const files = getTargetFilesArray(postId, commentId);
  const target = files[fileIdx];
  if (!target) return;
  const resId = getFileResourceId(target);
  const nextName = prompt('새 파일 이름을 입력하세요:', target.name || '');
  if (!nextName || !nextName.trim() || nextName.trim() === target.name) return;

  try {
    await window.withScreenLoading('파일 이름 변경 중...', async () => {
      await window.callStudyApi('proxyMyboxRename', { resourceId: resId, name: nextName.trim() });
      files[fileIdx] = Object.assign({}, target, { name: nextName.trim() });
      await window.callStudyApi('updatePostFiles', { postId, commentId, files });
      window.updateScreenLoadingText?.('목록 새로고침 중...');
      await window.refreshPostsOnly();
      rerenderActivePostViews();
    });
  } catch (err) {
    alert(err.message || '파일 이름 변경에 실패했습니다.');
  }
}

async function removeAttachedFile(postId, commentId, fileIdx) {
  const files = getTargetFilesArray(postId, commentId);
  const target = files[fileIdx];
  if (!target) return;
  if (!confirm(`"${target.name}" 파일을 삭제하시겠습니까?`)) return;

  const resId = getFileResourceId(target);
  try {
    await window.withScreenLoading('파일 삭제 중...', async () => {
      if (resId) await window.callStudyApi('proxyMyboxDelete', { resourceId: resId });
      files.splice(fileIdx, 1);
      await window.callStudyApi('updatePostFiles', { postId, commentId, files });
      window.updateScreenLoadingText?.('목록 새로고침 중...');
      await window.refreshPostsOnly();
      rerenderActivePostViews();
    });
  } catch (err) {
    alert(err.message || '파일 삭제에 실패했습니다.');
  }
}

function triggerAppendPostFiles(postId, slot = '') {
  const inp = document.createElement('input');
  inp.type = 'file';
  inp.multiple = true;
  inp.onchange = async () => {
    const selected = Array.from(inp.files || []);
    if (!selected.length) return;
    try {
      await window.withScreenLoading('파일 추가 업로드 중...', async () => {
        const staged = selected.map(f => ({ file: f, customName: f.name, slot }));
        const newlyUploaded = await uploadStagedItemsToMybox(staged, '스터디', false);
        const currentFiles = getTargetFilesArray(postId, '');
        const merged = currentFiles.concat(newlyUploaded);
        window.updateScreenLoadingText?.('첨부 목록 저장 중...');
        await window.callStudyApi('updatePostFiles', { postId, commentId: '', files: merged });
        window.updateScreenLoadingText?.('목록 새로고침 중...');
        await window.refreshPostsOnly();
        rerenderActivePostViews();
      });
    } catch (err) {
      alert(err.message || '파일 추가 업로드에 실패했습니다.');
    }
  };
  inp.click();
}

window.renderAttachedFilesHtml = renderAttachedFilesHtml;
window.previewMyboxFile = previewMyboxFile;
window.downloadMyboxFile = downloadMyboxFile;
window.handlePreviewBackdropClick = handlePreviewBackdropClick;
window.closeFilePreviewModal = closeFilePreviewModal;
window.renameAttachedFile = renameAttachedFile;
window.removeAttachedFile = removeAttachedFile;
window.triggerAppendPostFiles = triggerAppendPostFiles;

/* ==========================================================================
   피드 및 피드 모아보기 렌더링 · 댓글 · @멘션
   ========================================================================== */

function formatMentionTextHtml(rawText) {
  const escaped = escapeHtml(rawText || '');
  return escaped.replace(/@(양승민|박은정|이인혜|문태양|이윤주)/g, '<span class="mention-tag">@$1</span>');
}

function onCommentInputMention(inputEl, postId) {
  const cmtBox = inputEl?.closest?.('.comments-box');
  const bar = cmtBox?.querySelector(`[data-mention-bar="${CSS.escape(String(postId))}"]`)
    || document.getElementById(`mentionBar_${String(postId)}`);
  if (!bar || !inputEl) return;
  const val = String(inputEl.value ?? '');
  const atIdx = val.lastIndexOf('@');
  if (atIdx >= 0 && (atIdx === 0 || /\s/.test(val[atIdx - 1]))) {
    const query = val.slice(atIdx + 1).trim();
    const matches = STUDY_MEMBERS.filter(m => !query || m.includes(query));
    if (matches.length) {
      bar.innerHTML = `<span style="font-size:0.72rem; font-weight:800;">멘션:</span>` +
        matches.map(m => `<button type="button" class="mention-pick-btn" onclick="applyMentionToComment('${escapeHtml(postId)}', '${escapeHtml(m)}', this)">@${escapeHtml(m)}</button>`).join('');
      bar.classList.add('is-show');
      return;
    }
  }
  bar.classList.remove('is-show');
}

function applyMentionToComment(postId, memberName, btnEl = null) {
  const key = String(postId);
  const cmtBox = btnEl?.closest?.('.comments-box');
  let inp = cmtBox?.querySelector(`input[data-cmt-post-id="${CSS.escape(key)}"]`) || null;
  if (!inp) {
    const allInputs = Array.from(document.querySelectorAll(`input[data-cmt-post-id="${CSS.escape(key)}"]`));
    inp = allInputs.find(isElementVisibleInFeedView)
      || allInputs[0]
      || document.getElementById(`cmtInput_${key}`);
  }
  const bar = cmtBox?.querySelector(`[data-mention-bar="${CSS.escape(key)}"]`)
    || document.getElementById(`mentionBar_${key}`);
  if (!inp) return;
  const val = String(inp.value ?? '');
  const atIdx = val.lastIndexOf('@');
  if (atIdx >= 0) {
    inp.value = `${val.slice(0, atIdx)}@${memberName} `;
  } else {
    inp.value = `${val}${val && !val.endsWith(' ') ? ' ' : ''}@${memberName} `;
  }
  if (bar) bar.classList.remove('is-show');
  inp.focus({ preventScroll: true });
}

function onCommentFileSelected(inputEl, postId) {
  const files = Array.from(inputEl?.files || []);
  if (!files.length) return;
  if (!AppState.commentStagedFiles[postId]) AppState.commentStagedFiles[postId] = [];
  files.forEach(f => AppState.commentStagedFiles[postId].push({ file: f, customName: f.name }));
  inputEl.value = '';
  renderCommentStagedChip(postId);
}

function renderCommentStagedChip(postId) {
  const key = String(postId);
  const wraps = Array.from(document.querySelectorAll(`[data-cmt-staged="${CSS.escape(key)}"]`));
  if (!wraps.length) {
    const fallback = document.getElementById(`cmtStaged_${key}`);
    if (fallback) wraps.push(fallback);
  }
  if (!wraps.length) return;
  const list = AppState.commentStagedFiles[postId] || [];
  const html = list.length
    ? list.map((it, idx) => `
      <span class="staged-file-pill" style="padding:2px 6px; font-size:0.71rem;">
        <span>${escapeHtml(it.customName)}</span>
        <button type="button" class="staged-file-remove" onclick="removeCommentStagedFile('${escapeHtml(postId)}', ${idx})">×</button>
      </span>
    `).join('')
    : '';
  wraps.forEach(wrap => { wrap.innerHTML = html; });
}

function removeCommentStagedFile(postId, idx) {
  if (!AppState.commentStagedFiles[postId]) return;
  AppState.commentStagedFiles[postId].splice(idx, 1);
  renderCommentStagedChip(postId);
}

async function handleAddComment(event, postId) {
  event.preventDefault();
  const key = String(postId);
  const formEl = event.target;
  const inp = formEl?.querySelector(`input[data-cmt-post-id="${CSS.escape(key)}"]`)
    || formEl?.querySelector('input[type="text"]')
    || document.getElementById(`cmtInput_${key}`);
  const anonEl = formEl?.querySelector('input[data-cmt-role="anon"]')
    || document.getElementById(`cmtAnon_${key}`);
  const secretEl = formEl?.querySelector('input[data-cmt-role="secret"]')
    || document.getElementById(`cmtSecret_${key}`);
  const submitBtn = formEl?.querySelector('button[type="submit"]');
  const text = String(inp?.value ?? '').trim();
  if (!text) return;

  const isAnonymous = Boolean(anonEl?.checked);
  const isSecret = Boolean(secretEl?.checked);
  const staged = AppState.commentStagedFiles[postId] || [];

  if (submitBtn) submitBtn.disabled = true;

  try {
    await window.withScreenLoading('댓글 등록 중...', async () => {
      const uploadedFiles = staged.length
        ? await uploadStagedItemsToMybox(staged, '댓글첨부', isAnonymous)
        : [];

      window.updateScreenLoadingText?.('댓글 등록 중...');
      await window.callStudyApi('addComment', {
        postId,
        text,
        isAnonymous,
        isSecret,
        files: uploadedFiles
      });

      if (inp) inp.value = '';
      if (anonEl) anonEl.checked = false;
      if (secretEl) secretEl.checked = false;
      AppState.commentStagedFiles[postId] = [];
      renderCommentStagedChip(postId);

      window.updateScreenLoadingText?.('목록 새로고침 중...');
      await window.refreshPostsOnly();
      rerenderActivePostViews();
    });
  } catch (err) {
    alert(err.message || '댓글 등록에 실패했습니다.');
  } finally {
    if (submitBtn && submitBtn.isConnected) submitBtn.disabled = false;
  }
}

function buildStandardPostCardHtml(post, options = {}) {
  const category = String(post?.category || '').trim();
  const viewContext = String(options.viewContext || 'feed').trim();
  if (category === '질문' && typeof window.buildQuestionCardHtml === 'function') {
    return window.buildQuestionCardHtml(post, viewContext);
  }

  const cmtDomKey = viewContext === 'feed'
    ? String(post.id)
    : `${viewContext}__${String(post.id)}`;
  const showComposerTools = options.showComposerTools !== false;
  const authorDisplay = post.isAnonymous ? '익명' : (post.author || post.authorId || '스터디원');
  const meId = AppState.session?.userId || '';
  const isOwnerOrAdmin = AppState.session?.role === 'admin' || (meId && post.authorId === meId);
  const isEditingThisPost = String(AppState.editingPostId || '') === String(post.id);

  const catClass = category === '질문' ? 'question' : (category === '스터디' ? 'study' : '');
  const { displayRound, isAutoRound, savedRound } = resolvePostScheduleDisplay(post);
  const roundTitleAttr = (isAutoRound && savedRound && savedRound !== displayRound)
    ? ` title="연결 일정 기준 자동 계산 (저장값: ${escapeHtml(savedRound)})"`
    : (isAutoRound ? ' title="연결 일정 기준 자동 계산됨"' : '');
  const roundPill = displayRound
    ? `<span class="pill round"${roundTitleAttr}>${escapeHtml(displayRound)}</span>`
    : '';
  const splitPill = post.memberSplit ? `<span class="pill split">멤버구분</span>` : '';
  const anonPill = post.isAnonymous ? `<span class="pill anon">익명</span>` : '';
  const schBadgeHtml = renderPostScheduleBadgesHtml(post);

  const comments = Array.isArray(post.comments) ? post.comments : [];
  const commentsHtml = comments.map(c => {
    const cAuthor = c.isAnonymous ? '익명' : (c.author || c.authorId || '스터디원');
    const secretBadge = c.isSecret ? `<span class="pill secret" style="margin-left:4px;">비밀</span>` : '';
    const cFilesHtml = c.canView ? renderAttachedFilesHtml(c.files || [], post.id, c.id, !c.canView) : '';
    return `
      <div class="comment-item">
        <div style="display:flex; justify-content:space-between; gap:8px; margin-bottom:2px;">
          <span><strong>${escapeHtml(cAuthor)}</strong>${secretBadge}</span>
          <span style="font-size:0.72rem; color:#666;">${escapeHtml(c.createdAt || '')}</span>
        </div>
        <div>${c.canView ? formatMentionTextHtml(c.text) : escapeHtml(c.text)}</div>
        ${cFilesHtml}
      </div>
    `;
  }).join('');

  const memberFourBoxFallbackHtml = category === '질문' ? `
    <div class="q-members-wrap">
      <div class="q-members-header"><span>스터디원 5인 답변</span></div>
      <div class="q-members-grid">
        ${STUDY_MEMBERS.map(member => {
          const editorId = typeof window.getQuestionEditorId === 'function'
            ? window.getQuestionEditorId(post.id, member, viewContext)
            : `qAnsEditor_${CSS.escape(cmtDomKey)}_${CSS.escape(member)}`;
          return `
            <div class="q-member-card">
              <div class="q-member-head"><span class="pill">${escapeHtml(member)}</span></div>
              <textarea id="${escapeHtml(editorId)}" data-q-post-id="${escapeHtml(String(post.id))}" data-q-member="${escapeHtml(member)}" rows="2" onpaste="syncValueAfterPaste(event, this)" placeholder="${escapeHtml(member)} 답변 작성·수정..." style="font-size:0.8rem; padding:6px 8px;"></textarea>
              <button type="button" class="btn sm green" onclick="window.saveMemberQuestionAnswer?.('${escapeHtml(String(post.id))}', '${escapeHtml(member)}', event, this)">${escapeHtml(member)} 답변 저장</button>
            </div>
          `;
        }).join('')}
      </div>
    </div>
  ` : '';

  const appendAndCommentHtml = showComposerTools ? `
    <div class="post-append-box">
      <button type="button" class="btn sm" onclick="triggerAppendPostFiles('${escapeHtml(post.id)}', '')">+ 파일 추가</button>
      <button type="button" class="btn sm" style="background:#ffd8a8;" onclick="openVoiceRecorderModal({ targetType: 'post', postId: '${escapeHtml(post.id)}' })">녹음 추가</button>
    </div>
    <div class="comments-box">
      ${commentsHtml || '<span style="font-size:0.76rem; color:#666; font-weight:700;">아직 댓글이 없습니다.</span>'}
      <form class="comment-form" onsubmit="handleAddComment(event, '${escapeHtml(post.id)}')">
        <input type="text" id="cmtInput_${escapeHtml(cmtDomKey)}" data-cmt-post-id="${escapeHtml(post.id)}" placeholder="@이름 멘션 및 댓글 입력..." oninput="onCommentInputMention(this, '${escapeHtml(post.id)}')" onpaste="syncValueAfterPaste(event, this, () => onCommentInputMention(this, '${escapeHtml(post.id)}'))" required>
        <label class="chk-label" style="font-size:0.76rem;"><input type="checkbox" id="cmtAnon_${escapeHtml(cmtDomKey)}" data-cmt-role="anon"><span>익명</span></label>
        <label class="chk-label" style="font-size:0.76rem;"><input type="checkbox" id="cmtSecret_${escapeHtml(cmtDomKey)}" data-cmt-role="secret"><span>비밀</span></label>
        <button type="submit" class="btn sm cyan">등록</button>
        <div class="comment-file-row">
          <button type="button" class="btn sm" style="padding:2px 8px; font-size:0.72rem;" onclick="this.closest('form')?.querySelector('input[type=file]')?.click()">+ 파일</button>
          <button type="button" class="btn sm" style="padding:2px 8px; font-size:0.72rem; background:#ffd8a8;" onclick="openVoiceRecorderModal({ targetType: 'comment', postId: '${escapeHtml(post.id)}' })">녹음</button>
          <input type="file" id="cmtFileInp_${escapeHtml(cmtDomKey)}" class="sr-file-input" multiple onchange="onCommentFileSelected(this, '${escapeHtml(post.id)}')">
          <span id="cmtStaged_${escapeHtml(cmtDomKey)}" data-cmt-staged="${escapeHtml(post.id)}" style="display:inline-flex; flex-wrap:wrap; gap:4px;"></span>
        </div>
      </form>
      <div class="mention-suggest-bar" id="mentionBar_${escapeHtml(cmtDomKey)}" data-mention-bar="${escapeHtml(post.id)}"></div>
    </div>
  ` : `<div class="comments-box">${commentsHtml || '<span style="font-size:0.76rem; color:#666; font-weight:700;">댓글 없음</span>'}</div>`;

  const postBodyOrEditorHtml = isEditingThisPost
    ? buildInlinePostEditorHtml(post, viewContext)
    : `
      <div class="post-title">${escapeHtml(post.title || '')}</div>
      <div class="post-body">${formatMentionTextHtml(post.content || '')}</div>
    `;

  return `
    <article class="post-card" data-post-card-id="${escapeHtml(post.id)}" data-card-context="${escapeHtml(viewContext)}">
      <div class="post-top">
        <div class="row-actions" style="gap:5px;">
          <span class="pill ${catClass}">${escapeHtml(category || '면접')}</span>
          ${roundPill}
          ${splitPill}
          ${anonPill}
          <span style="font-size:0.78rem; font-weight:800;">${escapeHtml(authorDisplay)}</span>
          <span style="font-size:0.74rem; font-weight:700; color:#555;">${escapeHtml(post.createdAt || '')}</span>
          ${schBadgeHtml}
        </div>
        ${isOwnerOrAdmin ? `
          <div class="row-actions" style="gap:4px;">
            <button type="button" class="btn sm" style="padding:2px 8px; font-size:0.72rem;" onclick="editPostById('${escapeHtml(post.id)}')">수정</button>
            <button type="button" class="btn sm red" style="padding:2px 8px; font-size:0.72rem;" onclick="deletePostById('${escapeHtml(post.id)}')">삭제</button>
          </div>
        ` : ''}
      </div>
      ${postBodyOrEditorHtml}
      ${renderAttachedFilesHtml(post.files || [], post.id, '', false)}
      ${memberFourBoxFallbackHtml}
      ${appendAndCommentHtml}
    </article>
  `;
}

function filterFeed(cat, btnEl) {
  AppState.feedCategory = cat;
  document.querySelectorAll('[data-cat]').forEach(b => b.classList.toggle('is-active', b.dataset.cat === cat));
  if (btnEl) btnEl.classList.add('is-active');
  renderFeed();
}

function renderFeed() {
  const listEl = document.getElementById('feedList');
  if (!listEl) return;
  const cat = String(AppState.feedCategory || 'ALL').trim();
  const filtered = (AppState.posts || []).filter(p => cat === 'ALL' || String(p?.category || '').trim() === cat);
  if (!filtered.length) {
    listEl.innerHTML = '<div class="post-card">표시할 게시물이 없습니다.</div>';
    return;
  }
  listEl.innerHTML = filtered.map(p => buildStandardPostCardHtml(p, { showComposerTools: true, viewContext: 'feed' })).join('');
}

function filterFeedOnly(cat, btnEl) {
  AppState.feedOnlyCategory = cat;
  document.querySelectorAll('[data-feedonly-cat]').forEach(b => b.classList.toggle('is-active', b.dataset.feedonlyCat === cat));
  if (btnEl) btnEl.classList.add('is-active');
  renderFeedOnly();
}

function renderFeedOnly() {
  const listEl = document.getElementById('feedOnlyList');
  if (!listEl) return;
  const cat = String(AppState.feedOnlyCategory || 'ALL').trim();
  const filtered = (AppState.posts || []).filter(p => cat === 'ALL' || String(p?.category || '').trim() === cat);
  if (!filtered.length) {
    listEl.innerHTML = '<div class="post-card">피드 게시글이 없습니다.</div>';
    return;
  }
  listEl.innerHTML = filtered.map(p => buildStandardPostCardHtml(p, { showComposerTools: true, viewContext: 'feedOnly' })).join('');
}

window.filterFeed = filterFeed;
window.renderFeed = renderFeed;
window.filterFeedOnly = filterFeedOnly;
window.renderFeedOnly = renderFeedOnly;
window.handleAddComment = handleAddComment;
window.onCommentInputMention = onCommentInputMention;
window.applyMentionToComment = applyMentionToComment;
window.onCommentFileSelected = onCommentFileSelected;
window.renderCommentStagedChip = renderCommentStagedChip;
window.removeCommentStagedFile = removeCommentStagedFile;
window.buildStandardPostCardHtml = buildStandardPostCardHtml;

/* ==========================================================================
   작성자별 개인 저장용 메모 & 개인별 임시 메모
   ========================================================================== */

function getActiveMemoOwnerId() {
  const s = AppState.session || window.ImyongHub?.getSession?.() || {};
  return String(s.userId || s.name || '').trim();
}

function getScopedMemoCacheKey(ownerId) {
  if (typeof window.getScopedCacheKeys === 'function') {
    return window.getScopedCacheKeys().memosKey;
  }
  return `personal_memos_v1__${ownerId}`;
}

function writeScopedMemoCache(ownerId, bundle) {
  if (!ownerId) return;
  try {
    localStorage.setItem(getScopedMemoCacheKey(ownerId), JSON.stringify(bundle));
  } catch (_) {}
}

function getOwnedMemosOnly() {
  const ownerId = getActiveMemoOwnerId();
  if (!ownerId) return [];
  return (AppState.memos || []).filter(m => {
    const mOwner = String(m?.ownerId || m?.userId || m?.authorId || '').trim();
    return !mOwner || mOwner === ownerId;
  });
}

function getOwnedTempMemosOnly() {
  const ownerId = getActiveMemoOwnerId();
  if (!ownerId) return [];
  return (AppState.tempMemos || []).filter(t => {
    const tOwner = String(t?.ownerId || t?.userId || t?.authorId || '').trim();
    return !tOwner || tOwner === ownerId;
  });
}

async function persistPersonalMemos() {
  const ownerId = getActiveMemoOwnerId();
  if (!ownerId) {
    throw new Error('로그인 사용자 정보를 확인할 수 없어 메모를 저장할 수 없습니다.');
  }

  const ownedMemos = getOwnedMemosOnly().map(m => Object.assign({}, m, { ownerId }));
  const ownedTempMemos = getOwnedTempMemosOnly().map(t => Object.assign({}, t, { ownerId }));
  AppState.memos = ownedMemos;
  AppState.tempMemos = ownedTempMemos;

  const bundle = { ownerId, memos: ownedMemos, tempMemos: ownedTempMemos };
  writeScopedMemoCache(ownerId, bundle);

  const hub = window.ImyongHub;
  if (hub && typeof hub.saveUserDataKey === 'function') {
    await hub.saveUserDataKey(PERSONAL_MEMOS_DATA_KEY, bundle);
    return;
  }

  await window.callStudyApi('saveUserData', {
    dataKey: PERSONAL_MEMOS_DATA_KEY,
    ownerUserId: ownerId,
    data: bundle
  });
}

window.persistPersonalMemos = persistPersonalMemos;

async function handleAddMemo(event) {
  event.preventDefault();
  const ownerId = getActiveMemoOwnerId();
  if (!ownerId) {
    alert('로그인 후 개인 메모를 작성해 주세요.');
    return;
  }

  const titleEl = document.getElementById('memoTitle');
  const bodyEl = document.getElementById('memoBody');
  const title = String(titleEl?.value ?? '').trim();
  const body = String(bodyEl?.value ?? '').trim();
  if (!title || !body) return;

  AppState.memos = getOwnedMemosOnly();
  AppState.memos.unshift({
    id: `memo_${Date.now()}`,
    ownerId,
    title,
    body,
    createdAt: new Date().toLocaleString('ko-KR')
  });

  if (titleEl) titleEl.value = '';
  if (bodyEl) bodyEl.value = '';
  renderMemos();
  window.renderQuestionModalSidePanels?.();

  try {
    await persistPersonalMemos();
  } catch (err) {
    alert(err.message || '개인 메모 저장에 실패했습니다.');
  }
}

async function deleteMemo(memoId) {
  const ownerId = getActiveMemoOwnerId();
  if (!ownerId) return;

  AppState.memos = getOwnedMemosOnly().filter(m => m.id !== memoId);
  if (AppState.editingMemoState?.kind === 'memo' && String(AppState.editingMemoState.idOrIndex) === String(memoId)) {
    AppState.editingMemoState = { kind: null, idOrIndex: null };
  }
  renderMemos();
  window.renderQuestionModalSidePanels?.();
  try {
    await persistPersonalMemos();
  } catch (err) {
    alert(err.message || '개인 메모 삭제에 실패했습니다.');
  }
}

function renderMemos() {
  const listEl = document.getElementById('memoList');
  if (!listEl) return;
  const list = getOwnedMemosOnly();
  if (!list.length) {
    listEl.innerHTML = '<div style="font-size:0.78rem; font-weight:700; color:#666;">저장된 개인 메모가 없습니다.</div>';
    return;
  }
  listEl.innerHTML = list.map((m, idx) => `
    <div class="memo-item" data-memo-id="${escapeHtml(m.id)}" data-memo-index="${idx}">
      <div style="display:flex; justify-content:space-between; align-items:center; gap:6px;">
        <strong style="font-size:0.86rem;">${escapeHtml(m.title)}</strong>
        <div class="row-actions" style="gap:4px;">
          <button type="button" class="btn sm js-edit-memo-btn" data-edit-memo-id="${escapeHtml(m.id)}" data-memo-index="${idx}" style="padding:2px 6px; font-size:0.7rem;" onclick="window.startEditMemo?.('memo', '${escapeHtml(m.id)}')">수정</button>
          <button type="button" class="btn sm red" style="padding:2px 6px; font-size:0.7rem;" onclick="deleteMemo('${escapeHtml(m.id)}')">삭제</button>
        </div>
      </div>
      <div style="font-size:0.8rem; font-weight:600; white-space:pre-line;">${escapeHtml(m.text ?? m.content ?? m.body ?? '')}</div>
      <span style="font-size:0.7rem; color:#666; font-weight:700;">${escapeHtml(m.createdAt || '')}</span>
    </div>
  `).join('');
  window.renderMemoEditEditors?.();
}

async function handleAddTempMemo(event) {
  event.preventDefault();
  const ownerId = getActiveMemoOwnerId();
  if (!ownerId) {
    alert('로그인 후 임시 메모를 작성해 주세요.');
    return;
  }

  const inp = document.getElementById('tempMemoInput');
  const text = String(inp?.value ?? '').trim();
  if (!text) return;

  AppState.tempMemos = getOwnedTempMemosOnly();
  AppState.tempMemos.unshift({
    id: `tmemo_${Date.now()}`,
    ownerId,
    text,
    createdAt: new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })
  });
  if (inp) inp.value = '';
  renderTempMemos();
  window.renderQuestionModalSidePanels?.();

  try {
    await persistPersonalMemos();
  } catch (err) {
    console.warn('임시 메모 저장 경고:', err);
  }
}

async function deleteTempMemo(id) {
  const ownerId = getActiveMemoOwnerId();
  if (!ownerId) return;

  AppState.tempMemos = getOwnedTempMemosOnly().filter(t => t.id !== id);
  if (AppState.editingMemoState?.kind === 'temp' && String(AppState.editingMemoState.idOrIndex) === String(id)) {
    AppState.editingMemoState = { kind: null, idOrIndex: null };
  }
  renderTempMemos();
  window.renderQuestionModalSidePanels?.();
  try {
    await persistPersonalMemos();
  } catch (_) {}
}

async function clearAllTempMemos() {
  const ownerId = getActiveMemoOwnerId();
  if (!ownerId) return;

  const owned = getOwnedTempMemosOnly();
  if (!owned.length) return;
  if (!confirm('임시 메모를 모두 비우시겠습니까?')) return;
  AppState.tempMemos = [];
  if (AppState.editingMemoState?.kind === 'temp') {
    AppState.editingMemoState = { kind: null, idOrIndex: null };
  }
  renderTempMemos();
  window.renderQuestionModalSidePanels?.();
  try {
    await persistPersonalMemos();
  } catch (_) {}
}

function renderTempMemos() {
  const listEl = document.getElementById('tempMemoList');
  if (!listEl) return;
  const list = getOwnedTempMemosOnly();
  if (!list.length) {
    listEl.innerHTML = '<div style="font-size:0.76rem; font-weight:700; color:#666;">임시 메모가 비어 있습니다.</div>';
    return;
  }
  listEl.innerHTML = list.map((t, idx) => `
    <div class="temp-memo-box" data-memo-id="${escapeHtml(t.id)}" data-memo-index="${idx}">
      <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:6px;">
        <span style="font-size:0.8rem; font-weight:700; white-space:pre-line;">${escapeHtml(t.text ?? t.content ?? '')}</span>
        <div class="row-actions" style="gap:4px;">
          <button type="button" class="btn sm js-edit-temp-memo-btn" data-edit-temp-memo-id="${escapeHtml(t.id)}" data-memo-index="${idx}" style="padding:1px 6px; font-size:0.68rem;" onclick="window.startEditMemo?.('temp', '${escapeHtml(t.id)}')">수정</button>
          <button type="button" class="btn sm red" style="padding:1px 6px; font-size:0.68rem;" onclick="deleteTempMemo('${escapeHtml(t.id)}')">×</button>
        </div>
      </div>
      <span style="font-size:0.69rem; color:#666; font-weight:700;">${escapeHtml(t.createdAt || '')}</span>
    </div>
  `).join('');
  window.renderMemoEditEditors?.();
}

window.handleAddMemo = handleAddMemo;
window.deleteMemo = deleteMemo;
window.renderMemos = renderMemos;
window.handleAddTempMemo = handleAddTempMemo;
window.deleteTempMemo = deleteTempMemo;
window.clearAllTempMemos = clearAllTempMemos;
window.renderTempMemos = renderTempMemos;
