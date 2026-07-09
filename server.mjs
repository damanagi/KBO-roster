// server.mjs — 데모 웹앱 백엔드.
// /api/scrape : 9개 구단 당일 말소 수집(Playwright) — 빠름(~30초)
// /api/enrich : 선수 1명 사유 조사(Anthropic 웹검색, 팀 API 키) — 프론트가 선수별로 호출
// /api/sample : 오늘 실제 7명 결과(미리보기, 키 불필요)
import express from "express";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { scrapeRange, MAX_RANGE_DAYS } from "./lib/scrape.mjs";
import { enrichPlayer } from "./lib/enrich.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const app = express();
app.use(express.json({ limit: "1mb" }));
app.use(express.static(join(__dirname, "public")));

app.get("/api/health", (_req, res) => res.json({ ok: true, live: true }));

app.get("/api/sample", (_req, res) => {
  try {
    res.json(JSON.parse(readFileSync(join(__dirname, "data/sample.json"), "utf8")));
  } catch (e) {
    res.status(500).json({ error: "샘플 데이터를 읽지 못했습니다." });
  }
});

app.post("/api/scrape", async (req, res) => {
  // { from, to } "YYYY-MM-DD" (from=to 이면 당일). 하위호환: { date } 단일도 허용.
  let { from, to, date } = req.body || {};
  if (date && !from) from = to = date;
  const re = /^\d{4}-\d{2}-\d{2}$/;
  if (!re.test(from || "") || !re.test(to || "")) return res.status(400).json({ error: "시작일·종료일(YYYY-MM-DD)이 필요합니다." });
  try {
    const { days, events } = await scrapeRange(from, to);
    res.json({ from, to, days, count: events.length, events, maxDays: MAX_RANGE_DAYS });
  } catch (e) {
    res.status(500).json({ error: "수집 실패: " + e.message });
  }
});

app.post("/api/enrich", async (req, res) => {
  const { apiKey, player } = req.body || {};
  if (!apiKey) return res.status(400).json({ error: "Anthropic API 키가 필요합니다." });
  if (!player || !player.name) return res.status(400).json({ error: "선수 정보가 필요합니다." });
  try {
    const row = await enrichPlayer(apiKey, player);
    res.json(row);
  } catch (e) {
    const msg = e.status === 401 ? "API 키가 유효하지 않습니다." : "조사 오류: " + e.message;
    res.status(e.status === 401 ? 401 : 500).json({ error: msg });
  }
});

const PORT = process.env.PORT || 3939;
app.listen(PORT, () => console.log(`KBO 말소 데모: http://localhost:${PORT}`));
