/**
 * ============================================================================
 * 심층면접 수동 진행 · 부산 시책 사전 드로어 · 커스텀 질문 · 시간 기록 / 루브릭 UI (interview-ui.js)
 * - 1. 대기실 설정 (구상 10분 유무 / 질문 제시 유무 / 타이머·스톱워치 / 평가위원 스타일)
 * - 2. 구상실 대형 전자 타이머 (수동 진행 · 종료 알람 · 선택적 문제지 & 자동저장 메모지)
 * - 3. 면접실 전자 타이머 + 3D 평가위원 배치 (구상1 + 즉답1 + 즉답2 합산 10분 · 랩 기록)
 * - 4. 부산 시책 사전 슬라이드 드로어 (검색 하이라이트 · 🧠 암기 모드 · 커스텀 질문)
 * - 5. 결과 리포트: 구상실 + 문제별(구상1, 즉답1, 즉답2) 시간 정리표 · 복사 + 6대 루브릭 자가 점검
 * ============================================================================
 */

window.InterviewApp = window.InterviewApp || {};

(function (ns) {
  "use strict";

  var MEMO_KEY = "InterviewApp_v2_conception_memo";
  var LAUNCH_Q_KEY = "InterviewApp_v2_launch_question_id";
  var CONCEPTION_LIMIT_SEC = 600; // 10분
  var INTERVIEW_LIMIT_SEC = 600;  // 구상1 + 즉답2 합산 10분

  function escapeHtml(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function highlightText(text, query) {
    var safe = escapeHtml(text);
    if (!query) return safe;
    var escapedQuery = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    var re = new RegExp("(" + escapedQuery + ")", "gi");
    return safe.replace(re, '<mark class="search-hl">$1</mark>');
  }

  function formatMMSS(sec) {
    var s = Math.max(0, Math.floor(sec));
    var mm = String(Math.floor(s / 60)).padStart(2, "0");
    var ss = String(s % 60).padStart(2, "0");
    return mm + ":" + ss;
  }

  function formatClockDisplay(elapsedSec, limitSec, clockMode) {
    var e = Math.max(0, Math.floor(elapsedSec));
    if (clockMode === "stopwatch") {
      return {
        text: formatMMSS(e),
        isWarning: e >= limitSec - 60 && e < limitSec,
        isOvertime: e > limitSec,
        isTimeUp: e >= limitSec,
        progressRatio: Math.min(1, e / limitSec)
      };
    }
    var rem = limitSec - e;
    if (rem > 0) {
      return {
        text: formatMMSS(rem),
        isWarning: rem <= 60,
        isOvertime: false,
        isTimeUp: false,
        progressRatio: Math.min(1, e / limitSec)
      };
    }
    if (rem === 0) {
      return {
        text: "00:00",
        isWarning: false,
        isOvertime: false,
        isTimeUp: true,
        progressRatio: 1
      };
    }
    return {
      text: "+" + formatMMSS(-rem),
      isWarning: false,
      isOvertime: true,
      isTimeUp: true,
      progressRatio: 1
    };
  }

  function shuffleArray(arr) {
    var copy = arr.slice();
    for (var i = copy.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var tmp = copy[i];
      copy[i] = copy[j];
      copy[j] = tmp;
    }
    return copy;
  }

  /* --------------------------------------------------------------------------
     부산 시책 사전 슬라이드 드로어 & 암기 모드 & 커스텀 질문
     -------------------------------------------------------------------------- */
  var DictionaryDrawer = {
    backdropEl: null,
    activeTab: "policies",
    searchQuery: "",
    clozeMode: false,
    revealedSet: {},

    open: function (defaultTab) {
      if (defaultTab) this.activeTab = defaultTab;
      this.ensureDOM();
      this.backdropEl.classList.remove("hidden");
      this.render();
    },

    close: function () {
      if (this.backdropEl) this.backdropEl.classList.add("hidden");
    },

    ensureDOM: function () {
      if (this.backdropEl) return;
      var wrap = document.createElement("div");
      wrap.id = "policy-drawer-backdrop";
      wrap.className = "drawer-backdrop hidden";
      wrap.innerHTML = [
        '<aside class="policy-drawer" role="dialog" aria-label="2026 부산 시책 사전">',
        '  <div class="drawer-header" id="drawer-header-area"></div>',
        '  <div class="drawer-body" id="drawer-body-area"></div>',
        '</aside>'
      ].join("\n");
      document.body.appendChild(wrap);
      this.backdropEl = wrap;

      var self = this;
      wrap.addEventListener("click", function (e) {
        if (e.target === wrap) self.close();
      });
    },

    render: function () {
      var self = this;
      var header = this.backdropEl.querySelector("#drawer-header-area");
      var isMember = ns.Auth && ns.Auth.isMember();
      var revealedCount = Object.keys(this.revealedSet).length;

      header.innerHTML = [
        '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">',
        '  <strong>📚 2026 부산교육 시책 사전 & 문항 은행</strong>',
        '  <button type="button" class="btn btn-sm" id="btn-drawer-close">✕ 닫기</button>',
        '</div>',
        '<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">',
        '  <input type="text" class="input-field" id="drawer-search-input" placeholder="책열매, PenGPT, 별빛도서관, IB, 저작권 검색..." value="' + escapeHtml(this.searchQuery) + '" style="flex:1;min-width:190px;padding:7px 10px;">',
        '  <button type="button" class="btn btn-sm ' + (this.clozeMode ? "btn-primary" : "") + '" id="btn-toggle-cloze">🧠 암기 모드 ' + (this.clozeMode ? "ON (" + revealedCount + ")" : "OFF") + '</button>',
        '</div>',
        '<div class="drawer-tabs">',
        '  <button type="button" class="tab-btn ' + (this.activeTab === "policies" ? "active" : "") + '" data-dtab="policies">핵심 시책 (22선+)</button>',
        '  <button type="button" class="tab-btn ' + (this.activeTab === "vision" ? "active" : "") + '" data-dtab="vision">2026 비전·4대 과제</button>',
        '  <button type="button" class="tab-btn ' + (this.activeTab === "questions" ? "active" : "") + '" data-dtab="questions">면접 문항 은행</button>',
        '  <button type="button" class="tab-btn ' + (this.activeTab === "custom" ? "active" : "") + '" data-dtab="custom">+ 커스텀 질문 ' + (isMember ? "" : "🔒") + '</button>',
        '</div>'
      ].join("\n");

      header.querySelector("#btn-drawer-close").addEventListener("click", function () {
        self.close();
      });
      header.querySelector("#drawer-search-input").addEventListener("input", function (e) {
        self.searchQuery = e.target.value.trim();
        self.renderBody();
      });
      header.querySelector("#btn-toggle-cloze").addEventListener("click", function () {
        self.clozeMode = !self.clozeMode;
        if (!self.clozeMode) self.revealedSet = {};
        self.render();
      });
      header.querySelectorAll("[data-dtab]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          self.activeTab = btn.getAttribute("data-dtab");
          self.render();
        });
      });

      this.renderBody();
    },

    renderClozePills: function (terms, itemKey) {
      if (!terms || !terms.length) return "";
      var self = this;
      return terms
        .map(function (term, i) {
          var cid = itemKey + "_" + i;
          var isRevealed = !self.clozeMode || !!self.revealedSet[cid];
          var cls = isRevealed ? "cloze-pill revealed" : "cloze-pill masked";
          return (
            '<span class="' + cls + '" data-cloze-id="' + escapeHtml(cid) + '" title="클릭하여 핵심어 확인">' +
            escapeHtml(term) +
            "</span>"
          );
        })
        .join(" ");
    },

    renderBody: function () {
      var self = this;
      var body = this.backdropEl.querySelector("#drawer-body-area");
      var q = this.searchQuery;
      var qLower = q.toLowerCase();
      var region = ns.Store.getActiveRegion();

      if (this.activeTab === "vision") {
        var v = ns.VISION_2026;
        body.innerHTML = [
          '<div class="policy-card" style="background:var(--surface-alt);">',
          '  <span class="badge badge-solid">2026 부산광역시교육청 지표</span>',
          '  <h4>“' + escapeHtml(v.slogan) + '”</h4>',
          '  <p>' + highlightText(v.direction, q) + '</p>',
          '</div>',
          v.coreTasks
            .map(function (t) {
              return [
                '<div class="policy-card">',
                '  <span class="badge">' + escapeHtml(t.code) + '</span>',
                '  <h4>' + highlightText(t.title, q) + '</h4>',
                '  <p>' + highlightText(t.summary, q) + '</p>',
                '  <p style="color:var(--ink-muted);"><strong>사서교사 실행:</strong> ' + highlightText(t.librarianRole, q) + '</p>',
                '</div>'
              ].join("\n");
            })
            .join("\n")
        ].join("\n");
        return;
      }

      if (this.activeTab === "policies") {
        var policies = ns.Store.getMergedPolicies(region).filter(function (p) {
          if (!qLower) return true;
          return (
            p.id.toLowerCase().indexOf(qLower) !== -1 ||
            p.title.toLowerCase().indexOf(qLower) !== -1 ||
            p.summary.toLowerCase().indexOf(qLower) !== -1 ||
            p.librarianAction.toLowerCase().indexOf(qLower) !== -1 ||
            (p.keywords || []).join(" ").toLowerCase().indexOf(qLower) !== -1
          );
        });

        body.innerHTML = policies.length
          ? policies
              .map(function (p) {
                return [
                  '<article class="policy-card">',
                  '  <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">',
                  '    <span class="badge">' + escapeHtml(p.id) + ' · ' + escapeHtml(p.category) + '</span>',
                  '    <span style="font-size:0.74rem;color:var(--ink-subtle);">' + escapeHtml(p.region) + '</span>',
                  '  </div>',
                  '  <h4>' + highlightText(p.title, q) + '</h4>',
                  '  <div style="margin:6px 0;">' + self.renderClozePills(p.clozeTerms, p.id) + '</div>',
                  '  <p>' + highlightText(p.summary, q) + '</p>',
                  '  <p><strong>사서교사 적용:</strong> ' + highlightText(p.librarianAction, q) + '</p>',
                  '  <div style="font-size:0.76rem;color:var(--ink-muted);margin-top:6px;">근거: ' + highlightText(p.legalBasis, q) + '</div>',
                  '</article>'
                ].join("\n");
              })
              .join("\n")
          : '<p style="color:var(--ink-muted);">검색 조건에 일치하는 시책이 없습니다.</p>';

        body.querySelectorAll("[data-cloze-id]").forEach(function (el) {
          el.addEventListener("click", function () {
            var cid = el.getAttribute("data-cloze-id");
            self.revealedSet[cid] = true;
            self.render();
          });
        });
        return;
      }

      if (this.activeTab === "questions") {
        var questions = ns.Store.getMergedQuestions(region).filter(function (item) {
          if (!qLower) return true;
          return (
            item.id.toLowerCase().indexOf(qLower) !== -1 ||
            item.title.toLowerCase().indexOf(qLower) !== -1 ||
            item.prompt.toLowerCase().indexOf(qLower) !== -1 ||
            item.domain.toLowerCase().indexOf(qLower) !== -1
          );
        });

        body.innerHTML = questions
          .map(function (item) {
            return [
              '<article class="policy-card">',
              '  <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">',
              '    <div>',
              '      <span class="badge">' + escapeHtml(item.id) + '</span> ',
              '      <span class="badge">' + (item.type === "immediate" ? "즉답형" : "구상형") + '</span> ',
              '      <span class="badge">' + escapeHtml(item.domain) + '</span>',
              item.isCustom ? ' <span class="badge badge-solid">내 커스텀</span>' : '',
              '    </div>',
              '    <div style="display:flex;gap:4px;">',
              '      <button type="button" class="btn btn-sm" data-drawer-fav="' + escapeHtml(item.id) + '">' + (item.isFavorite ? "★ 즐겨찾기됨" : "☆ 즐겨찾기") + '</button>',
              '      <button type="button" class="btn btn-sm btn-primary" data-drawer-run="' + escapeHtml(item.id) + '">바로 출제</button>',
              item.isCustom
                ? '<button type="button" class="btn btn-sm btn-danger" data-drawer-del="' + escapeHtml(item.id) + '">삭제</button>'
                : "",
              '    </div>',
              '  </div>',
              '  <h4>' + highlightText(item.title, q) + '</h4>',
              '  <p>' + highlightText(item.prompt, q) + '</p>',
              '</article>'
            ].join("\n");
          })
          .join("\n");

        body.querySelectorAll("[data-drawer-fav]").forEach(function (btn) {
          btn.addEventListener("click", function () {
            var res = ns.Store.toggleFavorite(btn.getAttribute("data-drawer-fav"));
            if (!res.ok) {
              alert(res.message);
              return;
            }
            self.renderBody();
          });
        });

        body.querySelectorAll("[data-drawer-del]").forEach(function (btn) {
          btn.addEventListener("click", function () {
            if (confirm("이 커스텀 질문을 삭제하시겠습니까?")) {
              ns.Store.deleteCustomQuestion(btn.getAttribute("data-drawer-del"));
              self.renderBody();
            }
          });
        });

        body.querySelectorAll("[data-drawer-run]").forEach(function (btn) {
          btn.addEventListener("click", function () {
            var qid = btn.getAttribute("data-drawer-run");
            self.close();
            if (ns.InterviewController && typeof ns.InterviewController.startWithSpecificQuestion === "function") {
              ns.InterviewController.startWithSpecificQuestion(qid);
            } else {
              try { window.localStorage.setItem(LAUNCH_Q_KEY, qid); } catch (e) {}
              window.location.href = "interview.html";
            }
          });
        });
        return;
      }

      if (this.activeTab === "custom") {
        var isMember = ns.Auth && ns.Auth.isMember();
        if (!isMember) {
          body.innerHTML = [
            '<div class="policy-card">',
            '  <h4>🔒 로그인 회원 전용 기능</h4>',
            '  <p>현재 <strong>공용 체험 모드</strong>로 접속 중입니다. 나만의 예상 질문을 추가하고 저장하려면 등록된 계정으로 로그인해 주세요.</p>',
            '  <a href="myeonjeob_login.html" class="btn btn-primary">로그인 화면으로 이동</a>',
            '</div>'
          ].join("\n");
          return;
        }

        body.innerHTML = [
          '<form id="custom-question-form" class="policy-card">',
          '  <h4 style="margin-top:0;">+ 나만의 커스텀 면접 질문 등록</h4>',
          '  <div class="form-group">',
          '    <label>문항 유형</label>',
          '    <select class="select-field" name="type">',
          '      <option value="conception">구상형 (10분 구상 + 발표)</option>',
          '      <option value="immediate">즉답형 (면접실 즉시 답변)</option>',
          '    </select>',
          '  </div>',
          '  <div class="form-group">',
          '    <label>출제 영역</label>',
          '    <select class="select-field" name="domain">',
          '      <option value="독서·수업">독서·수업</option>',
          '      <option value="학생지원·갈등">학생지원·갈등</option>',
          '      <option value="디지털·AI">디지털·AI</option>',
          '      <option value="장서·운영">장서·운영</option>',
          '      <option value="정책·시책">정책·시책</option>',
          '    </select>',
          '  </div>',
          '  <div class="form-group">',
          '    <label>질문 제목 *</label>',
          '    <input type="text" class="input-field" name="title" placeholder="예: AI 디지털교과서 도입기 학교도서관의 자료 큐레이션 전략" required>',
          '  </div>',
          '  <div class="form-group">',
          '    <label>질문 본문 (상황 제시문) *</label>',
          '    <textarea class="textarea-field" name="prompt" rows="4" placeholder="면접 문제 상황을 구체적으로 입력하세요..." required></textarea>',
          '  </div>',
          '  <div class="form-group">',
          '    <label>하위 질문 (여러 개일 경우 | 로 구분)</label>',
          '    <input type="text" class="input-field" name="subQuestions" placeholder="1. 첫째 질문을 입력하세요 | 2. 둘째 질문을 입력하세요">',
          '  </div>',
          '  <div class="form-group">',
          '    <label>답변 뼈대 힌트 (단계별 | 로 구분)</label>',
          '    <input type="text" class="input-field" name="skeleton" placeholder="1단계(도입): 두괄식 선언 | 2단계(전개): 실행 전략 2가지 | 3단계(정리): 포부">',
          '  </div>',
          '  <div id="custom-q-msg" style="margin-bottom:10px;font-size:0.84rem;font-weight:700;"></div>',
          '  <button type="submit" class="btn btn-primary">💾 내 계정에 질문 저장하기</button>',
          '</form>'
        ].join("\n");

        body.querySelector("#custom-question-form").addEventListener("submit", function (e) {
          e.preventDefault();
          var fd = new FormData(e.target);
          var res = ns.Store.addCustomQuestion({
            region: ns.Store.getActiveRegion() === "ALL" ? "BUSAN_2026" : ns.Store.getActiveRegion(),
            type: fd.get("type"),
            domain: fd.get("domain"),
            title: fd.get("title"),
            prompt: fd.get("prompt"),
            subQuestions: fd.get("subQuestions"),
            skeleton: fd.get("skeleton")
          });
          var msgEl = body.querySelector("#custom-q-msg");
          if (!res.ok) {
            msgEl.style.color = "var(--danger)";
            msgEl.textContent = "❌ " + res.message;
            return;
          }
          msgEl.style.color = "var(--ok)";
          msgEl.textContent = "✅ 저장 완료 (" + res.item.id + "). '면접 문항 은행' 탭 및 엑셀 내보내기에 즉시 반영됩니다.";
          e.target.reset();
        });
      }
    }
  };

  /* --------------------------------------------------------------------------
     심층면접 수동 진행 컨트롤러 (interview.html)
     -------------------------------------------------------------------------- */
  var InterviewController = {
    stage: "waiting", // "waiting" | "conception" | "interview" | "report"

    // 대기실 사용자 설정
    useConceptionTime: true,   // 구상 시간(10분) 유무
    showQuestionPrompt: true,  // 질문 제시 유무 (OFF: 실제 스터디 자체 질문 사용)
    clockMode: "timer",        // "timer" | "stopwatch"
    domainFilter: "ALL",
    onlyFavorites: false,
    evaluatorStyle: "balanced",

    // 출제 문항 (구상1 + 즉답2)
    forcedImmediateOnly: false,
    currentConceptionQ: null,
    currentImmediateQs: [],
    activeSlots: [],
    currentQuestionIdx: 0,

    // 구상·면접 UI 상태
    showSkeletonHint: false,
    showSoloMemo: false,
    interviewSideTab: "question", // "question" | "memo" | "collapsed"

    // 시계 및 랩 기록 상태 (Date.now() 기준 누적 ms)
    timerRunning: false,
    timerHandle: null,
    lastTickMs: 0,
    conceptionUsed: true,
    conceptionElapsedMs: 0,
    interviewElapsedMs: 0,
    lapStartMs: 0,
    questionLaps: [], // [{ index, label, shortLabel, type, questionId, title, startMs, endMs, startSec, endSec, durationSec }]

    // 경고·알람 상태
    oneMinWarned: false,
    timeUpAlerted: false,
    alarmActive: false,
    alarmMessage: "",
    alarmHandle: null,
    alarmRingCount: 0,

    rubricScores: {},
    cueMessage: "평가위원 3인이 자리에 착석하여 응시자의 입실을 기다리고 있습니다.",

    init: function () {
      var canvas = document.getElementById("three-canvas");
      if (!canvas) return;

      var self = this;
      if (ns.SceneCore) {
        ns.SceneCore.init(canvas, {
          mode: "interview",
          onEvaluatorCue: function (msg) {
            self.cueMessage = msg;
            var cueEl = document.getElementById("evaluator-cue-text");
            if (cueEl) cueEl.textContent = msg;
          }
        });
      }

      this.bindTopbar();
      this.startTimerLoop();

      var launchQid = null;
      try {
        launchQid = window.localStorage.getItem(LAUNCH_Q_KEY);
        if (launchQid) window.localStorage.removeItem(LAUNCH_Q_KEY);
      } catch (e) {}

      if (launchQid) {
        this.startWithSpecificQuestion(launchQid);
      } else {
        this.renderStage();
      }
    },

    bindTopbar: function () {
      var self = this;
      var session = ns.Auth ? ns.Auth.getSession() : null;
      var userBadge = document.getElementById("hud-user-badge");
      if (userBadge) {
        userBadge.textContent = session
          ? (session.role === "member" ? "👤 " + session.name : "👁 공용 체험 모드")
          : "👁 공용 체험 모드";
      }

      var btnDict = document.getElementById("btn-open-dict");
      if (btnDict) {
        btnDict.addEventListener("click", function () {
          DictionaryDrawer.open("policies");
        });
      }

      var btnExcel = document.getElementById("btn-open-excel");
      if (btnExcel) {
        btnExcel.addEventListener("click", function () {
          ns.ExcelBrowser.open({
            defaultTab: "questions",
            onLaunch: function (payload) {
              if (payload && payload.kind === "question") {
                self.startWithSpecificQuestion(payload.id);
              }
            }
          });
        });
      }

      var btnTheme = document.getElementById("btn-toggle-theme");
      if (btnTheme) {
        btnTheme.addEventListener("click", function () {
          var isDark = document.body.classList.toggle("theme-dark");
          if (ns.SceneCore) ns.SceneCore.setDarkMode(isDark);
        });
      }

      var btnSound = document.getElementById("btn-toggle-sound");
      if (btnSound) {
        btnSound.addEventListener("click", function () {
          if (ns.SoundFX) {
            ns.SoundFX.enabled = !ns.SoundFX.enabled;
            btnSound.textContent = ns.SoundFX.enabled ? "🔊 효과음 ON" : "🔇 효과음 OFF";
            if (!ns.SoundFX.enabled) self.stopAlarm();
          }
        });
      }

      window.addEventListener("keydown", function (e) {
        if (e.target && (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA" || e.target.tagName === "SELECT" || e.target.tagName === "BUTTON")) {
          return;
        }
        if ((self.stage === "conception" || self.stage === "interview") && e.code === "Space") {
          e.preventDefault();
          self.togglePause();
          return;
        }
        if (self.stage !== "interview") return;
        if (e.key === "1") self.setCamera("front");
        if (e.key === "2") self.setCamera("left");
        if (e.key === "3") self.setCamera("right");
        if (e.key === "4") self.setCamera("desk");
      });
    },

    setCamera: function (preset) {
      if (ns.SceneCore) ns.SceneCore.setCameraPreset(preset);
      document.querySelectorAll("[data-cam]").forEach(function (b) {
        b.classList.toggle("btn-primary", b.getAttribute("data-cam") === preset);
      });
    },

    buildActiveSlots: function () {
      if (this.forcedImmediateOnly) {
        var immSlots = [];
        if (this.currentImmediateQs[0]) {
          immSlots.push({
            index: 0,
            label: "즉답형 1",
            shortLabel: "즉답1",
            type: "immediate",
            question: this.currentImmediateQs[0]
          });
        }
        if (this.currentImmediateQs[1]) {
          immSlots.push({
            index: 1,
            label: "즉답형 2",
            shortLabel: "즉답2",
            type: "immediate",
            question: this.currentImmediateQs[1]
          });
        }
        if (!immSlots.length) {
          immSlots.push({ index: 0, label: "즉답형 1", shortLabel: "즉답1", type: "immediate", question: null });
        }
        this.activeSlots = immSlots;
        return;
      }

      this.activeSlots = [
        {
          index: 0,
          label: "구상형 1",
          shortLabel: "구상1",
          type: "conception",
          question: this.showQuestionPrompt ? this.currentConceptionQ : null
        },
        {
          index: 1,
          label: "즉답형 1",
          shortLabel: "즉답1",
          type: "immediate",
          question: this.showQuestionPrompt ? (this.currentImmediateQs[0] || null) : null
        },
        {
          index: 2,
          label: "즉답형 2",
          shortLabel: "즉답2",
          type: "immediate",
          question: this.showQuestionPrompt ? (this.currentImmediateQs[1] || null) : null
        }
      ];
    },

    pickQuestions: function (forcedId) {
      var region = ns.Store.getActiveRegion();
      var all = ns.Store.getMergedQuestions(region);
      var allFallback = ns.Store.getMergedQuestions("ALL");
      var self = this;

      if (!this.showQuestionPrompt && !forcedId) {
        this.forcedImmediateOnly = false;
        this.currentConceptionQ = null;
        this.currentImmediateQs = [];
        this.buildActiveSlots();
        return true;
      }

      if (forcedId) {
        var found = all.find(function (q) { return q.id === forcedId; }) ||
                    allFallback.find(function (q) { return q.id === forcedId; });
        if (found) {
          this.showQuestionPrompt = true;
          var otherImms = shuffleArray(all.filter(function (q) { return q.type === "immediate" && q.id !== found.id; }));
          if (otherImms.length === 0) {
            otherImms = shuffleArray(allFallback.filter(function (q) { return q.type === "immediate" && q.id !== found.id; }));
          }
          if (found.type === "immediate") {
            this.forcedImmediateOnly = true;
            this.useConceptionTime = false;
            this.currentConceptionQ = null;
            this.currentImmediateQs = [found].concat(otherImms.slice(0, 1));
          } else {
            this.forcedImmediateOnly = false;
            this.useConceptionTime = true;
            this.currentConceptionQ = found;
            this.currentImmediateQs = otherImms.slice(0, 2);
          }
          this.buildActiveSlots();
          return true;
        }
      }

      var pool = all.filter(function (q) {
        if (self.domainFilter !== "ALL" && q.domain !== self.domainFilter) return false;
        if (self.onlyFavorites && !q.isFavorite) return false;
        return true;
      });

      var conceptions = shuffleArray(pool.filter(function (q) { return q.type === "conception"; }));
      var immediates = shuffleArray(pool.filter(function (q) { return q.type === "immediate"; }));

      if (!conceptions.length && !immediates.length) {
        alert("선택한 조건(영역/즐겨찾기)에 해당하는 문항이 없습니다. 필터를 초기화하거나 '질문 숨김 모드'를 선택해 주세요.");
        return false;
      }

      var allConceptions = shuffleArray(all.filter(function (q) { return q.type === "conception"; }));
      var allImmediates = shuffleArray(all.filter(function (q) { return q.type === "immediate"; }));

      this.forcedImmediateOnly = false;
      this.currentConceptionQ = conceptions[0] || allConceptions[0] || null;

      var pickedImms = immediates.slice(0, 2);
      if (pickedImms.length < 2) {
        allImmediates.forEach(function (cand) {
          if (pickedImms.length < 2 && !pickedImms.some(function (x) { return x.id === cand.id; })) {
            pickedImms.push(cand);
          }
        });
      }
      this.currentImmediateQs = pickedImms;
      this.buildActiveSlots();
      return true;
    },

    resetRunMetrics: function () {
      this.stopAlarm();
      this.conceptionUsed = this.useConceptionTime;
      this.conceptionElapsedMs = 0;
      this.interviewElapsedMs = 0;
      this.lapStartMs = 0;
      this.questionLaps = [];
      this.currentQuestionIdx = 0;
      this.oneMinWarned = false;
      this.timeUpAlerted = false;
      this.showSkeletonHint = false;
      this.interviewSideTab = this.showQuestionPrompt ? "question" : "collapsed";
    },

    startWithSpecificQuestion: function (qid) {
      if (ns.SoundFX) ns.SoundFX.ensureContext();
      if (!this.pickQuestions(qid)) return;
      this.resetRunMetrics();
      this.enterStage(this.useConceptionTime ? "conception" : "interview");
    },

    beginExam: function () {
      if (ns.SoundFX) ns.SoundFX.ensureContext();
      if (!this.pickQuestions(null)) return;
      this.resetRunMetrics();

      if (ns.SceneCore) {
        ns.SceneCore.setEvaluatorStyle(this.evaluatorStyle);
        ns.SceneCore.triggerDoorOpen();
      }
      var self = this;
      setTimeout(function () {
        self.enterStage(self.useConceptionTime ? "conception" : "interview");
      }, 650);
    },

    enterStage: function (nextStage) {
      this.stopAlarm();
      this.stage = nextStage;
      this.oneMinWarned = false;
      this.timeUpAlerted = false;
      this.lastTickMs = Date.now();

      if (ns.SceneCore) {
        ns.SceneCore.setStage(nextStage === "report" ? "interview" : nextStage);
      }

      if (nextStage === "conception") {
        this.conceptionUsed = true;
        this.conceptionElapsedMs = 0;
        this.timerRunning = true;
        if (ns.SoundFX) ns.SoundFX.playChime();
      } else if (nextStage === "interview") {
        this.interviewElapsedMs = 0;
        this.lapStartMs = 0;
        this.questionLaps = [];
        this.currentQuestionIdx = 0;
        this.interviewSideTab = this.showQuestionPrompt ? "question" : "collapsed";
        this.timerRunning = true;
        var firstSlot = this.activeSlots[0];
        this.cueMessage = firstSlot
          ? firstSlot.label + " 답변을 시작합니다. 완료 후 [다음 질문 넘어가기]를 눌러 주세요."
          : "면접 답변을 시작합니다.";
        if (ns.SoundFX) ns.SoundFX.playChime();
      } else {
        this.timerRunning = false;
      }

      this.renderStage();
    },

    togglePause: function () {
      if (this.stage !== "conception" && this.stage !== "interview") return;
      if (this.timerRunning) {
        this.syncElapsedDelta();
        this.timerRunning = false;
        this.stopAlarm();
      } else {
        if (ns.SoundFX) ns.SoundFX.ensureContext();
        this.lastTickMs = Date.now();
        this.timerRunning = true;
      }
      this.updateTimerUI();
      this.syncPauseButtonUI();
    },

    resetCurrentStageTimer: function () {
      if (this.stage === "conception") {
        this.stopAlarm();
        this.timerRunning = false;
        this.conceptionElapsedMs = 0;
        this.oneMinWarned = false;
        this.timeUpAlerted = false;
        this.lastTickMs = Date.now();
        this.updateTimerUI();
        this.syncPauseButtonUI();
        return;
      }
      if (this.stage === "interview") {
        if (this.interviewElapsedMs > 3000 && !confirm("면접 시간과 현재까지 기록된 랩 기록을 모두 초기화할까요?")) {
          return;
        }
        this.stopAlarm();
        this.timerRunning = false;
        this.interviewElapsedMs = 0;
        this.lapStartMs = 0;
        this.questionLaps = [];
        this.currentQuestionIdx = 0;
        this.oneMinWarned = false;
        this.timeUpAlerted = false;
        this.lastTickMs = Date.now();
        this.renderStage();
      }
    },

    recordCurrentLap: function () {
      var slot = this.activeSlots[this.currentQuestionIdx];
      if (!slot) return;
      var prevEndSec = this.questionLaps.length
        ? this.questionLaps[this.questionLaps.length - 1].endSec
        : 0;
      var endMs = Math.max(this.lapStartMs, this.interviewElapsedMs);
      var endSec = Math.floor(endMs / 1000);
      if (endSec < prevEndSec) endSec = prevEndSec;

      this.questionLaps.push({
        index: slot.index,
        label: slot.label,
        shortLabel: slot.shortLabel,
        type: slot.type,
        questionId: slot.question ? slot.question.id : "",
        title: slot.question ? slot.question.title : (this.showQuestionPrompt ? "자유/외부 질문" : "외부 질문 (질문 숨김)"),
        startMs: this.lapStartMs,
        endMs: endMs,
        startSec: prevEndSec,
        endSec: endSec,
        durationSec: Math.max(0, endSec - prevEndSec)
      });
      this.lapStartMs = endMs;
    },

    advanceQuestionOrFinish: function () {
      this.syncElapsedDelta();
      this.recordCurrentLap();

      if (this.currentQuestionIdx < this.activeSlots.length - 1) {
        this.currentQuestionIdx += 1;
        var nextSlot = this.activeSlots[this.currentQuestionIdx];
        this.cueMessage = nextSlot.label + " 차례입니다. 이전 질문 랩 시간이 기록되었습니다.";
        if (ns.SoundFX && typeof ns.SoundFX.playLap === "function") {
          ns.SoundFX.playLap();
        }
        this.renderStage();
      } else {
        this.timerRunning = false;
        this.stopAlarm();
        if (ns.SoundFX) ns.SoundFX.playChime();
        this.enterStage("report");
      }
    },

    finishInterviewEarly: function () {
      this.syncElapsedDelta();
      if (this.stage === "interview") {
        this.recordCurrentLap();
      }
      this.timerRunning = false;
      this.stopAlarm();
      if (ns.SoundFX) ns.SoundFX.playChime();
      this.enterStage("report");
    },

    proceedFromConceptionToInterview: function () {
      this.syncElapsedDelta();
      this.timerRunning = false;
      this.stopAlarm();
      this.enterStage("interview");
    },

    startAlarm: function (message) {
      this.stopAlarm();
      this.alarmActive = true;
      this.alarmMessage = message || "설정한 시간이 종료되었습니다.";
      this.alarmRingCount = 1;
      if (ns.SoundFX && typeof ns.SoundFX.playAlarm === "function") {
        ns.SoundFX.playAlarm();
      }
      var self = this;
      this.alarmHandle = setInterval(function () {
        if (!self.alarmActive || !ns.SoundFX || !ns.SoundFX.enabled || self.alarmRingCount >= 4) {
          if (self.alarmRingCount >= 4 && self.alarmHandle) {
            clearInterval(self.alarmHandle);
            self.alarmHandle = null;
          }
          return;
        }
        self.alarmRingCount += 1;
        if (typeof ns.SoundFX.playAlarm === "function") {
          ns.SoundFX.playAlarm();
        }
      }, 4200);
      this.syncAlarmUI();
    },

    stopAlarm: function () {
      this.alarmActive = false;
      this.alarmMessage = "";
      if (this.alarmHandle) {
        clearInterval(this.alarmHandle);
        this.alarmHandle = null;
      }
      this.syncAlarmUI();
    },

    syncAlarmUI: function () {
      var banner = document.getElementById("iv-alarm-banner");
      if (!banner) return;
      banner.classList.toggle("is-active", this.alarmActive);
      var msgEl = document.getElementById("iv-alarm-msg");
      if (msgEl) msgEl.textContent = "🔔 " + this.alarmMessage;
    },

    syncPauseButtonUI: function () {
      var pauseText = this.timerRunning ? "⏸ 일시정지" : "▶ 재개";
      var p1 = document.getElementById("btn-pause-timer");
      if (p1) p1.textContent = pauseText;
      var p2 = document.getElementById("btn-iv-pause");
      if (p2) p2.textContent = pauseText;
    },

    syncElapsedDelta: function () {
      if (!this.timerRunning) return;
      var now = Date.now();
      var delta = this.lastTickMs ? Math.max(0, now - this.lastTickMs) : 0;
      this.lastTickMs = now;

      if (this.stage === "conception") {
        this.conceptionElapsedMs += delta;
        var cSec = Math.floor(this.conceptionElapsedMs / 1000);
        if (this.clockMode === "timer" && cSec >= CONCEPTION_LIMIT_SEC - 60 && cSec < CONCEPTION_LIMIT_SEC && !this.oneMinWarned) {
          this.oneMinWarned = true;
          if (ns.SoundFX) ns.SoundFX.playWarning();
        }
        if (cSec >= CONCEPTION_LIMIT_SEC && !this.timeUpAlerted) {
          this.timeUpAlerted = true;
          this.startAlarm(
            this.clockMode === "timer"
              ? "구상 시간(10분)이 종료되었습니다. 준비되면 [면접실 입실하기]를 눌러 주세요."
              : "구상 경과 시간이 10분에 도달했습니다. 준비되면 [면접실 입실하기]를 눌러 주세요."
          );
        }
      } else if (this.stage === "interview") {
        this.interviewElapsedMs += delta;
        var iSec = Math.floor(this.interviewElapsedMs / 1000);
        if (this.clockMode === "timer" && iSec >= INTERVIEW_LIMIT_SEC - 60 && iSec < INTERVIEW_LIMIT_SEC && !this.oneMinWarned) {
          this.oneMinWarned = true;
          if (ns.SoundFX) ns.SoundFX.playWarning();
        }
        if (iSec >= INTERVIEW_LIMIT_SEC && !this.timeUpAlerted) {
          this.timeUpAlerted = true;
          this.startAlarm(
            this.clockMode === "timer"
              ? "면접 답변 시간(10분)이 종료되었습니다. 마무리 후 [면접 종료 · 결과 보기]를 눌러 주세요."
              : "면접 답변 경과 시간이 10분에 도달했습니다. 마무리 후 [면접 종료 · 결과 보기]를 눌러 주세요."
          );
        }
      }
    },

    startTimerLoop: function () {
      var self = this;
      if (this.timerHandle) clearInterval(this.timerHandle);
      this.timerHandle = setInterval(function () {
        if (!self.timerRunning) return;
        self.syncElapsedDelta();
        self.updateTimerUI();
      }, 250);
    },

    updateTimerUI: function () {
      var hudEl = document.getElementById("hud-timer");

      if (this.stage === "waiting") {
        if (hudEl) {
          hudEl.textContent = (this.clockMode === "stopwatch" ? "⏲ 00:00" : "⏱ 10:00");
          hudEl.classList.remove("warning");
        }
        return;
      }

      if (this.stage === "conception") {
        var cSec = Math.floor(this.conceptionElapsedMs / 1000);
        var cInfo = formatClockDisplay(cSec, CONCEPTION_LIMIT_SEC, this.clockMode);

        if (hudEl) {
          hudEl.textContent = (this.clockMode === "stopwatch" ? "⏲ " : "⏱ ") + cInfo.text;
          hudEl.classList.toggle("warning", cInfo.isWarning || cInfo.isTimeUp);
        }

        var cMain = document.getElementById("iv-conc-clock");
        if (cMain) {
          cMain.textContent = cInfo.text;
          cMain.classList.toggle("is-stopwatch", this.clockMode === "stopwatch" && !cInfo.isWarning && !cInfo.isTimeUp);
          cMain.classList.toggle("is-warning", cInfo.isWarning);
          cMain.classList.toggle("is-overtime", cInfo.isOvertime || (this.clockMode === "timer" && cInfo.isTimeUp));
        }

        var cBar = document.getElementById("iv-conc-progress");
        if (cBar) {
          cBar.style.width = Math.round(cInfo.progressRatio * 100) + "%";
          cBar.classList.toggle("is-warning", cInfo.isWarning);
          cBar.classList.toggle("is-overtime", cInfo.isTimeUp);
        }

        var cStatus = document.getElementById("iv-conc-status");
        if (cStatus) {
          var sText = !this.timerRunning
            ? "일시정지"
            : (cInfo.isTimeUp
                ? (this.clockMode === "timer" ? "시간 종료 (초과 중)" : "10분 경과")
                : (cInfo.isWarning ? "1분 미만 남음" : "진행 중"));
          cStatus.textContent = sText;
          cStatus.classList.toggle("is-warn", cInfo.isWarning && !cInfo.isTimeUp);
          cStatus.classList.toggle("is-danger", cInfo.isTimeUp);
        }
        return;
      }

      if (this.stage === "interview") {
        var iSec = Math.floor(this.interviewElapsedMs / 1000);
        var iInfo = formatClockDisplay(iSec, INTERVIEW_LIMIT_SEC, this.clockMode);
        var prevEndSec = this.questionLaps.length
          ? this.questionLaps[this.questionLaps.length - 1].endSec
          : 0;
        var lapSec = Math.max(0, iSec - prevEndSec);
        var lapText = formatMMSS(lapSec);
        var slot = this.activeSlots[this.currentQuestionIdx] || { label: "면접", shortLabel: "면접" };

        if (hudEl) {
          hudEl.textContent = (this.clockMode === "stopwatch" ? "⏲ " : "⏱ ") + iInfo.text + " · " + slot.shortLabel;
          hudEl.classList.toggle("warning", iInfo.isWarning || iInfo.isTimeUp);
        }

        var mainEl = document.getElementById("iv-main-clock");
        if (mainEl) {
          mainEl.textContent = iInfo.text;
          mainEl.classList.toggle("is-stopwatch", this.clockMode === "stopwatch" && !iInfo.isWarning && !iInfo.isTimeUp);
          mainEl.classList.toggle("is-warning", iInfo.isWarning);
          mainEl.classList.toggle("is-overtime", iInfo.isOvertime || (this.clockMode === "timer" && iInfo.isTimeUp));
        }

        var lapEl = document.getElementById("iv-lap-clock");
        if (lapEl) lapEl.textContent = lapText;

        var barEl = document.getElementById("iv-main-progress");
        if (barEl) {
          barEl.style.width = Math.round(iInfo.progressRatio * 100) + "%";
          barEl.classList.toggle("is-warning", iInfo.isWarning);
          barEl.classList.toggle("is-overtime", iInfo.isTimeUp);
        }

        var statusEl = document.getElementById("iv-main-status");
        if (statusEl) {
          var ivStatus = !this.timerRunning
            ? "일시정지"
            : (iInfo.isTimeUp
                ? (this.clockMode === "timer" ? "시간 종료 (초과 중)" : "10분 경과")
                : (iInfo.isWarning ? "1분 미만 남음" : "진행 중"));
          statusEl.textContent = ivStatus;
          statusEl.classList.toggle("is-warn", iInfo.isWarning && !iInfo.isTimeUp);
          statusEl.classList.toggle("is-danger", iInfo.isTimeUp);
        }

        // 현재 질문 진행 배지 시간 실시간 갱신
        var curPill = document.getElementById("iv-lap-pill-current");
        if (curPill) {
          curPill.textContent = slot.shortLabel + " ▶ " + lapText;
        }

        // 3D 면접실 벽면 전자 타이머 전광판 동기화
        if (ns.SceneCore && typeof ns.SceneCore.updateInterviewBoard === "function") {
          ns.SceneCore.updateInterviewBoard({
            mainTime: iInfo.text,
            lapTime: lapText,
            questionLabel: (this.currentQuestionIdx + 1) + "/" + this.activeSlots.length + " · " + slot.label,
            modeLabel: this.clockMode === "stopwatch" ? "스톱워치 · 10분 기준" : "타이머 · 합산 10분",
            statusText: !this.timerRunning
              ? "일시정지"
              : (iInfo.isTimeUp ? "시간 종료" : (iInfo.isWarning ? "1분 전 경고" : "측정 중")),
            isWarning: iInfo.isWarning,
            isOvertime: iInfo.isTimeUp,
            progressRatio: iInfo.progressRatio
          });
        }
        return;
      }

      if (this.stage === "report" && hudEl) {
        var totalAnsSec = this.questionLaps.reduce(function (acc, l) { return acc + l.durationSec; }, 0);
        hudEl.textContent = "⏱ 답변 합계 " + formatMMSS(totalAnsSec);
        hudEl.classList.remove("warning");
      }
    },

    buildFlowPreviewText: function () {
      var modeStr = this.clockMode === "stopwatch" ? "스톱워치(00:00~)" : "타이머(10:00 카운트다운)";
      var qStr = this.showQuestionPrompt ? "앱 내 문제 제시" : "질문 숨김 (스터디 자체 문제)";
      var concStr = this.useConceptionTime ? "구상실 10분 → " : "구상실 건너뜀 → ";
      return "진행 순서: " + concStr + "면접실 3문제(구상1 · 즉답1 · 즉답2 합산 10분) → 문제별 시간 결과표  |  시계: " + modeStr + "  |  " + qStr;
    },

    renderStage: function () {
      var self = this;
      var root = document.getElementById("stage-overlay");
      var stagePill = document.getElementById("hud-stage-pill");
      if (!root) return;

      var stageLabels = {
        waiting: "1단계 · 면접 대기실",
        conception: "2단계 · 구상실 (" + (this.clockMode === "stopwatch" ? "스톱워치" : "10분 타이머") + ")",
        interview: "3단계 · 제1면접실 (" + (this.currentQuestionIdx + 1) + "/" + Math.max(1, this.activeSlots.length) + ")",
        report: "4단계 · 시간 기록 및 루브릭 결과"
      };
      if (stagePill) stagePill.textContent = stageLabels[this.stage] || "";

      if (this.stage === "waiting") {
        var regions = ns.Store.getAllRegions();
        var activeReg = ns.Store.getActiveRegion();
        var isMember = ns.Auth && ns.Auth.isMember();
        var startBtnLabel = this.useConceptionTime
          ? "🚪 구상실 입실하기 (시작)"
          : "🚪 면접실 바로 입실하기 (시작)";

        root.innerHTML = [
          '<div class="iv-waiting-panel">',
          '  <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">',
          '    <span class="badge badge-solid">2026 사서교사 심층면접 · 수동 진행 시뮬레이션</span>',
          '    <span class="badge">구상1 + 즉답2 = 3문제 / 합산 10분</span>',
          '  </div>',
          '  <h2 style="margin:10px 0 4px;font-size:1.34rem;">입실 전 진행 방식 설정</h2>',
          '  <p style="margin:0;font-size:0.86rem;color:var(--ink-muted);">타이머가 끝나면 알림 소리만 울리며, 모든 단계와 질문 전환은 사용자가 수동으로 넘깁니다.</p>',
          '  <div class="iv-opt-grid">',
          '    <div class="iv-opt-card">',
          '      <div class="iv-opt-label">1. 구상 시간 (10분) 유무</div>',
          '      <div class="iv-seg-group">',
          '        <button type="button" class="iv-seg-btn ' + (this.useConceptionTime ? "is-active" : "") + '" data-cfg-conc="1">ON · 10분 진행</button>',
          '        <button type="button" class="iv-seg-btn ' + (!this.useConceptionTime ? "is-active" : "") + '" data-cfg-conc="0">OFF · 바로 면접</button>',
          '      </div>',
          '    </div>',
          '    <div class="iv-opt-card">',
          '      <div class="iv-opt-label">2. 질문 제시 유무 (스터디용)</div>',
          '      <div class="iv-seg-group">',
          '        <button type="button" class="iv-seg-btn ' + (this.showQuestionPrompt ? "is-active" : "") + '" data-cfg-q="1">ON · 문제 표시</button>',
          '        <button type="button" class="iv-seg-btn ' + (!this.showQuestionPrompt ? "is-active" : "") + '" data-cfg-q="0">OFF · 질문 숨김</button>',
          '      </div>',
          '    </div>',
          '    <div class="iv-opt-card">',
          '      <div class="iv-opt-label">3. 시계 모드 선택</div>',
          '      <div class="iv-seg-group">',
          '        <button type="button" class="iv-seg-btn ' + (this.clockMode === "timer" ? "is-active" : "") + '" data-cfg-clock="timer">⏱ 타이머 (10분)</button>',
          '        <button type="button" class="iv-seg-btn ' + (this.clockMode === "stopwatch" ? "is-active" : "") + '" data-cfg-clock="stopwatch">⏲ 스톱워치</button>',
          '      </div>',
          '    </div>',
          '  </div>',
          '  <div class="iv-flow-preview">' + escapeHtml(this.buildFlowPreviewText()) + '</div>',
          '  <div class="iv-filters-box ' + (this.showQuestionPrompt ? "" : "is-disabled") + '">',
          this.showQuestionPrompt
            ? [
                '    <div class="waiting-grid" style="margin:0;">',
                '      <div class="form-group">',
                '        <label>출제 지역(시·도교육청)</label>',
                '        <select class="select-field" id="cfg-region">',
                '          <option value="ALL"' + (activeReg === "ALL" ? " selected" : "") + '>전체 등록 지역 통합</option>',
                regions.map(function (r) {
                  return '<option value="' + escapeHtml(r.code) + '"' + (activeReg === r.code ? " selected" : "") + '>' + escapeHtml(r.label) + '</option>';
                }).join(""),
                '        </select>',
                '      </div>',
                '      <div class="form-group">',
                '        <label>출제 영역 필터</label>',
                '        <select class="select-field" id="cfg-domain">',
                '          <option value="ALL"' + (this.domainFilter === "ALL" ? " selected" : "") + '>전 영역 무작위 출제</option>',
                '          <option value="독서·수업"' + (this.domainFilter === "독서·수업" ? " selected" : "") + '>독서·수업 (Co-teaching · IB · 비경쟁토론)</option>',
                '          <option value="학생지원·갈등"' + (this.domainFilter === "학생지원·갈등" ? " selected" : "") + '>학생지원·갈등 (학생맞춤통합지원 · B30 · 관계회복)</option>',
                '          <option value="디지털·AI"' + (this.domainFilter === "디지털·AI" ? " selected" : "") + '>디지털·AI (PenGPT · BeAT · 저작권)</option>',
                '          <option value="장서·운영"' + (this.domainFilter === "장서·운영" ? " selected" : "") + '>장서·운영 (운영위원회 · 폐기 · 독서로)</option>',
                '          <option value="정책·시책"' + (this.domainFilter === "정책·시책" ? " selected" : "") + '>정책·시책 (책똑똑 · 별빛도서관 · 아침체인지)</option>',
                '        </select>',
                '      </div>',
                '      <div class="form-group">',
                '        <label>평가위원 반응 스타일</label>',
                '        <select class="select-field" id="cfg-eval-style">',
                '          <option value="balanced"' + (this.evaluatorStyle === "balanced" ? " selected" : "") + '>표준 균형형 (경청 · 고개 끄덕임 · 메모)</option>',
                '          <option value="strict"' + (this.evaluatorStyle === "strict" ? " selected" : "") + '>엄격 압박형 (진지한 시선 · 시간 점검)</option>',
                '          <option value="notetaker"' + (this.evaluatorStyle === "notetaker" ? " selected" : "") + '>기록 집중형 (고개 숙여 키워드 속기)</option>',
                '        </select>',
                '      </div>',
                '    </div>'
              ].join("\n")
            : [
                '    <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;">',
                '      <div style="font-size:0.84rem;font-weight:700;">질문 숨김 모드: 실제 스터디 문제지를 따로 보며 <strong>타이머·평가위원 화면·문제별 랩 기록</strong>만 사용합니다.</div>',
                '      <div class="form-group" style="margin:0;min-width:210px;">',
                '        <select class="select-field" id="cfg-eval-style">',
                '          <option value="balanced"' + (this.evaluatorStyle === "balanced" ? " selected" : "") + '>위원: 표준 균형형</option>',
                '          <option value="strict"' + (this.evaluatorStyle === "strict" ? " selected" : "") + '>위원: 엄격 압박형</option>',
                '          <option value="notetaker"' + (this.evaluatorStyle === "notetaker" ? " selected" : "") + '>위원: 기록 집중형</option>',
                '        </select>',
                '      </div>',
                '    </div>'
              ].join("\n"),
          '  </div>',
          '  <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;padding-top:10px;border-top:1.5px solid var(--border-soft);">',
          this.showQuestionPrompt
            ? '    <label style="font-size:0.85rem;font-weight:700;"><input type="checkbox" id="cfg-fav-only"' + (this.onlyFavorites ? " checked" : "") + (isMember ? "" : " disabled") + '> ★ 내가 즐겨찾기한 문항에서만 출제 ' + (isMember ? "" : "(로그인 전용)") + '</label>'
            : '    <span style="font-size:0.8rem;font-weight:700;color:var(--ink-muted);">Space 키로 언제든 일시정지/재개 가능</span>',
          '    <button type="button" class="btn btn-primary" id="btn-start-exam" style="padding:10px 18px;font-size:0.95rem;font-weight:900;">' + escapeHtml(startBtnLabel) + '</button>',
          '  </div>',
          '</div>'
        ].join("\n");

        root.querySelectorAll("[data-cfg-conc]").forEach(function (btn) {
          btn.addEventListener("click", function () {
            self.useConceptionTime = btn.getAttribute("data-cfg-conc") === "1";
            self.renderStage();
          });
        });
        root.querySelectorAll("[data-cfg-q]").forEach(function (btn) {
          btn.addEventListener("click", function () {
            self.showQuestionPrompt = btn.getAttribute("data-cfg-q") === "1";
            self.renderStage();
          });
        });
        root.querySelectorAll("[data-cfg-clock]").forEach(function (btn) {
          btn.addEventListener("click", function () {
            self.clockMode = btn.getAttribute("data-cfg-clock");
            self.renderStage();
          });
        });
        var regSel = root.querySelector("#cfg-region");
        if (regSel) {
          regSel.addEventListener("change", function (e) {
            ns.Store.setActiveRegion(e.target.value);
          });
        }
        var domSel = root.querySelector("#cfg-domain");
        if (domSel) {
          domSel.addEventListener("change", function (e) {
            self.domainFilter = e.target.value;
          });
        }
        var styleSel = root.querySelector("#cfg-eval-style");
        if (styleSel) {
          styleSel.addEventListener("change", function (e) {
            self.evaluatorStyle = e.target.value;
          });
        }
        var favChk = root.querySelector("#cfg-fav-only");
        if (favChk) {
          favChk.addEventListener("change", function (e) {
            self.onlyFavorites = e.target.checked;
          });
        }
        root.querySelector("#btn-start-exam").addEventListener("click", function () {
          self.beginExam();
        });
        this.updateTimerUI();
        return;
      }

      if (this.stage === "conception") {
        var cq = this.currentConceptionQ;
        var savedMemo = "";
        try { savedMemo = window.localStorage.getItem(MEMO_KEY) || ""; } catch (e) {}
        var isFav = cq ? ns.Store.isFavorite(cq.id) : false;
        var isSolo = !this.showQuestionPrompt || !cq;

        root.innerHTML = [
          '<div class="iv-conception-wrap">',
          '  <div id="iv-alarm-banner" class="iv-alarm-banner ' + (this.alarmActive ? "is-active" : "") + '">',
          '    <span id="iv-alarm-msg">🔔 ' + escapeHtml(this.alarmMessage || "구상 시간(10분)이 종료되었습니다.") + '</span>',
          '    <button type="button" class="btn btn-sm" id="btn-alarm-stop" style="background:#fff;color:#111;">🔕 알람 끄기</button>',
          '  </div>',
          '  <section class="iv-elec-shell iv-conc-hero ' + (isSolo ? "is-solo" : "") + '">',
          '    <div style="display:flex;justify-content:center;align-items:center;gap:8px;flex-wrap:wrap;">',
          '      <span class="iv-elec-badge is-accent">구상실 · ' + (this.clockMode === "stopwatch" ? "스톱워치 모드" : "10분 타이머 모드") + '</span>',
          '      <span class="iv-elec-badge" id="iv-conc-status">진행 중</span>',
          '      <span class="iv-elec-badge">' + (this.showQuestionPrompt ? "문제 제시 ON" : "질문 숨김 (자체 문제)") + '</span>',
          '    </div>',
          '    <div id="iv-conc-clock" class="iv-digits ' + (this.clockMode === "stopwatch" ? "is-stopwatch" : "") + '">' + (this.clockMode === "stopwatch" ? "00:00" : "10:00") + '</div>',
          '    <div class="iv-progress-track" style="max-width:680px;margin:6px auto 12px;">',
          '      <div id="iv-conc-progress" class="iv-progress-fill"></div>',
          '    </div>',
          '    <div class="iv-conc-controls">',
          '      <button type="button" class="btn btn-sm" id="btn-pause-timer" style="background:#fff;color:#111;">' + (this.timerRunning ? "⏸ 일시정지" : "▶ 재개") + '</button>',
          '      <button type="button" class="btn btn-sm" id="btn-reset-conc" style="background:#343a40;color:#fff;border-color:#868e96;">↻ 리셋</button>',
          '      <button type="button" class="btn btn-sm" id="btn-conc-back" style="background:#343a40;color:#fff;border-color:#868e96;">← 대기실</button>',
          '      <button type="button" class="iv-next-btn" id="btn-go-interview" style="flex:0 0 auto;padding:10px 20px !important;">면접실 입실하기 (다음) →</button>',
          '    </div>',
          '  </section>',
          !isSolo
            ? [
                '  <div class="conception-layout">',
                '    <section class="paper-card">',
                '      <div class="paper-header">',
                '        <div>',
                '          <span class="badge badge-solid">구상형 1 · ' + escapeHtml(cq.id) + '</span> ',
                '          <span class="badge">' + escapeHtml(cq.domain) + '</span>',
                '        </div>',
                '        <button type="button" class="btn btn-sm" id="btn-fav-conception">' + (isFav ? "★ 즐겨찾기됨" : "☆ 즐겨찾기") + '</button>',
                '      </div>',
                '      <h3 style="margin:0 0 10px;font-size:1.12rem;">' + escapeHtml(cq.title) + '</h3>',
                '      <div class="prompt-body">' + escapeHtml(cq.prompt) + '</div>',
                '      <ol class="subq-list">',
                (cq.subQuestions || []).map(function (sq) { return "<li>" + escapeHtml(sq) + "</li>"; }).join(""),
                '      </ol>',
                '      <div style="padding:8px 12px;border:1.5px solid var(--border);background:var(--surface-alt);font-size:0.84rem;margin-bottom:8px;">🔒 <strong>즉답형 1 · 즉답형 2 (2문항)</strong>은 면접실 입실 후 순서대로 공개됩니다.</div>',
                '      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:auto;">',
                '        <button type="button" class="btn btn-sm" id="btn-toggle-skeleton">' + (this.showSkeletonHint ? "▲ 답변 뼈대 힌트 접기" : "💡 3단계 답변 뼈대 힌트 보기") + '</button>',
                '      </div>',
                this.showSkeletonHint
                  ? '<div class="skeleton-box"><strong>구조화 답변 뼈대 가이드:</strong><ul>' +
                    (cq.skeleton || []).map(function (st) { return "<li>" + escapeHtml(st) + "</li>"; }).join("") +
                    "</ul></div>"
                  : "",
                '    </section>',
                '    <section class="paper-card">',
                '      <div class="paper-header">',
                '        <strong>📝 구상 메모지 (면접실 지참 가능 · 자동 저장)</strong>',
                '      </div>',
                '      <textarea class="memo-textarea" id="conception-memo-input" placeholder="두괄식 핵심 결론, 근거 2~3가지, 2026 부산 시책 키워드, 마무리 다짐 순으로 뼈대를 메모하세요...">' + escapeHtml(savedMemo) + '</textarea>',
                '    </section>',
                '  </div>'
              ].join("\n")
            : [
                '  <section class="iv-solo-memo-card">',
                '    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">',
                '      <span style="font-size:0.86rem;font-weight:800;">' + (this.showQuestionPrompt ? "등록된 구상형 문항이 없어 자유 구상 모드로 표시합니다." : "질문 숨김 모드 · 실제 스터디 문제지로 구상을 진행하세요. 종료 시 알림 소리가 울립니다.") + '</span>',
                '      <button type="button" class="btn btn-sm" id="btn-toggle-solo-memo">' + (this.showSoloMemo ? "메모 접기" : "📝 구상 메모 펼치기") + '</button>',
                '    </div>',
                this.showSoloMemo
                  ? '<textarea class="memo-textarea" id="conception-memo-input" style="min-height:140px;" placeholder="필요한 키워드를 자유롭게 메모하세요 (면접실에서 확인 가능)...">' + escapeHtml(savedMemo) + '</textarea>'
                  : "",
                '  </section>'
              ].join("\n"),
          '</div>'
        ].join("\n");

        root.querySelector("#btn-alarm-stop")?.addEventListener("click", function () {
          self.stopAlarm();
        });
        root.querySelector("#btn-pause-timer").addEventListener("click", function () {
          self.togglePause();
        });
        root.querySelector("#btn-reset-conc").addEventListener("click", function () {
          self.resetCurrentStageTimer();
        });
        root.querySelector("#btn-conc-back").addEventListener("click", function () {
          self.enterStage("waiting");
        });
        root.querySelector("#btn-go-interview").addEventListener("click", function () {
          self.proceedFromConceptionToInterview();
        });
        root.querySelector("#btn-fav-conception")?.addEventListener("click", function () {
          var res = ns.Store.toggleFavorite(cq.id);
          if (!res.ok) { alert(res.message); return; }
          self.renderStage();
        });
        root.querySelector("#btn-toggle-skeleton")?.addEventListener("click", function () {
          self.showSkeletonHint = !self.showSkeletonHint;
          self.renderStage();
        });
        root.querySelector("#btn-toggle-solo-memo")?.addEventListener("click", function () {
          self.showSoloMemo = !self.showSoloMemo;
          self.renderStage();
        });
        root.querySelector("#conception-memo-input")?.addEventListener("input", function (e) {
          try { window.localStorage.setItem(MEMO_KEY, e.target.value); } catch (err) {}
        });

        this.updateTimerUI();
        return;
      }

      if (this.stage === "interview") {
        var memoText = "";
        try { memoText = window.localStorage.getItem(MEMO_KEY) || "(작성된 구상 메모가 없습니다.)"; } catch (e) {}
        var curSlot = this.activeSlots[this.currentQuestionIdx] || { index: 0, label: "구상형 1", shortLabel: "구상1", type: "conception", question: null };
        var isLastSlot = this.currentQuestionIdx >= this.activeSlots.length - 1;
        var nextBtnLabel = isLastSlot
          ? "🏁 면접 종료 · 결과 보기 (마지막 랩 기록)"
          : "⏭ 다음 질문 넘어가기 · " + (this.activeSlots[this.currentQuestionIdx + 1]?.label || "다음") + " (랩 기록)";

        var pillsHtml = this.activeSlots.map(function (s, idx) {
          var lapRec = self.questionLaps.find(function (l) { return l.index === s.index; });
          if (lapRec) {
            return '<span class="iv-lap-pill is-done">' + escapeHtml(s.shortLabel) + ' ✓ ' + formatMMSS(lapRec.durationSec) + '</span>';
          }
          if (idx === self.currentQuestionIdx) {
            return '<span class="iv-lap-pill is-current" id="iv-lap-pill-current">' + escapeHtml(s.shortLabel) + ' ▶ 00:00</span>';
          }
          return '<span class="iv-lap-pill">' + escapeHtml(s.shortLabel) + ' · 대기</span>';
        }).join("");

        var sideCollapsed = this.interviewSideTab === "collapsed";
        var sideContentHtml = "";
        if (this.interviewSideTab === "question" && this.showQuestionPrompt) {
          var qObj = curSlot.question;
          sideContentHtml = qObj
            ? [
                '<div style="font-size:0.86rem;line-height:1.45;">',
                '  <div style="margin-bottom:4px;"><span class="badge badge-solid">' + escapeHtml(curSlot.label) + '</span> <span class="badge">' + escapeHtml(qObj.id) + '</span></div>',
                '  <strong>' + escapeHtml(qObj.title) + '</strong>',
                '  <p style="margin:4px 0 0;font-size:0.8rem;">' + escapeHtml(qObj.prompt) + '</p>',
                (qObj.subQuestions && qObj.subQuestions.length)
                  ? '<ol style="margin:4px 0 0;padding-left:18px;font-size:0.78rem;">' + qObj.subQuestions.map(function (sq) { return "<li>" + escapeHtml(sq) + "</li>"; }).join("") + '</ol>'
                  : "",
                '</div>'
              ].join("\n")
            : '<div style="font-size:0.82rem;color:var(--ink-muted);">현재 슬롯에 등록된 문항이 없어 자체 질문으로 진행합니다.</div>';
        } else if (this.interviewSideTab === "memo") {
          sideContentHtml = '<pre style="margin:0;white-space:pre-wrap;font-family:inherit;font-size:0.81rem;line-height:1.45;">' + escapeHtml(memoText) + '</pre>';
        }

        root.innerHTML = [
          '<div class="iv-interview-wrap">',
          '  <div class="iv-top-stack">',
          '    <div class="iv-top-strip">',
          '      <div class="camera-presets">',
          '        <button type="button" class="btn btn-sm btn-primary" data-cam="front">1 정면</button>',
          '        <button type="button" class="btn btn-sm" data-cam="left">2 왼쪽 위원</button>',
          '        <button type="button" class="btn btn-sm" data-cam="right">3 오른쪽 위원</button>',
          '        <button type="button" class="btn btn-sm" data-cam="desk">4 내 책상</button>',
          '      </div>',
          '      <div class="evaluator-cue-pill">👁 <span id="evaluator-cue-text">' + escapeHtml(this.cueMessage) + '</span></div>',
          '      <div style="display:flex;gap:6px;">',
          '        <button type="button" class="btn btn-sm" id="btn-iv-reset">↻ 초기화</button>',
          '        <button type="button" class="btn btn-sm" id="btn-finish-early">조기 종료 · 결과</button>',
          '      </div>',
          '    </div>',
          '    <div id="iv-alarm-banner" class="iv-alarm-banner ' + (this.alarmActive ? "is-active" : "") + '">',
          '      <span id="iv-alarm-msg">🔔 ' + escapeHtml(this.alarmMessage || "면접 답변 시간(10분)이 종료되었습니다.") + '</span>',
          '      <button type="button" class="btn btn-sm" id="btn-alarm-stop" style="background:#fff;color:#111;">🔕 알람 끄기</button>',
          '    </div>',
          '  </div>',
          '  <div class="iv-interview-dock ' + (sideCollapsed ? "is-side-collapsed" : "") + '">',
          '    <section class="iv-elec-shell iv-elec-interview">',
          '      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:6px;">',
          '        <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">',
          '          <span class="iv-elec-badge is-accent">' + escapeHtml((this.currentQuestionIdx + 1) + "/" + this.activeSlots.length + " · " + curSlot.label) + '</span>',
          '          <span class="iv-elec-badge">' + (this.clockMode === "stopwatch" ? "스톱워치" : "타이머 · 합산 10:00") + '</span>',
          '        </div>',
          '        <span class="iv-elec-badge" id="iv-main-status">진행 중</span>',
          '      </div>',
          '      <div class="iv-lap-pills">' + pillsHtml + '</div>',
          '      <div class="iv-dual-clocks">',
          '        <div class="iv-clock-block">',
          '          <div class="iv-clock-block-label">전체 답변 시간 (구상1 · 즉답1 · 즉답2 합산)</div>',
          '          <div id="iv-main-clock" class="iv-digits iv-clock-main ' + (this.clockMode === "stopwatch" ? "is-stopwatch" : "") + '">' + (this.clockMode === "stopwatch" ? "00:00" : "10:00") + '</div>',
          '        </div>',
          '        <div class="iv-clock-block">',
          '          <div class="iv-clock-block-label">현재 질문 경과 · ' + escapeHtml(curSlot.label) + ' (LAP)</div>',
          '          <div id="iv-lap-clock" class="iv-digits iv-clock-lap">00:00</div>',
          '        </div>',
          '      </div>',
          '      <div class="iv-progress-track"><div id="iv-main-progress" class="iv-progress-fill"></div></div>',
          '      <div class="iv-dock-actions">',
          '        <button type="button" class="btn btn-sm" id="btn-iv-pause" style="background:#fff;color:#111;padding:9px 12px;font-weight:800;">' + (this.timerRunning ? "⏸ 일시정지" : "▶ 재개") + '</button>',
          '        <button type="button" class="iv-next-btn ' + (isLastSlot ? "is-finish" : "") + '" id="btn-next-question">' + escapeHtml(nextBtnLabel) + '</button>',
          '      </div>',
          '    </section>',
          '    <aside class="iv-side-dock ' + (sideCollapsed ? "is-collapsed" : "") + '">',
          '      <div class="iv-side-tabs">',
          '        <div style="display:flex;gap:4px;flex-wrap:wrap;">',
          this.showQuestionPrompt
            ? '<button type="button" class="btn btn-sm ' + (this.interviewSideTab === "question" ? "btn-primary" : "") + '" data-side-tab="question">질문 보기</button>'
            : "",
          '          <button type="button" class="btn btn-sm ' + (this.interviewSideTab === "memo" ? "btn-primary" : "") + '" data-side-tab="memo">📋 메모</button>',
          '        </div>',
          sideCollapsed
            ? ''
            : '<button type="button" class="btn btn-sm" data-side-tab="collapsed">접기 ▾</button>',
          '      </div>',
          sideCollapsed
            ? ''
            : sideContentHtml,
          '    </aside>',
          '  </div>',
          '</div>'
        ].join("\n");

        root.querySelectorAll("[data-cam]").forEach(function (btn) {
          btn.addEventListener("click", function () {
            self.setCamera(btn.getAttribute("data-cam"));
          });
        });
        root.querySelector("#btn-alarm-stop")?.addEventListener("click", function () {
          self.stopAlarm();
        });
        root.querySelector("#btn-iv-pause").addEventListener("click", function () {
          self.togglePause();
        });
        root.querySelector("#btn-iv-reset").addEventListener("click", function () {
          self.resetCurrentStageTimer();
        });
        root.querySelector("#btn-finish-early").addEventListener("click", function () {
          self.finishInterviewEarly();
        });
        root.querySelector("#btn-next-question").addEventListener("click", function () {
          self.advanceQuestionOrFinish();
        });
        root.querySelectorAll("[data-side-tab]").forEach(function (btn) {
          btn.addEventListener("click", function () {
            self.interviewSideTab = btn.getAttribute("data-side-tab");
            self.renderStage();
          });
        });

        this.updateTimerUI();
        return;
      }

      if (this.stage === "report") {
        var conceptionSec = Math.floor(this.conceptionElapsedMs / 1000);
        var totalAnsSec = this.questionLaps.reduce(function (acc, l) { return acc + l.durationSec; }, 0);
        var grandTotalSec = (this.conceptionUsed ? conceptionSec : 0) + totalAnsSec;
        var diffSec = totalAnsSec - INTERVIEW_LIMIT_SEC;
        var diffLabel = diffSec > 0
          ? "초과 +" + formatMMSS(diffSec)
          : (diffSec === 0 ? "정확히 10:00" : "여유 " + formatMMSS(-diffSec));
        var scaleMaxSec = Math.max(INTERVIEW_LIMIT_SEC, totalAnsSec, 1);

        var rowsHtml = "";
        if (this.conceptionUsed) {
          var concPct = Math.min(100, Math.round((conceptionSec / CONCEPTION_LIMIT_SEC) * 100));
          rowsHtml += [
            '<tr class="is-conception-row">',
            '  <td><span class="badge">구상실</span></td>',
            '  <td>사전 구상 시간 (최대 10:00)</td>',
            '  <td class="iv-mono"><strong>' + formatMMSS(conceptionSec) + '</strong></td>',
            '  <td class="iv-mono">00:00 → ' + formatMMSS(conceptionSec) + '</td>',
            '  <td><div class="iv-bar-track"><div class="iv-bar-fill is-conception" style="width:' + concPct + '%"></div></div></td>',
            '  <td>' + (conceptionSec > CONCEPTION_LIMIT_SEC ? "초과 +" + formatMMSS(conceptionSec - CONCEPTION_LIMIT_SEC) : concPct + "% 사용") + '</td>',
            '</tr>'
          ].join("\n");
        }

        this.activeSlots.forEach(function (slot) {
          var lap = self.questionLaps.find(function (l) { return l.index === slot.index; });
          if (lap) {
            var shareOfTotal = totalAnsSec > 0 ? Math.round((lap.durationSec / totalAnsSec) * 100) : 0;
            var barW = Math.min(100, Math.round((lap.durationSec / scaleMaxSec) * 100));
            rowsHtml += [
              '<tr>',
              '  <td><span class="badge ' + (slot.type === "conception" ? "badge-solid" : "") + '">' + escapeHtml(slot.label) + '</span></td>',
              '  <td>' + escapeHtml(lap.title) + '</td>',
              '  <td class="iv-mono"><strong>' + formatMMSS(lap.durationSec) + '</strong></td>',
              '  <td class="iv-mono">' + formatMMSS(lap.startSec) + ' → ' + formatMMSS(lap.endSec) + '</td>',
              '  <td><div class="iv-bar-track"><div class="iv-bar-fill" style="width:' + barW + '%"></div></div></td>',
              '  <td>답변 내 ' + shareOfTotal + '%</td>',
              '</tr>'
            ].join("\n");
          } else {
            rowsHtml += [
              '<tr style="color:#868e96;">',
              '  <td><span class="badge">' + escapeHtml(slot.label) + '</span></td>',
              '  <td>미진행</td>',
              '  <td class="iv-mono">-</td>',
              '  <td class="iv-mono">-</td>',
              '  <td><div class="iv-bar-track"></div></td>',
              '  <td>미측정</td>',
              '</tr>'
            ].join("\n");
          }
        });

        rowsHtml += [
          '<tr class="is-total-row">',
          '  <td colspan="2">답변 합계 (' + this.questionLaps.length + '/' + this.activeSlots.length + '문제 · 기준 10:00)</td>',
          '  <td class="iv-mono">' + formatMMSS(totalAnsSec) + '</td>',
          '  <td class="iv-mono">00:00 → ' + formatMMSS(totalAnsSec) + '</td>',
          '  <td><div class="iv-bar-track"><div class="iv-bar-fill ' + (diffSec > 0 ? "is-over" : "") + '" style="width:' + Math.min(100, Math.round((totalAnsSec / scaleMaxSec) * 100)) + '%"></div></div></td>',
          '  <td>' + escapeHtml(diffLabel) + '</td>',
          '</tr>'
        ].join("\n");

        var domains = ns.RUBRIC_DOMAINS || [];
        var totalScore = 0;
        var maxScore = domains.length * 5;
        domains.forEach(function (d) {
          if (!self.rubricScores[d.id]) self.rubricScores[d.id] = 4;
          totalScore += self.rubricScores[d.id];
        });

        var checkpoints = [];
        if (this.showQuestionPrompt) {
          this.activeSlots.forEach(function (s) {
            if (s.question && Array.isArray(s.question.checkpoints)) {
              checkpoints = checkpoints.concat(s.question.checkpoints.map(function (c) {
                return "[" + s.label + "] " + c;
              }));
            }
          });
        }

        root.innerHTML = [
          '<div class="report-modal">',
          '  <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;padding-bottom:12px;border-bottom:2px solid var(--border);">',
          '    <div>',
          '      <span class="badge badge-solid">면접 종료 · 시간 기록 & 점검 리포트</span>',
          '      <h2 style="margin:6px 0 0;font-size:1.34rem;">문제별 답변 시간 정리표</h2>',
          '    </div>',
          '    <div style="display:flex;gap:8px;flex-wrap:wrap;">',
          '      <button type="button" class="btn btn-sm" id="btn-copy-laps">📋 시간 기록 복사</button>',
          '      <button type="button" class="btn btn-sm btn-primary" id="btn-report-restart">🔄 대기실로 돌아가 새 연습</button>',
          '    </div>',
          '  </div>',
          '  <div class="iv-kpi-grid">',
          '    <div class="iv-kpi-card">',
          '      <div class="iv-kpi-label">구상 시간 (최대 10:00)</div>',
          '      <div class="iv-kpi-value">' + (this.conceptionUsed ? formatMMSS(conceptionSec) : "미사용") + '</div>',
          '    </div>',
          '    <div class="iv-kpi-card">',
          '      <div class="iv-kpi-label">3문제 답변 합계</div>',
          '      <div class="iv-kpi-value ' + (diffSec > 0 ? "is-over" : "is-ok") + '">' + formatMMSS(totalAnsSec) + '</div>',
          '    </div>',
          '    <div class="iv-kpi-card">',
          '      <div class="iv-kpi-label">10분 기준 여유/초과</div>',
          '      <div class="iv-kpi-value ' + (diffSec > 0 ? "is-over" : "is-ok") + '">' + escapeHtml(diffLabel) + '</div>',
          '    </div>',
          '    <div class="iv-kpi-card">',
          '      <div class="iv-kpi-label">전체 총 소요 시간</div>',
          '      <div class="iv-kpi-value">' + formatMMSS(grandTotalSec) + '</div>',
          '    </div>',
          '  </div>',
          '  <div class="iv-lap-table-wrap">',
          '    <table class="iv-lap-table">',
          '      <thead><tr><th>구분</th><th>문항</th><th>소요 시간</th><th>누적 구간</th><th>시간 비중</th><th>비고</th></tr></thead>',
          '      <tbody>' + rowsHtml + '</tbody>',
          '    </table>',
          '  </div>',
          checkpoints.length
            ? '<div style="margin:14px 0;padding:12px;background:var(--surface-alt);border:1.5px solid var(--border);"><strong>✔ 출제 문항 필수 포함 체크포인트</strong><ul style="margin:6px 0 0;padding-left:20px;font-size:0.86rem;">' +
              checkpoints.map(function (c) { return "<li><label><input type='checkbox'> " + escapeHtml(c) + "</label></li>"; }).join("") +
              "</ul></div>"
            : "",
          domains.length
            ? [
                '  <div style="margin-top:16px;padding-top:12px;border-top:2px solid var(--border-soft);">',
                '    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:8px;">',
                '      <h3 style="margin:0;font-size:1.05rem;">6대 루브릭 자가 점검표</h3>',
                '      <strong style="font-size:1.08rem;">총점: ' + totalScore + ' / ' + maxScore + '점</strong>',
                '    </div>',
                domains.map(function (d) {
                  var cur = self.rubricScores[d.id] || 4;
                  return [
                    '<div class="rubric-row">',
                    '  <div style="flex:1;">',
                    '    <strong>' + escapeHtml(d.title) + '</strong>',
                    '    <div style="font-size:0.82rem;color:var(--ink-muted);margin-top:2px;">' + escapeHtml(d.description) + '</div>',
                    '  </div>',
                    '  <div class="score-btns">',
                    [1, 2, 3, 4, 5].map(function (n) {
                      return '<button type="button" class="score-btn ' + (cur === n ? "active" : "") + '" data-rub="' + d.id + '" data-val="' + n + '">' + n + '</button>';
                    }).join(""),
                    '  </div>',
                    '</div>'
                  ].join("\n");
                }).join("\n"),
                '  </div>'
              ].join("\n")
            : "",
          '  <div style="display:flex;justify-content:flex-end;gap:10px;margin-top:16px;flex-wrap:wrap;">',
          '    <button type="button" class="btn" id="btn-report-dict">📚 시책 사전으로 복습</button>',
          '    <button type="button" class="btn btn-primary" id="btn-report-restart-bottom">🔄 대기실로 돌아가 새 세트 연습</button>',
          '  </div>',
          '</div>'
        ].join("\n");

        root.querySelector("#btn-copy-laps").addEventListener("click", function () {
          var lines = [
            "[2026 사서교사 심층면접 시간 기록]",
            "- 시계 모드: " + (self.clockMode === "stopwatch" ? "스톱워치" : "타이머 (10:00 기준)") + " / 질문 제시: " + (self.showQuestionPrompt ? "ON" : "OFF"),
            "- 구상 시간: " + (self.conceptionUsed ? formatMMSS(conceptionSec) + " / 10:00" : "미사용")
          ];
          self.activeSlots.forEach(function (slot) {
            var lap = self.questionLaps.find(function (l) { return l.index === slot.index; });
            lines.push(
              lap
                ? "- " + slot.label + ": " + formatMMSS(lap.durationSec) + " (" + formatMMSS(lap.startSec) + " → " + formatMMSS(lap.endSec) + ")"
                : "- " + slot.label + ": 미진행"
            );
          });
          lines.push("- 답변 합계: " + formatMMSS(totalAnsSec) + " (" + diffLabel + ")");
          lines.push("- 전체 총 소요: " + formatMMSS(grandTotalSec));
          var text = lines.join("\n");

          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(function () {
              alert("시간 기록이 클립보드에 복사되었습니다.");
            }).catch(function () {
              prompt("아래 내용을 복사하세요:", text);
            });
          } else {
            prompt("아래 내용을 복사하세요:", text);
          }
        });

        root.querySelectorAll("[data-rub]").forEach(function (btn) {
          btn.addEventListener("click", function () {
            self.rubricScores[btn.getAttribute("data-rub")] = Number(btn.getAttribute("data-val"));
            self.renderStage();
          });
        });
        root.querySelector("#btn-report-dict").addEventListener("click", function () {
          DictionaryDrawer.open("policies");
        });
        root.querySelector("#btn-report-restart").addEventListener("click", function () {
          self.enterStage("waiting");
        });
        root.querySelector("#btn-report-restart-bottom").addEventListener("click", function () {
          self.enterStage("waiting");
        });

        this.updateTimerUI();
      }
    }
  };

  ns.DictionaryDrawer = DictionaryDrawer;
  ns.InterviewController = InterviewController;
})(window.InterviewApp);
