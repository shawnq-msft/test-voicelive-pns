import fs from "node:fs";
import path from "node:path";
import { SAMPLE_RATE, SAMPLES_PER_MS, loadWavPcm16Samples } from "./audio-mixer.js";
import { computeMedian, evaluateRunResult } from "./evaluator.js";
import { parseToolArguments } from "./mock-tools.js";
import { isRunDeadlocked } from "./report.js";
import type { FixtureManifest, RunResult, ScenarioDef, TurnResult } from "./types.js";
import { getNestedPath } from "./voicelive-runner.js";

const FRAME_MS = 10;
const FRAME = FRAME_MS * SAMPLES_PER_MS;
const MIN_ENERGY = FRAME * 300 ** 2;

interface TimingEvent {
  type: string;
  timelineMs: number;
  turnIndex?: number;
  belongsToActiveTurn?: boolean;
  responseId?: string;
  playbackStartMs?: number;
  playbackEndMs?: number;
  flushedMs?: number;
  nextTurnIndex?: number;
  agentStillPlaying?: boolean;
  bargeInDetectionMs?: number;
  bargeInStopLatencyMs?: number | null;
}

export function auditBargeIn(events: TimingEvent[], turnIndex: number) {
  const launch = events.find((e) => e.type === "true_barge_in.launching_next_turn" && e.nextTurnIndex === turnIndex);
  const detection = events.find((e) => e.type === "true_barge_in.detected" && e.turnIndex === turnIndex);
  const missed = events.some((e) => e.type === "true_barge_in.missed_playback" && e.turnIndex === turnIndex);
  const playing = missed ? false : launch?.agentStillPlaying ?? null;
  const detectionMs = detection?.bargeInDetectionMs ?? detection?.bargeInStopLatencyMs ?? null;
  return {
    bargeInDuringPlayback: playing, bargeInDetectionMs: detectionMs,
    bargeInStopMs: playing && (detection?.flushedMs ?? 0) > 0 ? detectionMs : null,
  };
}

function lastSpeechEnd(primary: Int16Array): number | null {
  for (let frame = Math.ceil(primary.length / FRAME) - 1; frame >= 0; frame--) {
    let energy = 0;
    for (let i = frame * FRAME; i < Math.min(primary.length, (frame + 1) * FRAME); i++) {
      energy += primary[i]! ** 2;
    }
    if (energy >= MIN_ENERGY) return (frame + 1) * FRAME_MS;
  }
  return null;
}

// Only use the flushed speaker channel. The right channel may contain continuous wind or passengers.
function firstSpeechStart(stereo: Buffer, fromMs: number, untilMs: number): number | null {
  const end = Math.min(stereo.length, Math.floor(untilMs * SAMPLES_PER_MS) * 4);
  for (let ms = Math.ceil(fromMs); (ms + FRAME_MS) * SAMPLES_PER_MS * 4 <= end; ms += FRAME_MS) {
    let energy = 0;
    for (let i = 0; i < FRAME; i++) {
      energy += stereo.readInt16LE((ms * SAMPLES_PER_MS + i) * 4) ** 2;
    }
    if (energy >= MIN_ENERGY) return ms;
  }
  return null;
}

export function measureTurn(
  turn: Pick<TurnResult, "turnIndex" | "userAudioStartOffsetMs" | "userAudioEndOffsetMs">,
  primary: Int16Array,
  stereo: Buffer,
  events: TimingEvent[],
  untilMs: number,
) {
  const start = turn.userAudioStartOffsetMs;
  const end = lastSpeechEnd(primary);
  if (end === null || start + end > turn.userAudioEndOffsetMs) return { reason: "missing-primary" };
  const userEndMs = start + end;
  const audio: { packet: TimingEvent; stopped?: number; followup: boolean; until: number }[] = [];
  let response: TimingEvent | undefined;
  let stopped: number | undefined;
  let responseStop: number | undefined;
  let followup = false;
  for (const event of events) {
    if (event.timelineMs < start || event.timelineMs >= untilMs) continue;
    const last = audio.at(-1);
    if (event.type === "input_audio_buffer.speech_started") {
      followup = false;
      stopped = undefined;
      if (event.flushedMs) {
        for (const clip of audio) clip.until = Math.min(clip.until, event.timelineMs);
      }
    }
    if (event.type === "response.created") {
      response = event;
      responseStop = stopped;
    }
    if (event.type === "response.done" && (!event.responseId || event.responseId === response?.responseId)) {
      if (last && last.packet.responseId === event.responseId && event.playbackEndMs !== undefined) {
        last.until = Math.min(last.until, event.playbackEndMs);
      }
      response = undefined;
    }
    if (last && event.type === "response.audio.first_delta") {
      last.until = Math.min(last.until, event.playbackStartMs ?? event.timelineMs);
    }
    if (event.turnIndex !== turn.turnIndex) continue;
    if (event.type === "input_audio_buffer.speech_stopped") stopped = event.timelineMs;
    if (event.type === "response.create.after_tool_done" || event.type === "response.create.immediate_tool") followup = true;
    if (event.type !== "response.audio.first_delta" || !event.belongsToActiveTurn ||
        !response?.belongsToActiveTurn || response.turnIndex !== turn.turnIndex ||
        (event.responseId && event.responseId !== response.responseId)) continue;
    audio.push({ packet: event, stopped: responseStop, followup, until: untilMs });
  }
  if (!audio.length) return { userEndMs, reason: "missing-response" };
  const audible = audio.map(({ packet, until, ...rest }) => ({
    ...rest, packet, onset: firstSpeechStart(stereo, packet.playbackStartMs ?? packet.timelineMs, until),
  }));
  const first = audible.find((clip) => clip.onset !== null);
  if (!first || first.onset === null) return { userEndMs, reason: "inaudible" };
  const onset = first.onset;
  if (onset < userEndMs) return { userEndMs, onset, reason: "premature" };
  if (first.stopped === undefined || first.stopped < userEndMs) {
    return { userEndMs, onset, reason: "unattributed-stop" };
  }
  // Older logs only have the packet time. Never infer tool-result playback from a queued preamble.
  const afterTool = audible.find((clip) => clip.followup && clip.onset !== null);
  const followupOnset = afterTool?.packet.playbackStartMs === undefined ? null : afterTool.onset;
  return {
    userEndMs, onset, s2sMs: onset - userEndMs,
    endToStopMs: first.stopped - userEndMs,
    stopToPacketMs: first.packet.timelineMs - first.stopped,
    packetToSpeechMs: onset - first.packet.timelineMs,
    beforeToolFollowup: afterTool ? afterTool !== first : null,
    toolFollowupMs: followupOnset === null ? null : followupOnset - userEndMs,
  };
}

export function summarizeS2s(values: Array<number | null>) {
  const valid = values.filter((v): v is number => v !== null && v >= 0);
  return {
    planned: values.length,
    measured: valid.length,
    under1500: valid.filter((v) => v < 1500).length,
    medianMs: computeMedian(valid),
    minMs: valid.length ? Math.min(...valid) : null,
    maxMs: valid.length ? Math.max(...valid) : null,
  };
}

export function writeS2sReport(root: string, runId: string, runs: RunResult[], scenarios: ScenarioDef[], manifest: FixtureManifest) {
  const dir = path.join(root, "runs", runId);
  const planPath = path.join(dir, "planned.json");
  if (!runs.length && !fs.existsSync(planPath)) throw new Error(`No recordings or plan for ${runId}`);
  const rows = runs.map((r) => {
    const scenario = scenarios.find((s) => s.id === r.scenarioId);
    if (!scenario) throw new Error(`Unknown scenario ${r.scenarioId}`);
    const wav = fs.readFileSync(path.join(root, r.artifacts.stereoWav));
    // The runner writes a canonical 44-byte RIFF header followed by interleaved PCM16.
    if (wav.toString("ascii", 0, 4) !== "RIFF" || wav.toString("ascii", 36, 40) !== "data" ||
        wav.readUInt16LE(20) !== 1 || wav.readUInt16LE(22) !== 2 || wav.readUInt32LE(24) !== SAMPLE_RATE ||
        wav.readUInt16LE(34) !== 16 || wav.readUInt32LE(40) !== wav.length - 44) {
      throw new Error(`Invalid runner stereo WAV: ${r.artifacts.stereoWav}`);
    }
    const events: TimingEvent[] = fs.readFileSync(path.join(root, r.artifacts.eventsJsonl), "utf8")
      .split(/\r?\n/).filter(Boolean).map((line) => JSON.parse(line) as TimingEvent);
    // Recheck older runs without rewriting the original tool scores or interruption records.
    const audited = r.turns.map((turn) => {
      const audit = auditBargeIn(events, turn.turnIndex);
      return {
        ...turn, ...audit, trueBargeInSucceeded: audit.bargeInStopMs !== null,
        bargeInStopLatencyMs: audit.bargeInStopMs,
      };
    });
    const { status, summary: evaluation } = evaluateRunResult(
      scenario, audited, r.overlays, r.spuriousTranscripts, r.overlapQa, r.echoValidation.passed, r.infraError,
    );
    const turns = scenario.turns.map(({ turnIndex }) => {
      const index = audited.findIndex((t) => t.turnIndex === turnIndex);
      const turn = audited[index];
      if (!turn || status === "infra_error") {
        return { turnIndex, reason: "missing-turn-or-infra", s2sMs: null };
      }
      const asset = manifest.assets[turn.primaryAssetId];
      if (!asset) throw new Error(`Missing primary fixture ${turn.primaryAssetId}`);
      const primary = loadWavPcm16Samples(path.join(root, asset.wavPath));
      const until = r.turns[index + 1]?.userAudioStartOffsetMs ?? r.durationMs;
      const timing = measureTurn(turn, primary, wav.subarray(44), events, until);
      const tools = turn.toolCalls.map((call) => call.name);
      const earlyTools = turn.toolCalls.filter((call) => timing.userEndMs !== undefined && call.offsetMs < timing.userEndMs);
      return {
        turnIndex, ...timing, s2sMs: timing.s2sMs ?? null,
        fixtureEndToPacketMs: turn.firstAiAudioLatencyMs,
        toolChecksPassed: turn.toolChecksPassed, toolChecksTotal: turn.toolChecksTotal,
        earlyTools: earlyTools.map((call) => call.name),
        repeatedTools: tools.filter((name, i) => tools.indexOf(name) !== i),
        malformedTools: turn.toolCalls.filter((call) => !parseToolArguments(call.argumentsJson)).map((call) => call.name),
        bargeInDuringPlayback: turn.bargeInDuringPlayback, bargeInDetectionMs: turn.bargeInDetectionMs,
        bargeInStopMs: turn.bargeInStopMs,
      };
    });
    return {
      config: r.configId, scenario: r.scenarioId, repeat: r.repeatIndex,
      model: r.model, voice: getNestedPath(r.sessionUpdatedRaw, "voice.name") ?? null,
      voiceType: getNestedPath(r.sessionUpdatedRaw, "voice.type") ?? null,
      chunkMs: r.micChunkMs ?? 100, apiVersion: r.apiVersion, region: r.region,
      silenceMs: getNestedPath(r.sessionUpdatedRaw, "turn_detection.silence_duration_ms") ?? null,
      vad: getNestedPath(r.sessionUpdatedRaw, "turn_detection.type") ?? null,
      eou: getNestedPath(r.sessionUpdatedRaw, "turn_detection.end_of_utterance_detection.model") ?? null,
      noiseReduction: getNestedPath(r.sessionUpdatedRaw, "input_audio_noise_reduction.type") ?? null,
      detectionInput: getNestedPath(r.sessionUpdatedRaw, "input_audio_noise_reduction.detection_input") ?? null,
      transcription: getNestedPath(r.sessionUpdatedRaw, "input_audio_transcription.model") ?? null,
      voiceRate: getNestedPath(r.sessionUpdatedRaw, "voice.rate") ?? null,
      interim: getNestedPath(r.sessionUpdatedRaw, "interim_response.type") ?? null,
      status, recordedStatus: r.status, echoPassed: r.echoValidation.passed, overlapPassed: r.overlapQa.passed,
      maxUnexpectedOverlapMs: r.overlapQa.maxUnexpectedOverlapMs,
      deadlocked: r.status !== "infra_error" && isRunDeadlocked(r),
      durationMs: r.durationMs, usage: r.usage, cost: r.cost, evaluation, turns,
    };
  });
  type Job = { model: string; config: string; scenario: string; repeat: number };
  const jobKey = (job: Job) => `${job.model} ${job.config} ${job.scenario} ${job.repeat}`;
  const plan: Job[] = fs.existsSync(planPath) ? JSON.parse(fs.readFileSync(planPath, "utf8")) : rows;
  const pending = new Map(plan.map((job) => [jobKey(job), job]));
  if (!plan.length || pending.size !== plan.length) throw new Error(`Empty or duplicate jobs in ${runId}`);
  for (const row of rows) {
    if (!pending.delete(jobKey(row))) throw new Error(`Unexpected or duplicate result: ${jobKey(row)}`);
  }
  const missingJobs = Array.from(pending.values(), (job) => {
    const scenario = scenarios.find((s) => s.id === job.scenario);
    if (!scenario) throw new Error(`Unknown planned scenario ${job.scenario}`);
    return {
      ...job, status: "missing-job",
      turns: scenario.turns.map(({ turnIndex }) => ({ turnIndex, s2sMs: null, reason: "missing-job" })),
    };
  });
  const allJobs = [...rows, ...missingJobs];
  const groups = new Map<string, Array<number | null>>();
  for (const row of allJobs) {
    const key = `${row.model} ${row.config} ${row.scenario}`;
    const values = groups.get(key) ?? [];
    values.push(...row.turns.map((t) => t.s2sMs));
    groups.set(key, values);
  }
  const summary = Array.from(groups, ([group, values]) => ({ group, ...summarizeS2s(values) }));
  const totalUsd = rows.reduce((sum, r) => sum + r.cost.totalUsd, 0);
  const minutes = rows.reduce((sum, r) => sum + r.durationMs, 0) / 60000;
  const report = { runId, totalUsd, minutes, weightedUsdPerMin: minutes ? totalUsd / minutes : null, summary, rows, missingJobs };
  fs.writeFileSync(path.join(dir, "s2s.json"), JSON.stringify(report, null, 2));
  const csv = ["model,config,scenario,repeat,turn,status,s2sMs,reason", ...allJobs.flatMap((r) =>
    r.turns.map((t) => [r.model, r.config, r.scenario, r.repeat, t.turnIndex, r.status, t.s2sMs, t.reason].join(",")))];
  fs.writeFileSync(path.join(dir, "s2s.csv"), "\uFEFF" + csv.join("\r\n") + "\r\n");
  if (missingJobs.length) throw new Error(`${missingJobs.length} planned jobs missing in ${runId}; included in s2s.json and s2s.csv`);
  console.table(summary);
  return report;
}
