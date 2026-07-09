// enrich.mjs — 선수 1명의 1군 말소 사유를 Anthropic 웹검색 툴로 근거 기반 조사.
// 브라우저 불필요: Claude가 서버측에서 네이버 뉴스 등을 검색·요약한다.
import Anthropic from "@anthropic-ai/sdk";

export const REASON_TAXONOMY = [
  "부상/재활",
  "엔트리 조정(2군)",
  "부진/컨디션 난조",
  "군 입대/사회복무",
  "개인 사정",
  "방출/웨이버",
  "외국인 교체/대체",
  "질병(코로나 등)",
  "기타",
  "미확인",
];

const MODEL = process.env.KBO_MODEL || "claude-sonnet-5"; // 하루 ~7명이라 Sonnet이면 비용 미미

function buildPrompt(p) {
  return [
    `너는 KBO 야구 담당 리서처다. 아래 선수의 '1군 말소 사유'를 한국 야구뉴스(네이버 스포츠 등)에서 검색해 확인하라.`,
    ``,
    `선수: ${p.teamName} 등번호 ${p.no} ${p.name} (${p.pos || "포지션미상"}), 생년월일 ${p.birth || "미상"}`,
    `${p.date || "최근"} 1군 엔트리에서 말소되었다(말소일 = ${p.date || "미상"}). 말소일 전후 3일 내 기사를 우선한다.`,
    `동명이인 방어: 기사 속 인물이 이 구단·포지션과 맞는지 확인 후 채택한다.`,
    ``,
    `사유 분류는 반드시 다음 중 하나: ${REASON_TAXONOMY.join(" / ")}`,
    ``,
    `규칙(엄격): 사유·인용문·URL을 절대 지어내지 마라. 근거 기사를 못 찾으면 status="미확인", reasonCategory="미확인".`,
    `status="확인"은 evidenceQuote(기사 원문 인용 1개)와 sources[0].url이 둘 다 있을 때만.`,
    `정황상 추정이면 confidence="낮음"이고 reasonDetail 끝에 "(추정)"을 붙여라.`,
    ``,
    `조사를 마친 뒤, 다른 말 없이 아래 JSON '하나만' \`\`\`json 코드펜스로 감싸 출력하라:`,
    `{`,
    `  "reasonCategory": "<택소노미 중 하나>",`,
    `  "reasonDetail": "<한 문장 요약>",`,
    `  "evidenceQuote": "<기사 원문 직접 인용 1개, 없으면 빈 문자열>",`,
    `  "status": "확인" 또는 "미확인",`,
    `  "confidence": "높음" | "중간" | "낮음",`,
    `  "sources": [{"title":"...","url":"https://...","outlet":"언론사"}]`,
    `}`,
  ].join("\n");
}

function extractJson(text) {
  // ```json ... ``` 우선, 없으면 마지막 {...} 블록
  const fence = text.match(/```json\s*([\s\S]*?)```/i) || text.match(/```\s*([\s\S]*?)```/);
  let raw = fence ? fence[1] : null;
  if (!raw) {
    const s = text.lastIndexOf("{");
    const e = text.lastIndexOf("}");
    if (s >= 0 && e > s) raw = text.slice(s, e + 1);
  }
  if (!raw) throw new Error("JSON 응답을 찾지 못함");
  return JSON.parse(raw);
}

export async function enrichPlayer(apiKey, p) {
  const client = new Anthropic({ apiKey });
  const resp = await client.messages.create({
    model: MODEL,
    max_tokens: 2500,
    thinking: { type: "adaptive" },
    tools: [{ type: "web_search_20260209", name: "web_search", max_uses: 5 }],
    messages: [{ role: "user", content: buildPrompt(p) }],
  });

  const text = resp.content.filter((b) => b.type === "text").map((b) => b.text).join("\n");
  let j;
  try {
    j = extractJson(text);
  } catch (e) {
    return { ...p, reasonCategory: "미확인", reasonDetail: "응답 파싱 실패", status: "미확인", confidence: "낮음", evidenceQuote: "", sources: [] };
  }
  // 계약 정합화: 미확인이면 분류도 미확인, 근거 없는 '확인'은 강등
  if (j.status !== "확인") j.reasonCategory = "미확인";
  if (j.status === "확인" && (!j.evidenceQuote || !(j.sources && j.sources[0] && j.sources[0].url))) {
    j.status = "미확인";
    j.reasonCategory = "미확인";
    j.confidence = "낮음";
  }
  if (!REASON_TAXONOMY.includes(j.reasonCategory)) j.reasonCategory = "기타";
  return {
    date: p.date || new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10),
    teamName: p.teamName,
    no: p.no,
    name: p.name,
    pos: p.pos || "",
    reasonCategory: j.reasonCategory,
    reasonDetail: j.reasonDetail || "",
    status: j.status,
    confidence: j.confidence || "",
    evidenceQuote: j.evidenceQuote || "",
    sources: Array.isArray(j.sources) ? j.sources : [],
  };
}
