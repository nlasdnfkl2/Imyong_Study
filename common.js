(function () {
  const AUTH_STORAGE_KEY = 'libteacher_study_session_v1';
  const USERS_STORAGE_KEY = 'libteacher_study_users_v1';
  const USER_DATA_PREFIX = 'libteacher_study_data_v1_';
  const MYBOX_META_KEY = 'libteacher_mybox_files_v1';

  const MYBOX_PAT = 'mbx_pat_fe0bca5ee2f04738ac1f8a001fbb9d1c';
  const MYBOX_BASE_URL = 'https://open-api.mybox.naver.com';
  const MYBOX_FOLDER_PATH = '/study';

  const DEFAULT_MEMBERS = [
    { userId: '양승민', name: '양승민', password: '\u0030\u0031\u0030\u0035', role: 'member' },
    { userId: '박은정', name: '박은정', password: '\u0030\u0034\u0031\u0039', role: 'member' },
    { userId: '이인혜', name: '이인혜', password: '\u0030\u0032\u0030\u0035', role: 'member' },
    { userId: '문태양', name: '문태양', password: '\u0030\u0034\u0031\u0039', role: 'admin' }
  ];

  function loadUsers() {
    try {
      const raw = localStorage.getItem(USERS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length) return parsed;
      }
    } catch (_) {}
    try {
      localStorage.setItem(USERS_STORAGE_KEY, JSON.stringify(DEFAULT_MEMBERS));
    } catch (_) {}
    return DEFAULT_MEMBERS.slice();
  }

  function getSession() {
    try {
      const raw = localStorage.getItem(AUTH_STORAGE_KEY);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch (_) {
      return null;
    }
  }

  function saveSession(sessionObj) {
    try {
      localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(sessionObj));
    } catch (_) {}
  }

  function requireSessionOrRedirect() {
    const s = getSession();
    if (!s || !s.name) {
      window.location.href = 'index.html';
      return null;
    }
    return s;
  }

  function logout() {
    try {
      localStorage.removeItem(AUTH_STORAGE_KEY);
    } catch (_) {}
    window.location.href = 'index.html';
  }

  async function loginStudyUser(idOrName, password) {
    const key = String(idOrName || '').trim().toLowerCase();
    const pw = String(password || '').trim();
    const users = loadUsers();

    const matched = users.find((u) =>
      String(u.userId || '').trim().toLowerCase() === key ||
      String(u.name || '').trim().toLowerCase() === key
    );

    if (!matched || String(matched.password) !== pw) {
      return { ok: false, error: '이름/아이디 또는 비밀번호가 일치하지 않습니다.' };
    }

    const sessionObj = {
      mode: 'user',
      canSave: true,
      token: `local_${Date.now()}`,
      userId: matched.userId,
      name: matched.name,
      role: matched.role || 'member',
      user: matched
    };
    saveSession(sessionObj);
    return { ok: true, user: sessionObj };
  }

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

  function getUserStorageKey(key) {
    const s = getSession();
    const owner = (s && (s.userId || s.name)) || 'anonymous';
    return `${USER_DATA_PREFIX}${owner}_${key}`;
  }

  async function loadUserDataKey(key) {
    try {
      const raw = localStorage.getItem(getUserStorageKey(key));
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  }

  async function saveUserDataKey(key, value) {
    try {
      localStorage.setItem(getUserStorageKey(key), JSON.stringify(value));
    } catch (_) {}
  }

  /* ==================== 네이버 마이박스 Open API 연동 ==================== */
  function loadMyboxRegistry() {
    try {
      const raw = localStorage.getItem(MYBOX_META_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch (_) {
      return {};
    }
  }

  function saveMyboxRegistry(reg) {
    try {
      localStorage.setItem(MYBOX_META_KEY, JSON.stringify(reg));
    } catch (_) {}
  }

  function myboxHeaders(extra = {}) {
    return Object.assign({
      'Authorization': `Bearer ${MYBOX_PAT}`
    }, extra);
  }

  async function createMyboxUploadUrl(fileName, fileSize, options = {}) {
    const body = {
      fileName: String(fileName),
      fileSize: Math.max(0, Number(fileSize || 0)),
      isOverwrite: Boolean(options.isOverwrite)
    };
    if (options.parentId) body.parentId = options.parentId;
    if (options.resume) {
      body.resume = true;
      if (options.modifiedTime) body.modifiedTime = options.modifiedTime;
    }

    const res = await fetch(`${MYBOX_BASE_URL}/v1/drive/files`, {
      method: 'POST',
      headers: myboxHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(body)
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Mybox 업로드 URL 생성 실패 (${res.status}): ${errText}`);
    }
    return res.json();
  }

  async function uploadFileToMyboxStudy(file, meta = {}) {
    const fileName = file.name;
    const fileSize = Number(file.size || 0);
    const localId = `mbx_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    let myboxResourceId = localId;
    let uploadedOk = false;
    let uploadUrlUsed = '';

    try {
      const created = await createMyboxUploadUrl(fileName, fileSize, { isOverwrite: false });
      if (created && created.uploadUrl) {
        uploadUrlUsed = created.uploadUrl;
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
          uploadedOk = true;
          try {
            const upJson = await upRes.json();
            if (upJson && (upJson.resourceId || upJson.fileId || upJson.id)) {
              myboxResourceId = String(upJson.resourceId || upJson.fileId || upJson.id);
            }
          } catch (_) {}
        }
      }
    } catch (_) {}

    let dataUrl = '';
    if (fileSize <= 3 * 1024 * 1024) {
      try {
        dataUrl = await new Promise((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
          reader.onerror = () => resolve('');
          reader.readAsDataURL(file);
        });
      } catch (_) {}
    }

    const record = {
      id: myboxResourceId,
      resourceId: myboxResourceId,
      name: fileName,
      size: fileSize,
      mimeType: file.type || '',
      folderPath: MYBOX_FOLDER_PATH,
      uploadedToMybox: uploadedOk,
      uploadUrl: uploadUrlUsed,
      dataUrl,
      uploadedBy: meta.author || (getSession() && getSession().name) || '스터디원',
      isAnonymous: Boolean(meta.isAnonymous),
      category: meta.category || '일반',
      createdAt: formatNow()
    };

    const reg = loadMyboxRegistry();
    reg[record.id] = record;
    saveMyboxRegistry(reg);

    return record;
  }

  async function getMyboxDownloadUrl(fileObj) {
    const id = fileObj && (fileObj.resourceId || fileObj.id);
    const reg = loadMyboxRegistry();
    const stored = id && reg[id] ? reg[id] : null;

    if (id && !String(id).startsWith('mbx_') && !String(id).startsWith('file_')) {
      try {
        const res = await fetch(`${MYBOX_BASE_URL}/v1/drive/files/${encodeURIComponent(id)}/download`, {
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
    }

    if (stored && stored.dataUrl) return stored.dataUrl;
    if (fileObj && fileObj.dataUrl) return fileObj.dataUrl;
    if (fileObj && fileObj.url) return fileObj.url;
    return '';
  }

  async function renameMyboxResource(fileObj, newName) {
    const id = fileObj && (fileObj.resourceId || fileObj.id);
    if (id && !String(id).startsWith('mbx_') && !String(id).startsWith('file_')) {
      try {
        await fetch(`${MYBOX_BASE_URL}/v1/drive/resources/${encodeURIComponent(id)}/rename`, {
          method: 'POST',
          headers: myboxHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ name: String(newName) })
        });
      } catch (_) {}
    }

    if (id) {
      const reg = loadMyboxRegistry();
      if (reg[id]) {
        reg[id].name = String(newName);
        saveMyboxRegistry(reg);
      }
    }
    return { ok: true, name: String(newName) };
  }

  async function deleteMyboxResource(fileObj) {
    const id = fileObj && (fileObj.resourceId || fileObj.id);
    if (id && !String(id).startsWith('mbx_') && !String(id).startsWith('file_')) {
      try {
        await fetch(`${MYBOX_BASE_URL}/v1/drive/resources/${encodeURIComponent(id)}`, {
          method: 'DELETE',
          headers: myboxHeaders()
        });
      } catch (_) {}
    }

    if (id) {
      const reg = loadMyboxRegistry();
      delete reg[id];
      saveMyboxRegistry(reg);
    }
    return { ok: true };
  }

  function getAllMyboxFiles() {
    const reg = loadMyboxRegistry();
    return Object.values(reg).sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  }

  window.ImyongHub = {
    getSession,
    saveSession,
    requireSessionOrRedirect,
    logout,
    loginStudyUser,
    escapeHtml,
    toDateYmd,
    formatNow,
    showNotice,
    loadUserDataKey,
    saveUserDataKey,
    createMyboxUploadUrl,
    uploadFileToMyboxStudy,
    getMyboxDownloadUrl,
    renameMyboxResource,
    deleteMyboxResource,
    getAllMyboxFiles
  };
})();
