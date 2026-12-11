(function () {
  // 배포한 Google Apps Script 웹 앱 URL(/exec)을 입력하세요.
  const GAS_WEBAPP_URL = 'https://script.google.com/macros/s/AKfycbzh-dqt3fzkoToOOHANsu32g53psxnWVtXubTgXyinoHW6jt_uWu1p5CE_QCiQ8iqhf/exec';

  const AUTH_STORAGE_KEY = 'libteacher_study_session_v2';
  const MYBOX_INDEX_DATA_KEY = 'mybox_files_index';
  const LOCAL_CACHE_PREFIX = 'libteacher_cache_v2_';

  const MYBOX_PAT = 'mbx_pat_fe0bca5ee2f04738ac1f8a001fbb9d1c';
  const MYBOX_BASE_URL = 'https://open-api.mybox.naver.com';
  const MYBOX_FOLDER_PATH = '/study';

  function getSession() {
    try {
      const raw = localStorage.getItem(AUTH_STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  }

  function saveSession(sessionObj) {
    try {
      localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(sessionObj));
    } catch (_) {}
  }

  function clearSession() {
    try {
      localStorage.removeItem(AUTH_STORAGE_KEY);
    } catch (_) {}
  }

  function requireSessionOrRedirect() {
    const s = getSession();
    if (!s || !s.token || !s.name) {
      window.location.href = 'index.html';
      return null;
    }
    return s;
  }

  function isGasConfigured() {
    return Boolean(
      GAS_WEBAPP_URL &&
      GAS_WEBAPP_URL.startsWith('https://') &&
      !GAS_WEBAPP_URL.includes('YOUR_DEPLOYMENT_ID')
    );
  }

  async function callGasApi(action, payload = {}, method = 'POST') {
    if (!isGasConfigured()) {
      return { ok: false, error: 'common.js의 GAS_WEBAPP_URL에 배포된 Apps Script 웹앱 주소를 입력해 주세요.' };
    }

    const s = getSession();
    const merged = Object.assign(
      { action, token: (s && s.token) || '' },
      payload
    );

    if (method === 'GET') {
      const qs = new URLSearchParams();
      Object.keys(merged).forEach((k) => {
        if (merged[k] !== undefined && merged[k] !== null) {
          qs.append(k, typeof merged[k] === 'object' ? JSON.stringify(merged[k]) : String(merged[k]));
        }
      });
      const res = await fetch(`${GAS_WEBAPP_URL}?${qs.toString()}`, { method: 'GET' });
      return res.json();
    }

    const res = await fetch(GAS_WEBAPP_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(merged)
    });
    return res.json();
  }

  /* ==================== 1. 인증 · 계정 API ==================== */
  async function loginStudyUser(userId, password) {
    const res = await callGasApi('login', {
      userId: String(userId || '').trim(),
      password: String(password || '').trim()
    }, 'POST');

    if (!res || !res.ok) {
      return { ok: false, error: (res && res.error) || '로그인에 실패했습니다.' };
    }

    const sessionObj = {
      token: res.token,
      mode: res.mode || (res.user && res.user.role) || 'user',
      role: (res.user && res.user.role) || res.mode || 'user',
      userId: (res.user && res.user.userId) || String(userId).trim(),
      name: (res.user && res.user.name) || String(userId).trim(),
      isBirthdayToday: Boolean(res.isBirthdayToday),
      canSave: Boolean(res.canSave)
    };
    saveSession(sessionObj);
    return { ok: true, user: sessionObj };
  }

  async function verifySessionWithServer() {
    const s = getSession();
    if (!s || !s.token) return { ok: false };
    const res = await callGasApi('verifySession', { token: s.token }, 'POST');
    if (!res || !res.ok) {
      clearSession();
      return { ok: false, error: res && res.error };
    }
    const updated = Object.assign({}, s, {
      name: res.user.name,
      role: res.user.role,
      userId: res.user.userId,
      isBirthdayToday: Boolean(res.isBirthdayToday)
    });
    saveSession(updated);
    return { ok: true, user: updated };
  }

  async function logout() {
    const s = getSession();
    if (s && s.token && isGasConfigured()) {
      try {
        await callGasApi('logout', { token: s.token }, 'POST');
      } catch (_) {}
    }
    clearSession();
    window.location.href = 'index.html';
  }

  async function changeMyPassword(currentPassword, newPassword) {
    return callGasApi('changeMyPassword', { currentPassword, newPassword }, 'POST');
  }

  /* ==================== 2. 개인 데이터(user_data 시트) ==================== */
  async function loadUserDataKey(dataKey) {
    const res = await callGasApi('loadUserData', { dataKey }, 'POST');
    if (res && res.ok && res.items && res.items[dataKey]) {
      try {
        localStorage.setItem(`${LOCAL_CACHE_PREFIX}${dataKey}`, JSON.stringify(res.items[dataKey].data));
      } catch (_) {}
      return res.items[dataKey].data;
    }
    try {
      const fallback = localStorage.getItem(`${LOCAL_CACHE_PREFIX}${dataKey}`);
      return fallback ? JSON.parse(fallback) : null;
    } catch (_) {
      return null;
    }
  }

  async function saveUserDataKey(dataKey, data) {
    try {
      localStorage.setItem(`${LOCAL_CACHE_PREFIX}${dataKey}`, JSON.stringify(data));
    } catch (_) {}
    return callGasApi('saveUserData', { dataKey, data }, 'POST');
  }

  /* ==================== 3. 피드 · 댓글 · 일정 API ==================== */
  async function listPosts(category = 'ALL') {
    return callGasApi('listPosts', { category }, 'POST');
  }

  async function createPost(postPayload) {
    return callGasApi('createPost', postPayload, 'POST');
  }

  async function addComment(commentPayload) {
    return callGasApi('addComment', commentPayload, 'POST');
  }

  async function deletePost(postId) {
    return callGasApi('deletePost', { postId }, 'POST');
  }

  async function listSchedules() {
    return callGasApi('listSchedules', {}, 'POST');
  }

  async function saveSchedule(schedulePayload) {
    return callGasApi('saveSchedule', schedulePayload, 'POST');
  }

  async function deleteSchedule(id) {
    return callGasApi('deleteSchedule', { id }, 'POST');
  }

  /* ==================== 4. 네이버 마이박스 API + 불러올 경로 저장 ==================== */
  function myboxHeaders(extra = {}) {
    return Object.assign({
      'Authorization': `Bearer ${MYBOX_PAT}`
    }, extra);
  }

  function fileToBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const result = String(reader.result || '');
        const commaIdx = result.indexOf(',');
        resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
      };
      reader.onerror = () => reject(new Error('파일 인코딩 실패'));
      reader.readAsDataURL(file);
    });
  }

  async function uploadFileToMyboxStudy(file, meta = {}) {
    const s = getSession();
    const fileName = file.name;
    const fileSize = Number(file.size || 0);
    const mimeType = file.type || 'application/octet-stream';
    const folderPath = meta.folderPath || MYBOX_FOLDER_PATH;

    let resourceId = '';
    let savedPath = `${folderPath.replace(/\/$/, '')}/${fileName}`;
    let uploadMode = '';

    // 1차: 브라우저에서 네이버 마이박스 Open API 직접 호출
    try {
      const createRes = await fetch(`${MYBOX_BASE_URL}/v1/drive/files`, {
        method: 'POST',
        headers: myboxHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          fileName,
          fileSize,
          isOverwrite: false
        })
      });

      if (createRes.ok) {
        const created = await createRes.json();
        if (created && created.uploadUrl) {
          const formData = new FormData();
          const sliceStart = created.offset && created.offset > 0 ? created.offset : 0;
          const payloadBlob = sliceStart > 0 ? file.slice(sliceStart) : file;
          formData.append('Filedata', payloadBlob, fileName);

          const upRes = await fetch(created.uploadUrl, {
            method: 'POST',
            headers: myboxHeaders(),
            body: formData
          });

          if (upRes.ok) {
            const upData = await upRes.json().catch(() => ({}));
            resourceId = String(upData.resourceId || upData.fileId || upData.id || '');
            if (upData.path) savedPath = String(upData.path);
            uploadMode = 'direct_mybox';
          }
        }
      }
    } catch (_) {
      // 브라우저 CORS 제한 시 2차 GAS 프록시로 자동 전환
    }

    // 2차: GAS 서버 프록시(UrlFetchApp)를 통한 Mybox 업로드
    if (!resourceId && isGasConfigured()) {
      const base64Data = await fileToBase64(file);
      const proxyRes = await callGasApi('proxyMyboxUpload', {
        fileName,
        mimeType,
        base64Data,
        folderPath,
        isOverwrite: false
      }, 'POST');

      if (!proxyRes || !proxyRes.ok) {
        throw new Error((proxyRes && proxyRes.error) || '네이버 마이박스 업로드에 실패했습니다.');
      }
      resourceId = String(proxyRes.resourceId || proxyRes.fileId || '');
      if (proxyRes.path) savedPath = String(proxyRes.path);
      uploadMode = 'gas_proxy_mybox';
    }

    if (!resourceId) {
      throw new Error('Mybox 리소스 ID를 발급받지 못했습니다. GAS_WEBAPP_URL 및 토큰을 확인해 주세요.');
    }

    // 나중에 다시 불러올 수 있도록 경로(path, folderPath)와 resourceId를 함께 기록
    const fileRecord = {
      id: resourceId,
      resourceId,
      fileId: resourceId,
      name: fileName,
      size: fileSize,
      mimeType,
      folderPath,
      path: savedPath,
      storage: 'naver_mybox',
      uploadMode,
      uploadedBy: (s && s.name) || meta.author || '스터디원',
      authorId: (s && s.userId) || '',
      isAnonymous: Boolean(meta.isAnonymous),
      category: meta.category || '스터디',
      createdAt: formatNow()
    };

    // user_data 시트의 mybox_files_index에도 경로 인덱스를 영구 저장
    const existingList = (await loadUserDataKey(MYBOX_INDEX_DATA_KEY)) || [];
    const nextList = [fileRecord].concat(
      Array.isArray(existingList) ? existingList.filter((x) => x.resourceId !== resourceId) : []
    );
    await saveUserDataKey(MYBOX_INDEX_DATA_KEY, nextList);

    return fileRecord;
  }

  async function getMyboxDownloadUrl(fileObj) {
    const fileId = String((fileObj && (fileObj.resourceId || fileObj.fileId || fileObj.id)) || '').trim();
    if (!fileId) return '';

    // 1차: 직접 조회
    try {
      const res = await fetch(`${MYBOX_BASE_URL}/v1/drive/files/${encodeURIComponent(fileId)}/download`, {
        method: 'GET',
        headers: myboxHeaders()
      });
      if (res.ok) {
        const data = await res.json();
        if (data && data.downloadUrl) {
          return String(data.downloadUrl).trim();
        }
      }
    } catch (_) {}

    // 2차: GAS 서버 프록시 조회
    if (isGasConfigured()) {
      const proxyRes = await callGasApi('proxyMyboxDownloadUrl', { fileId }, 'POST');
      if (proxyRes && proxyRes.ok && proxyRes.downloadUrl) {
        return String(proxyRes.downloadUrl).trim();
      }
    }

    return '';
  }

  async function renameMyboxResource(fileObj, newName) {
    const resourceId = String((fileObj && (fileObj.resourceId || fileObj.fileId || fileObj.id)) || '').trim();
    const cleanName = String(newName || '').trim();
    if (!resourceId || !cleanName) return { ok: false, error: '대상 파일 ID와 새 이름이 필요합니다.' };

    let done = false;
    try {
      const res = await fetch(`${MYBOX_BASE_URL}/v1/drive/resources/${encodeURIComponent(resourceId)}/rename`, {
        method: 'POST',
        headers: myboxHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ name: cleanName })
      });
      if (res.ok) done = true;
    } catch (_) {}

    if (!done && isGasConfigured()) {
      const proxyRes = await callGasApi('proxyMyboxRename', { resourceId, name: cleanName }, 'POST');
      if (!proxyRes || !proxyRes.ok) {
        return { ok: false, error: (proxyRes && proxyRes.error) || '이름 변경 실패' };
      }
      done = true;
    }

    // 경로 인덱스 내 이름 및 path 갱신
    const existingList = (await loadUserDataKey(MYBOX_INDEX_DATA_KEY)) || [];
    if (Array.isArray(existingList)) {
      const updated = existingList.map((item) => {
        if (item.resourceId !== resourceId) return item;
        const folder = item.folderPath || MYBOX_FOLDER_PATH;
        return Object.assign({}, item, {
          name: cleanName,
          path: `${folder.replace(/\/$/, '')}/${cleanName}`
        });
      });
      await saveUserDataKey(MYBOX_INDEX_DATA_KEY, updated);
    }

    return { ok: done, name: cleanName };
  }

  async function deleteMyboxResource(fileObj) {
    const resourceId = String((fileObj && (fileObj.resourceId || fileObj.fileId || fileObj.id)) || '').trim();
    if (!resourceId) return { ok: false, error: '대상 파일 ID가 필요합니다.' };

    let done = false;
    try {
      const res = await fetch(`${MYBOX_BASE_URL}/v1/drive/resources/${encodeURIComponent(resourceId)}`, {
        method: 'DELETE',
        headers: myboxHeaders()
      });
      if (res.ok) done = true;
    } catch (_) {}

    if (!done && isGasConfigured()) {
      const proxyRes = await callGasApi('proxyMyboxDelete', { resourceId }, 'POST');
      if (!proxyRes || !proxyRes.ok) {
        return { ok: false, error: (proxyRes && proxyRes.error) || '삭제 실패' };
      }
      done = true;
    }

    const existingList = (await loadUserDataKey(MYBOX_INDEX_DATA_KEY)) || [];
    if (Array.isArray(existingList)) {
      const filtered = existingList.filter((item) => item.resourceId !== resourceId);
      await saveUserDataKey(MYBOX_INDEX_DATA_KEY, filtered);
    }

    return { ok: done };
  }

  async function getSavedMyboxFileIndex() {
    const list = await loadUserDataKey(MYBOX_INDEX_DATA_KEY);
    return Array.isArray(list) ? list : [];
  }

  /* ==================== 공통 유틸 ==================== */
  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function toDateYmd(dt) {
    const d = dt instanceof Date ? dt : new Date(dt);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function formatNow() {
    const d = new Date();
    const ymd = toDateYmd(d);
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${ymd} ${hh}:${mm}`;
  }

  function showNotice(message, type = 'info', duration = 2600) {
    let host = document.getElementById('libToastHost');
    if (!host) {
      host = document.createElement('div');
      host.id = 'libToastHost';
      host.className = 'lib-toast-host';
      document.body.appendChild(host);
    }
    const toast = document.createElement('div');
    toast.className = `lib-toast ${type}`;
    toast.textContent = message;
    host.appendChild(toast);

    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transition = 'opacity 0.2s ease';
      setTimeout(() => toast.remove(), 220);
    }, duration);
  }

  window.ImyongHub = {
    getSession,
    saveSession,
    requireSessionOrRedirect,
    isGasConfigured,
    callGasApi,
    loginStudyUser,
    verifySessionWithServer,
    logout,
    changeMyPassword,
    loadUserDataKey,
    saveUserDataKey,
    listPosts,
    createPost,
    addComment,
    deletePost,
    listSchedules,
    saveSchedule,
    deleteSchedule,
    uploadFileToMyboxStudy,
    getMyboxDownloadUrl,
    renameMyboxResource,
    deleteMyboxResource,
    getSavedMyboxFileIndex,
    escapeHtml,
    toDateYmd,
    formatNow,
    showNotice
  };
})();
