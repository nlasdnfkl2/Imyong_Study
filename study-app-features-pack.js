/* ==========================================================================
   study-app-features-pack.js (v2)
   - 이름 굵게 처리: "승민", "인혜", "은정", "태양" + "문/박/이/양 교사" 한정
   - 질문 분류: 제목 기반 1차 분류 + 간략 표시("초등", "중등(교과)", "중등(비교과)" 등)
   - 질문 답변도: 플로팅 위젯(SVG 파이형 그래프 + 그래피티 스타일 0.0% 텍스트)
   - 특정 질문 문제지 인쇄 + '개구리' 요란한 효과 유지
   ========================================================================== */

(function () {
  if (window.__studyFeaturesPackInstalled) return;
  window.__studyFeaturesPackInstalled = true;

  const QUESTION_TYPE_RULES = [
    { key: '레시피 연습', label: '레시피 연습', match: '레시피 연습' },
    { key: '답변 연습', label: '답변 연습', match: '답변 연습' },
    { key: '레시피 모의고사', label: '레시피 모의고사', match: '레시피 모의고사' },
    { key: '트로이카 모의고사', label: '트로이카 모의고사', match: '트로이카 모의고사' },
    { key: '초등 기출', label: '초등', match: '초등 기출' },
    { key: '중등 교과 기출', label: '중등(교과)', match: '중등 교과 기출' },
    { key: '중등 비교과 기출', label: '중등(비교과)', match: '중등 비교과 기출' }
  ];

  const FeatureState = {
    statusFilter: 'ALL',     // 'ALL' | 'current' | 'upcoming' | 'past' | 'unanswered'
    typeFilter: 'ALL',       // 'ALL' | QUESTION_TYPE_RULES[i].key | '기타'
    roundFilter: 'ALL',
    memberFilter: 'ALL',
    searchQuery: '',
    floatingCollapsed: false,
    printModalPostId: '',
    printIncludeAnswers: false,
    printIncludeFeedbackLines: true
  };

  window.StudyFeatureState = FeatureState;

  /* ------------------------------------------------------------------------
     1. 스타일 주입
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
      .q-type-badge {
        display: inline-flex;
        align-items: center;
        padding: 2px 7px;
        margin-right: 6px;
        font-size: 0.72rem;
        font-weight: 900;
        border: 1.5px solid #111;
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

      /* 플로팅 달성도 위젯 */
      .q-floating-widget {
        position: fixed;
        right: 18px;
        bottom: 18px;
        z-index: 99990;
        width: 280px;
        background: #111827;
        color: #f8fafc;
        border: 3px solid #111;
        box-shadow: 6px 6px 0 #22c55e, 10px 10px 0 #111;
        border-radius: 12px;
        padding: 12px;
        font-family: inherit;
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
      }
      .q-graffiti-title {
        font-size: 0.86rem;
        font-weight: 900;
        letter-spacing: -0.02em;
        color: #4ade80;
        text-shadow: 2px 2px 0 #000, -1px -1px 0 #ec4899;
        transform: skewX(-8deg) rotate(-1.5deg);
      }
      .q-floating-toggle {
        background: #facc15;
        color: #111;
        border: 2px solid #111;
        border-radius: 6px;
        font-size: 0.72rem;
        font-weight: 900;
        padding: 2px 7px;
        cursor: pointer;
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

      /* 인쇄 모달 */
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
        .q-floating-widget {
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
     2. 텍스트 데코레이터 (지정 이름/교사 호칭만 굵게 + 개구리 효과)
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

    // (b) '개구리' 요란한 초록 효과
    text = text.replace(/개구리/g, (match) =>
      stash(`<span class="frog-loud-effect">🐸 ${escapeForRichText(match)}</span>`)
    );

    // (c) 문 교사, 박 교사, 이 교사, 양 교사 한정 굵게 처리
    text = text.replace(/(문\s*교사|박\s*교사|이\s*교사|양\s*교사)/g, (match) =>
      stash(`<strong class="teacher-name-bold">${escapeForRichText(match)}</strong>`)
    );

    // (d) "승민", "인혜", "은정", "태양" 한정 굵게 처리
    text = text.replace(/(승민|인혜|은정|태양)/g, (match) =>
      stash(`<strong class="teacher-name-bold">${escapeForRichText(match)}</strong>`)
    );

    let escaped = escapeForRichText(text);
    escaped = escaped.replace(/\u0000TOK(\d+)\u0000/g, (_, idx) => tokens[Number(idx)] || '');
    return escaped;
  }

  window.decorateStudyRichText = decorateStudyRichText;

  /* ------------------------------------------------------------------------
     3. 질문 분류 (제목 기반 1차 분류 + 간략 표시)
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
     4. 개인별 달성도 계산 + SVG 파이 차트 렌더링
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

  function renderFloatingAchievementWidget(questions) {
    let widget = document.getElementById('qFloatingAchievementWidget');
    if (!widget) {
      widget = document.createElement('aside');
      widget.id = 'qFloatingAchievementWidget';
      widget.className = 'q-floating-widget';
      document.body.appendChild(widget);
    }
    widget.classList.toggle('is-collapsed', FeatureState.floatingCollapsed);

    const stats = computeMemberAchievement(questions);
    widget.innerHTML = `
      <div class="q-floating-header">
        <span class="q-graffiti-title">ANSWER PIE // ${questions.length}Q</span>
        <button type="button" class="q-floating-toggle" onclick="window.toggleFloatingAchievementWidget()">
          ${FeatureState.floatingCollapsed ? '열기' : '접기'}
        </button>
      </div>
      <div class="q-floating-body">
        <div class="q-floating-grid">
          ${stats.map((s) => `
            <div class="q-pie-item">
              <div class="q-pie-name">${decorateStudyRichText(s.member)}</div>
              ${buildPieSvg(s.rateNum, s.color)}
              <div class="q-graffiti-pct">${s.rateText}%</div>
              <div class="q-pie-sub">${s.done}/${s.total}</div>
            </div>
          `).join('')}
        </div>
      </div>
    `;
  }

  window.toggleFloatingAchievementWidget = function toggleFloatingAchievementWidget() {
    FeatureState.floatingCollapsed = !FeatureState.floatingCollapsed;
    const allQuestions = (window.AppState?.posts || []).filter(
      (p) => String(p?.category || '').trim() === '질문'
    );
    renderFloatingAchievementWidget(allQuestions);
  };

  /* ------------------------------------------------------------------------
     5. 질문 분류 툴바 & 필터링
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

    const typeOptions = [
      ...QUESTION_TYPE_RULES.map((r) => [r.key, r.label]),
      ['기타', '기타']
    ];

    toolbar.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
        <strong style="font-size:0.9rem;">질문 분류 필터</strong>
        <span style="font-size:0.75rem; font-weight:800; color:#475569;">총 ${allQuestions.length}문항 (우하단 플로팅 파이 위젯 표시 중)</span>
      </div>
      <div class="q-filter-row">
        ${statusButtons.map(([key, label]) => `
          <button type="button" class="btn sm ${FeatureState.statusFilter === key ? 'is-active green' : ''}"
            onclick="window.setQuestionFeatureFilter('status', '${key}')">${label}</button>
        `).join('')}
        <select onchange="window.setQuestionFeatureFilter('type', this.value)" style="font-size:0.78rem; padding:4px 8px;">
          <option value="ALL">전체 분류</option>
          ${typeOptions.map(([key, label]) => `
            <option value="${escapeForRichText(key)}" ${FeatureState.typeFilter === key ? 'selected' : ''}>${escapeForRichText(label)}</option>
          `).join('')}
        </select>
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
    if (kind === 'type') FeatureState.typeFilter = value;
    if (kind === 'round') FeatureState.roundFilter = value;
    if (kind === 'member') FeatureState.memberFilter = value;
    if (kind === 'search') FeatureState.searchQuery = String(value || '');
    window.renderQuestionsOnly?.();
  };

  /* ------------------------------------------------------------------------
     6. 특정 질문 문제지 인쇄 모달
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
    const typeInfo = classifyQuestionByTitle(post);
    const roundLabel = getQuestionRoundLabel(post);
    const dateLabel = typeof window.getEffectiveQuestionDate === 'function'
      ? window.getEffectiveQuestionDate(post)
      : (post.scheduleDate || '');

    bodyEl.innerHTML = `
      <div style="border-bottom:2.5px solid #111; padding-bottom:10px; margin-bottom:14px;">
        <div style="font-size:0.8rem; font-weight:800; color:#475569;">
          면접 스터디 문제지 · [${escapeForRichText(typeInfo.label)}] ${roundLabel ? `· ${escapeForRichText(roundLabel)}` : ''} ${dateLabel ? `· ${escapeForRichText(dateLabel)}` : ''}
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
     7. DOM 보강 및 렌더 훅
     ------------------------------------------------------------------------ */
  function enhanceQuestionCardsDom() {
    const allQuestions = (window.AppState?.posts || []).filter(
      (p) => String(p?.category || '').trim() === '질문'
    );
    renderFloatingAchievementWidget(allQuestions);

    const listEl = document.getElementById('questionsOnlyList');
    if (!listEl) return;

    ensureQuestionToolbar(listEl, allQuestions);

    listEl.querySelectorAll('article.post-card[data-post-card-id]').forEach((card) => {
      const postId = String(card.dataset.postCardId || '');
      const post = allQuestions.find((p) => String(p.id) === postId);
      if (!post) return;

      const typeInfo = classifyQuestionByTitle(post);

      // 카드 제목 앞 간략 분류 배지 주입
      const titleEl = card.querySelector('.post-title');
      if (titleEl && !titleEl.querySelector('.q-type-badge')) {
        const badge = document.createElement('span');
        badge.className = 'q-type-badge';
        badge.textContent = typeInfo.label;
        titleEl.prepend(badge);
      }

      // 문제지 인쇄 버튼 주입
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

    // 텍스트 데코레이션 (배지는 보존하고 텍스트 노드만 처리)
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
