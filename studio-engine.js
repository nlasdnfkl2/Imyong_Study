/**
 * studio-engine.js
 * - SoundFX & SceneCore (3D 컷아웃 공간, 면접관 시선 맞춤, 실시간 칠판 텍스처)
 * - InterviewController (질문 없는 구상실 타이머/스톱워치 + 랩 기록 -> 면접관 시선 룸 -> 결과표)
 * - ChalkboardEngine & TeachingController (주제 없는 타이머 + 칠판 드로잉/텍스트/PNG)
 */
window.InterviewApp = window.InterviewApp || {};

(function (ns) {
  "use strict";

  var LAP_STORAGE_KEY = "InterviewApp_v3_laps";
  var CONCEPTION_SEC = 600;
  var INTERVIEW_SEC = 600;

  function fmt(sec) {
    var s = Math.max(0, Math.floor(sec));
    return String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0");
  }

  function esc(v) {
    return String(v == null ? "" : v)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  /* ------------------------------------------------------------------------
     1. SoundFX
     ------------------------------------------------------------------------ */
  var SoundFX = {
    enabled: true,
    ctx: null,
    ensure: function () {
      if (!this.enabled) return null;
      if (!this.ctx) {
        var Ctx = window.AudioContext || window.webkitAudioContext;
        if (Ctx) this.ctx = new Ctx();
      }
      if (this.ctx && this.ctx.state === "suspended") this.ctx.resume().catch(function () {});
      return this.ctx;
    },
    tone: function (freq, dur, type, vol, delay) {
      var ctx = this.ensure();
      if (!ctx) return;
      var t0 = ctx.currentTime + (delay || 0);
      var osc = ctx.createOscillator();
      var g = ctx.createGain();
      osc.type = type || "sine";
      osc.frequency.setValueAtTime(freq, t0);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(vol || 0.1, t0 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + dur + 0.03);
    },
    chime: function () {
      this.tone(523.25, 0.35, "sine", 0.1, 0);
      this.tone(659.25, 0.45, "sine", 0.1, 0.14);
    },
    warn: function () {
      this.tone(880, 0.18, "triangle", 0.14, 0);
      this.tone(880, 0.22, "triangle", 0.14, 0.24);
    },
    lap: function () {
      this.tone(740, 0.12, "sine", 0.11, 0);
      this.tone(987.77, 0.16, "sine", 0.1, 0.08);
    },
    alarm: function () {
      for (var i = 0; i < 2; i++) {
        var b = i * 0.45;
        this.tone(1046.5, 0.14, "square", 0.08, b);
        this.tone(1318.5, 0.16, "triangle", 0.1, b + 0.16);
      }
    },
    tap: function () {
      this.tone(1400, 0.03, "triangle", 0.03, 0);
    }
  };

  /* ------------------------------------------------------------------------
     2. SceneCore (3D 공간 & 시선 맞춤)
     ------------------------------------------------------------------------ */
  function makeSignTex(title, sub, bg, fg, w, h) {
    var c = document.createElement("canvas");
    c.width = w || 512;
    c.height = h || 160;
    var ctx = c.getContext("2d");
    ctx.fillStyle = bg || "#181816";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 10;
    ctx.strokeRect(5, 5, c.width - 10, c.height - 10);
    ctx.fillStyle = fg || "#ffffff";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = "900 " + Math.round(c.height * (sub ? 0.26 : 0.34)) + "px sans-serif";
    ctx.fillText(title, c.width / 2, sub ? c.height * 0.4 : c.height * 0.5);
    if (sub) {
      ctx.font = "700 " + Math.round(c.height * 0.16) + "px sans-serif";
      ctx.fillText(sub, c.width / 2, c.height * 0.72);
    }
    return new THREE.CanvasTexture(c);
  }

  function makeCutout(w, h, tex, d) {
    var edge = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 });
    var face = new THREE.MeshBasicMaterial({ map: tex, transparent: true, alphaTest: 0.15 });
    return new THREE.Mesh(new THREE.BoxGeometry(w, h, d || 0.024), [edge, edge, edge, edge, face, face]);
  }

  function makeEvaluatorTex(coat, tie) {
    var c = document.createElement("canvas");
    c.width = 360;
    c.height = 460;
    var ctx = c.getContext("2d");
    ctx.save();
    ctx.translate(180, 0);
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.roundRect(-142, 34, 284, 412, 16);
    ctx.fill();
    ctx.fillStyle = coat || "#23262d";
    ctx.beginPath();
    ctx.moveTo(-54, 176);
    ctx.lineTo(54, 176);
    ctx.lineTo(126, 206);
    ctx.lineTo(132, 434);
    ctx.lineTo(-132, 434);
    ctx.lineTo(-126, 206);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#f7f5ef";
    ctx.beginPath();
    ctx.moveTo(-22, 180);
    ctx.lineTo(22, 180);
    ctx.lineTo(0, 290);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = tie || "#d95d1e";
    ctx.fillRect(-6, 206, 12, 92);
    ctx.fillStyle = "#f2c9a8";
    ctx.fillRect(-58, 52, 116, 120);
    ctx.fillStyle = "#181816";
    ctx.fillRect(-62, 44, 124, 30);
    [-28, 28].forEach(function (ex) {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(ex - 11, 108, 22, 16);
      ctx.fillStyle = "#141413";
      ctx.fillRect(ex - 5, 112, 10, 10);
    });
    ctx.strokeStyle = "#181816";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(-16, 148);
    ctx.lineTo(16, 148);
    ctx.stroke();
    ctx.restore();
    return new THREE.CanvasTexture(c);
  }

  var SceneCore = {
    mode: "interview",
    scene: null,
    camera: null,
    renderer: null,
    clock: null,
    groups: {},
    billboards: [],
    evaluators: [],
    focusTarget: "all", // "all" | "left" | "center" | "right"
    targetCamPos: null,
    targetLookAt: null,
    currentLookAt: null,
    chalkMesh: null,
    chalkTex: null,
    boardCanvas: null,
    boardCtx: null,
    boardTex: null,
    lastBoardSig: "",
    ambient: null,
    dir: null,

    init: function (canvas, opts) {
      opts = opts || {};
      this.mode = opts.mode || "interview";
      if (!window.THREE || !canvas) return false;

      this.scene = new THREE.Scene();
      this.scene.background = new THREE.Color(0xf4f1ea);

      var w = canvas.clientWidth || window.innerWidth;
      var h = canvas.clientHeight || window.innerHeight;
      this.camera = new THREE.PerspectiveCamera(46, w / h, 0.1, 100);
      this.camera.position.set(0, 1.55, 3.4);

      this.renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true });
      this.renderer.setSize(w, h);
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

      this.clock = new THREE.Clock();
      this.currentLookAt = new THREE.Vector3(0, 1.2, -1.6);
      this.targetCamPos = this.camera.position.clone();
      this.targetLookAt = this.currentLookAt.clone();

      this.ambient = new THREE.AmbientLight(0xffffff, 0.65);
      this.scene.add(this.ambient);
      this.dir = new THREE.DirectionalLight(0xfffdf8, 0.55);
      this.dir.position.set(4, 8, 5);
      this.scene.add(this.dir);

      if (this.mode === "interview") {
        this.buildConception();
        this.buildInterview();
        this.setStage("conception");
      } else {
        this.buildClassroom();
        this.setCameraPreset("board_full");
      }

      var self = this;
      window.addEventListener("resize", function () {
        var rw = canvas.clientWidth || window.innerWidth;
        var rh = canvas.clientHeight || window.innerHeight;
        self.camera.aspect = rw / rh;
        self.camera.updateProjectionMatrix();
        self.renderer.setSize(rw, rh);
      });
      this.loop();
      return true;
    },

    setDarkMode: function (dark) {
      if (!this.scene) return;
      this.scene.background = new THREE.Color(dark ? 0x16171a : 0xf4f1ea);
      if (this.ambient) this.ambient.intensity = dark ? 0.48 : 0.65;
    },

    buildConception: function () {
      var g = new THREE.Group();
      this.groups.conception = g;
      this.scene.add(g);
      var floor = new THREE.Mesh(new THREE.PlaneGeometry(14, 14), new THREE.MeshStandardMaterial({ color: 0xe4dfd3 }));
      floor.rotation.x = -Math.PI / 2;
      g.add(floor);
      var desk = makeCutout(2.4, 0.85, makeSignTex("구상실", "타이머 / 스톱워치 · 랩 기록", "#181816", "#ffd43b", 640, 220));
      desk.position.set(0, 0.45, -1.2);
      g.add(desk);
    },

    buildInterview: function () {
      var g = new THREE.Group();
      this.groups.interview = g;
      this.scene.add(g);
      var floor = new THREE.Mesh(new THREE.PlaneGeometry(16, 16), new THREE.MeshStandardMaterial({ color: 0xdad3c4 }));
      floor.rotation.x = -Math.PI / 2;
      g.add(floor);

      this.boardCanvas = document.createElement("canvas");
      this.boardCanvas.width = 960;
      this.boardCanvas.height = 240;
      this.boardCtx = this.boardCanvas.getContext("2d");
      this.boardTex = new THREE.CanvasTexture(this.boardCanvas);
      var board = makeCutout(4.0, 1.0, this.boardTex, 0.03);
      board.position.set(0, 2.48, -3.1);
      g.add(board);
      this.updateInterviewBoard({ main: "10:00", lap: "00:00", label: "LAP 1", warn: false, over: false });

      var table = makeCutout(4.8, 0.72, makeSignTex("평가위원석", "시선 맞춤 · 답변 경청", "#232320", "#ffffff", 900, 160));
      table.position.set(0, 0.36, -1.35);
      g.add(table);

      var specs = [
        { key: "left", x: -1.55, label: "위원 1", coat: "#23262d", tie: "#d95d1e" },
        { key: "center", x: 0, label: "위원 2", coat: "#181816", tie: "#ffd43b" },
        { key: "right", x: 1.55, label: "위원 3", coat: "#2d2a26", tie: "#74c0fc" }
      ];
      var self = this;
      this.evaluators = specs.map(function (s, idx) {
        var root = new THREE.Group();
        root.position.set(s.x, 0.92, -1.95);
        var mesh = makeCutout(0.86, 1.12, makeEvaluatorTex(s.coat, s.tie));
        mesh.position.y = 0.18;
        root.add(mesh);
        g.add(root);
        self.billboards.push(root);
        return { key: s.key, root: root, mesh: mesh, phase: idx * 1.4 };
      });
    },

    updateInterviewBoard: function (st) {
      if (!this.boardCtx || !this.boardTex) return;
      var sig = [st.main, st.lap, st.label, st.warn, st.over].join("|");
      if (sig === this.lastBoardSig) return;
      this.lastBoardSig = sig;
      var ctx = this.boardCtx;
      var w = this.boardCanvas.width;
      var h = this.boardCanvas.height;
      ctx.fillStyle = "#111317";
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 12;
      ctx.strokeRect(6, 6, w - 12, h - 12);
      ctx.fillStyle = "#d95d1e";
      ctx.fillRect(32, 28, 190, 44);
      ctx.fillStyle = "#ffffff";
      ctx.font = "900 24px sans-serif";
      ctx.fillText(st.label || "LAP 1", 52, 58);
      ctx.fillStyle = st.over ? "#ff6b6b" : (st.warn ? "#ffd43b" : "#ffffff");
      ctx.font = "900 108px ui-monospace, monospace";
      ctx.fillText(st.main || "10:00", 36, 194);
      ctx.fillStyle = "#74c0fc";
      ctx.font = "900 72px ui-monospace, monospace";
      ctx.fillText(st.lap || "00:00", 650, 186);
      this.boardTex.needsUpdate = true;
    },

    buildClassroom: function () {
      var g = new THREE.Group();
      this.groups.teaching = g;
      this.scene.add(g);
      var floor = new THREE.Mesh(new THREE.PlaneGeometry(14, 16), new THREE.MeshStandardMaterial({ color: 0xe7e2d6 }));
      floor.rotation.x = -Math.PI / 2;
      g.add(floor);
      var c = document.createElement("canvas");
      c.width = 1024;
      c.height = 512;
      var ctx = c.getContext("2d");
      ctx.fillStyle = "#163024";
      ctx.fillRect(0, 0, 1024, 512);
      this.chalkTex = new THREE.CanvasTexture(c);
      this.chalkMesh = makeCutout(4.8, 1.65, this.chalkTex, 0.025);
      this.chalkMesh.position.set(0, 1.65, -3.3);
      g.add(this.chalkMesh);
    },

    updateChalkboardTexture: function (srcCanvas) {
      if (!this.chalkMesh || !srcCanvas) return;
      if (!this.chalkTex || this.chalkTex.image !== srcCanvas) {
        this.chalkTex = new THREE.CanvasTexture(srcCanvas);
        this.chalkMesh.material[4].map = this.chalkTex;
        this.chalkMesh.material[4].needsUpdate = true;
        this.chalkMesh.material[5].map = this.chalkTex;
        this.chalkMesh.material[5].needsUpdate = true;
      }
      this.chalkTex.needsUpdate = true;
    },

    setStage: function (name) {
      Object.keys(this.groups).forEach(function (k) {
        this.groups[k].visible = k === name;
      }, this);
      if (name === "conception") {
        this.targetCamPos.set(0, 1.5, 2.4);
        this.targetLookAt.set(0, 0.7, -1.2);
      } else {
        this.setFocusTarget(this.focusTarget);
      }
    },

    setFocusTarget: function (target) {
      this.focusTarget = target || "all";
      if (!this.targetCamPos || !this.targetLookAt) return;
      if (this.focusTarget === "left") {
        this.targetCamPos.set(-0.85, 1.48, 2.1);
        this.targetLookAt.set(-1.55, 1.25, -1.95);
      } else if (this.focusTarget === "right") {
        this.targetCamPos.set(0.85, 1.48, 2.1);
        this.targetLookAt.set(1.55, 1.25, -1.95);
      } else if (this.focusTarget === "center") {
        this.targetCamPos.set(0, 1.48, 2.25);
        this.targetLookAt.set(0, 1.25, -1.95);
      } else {
        this.targetCamPos.set(0, 1.5, 3.35);
        this.targetLookAt.set(0, 1.15, -1.7);
      }
    },

    setCameraPreset: function (preset) {
      if (!this.targetCamPos || !this.targetLookAt) return;
      if (preset === "board_full") {
        this.targetCamPos.set(0, 1.65, -0.2);
        this.targetLookAt.set(0, 1.65, -3.3);
      } else {
        this.targetCamPos.set(0, 1.75, 2.8);
        this.targetLookAt.set(0, 1.45, -3.2);
      }
    },

    loop: function () {
      var self = this;
      function frame() {
        window.requestAnimationFrame(frame);
        if (!self.renderer || !self.scene || !self.camera) return;
        var dt = self.clock.getDelta();
        var t = self.clock.getElapsedTime();
        self.camera.position.lerp(self.targetCamPos, Math.min(1, dt * 4.5));
        self.currentLookAt.lerp(self.targetLookAt, Math.min(1, dt * 5));
        self.camera.lookAt(self.currentLookAt);

        self.billboards.forEach(function (obj) {
          var wp = new THREE.Vector3();
          obj.getWorldPosition(wp);
          obj.rotation.y = Math.atan2(self.camera.position.x - wp.x, self.camera.position.z - wp.z);
        });

        self.evaluators.forEach(function (ev) {
          var active = self.focusTarget === "all" || self.focusTarget === ev.key;
          var scale = active ? 1.06 : 0.94;
          ev.mesh.scale.lerp(new THREE.Vector3(scale, scale, 1), Math.min(1, dt * 6));
          ev.mesh.rotation.z = Math.sin(t * (active ? 2.4 : 1.1) + ev.phase) * (active ? 0.06 : 0.02);
        });

        self.renderer.render(self.scene, self.camera);
      }
      frame();
    }
  };

  /* ------------------------------------------------------------------------
     3. InterviewController (구상실 타이머/스톱워치 + 랩 -> 면접관 시선 룸)
     ------------------------------------------------------------------------ */
  var InterviewController = {
    stage: "conception", // "conception" | "interview" | "report"
    clockMode: "timer", // "timer" | "stopwatch"
    focusTarget: "all", // "all" | "left" | "center" | "right"
    running: false,
    elapsedMs: 0,
    lapStartMs: 0,
    lastTick: 0,
    laps: [], // { n, label, gaze, durSec, endSec }
    warned: false,
    alarmed: false,
    handle: null,

    init: function () {
      var canvas = document.getElementById("three-canvas");
      if (canvas) SceneCore.init(canvas, { mode: "interview" });
      this.bindHeader();
      this.startLoop();
      this.render();
    },

    bindHeader: function () {
      var self = this;
      var soundBtn = document.getElementById("btn-toggle-sound");
      if (soundBtn) {
        soundBtn.addEventListener("click", function () {
          SoundFX.enabled = !SoundFX.enabled;
          soundBtn.textContent = SoundFX.enabled ? "🔊 효과음 ON" : "🔇 효과음 OFF";
        });
      }
      var themeBtn = document.getElementById("btn-toggle-theme");
      if (themeBtn) {
        themeBtn.addEventListener("click", function () {
          SceneCore.setDarkMode(document.body.classList.toggle("theme-dark"));
        });
      }
      window.addEventListener("keydown", function (e) {
        if (e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
        if (e.code === "Space") { e.preventDefault(); self.toggle(); }
        if (self.stage === "interview") {
          if (e.key === "1") self.setFocus("all");
          if (e.key === "2") self.setFocus("left");
          if (e.key === "3") self.setFocus("center");
          if (e.key === "4") self.setFocus("right");
          if (e.key === "l" || e.key === "L") self.recordLap();
        }
      });
    },

    startLoop: function () {
      var self = this;
      if (this.handle) clearInterval(this.handle);
      this.handle = setInterval(function () {
        if (!self.running) return;
        var now = Date.now();
        self.elapsedMs += Math.max(0, now - self.lastTick);
        self.lastTick = now;
        var sec = Math.floor(self.elapsedMs / 1000);
        var limit = self.stage === "conception" ? CONCEPTION_SEC : INTERVIEW_SEC;
        if (self.clockMode === "timer" && sec >= limit - 60 && sec < limit && !self.warned) {
          self.warned = true;
          SoundFX.warn();
        }
        if (sec >= limit && !self.alarmed) {
          self.alarmed = true;
          SoundFX.alarm();
        }
        self.updateClocks();
      }, 200);
    },

    toggle: function () {
      if (this.stage === "report") return;
      if (this.running) {
        this.running = false;
      } else {
        SoundFX.ensure();
        this.lastTick = Date.now();
        this.running = true;
      }
      this.render();
    },

    reset: function () {
      this.running = false;
      this.elapsedMs = 0;
      this.lapStartMs = 0;
      this.laps = [];
      this.warned = false;
      this.alarmed = false;
      this.render();
    },

    recordLap: function () {
      var endSec = Math.floor(this.elapsedMs / 1000);
      var prevSec = Math.floor(this.lapStartMs / 1000);
      var n = this.laps.length + 1;
      var gazeMap = { all: "정면 전체", left: "위원 1 (좌)", center: "위원 2 (중)", right: "위원 3 (우)" };
      this.laps.push({
        n: n,
        label: "LAP " + n,
        gaze: gazeMap[this.focusTarget] || "정면 전체",
        durSec: Math.max(0, endSec - prevSec),
        endSec: endSec
      });
      this.lapStartMs = this.elapsedMs;
      SoundFX.lap();
      this.render();
    },

    enterInterview: function () {
      this.running = false;
      this.stage = "interview";
      this.elapsedMs = 0;
      this.lapStartMs = 0;
      this.laps = [];
      this.warned = false;
      this.alarmed = false;
      SceneCore.setStage("interview");
      SoundFX.chime();
      this.render();
    },

    finishToReport: function () {
      if (this.stage === "interview" && this.elapsedMs > this.lapStartMs) {
        this.recordLap();
      }
      this.running = false;
      this.stage = "report";
      try { localStorage.setItem(LAP_STORAGE_KEY, JSON.stringify(this.laps)); } catch (_) {}
      this.render();
    },

    setFocus: function (target) {
      this.focusTarget = target;
      SceneCore.setFocusTarget(target);
      this.render();
    },

    clockText: function (sec, limit) {
      if (this.clockMode === "stopwatch") return fmt(sec);
      var rem = limit - sec;
      return rem >= 0 ? fmt(rem) : "+" + fmt(-rem);
    },

    updateClocks: function () {
      var sec = Math.floor(this.elapsedMs / 1000);
      var limit = this.stage === "conception" ? CONCEPTION_SEC : INTERVIEW_SEC;
      var txt = this.clockText(sec, limit);
      var lapSec = Math.max(0, sec - Math.floor(this.lapStartMs / 1000));
      var lapTxt = fmt(lapSec);

      var hud = document.getElementById("hud-timer");
      if (hud) hud.textContent = (this.clockMode === "stopwatch" ? "⏲ " : "⏱ ") + txt;

      var mainEl = document.getElementById("iv-clock-main");
      if (mainEl) mainEl.textContent = txt;

      var lapEl = document.getElementById("iv-clock-lap");
      if (lapEl) lapEl.textContent = lapTxt;

      if (this.stage === "interview") {
        SceneCore.updateInterviewBoard({
          main: txt,
          lap: lapTxt,
          label: "LAP " + (this.laps.length + 1),
          warn: sec >= limit - 60 && sec < limit,
          over: sec >= limit
        });
      }
    },

    render: function () {
      var self = this;
      var root = document.getElementById("stage-overlay");
      var pill = document.getElementById("hud-stage-pill");
      if (!root) return;

      if (this.stage === "conception") {
        if (pill) pill.textContent = "구상실 · 타이머/스톱워치 & 랩";
        root.innerHTML = [
          '<div class="iv-waiting-panel" style="max-width:640px;text-align:center;">',
          '  <div class="iv-seg-group" style="max-width:340px;margin:0 auto 14px;">',
          '    <button type="button" class="iv-seg-btn ' + (this.clockMode === "timer" ? "is-active" : "") + '" data-mode="timer">타이머 (10:00)</button>',
          '    <button type="button" class="iv-seg-btn ' + (this.clockMode === "stopwatch" ? "is-active" : "") + '" data-mode="stopwatch">스톱워치</button>',
          '  </div>',
          '  <div class="iv-elec-shell"><div id="iv-clock-main" class="iv-digits" style="font-size:4.2rem;">' + this.clockText(Math.floor(this.elapsedMs / 1000), CONCEPTION_SEC) + '</div></div>',
          '  <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap;margin-top:14px;">',
          '    <button type="button" class="btn btn-primary" id="btn-toggle">' + (this.running ? "정지" : "시작/재개") + '</button>',
          '    <button type="button" class="btn" id="btn-lap">랩 기록</button>',
          '    <button type="button" class="btn" id="btn-reset">초기화</button>',
          '    <button type="button" class="iv-next-btn" id="btn-enter-iv">면접관 시선 룸 →</button>',
          '  </div>',
          this.laps.length
            ? '<div style="margin-top:12px;text-align:left;font-size:0.85rem;">' +
              this.laps.map(function (l) { return "<div>" + esc(l.label) + " · " + fmt(l.durSec) + " (누적 " + fmt(l.endSec) + ")</div>"; }).join("") +
              "</div>"
            : "",
          "</div>"
        ].join("\n");

        root.querySelectorAll("[data-mode]").forEach(function (b) {
          b.addEventListener("click", function () { self.clockMode = b.getAttribute("data-mode"); self.render(); });
        });
        root.querySelector("#btn-toggle").addEventListener("click", function () { self.toggle(); });
        root.querySelector("#btn-lap").addEventListener("click", function () { self.recordLap(); });
        root.querySelector("#btn-reset").addEventListener("click", function () { self.reset(); });
        root.querySelector("#btn-enter-iv").addEventListener("click", function () { self.enterInterview(); });
        this.updateClocks();
        return;
      }

      if (this.stage === "interview") {
        if (pill) pill.textContent = "면접관 시선 맞춤 · LAP " + (this.laps.length + 1);
        root.innerHTML = [
          '<div class="iv-interview-wrap">',
          '  <div class="iv-top-strip">',
          '    <div class="camera-presets">',
          '      <button type="button" class="btn btn-sm ' + (this.focusTarget === "all" ? "btn-primary" : "") + '" data-gaze="all">1 전체</button>',
          '      <button type="button" class="btn btn-sm ' + (this.focusTarget === "left" ? "btn-primary" : "") + '" data-gaze="left">2 위원1</button>',
          '      <button type="button" class="btn btn-sm ' + (this.focusTarget === "center" ? "btn-primary" : "") + '" data-gaze="center">3 위원2</button>',
          '      <button type="button" class="btn btn-sm ' + (this.focusTarget === "right" ? "btn-primary" : "") + '" data-gaze="right">4 위원3</button>',
          '    </div>',
          '    <div style="display:flex;gap:6px;">',
          '      <button type="button" class="btn btn-sm" id="btn-back-conc">구상실</button>',
          '      <button type="button" class="btn btn-sm btn-primary" id="btn-finish">종료·기록</button>',
          '    </div>',
          '  </div>',
          '  <div class="iv-elec-shell iv-elec-interview">',
          '    <div class="iv-dual-clocks">',
          '      <div class="iv-clock-block"><div class="iv-clock-block-label">전체</div><div id="iv-clock-main" class="iv-digits iv-clock-main">10:00</div></div>',
          '      <div class="iv-clock-block"><div class="iv-clock-block-label">현재 랩 (L)</div><div id="iv-clock-lap" class="iv-digits iv-clock-lap">00:00</div></div>',
          '    </div>',
          '    <div class="iv-dock-actions" style="margin-top:8px;">',
          '      <button type="button" class="btn btn-sm" id="btn-toggle" style="background:#fff;color:#111;">' + (this.running ? "정지" : "시작/재개") + '</button>',
          '      <button type="button" class="iv-next-btn" id="btn-lap">랩 기록 (LAP ' + (this.laps.length + 1) + ')</button>',
          '    </div>',
          '  </div>',
          "</div>"
        ].join("\n");

        root.querySelectorAll("[data-gaze]").forEach(function (b) {
          b.addEventListener("click", function () { self.setFocus(b.getAttribute("data-gaze")); });
        });
        root.querySelector("#btn-toggle").addEventListener("click", function () { self.toggle(); });
        root.querySelector("#btn-lap").addEventListener("click", function () { self.recordLap(); });
        root.querySelector("#btn-back-conc").addEventListener("click", function () {
          self.running = false;
          self.stage = "conception";
          SceneCore.setStage("conception");
          self.render();
        });
        root.querySelector("#btn-finish").addEventListener("click", function () { self.finishToReport(); });
        this.updateClocks();
        return;
      }

      if (this.stage === "report") {
        if (pill) pill.textContent = "랩 기록 결과";
        var totalSec = this.laps.reduce(function (a, l) { return a + l.durSec; }, 0);
        root.innerHTML = [
          '<div class="report-modal">',
          '  <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:12px;">',
          '    <h2 style="margin:0;">랩 기록 · 합계 ' + fmt(totalSec) + '</h2>',
          '    <button type="button" class="btn btn-primary" id="btn-restart">새로 시작</button>',
          '  </div>',
          '  <div class="iv-lap-table-wrap"><table class="iv-lap-table"><thead><tr><th>구간</th><th>시선</th><th>소요</th><th>누적</th></tr></thead><tbody>',
          this.laps.map(function (l) {
            return "<tr><td>" + esc(l.label) + "</td><td>" + esc(l.gaze) + "</td><td class='iv-mono'>" + fmt(l.durSec) + "</td><td class='iv-mono'>" + fmt(l.endSec) + "</td></tr>";
          }).join("") || '<tr><td colspan="4">기록된 랩이 없습니다.</td></tr>',
          "  </tbody></table></div>",
          "</div>"
        ].join("\n");
        root.querySelector("#btn-restart").addEventListener("click", function () {
          self.stage = "conception";
          self.reset();
          SceneCore.setStage("conception");
        });
      }
    }
  };

  /* ------------------------------------------------------------------------
     4. ChalkboardEngine & TeachingController (주제 없는 타이머 + 칠판)
     ------------------------------------------------------------------------ */
  var ChalkboardEngine = {
    canvas: null,
    ctx: null,
    tool: "pen",
    color: "#ffffff",
    size: 4,
    strokes: [],
    texts: [],
    active: null,
    drawing: false,

    mount: function (canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext("2d");
      this.resize();
      this.bind();
      this.redraw();
    },
    resize: function () {
      if (!this.canvas || !this.canvas.parentElement) return;
      var r = this.canvas.parentElement.getBoundingClientRect();
      this.canvas.width = Math.max(320, Math.floor(r.width));
      this.canvas.height = Math.max(240, Math.floor(r.height));
      this.redraw();
    },
    pt: function (e) {
      var r = this.canvas.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    },
    bind: function () {
      var self = this, c = this.canvas;
      window.addEventListener("resize", function () { self.resize(); });
      c.addEventListener("pointerdown", function (e) {
        var p = self.pt(e);
        if (self.tool === "text") {
          var txt = prompt("칠판 텍스트 입력");
          if (txt) { self.texts.push({ x: p.x, y: p.y, text: txt, color: self.color }); self.redraw(); }
          return;
        }
        c.setPointerCapture(e.pointerId);
        self.drawing = true;
        self.active = { kind: self.tool, color: self.color, w: self.tool === "eraser" ? self.size * 6 : self.size, pts: [p] };
        SoundFX.tap();
      });
      c.addEventListener("pointermove", function (e) {
        if (!self.drawing || !self.active) return;
        var p = self.pt(e);
        if (self.active.kind === "line" || self.active.kind === "rect") self.active.pts[1] = p;
        else self.active.pts.push(p);
        self.redraw();
      });
      function end() {
        if (!self.drawing || !self.active) return;
        self.strokes.push(self.active);
        self.active = null;
        self.drawing = false;
        self.redraw();
      }
      c.addEventListener("pointerup", end);
      c.addEventListener("pointercancel", end);
    },
    drawStroke: function (ctx, s) {
      if (!s || !s.pts.length) return;
      ctx.save();
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.lineWidth = s.w;
      ctx.strokeStyle = s.kind === "eraser" ? "#163024" : s.color;
      if (s.kind === "line" && s.pts[1]) {
        ctx.beginPath(); ctx.moveTo(s.pts[0].x, s.pts[0].y); ctx.lineTo(s.pts[1].x, s.pts[1].y); ctx.stroke();
      } else if (s.kind === "rect" && s.pts[1]) {
        ctx.strokeRect(s.pts[0].x, s.pts[0].y, s.pts[1].x - s.pts[0].x, s.pts[1].y - s.pts[0].y);
      } else {
        ctx.beginPath();
        ctx.moveTo(s.pts[0].x, s.pts[0].y);
        for (var i = 1; i < s.pts.length; i++) ctx.lineTo(s.pts[i].x, s.pts[i].y);
        ctx.stroke();
      }
      ctx.restore();
    },
    redraw: function () {
      if (!this.ctx || !this.canvas) return;
      var ctx = this.ctx, w = this.canvas.width, h = this.canvas.height;
      ctx.fillStyle = "#163024";
      ctx.fillRect(0, 0, w, h);
      var self = this;
      this.strokes.forEach(function (s) { self.drawStroke(ctx, s); });
      if (this.active) this.drawStroke(ctx, this.active);
      this.texts.forEach(function (t) {
        ctx.fillStyle = t.color;
        ctx.font = "bold 28px Pretendard, sans-serif";
        ctx.fillText(t.text, t.x, t.y);
      });
      SceneCore.updateChalkboardTexture(this.canvas);
    },
    undo: function () { this.strokes.pop(); this.redraw(); },
    clear: function () { this.strokes = []; this.texts = []; this.redraw(); },
    exportPNG: function () {
      if (!this.canvas) return;
      var a = document.createElement("a");
      a.href = this.canvas.toDataURL("image/png");
      a.download = "chalkboard.png";
      a.click();
    }
  };

  var TeachingController = {
    seconds: 900,
    running: false,
    handle: null,
    init: function () {
      var canvas = document.getElementById("three-canvas");
      if (canvas) SceneCore.init(canvas, { mode: "teaching" });
      this.render();
      var self = this;
      this.handle = setInterval(function () {
        if (!self.running) return;
        if (self.seconds > 0) {
          self.seconds -= 1;
          if (self.seconds === 60) SoundFX.warn();
        } else {
          self.running = false;
          SoundFX.alarm();
        }
        self.updateTimer();
      }, 1000);
    },
    updateTimer: function () {
      var el = document.getElementById("hud-timer");
      if (el) el.textContent = "⏱ " + fmt(this.seconds);
    },
    render: function () {
      var self = this;
      var root = document.getElementById("teaching-stage-root");
      if (!root) return;
      root.innerHTML = [
        '<div class="teaching-workspace"><div class="chalkboard-shell">',
        '  <div class="chalkboard-toolbar">',
        '    <div class="chalk-tool-group">',
        '      <button type="button" class="chalk-btn active" data-t="pen">분필</button>',
        '      <button type="button" class="chalk-btn" data-t="text">텍스트</button>',
        '      <button type="button" class="chalk-btn" data-t="line">직선</button>',
        '      <button type="button" class="chalk-btn" data-t="rect">박스</button>',
        '      <button type="button" class="chalk-btn" data-t="eraser">지우개</button>',
        '    </div>',
        '    <div class="chalk-tool-group">',
        '      <button type="button" class="chalk-btn" id="t-15">15분</button>',
        '      <button type="button" class="chalk-btn" id="t-20">20분</button>',
        '      <button type="button" class="chalk-btn active" id="t-toggle">' + (this.running ? "정지" : "타이머 시작") + '</button>',
        '      <button type="button" class="chalk-btn" id="t-undo">되돌리기</button>',
        '      <button type="button" class="chalk-btn" id="t-png">PNG</button>',
        '      <button type="button" class="chalk-btn" id="t-clear">지움</button>',
        '    </div>',
        '  </div>',
        '  <div class="chalkboard-stage"><canvas id="chalk-canvas"></canvas></div>',
        "</div></div>"
      ].join("\n");

      ChalkboardEngine.mount(root.querySelector("#chalk-canvas"));
      root.querySelectorAll("[data-t]").forEach(function (b) {
        b.addEventListener("click", function () {
          ChalkboardEngine.tool = b.getAttribute("data-t");
          root.querySelectorAll("[data-t]").forEach(function (x) { x.classList.toggle("active", x === b); });
        });
      });
      root.querySelector("#t-15").addEventListener("click", function () { self.seconds = 900; self.updateTimer(); });
      root.querySelector("#t-20").addEventListener("click", function () { self.seconds = 1200; self.updateTimer(); });
      root.querySelector("#t-toggle").addEventListener("click", function () {
        self.running = !self.running;
        if (self.running) SoundFX.chime();
        self.render();
      });
      root.querySelector("#t-undo").addEventListener("click", function () { ChalkboardEngine.undo(); });
      root.querySelector("#t-png").addEventListener("click", function () { ChalkboardEngine.exportPNG(); });
      root.querySelector("#t-clear").addEventListener("click", function () { ChalkboardEngine.clear(); });
      this.updateTimer();
    }
  };

  ns.SoundFX = SoundFX;
  ns.SceneCore = SceneCore;
  ns.InterviewController = InterviewController;
  ns.ChalkboardEngine = ChalkboardEngine;
  ns.TeachingController = TeachingController;
})(window.InterviewApp);
