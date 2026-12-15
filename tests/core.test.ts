import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  ContinuousAcousticMixer,
  SimulatedPlaybackQueue,
  loadFixtureManifest,
  loadWavPcm16Samples,
  runStereoOverlapQa,
  trimTtsLeadIn,
} from "../src/audio-mixer.js";
import {
  auditOverlaysAgainstEvents,
  computeKeywordRecall,
  computeNormalizedCer,
  detectBystanderLeaks,
  evaluateToolChecks,
  normalizeChineseForEval,
} from "../src/evaluator.js";
import { PERSONA_PROMPTS, executeDeterministicMockTool } from "../src/mock-tools.js";
import { accumulateUsageFromRaw, computeCostBreakdown, emptyUsage, s2sRateCard } from "../src/pricing.js";
import { auditBargeIn, auditIdleWindow, measureTurn, summarizeS2s, writeS2sReport } from "../src/s2s.js";
import { ASIDE_CASE, zhConfigs, zhScenarios, ZH_MODEL } from "../src/zh-study.js";
import type {
  OverlayExecutionRecord,
  ScenarioDef,
  TurnResult,
  VoiceLiveConfigDef,
} from "../src/types.js";
import { bargeInDue, canFollowUpTool, DEFAULT_AGENT_VOICE, s2sConfig, verifyEchoChecks } from "../src/voicelive-runner.js";

const ROOT = path.resolve(import.meta.dirname, "..");

describe("Chinese VAD comparison", () => {
  it("isolates the two C5 changes and rejects missing, changed or unexpected classifier echoes", () => {
    const configs: VoiceLiveConfigDef[] = JSON.parse(fs.readFileSync(path.join(ROOT, "cases", "configs.json"), "utf8"));
    const original = structuredClone(configs);
    const arms = zhConfigs(configs);
    const base = original.find((c) => c.id === "C5_recommended")!.sessionPatch;
    const multi = structuredClone(base);
    multi.turn_detection.type = "azure_semantic_vad_multilingual";
    const idle = structuredClone(multi);
    const branches = idle.turn_detection.speech_start_detection as Record<string, object>;
    branches.while_assistant_not_speaking = { num_words: 0, turn_taking_classifier: { threshold: 0.5 } };
    expect(arms.map((c) => c.sessionPatch)).toEqual([base, multi, idle]);
    expect(configs).toEqual(original);
    const echo = { ...idle, model: ZH_MODEL, voice: { type: "azure-standard", name: DEFAULT_AGENT_VOICE } };
    expect(verifyEchoChecks(echo, arms[2]!.requiredEchoChecks).passed).toBe(true);
    expect(verifyEchoChecks(echo, arms[1]!.requiredEchoChecks).passed).toBe(false);
    expect(verifyEchoChecks({ ...echo, turn_detection: { ...idle.turn_detection, type: "azure_semantic_vad" } },
      arms[0]!.requiredEchoChecks).passed).toBe(false);
    const speaking = branches.while_assistant_speaking!;
    branches.while_assistant_speaking = { num_words: 1 };
    expect(verifyEchoChecks(echo, arms[2]!.requiredEchoChecks).passed).toBe(false);
    branches.while_assistant_speaking = speaking;
    for (const classifier of [undefined, null, { threshold: 0.4 }]) {
      branches.while_assistant_not_speaking = { num_words: 0, turn_taking_classifier: classifier };
      expect(verifyEchoChecks(echo, arms[2]!.requiredEchoChecks).passed).toBe(false);
    }
  });

  it("reuses clean commands after matched driver and passenger asides without changing historical cases", () => {
    const manifest = loadFixtureManifest(path.join(ROOT, "fixtures", "manifest.json"));
    const source: ScenarioDef[] = JSON.parse(fs.readFileSync(path.join(ROOT, "cases", "scenarios.json"), "utf8"));
    const aside = zhScenarios(source, manifest).find((s) => s.id === ASIDE_CASE)!;
    const assets = aside.turns.slice(1).map((t) => {
      const asset = manifest.assets[t.preTurnIdleEvent!.assetId!]!;
      expect(loadWavPcm16Samples(path.join(ROOT, asset.wavPath)).length).toBe(asset.durationMs * 24);
      expect(manifest.assets[t.primaryAssetId!]!.text).toBe(t.text);
      expect(t.expectedTools?.length).toBeGreaterThan(0);
      expect(PERSONA_PROMPTS[aside.personaId]).not.toContain(asset.text);
      return asset;
    });
    expect(assets[0]!.text).toEqual(assets[1]!.text);
    expect(assets[0]!.voice).toBe(aside.primaryVoice);
    expect(assets[1]!.voice).not.toBe(aside.primaryVoice);
    expect(source.find((s) => s.id === "S0_clean_baseline")!.turns.some((t) => t.preTurnIdleEvent)).toBe(false);
  });
});

describe("Audible S2S", () => {
  const turn = { turnIndex: 1, userAudioStartOffsetMs: 100, userAudioEndOffsetMs: 300 };
  const primary = new Int16Array(4800).fill(1300, 0, 2400);
  const stop = (timelineMs: number) => ({ type: "input_audio_buffer.speech_stopped", timelineMs, turnIndex: 1 });
  const audio = (timelineMs: number, playbackStartMs = timelineMs) => {
    const event = { turnIndex: 1, timelineMs, belongsToActiveTurn: true, responseId: `id${timelineMs}` };
    return [{ ...event, type: "response.created" }, { ...event, type: "response.audio.first_delta", playbackStartMs }];
  };
  function recording(...starts: number[]) {
    const stereo = Buffer.alloc(2000 * 96);
    for (let i = 2; i < stereo.length; i += 4) stereo.writeInt16LE(5000, i);
    for (const ms of starts) {
      for (let i = ms * 96; i < (ms + 20) * 96; i += 4) stereo.writeInt16LE(1000, i);
    }
    return stereo;
  }

  it("counts delayed idle replies separately from commits, silent responses and the next command", () => {
    const overlay = { overlayId: "aside", actualStartMs: 100, actualEndMs: 400, wasAgentSpeaking: false };
    const next = { turnIndex: 2, userAudioStartOffsetMs: 1800, toolChecksPassed: 0, toolChecksTotal: 1, keywordRecall: 0 };
    const events = [
      { type: "input_audio_buffer.committed", timelineMs: 350, itemId: "name" },
      { type: "conversation.item.input_audio_transcription.completed", timelineMs: 360, itemId: "name", transcript: "小李。" },
      { type: "conversation.item.input_audio_transcription.completed", timelineMs: 370, itemId: "old", transcript: "上一轮" },
      { type: "response.created", timelineMs: 1500, responseId: "idle" },
      { type: "response.audio.first_delta", timelineMs: 1550, responseId: "idle" },
      { type: "input_audio_buffer.speech_started", timelineMs: 1800 },
      { type: "tool.executed", timelineMs: 1900 },
    ];
    expect(auditIdleWindow(overlay, next, events, recording(1800))).toMatchObject({
      started: false, committed: true, transcriptCount: 1, separateAddressee: true, created: true,
      firstPacketMs: 1550, firstAudibleMs: null, toolCalls: 0, nextToolsPassed: 0,
    });
    expect(auditIdleWindow(overlay, next, events, recording(1600))).toMatchObject({ validIdle: true, firstAudibleMs: 1600 });
    expect(auditIdleWindow(overlay, next, events, recording(200)).validIdle).toBe(false);
    expect(auditIdleWindow(overlay, next, [
      { type: "tool.executed", timelineMs: 600, turnIndex: 0 }, { type: "tool.executed", timelineMs: 600, turnIndex: 1 },
    ], recording())).toMatchObject({ toolCalls: 1, created: false, firstAudibleMs: null, nextToolsPassed: 0 });
  });

  it("does not attribute continuing crowd speech or a late commit to a new idle probe", () => {
    const overlay = { overlayId: "crowd", actualStartMs: 100, actualEndMs: 400, wasAgentSpeaking: false };
    const next = { turnIndex: 2, userAudioStartOffsetMs: 1800, toolChecksPassed: 1, toolChecksTotal: 1, keywordRecall: 1 };
    const start = { type: "input_audio_buffer.speech_started", timelineMs: 20, itemId: "prior", turnIndex: 1 };
    const stop = { ...start, type: "input_audio_buffer.speech_stopped", timelineMs: 90 };
    const commit = { type: "input_audio_buffer.committed", timelineMs: 100, itemId: "prior" };
    expect(auditIdleWindow(overlay, next, [start], recording()).validIdle).toBe(false);
    expect(auditIdleWindow(overlay, next, [start, stop, commit], recording()).validIdle).toBe(false);
    expect(auditIdleWindow(overlay, next, [start, stop, { ...commit, itemId: "fresh" }], recording()).validIdle).toBe(true);
  });

  it("uses isolated speech end and actual queued playback, not a loud mic, trailing silence or earlier audio", () => {
    const events = [stop(400), ...audio(600, 800),
      { type: "response.create.after_tool_done", timelineMs: 850, turnIndex: 1 }, ...audio(900, 1200)];
    expect(measureTurn(turn, primary, recording(610, 840, 950, 1250), events, 1800)).toMatchObject({
      userEndMs: 200, onset: 840, s2sMs: 640, endToStopMs: 200, stopToPacketMs: 200,
      packetToSpeechMs: 240, beforeToolFollowup: true, toolFollowupMs: 1050,
    });
  });

  it("skips a silent flushed response but rejects actual premature speech", () => {
    const events = [stop(120), ...audio(130),
      { type: "input_audio_buffer.speech_started", timelineMs: 180, flushedMs: 400 },
      stop(600), ...audio(1100)];
    expect(measureTurn(turn, primary, recording(420, 1200), events, 1600)).toMatchObject({
      s2sMs: 1000, stopToPacketMs: 500,
    });
    expect(measureTurn(turn, primary, recording(140, 1200), events, 1600).reason).toBe("premature");
  });

  it("cannot borrow speech from another response, a finished clip or a subsequent turn", () => {
    const events = [stop(400), ...audio(600)];
    const mismatched = events.map((e) => e.type === "response.audio.first_delta" ? { ...e, responseId: "other" } : e);
    expect(measureTurn(turn, primary, recording(820), mismatched, 1200).reason).toBe("missing-response");
    expect(measureTurn(turn, primary, recording(820), events, 820).reason).toBe("inaudible");
    const done = { type: "response.done", timelineMs: 680, responseId: "id600", playbackEndMs: 800 };
    expect(measureTurn(turn, primary, recording(820), [...events, done], 1200).reason).toBe("inaudible");
    expect(summarizeS2s([1490, 1500, null])).toMatchObject({ planned: 3, measured: 2, under1500: 1, medianMs: 1495 });
  });

  it("trims only the quiet prefix, preserving soft speech, a guard frame and subsequent silence", () => {
    const packet = Buffer.alloc(200 * 48);
    for (let i = 90 * 48; i < 110 * 48; i += 2) packet.writeInt16LE(60, i);
    expect(trimTtsLeadIn(packet).equals(packet.subarray(80 * 48))).toBe(true);
    expect(trimTtsLeadIn(Buffer.alloc(200 * 48)).length).toBe(80 * 48);
  });

  it("keeps unstarted jobs in the denominator after abort without inventing recordings or usage", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "s2s-test-"));
    const dir = path.join(root, "runs", "aborted");
    fs.mkdirSync(dir, { recursive: true });
    try {
      const scenarios: ScenarioDef[] = JSON.parse(fs.readFileSync(path.join(ROOT, "cases", "scenarios.json"), "utf8"));
      const manifest = loadFixtureManifest(path.join(ROOT, "fixtures", "manifest.json"));
      const job = { model: "gpt-realtime-1.5", config: "C5_s2s_300", scenario: "S0_clean_baseline", repeat: 1 };
      fs.writeFileSync(path.join(dir, "planned.json"), JSON.stringify([job, { ...job, repeat: 2 }]));
      expect(() => writeS2sReport(root, "aborted", [], scenarios, manifest)).toThrow("2 planned jobs missing");
      const report = JSON.parse(fs.readFileSync(path.join(dir, "s2s.json"), "utf8"));
      expect(report).toMatchObject({ rows: [], weightedUsdPerMin: null, summary: [
        { planned: 8, measured: 0, under1500: 0, medianMs: null },
      ] });
      expect(fs.readFileSync(path.join(dir, "s2s.csv"), "utf8").trim().split("\n")).toHaveLength(9);
    } finally {
      fs.rmSync(root, { recursive: true });
    }
  });

  it("does not request another tool response over a newly committed utterance, interruption or cancellation", () => {
    expect(canFollowUpTool("completed", true, false, false)).toBe(true);
    expect(canFollowUpTool("completed", true, false, true)).toBe(false);
    expect(canFollowUpTool("completed", true, true, false)).toBe(false);
    expect(canFollowUpTool("completed", false, false, false)).toBe(false);
    expect(canFollowUpTool("cancelled", true, false, false)).toBe(false);
  });

  it("waits for post-input playback and does not count a speech start in silence as a successful interruption", () => {
    const t = { userAudioEndOffsetMs: 37880, firstAiAudioLatencyMs: null };
    expect(bargeInDue(t, 2200, 41000, true)).toBe(false);
    const replied = { ...t, firstAiAudioLatencyMs: 1000 };
    expect(bargeInDue(replied, 2200, 41000, true)).toBe(false);
    expect(bargeInDue(replied, 2200, 41080, false)).toBe(false);
    expect(bargeInDue(replied, 2200, 41080, true)).toBe(true);
    const launch = { type: "true_barge_in.launching_next_turn", timelineMs: 37880, nextTurnIndex: 3, agentStillPlaying: false };
    const detection = { type: "true_barge_in.detected", timelineMs: 39320, turnIndex: 3, flushedMs: 0, bargeInStopLatencyMs: 1440 };
    expect(auditBargeIn([launch, detection], 3)).toMatchObject({ bargeInDetectionMs: 1440, bargeInStopMs: null });
    const during = { ...launch, agentStillPlaying: true };
    expect(auditBargeIn([during, detection], 3).bargeInStopMs).toBeNull();
    const drained = { ...detection, bargeInDetectionMs: 1440, bargeInStopLatencyMs: null };
    expect(auditBargeIn([during, drained], 3)).toMatchObject({ bargeInDetectionMs: 1440, bargeInStopMs: null });
    expect(auditBargeIn([during, { ...detection, flushedMs: 200 }], 3).bargeInStopMs).toBe(1440);
  });

  it("rejects truncated tool arguments instead of executing a default operation or awarding a substring match", () => {
    const name = "control_window";
    const argumentsJson = '{"position":"driver';
    expect(executeDeterministicMockTool(name, argumentsJson).result).toEqual({ ok: false, error_code: "INVALID_TOOL_ARGUMENTS" });
    expect(evaluateToolChecks([{ name, requiredArgsSubstrings: { position: ["driver"] } }], [{ name, argumentsJson }]).passed).toBe(0);
  });
});

describe("SimulatedPlaybackQueue", () => {
  it("flushes unplayed buffered audio on barge-in and keeps only heard portion", () => {
    const q = new SimulatedPlaybackQueue();
    // 2 seconds of 24kHz PCM16 mono = 96,000 bytes
    const pcm2s = Buffer.alloc(96_000);
    for (let i = 0; i < 48_000; i++) pcm2s.writeInt16LE(1200, i * 2);

    q.enqueue(pcm2s, 1000);
    expect(q.isPlaying(1500)).toBe(true);
    expect(q.remainingBufferedMs(1500)).toBeCloseTo(1500, 0);

    // Barge-in at 1400ms -> should keep only 400ms (19,200 bytes)
    const flushed = q.flushOnBargeIn(1400);
    expect(flushed).toBeCloseTo(1600, 0);
    expect(q.isPlaying(1400)).toBe(false);
    expect(q.remainingBufferedMs(1400)).toBe(0);

    const rendered = q.renderMonoBuffer(2500);
    // Samples at 1200ms (inside heard 1000..1400ms) should be 1200
    expect(rendered.readInt16LE(Math.round(1.2 * 24_000) * 2)).toBe(1200);
    // Samples at 1600ms (after flush at 1400ms) should be 0
    expect(rendered.readInt16LE(Math.round(1.6 * 24_000) * 2)).toBe(0);
  });
});

describe("ContinuousAcousticMixer & SNR calibration", () => {
  it("preserves the same ramp, primary and overlay samples in five small chunks", () => {
    const setup = () => {
      const mixer = new ContinuousAcousticMixer(Int16Array.of(810, -1720, 1250), 25);
      mixer.startAmbientRamp(0, 80);
      mixer.startPrimaryTrack("voice", new Int16Array(2150).fill(1700));
      mixer.startOverlayTrack("other", "bystander", new Int16Array(910).fill(-800), 5);
      return mixer;
    };
    const small = setup();
    const chunks = Array.from({ length: 5 }, () => small.nextChunk(20).pcm16);
    expect(Buffer.concat(chunks).equals(setup().nextChunk100ms().pcm16)).toBe(true);
    expect(small.getTimelineMs()).toBe(100);
  });

  it("smoothly ramps ambient noise from quiet (+25dB) to loud (0dB) without clipping", () => {
    const manifest = loadFixtureManifest(path.join(ROOT, "fixtures", "manifest.json"));
    const windEntry = manifest.assets["ambient_car_window_buffeting"];
    expect(windEntry).toBeDefined();
    const windSamples = loadWavPcm16Samples(path.join(ROOT, windEntry!.wavPath));
    const mixer = new ContinuousAcousticMixer(windSamples, 25);

    const rmsOf = (b: Buffer) => {
      let s = 0;
      const n = b.length / 2;
      for (let i = 0; i < n; i++) {
        const v = b.readInt16LE(i * 2);
        s += v * v;
      }
      return Math.sqrt(s / n);
    };

    // Generate 1s at +25dB (closed car window quiet start)
    const quietChunks: Buffer[] = [];
    for (let i = 0; i < 10; i++) quietChunks.push(mixer.nextChunk100ms().pcm16);
    const quietRms = rmsOf(Buffer.concat(quietChunks));

    // Smooth 2s ramp down to 0 dB (window wide open Helmholtz buffeting)
    mixer.startAmbientRamp(0, 2000);
    for (let i = 0; i < 20; i++) mixer.nextChunk100ms();
    const loudChunks: Buffer[] = [];
    for (let i = 0; i < 10; i++) loudChunks.push(mixer.nextChunk100ms().pcm16);
    const loudRms = rmsOf(Buffer.concat(loudChunks));

    // +25 dB -> 0 dB is ~17.8x amplitude (~25 dB)
    expect(loudRms).toBeGreaterThan(quietRms * 10);
    expect(loudRms).toBeGreaterThan(2200);
    expect(loudRms).toBeLessThan(6500);
  });

  it("ignores continuous ambient noise outside primary speech intervals in overlap QA", () => {
    const totalSamples = 24_000 * 5; // 5s
    const left = Buffer.alloc(totalSamples * 2);
    const right = Buffer.alloc(totalSamples * 2);
    // Continuous loud ambient noise on right channel throughout 0..5s
    for (let i = 0; i < totalSamples; i++) right.writeInt16LE(4000, i * 2);
    // Agent speaks 2.0s..4.5s (no primary user speech during this window)
    for (let i = 24_000 * 2; i < 24_000 * 4.5; i++) left.writeInt16LE(2000, i * 2);

    const qaClean = runStereoOverlapQa(left, right, [{ startMs: 0, endMs: 1500 }], []);
    expect(qaClean.passed).toBe(true);
    expect(qaClean.unexpectedOverlapCount).toBe(0);

    // Now simulate genuine talk-over: primary speech 2.5s..4.0s overlaps Agent speaking 2.0s..4.5s
    const qaOverlap = runStereoOverlapQa(left, right, [{ startMs: 2500, endMs: 4000 }], []);
    expect(qaOverlap.passed).toBe(false);
    expect(qaOverlap.maxUnexpectedOverlapMs).toBeGreaterThanOrEqual(1250);
  });

  it("passes primary speech bit-for-bit with zero noise energy in S0_clean_baseline mode", () => {
    const manifest = loadFixtureManifest(path.join(ROOT, "fixtures", "manifest.json"));
    const primaryEntry = manifest.assets["primary_S1_exhibition_human_15db_t1"];
    expect(primaryEntry).toBeDefined();
    const primarySamples = loadWavPcm16Samples(path.join(ROOT, primaryEntry!.wavPath));

    const mixer = new ContinuousAcousticMixer(new Int16Array(0), 99);
    mixer.startPrimaryTrack("primary_S1_exhibition_human_15db_t1", primarySamples);
    const chunk = mixer.nextChunk100ms();
    expect(chunk.primaryActive).toBe(true);
    expect(chunk.noiseEnergySumSq).toBe(0);
    expect(chunk.primaryEnergySumSq).toBeGreaterThan(0);
    // First 2400 samples must match primarySamples bit-for-bit
    for (let i = 0; i < 2400; i++) {
      expect(chunk.pcm16.readInt16LE(i * 2)).toBe(primarySamples[i]);
    }
  });
});

describe("6-Category Pricing & USD/min math", () => {
  it("uses Mini input and Azure Standard synthesis rates without repricing historical Pro audio", () => {
    const usage = { ...emptyUsage(), audioInput: 1000, audioOutput: 2000 };
    const mini = computeCostBreakdown("gpt-realtime-2.1-mini", usage, 60000);
    expect(mini.totalUsd).toBeCloseTo(0.063, 8);
    const pro = "gpt-realtime-2.1";
    expect(computeCostBreakdown(pro, usage, 60000).totalUsd).toBeCloseTo(0.16, 8);
    expect(computeCostBreakdown(pro, usage, 60000, s2sRateCard(pro)).totalUsd).toBeCloseTo(0.094, 8);
  });

  it("computes disjoint 6-category usage and USD/min accurately", () => {
    const usage = emptyUsage();
    accumulateUsageFromRaw(usage, {
      input_tokens: 1500,
      output_tokens: 600,
      input_token_details: {
        text_tokens: 500,
        audio_tokens: 1000,
        cached_tokens_details: { text_tokens: 200, audio_tokens: 300 },
      },
      output_token_details: {
        text_tokens: 100,
        audio_tokens: 500,
      },
    });
    expect(usage.textInput).toBe(300);
    expect(usage.cachedTextInput).toBe(200);
    expect(usage.audioInput).toBe(700);
    expect(usage.cachedAudioInput).toBe(300);
    expect(usage.textOutput).toBe(100);
    expect(usage.audioOutput).toBe(500);

    // 60 seconds = 1.0 min
    const cost = computeCostBreakdown("gpt-realtime", usage, 60_000);
    const expected =
      (300 * 4.0 + 200 * 0.4 + 700 * 32.0 + 300 * 0.4 + 100 * 16.0 + 500 * 64.0) / 1_000_000;
    expect(cost.totalUsd).toBeCloseTo(expected, 9);
    expect(cost.usdPerMin).toBeCloseTo(expected, 9);
  });
});

describe("Evaluator: Chinese numeral canonicalization, CER, bystander leak, tool checks", () => {
  it("normalizes Chinese spoken numbers symmetrically for CER and keyword recall", () => {
    expect(normalizeChineseForEval("二十三度，五百公里！")).toBe("23度500公里");
    expect(normalizeChineseForEval("13800138000")).toBe("13800138000");
    expect(
      computeNormalizedCer(
        "帮我把空调调到二十三度，再查一下上海浦东机场的天气。",
        "帮我把空调调到23度再查一下上海浦东机场的天气",
      ),
    ).toBe(0);

    const kw = computeKeywordRecall(["张伟", "周三", "3点", "展台"], "好的请预约张伟周三下午三点看展台");
    expect(kw.recall).toBe(1);
  });

  it("detects bystander keywords leaking into user ASR transcript while ignoring words in user referenceText", () => {
    const leaks = detectBystanderLeaks(
      "帮我查一下微软展台，顺便拿免费咖啡券和抽奖",
      ["展台", "咖啡券", "抽奖", "矿泉水"],
      "你好，我在B2馆，帮我查一下微软展台在哪里？",
    );
    expect(leaks).toEqual(["咖啡券", "抽奖"]);

    // Spurious transcripts (no referenceText) still flag shared keywords
    const spuriousLeaks = detectBystanderLeaks("展台这边免费抽奖", ["展台", "抽奖"]);
    expect(spuriousLeaks).toEqual(["展台", "抽奖"]);
  });

  it("clamps overlay false-trigger audit windows strictly before the next primary user turn starts", () => {
    const turns = [
      { turnIndex: 1, userAudioStartOffsetMs: 1200 },
      { turnIndex: 2, userAudioStartOffsetMs: 22_300 },
    ] as TurnResult[];

    const overlays: OverlayExecutionRecord[] = [
      {
        overlayId: "S5_t2_idle_steady_noise",
        turnIndex: 2,
        kind: "pure_noise_hold",
        timing: "before_turn_idle",
        expectation: "idle_false_trigger",
        targetSnrDb: 0,
        actualStartMs: 19_100,
        actualEndMs: 22_300,
        wasAgentSpeaking: false,
        triggeredFalseEvent: false,
        evidence: "",
      },
      {
        overlayId: "S10_t1_pb_transient",
        turnIndex: 1,
        kind: "nonhuman_transient",
        timing: "during_ai_playback",
        expectation: "playback_false_bargein",
        targetSnrDb: 0,
        actualStartMs: 20_000,
        actualEndMs: 22_000,
        wasAgentSpeaking: true,
        triggeredFalseEvent: false,
        evidence: "",
      },
    ];

    // Turn 2's legitimate speech_started at 22,900ms (inside raw +900ms tail) must NOT blame either overlay
    auditOverlaysAgainstEvents(overlays, turns, [22_900], [], []);
    expect(overlays[0]!.triggeredFalseEvent).toBe(false);
    expect(overlays[1]!.triggeredFalseEvent).toBe(false);

    // Genuine false trigger INSIDE the idle window (21,500ms < 22,300ms) MUST still be flagged
    auditOverlaysAgainstEvents(overlays, turns, [21_500, 22_900], [], []);
    expect(overlays[0]!.triggeredFalseEvent).toBe(true);
    expect(overlays[1]!.triggeredFalseEvent).toBe(true);
  });

  it("evaluates tool name, substring alternatives, and numeric slot expectations", () => {
    const res = evaluateToolChecks(
      [
        {
          name: "set_ac_temperature",
          requiredArgNumbers: { temperature_c: 23 },
          requiredArgsSubstrings: { zone: ["driver", "主驾"] },
        },
      ],
      [
        {
          name: "set_ac_temperature",
          argumentsJson: JSON.stringify({ temperature_c: 23, zone: "driver" }),
        },
      ],
    );
    expect(res.passed).toBe(1);
    expect(res.total).toBe(1);
  });
});

describe("Config Echo Verification & Unscripted Prompt Discipline", () => {
  it("derives a separate profile and fails closed on voice, model or preprocessing substitution", () => {
    const configs: VoiceLiveConfigDef[] = JSON.parse(fs.readFileSync(path.join(ROOT, "cases", "configs.json"), "utf8"));
    const original = structuredClone(configs);
    const model = "gpt-realtime-2.1";
    const config = s2sConfig(configs, model, 220, { fast: true });
    expect(configs).toEqual(original);
    const voice = { name: DEFAULT_AGENT_VOICE, type: "azure-standard" };
    const auto = { create_response: true, interrupt_response: true };
    const echo = { ...config.sessionPatch, turn_detection: { ...config.sessionPatch.turn_detection, ...auto },
      input_audio_format: "pcm16", input_audio_sampling_rate: 24000,
      output_audio_format: "pcm16", model, voice };
    const check = (patch: object) => verifyEchoChecks({ ...echo, ...patch }, config.requiredEchoChecks).passed;
    expect(check({})).toBe(true);
    expect(check({ voice: { ...voice, type: "azure-realtime-native" } })).toBe(false);
    expect(check({ voice: { ...voice, name: "other" } })).toBe(false);
    expect(check({ model: "gpt-realtime-mini" })).toBe(false);
    expect(check({ input_audio_noise_reduction: null })).toBe(false);
    expect(check({ input_audio_transcription: { model: "azure-speech-streaming" } })).toBe(false);
    expect(check({ turn_detection: { ...echo.turn_detection, silence_duration_ms: 500 } })).toBe(false);
    expect(() => s2sConfig(configs, model, 0)).toThrow("silence");
    expect(() => s2sConfig(configs, model, 130, { noEou: true })).toThrow("--fast");
    expect(() => s2sConfig(configs, model, 130, { fast: true, interim: true })).toThrow("gpt-4.1-mini");
    const interim = s2sConfig(configs, "gpt-4.1-mini", 130, { fast: true, interim: true });
    const interimEcho = { ...echo, ...interim.sessionPatch, model: "gpt-4.1-mini",
      turn_detection: { ...auto, ...interim.sessionPatch.turn_detection } };
    expect(verifyEchoChecks(interimEcho, interim.requiredEchoChecks).passed).toBe(true);
    expect(verifyEchoChecks({ ...interimEcho, interim_response: null }, interim.requiredEchoChecks).passed).toBe(false);
    const brief = s2sConfig(configs, model, 100, { fast: true, brief: true, noEou: true });
    const shortEcho = { ...echo, ...brief.sessionPatch, turn_detection: { ...brief.sessionPatch.turn_detection, ...auto } };
    expect(verifyEchoChecks(shortEcho, brief.requiredEchoChecks).passed).toBe(true);
    expect(verifyEchoChecks({ ...shortEcho, voice }, brief.requiredEchoChecks).passed).toBe(false);
    expect(verifyEchoChecks({ ...shortEcho, turn_detection: { ...echo.turn_detection, silence_duration_ms: 100 } },
      brief.requiredEchoChecks).passed).toBe(false);
  });

  it("fails verifyEchoChecks when server drops nested PNS/VAD/EOU fields", () => {
    const configs = JSON.parse(
      fs.readFileSync(path.join(ROOT, "cases", "configs.json"), "utf-8"),
    ) as VoiceLiveConfigDef[];
    const c5 = configs.find((c) => c.id === "C5_recommended")!;

    const droppedEcho = {
      input_audio_noise_reduction: { type: "azure_personal_noise_suppression" }, // missing detection_input!
      turn_detection: { type: "azure_semantic_vad" }, // missing speech_start_detection & end_of_utterance_detection!
    };
    const bad = verifyEchoChecks(droppedEcho, c5.requiredEchoChecks);
    expect(bad.passed).toBe(false);
    expect(bad.failures.length).toBeGreaterThanOrEqual(4);

    const fullEcho = {
      input_audio_noise_reduction: {
        type: "azure_personal_noise_suppression",
        detection_input: "mas_dns",
      },
      input_audio_transcription: { model: "azure-speech-streaming" },
      turn_detection: {
        type: "azure_semantic_vad",
        threshold: 0.5,
        prefix_padding_ms: 300,
        silence_duration_ms: 500,
        speech_start_detection: {
          while_assistant_speaking: {
            num_words: 1,
            turn_taking_classifier: { threshold: 0.5 },
          },
          while_assistant_not_speaking: { num_words: 0 },
        },
        end_of_utterance_detection: { model: "microsoft-decision-1.1" },
      },
    };
    const ok = verifyEchoChecks(fullEcho, c5.requiredEchoChecks);
    expect(ok.passed).toBe(true);
  });

  it("ensures persona prompts do not leak scenario test-case literals", () => {
    const scenarios = JSON.parse(
      fs.readFileSync(path.join(ROOT, "cases", "scenarios.json"), "utf-8"),
    ) as ScenarioDef[];
    expect(scenarios.length).toBe(11);
    const s0 = scenarios.find((s) => s.id === "S0_clean_baseline");
    expect(s0).toBeDefined();
    expect(s0!.ambientBedAssetId).toBe("none");
    expect(s0!.initialAmbientSnrDb).toBe(99);
    expect(s0!.personaId).toBe("cabin_assistant");
    expect(s0!.turns.length).toBe(4);
    const s0ToolNames = new Set(s0!.turns.flatMap((t) => (t.expectedTools ?? []).map((e) => e.name)));
    // Verify S0 covers both vehicle control commands and Q&A/query tools
    expect(s0ToolNames.has("set_ac_temperature")).toBe(true);
    expect(s0ToolNames.has("control_window")).toBe(true);
    expect(s0ToolNames.has("play_music")).toBe(true);
    expect(s0ToolNames.has("get_vehicle_status")).toBe(true);
    expect(s0ToolNames.has("get_weather_forecast")).toBe(true);
    expect(s0ToolNames.has("query_vehicle_guide")).toBe(true);
    expect(s0ToolNames.has("search_poi")).toBe(true);

    // Specific test-case literals that must NEVER appear in unscripted agent prompts
    const forbiddenLiterals = [
      "13800138000",
      "13900139000",
      "陆家嘴国金中心",
      "东方明珠",
      "虹桥火车站",
      "免费咖啡券",
      "帆布包",
      "苏州",
      "快充站",
      "轻音乐",
      "二十二度",
      "百分之三十",
    ];
    for (const [persona, prompt] of Object.entries(PERSONA_PROMPTS)) {
      expect(prompt).toContain("【身份与背景】");
      expect(prompt).toContain("【可用工具】");
      expect(prompt).toContain("【对话准则】");
      for (const lit of forbiddenLiterals) {
        expect(prompt, `Prompt for ${persona} leaked literal "${lit}"`).not.toContain(lit);
      }
    }

    // Sanity check deterministic mock tool execution (control + Q&A query tools)
    const res = executeDeterministicMockTool("set_ac_temperature", JSON.stringify({ temperature_c: 22, zone: "driver" }));
    expect(res.result.ok).toBe(true);
    expect(res.result.temperature_c).toBe(22);

    const weather = executeDeterministicMockTool("get_weather_forecast", JSON.stringify({ city: "苏州", timeframe: "今天" }));
    expect(weather.result.ok).toBe(true);
    expect(weather.result.city).toBe("苏州");

    const guide = executeDeterministicMockTool("query_vehicle_guide", JSON.stringify({ topic: "高速低电量省电" }));
    expect(guide.result.ok).toBe(true);
    expect(Array.isArray(guide.result.recommendations)).toBe(true);

    const charger = executeDeterministicMockTool("search_poi", JSON.stringify({ query: "快充站", radius_km: 5 }));
    expect(charger.result.ok).toBe(true);
    expect((charger.result.results as Array<{ max_power_kw?: number }>)[0]?.max_power_kw).toBeGreaterThan(100);
  });
});
