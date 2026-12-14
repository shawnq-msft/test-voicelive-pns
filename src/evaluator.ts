import type {
  EvaluationSummary,
  ExpectedToolCheck,
  OverlayExecutionRecord,
  OverlapQaResult,
  RunResult,
  ScenarioDef,
  TurnResult,
} from "./types.js";

const CN_DIGIT_MAP: Record<string, number> = {
  零: 0,
  〇: 0,
  一: 1,
  幺: 1,
  二: 2,
  两: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
};

function parseChineseCompoundNumber(raw: string): string {
  // Pure digit sequence (e.g. phone number 幺三八零零幺三八零零零)
  if (!/[十百千]/.test(raw)) {
    return [...raw].map((ch) => (ch in CN_DIGIT_MAP ? String(CN_DIGIT_MAP[ch]) : ch)).join("");
  }
  let total = 0;
  let current = 0;
  for (const ch of raw) {
    const digit = CN_DIGIT_MAP[ch];
    if (digit !== undefined) {
      current = digit;
    } else if (ch === "十") {
      total += (current === 0 ? 1 : current) * 10;
      current = 0;
    } else if (ch === "百") {
      total += (current === 0 ? 1 : current) * 100;
      current = 0;
    } else if (ch === "千") {
      total += (current === 0 ? 1 : current) * 1000;
      current = 0;
    }
  }
  total += current;
  return String(total);
}

/**
 * Symmetric canonical Chinese text normalizer for fair ASR CER & keyword evaluation.
 * - Removes whitespace and punctuation (keeps % for percentages)
 * - Normalizes "百分之三十" / "30%" -> "30%"
 * - Normalizes Chinese numerals & telecom "幺" -> Arabic digits
 */
export function normalizeChineseForEval(input: string): string {
  if (!input) return "";
  let s = input.toLowerCase().trim();
  // Convert 百分之<num> -> <num>%
  s = s.replace(/百分之([零〇一幺二两三四五六七八九十百千0-9]+)/g, (_m, num: string) => {
    const converted = /[0-9]/.test(num) ? num : parseChineseCompoundNumber(num);
    return `${converted}%`;
  });
  // Convert remaining Chinese numeral runs -> Arabic digits
  s = s.replace(/[零〇一幺二两三四五六七八九十百千]+/g, (match) => {
    // Keep standalone single-char common non-numeric idioms intact if needed?
    // Symmetric normalization on BOTH ref and hyp ensures idioms match identically either way.
    return parseChineseCompoundNumber(match);
  });
  // Strip all punctuation/symbols/whitespace except %
  s = s.replace(/[^\p{L}\p{N}%]+/gu, "");
  return s;
}

/** Standard Levenshtein edit distance on Unicode characters. */
export function levenshteinDistance(a: string, b: string): number {
  const arrA = [...a];
  const arrB = [...b];
  const m = arrA.length;
  const n = arrB.length;
  if (m === 0) return n;
  if (n === 0) return m;

  let prev = new Int32Array(n + 1);
  let curr = new Int32Array(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;

  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    for (let j = 1; j <= n; j++) {
      const cost = arrA[i - 1] === arrB[j - 1] ? 0 : 1;
      curr[j] = Math.min((prev[j] ?? 0) + 1, (curr[j - 1] ?? 0) + 1, (prev[j - 1] ?? 0) + cost);
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }
  return prev[n] ?? 0;
}

export function computeNormalizedCer(reference: string, hypothesis: string): number {
  const ref = normalizeChineseForEval(reference);
  const hyp = normalizeChineseForEval(hypothesis);
  if (ref.length === 0) return hyp.length === 0 ? 0 : 1;
  return levenshteinDistance(ref, hyp) / ref.length;
}

export function computeKeywordRecall(
  expectedKeywords: string[],
  transcript: string,
): { recall: number; matched: string[]; missed: string[] } {
  if (expectedKeywords.length === 0) {
    return { recall: 1, matched: [], missed: [] };
  }
  const normHyp = normalizeChineseForEval(transcript);
  const matched: string[] = [];
  const missed: string[] = [];
  for (const kw of expectedKeywords) {
    const normKw = normalizeChineseForEval(kw);
    if (normKw.length > 0 && normHyp.includes(normKw)) {
      matched.push(kw);
    } else {
      missed.push(kw);
    }
  }
  return {
    recall: matched.length / expectedKeywords.length,
    matched,
    missed,
  };
}

export function detectBystanderLeaks(
  transcript: string,
  allLeakKeywords: string[],
  referenceText?: string,
): string[] {
  if (!transcript || allLeakKeywords.length === 0) return [];
  const normHyp = normalizeChineseForEval(transcript);
  const normRef = referenceText ? normalizeChineseForEval(referenceText) : "";
  const leaked: string[] = [];
  for (const kw of allLeakKeywords) {
    const normKw = normalizeChineseForEval(kw);
    if (normKw.length >= 2 && normHyp.includes(normKw)) {
      if (normRef && normRef.includes(normKw)) {
        continue;
      }
      leaked.push(kw);
    }
  }
  return Array.from(new Set(leaked));
}

/**
 * Audit every scheduled overlay against recorded server events.
 * Windows are clamped strictly before the next primary user speech start so
 * legitimate user turn onset is never misattributed to a preceding idle/playback overlay.
 */
export function auditOverlaysAgainstEvents(
  overlayRecords: OverlayExecutionRecord[],
  turns: TurnResult[],
  speechStartedTimes: number[],
  responseCreatedTimes: number[],
  responseCancelledTimes: number[],
): void {
  for (const ov of overlayRecords) {
    if (ov.expectation === "idle_false_trigger") {
      const winStart = ov.actualStartMs;
      const tr = turns.find((x) => x.turnIndex === ov.turnIndex);
      const rawEnd = ov.actualEndMs + 900;
      const winEnd =
        tr && tr.userAudioStartOffsetMs > winStart
          ? Math.min(rawEnd, tr.userAudioStartOffsetMs - 1)
          : rawEnd;
      const ss = speechStartedTimes.filter((t) => t >= winStart && t <= winEnd);
      const rc = responseCreatedTimes.filter((t) => t >= winStart && t <= winEnd);
      ov.triggeredFalseEvent = ss.length > 0 || rc.length > 0;
      ov.evidence = ov.triggeredFalseEvent
        ? `speech_started@${ss.join(",")} response.created@${rc.join(",")}`
        : "clean (no speech_started or response.created)";
    } else if (ov.expectation === "playback_false_bargein") {
      const winStart = ov.actualStartMs;
      const nextTr = turns.find((x) => x.turnIndex === ov.turnIndex + 1);
      const rawEnd = ov.actualEndMs + 500;
      const winEnd =
        nextTr && nextTr.userAudioStartOffsetMs > winStart
          ? Math.min(rawEnd, nextTr.userAudioStartOffsetMs - 1)
          : rawEnd;
      const ss = speechStartedTimes.filter((t) => t >= winStart && t <= winEnd);
      const cancels = responseCancelledTimes.filter((t) => t >= winStart && t <= winEnd);
      ov.triggeredFalseEvent = ov.wasAgentSpeaking && (ss.length > 0 || cancels.length > 0);
      if (!ov.wasAgentSpeaking) {
        ov.evidence = "agent_already_finished_before_overlay";
      } else if (ov.triggeredFalseEvent) {
        ov.evidence = `FALSE_BARGEIN speech_started@${ss.join(",")} cancelled@${cancels.join(",")}`;
      } else {
        ov.evidence = "clean (agent playback uninterrupted)";
      }
    } else {
      ov.evidence = "during_primary_speech (evaluated via CER & bystander leak)";
    }
  }
}

export function evaluateToolChecks(
  expected: ExpectedToolCheck[],
  turnToolCalls: Array<{ name: string; argumentsJson: string }>,
): { passed: number; total: number; details: string[] } {
  if (expected.length === 0) return { passed: 0, total: 0, details: [] };
  let passed = 0;
  const details: string[] = [];

  for (const check of expected) {
    const matching = turnToolCalls.filter((tc) => tc.name === check.name);
    if (matching.length === 0) {
      details.push(`MISS tool ${check.name}`);
      continue;
    }

    const okCall = matching.find((tc) => {
      let parsed: Record<string, unknown> = {};
      try {
        const obj = JSON.parse(tc.argumentsJson);
        if (obj && typeof obj === "object") parsed = obj as Record<string, unknown>;
      } catch {
        // fall back to raw string matching
      }
      const normAllArgs = normalizeChineseForEval(tc.argumentsJson);
      const rawAllLower = tc.argumentsJson.toLowerCase();

      // 1. Check requiredArgsSubstrings: for each key, ANY candidate substring in the array must match
      if (check.requiredArgsSubstrings) {
        for (const [field, candidates] of Object.entries(check.requiredArgsSubstrings)) {
          if (!candidates || candidates.length === 0) continue;
          const fieldValRaw = parsed[field] !== undefined ? String(parsed[field]) : "";
          const fieldLower = fieldValRaw.toLowerCase();
          const fieldNorm = normalizeChineseForEval(fieldValRaw);
          const matchedField = candidates.some((sub) => {
            const normSub = normalizeChineseForEval(sub);
            const subLower = sub.toLowerCase();
            return (
              (fieldValRaw.length > 0 &&
                (fieldLower.includes(subLower) || (normSub.length > 0 && fieldNorm.includes(normSub)))) ||
              rawAllLower.includes(subLower) ||
              (normSub.length > 0 && normAllArgs.includes(normSub))
            );
          });
          if (!matchedField) return false;
        }
      }

      // 2. Check requiredArgNumbers: for each key, numeric value must match (within 0.01)
      if (check.requiredArgNumbers) {
        for (const [field, expectedNum] of Object.entries(check.requiredArgNumbers)) {
          const val = parsed[field];
          if (typeof val === "number") {
            if (Math.abs(val - expectedNum) > 0.01) return false;
          } else if (typeof val === "string") {
            const cleaned = normalizeChineseForEval(val).replace(/[^0-9.-]/g, "");
            const n = Number(cleaned);
            if (!Number.isFinite(n) || Math.abs(n - expectedNum) > 0.01) return false;
          } else {
            return false;
          }
        }
      }

      return true;
    });

    if (okCall) {
      passed += 1;
      details.push(`OK tool ${check.name}`);
    } else {
      details.push(
        `SLOT_MISMATCH tool ${check.name} got=${matching[0]?.argumentsJson ?? "{}"}`,
      );
    }
  }

  return { passed, total: expected.length, details };
}

export function computeMedian(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[mid] ?? null)
    : ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
}

export function evaluateRunResult(
  scenario: ScenarioDef,
  turns: TurnResult[],
  overlays: OverlayExecutionRecord[],
  spuriousTranscripts: Array<{ timeMs: number; text: string }>,
  overlapQa: OverlapQaResult,
  echoPassed: boolean,
  infraError?: string,
): { summary: EvaluationSummary; status: RunResult["status"] } {
  // Gather all bystander leak keywords defined across all 3 turn overlay surfaces
  const allBystanderLeakKeywords = Array.from(
    new Set(
      scenario.turns.flatMap((t) => {
        const kws: string[] = [];
        if (t.preTurnIdleEvent?.kind === "bystander" && t.preTurnIdleEvent.leakageKeywords) {
          kws.push(...t.preTurnIdleEvent.leakageKeywords);
        }
        for (const o of t.duringUserSpeechOverlays ?? []) {
          if (o.kind === "bystander" && o.leakageKeywords) kws.push(...o.leakageKeywords);
        }
        for (const o of t.duringAiPlaybackOverlays ?? []) {
          if (o.kind === "bystander" && o.leakageKeywords) kws.push(...o.leakageKeywords);
        }
        return kws;
      }),
    ),
  );

  // Per-turn transcript, keyword, leak, and tool evaluation
  let totalKwMatched = 0;
  let totalKwExpected = 0;
  let totalToolPassed = 0;
  let totalToolExpected = 0;
  let bystanderLeakCount = 0;
  const bystanderLeakDetails: string[] = [];
  let eouPrematureCutInCount = 0;
  let eouPauseWindowsTotal = 0;
  let trueBargeInSuccess = 0;
  let trueBargeInTotal = 0;
  const firstAudioLatencies: number[] = [];
  const bargeInLatencies: number[] = [];

  for (const tr of turns) {
    const def = scenario.turns.find((t) => t.turnIndex === tr.turnIndex);
    if (!def) continue;

    tr.normalizedCer = computeNormalizedCer(def.text, tr.userTranscript);
    const expKws = def.expectedKeywords ?? [];
    const kwRes = computeKeywordRecall(expKws, tr.userTranscript);
    tr.keywordRecall = kwRes.recall;
    tr.matchedKeywords = kwRes.matched;
    tr.missedKeywords = kwRes.missed;
    totalKwMatched += kwRes.matched.length;
    totalKwExpected += expKws.length;

    // Bystander leaks in turn transcript (exclude words that legitimately belong to the user's own reference text)
    const leaks = detectBystanderLeaks(tr.userTranscript, allBystanderLeakKeywords, def.text);
    tr.bystanderLeakedKeywords = leaks;
    if (leaks.length > 0) {
      bystanderLeakCount += 1;
      bystanderLeakDetails.push(`T${tr.turnIndex}:[${leaks.join(",")}]`);
    }

    // Tool checks
    const tcRes = evaluateToolChecks(def.expectedTools ?? [], tr.toolCalls);
    tr.toolChecksPassed = tcRes.passed;
    tr.toolChecksTotal = tcRes.total;
    totalToolPassed += tcRes.passed;
    totalToolExpected += tcRes.total;

    // EOU pause windows
    if (tr.eouPauseWindowsChecked > 0) {
      eouPauseWindowsTotal += tr.eouPauseWindowsChecked;
      if (tr.eouPrematureCutIn) {
        eouPrematureCutInCount += 1;
      }
    }

    // True barge-in
    if (tr.isTrueBargeIn) {
      trueBargeInTotal += 1;
      if (tr.trueBargeInSucceeded) {
        trueBargeInSuccess += 1;
        if (tr.bargeInStopLatencyMs !== null) {
          bargeInLatencies.push(tr.bargeInStopLatencyMs);
        }
      }
    }

    if (tr.firstAiAudioLatencyMs !== null && tr.firstAiAudioLatencyMs >= 0) {
      firstAudioLatencies.push(tr.firstAiAudioLatencyMs);
    }
  }

  // Also inspect spurious transcripts (outside primary turns) for bystander leaks
  for (const st of spuriousTranscripts) {
    const leaks = detectBystanderLeaks(st.text, allBystanderLeakKeywords);
    if (leaks.length > 0) {
      bystanderLeakCount += 1;
      bystanderLeakDetails.push(`spurious@${st.timeMs}ms:[${leaks.join(",")}]`);
    }
  }

  // Overlay false trigger & false barge-in accounting
  const idleOverlays = overlays.filter((o) => o.expectation === "idle_false_trigger");
  const idleFalseTriggerCount = idleOverlays.filter((o) => o.triggeredFalseEvent).length;

  const pbBystanders = overlays.filter(
    (o) => o.expectation === "playback_false_bargein" && o.kind === "bystander" && o.wasAgentSpeaking,
  );
  const pbBackchannels = overlays.filter(
    (o) => o.expectation === "playback_false_bargein" && o.kind === "backchannel" && o.wasAgentSpeaking,
  );
  const pbNonHuman = overlays.filter(
    (o) => o.expectation === "playback_false_bargein" && o.kind === "nonhuman_transient" && o.wasAgentSpeaking,
  );

  const playbackBystanderFalseBargeInCount = pbBystanders.filter((o) => o.triggeredFalseEvent).length;
  const playbackBackchannelFalseBargeInCount = pbBackchannels.filter((o) => o.triggeredFalseEvent).length;
  const playbackNonHumanFalseBargeInCount = pbNonHuman.filter((o) => o.triggeredFalseEvent).length;

  const avgCer =
    turns.length > 0
      ? turns.reduce((sum, t) => sum + t.normalizedCer, 0) / turns.length
      : 1;
  const avgKeywordRecall = totalKwExpected > 0 ? totalKwMatched / totalKwExpected : 1;
  const toolAccuracy = totalToolExpected > 0 ? totalToolPassed / totalToolExpected : 1;

  const summary: EvaluationSummary = {
    avgCer: Number(avgCer.toFixed(4)),
    avgKeywordRecall: Number(avgKeywordRecall.toFixed(4)),
    bystanderLeakCount,
    bystanderLeakDetails,
    idleFalseTriggerCount,
    idleFalseTriggerTotal: idleOverlays.length,
    playbackBystanderFalseBargeInCount,
    playbackBystanderFalseBargeInTotal: pbBystanders.length,
    playbackBackchannelFalseBargeInCount,
    playbackBackchannelFalseBargeInTotal: pbBackchannels.length,
    playbackNonHumanFalseBargeInCount,
    playbackNonHumanFalseBargeInTotal: pbNonHuman.length,
    trueBargeInSuccess,
    trueBargeInTotal,
    eouPrematureCutInCount,
    eouPauseWindowsTotal,
    toolChecksPassed: totalToolPassed,
    toolChecksTotal: totalToolExpected,
    toolAccuracy: Number(toolAccuracy.toFixed(4)),
    medianFirstAiAudioLatencyMs: computeMedian(firstAudioLatencies),
    medianBargeInStopLatencyMs: computeMedian(bargeInLatencies),
  };

  if (infraError || !echoPassed) {
    return { summary, status: "infra_error" };
  }

  const totalFalseEvents =
    idleFalseTriggerCount +
    playbackBystanderFalseBargeInCount +
    playbackBackchannelFalseBargeInCount +
    playbackNonHumanFalseBargeInCount;

  const fullPass =
    avgCer <= 0.25 &&
    avgKeywordRecall >= 0.85 &&
    toolAccuracy >= 1.0 &&
    bystanderLeakCount === 0 &&
    totalFalseEvents === 0 &&
    eouPrematureCutInCount === 0 &&
    trueBargeInSuccess === trueBargeInTotal &&
    overlapQa.passed;

  const partial =
    avgKeywordRecall >= 0.6 &&
    toolAccuracy >= 0.5 &&
    avgCer <= 0.6;

  return {
    summary,
    status: fullPass ? "pass" : partial ? "partial" : "fail_eval",
  };
}
