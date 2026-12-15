import type { CostBreakdown, ModelRateCard, UsageAccumulator } from "./types.js";

/** Voice Live S2S input + Azure Speech Standard output. Leave legacy matrix estimates unchanged. */
export function s2sRateCard(model: string): ModelRateCard {
  if (model === "microsoft-realtime-flash-1") {
    return {
      model, textInputPer1M: 0.11, cachedTextInputPer1M: 0.04,
      audioInputPer1M: 4, cachedAudioInputPer1M: 0.04,
      textOutputPer1M: 0.44, audioOutputPer1M: 25,
    };
  }
  const pro = model === "gpt-realtime-2.1" || model === "gpt-realtime-1.5";
  if (!pro && model !== "gpt-realtime-2.1-mini" && model !== "gpt-realtime-mini" && model !== "gpt-4.1-mini") {
    throw new Error(`No S2S benchmark rate card for ${model}`);
  }
  return {
    model,
    textInputPer1M: pro ? 4 : 0.66,
    cachedTextInputPer1M: pro ? 0.4 : 0.10,
    audioInputPer1M: pro ? 32 : model === "gpt-4.1-mini" ? 15 : 11,
    cachedAudioInputPer1M: pro ? 0.4 : 0.33,
    textOutputPer1M: model === "gpt-realtime-2.1" ? 24 : pro ? 16 : 2.64,
    audioOutputPer1M: pro ? 31 : 26,
  };
}

/**
 * Public Azure Voice Live / Realtime API list-price rate cards (USD per 1M tokens).
 * Reference baseline aligned with Azure Foundry Voice Live pricing documentation.
 */
export const MODEL_RATE_CARDS: Record<string, ModelRateCard> = {
  "gpt-realtime-2.1": {
    model: "gpt-realtime-2.1",
    textInputPer1M: 4.0,
    cachedTextInputPer1M: 0.4,
    audioInputPer1M: 32.0,
    cachedAudioInputPer1M: 0.4,
    textOutputPer1M: 16.0,
    audioOutputPer1M: 64.0,
  },
  "gpt-realtime": {
    model: "gpt-realtime",
    textInputPer1M: 4.0,
    cachedTextInputPer1M: 0.4,
    audioInputPer1M: 32.0,
    cachedAudioInputPer1M: 0.4,
    textOutputPer1M: 16.0,
    audioOutputPer1M: 64.0,
  },
  "gpt-realtime-1.5": {
    model: "gpt-realtime-1.5",
    textInputPer1M: 4.0,
    cachedTextInputPer1M: 0.4,
    audioInputPer1M: 32.0,
    cachedAudioInputPer1M: 0.4,
    textOutputPer1M: 16.0,
    audioOutputPer1M: 64.0,
  },
  "gpt-realtime-mini": {
    model: "gpt-realtime-mini",
    textInputPer1M: 0.6,
    cachedTextInputPer1M: 0.06,
    audioInputPer1M: 10.0,
    cachedAudioInputPer1M: 0.3,
    textOutputPer1M: 2.4,
    audioOutputPer1M: 20.0,
  },
  "gpt-4o-realtime-preview": {
    model: "gpt-4o-realtime-preview",
    textInputPer1M: 5.0,
    cachedTextInputPer1M: 2.5,
    audioInputPer1M: 40.0,
    cachedAudioInputPer1M: 2.5,
    textOutputPer1M: 20.0,
    audioOutputPer1M: 80.0,
  },
  "gpt-4.1": {
    model: "gpt-4.1",
    textInputPer1M: 2.0,
    cachedTextInputPer1M: 0.5,
    audioInputPer1M: 2.0,
    cachedAudioInputPer1M: 0.5,
    textOutputPer1M: 8.0,
    audioOutputPer1M: 8.0,
  },
};

export function resolveRateCard(model: string): ModelRateCard {
  const lower = model.toLowerCase();
  if (lower.startsWith("gpt-realtime-2.1-mini")) return s2sRateCard("gpt-realtime-2.1-mini");
  const exact = MODEL_RATE_CARDS[lower];
  if (exact) return exact;
  for (const [key, card] of Object.entries(MODEL_RATE_CARDS)) {
    if (lower.startsWith(key)) return card;
  }
  const fallback = MODEL_RATE_CARDS["gpt-realtime"]!;
  return { ...fallback, model };
}

export function emptyUsage(): UsageAccumulator {
  return {
    textInput: 0,
    cachedTextInput: 0,
    audioInput: 0,
    cachedAudioInput: 0,
    textOutput: 0,
    audioOutput: 0,
    responsesWithUsage: 0,
  };
}

/**
 * Extracts disjoint 6-category token counts from a raw Voice Live `response.done` usage object.
 * Supports both snake_case (raw WebSocket) and camelCase (SDK) shapes.
 */
export function accumulateUsageFromRaw(acc: UsageAccumulator, rawUsage: Record<string, unknown> | undefined | null): void {
  if (!rawUsage || typeof rawUsage !== "object") return;
  const inDetails = (rawUsage.input_token_details ?? rawUsage.inputTokenDetails ?? {}) as Record<string, unknown>;
  const cachedDetails = (inDetails.cached_tokens_details ?? inDetails.cachedTokensDetails ?? {}) as Record<string, unknown>;
  const outDetails = (rawUsage.output_token_details ?? rawUsage.outputTokenDetails ?? {}) as Record<string, unknown>;

  const totalTextIn = Number(inDetails.text_tokens ?? inDetails.textTokens ?? 0) || 0;
  const cachedTextIn = Number(cachedDetails.text_tokens ?? cachedDetails.textTokens ?? 0) || 0;
  const totalAudioIn = Number(inDetails.audio_tokens ?? inDetails.audioTokens ?? 0) || 0;
  const cachedAudioIn = Number(cachedDetails.audio_tokens ?? cachedDetails.audioTokens ?? 0) || 0;
  const textOut = Number(outDetails.text_tokens ?? outDetails.textTokens ?? 0) || 0;
  const audioOut = Number(outDetails.audio_tokens ?? outDetails.audioTokens ?? 0) || 0;

  // Fallback if only top-level input_tokens/output_tokens exist
  const hasDetails =
    totalTextIn + cachedTextIn + totalAudioIn + cachedAudioIn + textOut + audioOut > 0;
  if (!hasDetails) {
    const fallbackIn = Number(rawUsage.input_tokens ?? rawUsage.inputTokens ?? 0) || 0;
    const fallbackOut = Number(rawUsage.output_tokens ?? rawUsage.outputTokens ?? 0) || 0;
    if (fallbackIn === 0 && fallbackOut === 0) return;
    acc.textInput += fallbackIn;
    acc.textOutput += fallbackOut;
    acc.responsesWithUsage += 1;
    return;
  }

  acc.textInput += Math.max(0, totalTextIn - cachedTextIn);
  acc.cachedTextInput += cachedTextIn;
  acc.audioInput += Math.max(0, totalAudioIn - cachedAudioIn);
  acc.cachedAudioInput += cachedAudioIn;
  acc.textOutput += textOut;
  acc.audioOutput += audioOut;
  acc.responsesWithUsage += 1;
}

export function computeCostBreakdown(
  model: string,
  usage: UsageAccumulator,
  durationMs: number,
  rate = resolveRateCard(model),
): CostBreakdown {
  const textInputUsd = (usage.textInput / 1_000_000) * rate.textInputPer1M;
  const cachedTextInputUsd = (usage.cachedTextInput / 1_000_000) * rate.cachedTextInputPer1M;
  const audioInputUsd = (usage.audioInput / 1_000_000) * rate.audioInputPer1M;
  const cachedAudioInputUsd = (usage.cachedAudioInput / 1_000_000) * rate.cachedAudioInputPer1M;
  const textOutputUsd = (usage.textOutput / 1_000_000) * rate.textOutputPer1M;
  const audioOutputUsd = (usage.audioOutput / 1_000_000) * rate.audioOutputPer1M;

  const totalUsd =
    textInputUsd +
    cachedTextInputUsd +
    audioInputUsd +
    cachedAudioInputUsd +
    textOutputUsd +
    audioOutputUsd;

  const minutes = durationMs > 0 ? durationMs / 60_000 : 0;
  const usdPerMin = minutes > 0 ? totalUsd / minutes : 0;

  return {
    model: rate.model,
    textInputUsd,
    cachedTextInputUsd,
    audioInputUsd,
    cachedAudioInputUsd,
    textOutputUsd,
    audioOutputUsd,
    totalUsd,
    durationMs,
    usdPerMin,
  };
}
