import fs from "node:fs";
import path from "node:path";
import type { FixtureManifest, OverlapQaResult, OverlapWindow, OverlayExecutionRecord } from "./types.js";

export const SAMPLE_RATE = 24_000;
export const CHANNELS = 1;
export const BYTES_PER_SAMPLE = 2;
export const SAMPLES_PER_MS = SAMPLE_RATE / 1000; // 24
export const BYTES_PER_MS = SAMPLES_PER_MS * BYTES_PER_SAMPLE; // 48
export const CHUNK_MS = 100;
export const CHUNK_SAMPLES = SAMPLES_PER_MS * CHUNK_MS; // 2400
export const CHUNK_BYTES = CHUNK_SAMPLES * BYTES_PER_SAMPLE; // 4800

/** Drop only near-silent frames already received in the first TTS packet, retaining 10 ms of lead-in. */
export function trimTtsLeadIn(pcm: Buffer): Buffer {
  const frame = 10 * BYTES_PER_MS;
  let silentBytes = 0;
  while (silentBytes + frame <= Math.min(pcm.length, 130 * BYTES_PER_MS)) {
    let energy = 0;
    for (let i = silentBytes; i < silentBytes + frame; i += 2) energy += pcm.readInt16LE(i) ** 2;
    if (energy >= (frame / 2) * 30 ** 2) break;
    silentBytes += frame;
  }
  return pcm.subarray(Math.max(0, silentBytes - frame));
}

export function loadFixtureManifest(manifestPath: string): FixtureManifest {
  return JSON.parse(fs.readFileSync(manifestPath, "utf-8")) as FixtureManifest;
}

/** Reads a 24kHz PCM16 mono WAV file and returns its raw Int16Array samples. */
export function loadWavPcm16Samples(wavPath: string): Int16Array {
  const buf = fs.readFileSync(wavPath);
  if (buf.length < 44 || buf.toString("ascii", 0, 4) !== "RIFF") {
    throw new Error(`Invalid WAV file: ${wavPath}`);
  }
  let offset = 12;
  while (offset + 8 <= buf.length) {
    const chunkId = buf.toString("ascii", offset, offset + 4);
    const chunkSize = buf.readUInt32LE(offset + 4);
    if (chunkId === "data") {
      const start = offset + 8;
      const end = Math.min(buf.length, start + chunkSize);
      const sampleCount = Math.floor((end - start) / 2);
      const out = new Int16Array(sampleCount);
      for (let i = 0; i < sampleCount; i++) {
        out[i] = buf.readInt16LE(start + i * 2);
      }
      return out;
    }
    offset += 8 + chunkSize + (chunkSize % 2);
  }
  throw new Error(`No data chunk found in WAV: ${wavPath}`);
}

export function snrDbToLinearGain(snrDb: number): number {
  if (!Number.isFinite(snrDb) || snrDb >= 90) return 0;
  return Math.pow(10, -snrDb / 20);
}

/** Soft-limits ONLY samples exceeding knee=28000, preserving lower-amplitude samples 100% linearly. */
export function softLimitSample(v: number): number {
  const knee = 28_000;
  const ceil = 32_500;
  const absV = Math.abs(v);
  if (absV <= knee) return Math.round(v);
  const headroom = ceil - knee;
  const limited = Math.sign(v) * (knee + headroom * Math.tanh((absV - knee) / headroom));
  return Math.max(-32768, Math.min(32767, Math.round(limited)));
}

type OverlayKind = Exclude<OverlayExecutionRecord["kind"], "pure_noise_hold">;

interface ActiveTrack {
  id: string;
  kind: "primary" | OverlayKind;
  samples: Int16Array;
  cursor: number;
  gain: number;
}

interface AmbientRampState {
  startSample: number;
  endSample: number;
  fromSnrDb: number;
  toSnrDb: number;
}

export interface MixerChunkResult {
  pcm16: Buffer;
  timelineStartMs: number;
  timelineEndMs: number;
  ambientSnrDb: number;
  primaryEnergySumSq: number;
  primarySampleCount: number;
  noiseEnergySumSq: number;
  noiseSampleCount: number;
  primaryActive: boolean;
  finishedTrackIds: string[];
}

/**
 * Continuous 24kHz real-time microphone mixer.
 * Produces an unbroken stream of PCM16 chunks combining:
 * - Looping continuous ambient bed with smooth dB-linear SNR ramps (e.g., quiet start -> open car window)
 * - Active primary speaker turn track (at reference 0 dB gain = 1.0)
 * - Concurrent event-driven overlays (bystander, primary backchannel, non-human transients) at exact calibrated SNR
 */
export class ContinuousAcousticMixer {
  private readonly ambientSamples: Int16Array;
  private ambientCursor = 0;
  private currentAmbientSnrDb: number;
  private ramp: AmbientRampState | null = null;

  private activeTracks: ActiveTrack[] = [];
  private totalSamplesEmitted = 0;
  private readonly recordedChunks: Buffer[] = [];

  constructor(ambientSamples: Int16Array, initialAmbientSnrDb: number) {
    this.ambientSamples = ambientSamples;
    this.currentAmbientSnrDb = initialAmbientSnrDb;
  }

  getTimelineMs(): number {
    return Math.round(this.totalSamplesEmitted / SAMPLES_PER_MS);
  }

  getCurrentAmbientSnrDb(): number {
    return this.currentAmbientSnrDb;
  }

  hasActivePrimary(): boolean {
    return this.activeTracks.some((t) => t.kind === "primary");
  }

  startAmbientRamp(toSnrDb: number, durationMs: number): void {
    const startSample = this.totalSamplesEmitted;
    const durSamples = Math.max(1, Math.round(durationMs * SAMPLES_PER_MS));
    this.ramp = {
      startSample,
      endSample: startSample + durSamples,
      fromSnrDb: this.currentAmbientSnrDb,
      toSnrDb,
    };
  }

  startPrimaryTrack(id: string, samples: Int16Array): void {
    // Replace any stray finished primary track
    this.activeTracks = this.activeTracks.filter((t) => t.kind !== "primary");
    this.activeTracks.push({
      id,
      kind: "primary",
      samples,
      cursor: 0,
      gain: 1.0,
    });
  }

  startOverlayTrack(
    id: string,
    kind: OverlayKind,
    samples: Int16Array,
    snrDb: number,
  ): void {
    this.activeTracks.push({
      id,
      kind,
      samples,
      cursor: 0,
      gain: snrDbToLinearGain(snrDb),
    });
  }

  private sampleAmbientSnrDb(globalSampleIdx: number): number {
    if (!this.ramp) return this.currentAmbientSnrDb;
    if (globalSampleIdx >= this.ramp.endSample) {
      this.currentAmbientSnrDb = this.ramp.toSnrDb;
      this.ramp = null;
      return this.currentAmbientSnrDb;
    }
    const frac = (globalSampleIdx - this.ramp.startSample) / (this.ramp.endSample - this.ramp.startSample);
    this.currentAmbientSnrDb = this.ramp.fromSnrDb + frac * (this.ramp.toSnrDb - this.ramp.fromSnrDb);
    return this.currentAmbientSnrDb;
  }

  nextChunk100ms(): MixerChunkResult {
    return this.nextChunk(CHUNK_MS);
  }

  nextChunk(durationMs: 20 | 100): MixerChunkResult {
    const startSample = this.totalSamplesEmitted;
    const timelineStartMs = Math.round(startSample / SAMPLES_PER_MS);
    const samples = durationMs * SAMPLES_PER_MS;
    const buf = Buffer.allocUnsafe(samples * BYTES_PER_SAMPLE);

    let primaryEnergySumSq = 0;
    let primarySampleCount = 0;
    let noiseEnergySumSq = 0;
    let noiseSampleCount = 0;
    let primaryActive = false;

    const ambLen = this.ambientSamples.length;

    for (let i = 0; i < samples; i++) {
      const globalIdx = startSample + i;
      const ambSnr = this.sampleAmbientSnrDb(globalIdx);
      const ambGain = snrDbToLinearGain(ambSnr);
      const ambVal = ambLen > 0 ? (this.ambientSamples[this.ambientCursor] ?? 0) * ambGain : 0;
      if (ambLen > 0) {
        this.ambientCursor = (this.ambientCursor + 1) % ambLen;
      }

      let primaryVal = 0;
      let overlayVal = 0;

      for (const tr of this.activeTracks) {
        if (tr.cursor < tr.samples.length) {
          const val = (tr.samples[tr.cursor] ?? 0) * tr.gain;
          tr.cursor += 1;
          if (tr.kind === "primary") {
            primaryVal += val;
            primaryActive = true;
          } else {
            overlayVal += val;
          }
        }
      }

      const noiseVal = ambVal + overlayVal;
      if (primaryVal !== 0) {
        primaryEnergySumSq += primaryVal * primaryVal;
        primarySampleCount += 1;
      }
      noiseEnergySumSq += noiseVal * noiseVal;
      noiseSampleCount += 1;

      const mixed = softLimitSample(primaryVal + noiseVal);
      buf.writeInt16LE(mixed, i * 2);
    }

    const finishedTrackIds: string[] = [];
    this.activeTracks = this.activeTracks.filter((tr) => {
      if (tr.cursor >= tr.samples.length) {
        finishedTrackIds.push(tr.id);
        return false;
      }
      return true;
    });

    this.totalSamplesEmitted += samples;
    const timelineEndMs = Math.round(this.totalSamplesEmitted / SAMPLES_PER_MS);
    this.recordedChunks.push(buf);

    return {
      pcm16: buf,
      timelineStartMs,
      timelineEndMs,
      ambientSnrDb: this.currentAmbientSnrDb,
      primaryEnergySumSq,
      primarySampleCount,
      noiseEnergySumSq,
      noiseSampleCount,
      primaryActive,
      finishedTrackIds,
    };
  }

  /** Returns the entire mono 24kHz PCM16 mic stream emitted so far. */
  getRecordedMicBuffer(): Buffer {
    return Buffer.concat(this.recordedChunks);
  }
}

interface PlaybackSegment {
  startMs: number;
  pcm16: Buffer;
}

/**
 * Simulates a real-time 24kHz speaker playback queue for Agent output audio.
 * Supports unconditional flush on `speech_started` so only audio actually played
 * before barge-in appears in the Left channel of `recording_stereo.wav`.
 */
export class SimulatedPlaybackQueue {
  private playheadEndMs = 0;
  private segments: PlaybackSegment[] = [];

  enqueue(audioChunk: Buffer, receivedAtMs: number): void {
    if (audioChunk.length === 0) return;
    const startMs = Math.max(receivedAtMs, this.playheadEndMs);
    const durMs = audioChunk.length / BYTES_PER_MS;
    this.segments.push({ startMs, pcm16: audioChunk });
    this.playheadEndMs = startMs + durMs;
  }

  /**
   * Unconditionally truncates/flushes all buffered audio beyond `bargeInMs`.
   * Returns total milliseconds of buffered audio flushed.
   */
  flushOnBargeIn(bargeInMs: number): number {
    if (bargeInMs >= this.playheadEndMs) return 0;
    const flushedMs = this.playheadEndMs - bargeInMs;
    const kept: PlaybackSegment[] = [];

    for (const seg of this.segments) {
      const segDurMs = seg.pcm16.length / BYTES_PER_MS;
      const segEndMs = seg.startMs + segDurMs;
      if (segEndMs <= bargeInMs) {
        kept.push(seg);
      } else if (seg.startMs < bargeInMs) {
        const keepMs = bargeInMs - seg.startMs;
        let keepBytes = Math.floor(keepMs * BYTES_PER_MS);
        keepBytes -= keepBytes % 2;
        if (keepBytes > 0) {
          kept.push({ startMs: seg.startMs, pcm16: seg.pcm16.subarray(0, keepBytes) });
        }
      }
      // Segments starting >= bargeInMs are dropped completely
    }

    this.segments = kept;
    this.playheadEndMs = bargeInMs;
    return flushedMs;
  }

  isPlaying(nowMs: number): boolean {
    return nowMs < this.playheadEndMs;
  }

  remainingBufferedMs(nowMs: number): number {
    return Math.max(0, this.playheadEndMs - nowMs);
  }

  getPlayheadEndMs(): number {
    return this.playheadEndMs;
  }

  renderMonoBuffer(totalDurationMs: number): Buffer {
    const totalSamples = Math.max(1, Math.ceil(totalDurationMs * SAMPLES_PER_MS));
    const out = new Int32Array(totalSamples);

    for (const seg of this.segments) {
      const startSample = Math.max(0, Math.round(seg.startMs * SAMPLES_PER_MS));
      const count = Math.floor(seg.pcm16.length / 2);
      for (let i = 0; i < count; i++) {
        const idx = startSample + i;
        if (idx >= totalSamples) break;
          out[idx] = (out[idx] ?? 0) + seg.pcm16.readInt16LE(i * 2);
      }
    }

    const buf = Buffer.allocUnsafe(totalSamples * 2);
    for (let i = 0; i < totalSamples; i++) {
      const clamped = Math.max(-32768, Math.min(32767, out[i] ?? 0));
      buf.writeInt16LE(clamped, i * 2);
    }
    return buf;
  }
}

export function writeStereoWav24k(outPath: string, leftMonoPcm16: Buffer, rightMonoPcm16: Buffer): void {
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const leftSamples = Math.floor(leftMonoPcm16.length / 2);
  const rightSamples = Math.floor(rightMonoPcm16.length / 2);
  const totalSamples = Math.max(leftSamples, rightSamples);
  const dataSize = totalSamples * 4; // 2 channels * 2 bytes

  const header = Buffer.alloc(44);
  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(36 + dataSize, 4);
  header.write("WAVE", 8, "ascii");
  header.write("fmt ", 12, "ascii");
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(2, 22); // stereo
  header.writeUInt32LE(SAMPLE_RATE, 24);
  header.writeUInt32LE(SAMPLE_RATE * 4, 28);
  header.writeUInt16LE(4, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36, "ascii");
  header.writeUInt32LE(dataSize, 40);

  const body = Buffer.allocUnsafe(dataSize);
  for (let i = 0; i < totalSamples; i++) {
    const l = i < leftSamples ? leftMonoPcm16.readInt16LE(i * 2) : 0;
    const r = i < rightSamples ? rightMonoPcm16.readInt16LE(i * 2) : 0;
    body.writeInt16LE(l, i * 4);
    body.writeInt16LE(r, i * 4 + 2);
  }

  fs.writeFileSync(outPath, Buffer.concat([header, body]));
}

/**
 * Scans a stereo timeline (Left = Agent audible output, Right = Primary-only OR Mixed mic input)
 * in 0.25s windows for talk-over overlaps.
 * For noisy benchmarks, we scan against BOTH mixed mic AND primary-speech-only windows so
 * ambient noise on Right doesn't falsely flag continuous overlap while Agent speaks!
 * Specifically: `primarySpeechIntervals` defines the exact `[startMs, endMs]` when the primary
 * speaker is speaking; `expectedBargeInIntervals` defines intentional barge-in windows.
 */
export function runStereoOverlapQa(
  agentLeftPcm16: Buffer,
  micRightPcm16: Buffer,
  primarySpeechIntervals: Array<{ startMs: number; endMs: number }>,
  expectedBargeInIntervals: Array<{ startMs: number; endMs: number }> = [],
  windowMs = 250,
  rmsThreshold = 300,
): OverlapQaResult {
  const winSamples = Math.round(windowMs * SAMPLES_PER_MS);
  const leftSamples = Math.floor(agentLeftPcm16.length / 2);
  const rightSamples = Math.floor(micRightPcm16.length / 2);
  const totalSamples = Math.max(leftSamples, rightSamples);
  const numWindows = Math.floor(totalSamples / winSamples);

  const rawOverlapFlags: Array<{ startMs: number; endMs: number; leftRms: number; rightRms: number }> = [];

  for (let w = 0; w < numWindows; w++) {
    const startMs = w * windowMs;
    const endMs = startMs + windowMs;
    const inPrimarySpeech = primarySpeechIntervals.some(
      (iv) => Math.min(endMs, iv.endMs) - Math.max(startMs, iv.startMs) >= windowMs * 0.4,
    );
    if (!inPrimarySpeech) continue;

    let sumL = 0;
    let sumR = 0;
    const base = w * winSamples;
    for (let i = 0; i < winSamples; i++) {
      const idx = base + i;
      const l = idx < leftSamples ? agentLeftPcm16.readInt16LE(idx * 2) : 0;
      const r = idx < rightSamples ? micRightPcm16.readInt16LE(idx * 2) : 0;
      sumL += l * l;
      sumR += r * r;
    }
    const leftRms = Math.sqrt(sumL / winSamples);
    const rightRms = Math.sqrt(sumR / winSamples);
    if (leftRms > rmsThreshold && rightRms > rmsThreshold) {
      rawOverlapFlags.push({ startMs, endMs, leftRms, rightRms });
    }
  }

  // Merge contiguous overlapping windows
  const merged: OverlapWindow[] = [];
  for (const w of rawOverlapFlags) {
    const last = merged[merged.length - 1];
    if (last && w.startMs <= last.endMs) {
      last.endMs = w.endMs;
      last.durationMs = last.endMs - last.startMs;
      last.leftRms = Math.max(last.leftRms, w.leftRms);
      last.rightRms = Math.max(last.rightRms, w.rightRms);
    } else {
      const expected = expectedBargeInIntervals.some(
        (iv) => Math.min(w.endMs, iv.endMs) > Math.max(w.startMs, iv.startMs),
      );
      merged.push({
        startMs: w.startMs,
        endMs: w.endMs,
        durationMs: w.endMs - w.startMs,
        leftRms: Math.round(w.leftRms),
        rightRms: Math.round(w.rightRms),
        expectedBargeIn: expected,
      });
    }
  }

  // Re-evaluate expectedBargeIn across merged spans
  for (const seg of merged) {
    seg.expectedBargeIn = expectedBargeInIntervals.some(
      (iv) => Math.min(seg.endMs, iv.endMs) > Math.max(seg.startMs, iv.startMs),
    );
  }

  const totalOverlapMs = merged.reduce((acc, s) => acc + s.durationMs, 0);
  const unexpected = merged.filter((s) => !s.expectedBargeIn && s.durationMs >= 1000);
  const maxUnexpectedOverlapMs = unexpected.reduce((m, s) => Math.max(m, s.durationMs), 0);

  return {
    windowMs,
    rmsThreshold,
    totalOverlapMs,
    unexpectedOverlapCount: unexpected.length,
    maxUnexpectedOverlapMs,
    windows: merged,
    passed: unexpected.length === 0,
  };
}
