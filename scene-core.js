/**
 * ============================================================================
 * Three.js r128 3D 공간 시뮬레이션 & Web Audio 효과음 엔진 (scene-core.js)
 * - 1. 심층면접 3D 공간 (대기실 복도 · 구상실 책상 · 면접실 3인 평가위원)
 * - 2. 수업실연 3D 교실 (교탁 · 실시간 CanvasTexture 연동 대형 칠판 · 학생 책상)
 * - 3. 카메라 프리셋 보간(Lerp) & 평가위원 시선·표정·고개 끄덕임·메모 애니메이션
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
     2. 텍스처 헬퍼 (간판 · 칠판 · 명패)
     -------------------------------------------------------------------------- */
  function createSignTexture(title, subtitle, bgColor, textColor) {
    var canvas = document.createElement("canvas");
    canvas.width = 512;
    canvas.height = 160;
    var ctx = canvas.getContext("2d");
    ctx.fillStyle = bgColor || "#16241d";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = textColor || "#f4f4ef";
    ctx.lineWidth = 6;
    ctx.strokeRect(8, 8, canvas.width - 16, canvas.height - 16);

    ctx.fillStyle = textColor || "#f4f4ef";
    ctx.textAlign = "center";
    ctx.font = "bold 36px sans-serif";
    ctx.fillText(title, canvas.width / 2, 74);

    if (subtitle) {
      ctx.font = "22px sans-serif";
      ctx.fillStyle = "#cbd5e1";
      ctx.fillText(subtitle, canvas.width / 2, 122);
    }
    var tex = new THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    return tex;
  }

  /* --------------------------------------------------------------------------
     3. SceneCore 3D 엔진
     -------------------------------------------------------------------------- */
  var SceneCore = {
    mode: "interview", // "interview" | "teaching"
    scene: null,
    camera: null,
    renderer: null,
    clock: null,
    isDark: false,
    groups: {},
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

      if (typeof window.THREE === "undefined") {
        console.warn("Three.js가 로드되지 않아 3D 캔버스 초기화를 건너뜁니다.");
        return false;
      }

      this.scene = new THREE.Scene();
      this.scene.background = new THREE.Color(0xe6e7e2);
      this.scene.fog = new THREE.Fog(0xe6e7e2, 16, 42);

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

    setupLights: function () {
      this.ambientLight = new THREE.AmbientLight(0xffffff, 0.72);
      this.scene.add(this.ambientLight);

      this.dirLight = new THREE.DirectionalLight(0xfffdf8, 0.78);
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
        this.scene.background = new THREE.Color(0x14171c);
        this.scene.fog = new THREE.Fog(0x14171c, 16, 42);
        if (this.ambientLight) this.ambientLight.intensity = 0.48;
        if (this.dirLight) this.dirLight.intensity = 0.62;
      } else {
        this.scene.background = new THREE.Color(0xe6e7e2);
        this.scene.fog = new THREE.Fog(0xe6e7e2, 16, 42);
        if (this.ambientLight) this.ambientLight.intensity = 0.74;
        if (this.dirLight) this.dirLight.intensity = 0.8;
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
       심층면접 3D 공간 구축 (대기실 · 구상실 · 면접실)
       ------------------------------------------------------------------------ */
    buildWaitingRoom: function () {
      var g = new THREE.Group();
      this.groups.waiting = g;
      this.scene.add(g);

      // 바닥 & 벽
      var floor = new THREE.Mesh(
        new THREE.PlaneGeometry(14, 16),
        new THREE.MeshStandardMaterial({ color: 0xd4d4ce, roughness: 0.85 })
      );
      floor.rotation.x = -Math.PI / 2;
      floor.receiveShadow = true;
      g.add(floor);

      var backWall = new THREE.Mesh(
        new THREE.BoxGeometry(12, 4.2, 0.3),
        new THREE.MeshStandardMaterial({ color: 0xf1f1ec, roughness: 0.9 })
      );
      backWall.position.set(0, 2.1, -3.5);
      g.add(backWall);

      // 문틀 & 회전 도어
      var frameMat = new THREE.MeshStandardMaterial({ color: 0x2b2d30, roughness: 0.5 });
      var frameTop = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.14, 0.38), frameMat);
      frameTop.position.set(0, 2.32, -3.32);
      g.add(frameTop);

      var doorPivot = new THREE.Group();
      doorPivot.position.set(-0.68, 0, -3.32);
      var doorPanel = new THREE.Mesh(
        new THREE.BoxGeometry(1.36, 2.25, 0.08),
        new THREE.MeshStandardMaterial({ color: 0x6b4f3a, roughness: 0.6 })
      );
      doorPanel.position.set(0.68, 1.125, 0);
      doorPivot.add(doorPanel);
      g.add(doorPivot);
      this.doorMesh = doorPivot;

      // 상단 안내 표지판
      var signTex = createSignTexture(
        "제1면접실 · 사서교사 심층면접",
        "2026 부산광역시교육청 중등임용 2차 시험장",
        "#14191f",
        "#ffffff"
      );
      var signMesh = new THREE.Mesh(
        new THREE.BoxGeometry(2.5, 0.72, 0.1),
        new THREE.MeshBasicMaterial({ map: signTex })
      );
      signMesh.position.set(0, 2.95, -3.3);
      g.add(signMesh);

      // 대기 의자 2개
      var benchMat = new THREE.MeshStandardMaterial({ color: 0x3b424c, roughness: 0.6 });
      [-2.4, 2.4].forEach(function (xPos) {
        var bench = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.45, 0.55), benchMat);
        bench.position.set(xPos, 0.225, -1.8);
        g.add(bench);
      });
    },

    buildConceptionRoom: function () {
      var g = new THREE.Group();
      this.groups.conception = g;
      this.scene.add(g);

      var floor = new THREE.Mesh(
        new THREE.PlaneGeometry(12, 12),
        new THREE.MeshStandardMaterial({ color: 0xc9c6be, roughness: 0.85 })
      );
      floor.rotation.x = -Math.PI / 2;
      g.add(floor);

      var wall = new THREE.Mesh(
        new THREE.BoxGeometry(10, 4, 0.25),
        new THREE.MeshStandardMaterial({ color: 0xeeede8, roughness: 0.9 })
      );
      wall.position.set(0, 2, -2.6);
      g.add(wall);

      // 구상실 책상
      var deskTop = new THREE.Mesh(
        new THREE.BoxGeometry(2.2, 0.08, 1.15),
        new THREE.MeshStandardMaterial({ color: 0x8b6747, roughness: 0.55 })
      );
      deskTop.position.set(0, 0.76, -0.5);
      g.add(deskTop);

      // 문제지 & 메모지 (책상 위)
      var paperMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 });
      var qPaper = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.008, 0.56), paperMat);
      qPaper.position.set(-0.28, 0.806, -0.45);
      qPaper.rotation.y = 0.05;
      g.add(qPaper);

      var mPaper = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.008, 0.56), paperMat);
      mPaper.position.set(0.28, 0.806, -0.45);
      mPaper.rotation.y = -0.04;
      g.add(mPaper);

      // 스탠드 조명
      var lampBase = new THREE.Mesh(
        new THREE.CylinderGeometry(0.12, 0.14, 0.04, 16),
        new THREE.MeshStandardMaterial({ color: 0x222222 })
      );
      lampBase.position.set(-0.78, 0.82, -0.78);
      g.add(lampBase);

      var lampStem = new THREE.Mesh(
        new THREE.CylinderGeometry(0.02, 0.02, 0.45, 10),
        new THREE.MeshStandardMaterial({ color: 0x333333 })
      );
      lampStem.position.set(-0.78, 1.04, -0.78);
      g.add(lampStem);

      var lampHead = new THREE.Mesh(
        new THREE.ConeGeometry(0.14, 0.18, 16),
        new THREE.MeshStandardMaterial({ color: 0x1e293b })
      );
      lampHead.position.set(-0.68, 1.24, -0.72);
      lampHead.rotation.z = -0.45;
      g.add(lampHead);
    },

    createEvaluatorMesh: function (xPos, roleLabel, coatColor) {
      var group = new THREE.Group();
      group.position.set(xPos, 0, -1.95);

      // 의자 등받이
      var chairBack = new THREE.Mesh(
        new THREE.BoxGeometry(0.56, 0.68, 0.08),
        new THREE.MeshStandardMaterial({ color: 0x23272e, roughness: 0.7 })
      );
      chairBack.position.set(0, 0.82, -0.26);
      group.add(chairBack);

      // 상체 (몸통)
      var torso = new THREE.Mesh(
        new THREE.BoxGeometry(0.54, 0.66, 0.28),
        new THREE.MeshStandardMaterial({ color: coatColor, roughness: 0.65 })
      );
      torso.position.set(0, 0.86, 0);
      group.add(torso);

      // 셔츠 V넥 포인트
      var shirt = new THREE.Mesh(
        new THREE.BoxGeometry(0.16, 0.28, 0.29),
        new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.8 })
      );
      shirt.position.set(0, 1.04, 0.01);
      group.add(shirt);

      // 머리 피벗 (시선 및 끄덕임 애니메이션용)
      var headPivot = new THREE.Group();
      headPivot.position.set(0, 1.28, 0);

      var head = new THREE.Mesh(
        new THREE.SphereGeometry(0.165, 20, 20),
        new THREE.MeshStandardMaterial({ color: 0xf1c7a6, roughness: 0.6 })
      );
      head.position.set(0, 0.12, 0);
      headPivot.add(head);

      // 머리카락
      var hair = new THREE.Mesh(
        new THREE.SphereGeometry(0.172, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.55),
        new THREE.MeshStandardMaterial({ color: 0x1e1e22, roughness: 0.8 })
      );
      hair.position.set(0, 0.13, -0.01);
      headPivot.add(hair);

      // 눈 (깜빡임 스케일 제어)
      var eyeMat = new THREE.MeshBasicMaterial({ color: 0x111111 });
      var leftEye = new THREE.Mesh(new THREE.SphereGeometry(0.018, 8, 8), eyeMat);
      leftEye.position.set(-0.055, 0.13, 0.152);
      var rightEye = new THREE.Mesh(new THREE.SphereGeometry(0.018, 8, 8), eyeMat);
      rightEye.position.set(0.055, 0.13, 0.152);
      headPivot.add(leftEye);
      headPivot.add(rightEye);

      group.add(headPivot);

      // 책상 위 평가위원 명패
      var plateTex = createSignTexture(roleLabel, "평가위원", "#18181b", "#f8fafc");
      var plate = new THREE.Mesh(
        new THREE.BoxGeometry(0.56, 0.16, 0.05),
        new THREE.MeshBasicMaterial({ map: plateTex })
      );
      plate.position.set(0, 0.84, 0.62);
      plate.rotation.x = -0.25;
      group.add(plate);

      return {
        root: group,
        torso: torso,
        headPivot: headPivot,
        leftEye: leftEye,
        rightEye: rightEye,
        roleLabel: roleLabel,
        blinkTimer: Math.random() * 3,
        nodPhase: Math.random() * Math.PI * 2
      };
    },

    buildInterviewRoom: function () {
      var g = new THREE.Group();
      this.groups.interview = g;
      this.scene.add(g);

      // 바닥
      var floor = new THREE.Mesh(
        new THREE.PlaneGeometry(16, 16),
        new THREE.MeshStandardMaterial({ color: 0xc8c5bc, roughness: 0.85 })
      );
      floor.rotation.x = -Math.PI / 2;
      g.add(floor);

      // 전면 벽 & 흡음 목재 패널
      var backWall = new THREE.Mesh(
        new THREE.BoxGeometry(12, 4.2, 0.25),
        new THREE.MeshStandardMaterial({ color: 0xecebe6, roughness: 0.9 })
      );
      backWall.position.set(0, 2.1, -3.4);
      g.add(backWall);

      var woodPanel = new THREE.Mesh(
        new THREE.BoxGeometry(6.4, 2.6, 0.08),
        new THREE.MeshStandardMaterial({ color: 0x7c5a3e, roughness: 0.65 })
      );
      woodPanel.position.set(0, 1.65, -3.24);
      g.add(woodPanel);

      var boardSign = createSignTexture(
        "2026 부산광역시교육청 중등교사 임용후보자 선정경쟁시험",
        "사서교사 심층면접 평가실",
        "#1b2838",
        "#ffffff"
      );
      var banner = new THREE.Mesh(
        new THREE.BoxGeometry(3.6, 0.68, 0.06),
        new THREE.MeshBasicMaterial({ map: boardSign })
      );
      banner.position.set(0, 2.48, -3.18);
      g.add(banner);

      // 평가위원 장테이블
      var evalTable = new THREE.Mesh(
        new THREE.BoxGeometry(4.8, 0.76, 0.95),
        new THREE.MeshStandardMaterial({ color: 0x4b382a, roughness: 0.6 })
      );
      evalTable.position.set(0, 0.38, -1.35);
      g.add(evalTable);

      // 3인 평가위원 배치
      this.evaluators = [
        this.createEvaluatorMesh(-1.55, "위원 1 · 정책/교육관", 0x243447),
        this.createEvaluatorMesh(0, "위원 2 · 직무/실행력", 0x1f2937),
        this.createEvaluatorMesh(1.55, "위원 3 · 책무성/공동체", 0x2c3539)
      ];
      var self = this;
      this.evaluators.forEach(function (ev) {
        g.add(ev.root);
      });

      // 응시자 책상 (카메라 앞)
      var candDesk = new THREE.Mesh(
        new THREE.BoxGeometry(1.4, 0.07, 0.75),
        new THREE.MeshStandardMaterial({ color: 0x9a7554, roughness: 0.6 })
      );
      candDesk.position.set(0, 0.72, 1.35);
      g.add(candDesk);
    },

    /* ------------------------------------------------------------------------
       수업실연 3D 교실 구축 (칠판 CanvasTexture 실시간 동기화)
       ------------------------------------------------------------------------ */
    buildTeachingClassroom: function () {
      var g = new THREE.Group();
      this.groups.teaching = g;
      this.scene.add(g);

      // 교실 마루 바닥
      var floor = new THREE.Mesh(
        new THREE.PlaneGeometry(14, 16),
        new THREE.MeshStandardMaterial({ color: 0xb9936c, roughness: 0.78 })
      );
      floor.rotation.x = -Math.PI / 2;
      g.add(floor);

      // 전면 칠판 벽
      var frontWall = new THREE.Mesh(
        new THREE.BoxGeometry(11, 4.2, 0.25),
        new THREE.MeshStandardMaterial({ color: 0xf0efe9, roughness: 0.9 })
      );
      frontWall.position.set(0, 2.1, -3.6);
      g.add(frontWall);

      // 칠판 나무 프레임
      var boardFrame = new THREE.Mesh(
        new THREE.BoxGeometry(4.8, 1.65, 0.1),
        new THREE.MeshStandardMaterial({ color: 0x5c3d24, roughness: 0.65 })
      );
      boardFrame.position.set(0, 1.65, -3.44);
      g.add(boardFrame);

      // 실시간 2D 칠판 캔버스와 동기화되는 3D 칠판 표면
      var initCanvas = document.createElement("canvas");
      initCanvas.width = 1024;
      initCanvas.height = 512;
      var ctx = initCanvas.getContext("2d");
      ctx.fillStyle = "#163024";
      ctx.fillRect(0, 0, 1024, 512);
      ctx.fillStyle = "#f4f4ef";
      ctx.font = "bold 34px sans-serif";
      ctx.fillText("2026 사서교사 수업실연 교실", 60, 90);

      this.chalkTexture = new THREE.CanvasTexture(initCanvas);
      this.chalkMesh = new THREE.Mesh(
        new THREE.PlaneGeometry(4.56, 1.46),
        new THREE.MeshBasicMaterial({ map: this.chalkTexture })
      );
      this.chalkMesh.position.set(0, 1.65, -3.38);
      g.add(this.chalkMesh);

      // 교탁
      var podium = new THREE.Mesh(
        new THREE.BoxGeometry(0.95, 0.98, 0.62),
        new THREE.MeshStandardMaterial({ color: 0x6d4c33, roughness: 0.6 })
      );
      podium.position.set(-1.65, 0.49, -2.35);
      g.add(podium);

      // 학생 책상 3열 x 2행 배치 (교실 현장감)
      var deskMat = new THREE.MeshStandardMaterial({ color: 0xc8a47e, roughness: 0.65 });
      [-1.8, 0, 1.8].forEach(function (xCol) {
        [0.2, 1.8].forEach(function (zRow) {
          var sDesk = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.05, 0.62), deskMat);
          sDesk.position.set(xCol, 0.68, zRow);
          g.add(sDesk);
        });
      });
    },

    updateChalkboardTexture: function (sourceCanvas) {
      if (!this.chalkMesh || !sourceCanvas) return;
      if (!this.chalkTexture || this.chalkTexture.image !== sourceCanvas) {
        this.chalkTexture = new THREE.CanvasTexture(sourceCanvas);
        this.chalkMesh.material.map = this.chalkTexture;
        this.chalkMesh.material.needsUpdate = true;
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
       렌더링 루프 & 평가위원 생동감 애니메이션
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

        // 대기실 문 열림 애니메이션
        if (self.doorMesh) {
          self.doorAngle += (self.doorTargetAngle - self.doorAngle) * Math.min(1, dt * 4);
          self.doorMesh.rotation.y = self.doorAngle;
        }

        // 면접실 평가위원 시선·깜빡임·끄덕임·메모 동작
        if (self.mode === "interview" && self.groups.interview && self.groups.interview.visible) {
          self.evaluators.forEach(function (ev, idx) {
            // 눈 깜빡임
            ev.blinkTimer += dt;
            var blinkCycle = ev.blinkTimer % 4.2;
            var eyeScaleY = blinkCycle > 4.05 ? 0.12 : 1.0;
            ev.leftEye.scale.y = eyeScaleY;
            ev.rightEye.scale.y = eyeScaleY;

            // 스타일별 자세/고개 움직임
            var nodSpeed = self.evaluatorStyle === "strict" ? 1.1 : 2.1;
            var nodAmp = self.evaluatorStyle === "strict" ? 0.025 : 0.055;
            var noteBias = self.evaluatorStyle === "notetaker" && idx === 2 ? 0.18 : 0.04;

            ev.headPivot.rotation.x =
              noteBias + Math.sin(elapsed * nodSpeed + ev.nodPhase) * nodAmp;
            ev.headPivot.rotation.y =
              Math.sin(elapsed * 0.75 + idx * 1.4) * 0.09;
          });

          // 주기적 현장 행동 큐 알림 (8초 간격)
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
