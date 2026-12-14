import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  ContinuousAcousticMixer,
  SimulatedPlaybackQueue,
  loadFixtureManifest,
  loadWavPcm16Samples,
  runStereoOverlapQa,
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
import { accumulateUsageFromRaw, computeCostBreakdown, emptyUsage } from "../src/pricing.js";
import type {
  OverlayExecutionRecord,
  ScenarioDef,
  TurnResult,
  VoiceLiveConfigDef,
} from "../src/types.js";
import { verifyEchoChecks } from "../src/voicelive-runner.js";

const ROOT = path.resolve(import.meta.dirname, "..");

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
