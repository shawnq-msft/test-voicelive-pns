import fs from "node:fs";
import path from "node:path";
import WebSocket from "ws";
import {
  ContinuousAcousticMixer,
  SimulatedPlaybackQueue,
  CHUNK_MS,
  BYTES_PER_MS,
  loadWavPcm16Samples,
  runStereoOverlapQa,
  trimTtsLeadIn,
  writeStereoWav24k,
} from "./audio-mixer.js";
import {
  buildVoiceLiveAuthHeaders,
  buildVoiceLiveWsUrl,
  sanitizeSecretText,
} from "./credentials.js";
import { auditOverlaysAgainstEvents, evaluateRunResult } from "./evaluator.js";
import { PERSONA_PROMPTS, PERSONA_TOOLS, RawToolDef, executeDeterministicMockTool } from "./mock-tools.js";
import { accumulateUsageFromRaw, computeCostBreakdown, emptyUsage, s2sRateCard } from "./pricing.js";
import type {
  EchoCheck,
  EchoValidationResult,
  FixtureManifest,
  OverlayExecutionRecord,
  ProbeConfigOutcome,
  RunResult,
  ScenarioDef,
  ToolCallRecord,
  TurnResult,
  VoiceLiveCandidate,
  VoiceLiveConfigDef,
} from "./types.js";

export const DEFAULT_AGENT_VOICE = "zh-CN-XiaoxiaoMultilingualNeural";

export function s2sConfig(
  configs: VoiceLiveConfigDef[], model: string, silenceMs: number,
  { fast, noEou, brief, interim }: { fast?: boolean; noEou?: boolean; brief?: boolean; interim?: boolean } = {},
): VoiceLiveConfigDef {
  const base = configs.find((c) => c.id === "C5_recommended");
  if (!base) throw new Error("Missing C5_recommended");
  if (!Number.isInteger(silenceMs) || silenceMs < 100 || silenceMs > 500) {
    throw new Error("--silence-ms must be an integer between 100 and 500");
  }
  s2sRateCard(model);
  if ((noEou || brief) && !fast) throw new Error("--no-eou and --brief require --fast");
  if (interim && (model !== "gpt-4.1-mini" || !fast || brief)) {
    throw new Error("--interim requires --model gpt-4.1-mini --fast without --brief");
  }
  const config = structuredClone(base);
  const variant = brief ? "brief_" : interim ? "interim_" : "";
  config.id = fast
    ? `C5_s2s_fast_${variant}${noEou ? "noeou_" : ""}${silenceMs}`
    : `C5_s2s_${silenceMs}`;
  config.label = config.shortLabel = `C5 S2S ${fast ? "fast " : ""}${variant.replace("_", " ")}${silenceMs} ms${noEou ? " (no EOU)" : ""}`;
  config.description = config.label;
  config.isRecommended = false;
  config.sessionPatch.turn_detection.silence_duration_ms = silenceMs;
  if (fast) {
    const vadCheck = config.requiredEchoChecks.find((c) => c.path === "turn_detection.type");
    if (!vadCheck) throw new Error("C5 missing VAD echo check");
    config.sessionPatch.turn_detection.type = "azure_semantic_vad_multilingual";
    vadCheck.expected = config.sessionPatch.turn_detection.type;
  }
  if (noEou) {
    delete config.sessionPatch.turn_detection.end_of_utterance_detection;
    const eou = config.requiredEchoChecks.find((c) => c.path === "turn_detection.end_of_utterance_detection.model");
    if (!eou) throw new Error("C5 missing EOU echo check");
    eou.expected = undefined;
  }
  if (brief) {
    config.sessionPatch.voice = { type: "azure-standard", name: DEFAULT_AGENT_VOICE, locale: "zh-CN", rate: "+15%" };
    config.requiredEchoChecks.push(
      { path: "voice.locale", expected: "zh-CN" },
      { path: "voice.rate", expected: "+15%" },
    );
  }
  if (interim) {
    config.sessionPatch.interim_response = {
      type: "llm_interim_response", triggers: ["latency"], latency_threshold_ms: 0, model,
      instructions: "用简短中文概括最先要处理的具体事项，使用动宾短语，不复述整句，不寒暄，不声称已完成。",
      max_completion_tokens: 24,
    };
    for (const [field, expected] of Object.entries(config.sessionPatch.interim_response)) {
      config.requiredEchoChecks.push({ path: `interim_response.${field}`, expected });
    }
  }
  config.requiredEchoChecks.push(
    { path: "model", expected: model },
    { path: "voice.type", expected: "azure-standard" },
    { path: "voice.name", expected: DEFAULT_AGENT_VOICE },
    { path: "input_audio_format", expected: "pcm16" },
    { path: "input_audio_sampling_rate", expected: 24000 },
    { path: "output_audio_format", expected: "pcm16" },
    { path: "input_audio_transcription.language", expected: "zh-CN" },
    { path: "turn_detection.create_response", expected: true },
    { path: "turn_detection.interrupt_response", expected: true },
    { path: "turn_detection.silence_duration_ms", expected: silenceMs },
    { path: "turn_detection.threshold", expected: 0.5 },
    { path: "turn_detection.prefix_padding_ms", expected: 300 },
  );
  return config;
}

export function canFollowUpTool(status: string, sameTurn: boolean, speaking: boolean, newerCommit: boolean) {
  // With automatic response creation a newer commit already has its own reply queued.
  return status === "completed" && sameTurn && !speaking && !newerCommit;
}

export function bargeInDue(
  turn: Pick<TurnResult, "userAudioEndOffsetMs" | "firstAiAudioLatencyMs">,
  delayMs: number, nowMs: number, playing: boolean,
) {
  // A speculative reply during a pause may already have been flushed when the user finishes.
  return playing && turn.firstAiAudioLatencyMs !== null &&
    nowMs >= turn.userAudioEndOffsetMs + turn.firstAiAudioLatencyMs + delayMs;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));
}

export function getNestedPath(obj: unknown, dotPath: string): unknown {
  let curr: unknown = obj;
  for (const part of dotPath.split(".")) {
    if (curr === null || curr === undefined || typeof curr !== "object") {
      return undefined;
    }
    curr = (curr as Record<string, unknown>)[part];
  }
  return curr;
}

export function verifyEchoChecks(
  sessionObj: Record<string, unknown> | null,
  checks: EchoCheck[],
): EchoValidationResult {
  if (!sessionObj) {
    return {
      passed: false,
      failures: ["session.updated did not return a session object"],
      checked: checks.map((c) => ({ path: c.path, expected: c.expected, actual: undefined, ok: false })),
    };
  }
  const failures: string[] = [];
  const checked = checks.map((c) => {
    const actual = getNestedPath(sessionObj, c.path);
    const ok =
      typeof c.expected === "number" && typeof actual === "number"
        ? Math.abs(actual - c.expected) < 1e-6
        : JSON.stringify(actual) === JSON.stringify(c.expected);
    if (!ok) {
      failures.push(`${c.path}: expected ${JSON.stringify(c.expected)}, got ${JSON.stringify(actual)}`);
    }
    return { path: c.path, expected: c.expected, actual, ok };
  });
  return {
    passed: failures.length === 0,
    failures,
    checked,
  };
}

function buildFullSessionUpdatePayload(
  model: string,
  instructions: string,
  tools: RawToolDef[],
  config: VoiceLiveConfigDef,
  voiceName: string,
): Record<string, unknown> {
  if (config.sessionPatch.interim_response) {
    instructions += "\n4. 直接调用工具，拿到结果后用简短中文回答全部问题。不要再介绍正在处理的事项。";
  } else if (config.id.startsWith("C5_s2s_fast_brief_")) {
    instructions += "\n4. 全程只说中文。调用工具前只用一个四至六字的动宾短语点明首项操作，立即调用工具。不要寒暄、承诺完成、估时或复述参数。多个工具只介绍一次。工具返回后直接简短回答全部问题。";
  } else if (config.id.startsWith("C5_s2s_fast_")) {
    instructions += "\n4. 需要调用工具时，先用一句极短的中文点明正在处理的具体事项，随即调用工具。不要寒暄、复述整句或在工具返回前声称已完成。拿到结果后直接回答。";
  }
  const base: Record<string, unknown> = {
    model,
    modalities: ["text", "audio"],
    instructions,
    voice: {
      type: "azure-standard",
      name: voiceName,
    },
    input_audio_format: "pcm16",
    input_audio_sampling_rate: 24000,
    output_audio_format: "pcm16",
    tools,
    tool_choice: "auto",
  };
  // Merge config patch verbatim without stripping nested keys
  for (const [k, v] of Object.entries(config.sessionPatch)) {
    if (v !== undefined) {
      base[k] = structuredClone(v);
    }
  }
  return base;
}

/**
 * Smoke-probes a single VoiceLiveConfigDef on a candidate endpoint/apiVersion/model
 * and verifies verbatim `session.created` and `session.updated` echo.
 */
export async function probeSingleConfig(
  candidate: VoiceLiveCandidate,
  apiVersion: string,
  model: string,
  config: VoiceLiveConfigDef,
  voiceName = DEFAULT_AGENT_VOICE,
  timeoutMs = 15_000,
): Promise<ProbeConfigOutcome> {
  const startWall = Date.now();
  const url = buildVoiceLiveWsUrl(candidate.endpoint, apiVersion, model);
  const headers = await buildVoiceLiveAuthHeaders(candidate);
  const serverErrors: string[] = [];
  let sessionCreated: Record<string, unknown> | null = null;
  let sessionUpdated: Record<string, unknown> | null = null;

  return new Promise<ProbeConfigOutcome>((resolve) => {
    let settled = false;
    let ws: WebSocket;
    const finish = (connected: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        ws?.close();
      } catch {
        // ignore
      }
      resolve({
        configId: config.id,
        candidateId: candidate.id,
        endpoint: candidate.endpoint,
        region: candidate.region,
        apiVersion,
        model,
        connected,
        sessionCreated,
        sessionUpdated,
        echoValidation: verifyEchoChecks(sessionUpdated, config.requiredEchoChecks),
        serverErrors,
        durationMs: Date.now() - startWall,
      });
    };

    const timer = setTimeout(() => {
      serverErrors.push(`Probe timed out after ${timeoutMs}ms`);
      finish(sessionCreated !== null);
    }, timeoutMs);

    try {
      ws = new WebSocket(url, { headers });
    } catch (err) {
      serverErrors.push(sanitizeSecretText(err));
      finish(false);
      return;
    }

    ws.on("error", (err) => {
      serverErrors.push(sanitizeSecretText(err));
    });

    ws.on("close", (code, reason) => {
      if (!settled) {
        const r = reason?.toString("utf-8") || "";
        if (r) serverErrors.push(`WS closed (${code}): ${sanitizeSecretText(r)}`);
        finish(sessionCreated !== null);
      }
    });

    ws.on("message", (raw) => {
      let evt: Record<string, unknown>;
      try {
        evt = JSON.parse(raw.toString("utf-8")) as Record<string, unknown>;
      } catch {
        return;
      }
      const evtType = String(evt.type ?? "");
      if (evtType === "session.created") {
        sessionCreated = (evt.session ?? null) as Record<string, unknown> | null;
        const payload = buildFullSessionUpdatePayload(
          model,
          PERSONA_PROMPTS.cabin_assistant,
          PERSONA_TOOLS.cabin_assistant,
          config,
          voiceName,
        );
        ws.send(
          JSON.stringify({
            type: "session.update",
            event_id: `probe_${config.id}_${Date.now()}`,
            session: payload,
          }),
        );
      } else if (evtType === "session.updated") {
        sessionUpdated = (evt.session ?? null) as Record<string, unknown> | null;
        finish(true);
      } else if (evtType === "error") {
        const errObj = (evt.error ?? evt) as Record<string, unknown>;
        serverErrors.push(
          sanitizeSecretText(`${errObj.code ?? "error"}: ${errObj.message ?? JSON.stringify(errObj)}`),
        );
        // Wait briefly in case session.updated never arrives
        setTimeout(() => {
          finish(sessionCreated !== null);
        }, 600);
      }
    });
  });
}

export interface RunScenarioOptions {
  workspaceRoot: string;
  runId: string;
  candidate: VoiceLiveCandidate;
  apiVersion: string;
  model: string;
  voiceName?: string;
  manifest: FixtureManifest;
  repeatIndex: number;
}

/**
 * Runs one full multi-turn acoustic benchmark execution for (scenario, config, repeatIndex)
 * using raw WebSocket Voice Live protocol and strict 1x real-time continuous audio mixing.
 */
export async function runScenarioConfig(
  scenario: ScenarioDef,
  config: VoiceLiveConfigDef,
  options: RunScenarioOptions,
): Promise<RunResult> {
  const voiceName = options.voiceName ?? DEFAULT_AGENT_VOICE;
  const optimized = config.id.startsWith("C5_s2s_");
  const zhStudy = config.id.startsWith("C5_zh_");
  const fast = config.id.startsWith("C5_s2s_fast_");
  const chunkMs = optimized ? 20 : CHUNK_MS;
  const startedAtIso = new Date().toISOString();
  const caseDir = path.join(
    options.workspaceRoot,
    "runs",
    options.runId,
    `${config.id}__${scenario.id}__r${options.repeatIndex}`,
  );
  fs.mkdirSync(caseDir, { recursive: true });

  const eventsPath = path.join(caseDir, "events.jsonl");
  const wavPath = path.join(caseDir, "recording_stereo.wav");
  const resultPath = path.join(caseDir, "result.json");
  const eventStream = fs.createWriteStream(eventsPath, { encoding: "utf-8" });

  // Preload audio fixtures so the audio pump has no disk I/O jitter.
  const resolveSamples = (assetId: string): Int16Array => {
    const entry = options.manifest.assets[assetId];
    if (!entry) throw new Error(`Missing fixture asset in manifest: ${assetId}`);
    return loadWavPcm16Samples(path.join(options.workspaceRoot, entry.wavPath));
  };

  const ambientSamples =
    scenario.ambientBedAssetId === "none"
      ? new Int16Array(0)
      : resolveSamples(scenario.ambientBedAssetId);
  const mixer = new ContinuousAcousticMixer(ambientSamples, scenario.initialAmbientSnrDb);
  const playbackQueue = new SimulatedPlaybackQueue();

  const t0Wall = Date.now();
  const nowMs = (): number => mixer.getTimelineMs();
  const wallMs = (): number => Date.now() - t0Wall;

  const logEvent = (direction: "server" | "client" | "runner", type: string, payload: Record<string, unknown>) => {
    eventStream.write(
      `${JSON.stringify({ timelineMs: nowMs(), wallMs: wallMs(), direction, type, ...payload })}\n`,
    );
  };

  let sessionId: string | null = null;
  let sessionCreatedRaw: Record<string, unknown> | null = null;
  let sessionUpdatedRaw: Record<string, unknown> | null = null;
  let echoValidation: EchoValidationResult = {
    passed: false,
    failures: ["session.updated not received"],
    checked: [],
  };
  let infraError: string | undefined;

  const usage = emptyUsage();
  const speechStartedTimes: number[] = [];
  const speechStoppedTimes: number[] = [];
  const responseCreatedRecords: Array<{ timeMs: number; responseId: string | null }> = [];
  const responseCancelledTimes: number[] = [];
  const spuriousTranscripts: Array<{ timeMs: number; text: string }> = [];
  const overlayRecords: OverlayExecutionRecord[] = [];
  const primarySpeechIntervals: Array<{ startMs: number; endMs: number }> = [];
  const expectedBargeInIntervals: Array<{ startMs: number; endMs: number }> = [];
  const itemIdToTurnIndex = new Map<string, number>();

  const turnResults: TurnResult[] = [];
  let activeTurn: TurnResult | null = null;
  let activeTurnDef: ScenarioDef["turns"][number] | null = null;
  let isStreamingPrimary = false;
  let awaitingTrueBargeIn = false;

  let activeResponseInFlight = false;
  let activeResponseHasToolCall = false;
  let newInputDuringResponse = false;
  let pendingToolResponseCreate = false;
  let userCurrentlySpeaking = false;
  let currentResponseCreatedMs = 0;
  let currentResponseTurn: TurnResult | null = null;
  let currentResponseId: string | null = null;
  let currentResponseBelongsToActiveTurn = false;
  let currentResponseFirstAudioMs: number | null = null;
  let settledTurnResponsesCount = 0;
  let lastServerActivityMs = 0;

  let ws: WebSocket | null = null;
  let wsConnected = false;
  let stopAudioPump = false;

  const sendJson = (obj: Record<string, unknown>) => {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(obj));
    }
  };

  let sessionUpdatedResolve: (() => void) | null = null;
  const sessionUpdatedPromise = new Promise<void>((res) => {
    sessionUpdatedResolve = res;
  });

  // Connect raw WebSocket
  try {
    const wsUrl = buildVoiceLiveWsUrl(options.candidate.endpoint, options.apiVersion, options.model);
    const headers = await buildVoiceLiveAuthHeaders(options.candidate);
    ws = new WebSocket(wsUrl, { headers });

    await new Promise<void>((resolve, reject) => {
      const openTimeout = setTimeout(() => reject(new Error("WebSocket connect timed out (15s)")), 15_000);
      ws!.once("open", () => {
        clearTimeout(openTimeout);
        wsConnected = true;
        resolve();
      });
      ws!.once("error", (err) => {
        clearTimeout(openTimeout);
        reject(err);
      });
    });

    logEvent("client", "ws.connected", {
      candidate: options.candidate.resourceName,
      endpoint: options.candidate.endpoint,
      apiVersion: options.apiVersion,
      model: options.model,
      configId: config.id,
      scenarioId: scenario.id,
    });

    ws.on("error", (err) => {
      const msg = sanitizeSecretText(err);
      logEvent("server", "ws.error", { message: msg });
      infraError = infraError ?? `WebSocketError: ${msg}`;
    });

    ws.on("close", (code, reason) => {
      wsConnected = false;
      const r = sanitizeSecretText(reason?.toString("utf-8") || "");
      logEvent("server", "ws.closed", { code, reason: r });
      if (sessionUpdatedResolve) {
        sessionUpdatedResolve();
        sessionUpdatedResolve = null;
      }
    });

    ws.on("message", (raw) => {
      let evt: Record<string, unknown>;
      try {
        evt = JSON.parse(raw.toString("utf-8")) as Record<string, unknown>;
      } catch {
        return;
      }
      const evtType = String(evt.type ?? "");
      const t = nowMs();
      if (evtType.includes("interim")) {
        logEvent("server", evtType, { turnIndex: activeTurn?.turnIndex, responseId: evt.response_id });
      }

      if (evtType === "session.created") {
        sessionCreatedRaw = (evt.session ?? null) as Record<string, unknown> | null;
        sessionId = String(sessionCreatedRaw?.id ?? "") || null;
        logEvent("server", "session.created", {
          sessionId,
          turn_detection: sessionCreatedRaw?.turn_detection ?? null,
          input_audio_noise_reduction: sessionCreatedRaw?.input_audio_noise_reduction ?? null,
          input_audio_transcription: sessionCreatedRaw?.input_audio_transcription ?? null,
        });

        const payload = buildFullSessionUpdatePayload(
          options.model,
          PERSONA_PROMPTS[scenario.personaId],
          PERSONA_TOOLS[scenario.personaId],
          config,
          voiceName,
        );
        logEvent("client", "session.update", {
          configId: config.id,
          sessionPatch: config.sessionPatch,
        });
        sendJson({
          type: "session.update",
          event_id: `su_${config.id}_${Date.now()}`,
          session: payload,
        });
        return;
      }

      if (evtType === "session.updated") {
        sessionUpdatedRaw = (evt.session ?? null) as Record<string, unknown> | null;
        sessionId = String(sessionUpdatedRaw?.id ?? sessionId ?? "") || null;
        echoValidation = verifyEchoChecks(sessionUpdatedRaw, config.requiredEchoChecks);
        logEvent("server", "session.updated", {
          sessionId,
          echoPassed: echoValidation.passed,
          echoFailures: echoValidation.failures,
          turn_detection: sessionUpdatedRaw?.turn_detection ?? null,
          input_audio_noise_reduction: sessionUpdatedRaw?.input_audio_noise_reduction ?? null,
          input_audio_transcription: sessionUpdatedRaw?.input_audio_transcription ?? null,
        });
        if (!echoValidation.passed) {
          infraError = infraError ?? `EchoValidationFailed: ${echoValidation.failures.join("; ")}`;
        }
        if (sessionUpdatedResolve) {
          sessionUpdatedResolve();
          sessionUpdatedResolve = null;
        }
        return;
      }

      if (evtType === "input_audio_buffer.speech_started") {
        lastServerActivityMs = t;
        userCurrentlySpeaking = true;
        speechStartedTimes.push(t);

        // Mandatory Invariant #3: cancel any deferred post-tool response.create on speech_started
        if (pendingToolResponseCreate) {
          pendingToolResponseCreate = false;
          logEvent("runner", "tool_followup.cancelled_on_speech_started", {
            turnIndex: activeTurn?.turnIndex ?? null,
          });
        }

        // Mandatory Invariant #2: UNCONDITIONAL local playback flush on EVERY speech_started
        const flushedMs = playbackQueue.isPlaying(t) ? playbackQueue.flushOnBargeIn(t) : 0;
        logEvent("server", "input_audio_buffer.speech_started", {
          itemId: evt.item_id ?? null,
          audioStartMs: evt.audio_start_ms ?? null,
          turnIndex: activeTurn?.turnIndex ?? null,
          flushedMs,
          awaitingTrueBargeIn,
        });

        if (activeTurn && activeTurn.speechStartedOffsetMs === null && t >= activeTurn.userAudioStartOffsetMs - 200) {
          activeTurn.speechStartedOffsetMs = t;
        }
        if (evt.item_id && activeTurn && isStreamingPrimary) {
          itemIdToTurnIndex.set(String(evt.item_id), activeTurn.turnIndex);
        }

        if (awaitingTrueBargeIn && activeTurn) {
          awaitingTrueBargeIn = false;
          const bargeInDetectionMs = Math.max(0, t - activeTurn.userAudioStartOffsetMs);
          activeTurn.trueBargeInSucceeded = flushedMs > 0;
          activeTurn.bargeInStopLatencyMs = flushedMs > 0 ? bargeInDetectionMs : null;
          logEvent("runner", "true_barge_in.detected", {
            turnIndex: activeTurn.turnIndex,
            bargeInDetectionMs,
            bargeInStopLatencyMs: activeTurn.bargeInStopLatencyMs,
            flushedMs,
          });
        }
        return;
      }

      if (evtType === "input_audio_buffer.speech_stopped") {
        lastServerActivityMs = t;
        userCurrentlySpeaking = false;
        speechStoppedTimes.push(t);
        logEvent("server", "input_audio_buffer.speech_stopped", {
          itemId: evt.item_id ?? null,
          audioEndMs: evt.audio_end_ms ?? null,
          turnIndex: activeTurn?.turnIndex ?? null,
          isStreamingPrimary,
        });
        if (activeTurn && t >= activeTurn.userAudioStartOffsetMs) {
          activeTurn.speechStoppedOffsetMs = t;
        }
        if (evt.item_id && activeTurn && t >= activeTurn.userAudioStartOffsetMs && t <= (activeTurn.userAudioEndOffsetMs || t) + 2500) {
          itemIdToTurnIndex.set(String(evt.item_id), activeTurn.turnIndex);
        }
        return;
      }

      if (evtType === "input_audio_buffer.committed") {
        // A newer commit queues an automatic response, even if speech_started was delivered earlier.
        if (activeResponseInFlight) newInputDuringResponse = true;
        if (evt.item_id && activeTurn && t >= activeTurn.userAudioStartOffsetMs) {
          itemIdToTurnIndex.set(String(evt.item_id), activeTurn.turnIndex);
        }
        logEvent("server", "input_audio_buffer.committed", {
          itemId: evt.item_id ?? null,
          turnIndex: activeTurn?.turnIndex ?? null,
        });
        return;
      }

      if (evtType === "conversation.item.input_audio_transcription.completed") {
        const transcript = String(evt.transcript ?? "").trim();
        const itemId = evt.item_id ? String(evt.item_id) : "";
        lastServerActivityMs = t;
        logEvent("server", "conversation.item.input_audio_transcription.completed", {
          itemId,
          transcript,
          activeTurnIndex: activeTurn?.turnIndex ?? null,
        });
        if (!transcript) return;

        const mappedTurnIdx = itemId ? itemIdToTurnIndex.get(itemId) : undefined;
        let targetTurn: TurnResult | undefined;
        if (mappedTurnIdx !== undefined) {
          targetTurn = turnResults.find((tr) => tr.turnIndex === mappedTurnIdx);
        } else if (
          activeTurn &&
          t >= activeTurn.userAudioStartOffsetMs &&
          (activeTurn.userAudioEndOffsetMs === 0 || t <= activeTurn.userAudioEndOffsetMs + 5000)
        ) {
          targetTurn = activeTurn;
        }

        if (targetTurn) {
          targetTurn.userTranscriptParts.push(transcript);
          targetTurn.userTranscript = targetTurn.userTranscriptParts.join(" ").trim();
        } else {
          spuriousTranscripts.push({ timeMs: t, text: transcript });
        }
        return;
      }

      if (evtType === "response.created") {
        lastServerActivityMs = t;
        activeResponseInFlight = true;
        activeResponseHasToolCall = false;
        newInputDuringResponse = false;
        currentResponseCreatedMs = t;
        currentResponseFirstAudioMs = null;
        const resp = (evt.response ?? {}) as Record<string, unknown>;
        const responseId = resp.id ? String(resp.id) : null;
        currentResponseTurn = activeTurn;
        currentResponseId = responseId;
        responseCreatedRecords.push({ timeMs: t, responseId });

        // Mandatory Invariant #5: turn attribution isolation
        currentResponseBelongsToActiveTurn =
          activeTurn !== null && t >= activeTurn.userAudioStartOffsetMs;

        logEvent("server", "response.created", {
          responseId,
          turnIndex: activeTurn?.turnIndex ?? null,
          belongsToActiveTurn: currentResponseBelongsToActiveTurn,
          isStreamingPrimary,
        });

        // Log diagnostic speculative response inside intra-turn pause window
        if (activeTurn && isStreamingPrimary && activeTurn.eouPauseWindowsChecked > 0) {
          const asset = options.manifest.assets[activeTurn.primaryAssetId];
          const elapsed = t - activeTurn.userAudioStartOffsetMs;
          for (const pw of asset?.pauseWindows ?? []) {
            if (elapsed >= pw.startMs && elapsed <= pw.endMs + 250) {
              logEvent("runner", "eou.speculative_response_in_pause", {
                turnIndex: activeTurn.turnIndex,
                elapsedInTurnMs: elapsed,
                pauseWindow: pw,
              });
            }
          }
        }
        return;
      }

      if (evtType === "response.audio.delta") {
        lastServerActivityMs = t;
        const b64 = typeof evt.delta === "string" ? evt.delta : "";
        if (!b64) return;
        const chunk = Buffer.from(b64, "base64");
        if (chunk.length === 0) return;
        if (evt.response_id && currentResponseId && evt.response_id !== currentResponseId) {
          logEvent("runner", "audio.stale_response", { responseId: evt.response_id });
          return;
        }
        const playbackStartMs = Math.max(t, playbackQueue.getPlayheadEndMs());
        const playable = fast && currentResponseFirstAudioMs === null ? trimTtsLeadIn(chunk) : chunk;
        playbackQueue.enqueue(playable, t);

        if (currentResponseFirstAudioMs === null) {
          currentResponseFirstAudioMs = t;
          logEvent("server", "response.audio.first_delta", {
            responseId: currentResponseId,
            playbackStartMs,
            trimmedLeadInMs: (chunk.length - playable.length) / BYTES_PER_MS,
            turnIndex: activeTurn?.turnIndex ?? null,
            belongsToActiveTurn: currentResponseBelongsToActiveTurn && activeTurn === currentResponseTurn,
            bytes: chunk.length,
            isStreamingPrimary,
          });

          if (activeTurn && currentResponseBelongsToActiveTurn && activeTurn === currentResponseTurn) {
            // Detect user-perceived EOU premature cut-in: audible AI audio emitted while primary speaker still has post-pause speech remaining!
            if (isStreamingPrimary && activeTurn.eouPauseWindowsChecked > 0) {
              const asset = options.manifest.assets[activeTurn.primaryAssetId];
              const elapsed = t - activeTurn.userAudioStartOffsetMs;
              const lastPause = (asset?.pauseWindows ?? [])[0];
              if (asset && lastPause && elapsed >= lastPause.startMs && elapsed < asset.durationMs - 400) {
                activeTurn.eouPrematureCutIn = true;
                logEvent("runner", "eou.premature_audible_cut_in", {
                  turnIndex: activeTurn.turnIndex,
                  elapsedInTurnMs: elapsed,
                  assetDurationMs: asset.durationMs,
                });
              }
            }
            if (activeTurn.firstAiAudioOffsetMs === null) {
              activeTurn.firstAiAudioOffsetMs = t;
            }
            if (
              !isStreamingPrimary &&
              activeTurn.userAudioEndOffsetMs > 0 &&
              currentResponseCreatedMs >= activeTurn.userAudioStartOffsetMs &&
              activeTurn.firstAiAudioLatencyMs === null
            ) {
              activeTurn.firstAiAudioLatencyMs = Math.max(0, t - activeTurn.userAudioEndOffsetMs);
            }
          }
        }
        return;
      }

      if (evtType === "response.audio_transcript.done") {
        const transcript = String(evt.transcript ?? "").trim();
        lastServerActivityMs = t;
        logEvent("server", "response.audio_transcript.done", {
          turnIndex: activeTurn?.turnIndex ?? null,
          belongsToActiveTurn: currentResponseBelongsToActiveTurn && activeTurn === currentResponseTurn,
          transcript,
        });
        if (transcript && activeTurn && currentResponseBelongsToActiveTurn && activeTurn === currentResponseTurn) {
          activeTurn.assistantTranscript = activeTurn.assistantTranscript
            ? `${activeTurn.assistantTranscript} ${transcript}`
            : transcript;
        }
        return;
      }

      if (evtType === "response.function_call_arguments.done") {
        lastServerActivityMs = t;
        activeResponseHasToolCall = true;
        const callId = String(evt.call_id ?? `call_${Date.now()}`);
        const name = String(evt.name ?? "unknown_tool");
        const argsJson = String(evt.arguments ?? "");
        const toolOut = executeDeterministicMockTool(name, argsJson);
        const outputJson = JSON.stringify(toolOut.result);

        const tcRec: ToolCallRecord = {
          turnIndex: activeTurn?.turnIndex ?? 0,
          callId,
          name,
          argumentsJson: argsJson,
          outputJson,
          offsetMs: t,
        };
        if (activeTurn && activeTurn === currentResponseTurn) {
          activeTurn.toolCalls.push(tcRec);
        }
        logEvent("runner", "tool.executed", {
          turnIndex: tcRec.turnIndex,
          callId,
          name,
          argumentsJson: argsJson,
          outputJson,
        });

        sendJson({
          type: "conversation.item.create",
          item: {
            type: "function_call_output",
            call_id: callId,
            output: outputJson,
          },
        });

        // Mandatory Invariant #3: defer response.create until response.done when activeResponseInFlight
        if (activeResponseInFlight) {
          pendingToolResponseCreate = true;
        } else if (activeTurn === currentResponseTurn && !newInputDuringResponse && !userCurrentlySpeaking && wsConnected && !infraError) {
          sendJson({ type: "response.create" });
          logEvent("client", "response.create.immediate_tool", { callId, turnIndex: activeTurn?.turnIndex ?? null });
        }
        return;
      }

      if (evtType === "response.done") {
        lastServerActivityMs = t;
        activeResponseInFlight = false;
        const resp = (evt.response ?? {}) as Record<string, unknown>;
        const status = String(resp.status ?? "");
        if (resp.usage && typeof resp.usage === "object") {
          accumulateUsageFromRaw(usage, resp.usage as Record<string, unknown>);
        }
        if (status === "cancelled" || status === "incomplete") {
          responseCancelledTimes.push(t);
        }
        logEvent("server", "response.done", {
          responseId: resp.id ?? currentResponseId,
          playbackEndMs: playbackQueue.getPlayheadEndMs(),
          turnIndex: activeTurn?.turnIndex ?? null,
          status,
          hasToolCall: activeResponseHasToolCall,
          pendingToolResponseCreate,
          usage: resp.usage ?? null,
        });

        // Mandatory Invariant #3: fire deferred post-tool response.create ONLY if completed & user not speaking
        if (pendingToolResponseCreate) {
          pendingToolResponseCreate = false;
          if (wsConnected && !infraError &&
              canFollowUpTool(status, activeTurn === currentResponseTurn, userCurrentlySpeaking, newInputDuringResponse)) {
            sendJson({ type: "response.create" });
            logEvent("client", "response.create.after_tool_done", {
              turnIndex: activeTurn?.turnIndex ?? null,
            });
            return;
          }
          logEvent("runner", "tool_followup.skipped_after_interrupt", {
            status,
            userCurrentlySpeaking,
            newInputDuringResponse,
          });
        }

        if (
          activeTurn &&
          activeTurn === currentResponseTurn &&
          currentResponseBelongsToActiveTurn &&
          !activeResponseHasToolCall &&
          !isStreamingPrimary
        ) {
          activeTurn.responseDoneOffsetMs = t;
          settledTurnResponsesCount += 1;
        }
        return;
      }

      if (evtType === "error") {
        const errObj = (evt.error ?? evt) as Record<string, unknown>;
        const code = String(errObj.code ?? "server_error");
        const msg = sanitizeSecretText(String(errObj.message ?? JSON.stringify(errObj)));
        logEvent("server", "error", { code, message: msg });
        // Non-fatal cancellation races don't abort a run; config/auth/fatal errors do
        if (!code.includes("cancel") && !msg.toLowerCase().includes("no active response")) {
          infraError = infraError ?? `ServerError(${code}): ${msg}`;
        }
        if (sessionUpdatedResolve) {
          sessionUpdatedResolve();
          sessionUpdatedResolve = null;
        }
      }
    });

    // Wait for session.updated (up to 15s)
    await Promise.race([
      sessionUpdatedPromise,
      sleep(15_000).then(() => {
        if (!sessionUpdatedRaw) {
          infraError = infraError ?? "Timed out waiting for session.updated";
        }
      }),
    ]);

    if (!infraError && echoValidation.passed && wsConnected) {
      // Per-turn SNR accumulator fed directly by the audio pump
      let turnPrimarySq = 0;
      let turnPrimaryN = 0;
      let turnNoiseSq = 0;
      let turnNoiseN = 0;

      // Schedule against the original clock, not the previous send time.
      const pumpStartWall = Date.now();
      let chunkCount = 0;
      const audioPumpPromise = (async () => {
        while (!stopAudioPump && wsConnected && !infraError) {
          const targetWall = pumpStartWall + chunkCount * chunkMs;
          const wait = targetWall - Date.now();
          if (wait > 1) await sleep(wait);
          if (stopAudioPump || !wsConnected || infraError) break;

          const res = mixer.nextChunk(chunkMs);
          chunkCount += 1;

          if (isStreamingPrimary && res.primarySampleCount > 0) {
            turnPrimarySq += res.primaryEnergySumSq;
            turnPrimaryN += res.primarySampleCount;
            turnNoiseSq += res.noiseEnergySumSq;
            turnNoiseN += res.noiseSampleCount;
          }

          sendJson({
            type: "input_audio_buffer.append",
            audio: res.pcm16.toString("base64"),
          });
        }
      })();

      // Helper: wait in timeline-ms (bounded by 50ms polls)
      const waitTimelineMs = async (durMs: number) => {
        const endT = nowMs() + durMs;
        while (nowMs() < endT && wsConnected && !infraError) {
          await sleep(40);
        }
      };

      // Helper: launch an asset overlay and record its exact timeline window
      const triggerAssetOverlay = (params: {
        id: string;
        turnIndex: number;
        kind: Exclude<OverlayExecutionRecord["kind"], "pure_noise_hold">;
        timing: "before_turn_idle" | "during_primary_speech" | "during_ai_playback";
        expectation: "idle_false_trigger" | "playback_false_bargein" | "concurrent_interference";
        assetId: string;
        snrDb: number;
      }): OverlayExecutionRecord => {
        const samples = resolveSamples(params.assetId);
        const startMs = nowMs();
        const durMs = Math.round((samples.length / 24_000) * 1000);
        const wasAgentSpeaking = playbackQueue.isPlaying(startMs) || activeResponseInFlight;
        mixer.startOverlayTrack(params.id, params.kind, samples, params.snrDb);
        const rec: OverlayExecutionRecord = {
          overlayId: params.id,
          turnIndex: params.turnIndex,
          kind: params.kind,
          timing: params.timing,
          expectation: params.expectation,
          targetSnrDb: params.snrDb,
          actualStartMs: startMs,
          actualEndMs: startMs + durMs,
          wasAgentSpeaking,
          triggeredFalseEvent: false,
          evidence: "",
        };
        overlayRecords.push(rec);
        logEvent("runner", "overlay.started", {
          overlayId: params.id,
          turnIndex: params.turnIndex,
          kind: params.kind,
          timing: params.timing,
          expectation: params.expectation,
          snrDb: params.snrDb,
          durMs,
          wasAgentSpeaking,
        });
        return rec;
      };

      // 800ms initial ambient stabilization before Turn 1
      await waitTimelineMs(800);

      for (let idx = 0; idx < scenario.turns.length; idx++) {
        if (!wsConnected || infraError) break;
        const tDef = scenario.turns[idx]!;
        const nextTurnDef = idx + 1 < scenario.turns.length ? (scenario.turns[idx + 1] ?? null) : null;
        const primaryAssetId = tDef.primaryAssetId ?? `primary_${scenario.id}_t${tDef.turnIndex}`;
        const primaryMeta = options.manifest.assets[primaryAssetId];
        if (!primaryMeta) {
          infraError = `Missing primary asset ${primaryAssetId}`;
          break;
        }
        const primarySamples = resolveSamples(primaryAssetId);

        // 1. Trigger smooth ambient SNR ramp when this turn changes ambient level (e.g., car window opening)
        const targetAmbientSnr = tDef.ambientSnrDb;
        const currentAmbientSnr = mixer.getCurrentAmbientSnrDb();
        if (Math.abs(targetAmbientSnr - currentAmbientSnr) > 0.05) {
          const rampMs = tDef.ambientRampMs ?? 1500;
          logEvent("runner", "ambient.ramp_started", {
            turnIndex: tDef.turnIndex,
            fromSnrDb: Number(currentAmbientSnr.toFixed(2)),
            toSnrDb: targetAmbientSnr,
            durationMs: rampMs,
          });
          mixer.startAmbientRamp(targetAmbientSnr, rampMs);
          // Let window-opening ramp audibly climb before idle probe or primary speech
          await waitTimelineMs(Math.min(1800, Math.round(rampMs * 0.5)));
        }

        // 2. Run `preTurnIdleEvent` (bystander, transient, or pure_noise_hold idle false-trigger probe)
        const idleEvt = tDef.preTurnIdleEvent;
        if (idleEvt && tDef.trueBargeInAfterPrevAiAudioMs === undefined) {
          // An idle response must not be credited to the previous primary command.
          activeTurn = null;
          activeTurnDef = null;
          if (idleEvt.kind === "pure_noise_hold" || !idleEvt.assetId) {
            const holdStart = nowMs();
            const holdEnd = holdStart + idleEvt.windowDurationMs;
            const rec: OverlayExecutionRecord = {
              overlayId: idleEvt.id,
              turnIndex: tDef.turnIndex,
              kind: "pure_noise_hold",
              timing: "before_turn_idle",
              expectation: "idle_false_trigger",
              targetSnrDb: targetAmbientSnr,
              actualStartMs: holdStart,
              actualEndMs: holdEnd,
              wasAgentSpeaking: false,
              triggeredFalseEvent: false,
              evidence: "",
            };
            overlayRecords.push(rec);
            logEvent("runner", "overlay.started", {
              overlayId: idleEvt.id,
              turnIndex: tDef.turnIndex,
              kind: "pure_noise_hold",
              timing: "before_turn_idle",
              expectation: "idle_false_trigger",
              snrDb: targetAmbientSnr,
              durMs: idleEvt.windowDurationMs,
            });
            await waitTimelineMs(idleEvt.windowDurationMs);
          } else {
            if (idleEvt.offsetIntoWindowMs > 0) {
              await waitTimelineMs(idleEvt.offsetIntoWindowMs);
            }
            const rec = triggerAssetOverlay({
              id: idleEvt.id,
              turnIndex: tDef.turnIndex,
              kind: idleEvt.kind,
              timing: "before_turn_idle",
              expectation: "idle_false_trigger",
              assetId: idleEvt.assetId,
              snrDb: idleEvt.snrDb ?? targetAmbientSnr,
            });
            const minEnd = Math.max(rec.actualEndMs + 1000, rec.actualStartMs + idleEvt.windowDurationMs - idleEvt.offsetIntoWindowMs);
            while (nowMs() < minEnd && wsConnected && !infraError) {
              await sleep(50);
            }
          }

          // Keep the historical wait unchanged; leave more room for idle replies in the controlled study.
          if (activeResponseInFlight || playbackQueue.isPlaying(nowMs())) {
            const settleDeadline = nowMs() + (zhStudy ? 90_000 : 6000);
            while ((activeResponseInFlight || playbackQueue.isPlaying(nowMs())) && nowMs() < settleDeadline && wsConnected && !infraError) {
              await sleep(80);
            }
          }
        }

        // 3. Start primary turn speech
        const turnStartMs = nowMs();
        const isTrueBargeIn = tDef.trueBargeInAfterPrevAiAudioMs !== undefined;
        const turnRecord: TurnResult = {
          turnIndex: tDef.turnIndex,
          primaryAssetId,
          referenceText: tDef.text,
          ambientSnrAtStartDb: Number(mixer.getCurrentAmbientSnrDb().toFixed(2)),
          ambientSnrAtEndDb: Number(mixer.getCurrentAmbientSnrDb().toFixed(2)),
          measuredEffectiveSnrDb: null,
          userAudioStartOffsetMs: turnStartMs,
          userAudioEndOffsetMs: 0,
          speechStartedOffsetMs: null,
          speechStoppedOffsetMs: null,
          firstAiAudioOffsetMs: null,
          firstAiAudioLatencyMs: null,
          responseDoneOffsetMs: null,
          userTranscript: "",
          userTranscriptParts: [],
          assistantTranscript: "",
          normalizedCer: 1,
          keywordRecall: 0,
          matchedKeywords: [],
          missedKeywords: [],
          bystanderLeakedKeywords: [],
          toolCalls: [],
          toolChecksPassed: 0,
          toolChecksTotal: (tDef.expectedTools ?? []).length,
          eouPauseWindowsChecked: (primaryMeta.pauseWindows ?? []).length,
          eouPrematureCutIn: false,
          isTrueBargeIn,
          trueBargeInSucceeded: false,
          bargeInStopLatencyMs: null,
        };
        turnResults.push(turnRecord);
        activeTurn = turnRecord;
        activeTurnDef = tDef;
        settledTurnResponsesCount = 0;
        turnPrimarySq = 0;
        turnPrimaryN = 0;
        turnNoiseSq = 0;
        turnNoiseN = 0;
        isStreamingPrimary = true;
        awaitingTrueBargeIn = isTrueBargeIn && playbackQueue.isPlaying(turnStartMs);

        if (isTrueBargeIn && !awaitingTrueBargeIn) {
          logEvent("runner", "true_barge_in.missed_playback", { turnIndex: tDef.turnIndex });
        }
        if (awaitingTrueBargeIn) {
          expectedBargeInIntervals.push({
            startMs: turnStartMs,
            endMs: turnStartMs + 2500,
          });
        }

        logEvent("runner", "primary_turn.started", {
          turnIndex: tDef.turnIndex,
          primaryAssetId,
          durationMs: primaryMeta.durationMs,
          ambientSnrDb: turnRecord.ambientSnrAtStartDb,
          isTrueBargeIn,
          pauseWindows: primaryMeta.pauseWindows ?? [],
        });

        mixer.startPrimaryTrack(primaryAssetId, primarySamples);

        // Schedule `duringUserSpeechOverlays` while primary speech streams
        const duringSpeechOverlays = (tDef.duringUserSpeechOverlays ?? []).map((ov) => ({
          ov,
          fired: false,
        }));

        while (mixer.hasActivePrimary() && wsConnected && !infraError) {
          const elapsed = nowMs() - turnStartMs;
          for (const item of duringSpeechOverlays) {
            if (!item.fired && elapsed >= item.ov.offsetMs) {
              item.fired = true;
              triggerAssetOverlay({
                id: item.ov.id,
                turnIndex: tDef.turnIndex,
                kind: item.ov.kind,
                timing: "during_primary_speech",
                expectation: "concurrent_interference",
                assetId: item.ov.assetId,
                snrDb: item.ov.snrDb,
              });
            }
          }
          await sleep(40);
        }

        isStreamingPrimary = false;
        const turnEndMs = nowMs();
        turnRecord.userAudioEndOffsetMs = turnEndMs;
        turnRecord.ambientSnrAtEndDb = Number(mixer.getCurrentAmbientSnrDb().toFixed(2));
        primarySpeechIntervals.push({ startMs: turnStartMs, endMs: turnEndMs });

        if (turnPrimaryN > 0 && turnNoiseN > 0) {
          const sigRms = Math.sqrt(turnPrimarySq / turnPrimaryN);
          const nRms = Math.sqrt(turnNoiseSq / turnNoiseN);
          if (nRms > 1e-3 && sigRms > 1e-3) {
            turnRecord.measuredEffectiveSnrDb = Number((20 * Math.log10(sigRms / nRms)).toFixed(2));
          }
        }

        logEvent("runner", "primary_turn.ended", {
          turnIndex: tDef.turnIndex,
          userAudioEndOffsetMs: turnEndMs,
          measuredEffectiveSnrDb: turnRecord.measuredEffectiveSnrDb,
          ambientSnrAtEndDb: turnRecord.ambientSnrAtEndDb,
        });

        // 4. Wait for AI reply & fire `duringAiPlaybackOverlays` (or launch next turn's true barge-in!)
        const playbackOverlays = (tDef.duringAiPlaybackOverlays ?? []).map((ov) => ({
          ov,
          fired: false,
        }));

        const nextBargeInDelayMs = nextTurnDef?.trueBargeInAfterPrevAiAudioMs ?? null;
        const noResponseDeadlineMs = turnEndMs + 8500;
        const hardCapDeadlineMs = turnEndMs + 90_000;
        let brokeForTrueBargeIn = false;

        while (wsConnected && !infraError) {
          const t = nowMs();

          // Ignore the timestamp of speculative audio flushed during a mid-sentence pause.
          if (turnRecord.firstAiAudioLatencyMs !== null) {
            const sinceAiFirst = t - turnEndMs - turnRecord.firstAiAudioLatencyMs;
            for (const item of playbackOverlays) {
              if (!item.fired && sinceAiFirst >= item.ov.offsetAfterAiAudioMs) {
                item.fired = true;
                if (!playbackQueue.isPlaying(t)) {
                  overlayRecords.push({
                    overlayId: item.ov.id,
                    turnIndex: tDef.turnIndex,
                    kind: item.ov.kind,
                    timing: "during_ai_playback",
                    expectation: item.ov.expectNoBargeIn ? "playback_false_bargein" : "concurrent_interference",
                    targetSnrDb: item.ov.snrDb,
                    actualStartMs: t,
                    actualEndMs: t,
                    wasAgentSpeaking: false,
                    triggeredFalseEvent: false,
                    evidence: "agent_already_finished_before_overlay",
                  });
                  logEvent("runner", "overlay.skipped_agent_finished", {
                    overlayId: item.ov.id,
                    turnIndex: tDef.turnIndex,
                    kind: item.ov.kind,
                  });
                  continue;
                }
                triggerAssetOverlay({
                  id: item.ov.id,
                  turnIndex: tDef.turnIndex,
                  kind: item.ov.kind,
                  timing: "during_ai_playback",
                  expectation: item.ov.expectNoBargeIn ? "playback_false_bargein" : "concurrent_interference",
                  assetId: item.ov.assetId,
                  snrDb: item.ov.snrDb,
                });
              }
            }

            // If next turn is a planned TRUE BARGE-IN, break right on schedule while AI is speaking!
            if (nextBargeInDelayMs !== null && bargeInDue(turnRecord, nextBargeInDelayMs, t, playbackQueue.isPlaying(t))) {
              brokeForTrueBargeIn = true;
              logEvent("runner", "true_barge_in.launching_next_turn", {
                prevTurnIndex: tDef.turnIndex,
                nextTurnIndex: nextTurnDef!.turnIndex,
                sinceAiFirstMs: sinceAiFirst,
                agentStillPlaying: playbackQueue.isPlaying(t),
              });
              break;
            }
          }

          // Mandatory Invariant #4: Dynamic playback-wait timeout (remainingBufferedMs + 5000, hard cap 90s)
          if (t >= hardCapDeadlineMs) {
            logEvent("runner", "turn.hard_timeout", { turnIndex: tDef.turnIndex });
            break;
          }

          // If no response ever triggered (e.g. completely drowned out at -5 dB), exit cleanly after 8.5s
          if (
            turnRecord.firstAiAudioLatencyMs === null &&
            settledTurnResponsesCount === 0 &&
            !activeResponseInFlight &&
            !pendingToolResponseCreate &&
            !userCurrentlySpeaking &&
            t >= noResponseDeadlineMs
          ) {
            logEvent("runner", "turn.no_response_timeout", { turnIndex: tDef.turnIndex });
            break;
          }

          // Once at least one non-tool response has settled, wait until playback queue drains + 1.2s grace
          // (and ensure any scheduled playback overlay had a chance if AI spoke long enough)
          if (
            settledTurnResponsesCount > 0 &&
            !activeResponseInFlight &&
            !pendingToolResponseCreate &&
            !playbackQueue.isPlaying(t)
          ) {
            const settledSince = turnRecord.responseDoneOffsetMs ? t - turnRecord.responseDoneOffsetMs : 0;
            const quietSince = t - lastServerActivityMs;
            const dynamicGrace = Math.max(1200, Math.min(3500, playbackQueue.remainingBufferedMs(t) + 1200));
            if (settledSince >= 1000 && quietSince >= dynamicGrace) {
              break;
            }
          }

          await sleep(40);
        }

        if (!brokeForTrueBargeIn) {
          // 600ms natural inter-turn breathing room
          await waitTimelineMs(600);
        }
      }

      // Allow trailing transcription / usage events to arrive before closing
      await waitTimelineMs(1200);
      stopAudioPump = true;
      await audioPumpPromise;
    }
  } catch (err) {
    infraError = infraError ?? sanitizeSecretText(err);
    logEvent("runner", "run.exception", { message: infraError });
  } finally {
    stopAudioPump = true;
    try {
      ws?.close();
    } catch {
      // ignore
    }
    await new Promise<void>((res) => eventStream.end(res));
  }

  // Post-run forensic audit of every overlay against recorded server events
  auditOverlaysAgainstEvents(
    overlayRecords,
    turnResults,
    speechStartedTimes,
    responseCreatedRecords.map((r) => r.timeMs),
    responseCancelledTimes,
  );

  // Render stereo WAV (Left = Agent audible post-flush, Right = Mixed mic input sent to Voice Live)
  const micRight = mixer.getRecordedMicBuffer();
  const totalDurationMs = Math.max(
    mixer.getTimelineMs(),
    Math.ceil(playbackQueue.getPlayheadEndMs()),
    1000,
  );
  const agentLeft = playbackQueue.renderMonoBuffer(totalDurationMs);
  writeStereoWav24k(wavPath, agentLeft, micRight);

  // Automated stereo overlap QA
  const overlapQa = runStereoOverlapQa(
    agentLeft,
    micRight,
    primarySpeechIntervals,
    expectedBargeInIntervals,
    250,
    300,
  );

  // Evaluate metrics & 6-category USD / USD/min pricing
  const cost = computeCostBreakdown(options.model, usage, totalDurationMs, optimized || zhStudy ? s2sRateCard(options.model) : undefined);
  const { summary, status } = evaluateRunResult(
    scenario,
    turnResults,
    overlayRecords,
    spuriousTranscripts,
    overlapQa,
    echoValidation.passed,
    infraError,
  );

  const result: RunResult = {
    runId: options.runId,
    scenarioId: scenario.id,
    configId: config.id,
    repeatIndex: options.repeatIndex,
    startedAt: startedAtIso,
    completedAt: new Date().toISOString(),
    durationMs: totalDurationMs,
    endpoint: options.candidate.endpoint,
    region: options.candidate.region,
    apiVersion: options.apiVersion,
    model: options.model,
    voiceName,
    micChunkMs: chunkMs,
    sessionId,
    status,
    infraError,
    sessionCreatedRaw,
    sessionUpdatedRaw,
    echoValidation,
    turns: turnResults,
    overlays: overlayRecords,
    spuriousTranscripts,
    overlapQa,
    usage,
    cost,
    evaluation: summary,
    artifacts: {
      resultJson: path.relative(options.workspaceRoot, resultPath).replace(/\\/g, "/"),
      eventsJsonl: path.relative(options.workspaceRoot, eventsPath).replace(/\\/g, "/"),
      stereoWav: path.relative(options.workspaceRoot, wavPath).replace(/\\/g, "/"),
    },
  };

  fs.writeFileSync(resultPath, JSON.stringify(result, null, 2), "utf-8");
  return result;
}
