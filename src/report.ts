import fs from "node:fs";
import path from "node:path";
import { computeMedian } from "./evaluator.js";
import type { RunResult, ScenarioDef, VoiceLiveConfigDef } from "./types.js";

export interface ConfigAggregate {
  configId: string;
  label: string;
  runsCount: number;
  passCount: number;
  partialCount: number;
  failCount: number;
  infraErrorCount: number;
  deadlockCount: number;
  avgCer: number;
  cappedAvgCer: number;
  medianCer: number | null;
  avgKeywordRecall: number;
  bystanderLeakCount: number;
  idleFalseTriggerCount: number;
  idleFalseTriggerTotal: number;
  playbackBystanderFalseBargeInCount: number;
  playbackBystanderFalseBargeInTotal: number;
  playbackBackchannelFalseBargeInCount: number;
  playbackBackchannelFalseBargeInTotal: number;
  playbackNonHumanFalseBargeInCount: number;
  playbackNonHumanFalseBargeInTotal: number;
  trueBargeInSuccess: number;
  trueBargeInTotal: number;
  eouPrematureCutInCount: number;
  eouPauseWindowsTotal: number;
  toolChecksPassed: number;
  toolChecksTotal: number;
  toolAccuracy: number;
  medianFirstAiAudioLatencyMs: number | null;
  medianBargeInStopLatencyMs: number | null;
  totalUsd: number;
  totalDurationMin: number;
  weightedUsdPerMin: number;
  activeWeightedUsdPerMin: number;
  medianUsdPerMin: number | null;
  overlapQaPassedCount: number;
}

export interface BenchmarkSummaryJson {
  runId: string;
  generatedAt: string;
  endpoint: string;
  region: string;
  apiVersion: string;
  model: string;
  voiceName: string;
  totalRuns: number;
  totalUsd: number;
  totalDurationMin: number;
  weightedUsdPerMin: number;
  byConfig: ConfigAggregate[];
  byConfigBalancedR1: ConfigAggregate[];
  byCategoryAndConfig: Record<string, ConfigAggregate[]>;
  byCategoryAndConfigBalancedR1: Record<string, ConfigAggregate[]>;
  results: Array<{
    configId: string;
    scenarioId: string;
    category: string;
    repeatIndex: number;
    status: RunResult["status"];
    deadlocked: boolean;
    durationMs: number;
    avgCer: number;
    cappedAvgCer: number;
    avgKeywordRecall: number;
    bystanderLeakCount: number;
    idleFalseTriggerCount: number;
    idleFalseTriggerTotal: number;
    playbackFalseBargeInCount: number;
    playbackFalseBargeInTotal: number;
    playbackBystanderFalseBargeInCount: number;
    playbackBackchannelFalseBargeInCount: number;
    playbackNonHumanFalseBargeInCount: number;
    trueBargeInSuccess: number;
    trueBargeInTotal: number;
    eouPrematureCutInCount: number;
    eouPauseWindowsTotal: number;
    toolChecksPassed: number;
    toolChecksTotal: number;
    toolAccuracy: number;
    medianFirstAiAudioLatencyMs: number | null;
    medianBargeInStopLatencyMs: number | null;
    totalUsd: number;
    usdPerMin: number;
    overlapQaPassed: boolean;
    stereoWav: string;
    resultJson: string;
  }>;
}

function isRunDeadlocked(r: RunResult): boolean {
  return (
    r.usage.responsesWithUsage === 0 &&
    r.turns.every((t) => !t.assistantTranscript && t.toolCalls.length === 0)
  );
}

function aggregateRuns(
  configId: string,
  label: string,
  runs: RunResult[],
): ConfigAggregate {
  const valid = runs.filter((r) => r.status !== "infra_error");
  const deadlockedRuns = valid.filter(isRunDeadlocked);
  const activeRuns = runs.filter((r) => !isRunDeadlocked(r) && r.durationMs > 0);

  const avgCer =
    valid.length > 0 ? valid.reduce((s, r) => s + r.evaluation.avgCer, 0) / valid.length : 1;
  const cappedAvgCer =
    valid.length > 0
      ? valid.reduce((s, r) => s + Math.min(1, r.evaluation.avgCer), 0) / valid.length
      : 1;
  const medianCer = computeMedian(valid.map((r) => r.evaluation.avgCer));
  const avgKeywordRecall =
    valid.length > 0
      ? valid.reduce((s, r) => s + r.evaluation.avgKeywordRecall, 0) / valid.length
      : 0;
  const bystanderLeakCount = valid.reduce((s, r) => s + r.evaluation.bystanderLeakCount, 0);
  const idleFalseTriggerCount = valid.reduce((s, r) => s + r.evaluation.idleFalseTriggerCount, 0);
  const idleFalseTriggerTotal = valid.reduce((s, r) => s + r.evaluation.idleFalseTriggerTotal, 0);
  const pbBysC = valid.reduce((s, r) => s + r.evaluation.playbackBystanderFalseBargeInCount, 0);
  const pbBysT = valid.reduce((s, r) => s + r.evaluation.playbackBystanderFalseBargeInTotal, 0);
  const pbBcC = valid.reduce((s, r) => s + r.evaluation.playbackBackchannelFalseBargeInCount, 0);
  const pbBcT = valid.reduce((s, r) => s + r.evaluation.playbackBackchannelFalseBargeInTotal, 0);
  const pbNhC = valid.reduce((s, r) => s + r.evaluation.playbackNonHumanFalseBargeInCount, 0);
  const pbNhT = valid.reduce((s, r) => s + r.evaluation.playbackNonHumanFalseBargeInTotal, 0);
  const trueBiS = valid.reduce((s, r) => s + r.evaluation.trueBargeInSuccess, 0);
  const trueBiT = valid.reduce((s, r) => s + r.evaluation.trueBargeInTotal, 0);
  const eouCut = valid.reduce((s, r) => s + r.evaluation.eouPrematureCutInCount, 0);
  const eouTot = valid.reduce((s, r) => s + r.evaluation.eouPauseWindowsTotal, 0);
  const toolP = valid.reduce((s, r) => s + r.evaluation.toolChecksPassed, 0);
  const toolT = valid.reduce((s, r) => s + r.evaluation.toolChecksTotal, 0);

  const firstLatencies = valid
    .flatMap((r) => r.turns.map((t) => t.firstAiAudioLatencyMs))
    .filter((v): v is number => v !== null && v >= 0);
  const biLatencies = valid
    .flatMap((r) => r.turns.map((t) => t.bargeInStopLatencyMs))
    .filter((v): v is number => v !== null && v >= 0);

  const totalUsd = runs.reduce((s, r) => s + r.cost.totalUsd, 0);
  const totalDurationMin = runs.reduce((s, r) => s + r.durationMs, 0) / 60_000;
  const weightedUsdPerMin = totalDurationMin > 0 ? totalUsd / totalDurationMin : 0;

  const activeUsd = activeRuns.reduce((s, r) => s + r.cost.totalUsd, 0);
  const activeMin = activeRuns.reduce((s, r) => s + r.durationMs, 0) / 60_000;
  const activeWeightedUsdPerMin = activeMin > 0 ? activeUsd / activeMin : 0;

  const perCallUsdPerMin = activeRuns.map((r) => r.cost.usdPerMin);

  return {
    configId,
    label,
    runsCount: runs.length,
    passCount: runs.filter((r) => r.status === "pass").length,
    partialCount: runs.filter((r) => r.status === "partial").length,
    failCount: runs.filter((r) => r.status === "fail_eval").length,
    infraErrorCount: runs.filter((r) => r.status === "infra_error").length,
    deadlockCount: deadlockedRuns.length,
    avgCer: Number(avgCer.toFixed(4)),
    cappedAvgCer: Number(cappedAvgCer.toFixed(4)),
    medianCer: medianCer === null ? null : Number(medianCer.toFixed(4)),
    avgKeywordRecall: Number(avgKeywordRecall.toFixed(4)),
    bystanderLeakCount,
    idleFalseTriggerCount,
    idleFalseTriggerTotal,
    playbackBystanderFalseBargeInCount: pbBysC,
    playbackBystanderFalseBargeInTotal: pbBysT,
    playbackBackchannelFalseBargeInCount: pbBcC,
    playbackBackchannelFalseBargeInTotal: pbBcT,
    playbackNonHumanFalseBargeInCount: pbNhC,
    playbackNonHumanFalseBargeInTotal: pbNhT,
    trueBargeInSuccess: trueBiS,
    trueBargeInTotal: trueBiT,
    eouPrematureCutInCount: eouCut,
    eouPauseWindowsTotal: eouTot,
    toolChecksPassed: toolP,
    toolChecksTotal: toolT,
    toolAccuracy: toolT > 0 ? Number((toolP / toolT).toFixed(4)) : 1,
    medianFirstAiAudioLatencyMs: computeMedian(firstLatencies),
    medianBargeInStopLatencyMs: computeMedian(biLatencies),
    totalUsd: Number(totalUsd.toFixed(6)),
    totalDurationMin: Number(totalDurationMin.toFixed(4)),
    weightedUsdPerMin: Number(weightedUsdPerMin.toFixed(5)),
    activeWeightedUsdPerMin: Number(activeWeightedUsdPerMin.toFixed(5)),
    medianUsdPerMin: computeMedian(perCallUsdPerMin),
    overlapQaPassedCount: valid.filter((r) => r.overlapQa.passed).length,
  };
}

function pct(v: number): string {
  return `${(v * 100).toFixed(1)}%`;
}

function pctOrDash(v: number | null): string {
  return v === null ? "—" : pct(v);
}

function ppDiff(a: number, b: number): string {
  const d = (a - b) * 100;
  return `${d >= 0 ? "+" : ""}${d.toFixed(1)} pp`;
}

function rateOrNull(num: number, den: number): number | null {
  return den > 0 ? num / den : null;
}

function ratioDiff(numA: number, denA: number, numB: number, denB: number): string {
  const rA = rateOrNull(numA, denA);
  const rB = rateOrNull(numB, denB);
  if (rA === null || rB === null) return "—";
  return ppDiff(rA, rB);
}

function ratio(num: number, den: number): string {
  if (den === 0) return "—";
  return `${num}/${den} (${pct(num / den)})`;
}

function msFmt(v: number | null): string {
  return v === null ? "—" : `${Math.round(v)} ms`;
}

function csvEscape(v: unknown): string {
  const s = String(v ?? "");
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function loadRunResultsFromDir(runDir: string): RunResult[] {
  if (!fs.existsSync(runDir)) return [];
  const results: RunResult[] = [];
  for (const entry of fs.readdirSync(runDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const p = path.join(runDir, entry.name, "result.json");
    if (fs.existsSync(p)) {
      results.push(JSON.parse(fs.readFileSync(p, "utf-8")) as RunResult);
    }
  }
  results.sort((a, b) => {
    const c = a.configId.localeCompare(b.configId);
    if (c !== 0) return c;
    const s = a.scenarioId.localeCompare(b.scenarioId);
    if (s !== 0) return s;
    return a.repeatIndex - b.repeatIndex;
  });
  return results;
}

export function generateBenchmarkReports(
  workspaceRoot: string,
  runId: string,
  configs: VoiceLiveConfigDef[],
  scenarios: ScenarioDef[],
  results: RunResult[],
): { summaryPath: string; csvPath: string; reportMdPath: string; summary: BenchmarkSummaryJson } {
  const runDir = path.join(workspaceRoot, "runs", runId);
  fs.mkdirSync(runDir, { recursive: true });
  fs.mkdirSync(path.join(workspaceRoot, "docs"), { recursive: true });

  const scenarioMap = new Map(scenarios.map((s) => [s.id, s]));
  const configMap = new Map(configs.map((c) => [c.id, c]));

  const first = results[0];
  const presentConfigIds = configs
    .map((c) => c.id)
    .filter((cid) => results.some((r) => r.configId === cid));

  const byConfig = presentConfigIds.map((cid) =>
    aggregateRuns(
      cid,
      configMap.get(cid)?.label ?? cid,
      results.filter((r) => r.configId === cid),
    ),
  );

  // Balanced r1 subset (all scenarios x 1 repeat per config) ensures apples-to-apples
  // 6-config ablation even when C0/C5 also have r2/r3 stability repeats.
  const r1Results = results.filter((r) => r.repeatIndex === 1);
  const hasMultiRepeatSubset = results.some((r) => r.repeatIndex > 1);

  const byConfigBalancedR1 = presentConfigIds.map((cid) =>
    aggregateRuns(
      cid,
      configMap.get(cid)?.label ?? cid,
      r1Results.filter((r) => r.configId === cid),
    ),
  );

  const categories = Array.from(
    new Set(scenarios.filter((s) => results.some((r) => r.scenarioId === s.id)).map((s) => s.category)),
  );
  const byCategoryAndConfig: Record<string, ConfigAggregate[]> = {};
  const byCategoryAndConfigBalancedR1: Record<string, ConfigAggregate[]> = {};
  for (const cat of categories) {
    byCategoryAndConfig[cat] = presentConfigIds.map((cid) =>
      aggregateRuns(
        cid,
        configMap.get(cid)?.label ?? cid,
        results.filter(
          (r) => r.configId === cid && scenarioMap.get(r.scenarioId)?.category === cat,
        ),
      ),
    );
    byCategoryAndConfigBalancedR1[cat] = presentConfigIds.map((cid) =>
      aggregateRuns(
        cid,
        configMap.get(cid)?.label ?? cid,
        r1Results.filter(
          (r) => r.configId === cid && scenarioMap.get(r.scenarioId)?.category === cat,
        ),
      ),
    );
  }

  // Scenarios where BOTH C0_default and C5_recommended have >= 2 repeats
  const stabilityScenarioIds = scenarios
    .map((s) => s.id)
    .filter((sid) => {
      const c0N = results.filter((r) => r.configId === "C0_default" && r.scenarioId === sid).length;
      const c5N = results.filter((r) => r.configId === "C5_recommended" && r.scenarioId === sid).length;
      return c0N >= 2 && c5N >= 2;
    });

  const totalUsd = results.reduce((s, r) => s + r.cost.totalUsd, 0);
  const totalDurationMin = results.reduce((s, r) => s + r.durationMs, 0) / 60_000;
  const weightedUsdPerMin = totalDurationMin > 0 ? totalUsd / totalDurationMin : 0;

  const summary: BenchmarkSummaryJson = {
    runId,
    generatedAt: new Date().toISOString(),
    endpoint: first?.endpoint ?? "",
    region: first?.region ?? "",
    apiVersion: first?.apiVersion ?? "",
    model: first?.model ?? "",
    voiceName: first?.voiceName ?? "",
    totalRuns: results.length,
    totalUsd: Number(totalUsd.toFixed(6)),
    totalDurationMin: Number(totalDurationMin.toFixed(4)),
    weightedUsdPerMin: Number(weightedUsdPerMin.toFixed(5)),
    byConfig,
    byConfigBalancedR1,
    byCategoryAndConfig,
    byCategoryAndConfigBalancedR1,
    results: results.map((r) => {
      const pbTotal =
        r.evaluation.playbackBystanderFalseBargeInTotal +
        r.evaluation.playbackBackchannelFalseBargeInTotal +
        r.evaluation.playbackNonHumanFalseBargeInTotal;
      const pbCount =
        r.evaluation.playbackBystanderFalseBargeInCount +
        r.evaluation.playbackBackchannelFalseBargeInCount +
        r.evaluation.playbackNonHumanFalseBargeInCount;
      return {
        configId: r.configId,
        scenarioId: r.scenarioId,
        category: scenarioMap.get(r.scenarioId)?.category ?? "unknown",
        repeatIndex: r.repeatIndex,
        status: r.status,
        deadlocked: isRunDeadlocked(r),
        durationMs: r.durationMs,
        avgCer: r.evaluation.avgCer,
        cappedAvgCer: Number(Math.min(1, r.evaluation.avgCer).toFixed(4)),
        avgKeywordRecall: r.evaluation.avgKeywordRecall,
        bystanderLeakCount: r.evaluation.bystanderLeakCount,
        idleFalseTriggerCount: r.evaluation.idleFalseTriggerCount,
        idleFalseTriggerTotal: r.evaluation.idleFalseTriggerTotal,
        playbackFalseBargeInCount: pbCount,
        playbackFalseBargeInTotal: pbTotal,
        playbackBystanderFalseBargeInCount: r.evaluation.playbackBystanderFalseBargeInCount,
        playbackBackchannelFalseBargeInCount: r.evaluation.playbackBackchannelFalseBargeInCount,
        playbackNonHumanFalseBargeInCount: r.evaluation.playbackNonHumanFalseBargeInCount,
        trueBargeInSuccess: r.evaluation.trueBargeInSuccess,
        trueBargeInTotal: r.evaluation.trueBargeInTotal,
        eouPrematureCutInCount: r.evaluation.eouPrematureCutInCount,
        eouPauseWindowsTotal: r.evaluation.eouPauseWindowsTotal,
        toolChecksPassed: r.evaluation.toolChecksPassed,
        toolChecksTotal: r.evaluation.toolChecksTotal,
        toolAccuracy: r.evaluation.toolAccuracy,
        medianFirstAiAudioLatencyMs: r.evaluation.medianFirstAiAudioLatencyMs,
        medianBargeInStopLatencyMs: r.evaluation.medianBargeInStopLatencyMs,
        totalUsd: Number(r.cost.totalUsd.toFixed(6)),
        usdPerMin: Number(r.cost.usdPerMin.toFixed(5)),
        overlapQaPassed: r.overlapQa.passed,
        stereoWav: r.artifacts.stereoWav,
        resultJson: r.artifacts.resultJson,
      };
    }),
  };

  const summaryPath = path.join(runDir, "summary.json");
  fs.writeFileSync(summaryPath, JSON.stringify(summary, null, 2), "utf-8");

  // Write UTF-8 BOM CSV
  const csvHeaders = [
    "configId",
    "scenarioId",
    "category",
    "repeatIndex",
    "status",
    "deadlocked",
    "durationMs",
    "avgCer",
    "cappedAvgCer",
    "avgKeywordRecall",
    "bystanderLeakCount",
    "idleFalseTriggerCount",
    "idleFalseTriggerTotal",
    "playbackFalseBargeInCount",
    "playbackFalseBargeInTotal",
    "playbackBystanderFalseBargeInCount",
    "playbackBackchannelFalseBargeInCount",
    "playbackNonHumanFalseBargeInCount",
    "trueBargeInSuccess",
    "trueBargeInTotal",
    "eouPrematureCutInCount",
    "eouPauseWindowsTotal",
    "toolChecksPassed",
    "toolChecksTotal",
    "toolAccuracy",
    "medianFirstAiAudioLatencyMs",
    "medianBargeInStopLatencyMs",
    "totalUsd",
    "usdPerMin",
    "overlapQaPassed",
    "stereoWav",
  ];
  const csvLines = [
    csvHeaders.join(","),
    ...summary.results.map((row) =>
      csvHeaders.map((h) => csvEscape((row as Record<string, unknown>)[h])).join(","),
    ),
  ];
  const csvPath = path.join(runDir, "results.csv");
  fs.writeFileSync(csvPath, `\uFEFF${csvLines.join("\r\n")}\r\n`, "utf-8");

  const renderHeadToHeadTable = (
    c0Agg: ConfigAggregate,
    c5Agg: ConfigAggregate,
  ): string[] => {
    const c0PbTot =
      c0Agg.playbackBystanderFalseBargeInTotal +
      c0Agg.playbackBackchannelFalseBargeInTotal +
      c0Agg.playbackNonHumanFalseBargeInTotal;
    const c0PbCnt =
      c0Agg.playbackBystanderFalseBargeInCount +
      c0Agg.playbackBackchannelFalseBargeInCount +
      c0Agg.playbackNonHumanFalseBargeInCount;
    const c5PbTot =
      c5Agg.playbackBystanderFalseBargeInTotal +
      c5Agg.playbackBackchannelFalseBargeInTotal +
      c5Agg.playbackNonHumanFalseBargeInTotal;
    const c5PbCnt =
      c5Agg.playbackBystanderFalseBargeInCount +
      c5Agg.playbackBackchannelFalseBargeInCount +
      c5Agg.playbackNonHumanFalseBargeInCount;

    const deltaCount = (c5Val: number, c0Val: number): string => {
      const d = c5Val - c0Val;
      if (d === 0) return "0（持平）";
      return d < 0 ? `${d}（C5 少 ${-d} 次）` : `+${d}（C5 多 ${d} 次）`;
    };

    return [
      `| 核心指标 | C0_default (默认配置, n=${c0Agg.runsCount}) | C5_recommended (推荐配置, n=${c5Agg.runsCount}) | 差异 (C5 − C0) |`,
      `|---|---:|---:|---|`,
      `| **零响应死锁场次 (0-response / $0)** | ${c0Agg.deadlockCount}/${c0Agg.runsCount} | **${c5Agg.deadlockCount}/${c5Agg.runsCount}** | ${deltaCount(c5Agg.deadlockCount, c0Agg.deadlockCount)} |`,
      `| **业务 Tool 调用与槽位准确率 (越高越好)** | ${ratio(c0Agg.toolChecksPassed, c0Agg.toolChecksTotal)} | **${ratio(c5Agg.toolChecksPassed, c5Agg.toolChecksTotal)}** | ${ppDiff(c5Agg.toolAccuracy, c0Agg.toolAccuracy)} |`,
      `| **核心槽位/关键词召回率 (越高越好)** | ${pct(c0Agg.avgKeywordRecall)} | **${pct(c5Agg.avgKeywordRecall)}** | ${ppDiff(c5Agg.avgKeywordRecall, c0Agg.avgKeywordRecall)} |`,
      `| **封顶平均 CER (min(CER,100%), 越低越好)** | ${pct(c0Agg.cappedAvgCer)} | **${pct(c5Agg.cappedAvgCer)}** | ${ppDiff(c5Agg.cappedAvgCer, c0Agg.cappedAvgCer)} |`,
      `| **中位 CER / 原始平均 CER** | ${pctOrDash(c0Agg.medianCer)} / ${pct(c0Agg.avgCer)} | **${pctOrDash(c5Agg.medianCer)}** / ${pct(c5Agg.avgCer)} | 原始受无上限插话转写放大 |`,
      `| **旁人内容泄漏次数 (越低越好)** | ${c0Agg.bystanderLeakCount} *(含 ${c0Agg.deadlockCount} 场死锁 0 转写)* | **${c5Agg.bystanderLeakCount}** | ${deltaCount(c5Agg.bystanderLeakCount, c0Agg.bystanderLeakCount)} |`,
      `| **空闲期误触发 (旁人/瞬态噪音)** | ${ratio(c0Agg.idleFalseTriggerCount, c0Agg.idleFalseTriggerTotal)} | **${ratio(c5Agg.idleFalseTriggerCount, c5Agg.idleFalseTriggerTotal)}** | ${ratioDiff(c5Agg.idleFalseTriggerCount, c5Agg.idleFalseTriggerTotal, c0Agg.idleFalseTriggerCount, c0Agg.idleFalseTriggerTotal)} |`,
      `| **AI 播报期总误打断 (越低越好)** | ${ratio(c0PbCnt, c0PbTot)} | **${ratio(c5PbCnt, c5PbTot)}** | ${ratioDiff(c5PbCnt, c5PbTot, c0PbCnt, c0PbTot)} |`,
      `| ↳ 播报期旁人插话误打断 | ${ratio(c0Agg.playbackBystanderFalseBargeInCount, c0Agg.playbackBystanderFalseBargeInTotal)} | ${ratio(c5Agg.playbackBystanderFalseBargeInCount, c5Agg.playbackBystanderFalseBargeInTotal)} | ${ratioDiff(c5Agg.playbackBystanderFalseBargeInCount, c5Agg.playbackBystanderFalseBargeInTotal, c0Agg.playbackBystanderFalseBargeInCount, c0Agg.playbackBystanderFalseBargeInTotal)} |`,
      `| ↳ 播报期主说话人附和("嗯好的")误打断 | ${ratio(c0Agg.playbackBackchannelFalseBargeInCount, c0Agg.playbackBackchannelFalseBargeInTotal)} | **${ratio(c5Agg.playbackBackchannelFalseBargeInCount, c5Agg.playbackBackchannelFalseBargeInTotal)}** | ${ratioDiff(c5Agg.playbackBackchannelFalseBargeInCount, c5Agg.playbackBackchannelFalseBargeInTotal, c0Agg.playbackBackchannelFalseBargeInCount, c0Agg.playbackBackchannelFalseBargeInTotal)} |`,
      `| ↳ 播报期纯非人声瞬态噪音误打断 | ${ratio(c0Agg.playbackNonHumanFalseBargeInCount, c0Agg.playbackNonHumanFalseBargeInTotal)} | **${ratio(c5Agg.playbackNonHumanFalseBargeInCount, c5Agg.playbackNonHumanFalseBargeInTotal)}** | ${ratioDiff(c5Agg.playbackNonHumanFalseBargeInCount, c5Agg.playbackNonHumanFalseBargeInTotal, c0Agg.playbackNonHumanFalseBargeInCount, c0Agg.playbackNonHumanFalseBargeInTotal)} |`,
      `| **真实打断成功召回 (越高越好)** | ${ratio(c0Agg.trueBargeInSuccess, c0Agg.trueBargeInTotal)} | **${ratio(c5Agg.trueBargeInSuccess, c5Agg.trueBargeInTotal)}** | ${ratioDiff(c5Agg.trueBargeInSuccess, c5Agg.trueBargeInTotal, c0Agg.trueBargeInSuccess, c0Agg.trueBargeInTotal)} |`,
      `| **EOU 句中停顿(1.4–1.5s)过早抢话次数** | ${ratio(c0Agg.eouPrematureCutInCount, c0Agg.eouPauseWindowsTotal)} | **${ratio(c5Agg.eouPrematureCutInCount, c5Agg.eouPauseWindowsTotal)}** | ${ratioDiff(c5Agg.eouPrematureCutInCount, c5Agg.eouPauseWindowsTotal, c0Agg.eouPrematureCutInCount, c0Agg.eouPauseWindowsTotal)} |`,
      `| **首包音频延迟中位数** | ${msFmt(c0Agg.medianFirstAiAudioLatencyMs)} | ${msFmt(c5Agg.medianFirstAiAudioLatencyMs)} | — |`,
      `| **真实打断止音延迟中位数** | ${msFmt(c0Agg.medianBargeInStopLatencyMs)} | ${msFmt(c5Agg.medianBargeInStopLatencyMs)} | — |`,
      `| **有效对话单价 / 含死锁加权单价 (USD/min)** | $${c0Agg.activeWeightedUsdPerMin.toFixed(4)} / $${c0Agg.weightedUsdPerMin.toFixed(4)} | **$${c5Agg.activeWeightedUsdPerMin.toFixed(4)}** / $${c5Agg.weightedUsdPerMin.toFixed(4)} | C0 含 $0 死锁拉低总均值 |`,
      "",
    ];
  };

  // Generate comprehensive Chinese + technical Markdown report
  const c0R1 = byConfigBalancedR1.find((c) => c.configId === "C0_default");
  const c5R1 = byConfigBalancedR1.find((c) => c.configId === "C5_recommended");

  const r1ScenarioCount = new Set(r1Results.map((r) => r.scenarioId)).size;
  const r1ConfigCount = new Set(r1Results.map((r) => r.configId)).size;

  const lines: string[] = [];
  lines.push(`# Azure Voice Live 降噪（PNS / DNS）、动态 VAD 与语义 EOU 基准测试报告`);
  lines.push("");
  lines.push(`- **Run ID**: \`${runId}\``);
  lines.push(`- **生成时间**: ${summary.generatedAt}`);
  lines.push(`- **Endpoint / Region**: \`${summary.endpoint}\` (\`${summary.region}\`)`);
  lines.push(`- **API Version / Model / Agent Voice**: \`${summary.apiVersion}\` / \`${summary.model}\` / \`${summary.voiceName}\``);
  lines.push(`- **总计评测运行**: ${summary.totalRuns} 次多轮实测对话（平衡 ${r1ConfigCount}×${r1ScenarioCount} 消融矩阵 ${r1Results.length} 场${hasMultiRepeatSubset ? ` + 重点场景 \`r2–r3\` 稳定性复测 ${results.length - r1Results.length} 场` : ""}） | 总时长 ${summary.totalDurationMin.toFixed(2)} 分钟 | 总计费（列表价） **$${summary.totalUsd.toFixed(4)}** | 加权单价 **$${summary.weightedUsdPerMin.toFixed(4)}/min**`);
  lines.push(`- **交互式试听对比页**: [listening_review.html](./listening_review.html)`);
  lines.push("");

  // Section 1: Executive Head-to-Head C5_recommended vs C0_default
  lines.push(`## 1. 核心结论：推荐配置 (\`C5_recommended\`) vs 默认配置 (\`C0_default\`)`);
  lines.push("");
  if (c0R1 && c5R1) {
    lines.push(`### 1.1 全 ${r1ScenarioCount} 场景平衡单轮对决（\`r1\`, ${r1ScenarioCount} 场景 × 1 轮，1:1 严格对齐）`);
    lines.push("");
    lines.push(...renderHeadToHeadTable(c0R1, c5R1));
  }

  if (stabilityScenarioIds.length > 0) {
    const c0Stab = aggregateRuns(
      "C0_default",
      configMap.get("C0_default")?.label ?? "C0_default",
      results.filter(
        (r) => r.configId === "C0_default" && stabilityScenarioIds.includes(r.scenarioId),
      ),
    );
    const c5Stab = aggregateRuns(
      "C5_recommended",
      configMap.get("C5_recommended")?.label ?? "C5_recommended",
      results.filter(
        (r) => r.configId === "C5_recommended" && stabilityScenarioIds.includes(r.scenarioId),
      ),
    );
    lines.push(
      `### 1.2 核心 ${stabilityScenarioIds.length} 场景 3 轮稳定性复测汇总（\`r1–r3\`, 共 ${c0Stab.runsCount + c5Stab.runsCount} 场）`,
    );
    lines.push("");
    lines.push(
      `> 覆盖场景：${stabilityScenarioIds.map((s) => `\`${s}\``).join("、")}。每场景每配置连续实测 3 轮，验证关键结论非单次随机波动。`,
    );
    lines.push("");
    lines.push(...renderHeadToHeadTable(c0Stab, c5Stab));
  }

  lines.push(`> **统计透明度说明（Deadlock / Survivorship Bias）**：在连续高噪展会人声场景（\`S2\` +5dB、\`S3\` 0dB、\`S4\` -5dB）下，\`C0_default\`（\`server_vad\` 且无降噪）会出现 **VAD 永远无法判定语音结束的零响应死锁**（整场对话 0 条转写、0 次工具调用、0 费用、\`~5 min\` 空等超时）。若直接看原始均值，死锁会导致 \`C0_default\` 的旁人泄漏计数为 0 且总计费被 \`$0\` 场次拉低，而活跃配置在极端 \`-5 dB\` 下若偶发转写旁人长句则会令未封顶的原始平均 CER 超过 100%。因此本报告同时展示 **零响应死锁场次**、**封顶 CER (\`min(CER, 100%)\`)**、**中位 CER** 与 **有效对话单价（剔除 $0 死锁场次）**。`);
  lines.push("");

  // Section 2: Full 6-Config Ablation Matrix (strictly balanced r1 so C0/C5 are 100% comparable to C1-C4)
  lines.push(
    `## 2. 六组消融配置全景对比（严格平衡 \`r1\` ${r1Results.length} 场：Denoise × Detection Input × Dynamic VAD × EOU）`,
  );
  lines.push("");
  lines.push(`| Config | 配置说明 | Runs (P/Pt/F/E · 死锁) | 封顶 CER (中位 / 原始) | 关键词召回 | Tool 准确率 | 旁人泄漏 | 空闲误触发 | 播报误打断 (旁/附/非人) | 真实打断 | EOU 抢话 | 首包延迟 | 有效单价 (总加权) |`);
  lines.push(`|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|`);
  for (const c of byConfigBalancedR1) {
    const pbSummary = `${c.playbackBystanderFalseBargeInCount}/${c.playbackBystanderFalseBargeInTotal} · ${c.playbackBackchannelFalseBargeInCount}/${c.playbackBackchannelFalseBargeInTotal} · ${c.playbackNonHumanFalseBargeInCount}/${c.playbackNonHumanFalseBargeInTotal}`;
    lines.push(
      `| \`${c.configId}\` | ${c.label} | ${c.runsCount} (${c.passCount}/${c.partialCount}/${c.failCount}/${c.infraErrorCount} · ${c.deadlockCount}锁) | ${pct(c.cappedAvgCer)} (${pctOrDash(c.medianCer)} / ${pct(c.avgCer)}) | ${pct(c.avgKeywordRecall)} | ${ratio(c.toolChecksPassed, c.toolChecksTotal)} | ${c.bystanderLeakCount} | ${ratio(c.idleFalseTriggerCount, c.idleFalseTriggerTotal)} | ${pbSummary} | ${ratio(c.trueBargeInSuccess, c.trueBargeInTotal)} | ${ratio(c.eouPrematureCutInCount, c.eouPauseWindowsTotal)} | ${msFmt(c.medianFirstAiAudioLatencyMs)} | $${c.activeWeightedUsdPerMin.toFixed(4)} ($${c.weightedUsdPerMin.toFixed(4)}) |`,
    );
  }
  lines.push("");

  // Section 3: Category Breakdowns (strictly balanced r1)
  const catTitles: Record<string, string> = {
    "0_clean_baseline": "3.0 无噪音纯净基线（S0 ∞ dB Clean Baseline：4 轮车内控制 + 问答混合交互，7 工具全验证）",
    A_exhibition_human_snr: "3.1 A类：展会多信噪比人声干扰（S1 +15dB / S2 +5dB / S3 0dB / S4 -5dB）",
    B_nonhuman_noise: "3.2 B类：纯非人声噪音专项（S5 宽带风雨路噪 / S6 瞬态键盘鸣笛关门 / S7 MUSAN 多展台动态 BGM）",
    C_car_window_ramp: "3.3 C类：静音启动 PNS 注册 → 车窗渐开噪音爬坡（S8 纯非人声风振 vs S9 风振+后排乘客混合）",
    D_duplex_vad_eou: "3.4 D类：全双工动态 VAD + 语义 EOU 极限压测（S10 瞬态/旁人/附和/1.5s停顿/真打断）",
  };

  lines.push(`## 3. 分场景大类表现拆解（平衡 \`r1\` 六配置对比）`);
  lines.push("");
  for (const cat of categories) {
    lines.push(`### ${catTitles[cat] ?? cat}`);
    lines.push("");
    lines.push(`| Config | 死锁 | 封顶 CER (原始) | 关键词召回 | Tool 准确率 | 旁人泄漏 | 空闲误触发 | 播报误打断 (旁/附/非人) | 真实打断 | EOU 抢话 | 首包延迟 |`);
    lines.push(`|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|`);
    for (const c of byCategoryAndConfigBalancedR1[cat] ?? []) {
      const pbSummary = `${c.playbackBystanderFalseBargeInCount}/${c.playbackBystanderFalseBargeInTotal} · ${c.playbackBackchannelFalseBargeInCount}/${c.playbackBackchannelFalseBargeInTotal} · ${c.playbackNonHumanFalseBargeInCount}/${c.playbackNonHumanFalseBargeInTotal}`;
      lines.push(
        `| \`${c.configId}\` | ${c.deadlockCount}/${c.runsCount} | ${pct(c.cappedAvgCer)} (${pct(c.avgCer)}) | ${pct(c.avgKeywordRecall)} | ${ratio(c.toolChecksPassed, c.toolChecksTotal)} | ${c.bystanderLeakCount} | ${ratio(c.idleFalseTriggerCount, c.idleFalseTriggerTotal)} | ${pbSummary} | ${ratio(c.trueBargeInSuccess, c.trueBargeInTotal)} | ${ratio(c.eouPrematureCutInCount, c.eouPauseWindowsTotal)} | ${msFmt(c.medianFirstAiAudioLatencyMs)} |`,
      );
    }
    lines.push("");
  }

  // Section 3.5: Per-scenario 3-repeat stability breakdown for C0 vs C5
  if (stabilityScenarioIds.length > 0) {
    lines.push(`### 3.5 核心场景 3 轮稳定性逐项拆解（\`C0_default\` vs \`C5_recommended\`, \`r1–r3\`）`);
    lines.push("");
    lines.push(`| 场景 | C0 Pass/Part/Fail (死锁) | C5 Pass/Part/Fail (死锁) | C0 Tool (3轮合计) | C5 Tool (3轮合计) | C0 封顶 CER | C5 封顶 CER | C0 播报误打断 | C5 播报误打断 | C0 真打断 / EOU | C5 真打断 / EOU |`);
    lines.push(`|---|---|---|---|---|---:|---:|---:|---:|---:|---:|`);
    for (const sid of stabilityScenarioIds) {
      const c0Sc = aggregateRuns(
        "C0_default",
        "C0_default",
        results.filter((r) => r.configId === "C0_default" && r.scenarioId === sid),
      );
      const c5Sc = aggregateRuns(
        "C5_recommended",
        "C5_recommended",
        results.filter((r) => r.configId === "C5_recommended" && r.scenarioId === sid),
      );
      const c0Pb = `${c0Sc.playbackBystanderFalseBargeInCount + c0Sc.playbackBackchannelFalseBargeInCount + c0Sc.playbackNonHumanFalseBargeInCount}/${c0Sc.playbackBystanderFalseBargeInTotal + c0Sc.playbackBackchannelFalseBargeInTotal + c0Sc.playbackNonHumanFalseBargeInTotal}`;
      const c5Pb = `${c5Sc.playbackBystanderFalseBargeInCount + c5Sc.playbackBackchannelFalseBargeInCount + c5Sc.playbackNonHumanFalseBargeInCount}/${c5Sc.playbackBystanderFalseBargeInTotal + c5Sc.playbackBackchannelFalseBargeInTotal + c5Sc.playbackNonHumanFalseBargeInTotal}`;
      const c0BiEou = `${c0Sc.trueBargeInSuccess}/${c0Sc.trueBargeInTotal} · ${c0Sc.eouPrematureCutInCount}/${c0Sc.eouPauseWindowsTotal}`;
      const c5BiEou = `${c5Sc.trueBargeInSuccess}/${c5Sc.trueBargeInTotal} · ${c5Sc.eouPrematureCutInCount}/${c5Sc.eouPauseWindowsTotal}`;
      lines.push(
        `| \`${sid}\` | ${c0Sc.passCount}/${c0Sc.partialCount}/${c0Sc.failCount} (${c0Sc.deadlockCount}锁) | **${c5Sc.passCount}/${c5Sc.partialCount}/${c5Sc.failCount}** (${c5Sc.deadlockCount}锁) | ${ratio(c0Sc.toolChecksPassed, c0Sc.toolChecksTotal)} | **${ratio(c5Sc.toolChecksPassed, c5Sc.toolChecksTotal)}** | ${pct(c0Sc.cappedAvgCer)} | **${pct(c5Sc.cappedAvgCer)}** | ${c0Pb} | **${c5Pb}** | ${c0BiEou} | **${c5BiEou}** |`,
      );
    }
    lines.push("");
  }

  // Section 4: Per-Scenario Matrix (Config x Scenario)
  lines.push(`## 4. 逐场景细分对比（全量运行明细）`);
  lines.push("");
  for (const sc of scenarios) {
    const scRuns = results.filter((r) => r.scenarioId === sc.id);
    if (scRuns.length === 0) continue;
    lines.push(`### ${sc.id} — ${sc.name}`);
    lines.push(`> ${sc.description}`);
    lines.push("");
    lines.push(`| Config | Repeat | 状态 | 死锁 | CER | 关键词 | Tool | 旁人泄漏 | 空闲误触 | 播报误打断 | EOU抢话 | 真打断 | 录音 / 详情 |`);
    lines.push(`|---|---:|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---|`);
    for (const r of scRuns) {
      const pbCnt =
        r.evaluation.playbackBystanderFalseBargeInCount +
        r.evaluation.playbackBackchannelFalseBargeInCount +
        r.evaluation.playbackNonHumanFalseBargeInCount;
      const pbTot =
        r.evaluation.playbackBystanderFalseBargeInTotal +
        r.evaluation.playbackBackchannelFalseBargeInTotal +
        r.evaluation.playbackNonHumanFalseBargeInTotal;
      lines.push(
        `| \`${r.configId}\` | r${r.repeatIndex} | ${r.status} | ${isRunDeadlocked(r) ? "YES" : "no"} | ${pct(r.evaluation.avgCer)} | ${pct(r.evaluation.avgKeywordRecall)} | ${ratio(r.evaluation.toolChecksPassed, r.evaluation.toolChecksTotal)} | ${r.evaluation.bystanderLeakCount} | ${ratio(r.evaluation.idleFalseTriggerCount, r.evaluation.idleFalseTriggerTotal)} | ${ratio(pbCnt, pbTot)} | ${ratio(r.evaluation.eouPrematureCutInCount, r.evaluation.eouPauseWindowsTotal)} | ${ratio(r.evaluation.trueBargeInSuccess, r.evaluation.trueBargeInTotal)} | [wav](../${r.artifacts.stereoWav}) / [json](../${r.artifacts.resultJson}) |`,
      );
    }
    lines.push("");
  }

  // Section 5: Forensic Engineering Findings & Parameter-Level Recommendations
  lines.push(`## 5. 关键机制取证与工程落地建议（来自事件日志与消融对照）`);
  lines.push("");
  lines.push(`1. **无噪音纯净基线（\`S0_clean_baseline\`, ∞ dB）根因修复与 4 轮车内控制+问答升级：全矩阵 10/10 PASS，PNS 安静环境零副损伤**：`);
  lines.push(`   - **旧版纯静音为何未能 PASS 的根因取证**：早期版本中 \`S0\` 复用展会 3 轮 \`booth_assistant\` 提示词，而系统指令要求预约前必须二次口头确认——导致即使 \`C5\`/\`C2\`/\`C4\` 取得 \`0.0% CER\` 与 \`100% KW\`（完整识别姓氏“陈”、时段“15:30”与 11 位手机号），\`gpt-realtime-2.1\` 仍保守追问确认（“请问登记为陈先生还是陈女士？”），固定 3 轮录音无法提供第 4 轮应答，从而被判 \`2/3 Tool\` 未 PASS。解除该提示词陷阱后（信息齐全即直接预约），同步将 \`S0\` 升级为更贴近车载量产的 **4 轮纯静音车内多轮混合交互（控制类 + 问答 Query，共 7 个工具调用）**：T1 多域车控（空调 22°C + 关车窗 + 暖白色氛围灯）→ T2 问答查询（上海天气 + 是否适合开窗透气）→ T3 知识问答与 POI 查询（胎压复位方法 + 附近快充站）→ T4 连续车控（导航浦东机场 T2 + 主驾座椅通风 2 档）。`);
  lines.push(`   - **升级后实测结果**：\`S0_clean_baseline\` **10/10 场次 100% PASS（70/70 工具全部命中，10/10 零重叠）**。其中 **\`C5_recommended\`**（3 轮复测）连续 12/12 轮次保持 **0.0% CER、100.0% 关键词召回、21/21 (100.0%) Tool 准确**，首包延迟中位数 \`2050 ms\`（仅比 \`C0_default\` 的 \`2000 ms\` 高 \`+50 ms\`），有效单价 \`$0.0729/min\` 甚至略低于 \`C0_default\`（\`$0.0741/min\`）。反观 \`C0_default\`（\`gpt-4o-transcribe\`）3 轮虽全过，但平均 CER 为 \`2.3%\`（r2 出现 1 处近音错字“适→是”，r3 Turn 2 发生简体→繁体漂移“順便說說，今天是不適合開窗透氣”），印证 \`azure-speech-streaming\` + \`PNS(mas_dns)\` 在纯静音多轮混合交互下既无音质副损伤，又具更高中文规范度。`);
  lines.push(`2. **默认 \`server_vad\` 在连续展会人声底噪（\`<= +5 dB\`）下发生彻底死锁，而 \`azure_semantic_vad\` + \`mas_dns\` 可保持系统可用**：`);
  lines.push(`   - 解除 \`booth_assistant\` Turn 3 二次确认陷阱并重跑 \`S1\`（+15 dB）全套 10 场后，**\`C5_recommended\`** 3 轮 Tool 准确跃升至 **9/9 (100.0%)**、平均 CER 降至 **3.6%**、关键词召回 **100.0%**、空闲误触 **0/3**、播报误打断 **0/3**（仅因 T1 尾部漏入 2 字旁人尾音 \`老王起\` 记为 \`partial\`，T2/T3 均零泄漏）；**\`C3_pns_rawec_full\`** 在 \`S1\` 取得完整 **PASS**（\`0.9% CER\` / \`3/3 Tool\` / \`0\` 泄漏）。反观 \`C0_default\` 在 \`+15 dB\` 下 3 轮 Tool 仅 **3/9 (33.3%)**（0/3、2/3、1/3，2 fail / 1 partial）。`);
  lines.push(`   - 在 \`S2\` (+5 dB)、\`S3\` (0 dB)、\`S4\` (-5 dB) 下，\`C0_default\` 与 \`C1_default_dns\` 的 \`server_vad\` 持续处于语音激活状态，整场无法触发 \`speech_stopped\`，导致 0 响应、0 工具调用（\`S2\` 三轮复测 \`C0_default\` 3/3 全部死锁）；开启 \`azure_semantic_vad\` + \`mas_dns\` 后，\`C5_recommended\` 在 \`S2\`（+5 dB）3 轮 0 死锁且维持 **6/9 (66.7%)** 业务工具完成，直至 \`<= 0 dB\`（旁人多说话人能量等于或高于主说话人）才逼近单麦声学物理极限。`);
  lines.push(`3. **\`detection_input: "mas_dns"\` 在中低信噪比下显著稳于 \`"raw_ec"\`（\`C5\` vs \`C3\`）**：`);
  lines.push(`   - 尽管 \`C3_pns_rawec_full\` 在轻噪 \`S1\` (+15 dB) 单轮拿到 PASS，但在全矩阵平衡 \`r1\`（11 场景）中仅将 \`detection_input\` 从 \`mas_dns\` 改为 \`raw_ec\`，就在 \`S2\` (+5 dB) 出现严重旁人长句锁定（单场 CER 飙升至 552.9%）、在 \`S3\`/\`S4\` 出现 2 场零响应死锁、在纯宽带风雨路噪 \`S5\` 下丢失低信噪比轮次，全矩阵工具准确率跌至 **35/48 (72.9%)**（\`C5\` 为 **39/48 = 81.2%**，且封顶 CER \`34.6%\` 显著优于 \`C3\` 的 \`41.2%\`）。\`mas_dns\` 先经过深度降噪再喂给说话人检测器，对稳态宽带噪音和展会多说话人底噪均显著更稳健。`);
  lines.push(`4. **\`speech_start_detection\` + \`turn_taking_classifier\` 是消除播报期主说话人附和（"嗯，好的，你继续说"）误打断的决定性开关（\`C5\` vs \`C0\` / \`C2\` / \`C4\`）**：`);
  lines.push(`   - 未开启 \`speech_start_detection\` + \`turn_taking_classifier\` 的对照组（\`C0\`/\`C1\`/\`C2\`/\`C4\`）在 \`S10\` 中 100% 被主说话人附和误打断（\`C0_default\` 3/3 全部误打断）。`);
  lines.push(`   - 开启 \`while_assistant_speaking: { num_words: 1, turn_taking_classifier: { threshold: 0.5 } }\`（\`C5_recommended\` 与 \`C3\`）后，AI 播报期附和误打断降至 **0/3 (0.0%)**，同时对真正的新指令打断（"等等，先停一下，别查西湖了，直接帮我导航到上海浦东国际机场二号航站楼"）保持 **3/3 (100.0%)** 稳定召回（\`C0_default\` 仅 1/3）。`);
  lines.push(`5. **语义 EOU (\`microsoft-decision-1\` / \`1.1\`) 的真实停顿容忍窗口边界（\`S10\` vs \`S8\`/\`S9\`）**：`);
  lines.push(`   - 无 EOU 的对照组（\`C0\`/\`C1\`/\`C4\`，仅 \`silence_duration_ms: 500\`）在 \`S10\` Turn 2 的 1.5 s 语义未完停顿（"明白了，那先帮我查一下……[1.5s]……杭州西湖景区附近的停车场"）处高频过早抢话；加入语义 EOU 后，\`C5_recommended\` 在 \`S10\` 3 轮复测中达成 **0/3 (0.0%) 抢话**（\`C0_default\` 为 2/3）。`);
  lines.push(`   - 但在 \`S8\` 强开窗风振噪声叠加 1.4 s 停顿时，\`C5_recommended\` 与 \`C0_default\` 均有 2/3 轮抢话，表明极高非人声底噪会压缩语义 EOU 的物理等待上限；对于强噪音慢语速场景（车载/老年客服），建议将 \`silence_duration_ms\` 从 \`500\` 微调至 \`700–800 ms\`。`);
  lines.push(`6. **纯非人声噪音（\`S5\`–\`S7\`）与静音启动开窗爬坡（\`S8\`–\`S9\`）中的 PNS 声纹边界**：`);
  lines.push(`   - **纯非人声（风/雨/路噪/鸣笛/键盘/门响/MUSAN 多展台 BGM）**：升级 \`S7\` 为真实多展台动态音量 BGM 后，平衡 \`r1\`（\`S5+S6+S7\`，每配置 \`n=3\`）下仅 **\`C5_recommended\`**（CER 9.9% / KW 87.2% / Tool **12/12 = 100.0%**）与 **\`C4_pns_mas_plain_svad\`**（CER 11.6% / KW 83.9% / Tool **12/12 = 100.0%**）保持 100% 业务工具完成率，\`C0\`/\`C1\`/\`C2\` 均为 11/12 (91.7%)，\`C3\` (\`raw_ec\`) 降至 10/12 (83.3%)，所有配置均保持 0 次非人声误打断；3 轮稳定性复测（\`S5+S6+S7\`，\`n=9\`）中 \`C5_recommended\` 总体以 **34/36 (94.4%)** Tool 准确与 **14.1%** CER 领先 \`C0_default\`（33/36 = 91.7% / 15.9% CER）：瞬态冲击 \`S6\` 达 15/15 (100%)、\`S7\` 多展台 BGM 达 12/12 (100%)，在 \`-3 dB\` 极限风雨路噪 \`S5\` 仍以 7/9 (77.8%) 领先 \`C0_default\` 的 6/9 (66.7%)。`);
  lines.push(`   - **静音启动开窗爬坡（\`S8\` 纯风振 vs \`S9\` 风振+后排乘客混合）**：在 \`S8\` 纯非人声开窗爬坡下 \`C5_recommended\` 3 轮拿下 **21/21 (100.0%)** Tool 准确（\`C0_default\` 18/21 = 85.7%）；但在 \`S9\` 中当主说话人完全沉默且近场高能量后排乘客单独发出清晰长句时，若仅凭前 1 轮短句声纹，PNS 仍会被高 SNR 独立旁人唤醒（3/3）。工程上建议：静音冷启动阶段引导用户说满 3–5 秒自然句完成声纹稳定注册，并结合业务层的意图过滤/静默门限兜底。`);
  lines.push(`7. **开源基准语料 MUSAN (OpenSLR SLR17) 升级 \`S7\` 展厅多展台 BGM 的前后对比取证**：`);
  lines.push(`   - **天花板效应消除**：旧版单调合成和弦循环下 6 组配置全部获得 \`PASS | 0.0% CER | 100% KW | 4/4 Tool\`，完全无法区分真实展厅背景音乐压力；替换为基于开源 **MUSAN (OpenSLR SLR17)** 5 首零人声纯器乐曲目构建的 60 s 三层多展台动态音量混音（主展台电音轮播 + 邻台 Hip-Hop 节拍渗漏 + 邻台现场爵士铜管渗漏，\`activeRMS=3800\`，1 s 窗 RMS 动态起伏 \`6.46 dB\`，经 Azure Speech Fast Transcription \`en-US\`/\`zh-CN\` 验证 \`0 phrases\`）后，10 场实测依然保持 **0/10 空闲误触** 与 **10/10 双声道重叠 QA PASS (0 ms)**，但成功拉开了各降噪配置的真实鲁棒性差距：`);
  lines.push(`   - **6 组配置前后对照（旧合成 BGM \`r1\` → 新 MUSAN SLR17 多展台 BGM）**：`);
  lines.push(`     - \`C0_default\`（3 轮复测）：\`PASS (0.0% CER, 4/4)\` → **3/3 PASS，\`0.0% CER\` / \`100% KW\` / \`12/12 (100.0%) Tool\`**（\`gpt-4o-transcribe\` 无降噪在纯乐器混音下保留完整高频辅音，但须注意它在有旁人语音的 \`S1–S4\` 会彻底死锁）。`);
  lines.push(`     - \`C5_recommended\`（3 轮复测）：\`PASS (0.0% CER, 4/4)\` → **2 PASS + 1 PARTIAL，\`1.1% avg CER\`（r1=0.0% / r2=3.3% / r3=0.0%）/ \`93.3% KW\` / \`12/12 (100.0%) Tool\`**；即使 \`r3\` Turn 3 落入音乐高潮谷点（实测有效 SNR \`-3.27 dB\`）仍实现 \`0.0% CER\` 与全工具命中，\`r2\` 仅轻微漏/错两字（"收费站"→"收费"、"车窗"→"侧窗"，有效 SNR \`-3.06 dB\`）但 4 个业务工具全部正确调用。`);
  lines.push(`     - \`C4_pns_mas_plain_svad\`（\`r1\`）：\`PASS (0.0% CER, 4/4)\` → **PASS，\`3.2% CER\` / \`90.0% KW\` / \`4/4 (100.0%) Tool\`**（仅轻微近音替换 "电视塔"→"电视台"、"关上"→"关闭"）。`);
  lines.push(`     - \`C3_pns_rawec_full\`（\`r1\`）：\`PASS (0.0% CER, 4/4)\` → **PARTIAL，\`3.7% CER\` / \`90.0% KW\` / \`3/4 (75.0%) Tool\`**（Turn 1 有效 SNR \`+1.17 dB\` 下丢失 "川菜馆"，仅查询泛化 \`query="餐厅"\`）。`);
  lines.push(`     - \`C2_headset_mas_svad\`（\`r1\`）：\`PASS (0.0% CER, 4/4)\` → **PARTIAL，\`6.6% CER\` / \`90.0% KW\` / \`3/4 (75.0%) Tool\`**——Turn 3 落入强鼓点/铜管高潮（有效 SNR \`-1.02 dB\`）时将 "把车窗都关上" 误识别为 "把车窗都跟上一点"，引发**指令语义反转**：调用 \`control_window({position:"all", open_percent:20})\`（误开窗 20% 而非关闭至 0%）。`);
  lines.push(`     - \`C1_default_dns\`（\`r1\`）：\`PASS (0.0% CER, 4/4)\` → **PARTIAL，\`10.1% CER\` / \`80.0% KW\` / \`3/4 (75.0%) Tool\`**（Turn 1 丢 "川菜馆"→"餐馆"，Turn 2 有效 SNR \`-0.13 dB\` 下出现繁体漂移 "儘量避開收費站"，Turn 3 有效 SNR \`-0.98 dB\` 下 "二十三度"→"二十三点"）。`);
  lines.push(`   - **动态音量相位耦合说明**：由于 60 s MUSAN 三层混音具有真实展厅 \`6.46 dB\` 瞬时响度起伏，各配置 AI 第 1/2 轮播报时长微小差异会自然改变 Turn 2/Turn 3 落入音乐强弱拍的相对相位（本批 10 场实测 Turn 2 有效 SNR 分布 \`-0.13 dB\` 至 \`+6.60 dB\`，Turn 3 有效 SNR 分布 \`+0.09 dB\` 低至 \`-3.27 dB\`）；这正体现真实动态音乐与稳态合成循环的本质差异，也是对核心配置执行 \`r1–r3\` 复测的必要原因。`);
  lines.push(`8. **全局综合排名与终端选型建议（\`C5\` 开放麦/车载/展会 vs \`C2\` 近讲耳麦）**：`);
  lines.push(`   - **全矩阵平衡 \`r1\`（11 场景 66 场，48 工具检查）**：**\`C5_recommended\`** 以 **34.6% 封顶 CER（全矩阵最低）** 与 **39/48 (81.2%) 工具准确率（并列最高）** 居综合首位，并同时兼顾 \`1/1\` 真打断、\`0/3\` 附和误打断（S10 3 轮）与仅 \`1\` 场死锁（-5 dB 物理极限）；全量 29 场头对头复测（132 工具）下 \`C5\` 以 **115/132 (87.1%) Tool / 28.3% 封顶 CER / 1 死锁** 全面领先 \`C0_default\`（**98/132 = 74.2% Tool / 35.5% 封顶 CER / 5 死锁**）。`);
  lines.push(`   - **近讲抗噪耳麦场景（\`C2\`）**：\`C2_headset_mas_svad\`（\`azure_deep_noise_suppression_headset\` + \`mas_dns\` + 普通 \`azure_semantic_vad\`）在平衡 \`r1\` 取得 \`35.0%\` 封顶 CER（\`17.2%\` 中位 CER）、\`39/48 (81.2%)\` 工具准确率、\`0\` 死锁与更低的 \`$0.0712/min\` 单价；但在 MUSAN 动态音乐 \`S7\` 强起伏段出现“关窗→开窗 20%”误操作，且缺少 \`turn_taking_classifier\` 无法过滤播报期附和误打断。若终端为**单人近讲耳麦**，可在 \`azure_deep_noise_suppression_headset (mas_dns)\` 基础上叠加 \`turn_taking_classifier\` + \`microsoft-decision-1.1\`。`);
  lines.push(`   - **开放麦/车载/展会场景（\`C5\`）**：若存在多展台动态 BGM、车窗开闭风噪或旁人语音干扰，应优先采用推荐配置 **\`C5_recommended\`**（\`azure_personal_noise_suppression\` + \`detection_input: "mas_dns"\` + \`azure_semantic_vad\` + \`speech_start_detection\` + \`turn_taking_classifier\` + \`microsoft-decision-1.1\` + \`azure-speech-streaming\`）。`);
  lines.push("");

  // Section 6: 6-Category Token Cost Breakdown & Native Default Audit + Protocol Disclosures
  lines.push(`## 6. 6 类 Token 成本拆解、计费口径与协议约束披露`);
  lines.push("");
  lines.push(`### 6.1 计费口径与协议硬约束披露`);
  lines.push(`- **价格映射披露**：当前 \`eastus2\` 预览模型 \`${summary.model}\` 在 \`src/pricing.ts\` 中按公开 \`gpt-realtime\` 6 类 Token 列表价估算（Text In \`$4.00/1M\`、Cached Text \`$0.40/1M\`、Audio In \`$32.00/1M\`、Cached Audio \`$0.40/1M\`、Text Out \`$16.00/1M\`、Audio Out \`$64.00/1M\`）。若后续 Azure 官方对 \`gpt-realtime-2.1\` 发布差异化 GA 单价，可按 \`summary.json\` 与各 \`result.json\` 中的原始 6 类 Token 计数无损重算。`);
  lines.push(`- **语义 EOU 模型版本变更披露（\`microsoft-decision-1\` → \`microsoft-decision-1.1\`）**：在重测升级后的 \`S0_clean_baseline\` 与 \`S1_exhibition_human_15db\`（20 场实测）期间，Azure Voice Live \`eastus2\`（\`${summary.apiVersion}\`）服务端已正式下线 \`microsoft-decision-1\`（返回 \`not supported\`）并升级至 \`microsoft-decision-1.1\`。因此 \`cases/configs.json\` 中 \`C3\`/\`C5\` 已同步切换为 \`microsoft-decision-1.1\`；本报告 102 场数据中 \`S0\`/\`S1\` 的 8 场 EOU 实测回显为 \`microsoft-decision-1.1\`，先前完成的 \`S2\`–\`S10\` 的 32 场 EOU 实测保留原始 \`microsoft-decision-1\` 回显，每场准确版本均记录于对应 \`result.json\` 与 \`player-data.json\` 的 \`eouModel\` 字段中。`);
  lines.push(`- **转写模型协议硬约束披露**：实测 Azure Voice Live \`${summary.apiVersion}\` 服务端强制校验 \`azure-speech-streaming\` 只能与 \`azure_semantic_vad*\` 搭配（若在 \`server_vad\` 下强行指定，服务端立即返回 \`streaming_transcription_requires_local_vad\`），且 \`azure-speech-streaming\` 要求完整 BCP-47 语种码 \`"zh-CN"\`。因此默认对照组 \`C0_default\` 与 \`C1_default_dns\` 在 \`server_vad\` 下使用 \`gpt-4o-transcribe\` (\`"language": "zh"\`)，而 \`C2\`–\`C5\` 统一使用 \`azure-speech-streaming\` (\`"language": "zh-CN"\`)。`);
  lines.push("");
  lines.push(`### 6.2 全量运行 6 类 Token 成本拆解（All Runs）`);
  lines.push("");
  lines.push(`| Config | Runs (死锁) | Text In ($) | Cached Text ($) | Audio In ($) | Cached Audio ($) | Text Out ($) | Audio Out ($) | Total ($) | 总时长 (min) | 加权 USD/min | 有效对话 USD/min |`);
  lines.push(`|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|`);
  for (const cid of presentConfigIds) {
    const crs = results.filter((r) => r.configId === cid);
    const agg = byConfig.find((a) => a.configId === cid);
    const ti = crs.reduce((s, r) => s + r.cost.textInputUsd, 0);
    const cti = crs.reduce((s, r) => s + r.cost.cachedTextInputUsd, 0);
    const ai = crs.reduce((s, r) => s + r.cost.audioInputUsd, 0);
    const cai = crs.reduce((s, r) => s + r.cost.cachedAudioInputUsd, 0);
    const to = crs.reduce((s, r) => s + r.cost.textOutputUsd, 0);
    const ao = crs.reduce((s, r) => s + r.cost.audioOutputUsd, 0);
    const tot = crs.reduce((s, r) => s + r.cost.totalUsd, 0);
    const min = crs.reduce((s, r) => s + r.durationMs, 0) / 60_000;
    lines.push(
      `| \`${cid}\` | ${crs.length} (${agg?.deadlockCount ?? 0}锁) | ${ti.toFixed(4)} | ${cti.toFixed(4)} | ${ai.toFixed(4)} | ${cai.toFixed(4)} | ${to.toFixed(4)} | ${ao.toFixed(4)} | **$${tot.toFixed(4)}** | ${min.toFixed(2)} | $${(min > 0 ? tot / min : 0).toFixed(4)} | **$${(agg?.activeWeightedUsdPerMin ?? 0).toFixed(4)}** |`,
    );
  }
  lines.push("");

  // Show actual C0_default session.created & C5_recommended session.updated snapshots
  const c0Sample = results.find((r) => r.configId === "C0_default" && r.sessionCreatedRaw);
  const c5Sample = results.find((r) => r.configId === "C5_recommended" && r.sessionUpdatedRaw);
  if (c0Sample?.sessionCreatedRaw) {
    lines.push(`### 6.3 服务端原生默认配置快照（\`C0_default\` \`session.created\` 实测回显）`);
    lines.push("```json");
    lines.push(
      JSON.stringify(
        {
          turn_detection: c0Sample.sessionCreatedRaw.turn_detection ?? null,
          input_audio_noise_reduction: c0Sample.sessionCreatedRaw.input_audio_noise_reduction ?? null,
          input_audio_echo_cancellation: c0Sample.sessionCreatedRaw.input_audio_echo_cancellation ?? null,
          input_audio_transcription: c0Sample.sessionCreatedRaw.input_audio_transcription ?? null,
        },
        null,
        2,
      ),
    );
    lines.push("```");
    lines.push("");
  }
  if (c5Sample?.sessionUpdatedRaw) {
    lines.push(`### 6.4 推荐配置生效校验快照（\`C5_recommended\` \`session.updated\` 实测回显，Echo Validation: ${c5Sample.echoValidation.passed ? "PASS" : "FAIL"}）`);
    lines.push("```json");
    lines.push(
      JSON.stringify(
        {
          turn_detection: c5Sample.sessionUpdatedRaw.turn_detection ?? null,
          input_audio_noise_reduction: c5Sample.sessionUpdatedRaw.input_audio_noise_reduction ?? null,
          input_audio_echo_cancellation: c5Sample.sessionUpdatedRaw.input_audio_echo_cancellation ?? null,
          input_audio_transcription: c5Sample.sessionUpdatedRaw.input_audio_transcription ?? null,
        },
        null,
        2,
      ),
    );
    lines.push("```");
    lines.push("");
  }

  // Section 7: Stereo Overlap QA & Methodology Caveats
  const qaFails = results.filter((r) => !r.overlapQa.passed);
  lines.push(`## 7. 双声道音频重叠 QA 与方法论说明`);
  lines.push("");
  lines.push(`- **Stereo Overlap QA (` + "`0.25s`" + ` 窗口, RMS > 300)**: ${results.length - qaFails.length}/${results.length} 次运行无非预期 >=1.0s 重叠抢话。`);
  if (qaFails.length > 0) {
    lines.push(`- **检出非预期重叠的运行（重点用于观察 EOU 过早抢话 / 误触发抢话现象）**:`);
    for (const r of qaFails.slice(0, 15)) {
      lines.push(
        `  - \`${r.configId}\` × \`${r.scenarioId}\` r${r.repeatIndex}: ${r.overlapQa.unexpectedOverlapCount} 处非预期重叠，最长 ${r.overlapQa.maxUnexpectedOverlapMs} ms（[wav](../${r.artifacts.stereoWav})）`,
      );
    }
  }
  lines.push(`- **方法论声明**:`);
  lines.push(`  1. 所有主说话人与旁人语料由 Azure Neural TTS 合成后统一标定至 activeRMS = 3800.0（±0.05 dB）。非人声素材包括：本地真实风/雨/室内/键盘/鼠标/门响/铃声 WAV、DSP 合成的 55–260 Hz 路噪、18–32 Hz 开窗风振（Helmholtz buffeting）与双音喇叭，以及基于标准开源基准语料 **MUSAN (OpenSLR SLR17; Snyder et al., 2015)** 5 首纯器乐（\`vocals=N\`，经 Azure Speech Fast Transcription 验证 \`0 phrases\`）构建的 60 s 三层展厅多展台动态音量 BGM（\`ambient_nonhuman_bgm_music.wav\`，\`activeRMS=3800.0\`，1 s 窗 RMS 动态起伏 \`6.46 dB\`）。**采样率带宽披露**：MUSAN 原始 WAV 为 16 kHz（有效音频带宽 0–8 kHz），构建脚本以 3:2 多相滤波器无混叠重采样至 24 kHz 与主语音对齐；该带宽已完整覆盖人声基频、共振峰及绝大部分音乐主能量，高于 8 kHz 的空气感高频由静音填充。`);
  lines.push(`  2. 运行器使用原生 WebSocket 直接收发完整 \`session.update\` / \`session.updated\` JSON，规避旧版 typed SDK 丢弃 \`detection_input\`、\`speech_start_detection\`、\`turn_taking_classifier\` 等新增字段的风险，并对每次运行强制执行 \`requiredEchoChecks\` 校验。`);
  lines.push(`  3. 后处理评分已通过单元测试与无损 \`reeval\` 验证：旁人泄漏检测自动排除主说话人自身参考文本中合法出现的词汇（如"展台"），空闲/播报干扰审计窗口严格截止于下一主轮次 \`userAudioStartOffsetMs\` 之前，杜绝误计主说话人合法发言。`);
  lines.push(`  4. 固定预录多轮语料无法像真实人类那样根据 Agent 意外追问动态改口，因此工具准确率与 CER/关键词/误触发/误打断指标需结合交互式试听页与 \`events.jsonl\` 联合解读。`);
  lines.push("");
  lines.push(`### 7.1 开源音乐素材引用与许可归属（MUSAN / OpenSLR SLR17）`);
  lines.push("");
  lines.push(`- **语料引用**: Snyder, D., Chen, G., & Povey, D. (2015). *MUSAN: A Music, Speech, and Noise Corpus*. [arXiv:1510.08484](https://arxiv.org/abs/1510.08484) · [OpenSLR SLR17](https://www.openslr.org/17/)。`);
  lines.push(`- **混音衍生说明**: \`fixtures/assets/ambient_nonhuman_bgm_music.wav\` 由下方 5 首 MUSAN 纯器乐曲目（\`vocals=N\`）经 16→24 kHz 3:2 多相重采样、RMS 标定、邻台展厅 EQ/早反射滤波与三层动态音量曲线混音而成（完整元数据与 SHA-256 见 \`fixtures/manifest.json\`）：`);
  lines.push("");
  lines.push(`| MUSAN Track ID | 曲名 / 专辑 | 创作者 | 风格 | 混音角色与截取片段 | 许可协议 | 原始来源 | SHA-256 (前 12 位) |`);
  lines.push(`|---|---|---|---|---|---|---|---|`);
  lines.push(`| \`music-jamendo-0042\` | **infradrums** (*male magnetics*) | Bod | electronica | 主展台前景 0–20 s (\`45.0–66.2 s\`) | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) | [Jamendo](https://www.jamendo.com/en/list/a85814/male-magnetics) | \`739a5cdeaf3a\` |`);
  lines.push(`| \`music-fma-0030\` | **Hanami (花見)** (*Emotion Music*) | Fabian Measures | pop, electronica | 主展台前景 20–40 s (\`30.0–51.2 s\`) | [CC BY (FMA Attribution)](https://creativecommons.org/licenses/by/4.0/) | [FMA](http://freemusicarchive.org/music/Fabian_Measures/Emotion_Music) | \`c6733283da80\` |`);
  lines.push(`| \`music-fma-0101\` | **Bacterial Love** (*Pop Singles Compilation 2014*) | Rolemusic | pop, electronica | 主展台前景 40–60 s (\`35.0–56.2 s\`) | [CC BY (FMA Attribution)](https://creativecommons.org/licenses/by/4.0/) | [FMA](http://freemusicarchive.org/music/Rolemusic/Pop_Singles_Compilation_2014) | \`1495f8052b69\` |`);
  lines.push(`| \`music-fma-0117\` | **My Love** (*Give Me a Beat*) | Tricky Diesel | hiphop | 邻台 A 渗漏 (\`120–4800 Hz\`, \`-13.0\`~\`-2.8 dB\`, \`20.0–81.0 s\`) | [CC BY (Creative Commons Attribution)](https://creativecommons.org/licenses/by/4.0/) | [FMA](http://freemusicarchive.org/music/Tricky_Diesel/Give_Me_a_Beat) | \`b83149a2fccf\` |`);
  lines.push(`| \`music-fma-0118\` | **Live At Blues Alley (track music-fma-0118)** (*Live At Blues Alley*) | U.S. Army Blues | jazz, blues | 邻台 B 渗漏 (\`180–5200 Hz\`, \`-13.5\`~\`-3.5 dB\`, \`30.0–91.0 s\`) | [Public Domain Mark 1.0](https://creativecommons.org/publicdomain/mark/1.0/) | [FMA](http://freemusicarchive.org/music/US_Army_Blues/Live_At_Blues_Alley/) | \`94146a86728d\` |`);
  lines.push("");

  const reportMdPath = path.join(workspaceRoot, "docs", "pns_benchmark_report.md");
  fs.writeFileSync(reportMdPath, lines.join("\n"), "utf-8");

  return { summaryPath, csvPath, reportMdPath, summary };
}
