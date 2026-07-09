# KBO 타구단 말소 현황 — 데모 웹앱

LG 제외 9개 구단의 **당일 1군 말소 선수**를 수집하고, 각 선수의 **말소 사유를 웹검색으로 조사**해 화면에 표로 보여주고 **CSV로 추출**하는 데모 웹앱.

팀 담당자가 **자기 PC에서 실행**하고, **자기 Anthropic API 키**만 넣으면 되도록 설계됐습니다. 구글 시트·클로드코드·별도 인증이 필요 없습니다.

## 무엇을 보여주나

1. **날짜 지정 조회** → 원하는 날짜 선택(오늘/과거 특정일 모두 가능, 데일리 고정 아님) → 9개 구단 수집(약 30초) → 선수별 사유 조사(네이버 뉴스 등 웹검색) → 표에 실시간 채워짐 → **CSV 추출**.
2. **샘플 미리보기** → API 키 없이 예시 결과(실제 하루치)로 화면·CSV를 바로 확인.

사유 근거가 없으면 **'미확인'** 으로 정직하게 표기하고, 사유를 지어내지 않습니다.

## 동작 구조

```
브라우저(화면)
   │  API 키 입력(브라우저 localStorage에만 저장)
   ▼
Node 서버(로컬)
   ├ /api/scrape  KBO 등록현황 수집  →  Playwright 헤드리스 브라우저
   ├ /api/enrich  선수 1명 사유 조사 →  Anthropic 웹검색 툴(팀 API 키, 모델 claude-sonnet-5)
   └ /api/sample  예시 결과(키 불필요)
```

- 브라우저 자동화는 표준 **Playwright**라 맥·윈도우 어디서나 동작(맥 전용 앱 불필요).
- 사유 조사는 **Anthropic 웹검색 API**라 별도 크롤러가 필요 없습니다. 키는 서버에 저장되지 않고 조사 요청에만 사용됩니다.

## 실행 방법

전제: Node.js 18+ 설치.

```bash
cd kbo-malso-webapp
npm install          # 최초 1회 (Playwright 크로미엄 자동 설치 포함)
npm start            # http://localhost:3939
```

브라우저로 `http://localhost:3939` 접속 → API 키 입력 → 조회.

- 포트 변경: `PORT=8080 npm start`
- 모델 변경: `KBO_MODEL=claude-opus-4-8 npm start` (기본 claude-sonnet-5)

## API 키

- console.anthropic.com 에서 발급한 `sk-ant-...` 키.
- 하루 조회량이 선수 몇 명 수준이라 비용은 소액입니다(웹검색 몇 회 × 선수 수).

## 배포

이 앱은 두 모드로 동작합니다.

- **로컬(풀기능)**: `npm start` → 실시간 수집 + 사유조사 + 표/CSV 전부 동작.
- **정적 데모(공유 링크)**: `public/`만 정적 호스팅하면 **UI·샘플·CSV**를 링크로 보여줄 수 있습니다. 단 실시간 조회는 서버(Playwright)가 필요해 정적 호스팅에선 '데모 모드'로 안내됩니다.

**Netlify(정적 데모)**: `netlify.toml`이 `public/`를 배포하도록 설정돼 있습니다. GitHub 레포를 Netlify에 연결하거나 `netlify deploy --prod --dir public` 으로 올리면 공유 링크가 생깁니다. (실시간 조회 버튼은 데모 링크에서 비활성 안내됩니다.)

**실시간 라이브를 URL로 원하면 Railway 등 Node 호스팅**에 `node server.mjs`를 올리면 됩니다(Playwright 지원). Netlify 서버리스로는 헤드리스 브라우저를 돌릴 수 없습니다.

## 다음 단계(운영 시)

이 데모는 사람이 버튼을 눌러 조회하는 형태입니다. 실제 배포에서는 **매일 자동 실행(스케줄)** 로 확장하고, 결과를 저장·알림하도록 손볼 수 있습니다. 수집·사유조사·표/CSV 로직은 그대로 재사용됩니다.

## 구성

```
kbo-malso-webapp/
├── server.mjs            # Express: /api/scrape · /api/enrich · /api/sample
├── lib/
│   ├── scrape.mjs        # Playwright로 9개 구단 당일 말소 수집
│   └── enrich.mjs        # Anthropic 웹검색으로 사유 조사(택소노미·근거규칙)
├── public/               # index.html · app.js · styles.css (라이트/다크, CSV 추출)
├── data/sample.json      # 미리보기용 예시(실제 하루치)
└── package.json
```
