import type { AudioFixtureEntry, FixtureManifest, ScenarioDef, VoiceLiveConfigDef } from "./types.js";
import { DEFAULT_AGENT_VOICE } from "./voicelive-runner.js";

export const ZH_MODEL = "gpt-realtime-2.1";
export const ZH_API = "2026-07-15";
export const ASIDE_CASE = "S11_cabin_aside";

export function zhConfigs(configs: VoiceLiveConfigDef[]): VoiceLiveConfigDef[] {
  const base = configs.find((c) => c.id === "C5_recommended");
  if (!base) throw new Error("Missing C5_recommended");
  return (["control", "multi", "idle"] as const).map((arm) => {
    const config = structuredClone(base);
    config.id = `C5_zh_${arm}`;
    config.label = config.shortLabel = config.description = `C5 ZH ${arm}`;
    config.isRecommended = false;
    const vad = config.sessionPatch.turn_detection;
    const check = config.requiredEchoChecks.find((c) => c.path === "turn_detection.type");
    if (!check) throw new Error("Missing C5 VAD check");
    if (arm !== "control") check.expected = vad.type = "azure_semantic_vad_multilingual";
    if (arm === "idle") {
      const start = vad.speech_start_detection;
      if (!start || typeof start !== "object" || !("while_assistant_not_speaking" in start)) {
        throw new Error("Missing C5 idle speech detection");
      }
      const idle = start.while_assistant_not_speaking;
      if (!idle || typeof idle !== "object") throw new Error("Invalid C5 idle speech detection");
      start.while_assistant_not_speaking = { ...idle, turn_taking_classifier: { threshold: 0.5 } };
    }
    const classifier = "turn_detection.speech_start_detection.while_assistant_not_speaking.turn_taking_classifier";
    config.requiredEchoChecks.push(
      arm === "idle" ? { path: `${classifier}.threshold`, expected: 0.5 } : { path: classifier, expected: null },
      { path: "turn_detection.threshold", expected: 0.5 },
      { path: "turn_detection.prefix_padding_ms", expected: 300 },
      { path: "turn_detection.silence_duration_ms", expected: 500 },
      { path: "input_audio_transcription.language", expected: "zh-CN" },
      { path: "voice.type", expected: "azure-standard" },
      { path: "voice.name", expected: DEFAULT_AGENT_VOICE },
      { path: "model", expected: ZH_MODEL },
    );
    return config;
  });
}

const asideText = "小李，你看一下咱们后排座位上那个蓝色的背包，是不是你的呀？";
const asides: AudioFixtureEntry[] = [
  {
    assetId: "aside_driver", wavPath: "fixtures/assets/aside_driver.wav", kind: "aside",
    voice: "zh-CN-YunxiNeural", text: asideText, sampleRate: 24000,
    durationMs: 4730, activeRms: 3800, fullRms: 2785.1, peakAbs: 24715,
  },
  {
    assetId: "aside_passenger", wavPath: "fixtures/assets/aside_passenger.wav", kind: "aside",
    voice: "zh-CN-XiaoxiaoNeural", text: asideText, sampleRate: 24000,
    durationMs: 5080, activeRms: 3800, fullRms: 3163.6, peakAbs: 18471,
  },
];

export function zhScenarios(all: ScenarioDef[], manifest: FixtureManifest): ScenarioDef[] {
  const scenarios = structuredClone(all.filter((s) => /^S(0|[1-4]|9|10)_/.test(s.id)));
  const clean = scenarios.find((s) => s.id === "S0_clean_baseline");
  if (!clean || scenarios.length !== 7 || clean.primaryVoice !== asides[0]?.voice) {
    throw new Error("Unexpected Chinese study scenarios or primary speaker");
  }
  const aside = structuredClone(clean);
  aside.id = ASIDE_CASE;
  aside.name = "车内同句侧聊";
  aside.description = "主驾和乘客分别向同伴说同一句话，之后主驾正常发出指令。";
  aside.hasHumanInterference = true;
  aside.turns = aside.turns.slice(0, 3);
  for (const turn of aside.turns) {
    turn.primaryAssetId = `primary_${clean.id}_t${turn.turnIndex}`;
    const asset = asides[turn.turnIndex - 2];
    if (!asset) continue;
    manifest.assets[asset.assetId] = asset;
    turn.preTurnIdleEvent = {
      id: asset.assetId, assetId: asset.assetId, kind: "aside", text: asset.text,
      windowDurationMs: 0, offsetIntoWindowMs: 600, snrDb: 0,
    };
  }
  scenarios.push(aside);
  for (const scenario of scenarios) {
    for (const turn of scenario.turns) {
      const idle = turn.preTurnIdleEvent;
      if (!idle?.assetId) continue;
      const asset = manifest.assets[idle.assetId];
      if (!asset) throw new Error(`Missing idle fixture: ${idle.assetId}`);
      // Allow a delayed commit/reply before presenting the next real command.
      idle.windowDurationMs = idle.offsetIntoWindowMs + asset.durationMs + 4000;
    }
  }
  return scenarios;
}
