#!/usr/bin/env node
/**
 * Exports a GitHub- and GitHub-Pages-ready sanitized publish bundle from `runs/<runId>`:
 * 1. Transcodes all `recording_stereo.wav` -> `audio/runs/<folder>.mp3`
 *    (24 kHz, 64 kbps stereo with `-joint_stereo 0` to keep L=AI and R=Noisy Mic cleanly isolated).
 * 2. Exports sanitized `results/<runId>/summary.json`, `results/<runId>/results.csv` (UTF-8 BOM),
 *    and `results/<runId>/per_run/<folder>/result.json` (endpoint redacted, links updated to MP3/published JSON).
 * 3. Writes sanitized `docs/pns_benchmark_report.md` with working relative links to `../audio/runs/*.mp3`
 *    and `../results/<runId>/...`.
 * 4. Writes `player-data.json`, `.nojekyll`, and `docs/listening_review.html` (redirect to `../index.html`).
 * With --s2s or --zh, export only the corresponding study and selected listening samples.
 */

import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const args = process.argv.slice(2);
const getArg = (flag, fallback) => {
  const idx = args.indexOf(flag);
  return idx >= 0 && args[idx + 1] ? args[idx + 1] : fallback;
};
const RUN_ID = getArg("--run-id", "full_matrix_v1");
const FORCE_AUDIO = args.includes("--force-audio");
const CONCURRENCY = Number(getArg("--concurrency", "6")) || 6;
const REPO_SLUG = "shawnq-msft/test-voicelive-pns";
const PAGES_URL = "https://shawnq-msft.github.io/test-voicelive-pns/";
const REDACTED_ENDPOINT = "https://<your-resource>.cognitiveservices.azure.com";

const RUN_DIR = path.join(ROOT, "runs", RUN_ID);
const AUDIO_OUT_DIR = path.join(ROOT, "audio", "runs");
const RESULTS_OUT_DIR = path.join(ROOT, "results", RUN_ID);
const PER_RUN_OUT_DIR = path.join(RESULTS_OUT_DIR, "per_run");

function redactEndpointStr(val) {
  if (typeof val !== "string") return val;
  return val.replace(
    /https:\/\/[a-z0-9-]+\.(cognitiveservices\.azure\.com|services\.ai\.azure\.com|openai\.azure\.com)/gi,
    REDACTED_ENDPOINT,
  );
}

function deepRedact(obj) {
  if (typeof obj === "string") return redactEndpointStr(obj);
  if (Array.isArray(obj)) return obj.map(deepRedact);
  if (obj && typeof obj === "object") {
    const out = {};
    for (const [k, v] of Object.entries(obj)) {
      if (k === "endpoint") {
        out[k] = REDACTED_ENDPOINT;
      } else {
        out[k] = deepRedact(v);
      }
    }
    return out;
  }
  return obj;
}

function transcodeWavToMp3(inWav, outMp3) {
  return new Promise((resolve, reject) => {
    const ff = spawn(
      "ffmpeg",
      [
        "-y",
        "-v",
        "error",
        "-i",
        inWav,
        "-ac",
        "2",
        "-ar",
        "24000",
        "-c:a",
        "libmp3lame",
        "-b:a",
        "64k",
        "-joint_stereo",
        "0",
        outMp3,
      ],
      { stdio: ["ignore", "pipe", "pipe"] },
    );
    let stderr = "";
    ff.stderr.on("data", (d) => {
      stderr += d.toString();
    });
    ff.on("error", reject);
    ff.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg exited ${code} for ${inWav}: ${stderr}`));
    });
  });
}

async function runPool(items, concurrency, worker) {
  let next = 0;
  let done = 0;
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (true) {
      const i = next++;
      if (i >= items.length) break;
      await worker(items[i], i);
      done += 1;
      if (done % 15 === 0 || done === items.length) {
        console.log(`  [audio] ${done}/${items.length} MP3s ready`);
      }
    }
  });
  await Promise.all(runners);
}

function csvEscape(v) {
  const s = String(v ?? "");
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function isRunDeadlocked(r) {
  return (
    (r.usage?.responsesWithUsage ?? 0) === 0 &&
    (r.turns ?? []).every((t) => !t.assistantTranscript && (t.toolCalls?.length ?? 0) === 0)
  );
}

function computeMedian(vals) {
  if (!vals.length) return null;
  const s = [...vals].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function aggregateRuns(configId, label, runs) {
  const valid = runs.filter((r) => r.status !== "infra_error");
  const deadlockedRuns = valid.filter(isRunDeadlocked);
  const activeRuns = runs.filter((r) => !isRunDeadlocked(r) && r.durationMs > 0);

  const avgCer = valid.length ? valid.reduce((s, r) => s + r.evaluation.avgCer, 0) / valid.length : 1;
  const cappedAvgCer = valid.length
    ? valid.reduce((s, r) => s + Math.min(1, r.evaluation.avgCer), 0) / valid.length
    : 1;
  const medianCer = computeMedian(valid.map((r) => r.evaluation.avgCer));
  const avgKeywordRecall = valid.length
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
    .filter((v) => v !== null && v >= 0);
  const biLatencies = valid
    .flatMap((r) => r.turns.map((t) => t.bargeInStopLatencyMs))
    .filter((v) => v !== null && v >= 0);

  const totalUsd = runs.reduce((s, r) => s + r.cost.totalUsd, 0);
  const totalDurationMin = runs.reduce((s, r) => s + r.durationMs, 0) / 60_000;
  const weightedUsdPerMin = totalDurationMin > 0 ? totalUsd / totalDurationMin : 0;
  const activeUsd = activeRuns.reduce((s, r) => s + r.cost.totalUsd, 0);
  const activeMin = activeRuns.reduce((s, r) => s + r.durationMs, 0) / 60_000;
  const activeWeightedUsdPerMin = activeMin > 0 ? activeUsd / activeMin : 0;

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
    overlapQaPassedCount: valid.filter((r) => r.overlapQa.passed).length,
  };
}

function studyCosts(rows) {
  const sum = (value) => rows.reduce((n, r) => n + value(r), 0);
  const totalUsd = sum((r) => r.cost.totalUsd);
  const minutes = sum((r) => r.durationMs) / 60000;
  const perMin = rows.map((r) => r.cost.usdPerMin);
  const categories = ["textInput", "cachedTextInput", "audioInput", "cachedAudioInput", "textOutput", "audioOutput"];
  return {
    totalUsd, minutes, weightedUsdPerMin: totalUsd / minutes,
    medianUsdPerMin: computeMedian(perMin), minUsdPerMin: Math.min(...perMin), maxUsdPerMin: Math.max(...perMin),
    meters: categories.map((key) => ({
      key, tokens: sum((r) => r.usage[key]), usd: sum((r) => r.cost[`${key}Usd`]),
    })),
  };
}

async function exportZh() {
  const read = (id) => JSON.parse(fs.readFileSync(path.join(ROOT, "runs", id, "s2s.json"), "utf8"));
  const { runId, rows, missingJobs } = read("zh_v1");
  const smoke = read("zh_v1_smoke");
  const arms = ["C5_zh_control", "C5_zh_multi", "C5_zh_idle"];
  const planned = new Set();
  for (const arm of arms) {
    for (const scenario of ["S0", "S1", "S2", "S3", "S4", "S9", "S10", "S11"]) {
      const repeats = scenario === "S9" || scenario === "S11" ? 3 : 1;
      for (let r = 1; r <= repeats; r++) planned.add(`${arm}_${scenario}_r${r}`);
    }
  }
  if (runId !== "zh_v1" || missingJobs.length || rows.length !== planned.size ||
      smoke.runId !== "zh_v1_smoke" || smoke.missingJobs.length || smoke.rows.length !== 1 ||
      smoke.rows[0].config !== arms[2] || smoke.rows[0].scenario !== "S11_cabin_aside" ||
      !smoke.rows[0].echoPassed || smoke.rows[0].idle?.length !== 2 || smoke.rows[0].turns.length !== 3) {
    throw new Error("Incomplete Chinese VAD study");
  }
  const audio = [];
  const fields = ["config", "scenario", "repeat", "status", "overlayId", "startMs", "endMs", "untilMs",
    "wasAgentSpeaking", "priorInput", "validIdle", "started", "committed", "transcriptCount", "separateAddressee",
    "created", "firstPacketMs", "firstAudibleMs", "toolCalls", "nextTurn", "nextKeywordRecall",
    "nextToolsPassed", "nextToolsTotal", "nextAsr", "nextAudibleMs", "nextRetained"];
  const csv = [fields.join(",")];
  for (const row of rows) {
    const scene = row.scenario.split("_")[0];
    const key = `${row.config}_${scene}_r${row.repeat}`;
    const idleCount = scene === "S11" ? 2 : ["S0", "S10"].includes(scene) ? 0 : 1;
    const turnCount = ["S0", "S9"].includes(scene) ? 4 : 3;
    const validCue = (ms) => Number.isFinite(ms) && ms >= 0 && ms < row.durationMs;
    if (!planned.delete(key) || !row.echoPassed || row.status === "infra_error" ||
        row.apiVersion !== "2026-07-15" || row.region !== "eastus2" ||
        row.model !== "gpt-realtime-2.1" || row.voiceType !== "azure-standard" ||
        row.voice !== "zh-CN-XiaoxiaoMultilingualNeural" || row.chunkMs !== 100 ||
        row.vad !== (row.config === arms[0] ? "azure_semantic_vad" : "azure_semantic_vad_multilingual") ||
        row.idleClassifier !== (row.config === arms[2] ? 0.5 : null) || row.silenceMs !== 500 ||
        row.eou !== "microsoft-decision-1.1" || row.noiseReduction !== "azure_personal_noise_suppression" ||
        row.detectionInput !== "mas_dns" || row.transcription !== "azure-speech-streaming" ||
        row.idle?.length !== idleCount || row.turns.length !== turnCount ||
        row.turns.some((t) => !validCue(t.userStartMs)) ||
        (scene === "S10" && (row.playbackProbes?.length !== 3 ||
          row.playbackProbes.some((p) => !validCue(p.actualStartMs) || typeof p.triggeredFalseEvent !== "boolean")))) {
      throw new Error(`Unexpected Chinese study session: ${key}`);
    }
    for (const probe of row.idle) {
      const record = { ...row, ...probe };
      if (fields.some((field) => record[field] === undefined) ||
          !validCue(probe.startMs) || !(probe.startMs < probe.endMs && probe.endMs < probe.untilMs && probe.untilMs < row.durationMs)) {
        throw new Error(`Incomplete idle audit: ${key} ${probe.overlayId}`);
      }
      csv.push(fields.map((field) => csvEscape(record[field])).join(","));
    }
    if (row.repeat === 1 && ["S2", "S9", "S10", "S11"].includes(scene)) {
      const folder = `${row.config}__${row.scenario}__r1`;
      audio.push({ wav: path.join(ROOT, "runs", runId, folder, "recording_stereo.wav"), file: `${key}.mp3` });
      row.audioUrl = `./audio/zh/${key}.mp3`;
    }
  }
  const out = path.join(ROOT, "results", "zh");
  const audioDir = path.join(ROOT, "audio", "zh");
  fs.mkdirSync(audioDir, { recursive: true });
  await runPool(audio, CONCURRENCY, ({ wav, file }) => transcodeWavToMp3(wav, path.join(audioDir, file)));
  const summary = { runId, arms, costs: studyCosts(rows), excludedSmoke: smoke.rows[0], rows };
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, "summary.json"), JSON.stringify(summary, null, 2) + "\n");
  fs.writeFileSync(path.join(out, "idle.csv"), "\uFEFF" + csv.join("\r\n") + "\r\n");
  console.log(`Exported ${rows.length} calls, ${csv.length - 1} idle windows, ${audio.length} stereo samples.`);
}

async function exportS2s() {
  // Publish only this study, not every local experiment or raw Azure session.
  const phases = {
    smoke: ["smoke_300"],
    screening: [
      "screen_full300", "screen_mini300", "flash_fast180", "full_fast180", "15_fast220",
      "41_fast220", "15_noeou130", "21_race180", "15_brief100", "15_brief_noeou100",
      "15_noeou100", "mini_noeou100", "41_interim130",
    ],
    confirmation: ["confirm_clean", "confirm_stress"],
  };
  const read = (id) => JSON.parse(fs.readFileSync(path.join(ROOT, "runs", id, "s2s.json"), "utf8"));
  const reference = read("full_matrix_v1").summary.filter(({ group }) =>
    / C[05]_\w+ S(0|8|9|10)_/.test(group));
  const trials = [];
  const rows = [];
  const audio = [];
  const out = path.join(ROOT, "results", "s2s");
  const audioDir = path.join(ROOT, "audio", "s2s");
  for (const [phase, ids] of Object.entries(phases)) {
    for (const id of ids) {
      const runId = `s2s_${id}`;
      const report = read(runId);
      if (report.runId !== runId || report.missingJobs.length || report.rows.length !== (phase === "confirmation" ? 3 : 1)) {
        throw new Error(`Incomplete S2S study: ${runId}`);
      }
      trials.push({ runId, phase, summary: report.summary });
      for (const row of report.rows) {
        if (!row.echoPassed || row.voiceType !== "azure-standard" ||
            row.voice !== "zh-CN-XiaoxiaoMultilingualNeural" || row.chunkMs !== 20) {
          throw new Error(`Unexpected S2S session settings: ${runId}`);
        }
        if (phase === "confirmation" || id === "15_noeou130" || id === "41_interim130") {
          const folder = `${row.config}__${row.scenario}__r${row.repeat}`;
          const file = `${id}_${row.scenario.split("_")[0]}_r${row.repeat}.mp3`;
          audio.push({ wav: path.join(ROOT, "runs", runId, folder, "recording_stereo.wav"), file });
          row.audioUrl = `./audio/s2s/${file}`;
        }
        rows.push({ runId, phase, ...row });
      }
    }
  }
  const costs = studyCosts(rows);
  const fields = ["phase", "runId", "model", "config", "scenario", "repeat", "status", "turnIndex",
    "userEndMs", "onset", "s2sMs", "reason", "endToStopMs", "stopToPacketMs", "packetToSpeechMs",
    "fixtureEndToPacketMs", "beforeToolFollowup", "toolFollowupMs", "toolChecksPassed", "toolChecksTotal",
    "earlyTools", "repeatedTools", "malformedTools", "bargeInDuringPlayback", "bargeInDetectionMs", "bargeInStopMs"];
  const csv = [fields.join(",")];
  for (const row of rows) {
    for (const turn of row.turns) {
      const record = { ...row, ...turn };
      csv.push(fields.map((field) => csvEscape(record[field])).join(","));
    }
  }
  fs.mkdirSync(audioDir, { recursive: true });
  await runPool(audio, CONCURRENCY, ({ wav, file }) => transcodeWavToMp3(wav, path.join(audioDir, file)));
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, "summary.json"), JSON.stringify({ reference, trials, costs, rows }, null, 2) + "\n");
  fs.writeFileSync(path.join(out, "turns.csv"), "\uFEFF" + csv.join("\r\n") + "\r\n");
  console.log(`Exported ${rows.length} experiments, ${csv.length - 1} turns, ${audio.length} stereo samples.`);
}

async function main() {
  if (args.includes("--zh")) return exportZh();
  if (args.includes("--s2s")) return exportS2s();
  if (!fs.existsSync(RUN_DIR)) {
    throw new Error(`Run directory not found: ${RUN_DIR}`);
  }
  const configs = JSON.parse(fs.readFileSync(path.join(ROOT, "cases", "configs.json"), "utf-8"));
  const scenarios = JSON.parse(fs.readFileSync(path.join(ROOT, "cases", "scenarios.json"), "utf-8"));
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "fixtures", "manifest.json"), "utf-8"));
  const rawSummary = JSON.parse(fs.readFileSync(path.join(RUN_DIR, "summary.json"), "utf-8"));

  const folders = fs
    .readdirSync(RUN_DIR, { withFileTypes: true })
    .filter((e) => e.isDirectory() && fs.existsSync(path.join(RUN_DIR, e.name, "result.json")))
    .map((e) => e.name)
    .sort();

  console.log(`Exporting ${folders.length} runs from runs/${RUN_ID} ...`);
  fs.mkdirSync(AUDIO_OUT_DIR, { recursive: true });
  fs.mkdirSync(PER_RUN_OUT_DIR, { recursive: true });

  // 1. Transcode all stereo WAVs -> 64kbps dual-channel MP3 (L=AI, R=Noisy Mic), re-encoding if WAV is newer
  await runPool(folders, CONCURRENCY, async (folder) => {
    const inWav = path.join(RUN_DIR, folder, "recording_stereo.wav");
    const outMp3 = path.join(AUDIO_OUT_DIR, `${folder}.mp3`);
    if (!fs.existsSync(inWav)) {
      throw new Error(`Missing WAV: ${inWav}`);
    }
    if (
      !FORCE_AUDIO &&
      fs.existsSync(outMp3) &&
      fs.statSync(outMp3).size > 1024 &&
      fs.statSync(outMp3).mtimeMs >= fs.statSync(inWav).mtimeMs
    ) {
      return;
    }
    await transcodeWavToMp3(inWav, outMp3);
  });

  // 2. Write sanitized per-run result.json copies
  const sanitizedRuns = [];
  for (const folder of folders) {
    const raw = JSON.parse(fs.readFileSync(path.join(RUN_DIR, folder, "result.json"), "utf-8"));
    const clean = deepRedact(raw);
    const mp3Rel = `audio/runs/${folder}.mp3`;
    const jsonRel = `results/${RUN_ID}/per_run/${folder}/result.json`;
    clean.artifacts = {
      stereoAudio: mp3Rel,
      resultJson: jsonRel,
    };
    const dstDir = path.join(PER_RUN_OUT_DIR, folder);
    fs.mkdirSync(dstDir, { recursive: true });
    fs.writeFileSync(path.join(dstDir, "result.json"), JSON.stringify(clean, null, 2), "utf-8");
    sanitizedRuns.push({ folder, run: clean, mp3Rel, jsonRel });
  }
  console.log(`  [results] Wrote ${sanitizedRuns.length} sanitized result.json files`);

  // 3. Write sanitized summary.json & results.csv
  const cleanSummary = deepRedact(rawSummary);
  cleanSummary.endpoint = REDACTED_ENDPOINT;
  cleanSummary.results = cleanSummary.results.map((row) => {
    const folder = `${row.configId}__${row.scenarioId}__r${row.repeatIndex}`;
    const updated = { ...row };
    updated.stereoAudio = `audio/runs/${folder}.mp3`;
    delete updated.stereoWav;
    updated.resultJson = `results/${RUN_ID}/per_run/${folder}/result.json`;
    return updated;
  });
  fs.writeFileSync(
    path.join(RESULTS_OUT_DIR, "summary.json"),
    JSON.stringify(cleanSummary, null, 2),
    "utf-8",
  );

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
    "stereoAudio",
    "resultJson",
  ];
  const csvLines = [
    csvHeaders.join(","),
    ...cleanSummary.results.map((row) => csvHeaders.map((h) => csvEscape(row[h])).join(",")),
  ];
  fs.writeFileSync(
    path.join(RESULTS_OUT_DIR, "results.csv"),
    `\uFEFF${csvLines.join("\r\n")}\r\n`,
    "utf-8",
  );
  console.log(`  [results] Wrote results/${RUN_ID}/summary.json and results.csv`);

  // 4. Sanitize docs/pns_benchmark_report.md so all links point to committed MP3s & published JSONs
  const reportPath = path.join(ROOT, "docs", "pns_benchmark_report.md");
  let md = fs.readFileSync(reportPath, "utf-8");
  md = redactEndpointStr(md);
  // Replace old local wav/json links with published mp3/json links
  md = md.replace(
    /\[wav\]\(\.\.\/runs\/full_matrix_v1\/([^/]+)\/recording_stereo\.wav\) \/ \[json\]\(\.\.\/runs\/full_matrix_v1\/\1\/result\.json\)/g,
    `[mp3](../audio/runs/$1.mp3) / [json](../results/${RUN_ID}/per_run/$1/result.json)`,
  );
  md = md.replace(
    /\[wav\]\(\.\.\/runs\/full_matrix_v1\/([^/]+)\/recording_stereo\.wav\)/g,
    `[mp3](../audio/runs/$1.mp3)`,
  );
  // Update interactive player link line to point to GitHub Pages + repo root index.html + CSV/JSON
  md = md.replace(
    /^- \*\*交互式试听对比页\*\*:.*$/m,
    `- **交互式双声道试听台（GitHub Pages 在线体验）**: [${PAGES_URL}](${PAGES_URL})（本地镜像：[index.html](../index.html)）\n- **机器可读汇总数据**: [summary.json](../results/${RUN_ID}/summary.json) · [results.csv](../results/${RUN_ID}/results.csv)`,
  );
  fs.writeFileSync(reportPath, md, "utf-8");
  console.log(`  [docs] Updated sanitized docs/pns_benchmark_report.md`);

  // 5. Build player-data.json for root index.html GitHub Pages showcase
  const stabilityScenarioIds = scenarios
    .map((s) => s.id)
    .filter((sid) => {
      const c0N = sanitizedRuns.filter((x) => x.run.configId === "C0_default" && x.run.scenarioId === sid).length;
      const c5N = sanitizedRuns.filter((x) => x.run.configId === "C5_recommended" && x.run.scenarioId === sid).length;
      return c0N >= 2 && c5N >= 2;
    });

  const c0Stab = aggregateRuns(
    "C0_default",
    configs.find((c) => c.id === "C0_default")?.label ?? "C0_default",
    sanitizedRuns
      .filter((x) => x.run.configId === "C0_default" && stabilityScenarioIds.includes(x.run.scenarioId))
      .map((x) => x.run),
  );
  const c5Stab = aggregateRuns(
    "C5_recommended",
    configs.find((c) => c.id === "C5_recommended")?.label ?? "C5_recommended",
    sanitizedRuns
      .filter((x) => x.run.configId === "C5_recommended" && stabilityScenarioIds.includes(x.run.scenarioId))
      .map((x) => x.run),
  );

  // Fixture audition metadata (all calibrated 24kHz WAV assets in fixtures/assets/)
  const fixtureMeta = Object.entries(manifest.assets).map(([id, a]) => ({
    id,
    kind: a.kind,
    audioUrl: `./${a.wavPath ?? a.path}`,
    durationMs: a.durationMs,
    activeRms: Math.round(a.activeRms),
    peakAbs: a.peakAbs,
    voice: a.voice ?? null,
    text: a.text ?? null,
    sourceAssets: a.sourceAssets ?? null,
    license: a.license ?? null,
    licenseUrl: a.licenseUrl ?? null,
    attribution: a.attribution ?? null,
    sourceTracks: a.sourceTracks ?? null,
  }));

  const playerData = {
    runId: RUN_ID,
    generatedAt: cleanSummary.generatedAt,
    repoUrl: `https://github.com/${REPO_SLUG}`,
    pagesUrl: PAGES_URL,
    reportUrl: `https://github.com/${REPO_SLUG}/blob/main/docs/pns_benchmark_report.md`,
    csvUrl: `./results/${RUN_ID}/results.csv`,
    summaryJsonUrl: `./results/${RUN_ID}/summary.json`,
    meta: {
      region: cleanSummary.region,
      apiVersion: cleanSummary.apiVersion,
      model: cleanSummary.model,
      voiceName: cleanSummary.voiceName,
      totalRuns: cleanSummary.totalRuns,
      totalUsd: cleanSummary.totalUsd,
      totalDurationMin: cleanSummary.totalDurationMin,
      weightedUsdPerMin: cleanSummary.weightedUsdPerMin,
    },
    scorecards: {
      balancedR1: cleanSummary.byConfigBalancedR1,
      stabilityScenarioIds,
      stabilityC0: c0Stab,
      stabilityC5: c5Stab,
      byCategoryBalancedR1: cleanSummary.byCategoryAndConfigBalancedR1,
    },
    configs: configs.map((c) => ({
      id: c.id,
      label: c.label,
      description: c.description,
      sessionConfig: c.sessionPatch ?? c.sessionConfig ?? {},
    })),
    scenarios: scenarios.map((s) => ({
      id: s.id,
      category: s.category,
      title: s.title ?? s.name,
      description: s.description,
      quietStartEnrollment: s.quietStartEnrollment,
      initialAmbientSnrDb: s.initialAmbientSnrDb,
      ambientAssetId: s.ambientBedAssetId ?? s.ambientAssetId ?? "none",
      headlineSnrLabel: s.headlineSnrLabel ?? null,
    })),
    results: sanitizedRuns.map(({ run: r, mp3Rel, jsonRel }) => ({
      configId: r.configId,
      scenarioId: r.scenarioId,
      repeatIndex: r.repeatIndex,
      status: r.status,
      deadlocked: isRunDeadlocked(r),
      durationMs: r.durationMs,
      audioUrl: `./${mp3Rel}`,
      resultJsonUrl: `./${jsonRel}`,
      eouModel: r.sessionUpdatedRaw?.turn_detection?.end_of_utterance_detection?.model ?? null,
      evaluation: r.evaluation,
      cost: {
        totalUsd: r.cost.totalUsd,
        usdPerMin: r.cost.usdPerMin,
        textInputUsd: r.cost.textInputUsd,
        cachedTextInputUsd: r.cost.cachedTextInputUsd,
        audioInputUsd: r.cost.audioInputUsd,
        cachedAudioInputUsd: r.cost.cachedAudioInputUsd,
        textOutputUsd: r.cost.textOutputUsd,
        audioOutputUsd: r.cost.audioOutputUsd,
      },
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
    fixtures: fixtureMeta,
  };

  fs.writeFileSync(path.join(ROOT, "player-data.json"), JSON.stringify(playerData), "utf-8");
  fs.writeFileSync(path.join(ROOT, ".nojekyll"), "", "utf-8");

  // 6. Replace docs/listening_review.html with clean redirect to ../index.html
  const redirectHtml = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta http-equiv="refresh" content="0; url=../index.html" />
<title>Redirecting to Azure Voice Live PNS Listening Review</title>
<style>body{font-family:system-ui,sans-serif;background:#0f172a;color:#e2e8f0;padding:40px}a{color:#38bdf8}</style>
</head>
<body>
<p>Redirecting to interactive stereo listening player: <a href="../index.html">../index.html</a></p>
</body>
</html>
`;
  fs.writeFileSync(path.join(ROOT, "docs", "listening_review.html"), redirectHtml, "utf-8");

  // Print size summary
  let mp3Bytes = 0;
  let maxMp3Bytes = 0;
  for (const f of fs.readdirSync(AUDIO_OUT_DIR)) {
    const sz = fs.statSync(path.join(AUDIO_OUT_DIR, f)).size;
    mp3Bytes += sz;
    if (sz > maxMp3Bytes) maxMp3Bytes = sz;
  }
  console.log(
    `DONE! ${folders.length} MP3s = ${(mp3Bytes / 1048576).toFixed(2)} MB (max single file ${(maxMp3Bytes / 1048576).toFixed(2)} MB); player-data.json = ${(fs.statSync(path.join(ROOT, "player-data.json")).size / 1024).toFixed(1)} KB`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
