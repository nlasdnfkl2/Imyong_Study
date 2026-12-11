/* 임용 2차 대비 LibTEACHER+ 공통 모듈: 스터디 멤버 인증, 공유 피드·피드백·메모 스토어, 네이버 MYBOX(/study) 연동 */
(function () {
  if (window.ImyongHub) return;

  const SESSION_KEY = 'imyong2_session_v1';
  const STORE_KEY = 'imyong2_shared_store_v1';
  const MYBOX_TOKEN = 'mbx_pat_fe0bca5ee2f04738ac1f8a001fbb9d1c';
  const MYBOX_API_BASE = 'https://open-api.mybox.naver.com/v1/drive';
  const STUDY_FOLDER_NAME = 'study';

  const STUDY_MEMBERS = [
    { name: '양승민', code: '0105', role: '스터디원', tag: '#0105' },
    { name: '박은정', code: '0419', role: '스터디원', tag: '#0419' },
    { name: '이인혜', code: '0205', role: '스터디원', tag: '#0205' },
    { name: '문태양', code: '0419', role: '스터디원', tag: '#0419' }
  ];

  const DEFAULT_STORE = {
    posts: [
      {
        id: 'post_init_1',
        author: '양승민',
        isAnonymous: false,
        category: '면접',
        title: '2차 심층면접 3분 답변 구조 연습',
        content: '상황 제시 → 핵심 가치/정책 근거 → 학교도서관·수업 적용 → 마무리 순으로 2분 30초 내 정리 연습했습니다. 피드백 부탁드려요!',
        files: [],
        createdAt: '2026-12-11 09:30',
        comments: [
          {
            id: 'cmt_1',
            author: '문태양',
            isAnonymous: true,
            isSecret: false,
            text: '적용 사례가 구체적이라 흐름이 자연스러웠습니다. 마지막 한 문장 요약만 더 짧게 끊으면 좋아요!',
            createdAt: '2026-12-11 09:42'
          },
          {
            id: 'cmt_2',
            author: '박은정',
            isAnonymous: false,
            isSecret: true,
            text: '(비밀 피드백) 답변 중반에 말끝 흐림이 한 번 있었어요. 키워드 메모를 3단어로 줄여보세요.',
            createdAt: '2026-12-11 09:50'
          }
        ]
      },
      {
        id: 'post_init_2',
        author: '이인혜',
        isAnonymous: true,
        category: '스터디',
        title: '수업실연 지도안 및 탐구 활동지 초안 공유',
        content: '정보활용교육(Big6) 연계 지도안 초안입니다. 스터디 파일 첨부란에 자료를 올려두었습니다.',
        files: [
          {
            id: 'file_sample_1',
            name: 'Big6_도서관활용수업_지도안_초안.pdf',
            size: 482300,
            folderPath: '/study',
            resourceId: '',
            uploadedBy: '이인혜',
            isAnonymous: true,
            createdAt: '2026-12-11 10:15'
          }
        ],
        createdAt: '2026-12-11 10:15',
        comments: []
      }
    ],
    feedbacks: [
      {
        id: 'fb_1',
        targetMember: '양승민',
        author: '문태양',
        isAnonymous: true,
        category: '면접',
        text: '질문 의도 파악이 빠르고, 교육과정·독서교육 연결이 명확합니다.',
        createdAt: '2026-12-11 10:20'
      },
      {
        id: 'fb_2',
        targetMember: '박은정',
        author: '이인혜',
        isAnonymous: false,
        category: '수업실연',
        text: '판서·발문 전환 타이밍이 좋고 학생 참여 유도 멘트가 매끄러웠습니다.',
        createdAt: '2026-12-11 10:40'
      }
    ],
    memos: [
      {
        id: 'memo_1',
        owner: '문태양',
        title: '심층면접 체크리스트',
        body: '- 시선 처리: 면접관 고르게\n- 시간 배분: 2분 30초 목표\n- 핵심 키워드: 협력수업, 정보리터러시, 독서생태계',
        updatedAt: '2026-12-11 11:00'
      }
    ],
    myboxLog: []
  };

  function showNotice(message, type = 'info', duration = 3200) {
    let container = document.querySelector('.lib-toast-container');
    if (!container) {
      container = document.createElement('div');
      container.className = 'lib-toast-container';
      document.body.appendChild(container);
    }
    const toast = document.createElement('div');
    toast.className = `lib-toast is-${type}`;
    toast.innerHTML = `<span>${escapeHtml(message)}</span>`;
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.textContent = '×';
    closeBtn.style.cssText = 'background:#fff;border:2px solid #111;width:22px;height:22px;font-weight:900;cursor:pointer;';
    closeBtn.onclick = () => toast.remove();
    toast.appendChild(closeBtn);
    container.appendChild(toast);
    if (duration > 0) setTimeout(() => toast.remove(), duration);
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatNow() {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function authenticateMember(name, code) {
    const cleanName = String(name || '').trim();
    const cleanCode = String(code || '').trim();
    const found = STUDY_MEMBERS.find(
      (m) => m.name === cleanName && m.code === cleanCode
    );
    if (!found) {
      return { ok: false, error: '등록된 스터디원 이름 또는 4자리 인증번호가 일치하지 않습니다.' };
    }
    const session = {
      name: found.name,
      code: found.code,
      role: found.role,
      loginAt: formatNow()
    };
    localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    return { ok: true, session };
  }

  function getSession() {
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || !parsed.name) return null;
      return parsed;
    } catch (_) {
      return null;
    }
  }

  function requireSessionOrRedirect() {
    const s = getSession();
    if (!s) {
      window.location.replace('login.html');
      return null;
    }
    return s;
  }

  function logout() {
    localStorage.removeItem(SESSION_KEY);
    window.location.href = 'login.html';
  }

  function loadStore() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (!raw) {
        localStorage.setItem(STORE_KEY, JSON.stringify(DEFAULT_STORE));
        return JSON.parse(JSON.stringify(DEFAULT_STORE));
      }
      const parsed = JSON.parse(raw);
      return {
        posts: Array.isArray(parsed.posts) ? parsed.posts : DEFAULT_STORE.posts,
        feedbacks: Array.isArray(parsed.feedbacks) ? parsed.feedbacks : DEFAULT_STORE.feedbacks,
        memos: Array.isArray(parsed.memos) ? parsed.memos : DEFAULT_STORE.memos,
        myboxLog: Array.isArray(parsed.myboxLog) ? parsed.myboxLog : []
      };
    } catch (_) {
      return JSON.parse(JSON.stringify(DEFAULT_STORE));
    }
  }

  function saveStore(store) {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(store));
      return true;
    } catch (_) {
      showNotice('로컬 저장 공간이 부족합니다.', 'err');
      return false;
    }
  }

  /* 네이버 MYBOX Open API 헬퍼 (루트 / study 폴더 기준) */
  async function myboxRequest(path, options = {}) {
    const headers = Object.assign(
      { Authorization: `Bearer ${MYBOX_TOKEN}` },
      options.headers || {}
    );
    const res = await fetch(`${MYBOX_API_BASE}${path}`, Object.assign({}, options, { headers }));
    return res;
  }

  async function ensureStudyFolderId() {
    try {
      const res = await myboxRequest('/resources?parentId=root');
      if (!res.ok) return null;
      const data = await res.json();
      const children = Array.isArray(data.items) ? data.items : (Array.isArray(data.resources) ? data.resources : []);
      const studyDir = children.find(
        (item) => (item.type === 'folder' || item.isFolder) && String(item.name).toLowerCase() === STUDY_FOLDER_NAME
      );
      if (studyDir && (studyDir.resourceId || studyDir.id)) {
        return studyDir.resourceId || studyDir.id;
      }
      const createRes = await myboxRequest('/folders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: STUDY_FOLDER_NAME, parentId: 'root' })
      });
      if (createRes.ok) {
        const created = await createRes.json();
        return created.resourceId || created.id || null;
      }
    } catch (_) {}
    return null;
  }

  async function uploadFileToMyboxStudy(file, meta = {}) {
    const store = loadStore();
    const record = {
      id: `file_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      name: file.name,
      size: file.size || 0,
      folderPath: '/study',
      resourceId: '',
      uploadUrl: '',
      uploadedBy: meta.author || '익명',
      isAnonymous: Boolean(meta.isAnonymous),
      category: meta.category || '스터디',
      createdAt: formatNow(),
      cloudStatus: 'local-indexed'
    };

    try {
      const parentId = await ensureStudyFolderId();
      const bodyPayload = {
        fileName: file.name,
        fileSize: Math.max(0, Number(file.size || 0)),
        isOverwrite: true
      };
      if (parentId) bodyPayload.parentId = parentId;

      const createRes = await myboxRequest('/files', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(bodyPayload)
      });

      if (createRes.ok) {
        const info = await createRes.json();
        record.uploadUrl = info.uploadUrl || '';
        record.resourceId = info.resourceId || info.fileId || '';

        if (info.uploadUrl) {
          const formData = new FormData();
          formData.append('Filedata', file, file.name);
          const upRes = await fetch(info.uploadUrl, {
            method: 'POST',
            body: formData
          });
          if (upRes.ok) {
            record.cloudStatus = 'mybox-uploaded';
          }
        }
      }
    } catch (_) {
      // 브라우저 CORS 등으로 직접 전송 실패 시 메타데이터 기록 유지
    }

    store.myboxLog.unshift(record);
    saveStore(store);
    return record;
  }

  async function getMyboxDownloadUrl(fileItem) {
    if (fileItem && fileItem.resourceId) {
      try {
        const res = await myboxRequest(`/files/${encodeURIComponent(fileItem.resourceId)}/download`);
        if (res.ok) {
          const data = await res.json();
          if (data && data.downloadUrl) return data.downloadUrl;
        }
      } catch (_) {}
    }
    return '';
  }

  async function renameMyboxResource(fileItem, newName) {
    const cleanName = String(newName || '').trim();
    if (!cleanName) return { ok: false, error: '새 파일명을 입력하세요.' };

    if (fileItem && fileItem.resourceId) {
      try {
        const res = await myboxRequest(`/resources/${encodeURIComponent(fileItem.resourceId)}/rename`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: cleanName })
        });
        if (res.ok) {
          return { ok: true, name: cleanName };
        }
      } catch (_) {}
    }
    return { ok: true, name: cleanName, localOnly: true };
  }

  async function deleteMyboxResource(fileItem) {
    if (fileItem && fileItem.resourceId) {
      try {
        const res = await myboxRequest(`/resources/${encodeURIComponent(fileItem.resourceId)}`, {
          method: 'DELETE'
        });
        if (res.status === 204 || res.ok) {
          return { ok: true };
        }
      } catch (_) {}
    }
    return { ok: true, localOnly: true };
  }

  window.ImyongHub = {
    STUDY_MEMBERS,
    MYBOX_TOKEN,
    authenticateMember,
    getSession,
    requireSessionOrRedirect,
    logout,
    loadStore,
    saveStore,
    showNotice,
    escapeHtml,
    formatNow,
    uploadFileToMyboxStudy,
    getMyboxDownloadUrl,
    renameMyboxResource,
    deleteMyboxResource
  };
})();
