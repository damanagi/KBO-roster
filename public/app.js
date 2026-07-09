const $ = (s) => document.querySelector(s);
const tbody = $("#resultTable tbody");
let currentRows = [];

// ---- 테마 ----
const themeBtn = $("#themeBtn");
themeBtn.addEventListener("click", () => {
  const cur = document.documentElement.getAttribute("data-theme");
  const next = cur === "dark" ? "light" : "dark";
  document.documentElement.setAttribute("data-theme", next);
  localStorage.setItem("kbo_theme", next);
});
const savedTheme = localStorage.getItem("kbo_theme");
if (savedTheme) document.documentElement.setAttribute("data-theme", savedTheme);

// ---- API 키 ----
const keyInput = $("#apiKey");
keyInput.value = localStorage.getItem("kbo_apikey") || "";
$("#saveKey").addEventListener("click", () => {
  localStorage.setItem("kbo_apikey", keyInput.value.trim());
  setStatus("키를 이 브라우저에 저장했습니다.");
});

function setStatus(msg) { $("#status").textContent = msg || ""; }

// ---- 실행 모드 감지: 로컬(백엔드 있음)=live / 정적 배포(Netlify)=demo ----
let MODE = "live";
(async () => {
  try {
    const r = await fetch("/api/health");
    if (r.ok && (await r.json()).live) { MODE = "live"; return; }
  } catch (e) {}
  MODE = "demo";
  const b = $("#banner");
  b.textContent = "공유 데모(샘플) 모드입니다. 이 링크에서는 아래 ‘샘플 미리보기’로 화면·표·CSV 형태를 확인하세요. 실시간 조회(수집+사유조사)는 로컬 실행 또는 Node 호스팅에서 동작합니다.";
  b.classList.remove("hidden");
})();

// 기간 기본값 = 오늘(KST) ~ 오늘
const fromInput = $("#fromInput");
const toInput = $("#toInput");
const kstToday = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
fromInput.max = kstToday;
toInput.max = kstToday;
fromInput.value = localStorage.getItem("kbo_from") || kstToday;
toInput.value = localStorage.getItem("kbo_to") || kstToday;
fromInput.addEventListener("change", () => localStorage.setItem("kbo_from", fromInput.value));
toInput.addEventListener("change", () => localStorage.setItem("kbo_to", toInput.value));

function badge(status) {
  if (status === "확인") return '<span class="badge ok">확인</span>';
  if (status === "미확인") return '<span class="badge warn">미확인</span>';
  return '<span class="badge busy">조사 중…</span>';
}

function sourcesHtml(row) {
  if (row.status === "조사중") return "—";
  const q = row.evidenceQuote ? `<div>“${escapeHtml(row.evidenceQuote)}”</div>` : "";
  const links = (row.sources || [])
    .filter((s) => s && s.url)
    .map((s) => `<a href="${escapeAttr(s.url)}" target="_blank" rel="noopener">${escapeHtml(s.outlet || s.title || "출처")}</a>`)
    .join(" · ");
  return q + (links ? `<div>${links}</div>` : row.status === "미확인" ? '<div class="meta">근거 미발견</div>' : "");
}

function rowHtml(r, i) {
  return `<tr data-i="${i}">
    <td>${escapeHtml(r.date || "")}</td>
    <td>${escapeHtml(r.teamName)}</td>
    <td>${escapeHtml(r.no)}</td>
    <td>${escapeHtml(r.name)}</td>
    <td>${escapeHtml(r.pos || "")}</td>
    <td>${escapeHtml(r.reasonCategory || "")}</td>
    <td class="detail">${escapeHtml(r.reasonDetail || "")}</td>
    <td>${badge(r.status)}</td>
    <td class="src">${sourcesHtml(r)}</td>
  </tr>`;
}

function render() {
  tbody.innerHTML = currentRows.map(rowHtml).join("");
  const done = currentRows.filter((r) => r.status !== "조사중").length;
  const confirmed = currentRows.filter((r) => r.status === "확인").length;
  $("#resultMeta").textContent = `총 ${currentRows.length}명 · 사유 확인 ${confirmed} · 조사완료 ${done}/${currentRows.length}`;
  $("#csvBtn").disabled = !(done === currentRows.length && currentRows.length > 0);
}

function showResult(title) {
  $("#resultTitle").textContent = title;
  $("#resultWrap").classList.remove("hidden");
  render();
}

// ---- 샘플 미리보기 (키 불필요) ----
async function loadSample() {
  // 로컬은 /api/sample, 정적 배포는 ./sample.json 폴백
  try {
    const r = await fetch("/api/sample");
    if (r.ok) return await r.json();
  } catch (e) {}
  return await (await fetch("./sample.json")).json();
}

$("#sampleBtn").addEventListener("click", async () => {
  setStatus("샘플 불러오는 중…");
  try {
    const data = await loadSample();
    currentRows = data.rows.map((r) => ({ ...r }));
    showResult(`샘플 미리보기 (${data.date})`);
    setStatus("샘플입니다. 실제 조회는 위에서 'API 키 → 오늘 말소 조회'.");
  } catch (e) {
    setStatus("샘플을 불러오지 못했습니다.");
  }
});

// ---- 실제 조회: 수집 → 선수별 사유 조사(동시 3) ----
$("#runBtn").addEventListener("click", async () => {
  const apiKey = keyInput.value.trim();
  if (!apiKey) return setStatus("먼저 Anthropic API 키를 입력하세요.");
  localStorage.setItem("kbo_apikey", apiKey);

  if (MODE !== "live") {
    return setStatus("이 링크는 데모(샘플) 모드입니다. 실시간 조회는 로컬 실행에서 됩니다 — 아래 ‘샘플 미리보기’를 눌러보세요.");
  }
  const from = fromInput.value || kstToday;
  const to = toInput.value || kstToday;
  const rangeLabel = from === to ? from : `${from} ~ ${to}`;
  $("#runBtn").disabled = true;
  setStatus(`① ${rangeLabel} 수집 중… (하루당 약 5초)`);
  try {
    const scr = await fetch("/api/scrape", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ from, to }),
    });
    const sj = await scr.json();
    if (!scr.ok) throw new Error(sj.error || "수집 실패");

    if (!sj.events.length) {
      currentRows = [];
      showResult(`말소 현황 (${rangeLabel})`);
      setStatus(`${rangeLabel} 기간 동안 LG 제외 9개 구단에서 1군 말소가 없습니다.`);
      $("#runBtn").disabled = false;
      return;
    }

    currentRows = sj.events.map((e) => ({
      date: e.date, teamName: e.teamName, no: e.no, name: e.name, pos: e.pos,
      reasonCategory: "", reasonDetail: "", status: "조사중", evidenceQuote: "", sources: [],
      _player: { ...e },
    }));
    showResult(`말소 현황 (${rangeLabel})`);
    setStatus(`② ${sj.events.length}명 사유 조사 중… (네이버 뉴스 검색)`);

    let done = 0;
    const CONC = 3;
    let idx = 0;
    async function worker() {
      while (idx < currentRows.length) {
        const my = idx++;
        const row = currentRows[my];
        try {
          const r = await fetch("/api/enrich", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ apiKey, player: row._player }),
          });
          const rj = await r.json();
          if (!r.ok) throw new Error(rj.error || "조사 오류");
          currentRows[my] = { ...row, ...rj, status: rj.status };
        } catch (e) {
          currentRows[my] = { ...row, status: "미확인", reasonCategory: "미확인", reasonDetail: "조사 오류: " + e.message };
        }
        done++;
        setStatus(`② 사유 조사 ${done}/${currentRows.length}…`);
        render();
      }
    }
    await Promise.all(Array.from({ length: CONC }, worker));
    setStatus(`완료: 총 ${currentRows.length}명. CSV 추출로 내려받을 수 있습니다.`);
  } catch (e) {
    setStatus("오류: " + e.message);
  } finally {
    $("#runBtn").disabled = false;
  }
});

// ---- CSV 추출 ----
$("#csvBtn").addEventListener("click", () => {
  const head = ["날짜", "구단", "등번호", "선수", "포지션", "사유분류", "사유상세", "상태", "신뢰도", "근거인용", "출처"];
  const lines = [head.join(",")];
  for (const r of currentRows) {
    const src = (r.sources || []).map((s) => `${s.outlet || ""}:${s.url || ""}`).join(" | ");
    const cells = [r.date || "", r.teamName, r.no, r.name, r.pos || "", r.reasonCategory || "", r.reasonDetail || "", r.status || "", r.confidence || "", r.evidenceQuote || "", src];
    lines.push(cells.map(csvCell).join(","));
  }
  const blob = new Blob(["﻿" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `kbo_말소_${(currentRows[0] && currentRows[0].date) || "결과"}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
});

// ---- helpers ----
function csvCell(v) {
  const s = String(v == null ? "" : v);
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
function escapeHtml(s) {
  return String(s == null ? "" : s).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
}
function escapeAttr(s) {
  return String(s == null ? "" : s).replace(/"/g, "&quot;");
}
