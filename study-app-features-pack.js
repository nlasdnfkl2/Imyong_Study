/* ==========================================================================
   study-app-features-pack.js
   - 질문 분류 필터(상태/회차/미답변/검색)
   - 특정 질문 문제지 인쇄(답안 포함·제외 옵션 + 인쇄 미리보기/출력)
   - '개구리' 텍스트 초록색 + 요란한 강조 효과
   - '문 교사/박 교사/이 교사/양 교사' 및 2글자 이름 굵게 처리
   - 질문 답변 달성도 개인별 표시
   ========================================================================== */

(function () {
  if (window.__studyFeaturesPackInstalled) return;
  window.__studyFeaturesPackInstalled = true;

  const FeatureState = {
    statusFilter: 'ALL',     // 'ALL' | 'current' | 'upcoming' | 'past' | 'unanswered'
    roundFilter: 'ALL',      // 'ALL' | '1회차' ...
    memberFilter: 'ALL',     // 'ALL' | '양승민' | '박은정' | '이인혜' | '문태양'
    searchQuery: '',
    printModalPostId: '',
    printIncludeAnswers: false,
    printIncludeFeedbackLines: true
  };

  window.StudyFeatureState = FeatureState;

  /* ------------------------------------------------------------------------
     1. 스타일 주입 (개구리 요란한 효과 + 달성도 바 + 인쇄 스타일)
     ------------------------------------------------------------------------ */
  function injectFeatureStyles() {
    if (document.getElementById('studyFeaturesPackStyle')) return;
    const style = document.createElement('style');
    style.id = 'studyFeaturesPackStyle';
    style.textContent = `
      .q-feature-toolbar {
        display: flex;
        flex-direction: column;
        gap: 10px;
        padding: 12px;
        margin-bottom: 12px;
        background: #fff;
        border: 2px solid var(--black, #111);
        box-shadow: 3px 3px 0 var(--black, #111);
      }
      .q-filter-row {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        align-items: center;
      }
      .q-achievement-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
        gap: 8px;
      }
      .q-ach-card {
        padding: 8px 10px;
        border: 1.5px solid var(--black, #111);
        background: #f8fafc;
        display: flex;
        flex-direction: column;
        gap: 5px;
      }
      .q-ach-head {
        display: flex;
        justify-content: space-between;
        align-items: center;
        font-size: 0.8rem;
        font-weight: 900;
      }
      .q-ach-bar {
        width: 100%;
        height: 8px;
        background: #e2e8f0;
        border: 1px solid var(--black, #111);
        overflow: hidden;
      }
      .q-ach-fill {
        height: 100%;
        background: #16a34a;
        transition: width 0.25s ease;
      }
      .teacher-name-bold {
        font-weight: 900;
        color: #0f172a;
        background: rgba(250, 204, 21, 0.28);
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
      .q-print-modal-backdrop {
        position: fixed;
        inset: 0;
        z-index: 100000;
        background: rgba(0, 0, 0, 0.55);
        display: none;
        align-items: center;
        justify-content: center;
        padding: 16px;
      }
      .q-print-modal-backdrop.is-open {
        display: flex;
      }
      .q-print-sheet {
        width: min(820px, 100%);
        max-height: 90vh;
        overflow: auto;
        background: #fff;
        border: 3px solid #111;
        box-shadow: 8px 8px 0 #111;
        padding: 20px;
      }
      @media print {
        body.q-printing-worksheet > *:not(#qWorksheetPrintModal) {
          display: none !important;
        }
        #qWorksheetPrintModal {
          position: static !important;
          background: none !important;
          padding: 0 !important;
        }
        .q-print-controls {
          display: none !important;
        }
        .q-print-sheet {
          border: none !important;
          box-shadow: none !important;
          max-height: none !important;
          width: 100% !important;
          padding: 0 !important;
        }
        .frog-loud-effect {
          animation: none !important;
          box-shadow: none !important;
          background: #dcfce7 !important;
          color: #14532d !important;
        }
      }
    `;
    document.head.appendChild(style);
  }

  /* ------------------------------------------------------------------------
     2. 텍스트 데코레이터 (교사 2글자 굵게 + 개구리 요란한 효과)
     ------------------------------------------------------------------------ */
  const ESC_AMP = '&amp;';
  const ESC_LT = '&lt;';
  const ESC_GT = '&gt;';
  const ESC_QUOT = '&quot;';
  const ESC_APOS = '&#39;';

  function escapeForRichText(str) {
    return String(str ?? '')
      .replace(/&/g, ESC_AMP)
      .replace(/</g, ESC_LT)
      .replace(/>/g, ESC_GT)
      .replace(/"/g, ESC_QUOT)
      .replace(/'/g, ESC_APOS);
  }

  function decorateStudyRichText(rawText) {
    const tokens = [];
    const stash = (html) => {
      const idx = tokens.length;
      tokens.push(html);
      return `\u0000TOK${idx}\u0000`;
    };

    let text = String(rawText ?? '');

    // (a) @멘션 보존
    text = text.replace(/@(양승민|박은정|이인혜|문태양)/g, (_, name) =>
      stash(`<span class="mention-tag">@${escapeForRichText(name)}</span>`)
    );

    // (b) '개구리' 텍스트 초록색 + 요란한 효과
    text = text.replace(/개구리/g, (match) =>
      stash(`<span class="frog-loud-effect">🐸 ${escapeForRichText(match)}</span>`)
    );

    // (c) '문 교사 / 박 교사 / 이 교사 / 양 교사' 및 2글자 이름/호칭 굵게 처리
    //     예: "문 교사", "문교사", "문 쌤", "문선생" / 단어 경계 기반 2글자 "문", "박", "이", "양"
    text = text.replace(/(문|박|이|양)\s*(교사|선생님|선생|쌤)/g, (match) =>
      stash(`<strong class="teacher-name-bold">${escapeForRichText(match)}</strong>`)
    );

    text = text.replace(/(^|[\s([{"'“‘·,:/-])(문교|박교|이교|양교|문샘|박샘|이샘|양샘)(?=$|[\s)\]}>"'”’.,!?;:/-])/g,
      (_, prefix, twoChar) => `${prefix}${stash(`<strong class="teacher-name-bold">${escapeForRichText(twoChar)}</strong>`)}`
    );

    // 기존 STUDY_MEMBERS 4글자 이름 중 앞 2글자 강조 요청 대응:
    // "문 교사, 박 교사, 이 교사, 양 교사 및 멤버 이름 2글자에 대해서는 굵게 처리"
    // 성씨 1글자 + 이름 첫 글자(2글자 약칭) 또는 '문 교사' 형태가 아닌 단독 2글자 표기 강조
    text = text.replace(/(^|[\s([{"'“‘·,:/-])(문태|박은|이인|양승)(?=$|[\s)\]}>"'”’.,!?;:/-])/g,
      (_, prefix, twoChar) => `${prefix}${stash(`<strong class="teacher-name-bold">${escapeForRichText(twoChar)}</strong>`)}`
    );

    // 나머지 일반 텍스트 이스케이프 후 토큰 복원
    let escaped = escapeForRichText(text);
    escaped = escaped.replace(/\u0000TOK(\d+)\u0000/g, (_, idx) => tokens[Number(idx)] || '');
    return escaped;
  }

  window.decorateStudyRichText = decorateStudyRichText;

  /* ------------------------------------------------------------------------
     3. 개인별 질문 답변 달성도 계산
     ------------------------------------------------------------------------ */
  function computeMemberAchievement(questions) {
    const members = Array.isArray(window.STUDY_MEMBERS)
      ? window.STUDY_MEMBERS
      : ['양승민', '박은정', '이인혜', '문태양'];
    const totalQ = questions.length;

    return members.map((member) => {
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
      const rate = totalQ > 0 ? Math.round((done / totalQ) * 100) : 0;
      return { member, done, total: totalQ, rate };
    });
  }

  function renderAchievementHtml(questions) {
    const stats = computeMemberAchievement(questions);
    return `
      <div class="q-achievement-grid">
        ${stats.map((s) => `
          <div class="q-ach-card">
            <div class="q-ach-head">
              <span>${decorateStudyRichText(s.member)}</span>
              <span>${s.done}/${s.total} (${s.rate}%)</span>
            </div>
            <div class="q-ach-bar">
              <div class="q-ach-fill" style="width:${s.rate}%;"></div>
            </div>
          </div>
        `).join('')}
      </div>
    `;
  }

  /* ------------------------------------------------------------------------
     4. 질문 분류 툴바 & 필터링
     ------------------------------------------------------------------------ */
  function getQuestionRoundLabel(q) {
    if (typeof window.resolveQuestionComputedRound === 'function') {
      const r = window.resolveQuestionComputedRound(q);
      if (r) return String(r).trim();
    }
    return String(q?.sessionRound || '').trim();
  }

  function isQuestionUnansweredForFilter(q, memberFilter) {
    const parsed = typeof window.parseQuestionAnswersAndFeedback === 'function'
      ? window.parseQuestionAnswersAndFeedback(q)
      : { answersByMember: {} };
    const members = Array.isArray(window.STUDY_MEMBERS)
      ? window.STUDY_MEMBERS
      : ['양승민', '박은정', '이인혜', '문태양'];

    const targets = memberFilter && memberFilter !== 'ALL' ? [memberFilter] : members;
    return targets.some((m) => {
      const ans = parsed.answersByMember?.[m];
      const hasText = Boolean(String(ans?.text || '').trim());
      const hasFiles = Array.isArray(ans?.files) && ans.files.length > 0;
      return !hasText && !hasFiles;
    });
  }

  function ensureQuestionToolbar(listEl, allQuestions) {
    let toolbar = document.getElementById('qFeatureToolbar');
    if (!toolbar) {
      toolbar = document.createElement('div');
      toolbar.id = 'qFeatureToolbar';
      toolbar.className = 'q-feature-toolbar';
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
      ['unanswered', '미답변 포함']
    ];

    toolbar.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
        <strong style="font-size:0.9rem;">질문 분류 및 개인별 답변 달성도</strong>
        <span style="font-size:0.75rem; font-weight:800; color:#475569;">총 ${allQuestions.length}문항</span>
      </div>
      ${renderAchievementHtml(allQuestions)}
      <div class="q-filter-row">
        ${statusButtons.map(([key, label]) => `
          <button type="button" class="btn sm ${FeatureState.statusFilter === key ? 'is-active green' : ''}"
            onclick="window.setQuestionFeatureFilter('status', '${key}')">${label}</button>
        `).join('')}
        <select onchange="window.setQuestionFeatureFilter('round', this.value)" style="font-size:0.78rem; padding:4px 8px;">
          <option value="ALL">전체 회차</option>
          ${rounds.map((r) => `<option value="${escapeForRichText(r)}" ${FeatureState.roundFilter === r ? 'selected' : ''}>${escapeForRichText(r)}</option>`).join('')}
        </select>
        <select onchange="window.setQuestionFeatureFilter('member', this.value)" style="font-size:0.78rem; padding:4px 8px;">
          <option value="ALL">미답변 기준: 전체 멤버</option>
          ${members.map((m) => `<option value="${escapeForRichText(m)}" ${FeatureState.memberFilter === m ? 'selected' : ''}>${escapeForRichText(m)}</option>`).join('')}
        </select>
        <input type="search" value="${escapeForRichText(FeatureState.searchQuery)}"
          placeholder="질문 제목/내용 검색..."
          oninput="window.setQuestionFeatureFilter('search', this.value)"
          style="flex:1 1 160px; font-size:0.78rem; padding:4px 8px;">
      </div>
    `;
  }

  window.setQuestionFeatureFilter = function setQuestionFeatureFilter(kind, value) {
    if (kind === 'status') FeatureState.statusFilter = value;
    if (kind === 'round') FeatureState.roundFilter = value;
    if (kind === 'member') FeatureState.memberFilter = value;
    if (kind === 'search') FeatureState.searchQuery = String(value || '');
    window.renderQuestionsOnly?.();
  };

  /* ------------------------------------------------------------------------
     5. 특정 질문 문제지 인쇄 모달
     ------------------------------------------------------------------------ */
  function ensurePrintModalDom() {
    let modal = document.getElementById('qWorksheetPrintModal');
    if (modal) return modal;

    modal = document.createElement('div');
    modal.id = 'qWorksheetPrintModal';
    modal.className = 'q-print-modal-backdrop';
    modal.innerHTML = `
      <div class="q-print-sheet">
        <div class="q-print-controls" style="display:flex; flex-wrap:wrap; justify-content:space-between; gap:8px; margin-bottom:14px; padding-bottom:10px; border-bottom:2px solid #111;">
          <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
            <label style="font-size:0.8rem; font-weight:800;">
              <input type="checkbox" id="qPrintIncludeAnswersChk" onchange="window.toggleWorksheetPrintOption('answers', this.checked)"> 답안 포함
            </label>
            <label style="font-size:0.8rem; font-weight:800;">
              <input type="checkbox" id="qPrintIncludeFbChk" checked onchange="window.toggleWorksheetPrintOption('feedback', this.checked)"> 피드백란 포함
            </label>
          </div>
          <div style="display:flex; gap:6px;">
            <button type="button" class="btn sm green" onclick="window.print()">인쇄하기</button>
            <button type="button" class="btn sm" onclick="window.closeQuestionWorksheetModal()">닫기</button>
          </div>
        </div>
        <div id="qWorksheetPrintBody"></div>
      </div>
    `;
    document.body.appendChild(modal);
    return modal;
  }

  function renderWorksheetPrintBody() {
    const post = (window.AppState?.posts || []).find((p) => String(p.id) === String(FeatureState.printModalPostId));
    const bodyEl = document.getElementById('qWorksheetPrintBody');
    if (!post || !bodyEl) return;

    const members = Array.isArray(window.STUDY_MEMBERS)
      ? window.STUDY_MEMBERS
      : ['양승민', '박은정', '이인혜', '문태양'];
    const parsed = typeof window.parseQuestionAnswersAndFeedback === 'function'
      ? window.parseQuestionAnswersAndFeedback(post)
      : { answersByMember: {}, fbByMember: {} };
    const roundLabel = getQuestionRoundLabel(post);
    const dateLabel = typeof window.getEffectiveQuestionDate === 'function'
      ? window.getEffectiveQuestionDate(post)
      : (post.scheduleDate || '');

    bodyEl.innerHTML = `
      <div style="border-bottom:2.5px solid #111; padding-bottom:10px; margin-bottom:14px;">
        <div style="font-size:0.8rem; font-weight:800; color:#475569;">
          면접 스터디 문제지 ${roundLabel ? `· ${escapeForRichText(roundLabel)}` : ''} ${dateLabel ? `· ${escapeForRichText(dateLabel)}` : ''}
        </div>
        <h2 style="margin:6px 0 0; font-size:1.25rem;">Q. ${decorateStudyRichText(post.title || '면접 질문')}</h2>
      </div>
      <div style="font-size:0.98rem; line-height:1.7; margin-bottom:18px; white-space:pre-line;">
        ${decorateStudyRichText(post.content || '')}
      </div>
      <div style="display:flex; flex-direction:column; gap:12px;">
        ${members.map((m) => {
          const ans = parsed.answersByMember?.[m];
          const fbs = parsed.fbByMember?.[m] || [];
          return `
            <div style="border:1.5px solid #111; padding:10px;">
              <div style="font-weight:900; margin-bottom:6px;">${decorateStudyRichText(m)} 답안</div>
              <div style="min-height:${FeatureState.printIncludeAnswers ? 'auto' : '76px'}; font-size:0.9rem; line-height:1.6; white-space:pre-line;">
                ${FeatureState.printIncludeAnswers
                  ? (ans?.text ? decorateStudyRichText(ans.text) : '<span style="color:#64748b;">(미작성)</span>')
                  : '<span style="color:#94a3b8;">작성란</span>'}
              </div>
              ${FeatureState.printIncludeFeedbackLines ? `
                <div style="margin-top:8px; padding-top:6px; border-top:1px dashed #94a3b8; font-size:0.8rem; color:#334155;">
                  피드백: ${fbs.length ? fbs.map((f) => decorateStudyRichText(f.text)).join(' / ') : '______________________________'}
                </div>
              ` : ''}
            </div>
          `;
        }).join('')}
      </div>
    `;
  }

  window.openQuestionWorksheetModal = function openQuestionWorksheetModal(postId) {
    FeatureState.printModalPostId = String(postId || '');
    const modal = ensurePrintModalDom();
    const ansChk = document.getElementById('qPrintIncludeAnswersChk');
    const fbChk = document.getElementById('qPrintIncludeFbChk');
    if (ansChk) ansChk.checked = Boolean(FeatureState.printIncludeAnswers);
    if (fbChk) fbChk.checked = Boolean(FeatureState.printIncludeFeedbackLines);
    renderWorksheetPrintBody();
    modal.classList.add('is-open');
    document.body.classList.add('q-printing-worksheet');
  };

  window.closeQuestionWorksheetModal = function closeQuestionWorksheetModal() {
    const modal = document.getElementById('qWorksheetPrintModal');
    if (modal) modal.classList.remove('is-open');
    document.body.classList.remove('q-printing-worksheet');
    FeatureState.printModalPostId = '';
  };

  window.toggleWorksheetPrintOption = function toggleWorksheetPrintOption(kind, checked) {
    if (kind === 'answers') FeatureState.printIncludeAnswers = Boolean(checked);
    if (kind === 'feedback') FeatureState.printIncludeFeedbackLines = Boolean(checked);
    renderWorksheetPrintBody();
  };

  /* ------------------------------------------------------------------------
     6. 기존 렌더 함수 래핑 (문제지 인쇄 버튼 삽입 + 분류 필터 + 텍스트 데코레이션)
     ------------------------------------------------------------------------ */
  function enhanceQuestionCardsDom() {
    const listEl = document.getElementById('questionsOnlyList');
    if (!listEl) return;

    const allQuestions = (window.AppState?.posts || []).filter(
      (p) => String(p?.category || '').trim() === '질문'
    );
    ensureQuestionToolbar(listEl, allQuestions);

    // 카드별 문제지 인쇄 버튼 주입 & 분류 필터 적용
    listEl.querySelectorAll('article.post-card[data-post-card-id]').forEach((card) => {
      const postId = String(card.dataset.postCardId || '');
      const post = allQuestions.find((p) => String(p.id) === postId);
      if (!post) return;

      const topActions = card.querySelector('.post-top .row-actions:last-child') || card.querySelector('.post-top');
      if (topActions && !card.querySelector('.js-q-print-btn')) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn sm yellow js-q-print-btn';
        btn.style.padding = '2px 8px';
        btn.style.fontSize = '0.72rem';
        btn.textContent = '문제지 인쇄';
        btn.onclick = () => window.openQuestionWorksheetModal(postId);
        topActions.appendChild(btn);
      }

      // 필터 판정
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

      if (matches && FeatureState.roundFilter !== 'ALL') {
        matches = roundLabel === FeatureState.roundFilter;
      }

      if (matches && query) {
        const hay = `${post.title || ''} ${post.content || ''}`.toLowerCase();
        matches = hay.includes(query);
      }

      card.style.display = matches ? '' : 'none';
    });

    // 피드/질문/답변 영역의 텍스트에 교사 2글자 굵게 + 개구리 효과 적용
    const targets = document.querySelectorAll(
      '#questionsOnlyList .post-title, #questionsOnlyList .post-body, #questionsOnlyList .q-member-answer-text, #feedList .post-title, #feedList .post-body, #feedOnlyList .post-title, #feedOnlyList .post-body'
    );
    targets.forEach((el) => {
      if (el.dataset.richDecorated === '1') return;
      el.innerHTML = decorateStudyRichText(el.textContent || '');
      el.dataset.richDecorated = '1';
    });
  }

  function installHooks() {
    injectFeatureStyles();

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
