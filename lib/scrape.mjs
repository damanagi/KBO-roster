// scrape.mjs — KBO 등록현황에서 LG 제외 9개 구단의 1군 말소를 Playwright로 수집.
// 날짜 '범위'를 받아(시작=종료면 당일) 한 브라우저 세션에서 날짜×구단을 순회한다.
// cmux(맥 앱)가 아니라 표준 Playwright라 어느 서버·PC에서나 동작한다.
import { chromium } from "playwright";

const URL = "https://www.koreabaseball.com/Player/Register.aspx";
export const MAX_RANGE_DAYS = 31; // 폭주 방지 상한

// LG(LG) 제외 9개 구단: [fnSearchChange 코드, 정식명, 라벨 식별 토큰]
export const TEAMS = [
  ["SS", "삼성 라이온즈", "삼성"],
  ["KT", "KT 위즈", "KT"],
  ["HT", "KIA 타이거즈", "KIA"],
  ["OB", "두산 베어스", "두산"],
  ["HH", "한화 이글스", "한화"],
  ["NC", "NC 다이노스", "NC"],
  ["LT", "롯데 자이언츠", "롯데"],
  ["SK", "SSG 랜더스", "SSG"],
  ["WO", "키움 히어로즈", "키움"],
];

// 브라우저 컨텍스트에서 실행: 현재 구단의 '말소' 표 파싱.
// "당일 1군 말소된 선수가 없습니다" placeholder 행은 셀이 1개뿐이라 자동으로 걸러진다.
function extractMalso() {
  const h4 = Array.from(document.querySelectorAll("h4")).find((e) => e.textContent.indexOf("등/말소") >= 0);
  const teamLabel = h4 ? h4.textContent.trim() : "";
  const out = [];
  document.querySelectorAll("h5").forEach((h) => {
    if (h.textContent.trim().indexOf("말소") < 0) return;
    let tbl = h.nextElementSibling;
    while (tbl && tbl.tagName !== "TABLE") tbl = tbl.nextElementSibling;
    if (!tbl) return;
    Array.from(tbl.querySelectorAll("tr")).slice(1).forEach((r) => {
      const c = Array.from(r.cells).map((x) => x.textContent.trim());
      if (c.length >= 2 && c[1]) out.push({ no: c[0], name: c[1], pos: c[2] || "", bat: c[3] || "", birth: c[4] || "", size: c[5] || "" });
    });
  });
  return { teamLabel, malso: out };
}

// "YYYY-MM-DD" 두 개 → ["YYYYMMDD", ...] (오름차순, 상한 적용). 잘못된 입력이면 []
export function enumerateDates(fromDash, toDash) {
  const re = /^\d{4}-\d{2}-\d{2}$/;
  if (!re.test(fromDash) || !re.test(toDash)) return [];
  let a = new Date(fromDash + "T00:00:00Z");
  let b = new Date(toDash + "T00:00:00Z");
  if (a > b) [a, b] = [b, a];
  const days = [];
  for (let t = a.getTime(); t <= b.getTime() && days.length < MAX_RANGE_DAYS; t += 86400000) {
    days.push(new Date(t).toISOString().slice(0, 10).replace(/-/g, ""));
  }
  return days;
}

// 날짜 범위 수집. 반환: { days:[{date,count}], events:[{date,teamCode,teamName,no,name,pos,birth}] }
export async function scrapeRange(fromDash, toDash) {
  const dates = enumerateDates(fromDash, toDash);
  if (!dates.length) throw new Error("날짜 범위가 올바르지 않습니다.");

  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ userAgent: "Mozilla/5.0" });
    await page.goto(URL, { waitUntil: "domcontentloaded", timeout: 30000 });

    const out = { days: [], events: [] };
    for (const ymd of dates) {
      const dash = `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}`;
      const dot = `${ymd.slice(0, 4)}.${ymd.slice(4, 6)}.${ymd.slice(6, 8)}`;
      let dayCount = 0;

      for (const [code, name, token] of TEAMS) {
        const sel = `a[href*="fnSearchChange('${code}')"]`;
        let parsed = { teamLabel: "", malso: [] };
        for (let attempt = 1; attempt <= 3; attempt++) {
          // 팀 클릭(=btnCalendarSelect 포스트백) 전에 조회 날짜를 세팅한다.
          await page.evaluate((d) => {
            const el = document.querySelector("[id$=hfSearchDate]");
            if (el) el.value = d;
          }, ymd);
          try {
            await page.waitForSelector(sel, { timeout: 8000 });
            // noWaitAfter: AJAX 부분갱신을 '네비게이션'으로 오인해 멈추는 것을 방지
            await page.click(sel, { noWaitAfter: true, timeout: 8000 });
          } catch (e) {
            await page.waitForTimeout(800);
            continue;
          }
          // 라벨이 목표 구단 & 화면 날짜가 목표 날짜가 될 때까지 대기(전환·날짜 동시 확인)
          await page
            .waitForFunction(
              (args) => {
                const h = Array.from(document.querySelectorAll("h4")).find((e) => e.textContent.indexOf("등/말소") >= 0);
                const teamOk = h && h.textContent.indexOf(args.tok) >= 0;
                const dateOk = Array.from(document.querySelectorAll("*")).some(
                  (e) => e.children.length === 0 && e.textContent.indexOf(args.dot) >= 0
                );
                return teamOk && dateOk;
              },
              { tok: token, dot },
              { timeout: 15000 }
            )
            .catch(() => {});
          await page.waitForTimeout(300);
          parsed = await page.evaluate(extractMalso);
          if (parsed.teamLabel && parsed.teamLabel.indexOf(token) >= 0) break;
          await page.waitForTimeout(700);
        }
        for (const pl of parsed.malso) {
          out.events.push({ date: dash, teamCode: code, teamName: name, no: pl.no, name: pl.name, pos: pl.pos, birth: pl.birth });
          dayCount++;
        }
      }
      out.days.push({ date: dash, count: dayCount });
    }
    return out;
  } finally {
    await browser.close();
  }
}
