# 기존 `Imyong_Study` 연동 가이드 (`index.html` · `study.html`)

아래 스니펫을 기존 저장소의 `index.html`과 `study.html`에 추가하면 로그인 상태가 `myeonjeob_login.html`과 자동 연동됩니다.

---

## 1. `index.html` (기존 로그인 화면) 추가 스니펫

1) 로그인 성공 처리 함수 내부에 아래 1줄을 추가해 토큰을 저장합니다 (이미 `imyong_study_token` 또는 `imyong_user`를 저장 중이라면 생략 가능):
```javascript
localStorage.setItem("imyong_study_token", JSON.stringify({
  id: userId,
  name: userName,
  loginAt: Date.now()
}));
```

2) 로그인 카드 하단에 **[면접 현장 체험]** 바로가기 버튼을 추가합니다:
```html
<a href="myeonjeob_login.html" class="btn-interview-entry" style="display:block;margin-top:12px;padding:11px;text-align:center;border:2px solid #181818;font-weight:700;text-decoration:none;">
  🎯 2026 사서교사 2차 면접·수업실연 현장 체험
</a>
```

---

## 2. `study.html` (학습 메인 화면) 추가 스니펫

상단 네비게이션이나 메뉴 영역에 아래 바로가기 버튼을 추가합니다:
```html
<a href="myeonjeob_login.html" style="display:inline-flex;align-items:center;gap:6px;padding:8px 14px;border:2px solid #181818;background:#111111;color:#ffffff;font-weight:700;text-decoration:none;border-radius:4px;">
  🏫 2차 심층면접 · 수업실연 현장 체험
</a>
```

---

## 3. 포함된 파일 목록

- `myeonjeob_login.html` : 로그인 게이트웨이 (`Imyong_Study` 토큰 자동 연동 + 공용 체험 모드 + 로그인 후 중앙 2버튼 선택 화면)
- `interview.html` : 3D 심층면접 현장 체험 (대기실 → 구상실 10분 → 면접실 10분 → 6대 루브릭 자가 채점)
- `teaching.html` : 3D 수업실연 현장 체험 (수업구상 15/20분 → 마우스·터치·텍스트 통합 칠판 15분 → 수업나눔 5대 루브릭)
- `styles.css` : 공통 스타일시트 (라이트/다크 테마, 고대비 모노크롬 UI, 칠판 툴바)
- `data.js` : `AUTH_CONFIG` 계정 설정, 2026 부산 비전·시책 22선, 구상·즉답 26문항, 수업실연 6선, 루브릭 데이터
- `storage-excel.js` : 토큰/세션 인증, 계정별 커스텀 질문·즐겨찾기 저장, 엑셀(`.xlsx`/`.csv`) 양방향 입출력·다중 지역 조회 엔진
- `scene-core.js` : `Three.js r128` 3D 시험장·교실 렌더링, 평가위원 애니메이션, Web Audio 효과음 엔진
- `interview-ui.js` : 심층면접 진행, 부산 시책 사전 드로어(실시간 검색·암기 모드), 커스텀 질문 추가, 루브릭 UI
- `chalkboard-demo.js` : 수업실연 진행 및 마우스·터치·텍스트 통합 칠판 캔버스 엔진
