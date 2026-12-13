/**
 * ============================================================================
 * 수업실연 시뮬레이터 & 마우스·터치·텍스트 통합 칠판 엔진 (chalkboard-demo.js)
 * - 1. 수업실연 시나리오 선택 (기본 6선 + 엑셀 업로드 시나리오)
 * - 2. 1단계: 수업구상 (15분/20분 선택 타이머 + 조건지 + 도입·전개·정리 판서 메모)
 * - 3. 2단계: 수업실연 (15분 타이머 + Pointer Events 마우스/터치/펜 판서 + 텍스트 도구 + 3D 칠판 실시간 동기화)
 * - 4. 3단계: 수업나눔 질문 연습 + 5대 수업실연 자기평가 루브릭
 * ============================================================================
 */

window.InterviewApp = window.InterviewApp || {};

(function (ns) {
  "use strict";

  var PLAN_MEMO_KEY = "InterviewApp_v2_teaching_plan_memo";
  var LAUNCH_S_KEY = "InterviewApp_v2_launch_scenario_id";

  function escapeHtml(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function formatMMSS(sec) {
    var s = Math.max(0, Math.floor(sec));
    var mm = String(Math.floor(s / 60)).padStart(2, "0");
    var ss = String(s % 60).padStart(2, "0");
    return mm + ":" + ss;
  }

  /* --------------------------------------------------------------------------
     마우스 · 터치 · 텍스트 통합 칠판 캔버스 엔진
     -------------------------------------------------------------------------- */
  var ChalkboardEngine = {
    canvas: null,
    ctx: null,
    stageEl: null,
    tool: "pen", // "pen" | "line" | "rect" | "eraser" | "text"
    color: "#ffffff",
    lineWidth: 4,
    fontSize: 28,
    showGrid: true,
    semiTransparent: false,

    // 자유곡선·도형 스트로크 및 텍스트 레이어
    strokes: [], // { kind: "path"|"line"|"rect"|"erase", color, width, points:[{x,y}] }
    textItems: [], // { id, x, y, text, color, fontSize }
    historyStack: [],
    redoStack: [],

    // 포인터 상태
    isDrawing: false,
    activeStroke: null,
    draggingTextId: null,
    dragOffsetX: 0,
    dragOffsetY: 0,
    activeEditorEl: null,

    mount: function (canvasEl, stageEl) {
      this.canvas = canvasEl;
      this.stageEl = stageEl;
      this.ctx = canvasEl.getContext("2d");

      this.resizeCanvas();
      this.bindEvents();
      this.redraw();
    },

    resizeCanvas: function () {
      if (!this.canvas || !this.stageEl) return;
      var rect = this.stageEl.getBoundingClientRect();
      var w = Math.max(320, Math.floor(rect.width));
      var h = Math.max(240, Math.floor(rect.height));
      if (this.canvas.width !== w || this.canvas.height !== h) {
        this.canvas.width = w;
        this.canvas.height = h;
        this.redraw();
      }
    },

    pushHistory: function () {
      var snap = JSON.stringify({
        strokes: this.strokes,
        textItems: this.textItems
      });
      this.historyStack.push(snap);
      if (this.historyStack.length > 30) this.historyStack.shift();
      this.redoStack = [];
    },

    undo: function () {
      if (!this.historyStack.length) return;
      var cur = JSON.stringify({ strokes: this.strokes, textItems: this.textItems });
      this.redoStack.push(cur);
      var prev = JSON.parse(this.historyStack.pop());
      this.strokes = prev.strokes || [];
      this.textItems = prev.textItems || [];
      this.closeInlineEditor();
      this.redraw();
    },

    redo: function () {
      if (!this.redoStack.length) return;
      var cur = JSON.stringify({ strokes: this.strokes, textItems: this.textItems });
      this.historyStack.push(cur);
      var next = JSON.parse(this.redoStack.pop());
      this.strokes = next.strokes || [];
      this.textItems = next.textItems || [];
      this.closeInlineEditor();
      this.redraw();
    },

    clearAll: function () {
      this.pushHistory();
      this.strokes = [];
      this.textItems = [];
      this.closeInlineEditor();
      this.redraw();
    },

    getPointerCoords: function (e) {
      var rect = this.canvas.getBoundingClientRect();
      return {
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
        pressure: e.pressure && e.pressure > 0 ? e.pressure : 0.5
      };
    },

    hitTestText: function (x, y) {
      if (!this.ctx) return null;
      for (var i = this.textItems.length - 1; i >= 0; i--) {
        var t = this.textItems[i];
        var lines = String(t.text || "").split("\n");
        this.ctx.font = "bold " + t.fontSize + "px Pretendard, sans-serif";
        var maxW = 40;
        lines.forEach(function (ln) {
          var w = ChalkboardEngine.ctx.measureText(ln).width;
          if (w > maxW) maxW = w;
        });
        var totalH = lines.length * (t.fontSize * 1.3);
        if (x >= t.x - 8 && x <= t.x + maxW + 12 && y >= t.y - t.fontSize && y <= t.y + totalH) {
          return t;
        }
      }
      return null;
    },

    bindEvents: function () {
      var self = this;
      var c = this.canvas;
      if (!c) return;

      window.addEventListener("resize", function () {
        self.resizeCanvas();
      });

      c.addEventListener("pointerdown", function (e) {
        if (e.button !== undefined && e.button !== 0 && e.pointerType === "mouse") return;
        c.setPointerCapture(e.pointerId);
        var pt = self.getPointerCoords(e);

        // 텍스트 도구 활성 시: 기존 텍스트 드래그 이동 또는 새 텍스트 입력창 생성
        if (self.tool === "text") {
          var hit = self.hitTestText(pt.x, pt.y);
          if (hit) {
            self.pushHistory();
            self.draggingTextId = hit.id;
            self.dragOffsetX = pt.x - hit.x;
            self.dragOffsetY = pt.y - hit.y;
            return;
          }
          self.openInlineEditor(pt.x, pt.y, null);
          return;
        }

        // 그리기 / 도형 / 지우개 시작
        self.closeInlineEditor();
        self.pushHistory();
        self.isDrawing = true;
        var widthScale = e.pointerType === "pen" ? 0.7 + pt.pressure * 0.8 : 1.0;

        self.activeStroke = {
          kind: self.tool === "eraser" ? "erase" : self.tool,
          color: self.color,
          width: (self.tool === "eraser" ? self.lineWidth * 5 : self.lineWidth) * widthScale,
          points: [{ x: pt.x, y: pt.y }]
        };
        if (ns.SoundFX) ns.SoundFX.playChalkTap();
        self.redraw();
      });

      c.addEventListener("pointermove", function (e) {
        var pt = self.getPointerCoords(e);

        if (self.draggingTextId) {
          var item = self.textItems.find(function (t) { return t.id === self.draggingTextId; });
          if (item) {
            item.x = Math.max(8, Math.min(self.canvas.width - 40, pt.x - self.dragOffsetX));
            item.y = Math.max(24, Math.min(self.canvas.height - 16, pt.y - self.dragOffsetY));
            self.redraw();
          }
          return;
        }

        if (!self.isDrawing || !self.activeStroke) return;
        if (self.activeStroke.kind === "line" || self.activeStroke.kind === "rect") {
          if (self.activeStroke.points.length === 1) {
            self.activeStroke.points.push({ x: pt.x, y: pt.y });
          } else {
            self.activeStroke.points[1] = { x: pt.x, y: pt.y };
          }
        } else {
          self.activeStroke.points.push({ x: pt.x, y: pt.y });
        }
        self.redraw();
      });

      function endPointer(e) {
        if (self.draggingTextId) {
          self.draggingTextId = null;
          self.syncTo3D();
          return;
        }
        if (self.isDrawing && self.activeStroke) {
          self.strokes.push(self.activeStroke);
          self.activeStroke = null;
          self.isDrawing = false;
          self.redraw();
        }
      }

      c.addEventListener("pointerup", endPointer);
      c.addEventListener("pointercancel", endPointer);

      // 더블클릭 시 기존 텍스트 내용 수정
      c.addEventListener("dblclick", function (e) {
        var pt = self.getPointerCoords(e);
        var hit = self.hitTestText(pt.x, pt.y);
        if (hit) {
          self.openInlineEditor(hit.x, hit.y, hit);
        }
      });
    },

    openInlineEditor: function (x, y, existingItem) {
      this.closeInlineEditor();
      var self = this;
      var editor = document.createElement("div");
      editor.className = "chalk-inline-editor";

      var safeX = Math.max(10, Math.min(this.canvas.width - 230, x));
      var safeY = Math.max(10, Math.min(this.canvas.height - 110, y - 16));
      editor.style.left = safeX + "px";
      editor.style.top = safeY + "px";

      var curColor = existingItem ? existingItem.color : this.color;
      var curSize = existingItem ? existingItem.fontSize : this.fontSize;

      editor.innerHTML = [
        '<textarea id="chalk-text-ta" placeholder="칠판에 판서할 내용을 입력 (Enter 줄바꿈, Ctrl+Enter 확정)..." style="color:' + curColor + ';font-size:' + Math.min(26, curSize) + 'px;">' +
          (existingItem ? escapeHtml(existingItem.text) : "") +
        '</textarea>',
        '<div class="chalk-inline-actions">',
        '  <div class="chalk-stamps">',
        '    <button type="button" data-stamp="▣ ">▣</button>',
        '    <button type="button" data-stamp="1. ">1.</button>',
        '    <button type="button" data-stamp="→ ">→</button>',
        '    <button type="button" data-stamp="★ ">★</button>',
        '  </div>',
        '  <div style="display:flex;gap:4px;">',
        existingItem ? '<button type="button" class="chalk-btn" id="chalk-text-del" style="color:#fca5a5;">삭제</button>' : "",
        '    <button type="button" class="chalk-btn" id="chalk-text-cancel">취소</button>',
        '    <button type="button" class="chalk-btn active" id="chalk-text-ok">✔ 배치</button>',
        '  </div>',
        '</div>'
      ].join("\n");

      this.stageEl.appendChild(editor);
      this.activeEditorEl = editor;

      var ta = editor.querySelector("#chalk-text-ta");
      ta.focus();

      editor.querySelectorAll("[data-stamp]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          var st = btn.getAttribute("data-stamp");
          ta.value += st;
          ta.focus();
        });
      });

      function commitText() {
        var val = ta.value.trim();
        if (val) {
          self.pushHistory();
          if (existingItem) {
            existingItem.text = val;
            existingItem.color = self.color;
            existingItem.fontSize = self.fontSize;
          } else {
            self.textItems.push({
              id: "TXT-" + Date.now() + "-" + Math.floor(Math.random() * 999),
              x: safeX + 4,
              y: safeY + self.fontSize,
              text: val,
              color: self.color,
              fontSize: self.fontSize
            });
          }
        }
        self.closeInlineEditor();
        self.redraw();
      }

      editor.querySelector("#chalk-text-ok").addEventListener("click", commitText);
      editor.querySelector("#chalk-text-cancel").addEventListener("click", function () {
        self.closeInlineEditor();
      });
      var delBtn = editor.querySelector("#chalk-text-del");
      if (delBtn && existingItem) {
        delBtn.addEventListener("click", function () {
          self.pushHistory();
          self.textItems = self.textItems.filter(function (t) { return t.id !== existingItem.id; });
          self.closeInlineEditor();
          self.redraw();
        });
      }

      ta.addEventListener("keydown", function (e) {
        if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
          e.preventDefault();
          commitText();
        } else if (e.key === "Escape") {
          e.preventDefault();
          self.closeInlineEditor();
        }
      });
    },

    closeInlineEditor: function () {
      if (this.activeEditorEl && this.activeEditorEl.parentNode) {
        this.activeEditorEl.parentNode.removeChild(this.activeEditorEl);
      }
      this.activeEditorEl = null;
    },

    drawStrokeObject: function (ctx, st) {
      if (!st || !st.points || !st.points.length) return;
      ctx.save();
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.lineWidth = st.width || 4;

      if (st.kind === "erase") {
        ctx.strokeStyle = "#163024";
      } else {
        ctx.strokeStyle = st.color || "#ffffff";
      }

      if (st.kind === "line" && st.points.length >= 2) {
        ctx.beginPath();
        ctx.moveTo(st.points[0].x, st.points[0].y);
        ctx.lineTo(st.points[1].x, st.points[1].y);
        ctx.stroke();
      } else if (st.kind === "rect" && st.points.length >= 2) {
        var p0 = st.points[0];
        var p1 = st.points[1];
        ctx.strokeRect(p0.x, p0.y, p1.x - p0.x, p1.y - p0.y);
      } else {
        // 부드러운 Quadratic Bezier 곡선 보간
        var pts = st.points;
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        if (pts.length === 1) {
          ctx.lineTo(pts[0].x + 0.5, pts[0].y + 0.5);
        } else {
          for (var i = 1; i < pts.length - 1; i++) {
            var midX = (pts[i].x + pts[i + 1].x) / 2;
            var midY = (pts[i].y + pts[i + 1].y) / 2;
            ctx.quadraticCurveTo(pts[i].x, pts[i].y, midX, midY);
          }
          var last = pts[pts.length - 1];
          ctx.lineTo(last.x, last.y);
        }
        ctx.stroke();
      }
      ctx.restore();
    },

    redraw: function () {
      if (!this.ctx || !this.canvas) return;
      var ctx = this.ctx;
      var w = this.canvas.width;
      var h = this.canvas.height;

      // 칠판 배경
      ctx.fillStyle = "#163024";
      ctx.fillRect(0, 0, w, h);

      // 3단 판서 분할 가이드선 (도입 | 전개 | 정리)
      if (this.showGrid) {
        ctx.save();
        ctx.strokeStyle = "rgba(255, 255, 255, 0.16)";
        ctx.setLineDash([8, 8]);
        ctx.lineWidth = 1.5;

        var col1 = Math.floor(w * 0.26);
        var col2 = Math.floor(w * 0.76);
        ctx.beginPath();
        ctx.moveTo(col1, 14);
        ctx.lineTo(col1, h - 14);
        ctx.moveTo(col2, 14);
        ctx.lineTo(col2, h - 14);
        ctx.stroke();

        ctx.setLineDash([]);
        ctx.fillStyle = "rgba(255, 255, 255, 0.36)";
        ctx.font = "bold 13px Pretendard, sans-serif";
        ctx.fillText("[도입] 학습목표 · 동기유발", 16, 26);
        ctx.fillText("[전개] 탐구 활동 · 핵심 구조화", col1 + 16, 26);
        ctx.fillText("[정리] 요약 · 차시 예고", col2 + 16, 26);
        ctx.restore();
      }

      // 스트로크 렌더링
      for (var i = 0; i < this.strokes.length; i++) {
        this.drawStrokeObject(ctx, this.strokes[i]);
      }
      if (this.activeStroke) {
        this.drawStrokeObject(ctx, this.activeStroke);
      }

      // 텍스트 객체 렌더링
      for (var j = 0; j < this.textItems.length; j++) {
        var t = this.textItems[j];
        ctx.save();
        ctx.fillStyle = t.color || "#ffffff";
        ctx.font = "bold " + (t.fontSize || 28) + "px Pretendard, sans-serif";
        var lines = String(t.text || "").split("\n");
        for (var l = 0; l < lines.length; l++) {
          ctx.fillText(lines[l], t.x, t.y + l * (t.fontSize * 1.3));
        }
        ctx.restore();
      }

      this.syncTo3D();
    },

    syncTo3D: function () {
      if (ns.SceneCore && typeof ns.SceneCore.updateChalkboardTexture === "function" && this.canvas) {
        ns.SceneCore.updateChalkboardTexture(this.canvas);
      }
    },

    exportPNG: function () {
      if (!this.canvas) return;
      var url = this.canvas.toDataURL("image/png");
      var a = document.createElement("a");
      a.href = url;
      a.download = "수업실연_판서결과_" + new Date().toISOString().slice(0, 10) + ".png";
      a.click();
    }
  };

  /* --------------------------------------------------------------------------
     수업실연 전체 진행 컨트롤러 (teaching.html)
     -------------------------------------------------------------------------- */
  var TeachingController = {
    stage: "plan", // "plan" | "demo" | "reflection"
    planMinutes: 15,
    currentScenario: null,
    showBoardHint: false,
    timerSeconds: 900,
    timerRunning: false,
    timerHandle: null,
    oneMinWarned: false,
    rubricScores: {},

    init: function () {
      var canvas = document.getElementById("three-canvas");
      if (canvas && ns.SceneCore) {
        ns.SceneCore.init(canvas, { mode: "teaching" });
      }

      this.bindTopbar();
      this.startTimerLoop();

      var launchSid = null;
      try {
        launchSid = window.localStorage.getItem(LAUNCH_S_KEY);
        if (launchSid) window.localStorage.removeItem(LAUNCH_S_KEY);
      } catch (e) {}

      var scenarios = ns.Store.getMergedTeachingScenarios(ns.Store.getActiveRegion());
      if (!scenarios.length) scenarios = ns.TEACHING_SCENARIOS || [];
      this.currentScenario =
        (launchSid && scenarios.find(function (s) { return s.id === launchSid; })) ||
        scenarios[0];

      this.enterStage("plan");
    },

    bindTopbar: function () {
      var self = this;
      var session = ns.Auth ? ns.Auth.getSession() : null;
      var badge = document.getElementById("hud-user-badge");
      if (badge) {
        badge.textContent = session
          ? (session.role === "member" ? "👤 " + session.name : "👁 공용 체험 모드")
          : "👁 공용 체험 모드";
      }

      var btnExcel = document.getElementById("btn-open-excel");
      if (btnExcel) {
        btnExcel.addEventListener("click", function () {
          ns.ExcelBrowser.open({
            defaultTab: "scenarios",
            onLaunch: function (payload) {
              if (payload && payload.kind === "scenario") {
                var all = ns.Store.getMergedTeachingScenarios("ALL");
                var found = all.find(function (s) { return s.id === payload.id; });
                if (found) {
                  self.currentScenario = found;
                  self.enterStage("plan");
                }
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
    },

    enterStage: function (nextStage) {
      this.stage = nextStage;
      this.oneMinWarned = false;

      if (nextStage === "plan") {
        this.timerSeconds = this.planMinutes * 60;
        this.timerRunning = true;
        if (ns.SceneCore) ns.SceneCore.setCameraPreset("classroom_wide");
      } else if (nextStage === "demo") {
        this.timerSeconds = 15 * 60;
        this.timerRunning = true;
        if (ns.SceneCore) ns.SceneCore.setCameraPreset("board_full");
        if (ns.SoundFX) ns.SoundFX.playChime();
      } else {
        this.timerSeconds = 5 * 60;
        this.timerRunning = true;
        if (ns.SceneCore) ns.SceneCore.setCameraPreset("students_view");
        if (ns.SoundFX) ns.SoundFX.playChime();
      }

      this.render();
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
          if (self.stage === "plan") {
            alert("수업구상 시간이 종료되었습니다. 교실로 이동하여 수업실연을 시작합니다.");
            self.enterStage("demo");
          } else if (self.stage === "demo") {
            alert("수업실연(15분)이 종료되었습니다. 수업나눔 및 자기평가 단계로 이동합니다.");
            self.enterStage("reflection");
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

    render: function () {
      var self = this;
      var root = document.getElementById("teaching-stage-root");
      var pill = document.getElementById("hud-stage-pill");
      if (!root) return;

      var labels = {
        plan: "1단계 · 수업구상 (" + this.planMinutes + "분)",
        demo: "2단계 · 수업실연 및 판서 (15분)",
        reflection: "3단계 · 수업나눔 & 5대 루브릭 채점"
      };
      if (pill) pill.textContent = labels[this.stage] || "";
      this.updateTimerHUD();

      if (this.stage === "plan") {
        var scenarios = ns.Store.getMergedTeachingScenarios(ns.Store.getActiveRegion());
        if (!scenarios.length) scenarios = ns.TEACHING_SCENARIOS || [];
        var sc = this.currentScenario || scenarios[0];
        var savedPlan = "";
        try { savedPlan = window.localStorage.getItem(PLAN_MEMO_KEY) || ""; } catch (e) {}

        root.innerHTML = [
          '<div class="stage-overlay">',
          '  <div class="conception-layout">',
          '    <section class="paper-card">',
          '      <div class="paper-header">',
          '        <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">',
          '          <span class="badge badge-solid">수업실연 조건지</span>',
          '          <select class="select-field" id="sel-teaching-scenario" style="width:auto;padding:5px 8px;font-size:0.84rem;">',
          scenarios.map(function (item) {
            return '<option value="' + escapeHtml(item.id) + '"' + (item.id === sc.id ? " selected" : "") + '>[' + escapeHtml(item.id) + '] ' + escapeHtml(item.title) + '</option>';
          }).join(""),
          '          </select>',
          '        </div>',
          '        <div style="display:flex;gap:4px;">',
          '          <button type="button" class="btn btn-sm ' + (this.planMinutes === 15 ? "btn-primary" : "") + '" data-pmin="15">구상 15분</button>',
          '          <button type="button" class="btn btn-sm ' + (this.planMinutes === 20 ? "btn-primary" : "") + '" data-pmin="20">구상 20분</button>',
          '        </div>',
          '      </div>',
          '      <div style="margin-bottom:8px;">',
          '        <span class="badge">' + escapeHtml(sc.subject) + '</span> ',
          '        <span class="badge">' + escapeHtml(sc.grade) + '</span>',
          '      </div>',
          '      <h3 style="margin:4px 0 10px;">' + escapeHtml(sc.title) + '</h3>',
          '      <div class="prompt-body">',
          '        <strong>[성취기준]</strong><br>' + escapeHtml(sc.achievementStandard),
          '        <div style="margin-top:8px;"><strong>[제시 자료]</strong> ' + escapeHtml(sc.materials) + '</div>',
          '      </div>',
          '      <strong>[수업실연 조건]</strong>',
          '      <ul class="subq-list" style="margin-top:6px;">',
          (sc.conditions || []).map(function (c) { return "<li>" + escapeHtml(c) + "</li>"; }).join(""),
          '      </ul>',
          '      <div style="margin-top:auto;">',
          '        <button type="button" class="btn btn-sm" id="btn-toggle-board-hint">' + (this.showBoardHint ? "▲ 예시 판서 구조 접기" : "💡 3단 판서 구조 예시 보기") + '</button>',
          this.showBoardHint
            ? '<pre class="skeleton-box" style="white-space:pre-wrap;font-family:inherit;">' + escapeHtml(sc.boardPlanExample) + '</pre>'
            : "",
          '      </div>',
          '    </section>',
          '    <section class="paper-card">',
          '      <div class="paper-header">',
          '        <strong>📋 도입 · 전개 · 정리 판서 구상안 (자동 저장)</strong>',
          '        <div style="display:flex;gap:6px;">',
          '          <button type="button" class="btn btn-sm" id="btn-plan-pause">' + (this.timerRunning ? "⏸ 정지" : "▶ 재개") + '</button>',
          '          <button type="button" class="btn btn-sm btn-primary" id="btn-start-demo">🧑‍🏫 수업실연 시작 (칠판 열기) →</button>',
          '        </div>',
          '      </div>',
          '      <textarea class="memo-textarea" id="teaching-plan-memo" placeholder="[도입] 동기유발 질문 & 학습목표 제시&#10;[전개] 핵심 개념 도식화 & 모둠 활동 순회 지도 포인트&#10;[정리] 배움 요약 & 차시 예고...">' + escapeHtml(savedPlan) + '</textarea>',
          '    </section>',
          '  </div>',
          '</div>'
        ].join("\n");

        root.querySelector("#sel-teaching-scenario").addEventListener("change", function (e) {
          var found = scenarios.find(function (x) { return x.id === e.target.value; });
          if (found) {
            self.currentScenario = found;
            self.render();
          }
        });
        root.querySelectorAll("[data-pmin]").forEach(function (btn) {
          btn.addEventListener("click", function () {
            self.planMinutes = Number(btn.getAttribute("data-pmin"));
            self.timerSeconds = self.planMinutes * 60;
            self.render();
          });
        });
        root.querySelector("#btn-toggle-board-hint").addEventListener("click", function () {
          self.showBoardHint = !self.showBoardHint;
          self.render();
        });
        root.querySelector("#btn-plan-pause").addEventListener("click", function () {
          self.timerRunning = !self.timerRunning;
          self.render();
        });
        root.querySelector("#btn-start-demo").addEventListener("click", function () {
          self.enterStage("demo");
        });
        root.querySelector("#teaching-plan-memo").addEventListener("input", function (e) {
          try { window.localStorage.setItem(PLAN_MEMO_KEY, e.target.value); } catch (err) {}
        });
        return;
      }

      if (this.stage === "demo") {
        var sc2 = this.currentScenario;
        var colors = [
          { hex: "#ffffff", label: "백색 분필" },
          { hex: "#fde047", label: "황색 분필" },
          { hex: "#f9a8d4", label: "분홍 분필" },
          { hex: "#7dd3fc", label: "하늘 분필" }
        ];

        root.innerHTML = [
          '<div class="teaching-workspace">',
          '  <div class="chalkboard-shell" id="chalkboard-shell" style="opacity:' + (ChalkboardEngine.semiTransparent ? "0.74" : "0.96") + ';">',
          '    <div class="chalkboard-toolbar">',
          '      <div class="chalk-tool-group">',
          '        <button type="button" class="chalk-btn ' + (ChalkboardEngine.tool === "pen" ? "active" : "") + '" data-ctool="pen">✏️ 분필</button>',
          '        <button type="button" class="chalk-btn ' + (ChalkboardEngine.tool === "text" ? "active" : "") + '" data-ctool="text">T 텍스트(클릭/드래그)</button>',
          '        <button type="button" class="chalk-btn ' + (ChalkboardEngine.tool === "line" ? "active" : "") + '" data-ctool="line">╱ 직선</button>',
          '        <button type="button" class="chalk-btn ' + (ChalkboardEngine.tool === "rect" ? "active" : "") + '" data-ctool="rect">▭ 강조박스</button>',
          '        <button type="button" class="chalk-btn ' + (ChalkboardEngine.tool === "eraser" ? "active" : "") + '" data-ctool="eraser">🧽 지우개</button>',
          '      </div>',
          '      <div class="chalk-tool-group">',
          colors.map(function (c) {
            return '<button type="button" class="swatch-btn ' + (ChalkboardEngine.color === c.hex ? "active" : "") + '" data-ccolor="' + c.hex + '" title="' + c.label + '" style="background:' + c.hex + ';"></button>';
          }).join(""),
          '        <select class="chalk-btn" id="sel-chalk-size" title="굵기 및 글자 크기">',
          '          <option value="small"' + (ChalkboardEngine.lineWidth === 2 ? " selected" : "") + '>가늘게 / 20px</option>',
          '          <option value="medium"' + (ChalkboardEngine.lineWidth === 4 ? " selected" : "") + '>보통 / 28px</option>',
          '          <option value="large"' + (ChalkboardEngine.lineWidth === 7 ? " selected" : "") + '>굵게 / 36px</option>',
          '        </select>',
          '      </div>',
          '      <div class="chalk-tool-group">',
          '        <button type="button" class="chalk-btn" id="btn-chalk-undo">↩ 실행취소</button>',
          '        <button type="button" class="chalk-btn" id="btn-chalk-redo">↪ 다시실행</button>',
          '        <button type="button" class="chalk-btn ' + (ChalkboardEngine.showGrid ? "active" : "") + '" id="btn-chalk-grid">3단 가이드</button>',
          '        <button type="button" class="chalk-btn ' + (ChalkboardEngine.semiTransparent ? "active" : "") + '" id="btn-chalk-alpha">3D 교실 투과</button>',
          '        <button type="button" class="chalk-btn" id="btn-chalk-png">📷 PNG 저장</button>',
          '        <button type="button" class="chalk-btn" id="btn-chalk-clear">🗑 전체지움</button>',
          '        <button type="button" class="chalk-btn active" id="btn-finish-demo">실연 종료 · 수업나눔 →</button>',
          '      </div>',
          '    </div>',
          '    <div style="padding:5px 12px;background:#111b16;color:#d1fae5;font-size:0.8rem;display:flex;justify-content:space-between;flex-wrap:wrap;gap:6px;">',
          '      <span><strong>주제:</strong> ' + escapeHtml(sc2.title) + ' (' + escapeHtml(sc2.grade) + ')</span>',
          '      <span>💡 <strong>T 텍스트</strong> 선택 후 칠판 아무 곳이나 클릭/터치해 입력 · 기존 텍스트는 드래그 이동 / 더블클릭 수정</span>',
          '    </div>',
          '    <div class="chalkboard-stage ' + (ChalkboardEngine.tool === "text" ? "tool-text" : "") + '" id="chalkboard-stage">',
          '      <canvas id="chalk-canvas"></canvas>',
          '    </div>',
          '  </div>',
          '</div>'
        ].join("\n");

        var boardCanvas = root.querySelector("#chalk-canvas");
        var boardStage = root.querySelector("#chalkboard-stage");
        ChalkboardEngine.mount(boardCanvas, boardStage);

        root.querySelectorAll("[data-ctool]").forEach(function (btn) {
          btn.addEventListener("click", function () {
            ChalkboardEngine.tool = btn.getAttribute("data-ctool");
            ChalkboardEngine.closeInlineEditor();
            root.querySelectorAll("[data-ctool]").forEach(function (b) {
              b.classList.toggle("active", b === btn);
            });
            boardStage.classList.toggle("tool-text", ChalkboardEngine.tool === "text");
          });
        });

        root.querySelectorAll("[data-ccolor]").forEach(function (btn) {
          btn.addEventListener("click", function () {
            ChalkboardEngine.color = btn.getAttribute("data-ccolor");
            root.querySelectorAll("[data-ccolor]").forEach(function (b) {
              b.classList.toggle("active", b === btn);
            });
          });
        });

        root.querySelector("#sel-chalk-size").addEventListener("change", function (e) {
          var v = e.target.value;
          if (v === "small") {
            ChalkboardEngine.lineWidth = 2;
            ChalkboardEngine.fontSize = 20;
          } else if (v === "large") {
            ChalkboardEngine.lineWidth = 7;
            ChalkboardEngine.fontSize = 36;
          } else {
            ChalkboardEngine.lineWidth = 4;
            ChalkboardEngine.fontSize = 28;
          }
        });

        root.querySelector("#btn-chalk-undo").addEventListener("click", function () {
          ChalkboardEngine.undo();
        });
        root.querySelector("#btn-chalk-redo").addEventListener("click", function () {
          ChalkboardEngine.redo();
        });
        root.querySelector("#btn-chalk-grid").addEventListener("click", function (e) {
          ChalkboardEngine.showGrid = !ChalkboardEngine.showGrid;
          e.target.classList.toggle("active", ChalkboardEngine.showGrid);
          ChalkboardEngine.redraw();
        });
        root.querySelector("#btn-chalk-alpha").addEventListener("click", function (e) {
          ChalkboardEngine.semiTransparent = !ChalkboardEngine.semiTransparent;
          e.target.classList.toggle("active", ChalkboardEngine.semiTransparent);
          root.querySelector("#chalkboard-shell").style.opacity = ChalkboardEngine.semiTransparent ? "0.74" : "0.96";
        });
        root.querySelector("#btn-chalk-png").addEventListener("click", function () {
          ChalkboardEngine.exportPNG();
        });
        root.querySelector("#btn-chalk-clear").addEventListener("click", function () {
          if (confirm("칠판 판서 내용을 모두 지우시겠습니까?")) {
            ChalkboardEngine.clearAll();
          }
        });
        root.querySelector("#btn-finish-demo").addEventListener("click", function () {
          self.enterStage("reflection");
        });
        return;
      }

      if (this.stage === "reflection") {
        var sc3 = this.currentScenario;
        var rubrics = ns.TEACHING_RUBRIC || [];
        var total = 0;
        var maxTotal = rubrics.length * 5;
        rubrics.forEach(function (r) {
          if (!self.rubricScores[r.id]) self.rubricScores[r.id] = 4;
          total += self.rubricScores[r.id];
        });

        root.innerHTML = [
          '<div class="stage-overlay">',
          '  <div class="report-modal">',
          '    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;padding-bottom:12px;border-bottom:2px solid var(--border);">',
          '      <div>',
          '        <span class="badge badge-solid">수업실연 종료 · 수업나눔 및 자기평가</span>',
          '        <h2 style="margin:6px 0 0;font-size:1.3rem;">' + escapeHtml(sc3.title) + '</h2>',
          '      </div>',
          '      <div style="font-size:1.3rem;font-weight:900;">총점: ' + total + ' / ' + maxTotal + '점</div>',
          '    </div>',
          '    <div style="margin:14px 0;padding:12px;background:var(--surface-alt);border:1.5px solid var(--border);">',
          '      <strong>🎙 수업나눔 예상 질문 (구술 답변 연습)</strong>',
          '      <ol style="margin:6px 0 0;padding-left:20px;font-size:0.9rem;">',
          (sc3.reflectionQuestions || []).map(function (rq) { return "<li style='margin-bottom:5px;'>" + escapeHtml(rq) + "</li>"; }).join(""),
          '      </ol>',
          '    </div>',
          '    <div>',
          rubrics
            .map(function (r) {
              var cur = self.rubricScores[r.id] || 4;
              return [
                '<div class="rubric-row">',
                '  <div style="flex:1;">',
                '    <strong>' + escapeHtml(r.title) + '</strong>',
                '    <div style="font-size:0.82rem;color:var(--ink-muted);margin-top:2px;">' + escapeHtml(r.description) + '</div>',
                '  </div>',
                '  <div class="score-btns">',
                [1, 2, 3, 4, 5]
                  .map(function (n) {
                    return '<button type="button" class="score-btn ' + (cur === n ? "active" : "") + '" data-trub="' + r.id + '" data-val="' + n + '">' + n + '</button>';
                  })
                  .join(""),
                '  </div>',
                '</div>'
              ].join("\n");
            })
            .join("\n"),
          '    </div>',
          '    <div style="display:flex;justify-content:flex-end;gap:10px;margin-top:16px;flex-wrap:wrap;">',
          '      <button type="button" class="btn" id="btn-back-to-board">✏️ 칠판 판서 다시 보기</button>',
          '      <button type="button" class="btn btn-primary" id="btn-restart-plan">🔄 다른 수업실연 주제 연습</button>',
          '    </div>',
          '  </div>',
          '</div>'
        ].join("\n");

        root.querySelectorAll("[data-trub]").forEach(function (btn) {
          btn.addEventListener("click", function () {
            self.rubricScores[btn.getAttribute("data-trub")] = Number(btn.getAttribute("data-val"));
            self.render();
          });
        });
        root.querySelector("#btn-back-to-board").addEventListener("click", function () {
          self.enterStage("demo");
        });
        root.querySelector("#btn-restart-plan").addEventListener("click", function () {
          self.enterStage("plan");
        });
      }
    }
  };

  ns.ChalkboardEngine = ChalkboardEngine;
  ns.TeachingController = TeachingController;
})(window.InterviewApp);
