/**
 * ============================================================================
 * 심층면접 진행 · 부산 시책 사전 드로어 · 커스텀 질문 · 루브릭 리포트 UI (interview-ui.js)
 * - 1. 대기실 설정 (실전 세트 / 영역 필터 / 즐겨찾기 필터 / 평가위원 스타일)
 * - 2. 구상실 10분 타이머 + 문제지 + 자동저장 메모장 + 3단계 답변 뼈대 힌트
 * - 3. 면접실 10분 타이머 + 카메라 프리셋(1~4키) + 즉답형 공개 + 현장 행동 큐
 * - 4. 부산 시책 사전 슬라이드 드로어 (실시간 검색 하이라이트 · 🧠 암기 모드 · 커스텀 질문)
 * - 5. 면접 종료 후 6대 루브릭 자가 점검 성적표
 * ============================================================================
 */

window.InterviewApp = window.InterviewApp || {};

(function (ns) {
  "use strict";

  var MEMO_KEY = "InterviewApp_v2_conception_memo";
  var LAUNCH_Q_KEY = "InterviewApp_v2_launch_question_id";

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

  /* --------------------------------------------------------------------------
     부산 시책 사전 슬라이드 드로어 & 암기 모드 & 커스텀 질문
     -------------------------------------------------------------------------- */
  var DictionaryDrawer = {
    backdropEl: null,
    activeTab: "policies", // "vision" | "policies" | "questions" | "custom"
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
     심층면접 현장 체험 컨트롤러 (interview.html)
     -------------------------------------------------------------------------- */
  var InterviewController = {
    stage: "waiting", // "waiting" | "conception" | "interview" | "report"
    examMode: "full_set", // "full_set" | "conception_only" | "immediate_only"
    domainFilter: "ALL",
    onlyFavorites: false,
    evaluatorStyle: "balanced",
    currentConceptionQ: null,
    currentImmediateQ: null,
    immediateRevealed: false,
    showSkeletonHint: false,
    showMemoInInterview: true,
    timerSeconds: 600,
    timerRunning: false,
    timerHandle: null,
    oneMinWarned: false,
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

      // 외부(엑셀 DB 또는 사전 드로어)에서 특정 문항으로 바로 출제 요청된 경우 확인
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
          }
        });
      }

      window.addEventListener("keydown", function (e) {
        if (self.stage !== "interview") return;
        if (e.target && (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA")) return;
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

    pickQuestions: function (forcedId) {
      var region = ns.Store.getActiveRegion();
      var all = ns.Store.getMergedQuestions(region);
      var self = this;

      if (forcedId) {
        var found = all.find(function (q) { return q.id === forcedId; });
        if (found) {
          if (found.type === "immediate") {
            this.examMode = "immediate_only";
            this.currentConceptionQ = null;
            this.currentImmediateQ = found;
          } else {
            this.examMode = "conception_only";
            this.currentConceptionQ = found;
            this.currentImmediateQ = null;
          }
          return true;
        }
      }

      var pool = all.filter(function (q) {
        if (self.domainFilter !== "ALL" && q.domain !== self.domainFilter) return false;
        if (self.onlyFavorites && !q.isFavorite) return false;
        return true;
      });

      var conceptions = pool.filter(function (q) { return q.type === "conception"; });
      var immediates = pool.filter(function (q) { return q.type === "immediate"; });

      if (!conceptions.length && !immediates.length) {
        alert("선택한 조건(영역/즐겨찾기)에 해당하는 문항이 없습니다. 필터를 초기화해 주세요.");
        return false;
      }

      this.currentConceptionQ = conceptions.length
        ? conceptions[Math.floor(Math.random() * conceptions.length)]
        : all.find(function (q) { return q.type === "conception"; });

      this.currentImmediateQ = immediates.length
        ? immediates[Math.floor(Math.random() * immediates.length)]
        : all.find(function (q) { return q.type === "immediate"; });

      return true;
    },

    startWithSpecificQuestion: function (qid) {
      if (!this.pickQuestions(qid)) return;
      this.enterStage(this.currentConceptionQ ? "conception" : "interview");
    },

    beginExam: function () {
      if (!this.pickQuestions(null)) return;
      if (ns.SceneCore) {
        ns.SceneCore.setEvaluatorStyle(this.evaluatorStyle);
        ns.SceneCore.triggerDoorOpen();
      }
      var self = this;
      setTimeout(function () {
        if (self.examMode === "immediate_only") {
          self.enterStage("interview");
        } else {
          self.enterStage("conception");
        }
      }, 650);
    },

    enterStage: function (nextStage) {
      this.stage = nextStage;
      this.oneMinWarned = false;
      this.showSkeletonHint = false;

      if (ns.SceneCore) {
        ns.SceneCore.setStage(nextStage === "report" ? "interview" : nextStage);
      }

      if (nextStage === "conception") {
        this.timerSeconds = 600;
        this.timerRunning = true;
        if (ns.SoundFX) ns.SoundFX.playChime();
      } else if (nextStage === "interview") {
        this.timerSeconds = 600;
        this.timerRunning = true;
        this.immediateRevealed = this.examMode === "immediate_only";
        if (ns.SoundFX) ns.SoundFX.playChime();
      } else {
        this.timerRunning = false;
      }

      this.renderStage();
    },

    startTimerLoop: function () {
      var self = this;
      if (this.timerHandle) clearInterval(this.timerHandle);
      this.timerHandle = setInterval(function () {
        if (!self.timerRunning) return;
        if (self.timerSeconds > 0) {
          self.timerSeconds -= 1;
          if (self.timerSeconds === 60 && !self.oneMinWarned) {
            self.oneMinWarned = true;
            if (ns.SoundFX) ns.SoundFX.playWarning();
          }
          self.updateTimerHUD();
        } else {
          self.timerRunning = false;
          if (ns.SoundFX) ns.SoundFX.playChime();
          if (self.stage === "conception") {
            alert("구상 시간(10분)이 종료되었습니다. 면접실로 입실합니다.");
            self.enterStage("interview");
          } else if (self.stage === "interview") {
            alert("면접 시간(10분)이 종료되었습니다. 자기평가 루브릭으로 이동합니다.");
            self.enterStage("report");
          }
        }
      }, 1000);
    },

    updateTimerHUD: function () {
      var el = document.getElementById("hud-timer");
      if (!el) return;
      el.textContent = "⏱ " + formatMMSS(this.timerSeconds);
      el.classList.toggle("warning", this.timerRunning && this.timerSeconds <= 60);
    },

    renderStage: function () {
      var self = this;
      var root = document.getElementById("stage-overlay");
      var stagePill = document.getElementById("hud-stage-pill");
      if (!root) return;

      var stageLabels = {
        waiting: "1단계 · 면접 대기실",
        conception: "2단계 · 구상실 (10분)",
        interview: "3단계 · 제1면접실 (10분)",
        report: "4단계 · 6대 루브릭 자가 점검"
      };
      if (stagePill) stagePill.textContent = stageLabels[this.stage] || "";
      this.updateTimerHUD();

      if (this.stage === "waiting") {
        var regions = ns.Store.getAllRegions();
        var activeReg = ns.Store.getActiveRegion();
        var isMember = ns.Auth && ns.Auth.isMember();

        root.innerHTML = [
          '<div class="waiting-panel">',
          '  <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">',
          '    <span class="badge badge-solid">2026 사서교사 심층면접 현장 시뮬레이션</span>',
          '    <span class="badge">구상 10분 + 면접 10분</span>',
          '  </div>',
          '  <h2 style="margin:10px 0 4px;font-size:1.38rem;">제1면접실 입실 전 시험 조건 설정</h2>',
          '  <p style="margin:0;font-size:0.88rem;color:var(--ink-muted);">실제 시험장과 동일한 구상실 착석 → 문 열림 → 면접실 3인 평가위원 대면 절차를 체험합니다.</p>',
          '  <div class="waiting-grid">',
          '    <div class="form-group">',
          '      <label>진행 모드 선택</label>',
          '      <select class="select-field" id="cfg-exam-mode">',
          '        <option value="full_set"' + (this.examMode === "full_set" ? " selected" : "") + '>실전 세트 (구상형 1문항 + 즉답형 1문항)</option>',
          '        <option value="conception_only"' + (this.examMode === "conception_only" ? " selected" : "") + '>구상형 단독 연습 (1문항 집중)</option>',
          '        <option value="immediate_only"' + (this.examMode === "immediate_only" ? " selected" : "") + '>즉답형 단독 연습 (면접실 바로 입실)</option>',
          '      </select>',
          '    </div>',
          '    <div class="form-group">',
          '      <label>출제 지역(시·도교육청)</label>',
          '      <select class="select-field" id="cfg-region">',
          '        <option value="ALL"' + (activeReg === "ALL" ? " selected" : "") + '>전체 등록 지역 통합</option>',
          regions.map(function (r) {
            return '<option value="' + escapeHtml(r.code) + '"' + (activeReg === r.code ? " selected" : "") + '>' + escapeHtml(r.label) + '</option>';
          }).join(""),
          '      </select>',
          '    </div>',
          '    <div class="form-group">',
          '      <label>출제 영역 필터</label>',
          '      <select class="select-field" id="cfg-domain">',
          '        <option value="ALL">전 영역 무작위 출제</option>',
          '        <option value="독서·수업">독서·수업 (Co-teaching · IB · 비경쟁토론)</option>',
          '        <option value="학생지원·갈등">학생지원·갈등 (학생맞춤통합지원 · B30 · 관계회복)</option>',
          '        <option value="디지털·AI">디지털·AI (PenGPT · BeAT · 저작권)</option>',
          '        <option value="장서·운영">장서·운영 (운영위원회 · 폐기 · 독서로)</option>',
          '        <option value="정책·시책">정책·시책 (책똑똑 · 별빛도서관 · 아침체인지)</option>',
          '      </select>',
          '    </div>',
          '    <div class="form-group">',
          '      <label>평가위원 반응 스타일</label>',
          '      <select class="select-field" id="cfg-eval-style">',
          '        <option value="balanced"' + (this.evaluatorStyle === "balanced" ? " selected" : "") + '>표준 균형형 (경청 · 고개 끄덕임 · 메모)</option>',
          '        <option value="strict"' + (this.evaluatorStyle === "strict" ? " selected" : "") + '>엄격 압박형 (진지한 시선 · 시간 점검)</option>',
          '        <option value="notetaker"' + (this.evaluatorStyle === "notetaker" ? " selected" : "") + '>기록 집중형 (고개 숙여 키워드 속기)</option>',
          '      </select>',
          '    </div>',
          '  </div>',
          '  <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;padding-top:10px;border-top:1.5px solid var(--border-soft);">',
          '    <label style="font-size:0.86rem;font-weight:700;">',
          '      <input type="checkbox" id="cfg-fav-only"' + (this.onlyFavorites ? " checked" : "") + (isMember ? "" : " disabled") + '> ★ 내가 즐겨찾기한 문항에서만 출제 ' + (isMember ? "" : "(로그인 전용)"),
          '    </label>',
          '    <button type="button" class="btn btn-primary" id="btn-start-exam">🚪 구상실 입실하기 (시험 시작)</button>',
          '  </div>',
          '</div>'
        ].join("\n");

        root.querySelector("#cfg-exam-mode").addEventListener("change", function (e) {
          self.examMode = e.target.value;
        });
        root.querySelector("#cfg-region").addEventListener("change", function (e) {
          ns.Store.setActiveRegion(e.target.value);
        });
        root.querySelector("#cfg-domain").addEventListener("change", function (e) {
          self.domainFilter = e.target.value;
        });
        root.querySelector("#cfg-eval-style").addEventListener("change", function (e) {
          self.evaluatorStyle = e.target.value;
        });
        var favChk = root.querySelector("#cfg-fav-only");
        if (favChk) {
          favChk.addEventListener("change", function (e) {
            self.onlyFavorites = e.target.checked;
          });
        }
        root.querySelector("#btn-start-exam").addEventListener("click", function () {
          self.beginExam();
        });
        return;
      }

      if (this.stage === "conception") {
        var cq = this.currentConceptionQ;
        var savedMemo = "";
        try { savedMemo = window.localStorage.getItem(MEMO_KEY) || ""; } catch (e) {}
        var isFav = ns.Store.isFavorite(cq.id);

        root.innerHTML = [
          '<div class="conception-layout">',
          '  <section class="paper-card">',
          '    <div class="paper-header">',
          '      <div>',
          '        <span class="badge badge-solid">구상형 문제지 · ' + escapeHtml(cq.id) + '</span> ',
          '        <span class="badge">' + escapeHtml(cq.domain) + '</span>',
          '      </div>',
          '      <button type="button" class="btn btn-sm" id="btn-fav-conception">' + (isFav ? "★ 즐겨찾기됨" : "☆ 즐겨찾기") + '</button>',
          '    </div>',
          '    <h3 style="margin:0 0 10px;font-size:1.12rem;">' + escapeHtml(cq.title) + '</h3>',
          '    <div class="prompt-body">' + escapeHtml(cq.prompt) + '</div>',
          '    <ol class="subq-list">',
          (cq.subQuestions || []).map(function (sq) { return "<li>" + escapeHtml(sq) + "</li>"; }).join(""),
          '    </ol>',
          this.examMode === "full_set"
            ? '<div style="padding:8px 12px;border:1.5px solid var(--border);background:var(--surface-alt);font-size:0.84rem;margin-bottom:8px;">🔒 <strong>즉답형 1문항</strong>은 면접실 입실 후 평가위원의 질문으로 공개됩니다.</div>'
            : "",
          '    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:auto;">',
          '      <button type="button" class="btn btn-sm" id="btn-toggle-skeleton">' + (this.showSkeletonHint ? "▲ 답변 뼈대 힌트 접기" : "💡 3단계 답변 뼈대 힌트 보기") + '</button>',
          '    </div>',
          this.showSkeletonHint
            ? '<div class="skeleton-box"><strong>구조화 답변 뼈대 가이드:</strong><ul>' +
              (cq.skeleton || []).map(function (st) { return "<li>" + escapeHtml(st) + "</li>"; }).join("") +
              "</ul></div>"
            : "",
          '  </section>',
          '  <section class="paper-card">',
          '    <div class="paper-header">',
          '      <strong>📝 구상 메모지 (면접실 지참 가능 · 자동 저장)</strong>',
          '      <div style="display:flex;gap:6px;">',
          '        <button type="button" class="btn btn-sm" id="btn-pause-timer">' + (this.timerRunning ? "⏸ 일시정지" : "▶ 재개") + '</button>',
          '        <button type="button" class="btn btn-sm btn-primary" id="btn-go-interview">면접실 입실 →</button>',
          '      </div>',
          '    </div>',
          '    <textarea class="memo-textarea" id="conception-memo-input" placeholder="두괄식 핵심 결론, 근거 2~3가지, 2026 부산 시책 키워드, 마무리 다짐 순으로 뼈대를 메모하세요...">' + escapeHtml(savedMemo) + '</textarea>',
          '  </section>',
          '</div>'
        ].join("\n");

        root.querySelector("#btn-fav-conception").addEventListener("click", function () {
          var res = ns.Store.toggleFavorite(cq.id);
          if (!res.ok) { alert(res.message); return; }
          self.renderStage();
        });
        root.querySelector("#btn-toggle-skeleton").addEventListener("click", function () {
          self.showSkeletonHint = !self.showSkeletonHint;
          self.renderStage();
        });
        root.querySelector("#btn-pause-timer").addEventListener("click", function () {
          self.timerRunning = !self.timerRunning;
          self.renderStage();
        });
        root.querySelector("#btn-go-interview").addEventListener("click", function () {
          self.enterStage("interview");
        });
        root.querySelector("#conception-memo-input").addEventListener("input", function (e) {
          try { window.localStorage.setItem(MEMO_KEY, e.target.value); } catch (err) {}
        });
        return;
      }

      if (this.stage === "interview") {
        var memoText = "";
        try { memoText = window.localStorage.getItem(MEMO_KEY) || "(작성된 구상 메모가 없습니다.)"; } catch (e) {}
        var iq = this.currentImmediateQ;
        var cq2 = this.currentConceptionQ;

        root.innerHTML = [
          '<div class="interview-hud-wrap">',
          '  <div class="interview-top-strip">',
          '    <div class="camera-presets">',
          '      <button type="button" class="btn btn-sm btn-primary" data-cam="front">1 정면 전체</button>',
          '      <button type="button" class="btn btn-sm" data-cam="left">2 왼쪽 위원</button>',
          '      <button type="button" class="btn btn-sm" data-cam="right">3 오른쪽 위원</button>',
          '      <button type="button" class="btn btn-sm" data-cam="desk">4 내 책상 메모</button>',
          '    </div>',
          '    <div class="evaluator-cue-pill">👁 <span id="evaluator-cue-text">' + escapeHtml(this.cueMessage) + '</span></div>',
          '    <div style="display:flex;gap:6px;">',
          '      <button type="button" class="btn btn-sm" id="btn-iv-pause">' + (this.timerRunning ? "⏸ 일시정지" : "▶ 재개") + '</button>',
          '      <button type="button" class="btn btn-sm btn-primary" id="btn-finish-interview">답변 완료 · 채점표 →</button>',
          '    </div>',
          '  </div>',
          '  <div class="interview-bottom-dock">',
          '    <div class="dock-card">',
          cq2
            ? '<div style="margin-bottom:8px;padding-bottom:8px;border-bottom:1px dashed var(--border-soft);"><span class="badge">구상형 (' + escapeHtml(cq2.id) + ')</span> <strong>' + escapeHtml(cq2.title) + '</strong></div>'
            : "",
          iq
            ? (this.immediateRevealed
                ? '<div><span class="badge badge-solid">즉답형 질문 공개 (' + escapeHtml(iq.id) + ')</span> <strong>' + escapeHtml(iq.title) + '</strong><p style="margin:6px 0;font-size:0.88rem;">' + escapeHtml(iq.prompt) + '</p></div>'
                : '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;"><span>구상형 답변을 마쳤다면 평가위원의 즉답형 질문을 확인하세요.</span><button type="button" class="btn btn-sm btn-primary" id="btn-reveal-immediate">🎙 즉답형 질문 듣기 (공개)</button></div>')
            : '<div style="font-size:0.86rem;color:var(--ink-muted);">구상형 단독 연습 모드입니다. 시간 배분(약 6~7분)에 맞춰 발표를 진행하세요.</div>',
          '    </div>',
          '    <div class="dock-card">',
          '      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">',
          '        <strong style="font-size:0.84rem;">📋 내 구상 메모지</strong>',
          '        <button type="button" class="btn btn-sm" id="btn-toggle-memo-view">' + (this.showMemoInInterview ? "숨기기" : "펼치기") + '</button>',
          '      </div>',
          this.showMemoInInterview
            ? '<pre style="margin:0;white-space:pre-wrap;font-family:inherit;font-size:0.84rem;line-height:1.5;">' + escapeHtml(memoText) + '</pre>'
            : '<div style="font-size:0.8rem;color:var(--ink-muted);">시선 처리를 위해 메모가 접혀 있습니다.</div>',
          '    </div>',
          '  </div>',
          '</div>'
        ].join("\n");

        root.querySelectorAll("[data-cam]").forEach(function (btn) {
          btn.addEventListener("click", function () {
            self.setCamera(btn.getAttribute("data-cam"));
          });
        });
        root.querySelector("#btn-iv-pause").addEventListener("click", function () {
          self.timerRunning = !self.timerRunning;
          self.renderStage();
        });
        root.querySelector("#btn-finish-interview").addEventListener("click", function () {
          self.enterStage("report");
        });
        var revBtn = root.querySelector("#btn-reveal-immediate");
        if (revBtn) {
          revBtn.addEventListener("click", function () {
            self.immediateRevealed = true;
            if (ns.SoundFX) ns.SoundFX.playChime();
            self.renderStage();
          });
        }
        root.querySelector("#btn-toggle-memo-view").addEventListener("click", function () {
          self.showMemoInInterview = !self.showMemoInInterview;
          self.renderStage();
        });
        return;
      }

      if (this.stage === "report") {
        var domains = ns.RUBRIC_DOMAINS || [];
        var total = 0;
        var maxTotal = domains.length * 5;
        domains.forEach(function (d) {
          if (!self.rubricScores[d.id]) self.rubricScores[d.id] = 4;
          total += self.rubricScores[d.id];
        });

        var checkpoints = [];
        if (this.currentConceptionQ && this.currentConceptionQ.checkpoints) {
          checkpoints = checkpoints.concat(this.currentConceptionQ.checkpoints);
        }
        if (this.currentImmediateQ && this.currentImmediateQ.checkpoints) {
          checkpoints = checkpoints.concat(this.currentImmediateQ.checkpoints);
        }

        root.innerHTML = [
          '<div class="report-modal">',
          '  <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;padding-bottom:12px;border-bottom:2px solid var(--border);">',
          '    <div>',
          '      <span class="badge badge-solid">면접 종료 · 자가 채점 리포트</span>',
          '      <h2 style="margin:6px 0 0;font-size:1.35rem;">2026 부산 사서교사 심층면접 6대 루브릭 점검표</h2>',
          '    </div>',
          '    <div style="font-size:1.35rem;font-weight:900;">총점: ' + total + ' / ' + maxTotal + '점</div>',
          '  </div>',
          checkpoints.length
            ? '<div style="margin:14px 0;padding:12px;background:var(--surface-alt);border:1.5px solid var(--border);"><strong>✔ 출제 문항 필수 포함 체크포인트</strong><ul style="margin:6px 0 0;padding-left:20px;font-size:0.86rem;">' +
              checkpoints.map(function (c) { return "<li><label><input type='checkbox'> " + escapeHtml(c) + "</label></li>"; }).join("") +
              "</ul></div>"
            : "",
          '  <div style="margin-top:12px;">',
          domains
            .map(function (d) {
              var cur = self.rubricScores[d.id] || 4;
              return [
                '<div class="rubric-row">',
                '  <div style="flex:1;">',
                '    <strong>' + escapeHtml(d.title) + '</strong>',
                '    <div style="font-size:0.82rem;color:var(--ink-muted);margin-top:2px;">' + escapeHtml(d.description) + '</div>',
                '  </div>',
                '  <div class="score-btns">',
                [1, 2, 3, 4, 5]
                  .map(function (n) {
                    return '<button type="button" class="score-btn ' + (cur === n ? "active" : "") + '" data-rub="' + d.id + '" data-val="' + n + '">' + n + '</button>';
                  })
                  .join(""),
                '  </div>',
                '</div>'
              ].join("\n");
            })
            .join("\n"),
          '  </div>',
          '  <div style="display:flex;justify-content:flex-end;gap:10px;margin-top:16px;flex-wrap:wrap;">',
          '    <button type="button" class="btn" id="btn-report-dict">📚 시책 사전으로 복습</button>',
          '    <button type="button" class="btn btn-primary" id="btn-report-restart">🔄 대기실로 돌아가 새 세트 연습</button>',
          '  </div>',
          '</div>'
        ].join("\n");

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
      }
    }
  };

  ns.DictionaryDrawer = DictionaryDrawer;
  ns.InterviewController = InterviewController;
})(window.InterviewApp);
