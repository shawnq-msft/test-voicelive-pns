import fs from "node:fs";
import path from "node:path";
import type { RunResult, ScenarioDef, VoiceLiveConfigDef } from "./types.js";

function escHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Generates an interactive self-contained HTML side-by-side stereo listening review player
 * at `docs/listening_review.html` so users can immediately audition `C0_default` vs
 * `C5_recommended` vs every ablation config across all 10 scenarios.
 */
export function buildListeningReviewHtml(
  workspaceRoot: string,
  runId: string,
  configs: VoiceLiveConfigDef[],
  scenarios: ScenarioDef[],
  results: RunResult[],
): string {
  const outPath = path.join(workspaceRoot, "docs", "listening_review.html");
  fs.mkdirSync(path.dirname(outPath), { recursive: true });

  const payload = {
    runId,
    generatedAt: new Date().toISOString(),
    configs: configs.map((c) => ({ id: c.id, label: c.label, description: c.description })),
    scenarios: scenarios.map((s) => ({
      id: s.id,
      category: s.category,
      title: s.name,
      description: s.description,
      quietStartEnrollment: s.quietStartEnrollment,
      initialAmbientSnrDb: s.initialAmbientSnrDb,
    })),
    results: results.map((r) => ({
      configId: r.configId,
      scenarioId: r.scenarioId,
      repeatIndex: r.repeatIndex,
      status: r.status,
      deadlocked:
        r.usage.responsesWithUsage === 0 &&
        r.turns.every((t) => !t.assistantTranscript && t.toolCalls.length === 0),
      durationMs: r.durationMs,
      stereoWavRel: `../${r.artifacts.stereoWav}`,
      resultJsonRel: `../${r.artifacts.resultJson}`,
      evaluation: r.evaluation,
      cost: { totalUsd: r.cost.totalUsd, usdPerMin: r.cost.usdPerMin },
      overlapQa: {
        passed: r.overlapQa.passed,
        unexpectedOverlapCount: r.overlapQa.unexpectedOverlapCount,
        maxUnexpectedOverlapMs: r.overlapQa.maxUnexpectedOverlapMs,
      },
      turns: r.turns.map((t) => ({
        turnIndex: t.turnIndex,
        ambientSnrAtStartDb: t.ambientSnrAtStartDb,
        ambientSnrAtEndDb: t.ambientSnrAtEndDb,
        measuredEffectiveSnrDb: t.measuredEffectiveSnrDb,
        referenceText: t.referenceText,
        userTranscript: t.userTranscript,
        assistantTranscript: t.assistantTranscript,
        normalizedCer: t.normalizedCer,
        keywordRecall: t.keywordRecall,
        bystanderLeakedKeywords: t.bystanderLeakedKeywords,
        toolCalls: t.toolCalls.map((tc) => `${tc.name}(${tc.argumentsJson})`),
        toolChecksPassed: t.toolChecksPassed,
        toolChecksTotal: t.toolChecksTotal,
        eouPrematureCutIn: t.eouPrematureCutIn,
        isTrueBargeIn: t.isTrueBargeIn,
        trueBargeInSucceeded: t.trueBargeInSucceeded,
        bargeInStopLatencyMs: t.bargeInStopLatencyMs,
        firstAiAudioLatencyMs: t.firstAiAudioLatencyMs,
      })),
      overlays: r.overlays,
    })),
  };

  const jsonData = JSON.stringify(payload).replace(/<\/script/gi, "<\\/script");

  const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>Azure Voice Live PNS / Dynamic VAD / EOU 对比试听台 (${escHtml(runId)})</title>
<style>
  :root {
    --bg: #0f172a; --card: #1e293b; --border: #334155; --text: #e2e8f0;
    --muted: #94a3b8; --accent: #38bdf8; --good: #22c55e; --warn: #f59e0b; --bad: #ef4444;
  }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: "Segoe UI", "Microsoft YaHei", system-ui, sans-serif; background: var(--bg); color: var(--text); line-height: 1.5; }
  header { padding: 18px 24px; border-bottom: 1px solid var(--border); background: #111827; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; }
  header h1 { margin: 0; font-size: 19px; color: #f8fafc; }
  .subtitle { font-size: 13px; color: var(--muted); }
  .toolbar { padding: 14px 24px; display: flex; flex-wrap: wrap; gap: 12px; align-items: center; border-bottom: 1px solid var(--border); background: #0b1220; }
  select, button { background: var(--card); color: var(--text); border: 1px solid var(--border); border-radius: 6px; padding: 7px 11px; font-size: 13px; cursor: pointer; }
  button.active { border-color: var(--accent); background: #0c4a6e; color: #e0f2fe; }
  main { padding: 20px 24px; max-width: 1500px; margin: 0 auto; }
  .scenario-header { background: var(--card); border: 1px solid var(--border); border-radius: 10px; padding: 14px 18px; margin-bottom: 16px; }
  .scenario-header h2 { margin: 0 0 6px 0; font-size: 17px; color: var(--accent); }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(460px, 1fr)); gap: 16px; }
  .card { background: var(--card); border: 1px solid var(--border); border-radius: 10px; padding: 16px; display: flex; flex-direction: column; gap: 10px; }
  .card.recommended { border-color: #22c55e; box-shadow: 0 0 0 1px rgba(34,197,94,.25); }
  .card.default { border-color: #f59e0b; }
  .card-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
  .cfg-title { font-weight: 700; font-size: 15px; }
  .badge { font-size: 11px; padding: 2px 8px; border-radius: 999px; font-weight: 600; text-transform: uppercase; }
  .badge.pass { background: rgba(34,197,94,.18); color: #86efac; border: 1px solid #22c55e; }
  .badge.partial { background: rgba(245,158,11,.18); color: #fcd34d; border: 1px solid #f59e0b; }
  .badge.fail_eval, .badge.infra_error { background: rgba(239,68,68,.18); color: #fca5a5; border: 1px solid #ef4444; }
  audio { width: 100%; height: 36px; }
  .kpi-row { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; }
  .kpi { background: #0f172a; border: 1px solid var(--border); border-radius: 6px; padding: 7px 9px; font-size: 12px; }
  .kpi .k { color: var(--muted); font-size: 11px; }
  .kpi .v { font-size: 14px; font-weight: 700; margin-top: 2px; }
  .v.good { color: var(--good); } .v.warn { color: var(--warn); } .v.bad { color: var(--bad); }
  .turns { display: flex; flex-direction: column; gap: 8px; max-height: 360px; overflow-y: auto; padding-right: 4px; }
  .turn { background: #0f172a; border: 1px solid #263244; border-radius: 6px; padding: 8px 10px; font-size: 12px; }
  .turn-meta { color: var(--muted); font-size: 11px; display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 4px; }
  .ref { color: #94a3b8; }
  .asr { color: #f8fafc; font-weight: 500; }
  .ai { color: #7dd3fc; margin-top: 3px; }
  .leak { color: #f87171; font-weight: 700; }
  .overlays { font-size: 11px; color: var(--muted); border-top: 1px dashed var(--border); padding-top: 6px; }
  .ov-bad { color: #fca5a5; font-weight: 600; }
  .ov-ok { color: #86efac; }
</style>
</head>
<body>
<header>
  <div>
    <h1>Azure Voice Live 降噪 / 动态 VAD / 语义 EOU 交互式双声道试听台</h1>
    <div class="subtitle">Run: ${escHtml(runId)} · 左声道 = AI 实际可听播报（已按 speech_started 清空队列） · 右声道 = 送入 Voice Live 的含噪混合麦克风音频</div>
  </div>
  <div class="subtitle">提示：建议用 <code>npx serve .</code> 或 VS Code Live Preview 打开以正常加载 WAV 音频</div>
</header>

<div class="toolbar">
  <label>场景大类:
    <select id="catSelect">
      <option value="all">全部 ${scenarios.length} 场景</option>
      <option value="0_clean_baseline">0. 无噪音纯净基线 (S0)</option>
      <option value="A_exhibition_human_snr">A类: 展会多 SNR 人声干扰 (S1–S4)</option>
      <option value="B_nonhuman_noise">B类: 纯非人声噪音专项 (S5–S7)</option>
      <option value="C_car_window_ramp">C类: 静音启动 → 车窗渐开爬坡 (S8–S9)</option>
      <option value="D_duplex_vad_eou">D类: 全双工 VAD/EOU 极限压测 (S10)</option>
    </select>
  </label>
  <label>场景:
    <select id="scenarioSelect"></select>
  </label>
  <label>轮次:
    <select id="repeatSelect"></select>
  </label>
  <button id="btnHeadToHead" class="active">重点对比: C0_default vs C5_recommended</button>
  <button id="btnAllConfigs">展开全部 6 组消融配置</button>
</div>

<main id="app"></main>

<script>
const DATA = ${jsonData};

let mode = "head2head"; // "head2head" | "all"
const catSelect = document.getElementById("catSelect");
const scSelect = document.getElementById("scenarioSelect");
const repSelect = document.getElementById("repeatSelect");
const btnH2H = document.getElementById("btnHeadToHead");
const btnAll = document.getElementById("btnAllConfigs");
const app = document.getElementById("app");

function pct(v) { return (v * 100).toFixed(1) + "%"; }
function clsCer(v) { return v <= 0.15 ? "good" : v <= 0.35 ? "warn" : "bad"; }
function clsZeroBad(v) { return v === 0 ? "good" : "bad"; }

function populateRepeats() {
  const reps = Array.from(new Set(DATA.results.map(r => r.repeatIndex))).sort((a, b) => a - b);
  const opts = reps.map(n => '<option value="' + n + '">仅 r' + n + '</option>');
  if (reps.length > 1) {
    opts.push('<option value="all">全部轮次 (r1–r' + reps[reps.length - 1] + ')</option>');
  }
  repSelect.innerHTML = opts.join("");
  repSelect.value = reps.length > 0 ? String(reps[0]) : "all";
}

function populateScenarios() {
  const cat = catSelect.value;
  const filtered = DATA.scenarios.filter(s => cat === "all" || s.category === cat);
  scSelect.innerHTML = filtered.map(s => '<option value="' + s.id + '">' + s.id + ' — ' + s.title + '</option>').join("");
  render();
}

function render() {
  const sid = scSelect.value;
  const sc = DATA.scenarios.find(s => s.id === sid);
  if (!sc) { app.innerHTML = "<p>暂无运行数据。</p>"; return; }

  let runs = DATA.results.filter(r => r.scenarioId === sid);
  if (mode === "head2head") {
    runs = runs.filter(r => r.configId === "C0_default" || r.configId === "C5_recommended");
  }
  const repVal = repSelect.value;
  if (repVal && repVal !== "all") {
    const repNum = Number(repVal);
    runs = runs.filter(r => r.repeatIndex === repNum);
  }

  let html = '<div class="scenario-header">'
    + '<h2>' + sc.id + ' — ' + sc.title + '</h2>'
    + '<div class="subtitle">' + sc.description + '</div>'
    + '</div><div class="grid">';

  if (runs.length === 0) {
    html += '<div class="card"><div class="subtitle">当前筛选条件下无运行记录（例如该场景未执行 r2/r3 复测，请切换至“仅 r1”或“全部轮次”）。</div></div>';
  }

  for (const r of runs) {
    const cfg = DATA.configs.find(c => c.id === r.configId) || { label: r.configId };
    const ev = r.evaluation;
    const pbCnt = ev.playbackBystanderFalseBargeInCount + ev.playbackBackchannelFalseBargeInCount + ev.playbackNonHumanFalseBargeInCount;
    const pbTot = ev.playbackBystanderFalseBargeInTotal + ev.playbackBackchannelFalseBargeInTotal + ev.playbackNonHumanFalseBargeInTotal;
    const cardCls = r.configId === "C5_recommended" ? "card recommended" : (r.configId === "C0_default" ? "card default" : "card");

    html += '<div class="' + cardCls + '">';
    html += '<div class="card-head"><div><div class="cfg-title">' + r.configId + ' (r' + r.repeatIndex + ')</div><div class="subtitle">' + cfg.label + '</div></div>'
      + '<div style="display:flex;gap:6px;align-items:center">'
      + (r.deadlocked ? '<span class="badge fail_eval">VAD 死锁 ($0)</span>' : '')
      + '<span class="badge ' + r.status + '">' + r.status + '</span></div></div>';
    html += '<audio controls preload="none" src="' + r.stereoWavRel + '"></audio>';

    html += '<div class="kpi-row">'
      + '<div class="kpi"><div class="k">平均 CER</div><div class="v ' + clsCer(ev.avgCer) + '">' + pct(ev.avgCer) + '</div></div>'
      + '<div class="kpi"><div class="k">关键词召回</div><div class="v ' + (ev.avgKeywordRecall >= 0.85 ? "good" : "warn") + '">' + pct(ev.avgKeywordRecall) + '</div></div>'
      + '<div class="kpi"><div class="k">旁人泄漏</div><div class="v ' + clsZeroBad(ev.bystanderLeakCount) + '">' + ev.bystanderLeakCount + '</div></div>'
      + '<div class="kpi"><div class="k">Tool 准确</div><div class="v ' + (ev.toolAccuracy >= 1 ? "good" : "bad") + '">' + ev.toolChecksPassed + '/' + ev.toolChecksTotal + '</div></div>'
      + '<div class="kpi"><div class="k">空闲误触发</div><div class="v ' + clsZeroBad(ev.idleFalseTriggerCount) + '">' + ev.idleFalseTriggerCount + '/' + ev.idleFalseTriggerTotal + '</div></div>'
      + '<div class="kpi"><div class="k">播报误打断</div><div class="v ' + clsZeroBad(pbCnt) + '">' + pbCnt + '/' + pbTot + '</div></div>'
      + '<div class="kpi"><div class="k">EOU 抢话</div><div class="v ' + clsZeroBad(ev.eouPrematureCutInCount) + '">' + ev.eouPrematureCutInCount + '/' + ev.eouPauseWindowsTotal + '</div></div>'
      + '<div class="kpi"><div class="k">单价 $/min</div><div class="v">$' + r.cost.usdPerMin.toFixed(4) + '</div></div>'
      + '</div>';

    html += '<div class="turns">';
    for (const t of r.turns) {
      html += '<div class="turn">'
        + '<div class="turn-meta"><span><b>Turn ' + t.turnIndex + '</b></span>'
        + '<span>底噪SNR: ' + t.ambientSnrAtStartDb + '→' + t.ambientSnrAtEndDb + ' dB</span>'
        + (t.measuredEffectiveSnrDb !== null ? '<span>实测有效SNR: ' + t.measuredEffectiveSnrDb + ' dB</span>' : '')
        + '<span>CER: ' + pct(t.normalizedCer) + '</span>'
        + (t.firstAiAudioLatencyMs !== null ? '<span>回复首包: ' + t.firstAiAudioLatencyMs + 'ms</span>' : '')
        + (t.eouPrematureCutIn ? '<span class="leak">⚠ EOU 过早抢话</span>' : '')
        + (t.isTrueBargeIn ? '<span>真打断: ' + (t.trueBargeInSucceeded ? '✅ ' + t.bargeInStopLatencyMs + 'ms' : '❌ 失败') + '</span>' : '')
        + '</div>'
        + '<div class="ref"><b>参考:</b> ' + t.referenceText + '</div>'
        + '<div class="asr"><b>ASR:</b> ' + (t.userTranscript || '<em>(空 / 未识别)</em>') + '</div>'
        + (t.bystanderLeakedKeywords.length ? '<div class="leak">⚠ 旁人泄漏词: ' + t.bystanderLeakedKeywords.join(", ") + '</div>' : '')
        + (t.toolCalls.length ? '<div class="ref"><b>Tools:</b> ' + t.toolCalls.join(" | ") + '</div>' : '')
        + '<div class="ai"><b>AI:</b> ' + (t.assistantTranscript || '<em>(无语音回复)</em>') + '</div>'
        + '</div>';
    }
    html += '</div>';

    if (r.overlays && r.overlays.length) {
      html += '<div class="overlays"><b>干扰事件审计:</b><br/>'
        + r.overlays.map(o => {
            const cls = o.triggeredFalseEvent ? 'ov-bad' : 'ov-ok';
            return '<span class="' + cls + '">[' + o.timing + ' · ' + o.kind + ' @' + o.targetSnrDb + 'dB] ' + o.overlayId + ': ' + o.evidence + '</span>';
          }).join('<br/>')
        + '</div>';
    }
    html += '</div>';
  }
  html += '</div>';
  app.innerHTML = html;
}

catSelect.addEventListener("change", populateScenarios);
scSelect.addEventListener("change", render);
repSelect.addEventListener("change", render);
btnH2H.addEventListener("click", () => { mode = "head2head"; btnH2H.classList.add("active"); btnAll.classList.remove("active"); render(); });
btnAll.addEventListener("click", () => { mode = "all"; btnAll.classList.add("active"); btnH2H.classList.remove("active"); render(); });

populateRepeats();
populateScenarios();
</script>
</body>
</html>`;

  fs.writeFileSync(outPath, html, "utf-8");
  return outPath;
}
