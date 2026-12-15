/**
 * ============================================================================
 * 페이퍼 컷아웃 공간 시뮬레이션 & Web Audio 효과음 엔진 (scene-core.js)
 * - 1. 심층면접 공간 (대기실 복도 · 구상실 책상 · 면접실 3인 평가위원)
 * - 2. 수업실연 교실 (교탁 · 실시간 CanvasTexture 연동 대형 칠판 · 학생 책상)
 * - 3. 시선 추종(Y-Billboard) 종이 오리기 컷아웃 + 얇은 종이 두께 + 굵은 흰색 직선 테두리
 * - 4. Web Audio API 절차적 효과음 (안내 차임벨, 1분 경고 비프, 문 열림, 분필 탭)
 * ============================================================================
 */

window.InterviewApp = window.InterviewApp || {};

(function (ns) {
  "use strict";

  /* --------------------------------------------------------------------------
     1. Web Audio API 절차적 효과음 모듈
     -------------------------------------------------------------------------- */
  var SoundFX = {
    enabled: true,
    ctx: null,

    ensureContext: function () {
      if (!this.enabled) return null;
      if (!this.ctx) {
        var AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) {
          this.ctx = new AudioCtx();
        }
      }
      if (this.ctx && this.ctx.state === "suspended") {
        this.ctx.resume().catch(function () {});
      }
      return this.ctx;
    },

    playTone: function (freq, duration, type, volume, delay) {
      var ctx = this.ensureContext();
      if (!ctx) return;
      var start = ctx.currentTime + (delay || 0);
      var osc = ctx.createOscillator();
      var gain = ctx.createGain();
      osc.type = type || "sine";
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(volume || 0.12, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + duration + 0.03);
    },

    playChime: function () {
      this.playTone(523.25, 0.45, "sine", 0.12, 0);
      this.playTone(659.25, 0.55, "sine", 0.12, 0.16);
      this.playTone(783.99, 0.75, "sine", 0.1, 0.34);
    },

    playWarning: function () {
      this.playTone(880, 0.18, "triangle", 0.14, 0);
      this.playTone(880, 0.24, "triangle", 0.14, 0.24);
    },

    playDoorOpen: function () {
      this.playTone(190, 0.14, "sine", 0.09, 0);
      this.playTone(260, 0.28, "sine", 0.08, 0.1);
    },

    playChalkTap: function () {
      this.playTone(1450, 0.04, "triangle", 0.04, 0);
    }
  };

  /* --------------------------------------------------------------------------
     2. 페이퍼 컷아웃 텍스처 & 종이 오리기(굵은 흰색 직선 테두리 + 종이 두께) 헬퍼
     -------------------------------------------------------------------------- */
  function createSignTexture(title, subtitle, bgColor, textColor) {
    var canvas = document.createElement("canvas");
    canvas.width = 512;
    canvas.height = 160;
    var ctx = canvas.getContext("2d");

    // 종이 배경
    ctx.fillStyle = bgColor || "#181816";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // 가위로 자른 듯한 굵은 흰색 외곽선
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 14;
    ctx.strokeRect(7, 7, canvas.width - 14, canvas.height - 14);

    // 내부 먹색/포인트 직선 보더
    ctx.strokeStyle = textColor || "#f5f2ea";
    ctx.lineWidth = 3;
    ctx.strokeRect(20, 20, canvas.width - 40, canvas.height - 40);

    ctx.fillStyle = textColor || "#f5f2ea";
    ctx.textAlign = "center";
    ctx.font = "900 34px sans-serif";
    ctx.fillText(title, canvas.width / 2, 74);

    if (subtitle) {
      ctx.font = "700 21px sans-serif";
      ctx.fillStyle = "#e2ddd2";
      ctx.fillText(subtitle, canvas.width / 2, 120);
    }
    var tex = new THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    return tex;
  }

  function createPaperCutoutTexture(drawFn, width, height) {
    var canvas = document.createElement("canvas");
    canvas.width = width || 360;
    canvas.height = height || 480;
    var ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (typeof drawFn === "function") {
      drawFn(ctx, canvas.width, canvas.height);
    }
    var tex = new THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    return tex;
  }

  /**
   * 얇은 종이 두께(depth)를 가진 직선형 종이 컷아웃 메쉬 생성
   * - 앞/뒷면: 컷아웃 캔버스 텍스처
   * - 옆면(종이 단면): 종이색/다크잉크 옆면으로 종잇장 느낌 부여
   */
  function createPaperCutoutMesh(width, height, texture, edgeColor, thickness) {
    var d = thickness || 0.022;
    var edgeMat = new THREE.MeshStandardMaterial({
      color: edgeColor || 0xf7f5ef,
      roughness: 0.85,
      metalness: 0.0
    });
    var faceMat = new THREE.MeshBasicMaterial({
      map: texture,
      transparent: true,
      alphaTest: 0.15,
      side: THREE.DoubleSide
    });

    // BoxGeometry material order: +x, -x, +y, -y, +z, -z
    var materials = [edgeMat, edgeMat, edgeMat, edgeMat, faceMat, faceMat];
    var geo = new THREE.BoxGeometry(width, height, d);
    var mesh = new THREE.Mesh(geo, materials);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }

  function createEvaluatorCutoutTexture(roleLabel, coatHex, accentHex, expression) {
    return createPaperCutoutTexture(function (ctx, w, h) {
      var cx = w / 2;

      // 가위로 직선/각지게 오려낸 듯한 굵은 흰색 종이 외곽선 패스
      function traceCutoutShape(offsetX, offsetY, scale) {
        ctx.save();
        ctx.translate(cx + (offsetX || 0), (offsetY || 0));
        ctx.scale(scale || 1, scale || 1);
        ctx.beginPath();
        // 머리 상단 직선 컷
        ctx.moveTo(-64, 42);
        ctx.lineTo(64, 42);
        ctx.lineTo(74, 118);
        ctx.lineTo(54, 178);
        // 목/어깨 직선 컷아웃
        ctx.lineTo(126, 206);
        ctx.lineTo(138, 438);
        ctx.lineTo(-138, 438);
        ctx.lineTo(-126, 206);
        ctx.lineTo(-54, 178);
        ctx.lineTo(-74, 118);
        ctx.closePath();
        ctx.restore();
      }

      // 1단계: 굵은 흰색 종이 테두리 레이어
      ctx.save();
      traceCutoutShape(0, 0, 1.06);
      ctx.fillStyle = "#ffffff";
      ctx.fill();
      ctx.lineJoin = "miter";
      ctx.lineWidth = 18;
      ctx.strokeStyle = "#ffffff";
      ctx.stroke();
      ctx.restore();

      // 2단계: 얇은 먹색 잉크 외곽선
      ctx.save();
      traceCutoutShape(0, 0, 1.0);
      ctx.lineJoin = "miter";
      ctx.lineWidth = 5;
      ctx.strokeStyle = "#181816";
      ctx.stroke();
      ctx.restore();

      // 3단계: 상체 재킷(종이 컷아웃)
      ctx.fillStyle = coatHex || "#252930";
      ctx.beginPath();
      ctx.moveTo(-50, 178);
      ctx.lineTo(50, 178);
      ctx.lineTo(120, 206);
      ctx.lineTo(130, 432);
      ctx.lineTo(-130, 432);
      ctx.lineTo(-120, 206);
      ctx.closePath();
      ctx.fill();

      // 셔츠 & 딥 오렌지 포인트 타이/라펠
      ctx.fillStyle = "#f7f5ef";
      ctx.beginPath();
      ctx.moveTo(-24, 180);
      ctx.lineTo(24, 180);
      ctx.lineTo(0, 295);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = accentHex || "#d95d1e";
      ctx.fillRect(-6, 210, 12, 95);

      // 머리 피부 종이
      ctx.fillStyle = "#f2c9a8";
      ctx.beginPath();
      ctx.moveTo(-58, 52);
      ctx.lineTo(58, 52);
      ctx.lineTo(66, 116);
      ctx.lineTo(46, 172);
      ctx.lineTo(-46, 172);
      ctx.lineTo(-66, 116);
      ctx.closePath();
      ctx.fill();

      // 헤어 (직선/각진 스터디 컷)
      ctx.fillStyle = "#1c1c1a";
      ctx.beginPath();
      ctx.moveTo(-62, 46);
      ctx.lineTo(62, 46);
      ctx.lineTo(68, 86);
      ctx.lineTo(44, 74);
      ctx.lineTo(-44, 74);
      ctx.lineTo(-68, 86);
      ctx.closePath();
      ctx.fill();

      // 눈썹 & 표정
      ctx.strokeStyle = "#181816";
      ctx.lineWidth = expression === "strict" ? 6 : 4;
      ctx.beginPath();
      ctx.moveTo(-42, 102);
      ctx.lineTo(-14, expression === "strict" ? 108 : 100);
      ctx.moveTo(14, expression === "strict" ? 108 : 100);
      ctx.lineTo(42, 102);
      ctx.stroke();

      // 눈 (흰자 + 눈동자)
      [-28, 28].forEach(function (ex) {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(ex - 11, 110, 22, 16);
        ctx.strokeStyle = "#181816";
        ctx.lineWidth = 2.5;
        ctx.strokeRect(ex - 11, 110, 22, 16);

        ctx.fillStyle = "#141413";
        ctx.fillRect(ex - 5, 114, 10, 10);
      });

      // 입
      ctx.strokeStyle = "#181816";
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      if (expression === "strict") {
        ctx.moveTo(-14, 148);
        ctx.lineTo(14, 148);
      } else {
        ctx.moveTo(-14, 146);
        ctx.lineTo(0, 152);
        ctx.lineTo(14, 146);
      }
      ctx.stroke();

      // 하단 역할 라벨 태그
      ctx.fillStyle = "#181816";
      ctx.fillRect(cx - 124, 376, 248, 44);
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 3;
      ctx.strokeRect(cx - 124, 376, 248, 44);
      ctx.fillStyle = "#f7f5ef";
      ctx.font = "800 18px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(roleLabel || "평가위원", cx, 404);
    }, 360, 460);
  }

  /* --------------------------------------------------------------------------
     3. SceneCore 페이퍼 컷아웃 시뮬레이션 엔진
     -------------------------------------------------------------------------- */
  var SceneCore = {
    mode: "interview", // "interview" | "teaching"
    scene: null,
    camera: null,
    renderer: null,
    clock: null,
    isDark: false,
    groups: {},
    billboards: [],
    evaluators: [],
    evaluatorStyle: "balanced", // "balanced" | "strict" | "notetaker"
    targetCamPos: null,
    targetLookAt: null,
    currentLookAt: null,
    doorMesh: null,
    doorAngle: 0,
    doorTargetAngle: 0,
    chalkTexture: null,
    chalkMesh: null,
    ambientLight: null,
    dirLight: null,
    cueCallback: null,
    lastCueTime: 0,

    init: function (canvasEl, options) {
      options = options || {};
      this.mode = options.mode || "interview";
      this.cueCallback = options.onEvaluatorCue || null;
      this.billboards = [];
      this.evaluators = [];

      if (typeof window.THREE === "undefined") {
        console.warn("Three.js가 로드되지 않아 캔버스 초기화를 건너뜁니다.");
        return false;
      }

      this.scene = new THREE.Scene();
      this.scene.background = new THREE.Color(0xf4f1ea);
      this.scene.fog = new THREE.Fog(0xf4f1ea, 18, 46);

      var w = canvasEl.clientWidth || window.innerWidth;
      var h = canvasEl.clientHeight || window.innerHeight;
      this.camera = new THREE.PerspectiveCamera(46, w / h, 0.1, 100);
      this.camera.position.set(0, 1.65, 5.2);

      this.renderer = new THREE.WebGLRenderer({
        canvas: canvasEl,
        antialias: true,
        powerPreference: "high-performance"
      });
      this.renderer.setSize(w, h);
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

      this.clock = new THREE.Clock();
      this.currentLookAt = new THREE.Vector3(0, 1.35, 0);
      this.targetCamPos = this.camera.position.clone();
      this.targetLookAt = this.currentLookAt.clone();

      this.setupLights();

      if (this.mode === "interview") {
        this.buildWaitingRoom();
        this.buildConceptionRoom();
        this.buildInterviewRoom();
        this.setStage("waiting");
      } else {
        this.buildTeachingClassroom();
        this.setCameraPreset("classroom_wide");
      }

      var self = this;
      window.addEventListener("resize", function () {
        self.onResize(canvasEl);
      });

      this.animate();
      return true;
    },

    registerBillboard: function (obj, axis) {
      if (!obj) return;
      this.billboards.push({
        obj: obj,
        axis: axis || "y"
      });
    },

    setupLights: function () {
      this.ambientLight = new THREE.AmbientLight(0xffffff, 0.82);
      this.scene.add(this.ambientLight);

      this.dirLight = new THREE.DirectionalLight(0xfffdf8, 0.68);
      this.dirLight.position.set(4.5, 8.5, 5.5);
      this.dirLight.castShadow = true;
      this.dirLight.shadow.mapSize.width = 1024;
      this.dirLight.shadow.mapSize.height = 1024;
      this.scene.add(this.dirLight);
    },

    setDarkMode: function (isDark) {
      this.isDark = !!isDark;
      if (!this.scene) return;
      if (this.isDark) {
        this.scene.background = new THREE.Color(0x16171a);
        this.scene.fog = new THREE.Fog(0x16171a, 18, 46);
        if (this.ambientLight) this.ambientLight.intensity = 0.56;
        if (this.dirLight) this.dirLight.intensity = 0.58;
      } else {
        this.scene.background = new THREE.Color(0xf4f1ea);
        this.scene.fog = new THREE.Fog(0xf4f1ea, 18, 46);
        if (this.ambientLight) this.ambientLight.intensity = 0.82;
        if (this.dirLight) this.dirLight.intensity = 0.68;
      }
    },

    onResize: function (canvasEl) {
      if (!this.renderer || !this.camera) return;
      var w = canvasEl.clientWidth || window.innerWidth;
      var h = canvasEl.clientHeight || window.innerHeight;
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
    },

    /* ------------------------------------------------------------------------
       심층면접 페이퍼 컷아웃 공간 구축 (대기실 · 구상실 · 면접실)
       ------------------------------------------------------------------------ */
    buildWaitingRoom: function () {
      var g = new THREE.Group();
      this.groups.waiting = g;
      this.scene.add(g);

      // 스터디 창 테마: 아이보리 종이 바닥 & 백월
      var floor = new THREE.Mesh(
        new THREE.PlaneGeometry(14, 16),
        new THREE.MeshStandardMaterial({ color: 0xe9e4d8, roughness: 0.9 })
      );
      floor.rotation.x = -Math.PI / 2;
      floor.receiveShadow = true;
      g.add(floor);

      var backWall = new THREE.Mesh(
        new THREE.BoxGeometry(12, 4.2, 0.14),
        new THREE.MeshStandardMaterial({ color: 0xf7f5ef, roughness: 0.9 })
      );
      backWall.position.set(0, 2.1, -3.5);
      g.add(backWall);

      // 굵은 흰색 직선 문틀 & 종이장 회전 도어
      var whiteFrameMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7 });
      var frameTop = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.14, 0.12), whiteFrameMat);
      frameTop.position.set(0, 2.32, -3.36);
      g.add(frameTop);

      var doorPivot = new THREE.Group();
      doorPivot.position.set(-0.68, 0, -3.36);
      var doorTex = createSignTexture(
        "입실 대기 · 노크 후 입장",
        "심층면접실 제1문",
        "#f7f5ef",
        "#181816"
      );
      var doorPanel = createPaperCutoutMesh(1.36, 2.25, doorTex, 0xffffff, 0.03);
      doorPanel.position.set(0.68, 1.125, 0);
      doorPivot.add(doorPanel);
      g.add(doorPivot);
      this.doorMesh = doorPivot;

      // 상단 안내 표지판 (딥 오렌지 포인트 + 굵은 흰색 테두리)
      var signTex = createSignTexture(
        "사서교사 심층면접 · 대기실",
        "2026 임용 2차 대비 스터디 스테이션",
        "#d95d1e",
        "#ffffff"
      );
      var signMesh = createPaperCutoutMesh(2.6, 0.76, signTex, 0xffffff, 0.025);
      signMesh.position.set(0, 2.98, -3.34);
      g.add(signMesh);

      // 대기 의자 컷아웃 2개 (시선 추종)
      var benchTex = createSignTexture("대기석", "STUDY SEAT", "#232320", "#f7f5ef");
      [-2.35, 2.35].forEach(function (xPos) {
        var bench = createPaperCutoutMesh(1.45, 0.56, benchTex, 0xffffff, 0.024);
        bench.position.set(xPos, 0.28, -1.8);
        g.add(bench);
        SceneCore.registerBillboard(bench, "y");
      });
    },

    buildConceptionRoom: function () {
      var g = new THREE.Group();
      this.groups.conception = g;
      this.scene.add(g);

      var floor = new THREE.Mesh(
        new THREE.PlaneGeometry(12, 12),
        new THREE.MeshStandardMaterial({ color: 0xe4dfd3, roughness: 0.9 })
      );
      floor.rotation.x = -Math.PI / 2;
      g.add(floor);

      var wall = new THREE.Mesh(
        new THREE.BoxGeometry(10, 4, 0.14),
        new THREE.MeshStandardMaterial({ color: 0xf7f5ef, roughness: 0.9 })
      );
      wall.position.set(0, 2, -2.6);
      g.add(wall);

      // 구상실 책상 (굵은 흰색 직선 테두리 종이 판넬)
      var deskTex = createSignTexture(
        "구상지 작성 · 구조화 메모",
        "도입 · 근거(법/시책) · 실행 · 환류",
        "#f7f5ef",
        "#181816"
      );
      var deskTop = createPaperCutoutMesh(2.3, 0.82, deskTex, 0xffffff, 0.028);
      deskTop.position.set(0, 0.41, -0.55);
      g.add(deskTop);

      // 문제지 & 구상 메모지 종이 컷아웃
      var qTex = createSignTexture("문항지", "즉답/구상 문항", "#ffffff", "#d95d1e");
      var qPaper = createPaperCutoutMesh(0.46, 0.58, qTex, 0xffffff, 0.016);
      qPaper.position.set(-0.34, 1.02, -0.45);
      qPaper.rotation.x = -0.35;
      g.add(qPaper);

      var mTex = createSignTexture("구상 메모", "키워드 3줄 정리", "#ffffff", "#181816");
      var mPaper = createPaperCutoutMesh(0.46, 0.58, mTex, 0xffffff, 0.016);
      mPaper.position.set(0.34, 1.02, -0.45);
      mPaper.rotation.x = -0.35;
      g.add(mPaper);
    },

    createEvaluatorCutout: function (xPos, roleLabel, coatHex, accentHex, expression) {
      var group = new THREE.Group();
      group.position.set(xPos, 0, -1.95);

      // 시선(카메라)에 따라 회전하는 종이 컷아웃 루트
      var billboardPivot = new THREE.Group();
      billboardPivot.position.set(0, 0.92, 0);

      var bodyTex = createEvaluatorCutoutTexture(roleLabel, coatHex, accentHex, expression);
      var bodyMesh = createPaperCutoutMesh(0.86, 1.12, bodyTex, 0xffffff, 0.022);
      bodyMesh.position.set(0, 0.14, 0);
      billboardPivot.add(bodyMesh);

      group.add(billboardPivot);
      this.registerBillboard(billboardPivot, "y");

      // 책상 앞 명패 컷아웃
      var plateTex = createSignTexture(roleLabel, "평가위원", "#181816", "#f7f5ef");
      var plate = createPaperCutoutMesh(0.62, 0.18, plateTex, 0xffffff, 0.018);
      plate.position.set(0, 0.84, 0.58);
      plate.rotation.x = -0.22;
      group.add(plate);

      return {
        root: group,
        billboardPivot: billboardPivot,
        bodyMesh: bodyMesh,
        roleLabel: roleLabel,
        nodPhase: Math.random() * Math.PI * 2
      };
    },

    buildInterviewRoom: function () {
      var g = new THREE.Group();
      this.groups.interview = g;
      this.scene.add(g);

      var floor = new THREE.Mesh(
        new THREE.PlaneGeometry(16, 16),
        new THREE.MeshStandardMaterial({ color: 0xe6e1d5, roughness: 0.9 })
      );
      floor.rotation.x = -Math.PI / 2;
      g.add(floor);

      var backWall = new THREE.Mesh(
        new THREE.BoxGeometry(12, 4.2, 0.14),
        new THREE.MeshStandardMaterial({ color: 0xf7f5ef, roughness: 0.9 })
      );
      backWall.position.set(0, 2.1, -3.4);
      g.add(backWall);

      var boardSign = createSignTexture(
        "사서교사 심층면접 평가실",
        "두괄식 답변 · 학교도서관 정책 · 교육과정 연계",
        "#181816",
        "#f7f5ef"
      );
      var banner = createPaperCutoutMesh(3.8, 0.76, boardSign, 0xffffff, 0.025);
      banner.position.set(0, 2.48, -3.25);
      g.add(banner);

      // 평가위원 테이블 (굵은 흰색 테두리 종이 판넬)
      var tableTex = createSignTexture("평가위원석", "심층면접 채점 및 질의", "#232320", "#ffffff");
      var evalTable = createPaperCutoutMesh(4.9, 0.78, tableTex, 0xffffff, 0.028);
      evalTable.position.set(0, 0.39, -1.35);
      g.add(evalTable);

      // 3인 페이퍼 컷아웃 평가위원
      var expr = this.evaluatorStyle === "strict" ? "strict" : "balanced";
      this.evaluators = [
        this.createEvaluatorCutout(-1.55, "위원 1 · 정책/교육관", "#23262d", "#d95d1e", expr),
        this.createEvaluatorCutout(0, "위원 2 · 직무/실행력", "#181816", "#d95d1e", expr),
        this.createEvaluatorCutout(1.55, "위원 3 · 책무성/공동체", "#2d2a26", "#d95d1e", expr)
      ];
      var self = this;
      this.evaluators.forEach(function (ev) {
        g.add(ev.root);
      });

      // 응시자 책상 컷아웃
      var candTex = createSignTexture("응시자석", "답변 발표 · 시선 유지", "#d95d1e", "#ffffff");
      var candDesk = createPaperCutoutMesh(1.45, 0.74, candTex, 0xffffff, 0.024);
      candDesk.position.set(0, 0.37, 1.35);
      g.add(candDesk);
    },

    /* ------------------------------------------------------------------------
       수업실연 페이퍼 컷아웃 교실 구축 (칠판 CanvasTexture 실시간 동기화)
       ------------------------------------------------------------------------ */
    buildTeachingClassroom: function () {
      var g = new THREE.Group();
      this.groups.teaching = g;
      this.scene.add(g);

      var floor = new THREE.Mesh(
        new THREE.PlaneGeometry(14, 16),
        new THREE.MeshStandardMaterial({ color: 0xe7e2d6, roughness: 0.9 })
      );
      floor.rotation.x = -Math.PI / 2;
      g.add(floor);

      var frontWall = new THREE.Mesh(
        new THREE.BoxGeometry(11, 4.2, 0.14),
        new THREE.MeshStandardMaterial({ color: 0xf7f5ef, roughness: 0.9 })
      );
      frontWall.position.set(0, 2.1, -3.6);
      g.add(frontWall);

      // 굵은 흰색 직선 칠판 프레임
      var boardFrame = new THREE.Mesh(
        new THREE.BoxGeometry(4.92, 1.76, 0.04),
        new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.75 })
      );
      boardFrame.position.set(0, 1.65, -3.45);
      g.add(boardFrame);

      // 실시간 2D 칠판 캔버스와 동기화되는 칠판 표면
      var initCanvas = document.createElement("canvas");
      initCanvas.width = 1024;
      initCanvas.height = 512;
      var ctx = initCanvas.getContext("2d");
      ctx.fillStyle = "#182b23";
      ctx.fillRect(0, 0, 1024, 512);
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 10;
      ctx.strokeRect(12, 12, 1000, 488);
      ctx.fillStyle = "#f7f5ef";
      ctx.font = "900 34px sans-serif";
      ctx.fillText("2026 사서교사 수업실연 칠판", 60, 92);

      this.chalkTexture = new THREE.CanvasTexture(initCanvas);
      this.chalkMesh = createPaperCutoutMesh(4.64, 1.52, this.chalkTexture, 0xffffff, 0.022);
      this.chalkMesh.position.set(0, 1.65, -3.41);
      g.add(this.chalkMesh);

      // 교탁 종이 컷아웃
      var podiumTex = createSignTexture("교탁", "발문 · 판서 · 피드백", "#d95d1e", "#ffffff");
      var podium = createPaperCutoutMesh(1.02, 0.98, podiumTex, 0xffffff, 0.024);
      podium.position.set(-1.65, 0.49, -2.35);
      g.add(podium);
      this.registerBillboard(podium, "y");

      // 학생 책상 컷아웃 3열 x 2행 (시선 추종)
      var sTex = createSignTexture("학생석", "탐구 활동", "#f7f5ef", "#181816");
      [-1.8, 0, 1.8].forEach(function (xCol) {
        [0.2, 1.8].forEach(function (zRow) {
          var sDesk = createPaperCutoutMesh(0.96, 0.68, sTex, 0xffffff, 0.02);
          sDesk.position.set(xCol, 0.34, zRow);
          g.add(sDesk);
          SceneCore.registerBillboard(sDesk, "y");
        });
      });
    },

    updateChalkboardTexture: function (sourceCanvas) {
      if (!this.chalkMesh || !sourceCanvas) return;
      if (!this.chalkTexture || this.chalkTexture.image !== sourceCanvas) {
        this.chalkTexture = new THREE.CanvasTexture(sourceCanvas);
        this.chalkMesh.material[4].map = this.chalkTexture;
        this.chalkMesh.material[4].needsUpdate = true;
        this.chalkMesh.material[5].map = this.chalkTexture;
        this.chalkMesh.material[5].needsUpdate = true;
      }
      this.chalkTexture.needsUpdate = true;
    },

    /* ------------------------------------------------------------------------
       단계 전환 및 카메라 프리셋 제어
       ------------------------------------------------------------------------ */
    setStage: function (stageName) {
      if (this.mode !== "interview") return;
      Object.keys(this.groups).forEach(function (k) {
        if (this.groups[k]) this.groups[k].visible = (k === stageName);
      }, this);

      if (stageName === "waiting") {
        this.doorTargetAngle = 0;
        this.targetCamPos.set(0, 1.55, 2.2);
        this.targetLookAt.set(0, 1.55, -3.3);
      } else if (stageName === "conception") {
        this.targetCamPos.set(0, 1.52, 0.55);
        this.targetLookAt.set(0, 0.82, -0.45);
      } else if (stageName === "interview") {
        this.setCameraPreset("front");
      }
    },

    triggerDoorOpen: function () {
      this.doorTargetAngle = -1.25;
      SoundFX.playDoorOpen();
    },

    setEvaluatorStyle: function (style) {
      this.evaluatorStyle = style || "balanced";
    },

    setCameraPreset: function (preset) {
      if (!this.targetCamPos || !this.targetLookAt) return;
      switch (preset) {
        case "front":
          this.targetCamPos.set(0, 1.48, 2.15);
          this.targetLookAt.set(0, 1.28, -1.6);
          break;
        case "left":
          this.targetCamPos.set(-0.85, 1.48, 1.85);
          this.targetLookAt.set(-1.45, 1.32, -1.8);
          break;
        case "right":
          this.targetCamPos.set(0.85, 1.48, 1.85);
          this.targetLookAt.set(1.45, 1.32, -1.8);
          break;
        case "desk":
          this.targetCamPos.set(0, 1.36, 1.75);
          this.targetLookAt.set(0, 0.72, 1.25);
          break;
        case "board_full":
          this.targetCamPos.set(0, 1.65, -0.35);
          this.targetLookAt.set(0, 1.65, -3.4);
          break;
        case "classroom_wide":
          this.targetCamPos.set(0, 1.75, 2.85);
          this.targetLookAt.set(0, 1.45, -3.2);
          break;
        case "students_view":
          this.targetCamPos.set(1.5, 1.55, 2.4);
          this.targetLookAt.set(-0.3, 1.35, -2.8);
          break;
      }
    },

    /* ------------------------------------------------------------------------
       렌더링 루프 & 시선 추종(Y-Billboard) + 평가위원 종이 컷아웃 모션
       ------------------------------------------------------------------------ */
    animate: function () {
      var self = this;
      function loop() {
        window.requestAnimationFrame(loop);
        if (!self.renderer || !self.scene || !self.camera) return;

        var dt = self.clock.getDelta();
        var elapsed = self.clock.getElapsedTime();

        // 카메라 부드러운 이동
        if (self.targetCamPos && self.targetLookAt && self.currentLookAt) {
          self.camera.position.lerp(self.targetCamPos, Math.min(1, dt * 4.2));
          self.currentLookAt.lerp(self.targetLookAt, Math.min(1, dt * 4.8));
          self.camera.lookAt(self.currentLookAt);
        }

        // 플레이어(카메라) 시선에 따라 Y축 회전하여 종잇장 옆면도 드러나는 페이퍼 마리오 방식 빌보드
        for (var i = 0; i < self.billboards.length; i++) {
          var b = self.billboards[i];
          if (!b.obj || !b.obj.parent) continue;
          var worldPos = new THREE.Vector3();
          b.obj.getWorldPosition(worldPos);
          var dx = self.camera.position.x - worldPos.x;
          var dz = self.camera.position.z - worldPos.z;
          var yaw = Math.atan2(dx, dz);
          b.obj.rotation.y = yaw;
        }

        // 대기실 문 열림 애니메이션
        if (self.doorMesh) {
          self.doorAngle += (self.doorTargetAngle - self.doorAngle) * Math.min(1, dt * 4);
          self.doorMesh.rotation.y = self.doorAngle;
        }

        // 면접실 평가위원 컷아웃 끄덕임·기울기·메모 동작
        if (self.mode === "interview" && self.groups.interview && self.groups.interview.visible) {
          self.evaluators.forEach(function (ev, idx) {
            var nodSpeed = self.evaluatorStyle === "strict" ? 1.15 : 2.1;
            var nodAmp = self.evaluatorStyle === "strict" ? 0.025 : 0.055;
            var noteTilt = self.evaluatorStyle === "notetaker" && idx === 2 ? -0.14 : 0;

            ev.bodyMesh.rotation.z =
              noteTilt + Math.sin(elapsed * nodSpeed + ev.nodPhase) * nodAmp;
            ev.bodyMesh.position.y =
              0.14 + Math.abs(Math.sin(elapsed * nodSpeed + ev.nodPhase)) * 0.02;
          });

          // 주기적 현장 행동 큐 알림 (8.5초 간격)
          if (typeof self.cueCallback === "function" && elapsed - self.lastCueTime > 8.5) {
            self.lastCueTime = elapsed;
            var cuesByStyle = {
              balanced: [
                "위원 2(가운데)가 고개를 끄덕이며 답변의 핵심 근거를 경청하고 있습니다.",
                "위원 1(왼쪽)이 2026 부산 시책 연계 대목에서 평가표에 메모를 기록합니다.",
                "위원 3(오른쪽)이 응시자와 눈을 맞추며 다음 즉답 질문을 준비하고 있습니다."
              ],
              strict: [
                "위원 2(가운데)가 진지한 표정으로 실행 구체성과 법적 근거를 확인하고 있습니다.",
                "위원 1(왼쪽)이 시계를 확인하며 시간 배분과 두괄식 구성을 주시하고 있습니다.",
                "위원 3(오른쪽)이 날카로운 시선으로 현장 적용 가능성을 점검하고 있습니다."
              ],
              notetaker: [
                "세 명의 평가위원이 고개를 숙여 답변의 구조와 키워드를 빠르게 받아 적고 있습니다.",
                "위원 2가 체크리스트 항목에 표시를 한 뒤 다시 정면을 응시합니다.",
                "위원 1과 위원 3이 평가 루브릭 기준표를 대조하며 경청하고 있습니다."
              ]
            };
            var pool = cuesByStyle[self.evaluatorStyle] || cuesByStyle.balanced;
            var msg = pool[Math.floor(Math.random() * pool.length)];
            self.cueCallback(msg);
          }
        }

        self.renderer.render(self.scene, self.camera);
      }
      loop();
    }
  };

  ns.SoundFX = SoundFX;
  ns.SceneCore = SceneCore;
})(window.InterviewApp);
