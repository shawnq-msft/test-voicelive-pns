import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadFixtureManifest } from "./audio-mixer.js";
import { discoverVoiceLiveCandidates, sanitizeSecretText } from "./credentials.js";
import { auditOverlaysAgainstEvents, evaluateRunResult } from "./evaluator.js";
import { buildListeningReviewHtml } from "./html-player.js";
import { generateBenchmarkReports, loadRunResultsFromDir } from "./report.js";
import { writeS2sReport } from "./s2s.js";
import type { ProbeConfigOutcome, RunResult, ScenarioDef, VoiceLiveCandidate, VoiceLiveConfigDef } from "./types.js";
import { DEFAULT_AGENT_VOICE, probeSingleConfig, runScenarioConfig, s2sConfig } from "./voicelive-runner.js";
import { ASIDE_CASE, ZH_API, ZH_MODEL, zhConfigs, zhScenarios } from "./zh-study.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WORKSPACE_ROOT = path.resolve(__dirname, "..");

function loadConfigs(): VoiceLiveConfigDef[] {
  return JSON.parse(
    fs.readFileSync(path.join(WORKSPACE_ROOT, "cases", "configs.json"), "utf-8"),
  ) as VoiceLiveConfigDef[];
}

function loadScenarios(): ScenarioDef[] {
  return JSON.parse(
    fs.readFileSync(path.join(WORKSPACE_ROOT, "cases", "scenarios.json"), "utf-8"),
  ) as ScenarioDef[];
}

function getArg(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx >= 0 && idx + 1 < args.length) return args[idx + 1];
  return undefined;
}

function getCsvArg(args: string[], flag: string): string[] | undefined {
  const raw = getArg(args, flag);
  if (!raw) return undefined;
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

interface ProbeSummaryRecord {
  candidateName: string;
  endpoint: string;
  region: string;
  apiVersion: string;
  model: string;
  outcomes: ProbeConfigOutcome[];
  allPassed: boolean;
  c5Passed: boolean;
}

async function cmdProbe(args: string[]): Promise<void> {
  const configs = loadConfigs();
  const candidates = discoverVoiceLiveCandidates(WORKSPACE_ROOT);
  const filterCandidate = getArg(args, "--candidate");
  const explicitApi = getArg(args, "--api-version");
  const explicitModel = getArg(args, "--model");

  const activeCandidates = filterCandidate
    ? candidates.filter((c) => c.id.includes(filterCandidate) || c.resourceName.includes(filterCandidate))
    : candidates;

  if (activeCandidates.length === 0) {
    throw new Error(
      "No Voice Live candidates configured. Copy .env.example to .env and set VOICELIVE_ENDPOINT (plus VOICELIVE_API_KEY or sign in via Azure CLI).",
    );
  }

  console.log(`Discovered ${activeCandidates.length} Voice Live candidate(s):`);
  for (const c of activeCandidates) {
    console.log(`  - ${c.id} / ${c.resourceName} (${c.endpoint}, region=${c.region}, auth=${c.authMode}, source=${c.sourceLabel})`);
  }

  const probeRecords: ProbeSummaryRecord[] = [];
  let winner: ProbeSummaryRecord | null = null;

  // Test C5_recommended first on each candidate/apiVersion/model to quickly locate full-capability endpoint
  const c5 = configs.find((c) => c.id === "C5_recommended")!;

  for (const cand of activeCandidates) {
    const apiVersions = explicitApi ? [explicitApi] : cand.defaultApiVersions;
    const models = explicitModel ? [explicitModel] : cand.defaultModels;

    for (const apiVersion of apiVersions) {
      for (const model of models) {
        console.log(`\n>>> Probing ${cand.id} (${cand.resourceName}) | api-version=${apiVersion} | model=${model}`);
        const c5Out = await probeSingleConfig(cand, apiVersion, model, c5);
        console.log(
          `  [C5_recommended] connected=${c5Out.connected} echoPass=${c5Out.echoValidation.passed} errors=${c5Out.serverErrors.length}`,
        );
        if (c5Out.serverErrors.length > 0) {
          console.log(`    errors: ${c5Out.serverErrors.join(" | ")}`);
        }
        if (!c5Out.echoValidation.passed && c5Out.echoValidation.failures.length > 0) {
          console.log(`    echoFailures: ${c5Out.echoValidation.failures.join(" | ")}`);
        }

        const outcomes: ProbeConfigOutcome[] = [c5Out];
        if (c5Out.connected && c5Out.echoValidation.passed) {
          // Probe all remaining configs (C0..C4) on this working combo!
          for (const cfg of configs) {
            if (cfg.id === "C5_recommended") continue;
            const out = await probeSingleConfig(cand, apiVersion, model, cfg);
            outcomes.push(out);
            console.log(
              `  [${cfg.id}] connected=${out.connected} echoPass=${out.echoValidation.passed}` +
                (out.serverErrors.length ? ` err=${out.serverErrors[0]}` : "") +
                (!out.echoValidation.passed && out.echoValidation.failures.length
                  ? ` fail=${out.echoValidation.failures.join("; ")}`
                  : ""),
            );
          }
        }

        const allPassed = outcomes.length === configs.length && outcomes.every((o) => o.echoValidation.passed);
        const rec: ProbeSummaryRecord = {
          candidateName: cand.id,
          endpoint: cand.endpoint,
          region: cand.region,
          apiVersion,
          model,
          outcomes,
          allPassed,
          c5Passed: c5Out.echoValidation.passed,
        };
        probeRecords.push(rec);

        if (allPassed && !winner) {
          winner = rec;
          break;
        }
        // If C5 passed even if one ablation (e.g. raw_ec) had a quirk, save as best candidate
        if (c5Out.echoValidation.passed && !winner) {
          winner = rec;
        }
      }
      if (winner?.allPassed) break;
    }
    if (winner?.allPassed) break;
  }

  const outDir = path.join(WORKSPACE_ROOT, "runs", "probe");
  fs.mkdirSync(outDir, { recursive: true });
  const probeFile = path.join(outDir, "probe_results.json");
  fs.writeFileSync(
    probeFile,
    JSON.stringify({ probedAt: new Date().toISOString(), winner, records: probeRecords }, null, 2),
    "utf-8",
  );
  console.log(`\nSaved probe report -> ${probeFile}`);

  if (winner) {
    console.log(
      `SELECTED WINNER: ${winner.candidateName} | ${winner.endpoint} | api=${winner.apiVersion} | model=${winner.model} | allPassed=${winner.allPassed}`,
    );
  } else {
    console.error("WARNING: No candidate echoed all C5_recommended fields cleanly. Inspect runs/probe/probe_results.json.");
    process.exitCode = 1;
  }
}

async function cmdRun(args: string[], mode: "run" | "s2s" | "zh" = "run"): Promise<void> {
  const s2s = mode === "s2s";
  const zh = mode === "zh";
  const smoke = zh && args.includes("--smoke");
  const configs = loadConfigs();
  const manifest = loadFixtureManifest(path.join(WORKSPACE_ROOT, "fixtures", "manifest.json"));
  const scenarios = zh ? zhScenarios(loadScenarios(), manifest) : loadScenarios();

  const runId = getArg(args, "--run-id") ?? `pns_${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)}`;
  const cfgFilter = getCsvArg(args, "--configs");
  const scFilter = getCsvArg(args, "--scenarios") ?? (s2s ? ["S0_clean_baseline"] : undefined);
  const requestedRepeats = Number(getArg(args, "--repeats") ?? 1);
  const requestedConcurrency = Number(getArg(args, "--concurrency") ?? 2);
  const repeats = zh && !smoke ? 3 : Math.max(1, requestedRepeats || 1);
  const concurrency = Math.max(1, Math.min(4, requestedConcurrency || 2));
  const voiceName = getArg(args, "--voice") ?? DEFAULT_AGENT_VOICE;
  const skipExisting = args.includes("--resume");

  // Load winner from probe_results.json unless explicitly overridden
  const probeFile = path.join(WORKSPACE_ROOT, "runs", "probe", "probe_results.json");
  let candidateName = getArg(args, "--candidate");
  let apiVersion = getArg(args, "--api-version");
  let model = getArg(args, "--model");

  if (zh) {
    if (cfgFilter || scFilter || skipExisting || voiceName !== DEFAULT_AGENT_VOICE ||
        getArg(args, "--repeats") || model || apiVersion || !/^[\w-]+$/.test(runId) ||
        !Number.isInteger(requestedConcurrency) || requestedConcurrency < 1 || requestedConcurrency > 3) {
      throw new Error("zh requires a fresh run ID, fixed study settings and concurrency 1-3");
    }
    apiVersion = ZH_API;
    model = ZH_MODEL;
  } else if (s2s) {
    if (cfgFilter || skipExisting || voiceName !== DEFAULT_AGENT_VOICE) {
      throw new Error("s2s uses a new run, a derived C5 config and Azure-standard Xiaoxiao only.");
    }
    if (!/^[\w-]+$/.test(runId) || fs.existsSync(path.join(WORKSPACE_ROOT, "runs", runId))) {
      throw new Error("s2s requires a fresh run ID (letters, digits, underscore or dash).");
    }
    if (!Number.isSafeInteger(requestedRepeats) || requestedRepeats < 1 ||
        !Number.isInteger(requestedConcurrency) || requestedConcurrency < 1 || requestedConcurrency > 3) {
      throw new Error("s2s requires positive integer repeats and concurrency 1–3");
    }
    apiVersion ??= "2026-07-15";
    model ??= "gpt-realtime-2.1";
  } else if ((!candidateName || !apiVersion || !model) && fs.existsSync(probeFile)) {
    const probeData = JSON.parse(fs.readFileSync(probeFile, "utf-8")) as { winner?: ProbeSummaryRecord };
    if (probeData.winner) {
      candidateName = candidateName ?? probeData.winner.candidateName;
      apiVersion = apiVersion ?? probeData.winner.apiVersion;
      model = model ?? probeData.winner.model;
    }
  }

  const candidates = discoverVoiceLiveCandidates(WORKSPACE_ROOT).filter((c) => !zh || c.authMode === "entra-id");
  const candidate: VoiceLiveCandidate | undefined = candidateName
    ? candidates.find((c) => c.id === candidateName || c.resourceName === candidateName)
    : candidates[0];
  if (!candidate) {
    throw new Error(`Voice Live candidate not found: ${candidateName ?? "(none)"}`);
  }
  apiVersion = apiVersion ?? candidate.defaultApiVersions[0] ?? "2026-01-01-preview";
  model = model ?? candidate.defaultModels[0] ?? "gpt-4o-realtime-preview";
  model = model ?? candidate.defaultModels[0];

  const selectedConfigs = zh
    ? zhConfigs(configs).filter((c) => !smoke || c.id === "C5_zh_idle")
    : s2s
    ? [s2sConfig(configs, model, Number(getArg(args, "--silence-ms") ?? 300), {
        fast: args.includes("--fast"), noEou: args.includes("--no-eou"), brief: args.includes("--brief"),
        interim: args.includes("--interim"),
      })]
    : cfgFilter
    ? configs.filter((c) => cfgFilter.includes(c.id))
    : configs;
  const selectedScenarios = smoke ? scenarios.filter((s) => s.id === ASIDE_CASE) : scFilter
    ? scenarios.filter((s) => scFilter.includes(s.id))
    : scenarios;

  if (selectedConfigs.length === 0 || selectedScenarios.length === 0 || (s2s && selectedScenarios.length !== scFilter?.length)) {
    throw new Error("No configs or scenarios matched the provided filters.");
  }

  interface Job {
    scenario: ScenarioDef;
    config: VoiceLiveConfigDef;
    repeatIndex: number;
  }
  const jobs: Job[] = [];
  for (let r = 1; r <= repeats; r++) {
    for (const sc of selectedScenarios) {
      if (zh && r > 1 && sc.id !== ASIDE_CASE && !sc.id.startsWith("S9_")) continue;
      for (const cfg of selectedConfigs) {
        if (skipExisting) {
          const existing = path.join(
            WORKSPACE_ROOT,
            "runs",
            runId,
            `${cfg.id}__${sc.id}__r${r}`,
            "result.json",
          );
          if (fs.existsSync(existing)) continue;
        }
        jobs.push({ scenario: sc, config: cfg, repeatIndex: r });
      }
    }
  }

  if (s2s || zh) {
    const runDir = path.join(WORKSPACE_ROOT, "runs", runId);
    fs.mkdirSync(path.dirname(runDir), { recursive: true });
    fs.mkdirSync(runDir);
    fs.writeFileSync(path.join(runDir, "planned.json"), JSON.stringify(jobs.map((job) => ({
      model, config: job.config.id, scenario: job.scenario.id, repeat: job.repeatIndex,
    })), null, 2));
  }
  console.log(`=== Azure Voice Live PNS Benchmark Run ===`);
  console.log(`  Run ID:      ${runId}`);
  console.log(`  Region:      ${candidate.region}`);
  console.log(`  API / Model: ${apiVersion} / ${model} / voice=${voiceName}`);
  console.log(`  Configs:     ${selectedConfigs.map((c) => c.id).join(", ")}`);
  console.log(`  Scenarios:   ${selectedScenarios.map((s) => s.id).join(", ")}`);
  console.log(`  Jobs:        ${jobs.length} (repeats=${repeats}, concurrency=${concurrency})`);

  let nextIdx = 0;
  let consecutiveInfraErrors = 0;
  let aborted = false;
  let completed = 0;

  const worker = async (workerId: number) => {
    while (!aborted) {
      const idx = nextIdx++;
      const job = jobs[idx];
      if (!job) break;
      const tag = `[W${workerId} ${idx + 1}/${jobs.length}] ${job.config.id} × ${job.scenario.id} r${job.repeatIndex}`;
      console.log(`▶ START ${tag}`);
      try {
        const res = await runScenarioConfig(job.scenario, job.config, {
          workspaceRoot: WORKSPACE_ROOT,
          runId,
          candidate,
          apiVersion: apiVersion!,
          model: model!,
          voiceName,
          manifest,
          repeatIndex: job.repeatIndex,
        });
        completed += 1;
        const ev = res.evaluation;
        const pbCnt =
          ev.playbackBystanderFalseBargeInCount +
          ev.playbackBackchannelFalseBargeInCount +
          ev.playbackNonHumanFalseBargeInCount;
        const pbTot =
          ev.playbackBystanderFalseBargeInTotal +
          ev.playbackBackchannelFalseBargeInTotal +
          ev.playbackNonHumanFalseBargeInTotal;
        console.log(
          `✓ DONE  ${tag} | ${res.status.toUpperCase()} | CER=${(ev.avgCer * 100).toFixed(1)}% KW=${(ev.avgKeywordRecall * 100).toFixed(0)}% Tool=${ev.toolChecksPassed}/${ev.toolChecksTotal} Leak=${ev.bystanderLeakCount} IdleFT=${ev.idleFalseTriggerCount}/${ev.idleFalseTriggerTotal} PbFBI=${pbCnt}/${pbTot} EOU=${ev.eouPrematureCutInCount}/${ev.eouPauseWindowsTotal} $${res.cost.totalUsd.toFixed(4)} ($${res.cost.usdPerMin.toFixed(4)}/m)` +
            (res.infraError ? ` ERR=${res.infraError}` : ""),
        );
        if (res.status === "infra_error") {
          consecutiveInfraErrors += 1;
          if (consecutiveInfraErrors >= 3) {
            aborted = true;
            console.error("ABORTING RUN: 3 consecutive infra_error failures detected.");
          }
        } else {
          consecutiveInfraErrors = 0;
        }
      } catch (err) {
        consecutiveInfraErrors += 1;
        console.error(`✗ FAIL  ${tag}: ${sanitizeSecretText(err)}`);
        if (consecutiveInfraErrors >= 3) {
          aborted = true;
          console.error("ABORTING RUN: 3 consecutive unexpected failures detected.");
        }
      }
    }
  };

  await Promise.all(Array.from({ length: concurrency }, (_, i) => worker(i + 1)));

  // Generate reports & interactive HTML player from all results in this runId directory
  const allResults = loadRunResultsFromDir(path.join(WORKSPACE_ROOT, "runs", runId));
  if (s2s || zh) {
    writeS2sReport(WORKSPACE_ROOT, runId, allResults, scenarios, manifest);
    if (allResults.length !== jobs.length || allResults.some((r) => r.status === "infra_error")) process.exitCode = 1;
    return;
  }
  if (allResults.length > 0) {
    const rep = generateBenchmarkReports(WORKSPACE_ROOT, runId, configs, scenarios, allResults);
    const htmlPath = buildListeningReviewHtml(WORKSPACE_ROOT, runId, configs, scenarios, allResults);
    console.log(`\n=== Reports Generated (${completed} new, ${allResults.length} total) ===`);
    console.log(`  Summary JSON: ${rep.summaryPath}`);
    console.log(`  Results CSV:  ${rep.csvPath}`);
    console.log(`  Markdown MD:  ${rep.reportMdPath}`);
    console.log(`  HTML Player:  ${htmlPath}`);
  }
}

async function cmdReport(args: string[]): Promise<void> {
  const runId = getArg(args, "--run-id");
  if (!runId) throw new Error("--run-id is required for report/build-html/qa");
  const configs = loadConfigs();
  const scenarios = loadScenarios();
  const runDir = path.join(WORKSPACE_ROOT, "runs", runId);
  const allResults = loadRunResultsFromDir(runDir);
  if (allResults.length === 0) {
    throw new Error(`No result.json files found under ${runDir}`);
  }
  const rep = generateBenchmarkReports(WORKSPACE_ROOT, runId, configs, scenarios, allResults);
  const htmlPath = buildListeningReviewHtml(WORKSPACE_ROOT, runId, configs, scenarios, allResults);
  console.log(`Generated reports for ${runId} (${allResults.length} runs):`);
  console.log(`  ${rep.summaryPath}`);
  console.log(`  ${rep.csvPath}`);
  console.log(`  ${rep.reportMdPath}`);
  console.log(`  ${htmlPath}`);
}

async function cmdReeval(args: string[]): Promise<void> {
  const runId = getArg(args, "--run-id");
  if (!runId) throw new Error("--run-id is required for reeval");
  const configs = loadConfigs();
  const scenarios = loadScenarios();
  const scenarioById = new Map(scenarios.map((s) => [s.id, s]));
  const runDir = path.join(WORKSPACE_ROOT, "runs", runId);
  const allResults = loadRunResultsFromDir(runDir);
  if (allResults.length === 0) {
    throw new Error(`No result.json files found under ${runDir}`);
  }

  let statusChanged = 0;
  let leakChanged = 0;
  let idleFtChanged = 0;
  let pbFbiChanged = 0;

  for (const r of allResults) {
    const scenario = scenarioById.get(r.scenarioId);
    if (!scenario) {
      console.warn(`SKIP reeval: unknown scenario ${r.scenarioId}`);
      continue;
    }

    const eventsPath = path.join(WORKSPACE_ROOT, r.artifacts.eventsJsonl);
    const speechStartedTimes: number[] = [];
    const responseCreatedTimes: number[] = [];
    const responseCancelledTimes: number[] = [];

    if (fs.existsSync(eventsPath)) {
      const lines = fs.readFileSync(eventsPath, "utf-8").split(/\r?\n/);
      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          const ev = JSON.parse(line) as {
            timelineMs?: number;
            type?: string;
            status?: string;
          };
          if (typeof ev.timelineMs !== "number") continue;
          if (ev.type === "input_audio_buffer.speech_started") {
            speechStartedTimes.push(ev.timelineMs);
          } else if (ev.type === "response.created") {
            responseCreatedTimes.push(ev.timelineMs);
          } else if (ev.type === "response.done" && ev.status === "cancelled") {
            responseCancelledTimes.push(ev.timelineMs);
          }
        } catch {
          // ignore malformed line
        }
      }
    }

    const prevStatus = r.status;
    const prevLeaks = r.evaluation.bystanderLeakCount;
    const prevIdleFt = r.evaluation.idleFalseTriggerCount;
    const prevPbFbi =
      r.evaluation.playbackBystanderFalseBargeInCount +
      r.evaluation.playbackBackchannelFalseBargeInCount +
      r.evaluation.playbackNonHumanFalseBargeInCount;

    auditOverlaysAgainstEvents(
      r.overlays,
      r.turns,
      speechStartedTimes,
      responseCreatedTimes,
      responseCancelledTimes,
    );

    const { summary, status } = evaluateRunResult(
      scenario,
      r.turns,
      r.overlays,
      r.spuriousTranscripts,
      r.overlapQa,
      r.echoValidation.passed,
      r.infraError,
    );
    r.evaluation = summary;
    r.status = status;

    const newPbFbi =
      summary.playbackBystanderFalseBargeInCount +
      summary.playbackBackchannelFalseBargeInCount +
      summary.playbackNonHumanFalseBargeInCount;
    if (status !== prevStatus) statusChanged += 1;
    if (summary.bystanderLeakCount !== prevLeaks) leakChanged += 1;
    if (summary.idleFalseTriggerCount !== prevIdleFt) idleFtChanged += 1;
    if (newPbFbi !== prevPbFbi) pbFbiChanged += 1;

    const resultPath = path.join(WORKSPACE_ROOT, r.artifacts.resultJson);
    fs.writeFileSync(resultPath, JSON.stringify(r, null, 2), "utf-8");
  }

  const rep = generateBenchmarkReports(WORKSPACE_ROOT, runId, configs, scenarios, allResults);
  const htmlPath = buildListeningReviewHtml(WORKSPACE_ROOT, runId, configs, scenarios, allResults);
  console.log(
    `Re-evaluated ${allResults.length} runs in ${runId}: statusChanged=${statusChanged}, leakChanged=${leakChanged}, idleFtChanged=${idleFtChanged}, pbFbiChanged=${pbFbiChanged}`,
  );
  console.log(`  ${rep.summaryPath}`);
  console.log(`  ${rep.csvPath}`);
  console.log(`  ${rep.reportMdPath}`);
  console.log(`  ${htmlPath}`);
}

async function cmdQa(args: string[]): Promise<void> {
  const runId = getArg(args, "--run-id");
  if (!runId) throw new Error("--run-id is required for qa");
  const runDir = path.join(WORKSPACE_ROOT, "runs", runId);
  const allResults: RunResult[] = loadRunResultsFromDir(runDir);
  let missingArtifacts = 0;
  let overlapFails = 0;
  let echoFails = 0;

  for (const r of allResults) {
    for (const rel of [r.artifacts.resultJson, r.artifacts.eventsJsonl, r.artifacts.stereoWav]) {
      const abs = path.join(WORKSPACE_ROOT, rel);
      if (!fs.existsSync(abs) || fs.statSync(abs).size === 0) {
        missingArtifacts += 1;
        console.error(`MISSING/EMPTY: ${rel}`);
      }
    }
    if (!r.echoValidation.passed) {
      echoFails += 1;
      console.warn(`ECHO FAIL: ${r.configId} x ${r.scenarioId} r${r.repeatIndex}: ${r.echoValidation.failures.join("; ")}`);
    }
    if (!r.overlapQa.passed) {
      overlapFails += 1;
      console.warn(
        `OVERLAP >=1s: ${r.configId} x ${r.scenarioId} r${r.repeatIndex}: count=${r.overlapQa.unexpectedOverlapCount}, max=${r.overlapQa.maxUnexpectedOverlapMs}ms`,
      );
    }
  }
  console.log(
    `QA Summary (${allResults.length} runs): missingArtifacts=${missingArtifacts}, echoFails=${echoFails}, overlapFlagged=${overlapFails}`,
  );
  if (missingArtifacts > 0) process.exitCode = 1;
}

async function main(): Promise<void> {
  const [cmd, ...args] = process.argv.slice(2);
  if (cmd === "probe") {
    await cmdProbe(args);
  } else if (cmd === "s2s" || cmd === "zh") {
    await cmdRun(args, cmd);
  } else if (cmd === "s2s-report" || cmd === "zh-report") {
    const id = getArg(args, "--run-id");
    if (!id || !/^[\w-]+$/.test(id)) throw new Error(`${cmd} requires --run-id`);
    const runs = loadRunResultsFromDir(path.join(WORKSPACE_ROOT, "runs", id));
    const manifest = loadFixtureManifest(path.join(WORKSPACE_ROOT, "fixtures", "manifest.json"));
    const scenarios = cmd === "zh-report" ? zhScenarios(loadScenarios(), manifest) : loadScenarios();
    writeS2sReport(WORKSPACE_ROOT, id, runs, scenarios, manifest);
  } else if (cmd === "run") {
    await cmdRun(args);
  } else if (cmd === "report" || cmd === "build-html") {
    await cmdReport(args);
  } else if (cmd === "reeval") {
    await cmdReeval(args);
  } else if (cmd === "qa") {
    await cmdQa(args);
  } else {
    console.log("Usage: tsx src/cli.ts <probe|run|zh|zh-report|s2s|s2s-report|report|build-html|reeval|qa> [options]");
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error("FATAL:", sanitizeSecretText(err));
  process.exit(1);
});
