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

  var PALETTE = {
    paper: "#ffffff",
    ink: "#111111",
    yellow: "#ffe666",
    warn: "#ffe666",
    danger: "#e03131",
    chalkBg: "#14291f"
  };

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

  function clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
  }

  function injectNeoBrutalistStudioStyles() {
    if (document.getElementById("nbStudioThemeStyle")) return;
    var style = document.createElement("style");
    style.id = "nbStudioThemeStyle";
    style.textContent = [
      "#stage-overlay,#teaching-stage-root{position:relative;z-index:2;}",
      "#stage-overlay .nb-panel,#stage-overlay .iv-waiting-panel,#stage-overlay .report-modal,#teaching-stage-root .chalkboard-shell{background:#ffffff;color:#111111;border:3.5px solid #111111;box-shadow:7px 7px 0 #111111;border-radius:0;background-image:radial-gradient(rgba(17,17,17,0.14) 1.5px,transparent 1.5px);background-size:18px 18px;}",
      "#stage-overlay .iv-elec-shell,#stage-overlay .iv-top-strip{background:#ffffff;color:#111111;border:3px solid #111111;box-shadow:5px 5px 0 #111111;border-radius:0;padding:10px 12px;}",
      "#stage-overlay .iv-seg-group,#stage-overlay .camera-presets,#stage-overlay .iv-top-actions,#stage-overlay .iv-action-row,#stage-overlay .iv-dock-actions{display:flex;gap:8px;flex-wrap:wrap;align-items:center;}",
      "#stage-overlay .iv-seg-btn,#stage-overlay .iv-next-btn,#stage-overlay .btn,#teaching-stage-root .chalk-btn{background:#ffffff;color:#111111;border:2.5px solid #111111;box-shadow:3px 3px 0 #111111;border-radius:0;padding:7px 12px;font-weight:900;cursor:pointer;line-height:1.15;}",
      "#stage-overlay .iv-seg-btn.is-active,#stage-overlay .btn-primary,#teaching-stage-root .chalk-btn.active{background:#ffe666;color:#111111;}",
      "#stage-overlay .btn-danger,#teaching-stage-root .chalk-btn.is-danger{background:#e03131;color:#ffffff;}",
      "#stage-overlay .iv-digits,#hud-timer,#hud-stage-pill{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-weight:900;border-radius:0;}",
      "#hud-timer,#hud-stage-pill{background:#ffe666;color:#111111;border:2.5px solid #111111;box-shadow:3px 3px 0 #111111;padding:4px 10px;}",
      "#stage-overlay .iv-digits-lg{font-size:3.6rem;padding:8px 14px;background:#111111;color:#ffe666;border:3px solid #111111;text-align:center;}",
      "#stage-overlay .iv-dual-clocks{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin-bottom:10px;}",
      "#stage-overlay .iv-clock-block{background:#111111;color:#ffffff;border:2.5px solid #111111;padding:8px 12px;}",
      "#stage-overlay .iv-clock-block-label{font-size:0.75rem;font-weight:900;color:#ffe666;}",
      "#stage-overlay .iv-clock-main,#stage-overlay .iv-clock-lap{font-size:2rem;color:#ffffff;}",
      "#stage-overlay .iv-lap-mini{margin-top:12px;background:#ffffff;border:2.5px solid #111111;padding:8px 10px;}",
      "#stage-overlay .iv-lap-mini-row{display:flex;justify-content:space-between;padding:4px 0;border-bottom:1.5px solid rgba(17,17,17,0.16);font-weight:800;}",
      "#stage-overlay .iv-lap-table{width:100%;border-collapse:collapse;background:#ffffff;border:2.5px solid #111111;}",
      "#stage-overlay .iv-lap-table th,#stage-overlay .iv-lap-table td{border:2px solid #111111;padding:8px 10px;text-align:left;font-weight:800;}",
      "#stage-overlay .iv-lap-table thead th{background:#ffe666;color:#111111;}",
      "#teaching-stage-root .chalkboard-toolbar{display:flex;gap:8px;flex-wrap:wrap;justify-content:space-between;padding:10px;background:#ffe666;border-bottom:3px solid #111111;}",
      "#teaching-stage-root .chalk-tool-group{display:flex;gap:6px;flex-wrap:wrap;}",
      "#teaching-stage-root .chalkboard-stage{background:#14291f;border-top:0;}",
      ".is-warn{background:#ffe666 !important;color:#111111 !important;}",
      ".is-over{background:#e03131 !important;color:#ffffff !important;}",
      "body.theme-dark #stage-overlay .nb-panel,body.theme-dark #stage-overlay .iv-waiting-panel,body.theme-dark #stage-overlay .report-modal,body.theme-dark #teaching-stage-root .chalkboard-shell{background:#161616;color:#ffffff;border-color:#ffe666;box-shadow:7px 7px 0 #ffe666;background-image:radial-gradient(rgba(255,230,102,0.18) 1.5px,transparent 1.5px);background-size:18px 18px;}",
      "body.theme-dark #stage-overlay .iv-elec-shell,body.theme-dark #stage-overlay .iv-top-strip,body.theme-dark #stage-overlay .iv-lap-mini,body.theme-dark #stage-overlay .iv-lap-table{background:#1d1d1d;color:#ffffff;border-color:#ffe666;box-shadow:5px 5px 0 #ffe666;}"
    ].join("\n");
    (document.head || document.documentElement).appendChild(style);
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
  function makeDotFloorTex(baseHex, dotHex) {
    var c = document.createElement("canvas");
    c.width = 256;
    c.height = 256;
    var ctx = c.getContext("2d");
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, 256, 256);
    ctx.fillStyle = dotHex;
    for (var y = 12; y < 256; y += 24) {
      for (var x = 12; x < 256; x += 24) {
        ctx.beginPath();
        ctx.arc(x, y, 2.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    var tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(6, 6);
    return tex;
  }

  function makeSignTex(title, sub, bg, fg, w, h) {
    var c = document.createElement("canvas");
    c.width = w || 512;
    c.height = h || 160;
    var ctx = c.getContext("2d");
    ctx.fillStyle = bg || PALETTE.ink;
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.fillStyle = "rgba(255,230,102,0.16)";
    for (var y = 14; y < c.height; y += 22) {
      for (var x = 14; x < c.width; x += 22) {
        ctx.beginPath();
        ctx.arc(x, y, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.strokeStyle = PALETTE.yellow;
    ctx.lineWidth = 10;
    ctx.strokeRect(6, 6, c.width - 12, c.height - 12);
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 4;
    ctx.strokeRect(16, 16, c.width - 32, c.height - 32);
    ctx.fillStyle = fg || PALETTE.paper;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = "900 " + Math.round(c.height * (sub ? 0.25 : 0.33)) + "px sans-serif";
    ctx.fillText(title, c.width / 2, sub ? c.height * 0.4 : c.height * 0.5);
    if (sub) {
      ctx.font = "700 " + Math.round(c.height * 0.15) + "px sans-serif";
      ctx.fillText(sub, c.width / 2, c.height * 0.72);
    }
    return new THREE.CanvasTexture(c);
  }

  function makeCutout(w, h, tex, d) {
    var edge = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.85 });
    var face = new THREE.MeshBasicMaterial({ map: tex, transparent: true, alphaTest: 0.15 });
    return new THREE.Mesh(new THREE.BoxGeometry(w, h, d || 0.024), [edge, edge, edge, edge, face, face]);
  }

  function makeEvaluatorTex(spec, gazeOffset) {
    var gx = (gazeOffset && gazeOffset.x) || 0;
    var gy = (gazeOffset && gazeOffset.y) || 0;
    var c = document.createElement("canvas");
    c.width = 420;
    c.height = 540;
    var ctx = c.getContext("2d");

    ctx.save();
    ctx.translate(210, 0);

    // 네오브루탈리즘 컷아웃 백보드 + 노랑/검정 하드 섀도
    ctx.fillStyle = PALETTE.yellow;
    ctx.fillRect(-156, 40, 326, 476);
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 5;
    ctx.strokeRect(-156, 40, 326, 476);

    ctx.fillStyle = PALETTE.paper;
    ctx.fillRect(-166, 30, 326, 476);
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 6;
    ctx.strokeRect(-166, 30, 326, 476);

    // 배경 도트 톤
    var bgGrad = ctx.createLinearGradient(0, 36, 0, 440);
    bgGrad.addColorStop(0, "#fffdf0");
    bgGrad.addColorStop(1, "#f3ecd0");
    ctx.fillStyle = bgGrad;
    ctx.fillRect(-156, 40, 306, 396);
    ctx.fillStyle = "rgba(17,17,17,0.14)";
    for (var dy = 52; dy < 432; dy += 20) {
      for (var dx = -144; dx < 144; dx += 20) {
        ctx.beginPath();
        ctx.arc(dx, dy, 2, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 자켓/어깨 실루엣
    var coatGrad = ctx.createLinearGradient(-145, 200, 145, 445);
    coatGrad.addColorStop(0, spec.coatLight || "#2b2f38");
    coatGrad.addColorStop(0.5, spec.coat || "#181a1f");
    coatGrad.addColorStop(1, "#0d0e11");
    ctx.fillStyle = coatGrad;
    ctx.beginPath();
    ctx.moveTo(-64, 205);
    ctx.lineTo(64, 205);
    ctx.quadraticCurveTo(138, 224, 152, 278);
    ctx.lineTo(156, 440);
    ctx.lineTo(-156, 440);
    ctx.lineTo(-152, 278);
    ctx.quadraticCurveTo(-138, 224, -64, 205);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 5;
    ctx.stroke();

    // 와이셔츠 & V존
    ctx.fillStyle = "#f9f8f4";
    ctx.beginPath();
    ctx.moveTo(-42, 202);
    ctx.lineTo(42, 202);
    ctx.lineTo(0, 355);
    ctx.closePath();
    ctx.fill();

    // 라펠
    ctx.fillStyle = spec.coat || "#181a1f";
    ctx.beginPath();
    ctx.moveTo(-64, 205);
    ctx.lineTo(-16, 342);
    ctx.lineTo(-44, 266);
    ctx.lineTo(-96, 240);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(64, 205);
    ctx.lineTo(16, 342);
    ctx.lineTo(44, 266);
    ctx.lineTo(96, 240);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 넥타이
    ctx.fillStyle = spec.tie || PALETTE.yellow;
    ctx.beginPath();
    ctx.moveTo(-14, 228);
    ctx.lineTo(14, 228);
    ctx.lineTo(10, 256);
    ctx.lineTo(-10, 256);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(-9, 256);
    ctx.lineTo(9, 256);
    ctx.lineTo(16, 366);
    ctx.lineTo(0, 394);
    ctx.lineTo(-16, 366);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 포켓스퀘어
    ctx.fillStyle = PALETTE.yellow;
    ctx.beginPath();
    ctx.moveTo(-114, 304);
    ctx.lineTo(-76, 304);
    ctx.lineTo(-92, 284);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 목
    var skinGrad = ctx.createLinearGradient(-45, 165, 45, 225);
    skinGrad.addColorStop(0, "#dfae8b");
    skinGrad.addColorStop(0.5, "#f0c6a6");
    skinGrad.addColorStop(1, "#d39e7a");
    ctx.fillStyle = skinGrad;
    ctx.fillRect(-34, 168, 68, 56);
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 3.5;
    ctx.strokeRect(-34, 168, 68, 56);

    // 귀
    [-68, 68].forEach(function (ex) {
      ctx.fillStyle = "#e3b492";
      ctx.beginPath();
      ctx.ellipse(ex, 128, 13, 23, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    });

    // 얼굴
    ctx.fillStyle = skinGrad;
    ctx.beginPath();
    ctx.moveTo(-64, 76);
    ctx.quadraticCurveTo(-68, 152, -38, 186);
    ctx.quadraticCurveTo(0, 204, 38, 186);
    ctx.quadraticCurveTo(68, 152, 64, 76);
    ctx.quadraticCurveTo(0, 44, -64, 76);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 4.5;
    ctx.stroke();

    // 눈썹
    ctx.strokeStyle = spec.hair || "#181816";
    ctx.lineWidth = 6.5;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(-48, 102);
    ctx.quadraticCurveTo(-26, 95, -10, 103);
    ctx.moveTo(10, 103);
    ctx.quadraticCurveTo(26, 95, 48, 102);
    ctx.stroke();

    // 눈 & 동공
    var ox = clamp(gx * 5, -4, 4);
    var oy = clamp(gy * 3, -2, 2);
    [-28, 28].forEach(function (ex) {
      ctx.fillStyle = PALETTE.paper;
      ctx.beginPath();
      ctx.ellipse(ex, 118, 15, 9.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = PALETTE.ink;
      ctx.lineWidth = 2.8;
      ctx.stroke();

      ctx.fillStyle = "#141413";
      ctx.beginPath();
      ctx.arc(ex + ox, 118 + oy, 5.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = PALETTE.paper;
      ctx.beginPath();
      ctx.arc(ex + ox - 1.8, 116 + oy - 1.8, 1.8, 0, Math.PI * 2);
      ctx.fill();
    });

    if (spec.glasses) {
      ctx.strokeStyle = PALETTE.ink;
      ctx.lineWidth = 3.2;
      ctx.strokeRect(-46, 106, 36, 24);
      ctx.strokeRect(10, 106, 36, 24);
      ctx.beginPath();
      ctx.moveTo(-10, 118);
      ctx.lineTo(10, 118);
      ctx.stroke();
    }

    ctx.strokeStyle = "rgba(17,17,17,0.45)";
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.moveTo(0, 114);
    ctx.lineTo(-4, 142);
    ctx.lineTo(6, 146);
    ctx.stroke();

    ctx.strokeStyle = "#5c342b";
    ctx.lineWidth = 3.4;
    ctx.beginPath();
    ctx.moveTo(-18, 166);
    ctx.quadraticCurveTo(0, 171, 18, 166);
    ctx.stroke();

    // 헤어
    ctx.fillStyle = spec.hair || "#181816";
    ctx.beginPath();
    ctx.moveTo(-68, 92);
    ctx.quadraticCurveTo(-72, 34, 0, 32);
    ctx.quadraticCurveTo(72, 34, 68, 92);
    ctx.quadraticCurveTo(46, 62, 0, 62);
    ctx.quadraticCurveTo(-46, 62, -68, 92);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 4;
    ctx.stroke();

    // 하단 명찰
    ctx.fillStyle = PALETTE.yellow;
    ctx.fillRect(-132, 446, 264, 48);
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 4;
    ctx.strokeRect(-132, 446, 264, 48);
    ctx.fillStyle = PALETTE.ink;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = "900 24px sans-serif";
    ctx.fillText(spec.label || "평가위원", 0, 471);

    ctx.restore();
    var tex = new THREE.CanvasTexture(c);
    tex.anisotropy = 4;
    return tex;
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
    focusTarget: "all",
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
      injectNeoBrutalistStudioStyles();
      if (!window.THREE || !canvas) return false;

      this.scene = new THREE.Scene();
      this.scene.background = new THREE.Color(0xfff8dc);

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

      this.ambient = new THREE.AmbientLight(0xffffff, 0.76);
      this.scene.add(this.ambient);
      this.dir = new THREE.DirectionalLight(0xfffdf8, 0.65);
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
      this.scene.background = new THREE.Color(dark ? 0x141414 : 0xfff8dc);
      if (this.ambient) this.ambient.intensity = dark ? 0.56 : 0.76;
    },

    buildConception: function () {
      var g = new THREE.Group();
      this.groups.conception = g;
      this.scene.add(g);
      var floorTex = makeDotFloorTex("#fffdf5", "#111111");
      var floor = new THREE.Mesh(new THREE.PlaneGeometry(14, 14), new THREE.MeshStandardMaterial({ map: floorTex }));
      floor.rotation.x = -Math.PI / 2;
      g.add(floor);
      var desk = makeCutout(2.4, 0.85, makeSignTex("구상실", "타이머 / 스톱워치 · 랩 기록", PALETTE.ink, PALETTE.yellow, 640, 220));
      desk.position.set(0, 0.45, -1.2);
      g.add(desk);
    },

    buildInterview: function () {
      var g = new THREE.Group();
      this.groups.interview = g;
      this.scene.add(g);
      var floorTex = makeDotFloorTex("#fff5cc", "#111111");
      var floor = new THREE.Mesh(new THREE.PlaneGeometry(16, 16), new THREE.MeshStandardMaterial({ map: floorTex }));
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

      var table = makeCutout(4.8, 0.72, makeSignTex("평가위원석", "시선 맞춤 · 답변 경청", PALETTE.ink, PALETTE.yellow, 900, 160));
      table.position.set(0, 0.36, -1.35);
      g.add(table);

      var specs = [
        { key: "left", x: -1.55, label: "위원 1 · 좌측", coat: "#1e2430", coatLight: "#333c4f", tie: "#ffe666", hair: "#161616", glasses: true },
        { key: "center", x: 0, label: "위원 2 · 정면", coat: "#141413", coatLight: "#2a2a28", tie: "#ffe666", hair: "#111111", glasses: false },
        { key: "right", x: 1.55, label: "위원 3 · 우측", coat: "#262320", coatLight: "#3e3934", tie: "#e03131", hair: "#24211e", glasses: true }
      ];
      var self = this;
      this.evaluators = specs.map(function (s, idx) {
        var root = new THREE.Group();
        root.position.set(s.x, 0.96, -1.95);
        var tex = makeEvaluatorTex(s, { x: 0, y: 0 });
        var mesh = makeCutout(0.92, 1.18, tex, 0.028);
        mesh.position.y = 0.2;
        root.add(mesh);
        g.add(root);
        self.billboards.push(root);
        return {
          key: s.key,
          spec: s,
          root: root,
          mesh: mesh,
          tex: tex,
          gazeState: "",
          phase: idx * 1.4
        };
      });
      this.syncEvaluatorGazes();
    },

    syncEvaluatorGazes: function () {
      var self = this;
      var target = this.focusTarget || "all";
      this.evaluators.forEach(function (ev) {
        var offset = { x: 0, y: 0 };
        if (target === "left") offset = ev.key === "left" ? { x: 0.2, y: 0.1 } : { x: -0.6, y: 0 };
        else if (target === "right") offset = ev.key === "right" ? { x: -0.2, y: 0.1 } : { x: 0.6, y: 0 };
        else if (target === "center") offset = ev.key === "center" ? { x: 0, y: 0.1 } : { x: ev.key === "left" ? 0.5 : -0.5, y: 0 };
        var sig = target + "|" + offset.x + "," + offset.y;
        if (ev.gazeState === sig) return;
        ev.gazeState = sig;
        var nextTex = makeEvaluatorTex(ev.spec, offset);
        if (ev.tex) ev.tex.dispose();
        ev.tex = nextTex;
        ev.mesh.material[4].map = nextTex;
        ev.mesh.material[4].needsUpdate = true;
        ev.mesh.material[5].map = nextTex;
        ev.mesh.material[5].needsUpdate = true;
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
      ctx.fillStyle = PALETTE.ink;
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = PALETTE.yellow;
      ctx.lineWidth = 10;
      ctx.strokeRect(6, 6, w - 12, h - 12);
      ctx.fillStyle = st.over ? PALETTE.danger : PALETTE.yellow;
      ctx.fillRect(32, 28, 196, 44);
      ctx.fillStyle = st.over ? PALETTE.paper : PALETTE.ink;
      ctx.font = "900 24px sans-serif";
      ctx.fillText(st.label || "LAP 1", 52, 58);
      ctx.fillStyle = st.over ? PALETTE.danger : (st.warn ? PALETTE.yellow : PALETTE.paper);
      ctx.font = "900 108px ui-monospace, monospace";
      ctx.fillText(st.main || "10:00", 36, 194);
      ctx.fillStyle = PALETTE.yellow;
      ctx.font = "900 72px ui-monospace, monospace";
      ctx.fillText(st.lap || "00:00", 650, 186);
      this.boardTex.needsUpdate = true;
    },

    buildClassroom: function () {
      var g = new THREE.Group();
      this.groups.teaching = g;
      this.scene.add(g);
      var floorTex = makeDotFloorTex("#fffdf5", "#111111");
      var floor = new THREE.Mesh(new THREE.PlaneGeometry(14, 16), new THREE.MeshStandardMaterial({ map: floorTex }));
      floor.rotation.x = -Math.PI / 2;
      g.add(floor);
      var c = document.createElement("canvas");
      c.width = 1024;
      c.height = 512;
      var ctx = c.getContext("2d");
      ctx.fillStyle = PALETTE.chalkBg;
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
      this.syncEvaluatorGazes();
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
          var scale = active ? 1.04 : 0.96;
          ev.mesh.scale.lerp(new THREE.Vector3(scale, scale, 1), Math.min(1, dt * 5));
          ev.mesh.position.y = 0.2 + Math.sin(t * 1.4 + ev.phase) * (active ? 0.012 : 0.005);
          ev.mesh.rotation.x = Math.sin(t * 1.1 + ev.phase) * (active ? 0.032 : 0.01);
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
    stage: "conception",
    clockMode: "timer",
    focusTarget: "all",
    running: false,
    elapsedMs: 0,
    lapStartMs: 0,
    lastTick: 0,
    laps: [],
    warned: false,
    alarmed: false,
    handle: null,

    init: function () {
      injectNeoBrutalistStudioStyles();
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
        soundBtn.setAttribute("data-no-frog", "1");
        soundBtn.textContent = SoundFX.enabled ? "음향 ON" : "음향 OFF";
        soundBtn.addEventListener("click", function () {
          SoundFX.enabled = !SoundFX.enabled;
          soundBtn.textContent = SoundFX.enabled ? "음향 ON" : "음향 OFF";
        });
      }
      var themeBtn = document.getElementById("btn-toggle-theme");
      if (themeBtn) {
        themeBtn.setAttribute("data-no-frog", "1");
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
      var limit = selfStageLimit(this.stage);
      var txt = this.clockText(sec, limit);
      var lapSec = Math.max(0, sec - Math.floor(this.lapStartMs / 1000));
      var lapTxt = fmt(lapSec);
      var isWarn = this.clockMode === "timer" && sec >= limit - 60 && sec < limit;
      var isOver = this.clockMode === "timer" && sec >= limit;

      var hud = document.getElementById("hud-timer");
      if (hud) {
        hud.setAttribute("data-no-frog", "1");
        hud.textContent = (this.clockMode === "stopwatch" ? "SW " : "TMR ") + txt;
        hud.classList.toggle("is-warn", isWarn);
        hud.classList.toggle("is-over", isOver);
      }

      var mainEl = document.getElementById("iv-clock-main");
      if (mainEl) {
        mainEl.setAttribute("data-no-frog", "1");
        mainEl.textContent = txt;
        mainEl.classList.toggle("is-warn", isWarn);
        mainEl.classList.toggle("is-over", isOver);
      }

      var lapEl = document.getElementById("iv-clock-lap");
      if (lapEl) {
        lapEl.setAttribute("data-no-frog", "1");
        lapEl.textContent = lapTxt;
      }

      if (this.stage === "interview") {
        SceneCore.updateInterviewBoard({
          main: txt,
          lap: lapTxt,
          label: "LAP " + (this.laps.length + 1),
          warn: isWarn,
          over: isOver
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
          '<div class="iv-waiting-panel nb-panel">',
          '  <div class="iv-seg-group">',
          '    <button type="button" class="iv-seg-btn ' + (this.clockMode === "timer" ? "is-active" : "") + '" data-mode="timer">타이머 10:00</button>',
          '    <button type="button" class="iv-seg-btn ' + (this.clockMode === "stopwatch" ? "is-active" : "") + '" data-mode="stopwatch">스톱워치</button>',
          '  </div>',
          '  <div class="iv-elec-shell"><div id="iv-clock-main" class="iv-digits iv-digits-lg" data-no-frog="1">' + this.clockText(Math.floor(this.elapsedMs / 1000), CONCEPTION_SEC) + '</div></div>',
          '  <div class="iv-action-row">',
          '    <button type="button" class="btn btn-primary" id="btn-toggle">' + (this.running ? "정지" : "시작/재개") + '</button>',
          '    <button type="button" class="btn" id="btn-lap">랩 기록</button>',
          '    <button type="button" class="btn" id="btn-reset">초기화</button>',
          '    <button type="button" class="iv-next-btn" id="btn-enter-iv">면접관 시선 룸</button>',
          '  </div>',
          this.laps.length
            ? '<div class="iv-lap-mini">' +
              this.laps.map(function (l) { return '<div class="iv-lap-mini-row"><span>' + esc(l.label) + '</span><span>' + fmt(l.durSec) + ' (누적 ' + fmt(l.endSec) + ')</span></div>'; }).join("") +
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
          '    <div class="iv-top-actions">',
          '      <button type="button" class="btn btn-sm" id="btn-back-conc">구상실</button>',
          '      <button type="button" class="btn btn-sm btn-danger" id="btn-finish">종료·기록</button>',
          '    </div>',
          '  </div>',
          '  <div class="iv-elec-shell iv-elec-interview">',
          '    <div class="iv-dual-clocks">',
          '      <div class="iv-clock-block"><div class="iv-clock-block-label">전체</div><div id="iv-clock-main" class="iv-digits iv-clock-main" data-no-frog="1">10:00</div></div>',
          '      <div class="iv-clock-block"><div class="iv-clock-block-label">현재 랩 (L)</div><div id="iv-clock-lap" class="iv-digits iv-clock-lap" data-no-frog="1">00:00</div></div>',
          '    </div>',
          '    <div class="iv-dock-actions">',
          '      <button type="button" class="btn btn-sm" id="btn-toggle">' + (this.running ? "정지" : "시작/재개") + '</button>',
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
          '<div class="report-modal nb-panel">',
          '  <div class="report-head">',
          '    <h2>랩 기록 · 합계 ' + fmt(totalSec) + '</h2>',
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

  function selfStageLimit(stage) {
    return stage === "conception" ? CONCEPTION_SEC : INTERVIEW_SEC;
  }

  /* ------------------------------------------------------------------------
     4. ChalkboardEngine & TeachingController (주제 없는 타이머 + 칠판)
     ------------------------------------------------------------------------ */
  var ChalkboardEngine = {
    canvas: null,
    ctx: null,
    tool: "pen",
    color: PALETTE.paper,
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
      ctx.strokeStyle = s.kind === "eraser" ? PALETTE.chalkBg : s.color;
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
      ctx.fillStyle = PALETTE.chalkBg;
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
      injectNeoBrutalistStudioStyles();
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
      if (!el) return;
      el.setAttribute("data-no-frog", "1");
      el.textContent = "TMR " + fmt(this.seconds);
      el.classList.toggle("is-warn", this.seconds > 0 && this.seconds <= 60);
      el.classList.toggle("is-over", this.seconds === 0);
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
        '      <button type="button" class="chalk-btn is-danger" id="t-clear">지움</button>',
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
