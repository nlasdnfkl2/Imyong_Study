/**
 * ============================================================================
 * 인증 · Imyong_Study 토큰 연동 · 사용자별 저장소 · 엑셀 입출력 엔진 (storage-excel.js)
 * - 1. Imyong_Study 기존 로그인 토큰 자동 감지 및 세션 관리 (회원가입 차단)
 * - 2. 로그인 사용자별 커스텀 질문 & 즐겨찾기 영구 저장 (공용 체험 모드 격리)
 * - 3. SheetJS(.xlsx / .csv) 양방향 엑셀 템플릿/전체 DB 내보내기 & 다중 지역 불러오기
 * - 4. 엑셀 시트 데이터 실시간 필터링·조회 모달 UI 컨트롤러
 * ============================================================================
 */

window.InterviewApp = window.InterviewApp || {};

(function (ns) {
  "use strict";

  var STORAGE_PREFIX = "InterviewApp_v2_";
  var EXCEL_IMPORT_KEY = STORAGE_PREFIX + "excel_imported_db";
  var ACTIVE_REGION_KEY = STORAGE_PREFIX + "active_region";

  /* --------------------------------------------------------------------------
     유틸리티 함수
     -------------------------------------------------------------------------- */
  function safeJsonParse(raw, fallback) {
    if (!raw || typeof raw !== "string") return fallback;
    try {
      return JSON.parse(raw);
    } catch (e) {
      return fallback;
    }
  }

  function escapeHtml(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function splitPipe(val) {
    if (Array.isArray(val)) return val.map(String).map(function (s) { return s.trim(); }).filter(Boolean);
    if (!val) return [];
    return String(val)
      .split("|")
      .map(function (s) { return s.trim(); })
      .filter(Boolean);
  }

  function splitComma(val) {
    if (Array.isArray(val)) return val.map(String).map(function (s) { return s.trim(); }).filter(Boolean);
    if (!val) return [];
    return String(val)
      .split(",")
      .map(function (s) { return s.trim(); })
      .filter(Boolean);
  }

  /* --------------------------------------------------------------------------
     1. 인증 및 Imyong_Study 토큰 연동 모듈
     -------------------------------------------------------------------------- */
  var AuthManager = {
    detectExternalToken: function () {
      var cfg = ns.AUTH_CONFIG || {};
      var keys = cfg.externalTokenKeys || [];
      var stores = [];
      try { stores.push(window.localStorage); } catch (e) {}
      try { stores.push(window.sessionStorage); } catch (e) {}

      // 1) URL 해시 파라미터 확인 (#imyong_token=... 또는 #auth_token=...)
      if (window.location && window.location.hash) {
        var hashStr = window.location.hash.replace(/^#/, "");
        var params = new URLSearchParams(hashStr);
        var hToken = params.get("imyong_token") || params.get("auth_token") || params.get("user");
        if (hToken && hToken.trim()) {
          return this.normalizeExternalPayload(hToken.trim(), "URL_HASH");
        }
      }

      // 2) 지정된 Imyong_Study 토큰 키 탐색
      for (var s = 0; s < stores.length; s++) {
        var store = stores[s];
        for (var k = 0; k < keys.length; k++) {
          var raw = store.getItem(keys[k]);
          if (raw && raw.trim()) {
            return this.normalizeExternalPayload(raw.trim(), keys[k]);
          }
        }
        // 3) 동적 키 스캔 (imyong 또는 auth가 포함된 키)
        for (var i = 0; i < store.length; i++) {
          var keyName = store.key(i);
          if (!keyName || keyName.indexOf("InterviewApp_") === 0) continue;
          if (/imyong|study_auth|login_token/i.test(keyName)) {
            var dynVal = store.getItem(keyName);
            if (dynVal && dynVal.trim()) {
              return this.normalizeExternalPayload(dynVal.trim(), keyName);
            }
          }
        }
      }
      return null;
    },

    normalizeExternalPayload: function (raw, sourceKey) {
      var parsed = safeJsonParse(raw, null);
      if (parsed && typeof parsed === "object") {
        var uid = parsed.id || parsed.userId || parsed.username || parsed.email || "imyong_member";
        var uname = parsed.name || parsed.nickname || parsed.userName || uid;
        return {
          id: String(uid),
          name: String(uname),
          role: "member",
          source: "Imyong_Study (" + sourceKey + ")",
          loginAt: Date.now()
        };
      }
      // 단순 문자열 토큰인 경우 기본 등록 계정 또는 토큰 기반 멤버로 매핑
      var defaultAcc = (ns.AUTH_CONFIG && ns.AUTH_CONFIG.accounts && ns.AUTH_CONFIG.accounts[0]) || null;
      return {
        id: defaultAcc ? defaultAcc.id : "imyong_member",
        name: defaultAcc ? defaultAcc.name : "Imyong_Study 연동 회원",
        role: "member",
        source: "Imyong_Study (" + sourceKey + ")",
        loginAt: Date.now()
      };
    },

    getSession: function () {
      var key = (ns.AUTH_CONFIG && ns.AUTH_CONFIG.sessionStorageKey) || (STORAGE_PREFIX + "session");
      var raw = null;
      try {
        raw = window.localStorage.getItem(key);
      } catch (e) {}
      var session = safeJsonParse(raw, null);
      if (session && session.id && session.role) {
        return session;
      }
      return null;
    },

    saveSession: function (sessionObj) {
      var key = (ns.AUTH_CONFIG && ns.AUTH_CONFIG.sessionStorageKey) || (STORAGE_PREFIX + "session");
      try {
        window.localStorage.setItem(key, JSON.stringify(sessionObj));
      } catch (e) {}
      return sessionObj;
    },

    loginWithCredentials: function (inputId, inputPass) {
      var id = String(inputId || "").trim();
      var pw = String(inputPass || "").trim();
      if (!id || !pw) {
        return { ok: false, message: "아이디와 비밀번호를 모두 입력해 주세요." };
      }
      var accounts = (ns.AUTH_CONFIG && ns.AUTH_CONFIG.accounts) || [];
      var found = null;
      for (var i = 0; i < accounts.length; i++) {
        if (accounts[i].id === id && accounts[i].plainPass === pw) {
          found = accounts[i];
          break;
        }
      }
      if (!found) {
        return {
          ok: false,
          message: "등록되지 않은 계정이거나 비밀번호가 일치하지 않습니다. (신규 회원가입 불가)"
        };
      }
      var session = this.saveSession({
        id: found.id,
        name: found.name,
        role: "member",
        source: "직접 로그인",
        loginAt: Date.now()
      });
      return { ok: true, session: session };
    },

    loginWithExternalToken: function () {
      var ext = this.detectExternalToken();
      if (!ext) {
        return { ok: false, message: "감지된 Imyong_Study 로그인 토큰이 없습니다." };
      }
      var session = this.saveSession(ext);
      return { ok: true, session: session };
    },

    enterGuestMode: function () {
      var session = this.saveSession({
        id: "guest_public",
        name: "공용 체험 모드",
        role: "guest",
        source: "공용 체험",
        loginAt: Date.now()
      });
      return session;
    },

    logout: function () {
      var key = (ns.AUTH_CONFIG && ns.AUTH_CONFIG.sessionStorageKey) || (STORAGE_PREFIX + "session");
      try {
        window.localStorage.removeItem(key);
      } catch (e) {}
    },

    isMember: function () {
      var s = this.getSession();
      return !!(s && s.role === "member");
    }
  };

  /* --------------------------------------------------------------------------
     2. 사용자별 커스텀 질문 · 즐겨찾기 · 다중 지역 데이터 저장소
     -------------------------------------------------------------------------- */
  var DataStore = {
    getUserNamespace: function () {
      var s = AuthManager.getSession();
      if (!s || s.role !== "member") return null;
      return STORAGE_PREFIX + "user_" + s.id + "_";
    },

    getActiveRegion: function () {
      try {
        return window.localStorage.getItem(ACTIVE_REGION_KEY) || "ALL";
      } catch (e) {
        return "ALL";
      }
    },

    setActiveRegion: function (regionCode) {
      try {
        window.localStorage.setItem(ACTIVE_REGION_KEY, regionCode || "ALL");
      } catch (e) {}
    },

    getFavorites: function () {
      var uPrefix = this.getUserNamespace();
      if (!uPrefix) return [];
      try {
        return safeJsonParse(window.localStorage.getItem(uPrefix + "favorites"), []);
      } catch (e) {
        return [];
      }
    },

    isFavorite: function (questionId) {
      return this.getFavorites().indexOf(questionId) !== -1;
    },

    toggleFavorite: function (questionId) {
      if (!AuthManager.isMember()) {
        return { ok: false, reason: "GUEST_LOCKED", message: "즐겨찾기 저장은 로그인 회원 전용 기능입니다." };
      }
      var uPrefix = this.getUserNamespace();
      var favs = this.getFavorites();
      var idx = favs.indexOf(questionId);
      var added = false;
      if (idx === -1) {
        favs.push(questionId);
        added = true;
      } else {
        favs.splice(idx, 1);
        added = false;
      }
      try {
        window.localStorage.setItem(uPrefix + "favorites", JSON.stringify(favs));
      } catch (e) {}
      return { ok: true, added: added, favorites: favs };
    },

    getCustomQuestions: function () {
      var uPrefix = this.getUserNamespace();
      if (!uPrefix) return [];
      try {
        return safeJsonParse(window.localStorage.getItem(uPrefix + "custom_questions"), []);
      } catch (e) {
        return [];
      }
    },

    addCustomQuestion: function (qObj) {
      if (!AuthManager.isMember()) {
        return { ok: false, message: "커스텀 질문 추가는 로그인 회원 전용 기능입니다." };
      }
      var uPrefix = this.getUserNamespace();
      var list = this.getCustomQuestions();
      var typePrefix = qObj.type === "immediate" ? "CIM" : "CRD";
      var newItem = {
        region: qObj.region || "BUSAN_2026",
        id: qObj.id || (typePrefix + "-" + String(Date.now()).slice(-4)),
        type: qObj.type === "immediate" ? "immediate" : "conception",
        domain: qObj.domain || "독서·수업",
        title: String(qObj.title || "").trim(),
        prompt: String(qObj.prompt || "").trim(),
        subQuestions: splitPipe(qObj.subQuestions),
        linkedPolicies: splitComma(qObj.linkedPolicies),
        skeleton: splitPipe(qObj.skeleton),
        checkpoints: splitPipe(qObj.checkpoints),
        isCustom: true,
        createdAt: Date.now()
      };
      if (!newItem.title || !newItem.prompt) {
        return { ok: false, message: "질문 제목과 본문을 입력해 주세요." };
      }
      list.unshift(newItem);
      try {
        window.localStorage.setItem(uPrefix + "custom_questions", JSON.stringify(list));
      } catch (e) {}
      return { ok: true, item: newItem };
    },

    deleteCustomQuestion: function (questionId) {
      if (!AuthManager.isMember()) return false;
      var uPrefix = this.getUserNamespace();
      var list = this.getCustomQuestions().filter(function (q) {
        return q.id !== questionId;
      });
      try {
        window.localStorage.setItem(uPrefix + "custom_questions", JSON.stringify(list));
      } catch (e) {}
      return true;
    },

    getImportedDb: function () {
      try {
        return safeJsonParse(window.localStorage.getItem(EXCEL_IMPORT_KEY), {
          policies: [],
          questions: [],
          scenarios: [],
          regions: []
        });
      } catch (e) {
        return { policies: [], questions: [], scenarios: [], regions: [] };
      }
    },

    saveImportedDb: function (dbObj) {
      try {
        window.localStorage.setItem(EXCEL_IMPORT_KEY, JSON.stringify(dbObj));
      } catch (e) {}
    },

    getAllRegions: function () {
      var base = (ns.REGIONS || []).slice();
      var imp = this.getImportedDb();
      var seen = {};
      base.forEach(function (r) { seen[r.code] = true; });
      (imp.regions || []).forEach(function (r) {
        if (r && r.code && !seen[r.code]) {
          seen[r.code] = true;
          base.push(r);
        }
      });
      return base;
    },

    getMergedPolicies: function (regionFilter) {
      var imp = this.getImportedDb();
      var map = {};
      (ns.POLICIES || []).forEach(function (p) {
        map[p.region + "::" + p.id] = p;
      });
      (imp.policies || []).forEach(function (p) {
        map[p.region + "::" + p.id] = p;
      });
      var arr = Object.keys(map).map(function (k) { return map[k]; });
      if (regionFilter && regionFilter !== "ALL") {
        arr = arr.filter(function (item) { return item.region === regionFilter; });
      }
      return arr;
    },

    getMergedQuestions: function (regionFilter) {
      var imp = this.getImportedDb();
      var custom = this.getCustomQuestions();
      var favs = this.getFavorites();
      var map = {};
      (ns.QUESTIONS || []).forEach(function (q) {
        map[q.region + "::" + q.id] = Object.assign({}, q, { isCustom: false });
      });
      (imp.questions || []).forEach(function (q) {
        map[q.region + "::" + q.id] = Object.assign({}, q);
      });
      custom.forEach(function (q) {
        map[q.region + "::" + q.id] = Object.assign({}, q, { isCustom: true });
      });
      var arr = Object.keys(map).map(function (k) {
        var item = map[k];
        item.isFavorite = favs.indexOf(item.id) !== -1;
        return item;
      });
      if (regionFilter && regionFilter !== "ALL") {
        arr = arr.filter(function (item) { return item.region === regionFilter; });
      }
      return arr;
    },

    getMergedTeachingScenarios: function (regionFilter) {
      var imp = this.getImportedDb();
      var map = {};
      (ns.TEACHING_SCENARIOS || []).forEach(function (s) {
        map[s.region + "::" + s.id] = s;
      });
      (imp.scenarios || []).forEach(function (s) {
        map[s.region + "::" + s.id] = s;
      });
      var arr = Object.keys(map).map(function (k) { return map[k]; });
      if (regionFilter && regionFilter !== "ALL") {
        arr = arr.filter(function (item) { return item.region === regionFilter; });
      }
      return arr;
    }
  };

  /* --------------------------------------------------------------------------
     3. SheetJS(.xlsx / .csv) 엑셀 시트 양방향 저장 & 조회 엔진
     -------------------------------------------------------------------------- */
  var ExcelManager = {
    hasSheetJS: function () {
      return typeof window.XLSX !== "undefined";
    },

    buildWorkbookRows: function (isTemplateOnly) {
      var policies = isTemplateOnly
        ? [
            {
              region: "GYEONGGI_2026",
              id: "GG-POL-01",
              category: "독서·수업",
              title: "예시 시책 제목 (타 지역 추가용)",
              keywords: "키워드1, 키워드2",
              clozeTerms: "빈칸핵심어1, 빈칸핵심어2",
              summary: "시책 핵심 요약 내용을 입력합니다.",
              librarianAction: "사서교사의 현장 실행 방안을 입력합니다.",
              legalBasis: "관련 법령 및 교육청 기본계획"
            }
          ]
        : DataStore.getMergedPolicies("ALL");

      var questions = isTemplateOnly
        ? [
            {
              region: "GYEONGGI_2026",
              id: "GG-RD-01",
              type: "conception",
              domain: "독서·수업",
              title: "예시 구상형 문항 제목",
              prompt: "구상형 면접 문제 본문을 입력합니다.",
              subQuestions: ["1. 하위 문항 1", "2. 하위 문항 2"],
              linkedPolicies: ["GG-POL-01"],
              skeleton: ["1단계(도입): 두괄식 핵심", "2단계(전개): 구체적 대안"],
              checkpoints: ["핵심 평가 포인트 1", "핵심 평가 포인트 2"],
              isCustom: false,
              isFavorite: false
            }
          ]
        : DataStore.getMergedQuestions("ALL");

      var scenarios = isTemplateOnly
        ? [
            {
              region: "GYEONGGI_2026",
              id: "GG-TS-01",
              subject: "정보활용교육",
              grade: "중학교 1학년",
              title: "예시 수업실연 주제",
              achievementStandard: "[성취기준 코드] 성취기준 문장",
              conditions: ["1. 수업 조건 1", "2. 수업 조건 2"],
              materials: "제시 자료 목록",
              boardPlanExample: "[도입] ... / [전개] ... / [정리] ...",
              reflectionQuestions: ["1. 수업나눔 질문 1", "2. 수업나눔 질문 2"]
            }
          ]
        : DataStore.getMergedTeachingScenarios("ALL");

      var policySheetRows = policies.map(function (p) {
        return {
          region: p.region || "BUSAN_2026",
          id: p.id || "",
          category: p.category || "정책·시책",
          title: p.title || "",
          keywords: (p.keywords || []).join(", "),
          clozeTerms: (p.clozeTerms || []).join(", "),
          summary: p.summary || "",
          librarianAction: p.librarianAction || "",
          legalBasis: p.legalBasis || ""
        };
      });

      var questionSheetRows = questions.map(function (q) {
        return {
          region: q.region || "BUSAN_2026",
          id: q.id || "",
          type: q.type || "conception",
          domain: q.domain || "독서·수업",
          title: q.title || "",
          prompt: q.prompt || "",
          subQuestions: (q.subQuestions || []).join(" | "),
          linkedPolicies: (q.linkedPolicies || []).join(", "),
          skeleton: (q.skeleton || []).join(" | "),
          checkpoints: (q.checkpoints || []).join(" | "),
          isCustom: q.isCustom ? "Y" : "N",
          isFavorite: q.isFavorite ? "Y" : "N"
        };
      });

      var scenarioSheetRows = scenarios.map(function (s) {
        return {
          region: s.region || "BUSAN_2026",
          id: s.id || "",
          subject: s.subject || "",
          grade: s.grade || "",
          title: s.title || "",
          achievementStandard: s.achievementStandard || "",
          conditions: (s.conditions || []).join(" | "),
          materials: s.materials || "",
          boardPlanExample: s.boardPlanExample || "",
          reflectionQuestions: (s.reflectionQuestions || []).join(" | ")
        };
      });

      return {
        policySheetRows: policySheetRows,
        questionSheetRows: questionSheetRows,
        scenarioSheetRows: scenarioSheetRows
      };
    },

    exportExcel: function (isTemplateOnly) {
      var rows = this.buildWorkbookRows(isTemplateOnly);
      var filename = isTemplateOnly
        ? "사서교사_2차_지역자료_입력양식.xlsx"
        : "사서교사_2차_면접수업_통합DB_" + new Date().toISOString().slice(0, 10) + ".xlsx";

      if (!this.hasSheetJS()) {
        // 오프라인 폴백: UTF-8 BOM CSV 다운로드
        var csvLines = ["region,id,type,domain,title,prompt,subQuestions,linkedPolicies,skeleton,checkpoints"];
        rows.questionSheetRows.forEach(function (r) {
          var line = [
            r.region, r.id, r.type, r.domain, r.title, r.prompt,
            r.subQuestions, r.linkedPolicies, r.skeleton, r.checkpoints
          ].map(function (v) {
            return '"' + String(v || "").replace(/"/g, '""') + '"';
          }).join(",");
          csvLines.push(line);
        });
        var blob = new Blob(["\uFEFF" + csvLines.join("\n")], { type: "text/csv;charset=utf-8;" });
        var url = URL.createObjectURL(blob);
        var a = document.createElement("a");
        a.href = url;
        a.download = filename.replace(/\.xlsx$/, ".csv");
        a.click();
        URL.revokeObjectURL(url);
        return { ok: true, format: "CSV", filename: a.download };
      }

      var wb = window.XLSX.utils.book_new();
      var wsPolicies = window.XLSX.utils.json_to_sheet(rows.policySheetRows);
      var wsQuestions = window.XLSX.utils.json_to_sheet(rows.questionSheetRows);
      var wsScenarios = window.XLSX.utils.json_to_sheet(rows.scenarioSheetRows);

      window.XLSX.utils.book_append_sheet(wb, wsPolicies, "시책_Policies");
      window.XLSX.utils.book_append_sheet(wb, wsQuestions, "면접질문_Questions");
      window.XLSX.utils.book_append_sheet(wb, wsScenarios, "수업실연_Scenarios");

      window.XLSX.writeFile(wb, filename);
      return { ok: true, format: "XLSX", filename: filename };
    },

    importFile: function (file, mode, callback) {
      if (!file) return;
      var reader = new FileReader();
      reader.onload = function (evt) {
        try {
          if (!ExcelManager.hasSheetJS()) {
            callback({ ok: false, message: "SheetJS 라이브러리가 로드되지 않아 .xlsx 파싱이 불가합니다." });
            return;
          }
          var data = new Uint8Array(evt.target.result);
          var wb = window.XLSX.read(data, { type: "array" });

          var pSheet = wb.Sheets["시책_Policies"] || wb.Sheets[wb.SheetNames[0]];
          var qSheet = wb.Sheets["면접질문_Questions"] || wb.Sheets[wb.SheetNames[1]];
          var sSheet = wb.Sheets["수업실연_Scenarios"] || wb.Sheets[wb.SheetNames[2]];

          var rawPolicies = pSheet ? window.XLSX.utils.sheet_to_json(pSheet, { defval: "" }) : [];
          var rawQuestions = qSheet ? window.XLSX.utils.sheet_to_json(qSheet, { defval: "" }) : [];
          var rawScenarios = sSheet ? window.XLSX.utils.sheet_to_json(sSheet, { defval: "" }) : [];

          var newRegions = {};
          var parsedPolicies = rawPolicies
            .filter(function (r) { return r.id && r.title; })
            .map(function (r) {
              var reg = String(r.region || "CUSTOM_REGION").trim();
              newRegions[reg] = true;
              return {
                region: reg,
                id: String(r.id).trim(),
                category: String(r.category || "정책·시책").trim(),
                title: String(r.title).trim(),
                keywords: splitComma(r.keywords),
                clozeTerms: splitComma(r.clozeTerms),
                summary: String(r.summary || "").trim(),
                librarianAction: String(r.librarianAction || "").trim(),
                legalBasis: String(r.legalBasis || "").trim()
              };
            });

          var parsedQuestions = rawQuestions
            .filter(function (r) { return r.id && r.title && r.prompt; })
            .map(function (r) {
              var reg = String(r.region || "CUSTOM_REGION").trim();
              newRegions[reg] = true;
              return {
                region: reg,
                id: String(r.id).trim(),
                type: String(r.type || "").trim() === "immediate" ? "immediate" : "conception",
                domain: String(r.domain || "독서·수업").trim(),
                title: String(r.title).trim(),
                prompt: String(r.prompt).trim(),
                subQuestions: splitPipe(r.subQuestions),
                linkedPolicies: splitComma(r.linkedPolicies),
                skeleton: splitPipe(r.skeleton),
                checkpoints: splitPipe(r.checkpoints),
                isCustom: String(r.isCustom || "").toUpperCase() === "Y"
              };
            });

          var parsedScenarios = rawScenarios
            .filter(function (r) { return r.id && r.title; })
            .map(function (r) {
              var reg = String(r.region || "CUSTOM_REGION").trim();
              newRegions[reg] = true;
              return {
                region: reg,
                id: String(r.id).trim(),
                subject: String(r.subject || "정보활용교육").trim(),
                grade: String(r.grade || "중학교").trim(),
                title: String(r.title).trim(),
                achievementStandard: String(r.achievementStandard || "").trim(),
                conditions: splitPipe(r.conditions),
                materials: String(r.materials || "").trim(),
                boardPlanExample: String(r.boardPlanExample || "").trim(),
                reflectionQuestions: splitPipe(r.reflectionQuestions)
              };
            });

          var current = DataStore.getImportedDb();
          if (mode === "replace") {
            current = { policies: [], questions: [], scenarios: [], regions: [] };
          }

          // 병합 업데이트
          var pMap = {};
          current.policies.forEach(function (x) { pMap[x.region + "::" + x.id] = x; });
          parsedPolicies.forEach(function (x) { pMap[x.region + "::" + x.id] = x; });

          var qMap = {};
          current.questions.forEach(function (x) { qMap[x.region + "::" + x.id] = x; });
          parsedQuestions.forEach(function (x) { qMap[x.region + "::" + x.id] = x; });

          var sMap = {};
          current.scenarios.forEach(function (x) { sMap[x.region + "::" + x.id] = x; });
          parsedScenarios.forEach(function (x) { sMap[x.region + "::" + x.id] = x; });

          var regList = (current.regions || []).slice();
          var regSeen = {};
          regList.forEach(function (r) { regSeen[r.code] = true; });
          Object.keys(newRegions).forEach(function (code) {
            if (!regSeen[code]) {
              regSeen[code] = true;
              regList.push({ code: code, label: code + " (엑셀 추가)" });
            }
          });

          DataStore.saveImportedDb({
            policies: Object.keys(pMap).map(function (k) { return pMap[k]; }),
            questions: Object.keys(qMap).map(function (k) { return qMap[k]; }),
            scenarios: Object.keys(sMap).map(function (k) { return sMap[k]; }),
            regions: regList
          });

          callback({
            ok: true,
            counts: {
              policies: parsedPolicies.length,
              questions: parsedQuestions.length,
              scenarios: parsedScenarios.length
            }
          });
        } catch (err) {
          callback({ ok: false, message: "엑셀 파일 분석 중 오류가 발생했습니다: " + err.message });
        }
      };
      reader.readAsArrayBuffer(file);
    }
  };

  /* --------------------------------------------------------------------------
     4. 공통 엑셀 DB 조회 & 입출력 모달 렌더러
     -------------------------------------------------------------------------- */
  var ExcelBrowserUI = {
    modalEl: null,
    activeTab: "questions",
    regionFilter: "ALL",
    searchQuery: "",
    onlyFav: false,
    onLaunchCallback: null,

    open: function (options) {
      options = options || {};
      this.onLaunchCallback = options.onLaunch || null;
      if (options.defaultTab) this.activeTab = options.defaultTab;
      this.ensureModal();
      this.modalEl.classList.remove("hidden");
      this.render();
    },

    close: function () {
      if (this.modalEl) this.modalEl.classList.add("hidden");
    },

    ensureModal: function () {
      if (this.modalEl) return;
      var wrap = document.createElement("div");
      wrap.id = "excel-db-modal";
      wrap.className = "modal-backdrop hidden";
      wrap.innerHTML = [
        '<div class="modal-box">',
        '  <div class="modal-header">',
        '    <div>',
        '      <strong>📊 다중 지역 엑셀(.xlsx) 시책·질문·수업실연 DB 관리 및 조회</strong>',
        '      <div style="font-size:0.78rem;color:var(--ink-muted);">타 시·도교육청 시책이나 기출 문항을 엑셀로 저장·업로드하고 즉시 출제할 수 있습니다.</div>',
        '    </div>',
        '    <button type="button" class="btn btn-sm" id="excel-modal-close">✕ 닫기</button>',
        '  </div>',
        '  <div class="modal-body" id="excel-modal-body"></div>',
        '</div>'
      ].join("\n");
      document.body.appendChild(wrap);
      this.modalEl = wrap;

      var self = this;
      wrap.querySelector("#excel-modal-close").addEventListener("click", function () {
        self.close();
      });
      wrap.addEventListener("click", function (e) {
        if (e.target === wrap) self.close();
      });
    },

    render: function () {
      var self = this;
      var body = this.modalEl.querySelector("#excel-modal-body");
      var regions = DataStore.getAllRegions();
      var isMember = AuthManager.isMember();

      var regionOptions = ['<option value="ALL">전체 지역 (ALL)</option>'].concat(
        regions.map(function (r) {
          var sel = self.regionFilter === r.code ? " selected" : "";
          return '<option value="' + escapeHtml(r.code) + '"' + sel + '>' + escapeHtml(r.label) + '</option>';
        })
      ).join("");

      body.innerHTML = [
        '<div style="display:flex;flex-wrap:wrap;gap:8px;justify-content:space-between;align-items:center;margin-bottom:12px;">',
        '  <div style="display:flex;gap:6px;flex-wrap:wrap;">',
        '    <button type="button" class="btn btn-sm btn-primary" id="btn-export-full-xlsx">⬇ 현재 전체 DB 엑셀 저장 (.xlsx)</button>',
        '    <button type="button" class="btn btn-sm" id="btn-export-tpl-xlsx">📄 타 지역 입력용 빈 양식 다운로드</button>',
        '  </div>',
        '  <span class="badge">' + (isMember ? "회원 모드: 즐겨찾기·커스텀 포함 저장" : "공용 체험 모드: 조회 및 내보내기 가능") + '</span>',
        '</div>',
        '<div class="excel-dropzone" id="excel-dropzone">',
        '  <strong>📂 엑셀(.xlsx / .xls) 파일을 이곳에 드래그하거나 클릭하여 업로드</strong>',
        '  <div style="font-size:0.8rem;color:var(--ink-muted);margin-top:4px;">시트명: <code>시책_Policies</code> / <code>면접질문_Questions</code> / <code>수업실연_Scenarios</code></div>',
        '  <div style="margin-top:8px;display:inline-flex;gap:12px;font-size:0.82rem;">',
        '    <label><input type="radio" name="excel-import-mode" value="merge" checked> 기존 DB에 병합(추천)</label>',
        '    <label><input type="radio" name="excel-import-mode" value="replace"> 업로드 DB로 덮어쓰기</label>',
        '  </div>',
        '  <input type="file" id="excel-file-input" accept=".xlsx,.xls,.csv" class="hidden">',
        '</div>',
        '<div id="excel-status-msg" style="margin-bottom:10px;font-size:0.84rem;font-weight:700;"></div>',
        '<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:10px;">',
        '  <button type="button" class="tab-btn ' + (this.activeTab === "questions" ? "active" : "") + '" data-xtab="questions">면접 질문 은행</button>',
        '  <button type="button" class="tab-btn ' + (this.activeTab === "policies" ? "active" : "") + '" data-xtab="policies">교육·도서관 시책</button>',
        '  <button type="button" class="tab-btn ' + (this.activeTab === "scenarios" ? "active" : "") + '" data-xtab="scenarios">수업실연 시나리오</button>',
        '  <select class="select-field" id="excel-region-select" style="width:auto;padding:6px 10px;">' + regionOptions + '</select>',
        '  <input type="text" class="input-field" id="excel-search-input" placeholder="키워드·제목·ID 검색..." value="' + escapeHtml(this.searchQuery) + '" style="width:210px;padding:6px 10px;">',
        this.activeTab === "questions"
          ? '<label style="font-size:0.82rem;font-weight:700;"><input type="checkbox" id="excel-fav-only"' + (this.onlyFav ? " checked" : "") + '> ★ 즐겨찾기만</label>'
          : "",
        '</div>',
        '<div class="data-table-wrap" id="excel-table-container"></div>'
      ].join("\n");

      // 이벤트 바인딩
      body.querySelector("#btn-export-full-xlsx").addEventListener("click", function () {
        var res = ExcelManager.exportExcel(false);
        body.querySelector("#excel-status-msg").textContent = "✅ 저장 완료: " + res.filename;
      });
      body.querySelector("#btn-export-tpl-xlsx").addEventListener("click", function () {
        var res = ExcelManager.exportExcel(true);
        body.querySelector("#excel-status-msg").textContent = "✅ 양식 다운로드 완료: " + res.filename;
      });

      var dropzone = body.querySelector("#excel-dropzone");
      var fileInput = body.querySelector("#excel-file-input");
      dropzone.addEventListener("click", function (e) {
        if (e.target.tagName !== "INPUT") fileInput.click();
      });
      dropzone.addEventListener("dragover", function (e) {
        e.preventDefault();
        dropzone.classList.add("dragover");
      });
      dropzone.addEventListener("dragleave", function () {
        dropzone.classList.remove("dragover");
      });
      dropzone.addEventListener("drop", function (e) {
        e.preventDefault();
        dropzone.classList.remove("dragover");
        var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
        if (f) self.handleFile(f);
      });
      fileInput.addEventListener("change", function () {
        if (fileInput.files && fileInput.files[0]) self.handleFile(fileInput.files[0]);
      });

      body.querySelectorAll("[data-xtab]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          self.activeTab = btn.getAttribute("data-xtab");
          self.render();
        });
      });

      body.querySelector("#excel-region-select").addEventListener("change", function (e) {
        self.regionFilter = e.target.value;
        self.renderTable();
      });
      body.querySelector("#excel-search-input").addEventListener("input", function (e) {
        self.searchQuery = e.target.value.trim().toLowerCase();
        self.renderTable();
      });
      var favChk = body.querySelector("#excel-fav-only");
      if (favChk) {
        favChk.addEventListener("change", function (e) {
          self.onlyFav = e.target.checked;
          self.renderTable();
        });
      }

      this.renderTable();
    },

    handleFile: function (file) {
      var self = this;
      var modeEl = this.modalEl.querySelector('input[name="excel-import-mode"]:checked');
      var mode = modeEl ? modeEl.value : "merge";
      ExcelManager.importFile(file, mode, function (res) {
        var msgEl = self.modalEl.querySelector("#excel-status-msg");
        if (!res.ok) {
          msgEl.style.color = "var(--danger)";
          msgEl.textContent = "❌ " + res.message;
          return;
        }
        msgEl.style.color = "var(--ok)";
        msgEl.textContent =
          "✅ 업로드 반영 완료 — 시책 " + res.counts.policies +
          "건, 면접질문 " + res.counts.questions +
          "건, 수업실연 " + res.counts.scenarios + "건";
        self.render();
      });
    },

    renderTable: function () {
      var self = this;
      var container = this.modalEl.querySelector("#excel-table-container");
      var q = this.searchQuery;

      if (this.activeTab === "questions") {
        var list = DataStore.getMergedQuestions(this.regionFilter).filter(function (item) {
          if (self.onlyFav && !item.isFavorite) return false;
          if (!q) return true;
          return (
            item.id.toLowerCase().indexOf(q) !== -1 ||
            item.title.toLowerCase().indexOf(q) !== -1 ||
            item.prompt.toLowerCase().indexOf(q) !== -1 ||
            item.domain.toLowerCase().indexOf(q) !== -1
          );
        });
        container.innerHTML = [
          '<table class="data-table">',
          '  <thead><tr><th>즐겨찾기</th><th>지역</th><th>ID</th><th>유형</th><th>영역</th><th>제목 및 본문 요약</th><th>실행</th></tr></thead>',
          '  <tbody>',
          list.map(function (item) {
            return [
              '<tr>',
              '  <td><button type="button" class="btn btn-sm" data-fav-id="' + escapeHtml(item.id) + '">' + (item.isFavorite ? "★" : "☆") + '</button></td>',
              '  <td><span class="badge">' + escapeHtml(item.region) + '</span></td>',
              '  <td><strong>' + escapeHtml(item.id) + '</strong>' + (item.isCustom ? ' <span class="badge badge-solid">커스텀</span>' : '') + '</td>',
              '  <td>' + (item.type === "immediate" ? "즉답형" : "구상형") + '</td>',
              '  <td>' + escapeHtml(item.domain) + '</td>',
              '  <td><strong>' + escapeHtml(item.title) + '</strong><div style="color:var(--ink-muted);margin-top:3px;">' + escapeHtml(item.prompt.slice(0, 90)) + '...</div></td>',
              '  <td><button type="button" class="btn btn-sm btn-primary" data-launch-q="' + escapeHtml(item.id) + '">출제</button></td>',
              '</tr>'
            ].join("");
          }).join(""),
          '  </tbody>',
          '</table>'
        ].join("\n");

        container.querySelectorAll("[data-fav-id]").forEach(function (btn) {
          btn.addEventListener("click", function () {
            var res = DataStore.toggleFavorite(btn.getAttribute("data-fav-id"));
            if (!res.ok) {
              alert(res.message);
              return;
            }
            self.renderTable();
          });
        });

        container.querySelectorAll("[data-launch-q]").forEach(function (btn) {
          btn.addEventListener("click", function () {
            var qid = btn.getAttribute("data-launch-q");
            try {
              window.localStorage.setItem(STORAGE_PREFIX + "launch_question_id", qid);
            } catch (e) {}
            if (typeof self.onLaunchCallback === "function") {
              self.close();
              self.onLaunchCallback({ kind: "question", id: qid });
            } else {
              window.location.href = "interview.html";
            }
          });
        });
      } else if (this.activeTab === "policies") {
        var plist = DataStore.getMergedPolicies(this.regionFilter).filter(function (p) {
          if (!q) return true;
          return (
            p.id.toLowerCase().indexOf(q) !== -1 ||
            p.title.toLowerCase().indexOf(q) !== -1 ||
            p.summary.toLowerCase().indexOf(q) !== -1
          );
        });
        container.innerHTML = [
          '<table class="data-table">',
          '  <thead><tr><th>지역</th><th>ID</th><th>분류</th><th>시책명</th><th>핵심 요약</th><th>법적 근거</th></tr></thead>',
          '  <tbody>',
          plist.map(function (p) {
            return [
              '<tr>',
              '  <td><span class="badge">' + escapeHtml(p.region) + '</span></td>',
              '  <td><strong>' + escapeHtml(p.id) + '</strong></td>',
              '  <td>' + escapeHtml(p.category) + '</td>',
              '  <td><strong>' + escapeHtml(p.title) + '</strong></td>',
              '  <td>' + escapeHtml(p.summary) + '</td>',
              '  <td>' + escapeHtml(p.legalBasis) + '</td>',
              '</tr>'
            ].join("");
          }).join(""),
          '  </tbody>',
          '</table>'
        ].join("\n");
      } else {
        var slist = DataStore.getMergedTeachingScenarios(this.regionFilter).filter(function (s) {
          if (!q) return true;
          return (
            s.id.toLowerCase().indexOf(q) !== -1 ||
            s.title.toLowerCase().indexOf(q) !== -1 ||
            s.subject.toLowerCase().indexOf(q) !== -1
          );
        });
        container.innerHTML = [
          '<table class="data-table">',
          '  <thead><tr><th>지역</th><th>ID</th><th>과목/영역</th><th>학년</th><th>수업실연 주제</th><th>실행</th></tr></thead>',
          '  <tbody>',
          slist.map(function (s) {
            return [
              '<tr>',
              '  <td><span class="badge">' + escapeHtml(s.region) + '</span></td>',
              '  <td><strong>' + escapeHtml(s.id) + '</strong></td>',
              '  <td>' + escapeHtml(s.subject) + '</td>',
              '  <td>' + escapeHtml(s.grade) + '</td>',
              '  <td><strong>' + escapeHtml(s.title) + '</strong><div style="color:var(--ink-muted);">' + escapeHtml(s.achievementStandard) + '</div></td>',
              '  <td><button type="button" class="btn btn-sm btn-primary" data-launch-s="' + escapeHtml(s.id) + '">실연</button></td>',
              '</tr>'
            ].join("");
          }).join(""),
          '  </tbody>',
          '</table>'
        ].join("\n");

        container.querySelectorAll("[data-launch-s]").forEach(function (btn) {
          btn.addEventListener("click", function () {
            var sid = btn.getAttribute("data-launch-s");
            try {
              window.localStorage.setItem(STORAGE_PREFIX + "launch_scenario_id", sid);
            } catch (e) {}
            if (typeof self.onLaunchCallback === "function") {
              self.close();
              self.onLaunchCallback({ kind: "scenario", id: sid });
            } else {
              window.location.href = "teaching.html";
            }
          });
        });
      }
    }
  };

  ns.Auth = AuthManager;
  ns.Store = DataStore;
  ns.Excel = ExcelManager;
  ns.ExcelBrowser = ExcelBrowserUI;
})(window.InterviewApp);
