# 임용 2차 대비 스터디 작업실 (`Imyong_Study`)

임용 2차 시험(심층면접·수업실연·스터디) 대비를 위한 통합 웹 워크스페이스입니다. Google 스프레드시트 및 Google Apps Script(`Code.gs`)와 연동되는 **스터디 협업 허브**와 **심층면접·수업실연 실전 연습 모듈**로 구성되어 있습니다.

- **서비스 주소:** https://nlasdnfkl2.github.io/Imyong_Study/

---

## 주요 기능

### 1. 스터디 협업 작업실 (`index.html`, `study.html`, `study-app.js`)
- **계정 인증 및 비밀번호 관리 (`index.html`, `users` 시트)**
  - 스터디원 빠른 선택 로그인 및 세션 토큰 기반 자동 인증
  - 초기 비밀번호(생일) 로그인 시 비밀번호 변경 강제 안내 및 비밀번호 변경 모달 제공
- **스터디 캘린더 및 회차 자동 증가 (`schedules` 시트)**
  - 월별 캘린더 조회 및 날짜별 일정 등록·편집·삭제
  - 특정 요일(일~토) 반복 일정 및 반복 종료일 설정 시 `1, 2, 3회차…` 자동 증가 지원
- **스터디 피드 & 질문 전용 탭 (`posts`, `comments` 시트)**
  - 말머리(`면접`, `수업실연`, `스터디`, `질문`, `잡담`) 필터링 및 회차·스터디 일정 링크 연결
  - 다중 파일 첨부·파일명 지정·멤버별(4인 + 공통) 구분 첨부 및 브라우저 내 파일 팝업 미리보기(`txt`, 이미지, 오디오, 비디오)
  - `@멘션` 자동완성, 공개 댓글 및 비밀 댓글(작성자·게시물 작성자 열람) 지원
  - **질문만 모아보기**: 면접 질문별 스터디원 4인 답변 작성 칸 및 개별 익명 피드백 제공
- **내 피드백 모음 & 개인 메모 (`user_data` 시트)**
  - 내가 받은 피드백 / 내가 남긴 피드백 / `@멘션`된 피드백 통합 조회
  - 비공개 개인 피드백 메모 및 빠른 초안용 임시 메모 관리
- **타이머 · 스톱워치**
  - 프리셋(1분·2분·2분 30초·3분·5분·10분) 타이머, 스톱워치, 랩 기록 및 큰 화면 모달 제공

### 2. 심층면접 · 수업실연 실전 연습 모듈 (`interview.html`, `teaching.html`)
- **심층면접 연습 (`myeonjeob_login.html`, `interview.html`, `interview-ui.js`, `data.js`)**
  - 면접 문항 및 `2026_sichaek.pdf`(2026 교육시책) 자료를 활용한 실전 면접 연습 UI
- **수업실연 및 판서 데모 (`teaching.html`, `chalkboard-demo.js`, `scene-core.js`)**
  - 수업실연 시나리오 진행 및 가상 칠판 판서 데모 지원
- **연습 기록 엑셀 저장 (`storage-excel.js`)**
  - 면접·수업실연 연습 데이터 및 기록을 엑셀 파일로 내보내기

---

## 프로젝트 구성

### 스터디 허브 (Google Apps Script 연동)
- `index.html` — 스터디원 로그인 및 세션 진입 화면
- `study.html` — 캘린더, 피드, 질문 모아보기, 내 피드백, 타이머, 개인 메모 메인 작업실
- `study-app-core.js` — 전역 상태, 세션 검증, GAS API 호출, 날짜·회차 계산, 캘린더 및 일정-질문 하위 연결 제어, 뷰 전환
- `study-app-feed.js` — 피드·피드 모아보기 렌더링, 게시물 작성/수정/삭제, 파일 스테이징 및 마이박스 업로드/미리보기, 댓글 및 @멘션, 개인 메모·임시 메모 제어
- `study-app-questions-media.js` — 현재 날짜 기준 질문 분류, 4인 답변 및 익명 피드백, 답변 크게 보기 팝업, 미답변 알림, OCR 모달, 즉석 음성 녹음 모달, 타이머·스톱워치 제어
- `common.js` — Google Apps Script API 통신, 세션 관리, 공통 유틸리티
- `common.css` — 스터디 허브 공통 스타일시트
- `Code.gs` — Google Apps Script 백엔드 (`users`, `user_data`, `posts`, `comments`, `schedules` 시트 관리 및 `doGet`/`doPost` 엔드포인트)

### 심층면접 · 수업실연 연습 모듈
- `myeonjeob_login.html` — 심층면접·수업실연 모듈 로그인 화면
- `interview.html` — 심층면접 실전 연습 화면
- `interview-ui.js` — 심층면접 연습 인터페이스 제어 스크립트
- `teaching.html` — 수업실연 및 판서 연습 화면
- `chalkboard-demo.js` — 칠판 판서 데모 스크립트
- `scene-core.js` — 면접·수업실연 시나리오 및 장면 전환 코어 로직
- `data.js` — 면접·수업실연 문항 및 연습 데이터
- `storage-excel.js` — 연습 기록 엑셀 저장·내보내기 모듈
- `styles.css` — 면접·수업실연 연습 모듈 전용 스타일시트
- `2026_sichaek.pdf` — 2026 교육시책 참고 PDF 자료

### 기타
- `README.md` — 프로젝트 안내 문서
- `LICENSE` — MIT License
