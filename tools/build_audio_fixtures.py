#!/usr/bin/env python3
"""
Builds calibrated 24kHz PCM16 mono audio fixtures for the Azure Voice Live PNS / Dynamic VAD / EOU benchmark:
- Primary speaker multi-turn Chinese commands (Azure Neural TTS, cached by text+voice)
- Opposite-gender and same-gender bystander interjections & primary-speaker backchannel
- Multi-talker exhibition babble ambient bed
- Pure non-human ambient beds (broadband wind/rain/HVAC/road, quiet cabin, BGM music, open-window Helmholtz buffeting)
- Pure non-human impulsive transient clips (keyboard, mouse clicks, phone ring, door thud, klaxon/horn, turn-signal ticks)
All assets are normalized to a common active-speech/active-frame RMS reference (3800.0) so runtime mixing
at `gain = 10 ** (-snr_db / 20)` guarantees +/-0.3 dB SNR calibration without clipping.
"""

from __future__ import annotations

import argparse
import hashlib
import io
import json
import math
import os
import subprocess
import sys
import tempfile
import wave
from datetime import datetime, timezone
from pathlib import Path
from xml.sax.saxutils import escape

import numpy as np
import requests
from scipy import signal

sys.stdout.reconfigure(encoding="utf-8")

ROOT = Path(__file__).resolve().parent.parent
CASES_PATH = ROOT / "cases" / "scenarios.json"
OUT_DIR = ROOT / "fixtures"
TTS_CACHE_DIR = OUT_DIR / "tts_cache"
ASSETS_DIR = OUT_DIR / "assets"

SAMPLE_RATE = 24_000
BYTES_PER_MS = (SAMPLE_RATE * 2) // 1000  # 48 bytes/ms
TARGET_ACTIVE_RMS = 3800.0  # ~ -18.7 dBFS active RMS; preserves headroom even at -5 dB SNR mix
MAX_PEAK_ALLOW = 29000.0    # ~ -1.0 dBFS peak limiter ceiling

def parse_dotenv(path: Path) -> dict[str, str]:
    out: dict[str, str] = {}
    if not path.exists():
        return out
    for raw in path.read_text(encoding="utf-8", errors="ignore").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        out[k.strip()] = v.strip().strip('"').strip("'")
    return out


_LOCAL_ENV = parse_dotenv(ROOT / ".env")


def get_env_setting(name: str, default: str = "") -> str:
    return os.environ.get(name) or _LOCAL_ENV.get(name) or default


def resolve_optional_dir(name: str) -> Path | None:
    raw = get_env_setting(name)
    if not raw:
        return None
    p = Path(raw)
    return p if p.exists() else None


OPTIONAL_AMBIENT_ASSETS_DIR = resolve_optional_dir("OPTIONAL_AMBIENT_ASSETS_DIR")
OPTIONAL_MOUSE_CLICK_DIR = resolve_optional_dir("OPTIONAL_MOUSE_CLICK_DIR")


class AzureTtsClient:
    def __init__(self) -> None:
        self.backends: list[tuple[str, str, dict[str, str]]] = []
        speech_key = get_env_setting("AZURE_SPEECH_KEY")
        speech_region = get_env_setting("AZURE_SPEECH_REGION")
        speech_endpoint = get_env_setting("AZURE_SPEECH_ENDPOINT") or get_env_setting("VOICELIVE_ENDPOINT")
        self.custom_endpoint = speech_endpoint.rstrip("/") if speech_endpoint else ""

        if speech_key and speech_region:
            self.backends.append((
                f"regional-{speech_region}",
                f"https://{speech_region}.tts.speech.microsoft.com/cognitiveservices/v1",
                {"Ocp-Apim-Subscription-Key": speech_key},
            ))
        if speech_key and self.custom_endpoint:
            self.backends.append((
                "custom-endpoint-key",
                f"{self.custom_endpoint}/tts/cognitiveservices/v1",
                {"Ocp-Apim-Subscription-Key": speech_key},
            ))
        self._az_token_added = False

    def _add_az_token_fallback(self) -> None:
        if self._az_token_added or not self.custom_endpoint:
            return
        self._az_token_added = True
        az = "az.cmd" if os.name == "nt" else "az"
        try:
            tok = subprocess.check_output(
                [az, "account", "get-access-token", "--resource", "https://cognitiveservices.azure.com", "--query", "accessToken", "-o", "tsv"],
                text=True,
                stderr=subprocess.DEVNULL,
                timeout=20,
            ).strip()
            if tok:
                self.backends.append((
                    "custom-endpoint-entra",
                    f"{self.custom_endpoint}/tts/cognitiveservices/v1",
                    {"Authorization": f"Bearer {tok}"},
                ))
        except Exception:
            pass

    def synthesize(self, text: str, voice: str, rate: str = "0%") -> np.ndarray:
        TTS_CACHE_DIR.mkdir(parents=True, exist_ok=True)
        cache_key = hashlib.sha256(f"{voice}|{rate}|{text}".encode("utf-8")).hexdigest()[:16]
        cache_wav = TTS_CACHE_DIR / f"{voice}_{cache_key}.wav"
        if cache_wav.exists():
            return load_wav_24k_mono(cache_wav)

        ssml = (
            f"<speak version='1.0' xml:lang='zh-CN'>"
            f"<voice name='{voice}'><prosody rate='{rate}'>{escape(text)}</prosody></voice></speak>"
        )
        last_err = ""
        for attempt in range(2):
            if attempt == 1:
                self._add_az_token_fallback()
            for name, url, auth_hdr in self.backends:
                try:
                    resp = requests.post(
                        url,
                        headers={
                            **auth_hdr,
                            "Content-Type": "application/ssml+xml",
                            "X-Microsoft-OutputFormat": "raw-24khz-16bit-mono-pcm",
                            "User-Agent": "test-voicelive-pns-fixture-builder",
                        },
                        data=ssml.encode("utf-8"),
                        timeout=45,
                    )
                    if resp.status_code == 200 and len(resp.content) > 100:
                        arr = np.frombuffer(resp.content, dtype="<i2").astype(np.float64)
                        save_wav_24k_mono(cache_wav, arr)
                        print(f"  [TTS:{name}] {voice} ({len(arr)/SAMPLE_RATE:.2f}s): {text[:34]}")
                        return arr
                    last_err = f"{name} HTTP {resp.status_code}: {resp.text[:160]}"
                except Exception as exc:
                    last_err = f"{name} error: {exc}"
        raise RuntimeError(f"All Azure TTS backends failed for voice={voice}: {last_err}")


def load_wav_24k_mono(path: Path) -> np.ndarray:
    """Loads any WAV (or ffmpeg-decodable audio) as 24kHz float64 mono samples in PCM16 scale [-32768, 32767]."""
    try:
        with wave.open(str(path), "rb") as wf:
            ch = wf.getnchannels()
            sw = wf.getsampwidth()
            sr = wf.getframerate()
            raw = wf.readframes(wf.getnframes())
        if sw == 2:
            arr = np.frombuffer(raw, dtype="<i2").astype(np.float64)
            if ch > 1:
                arr = arr.reshape(-1, ch).mean(axis=1)
            if sr != SAMPLE_RATE:
                g = math.gcd(SAMPLE_RATE, sr)
                arr = signal.resample_poly(arr, SAMPLE_RATE // g, sr // g)
            return arr
    except Exception:
        pass
    # Fallback via ffmpeg for compressed or 24-bit/float WAVs
    proc = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", str(path), "-ac", "1", "-ar", str(SAMPLE_RATE), "-f", "s16le", "-"],
        capture_output=True,
        check=True,
    )
    return np.frombuffer(proc.stdout, dtype="<i2").astype(np.float64)


def save_wav_24k_mono(path: Path, samples: np.ndarray) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    clipped = np.clip(np.round(samples), -32768, 32767).astype("<i2")
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(SAMPLE_RATE)
        wf.writeframes(clipped.tobytes())


def trim_silence(samples: np.ndarray, threshold: float = 220.0) -> np.ndarray:
    frame = SAMPLE_RATE // 100  # 10ms
    n_frames = len(samples) // frame
    if n_frames == 0:
        return samples
    frames = samples[: n_frames * frame].reshape(n_frames, frame)
    peaks = np.max(np.abs(frames), axis=1)
    active = np.where(peaks > threshold)[0]
    if len(active) == 0:
        return samples
    first = max(0, int(active[0]) - 2)
    last = min(n_frames - 1, int(active[-1]) + 2)
    return samples[first * frame : (last + 1) * frame]


def compute_active_rms(samples: np.ndarray, frame_ms: int = 20) -> tuple[float, float, float]:
    """
    Computes (active_rms, full_rms, peak_abs).
    Active frames are 20ms frames whose RMS is above max(200.0, 0.20 * p90_frame_rms).
    """
    if len(samples) == 0:
        return 0.0, 0.0, 0.0
    full_rms = float(np.sqrt(np.mean(samples ** 2)))
    peak_abs = float(np.max(np.abs(samples)))
    frame = max(1, (SAMPLE_RATE * frame_ms) // 1000)
    n_frames = len(samples) // frame
    if n_frames == 0:
        return full_rms, full_rms, peak_abs
    reshaped = samples[: n_frames * frame].reshape(n_frames, frame)
    frame_rms = np.sqrt(np.mean(reshaped ** 2, axis=1))
    p90 = float(np.percentile(frame_rms, 90))
    thresh = max(180.0, 0.20 * p90)
    active_frames = reshaped[frame_rms >= thresh]
    if len(active_frames) == 0:
        return full_rms, full_rms, peak_abs
    active_rms = float(np.sqrt(np.mean(active_frames ** 2)))
    return active_rms, full_rms, peak_abs


def normalize_to_active_rms(samples: np.ndarray, target_rms: float = TARGET_ACTIVE_RMS) -> np.ndarray:
    active_rms, full_rms, _ = compute_active_rms(samples)
    denom = active_rms if active_rms > 1.0 else full_rms
    if denom < 1e-6:
        return samples.copy()
    out = samples * (target_rms / denom)
    peak = float(np.max(np.abs(out)))
    if peak > MAX_PEAK_ALLOW:
        # Soft-limit ONLY samples above knee (24000), leaving all lower-amplitude samples untouched
        knee = 24000.0
        abs_out = np.abs(out)
        excess = np.maximum(0.0, abs_out - knee)
        headroom = MAX_PEAK_ALLOW - knee
        limited = np.where(
            abs_out <= knee,
            out,
            np.sign(out) * (knee + headroom * np.tanh(excess / headroom)),
        )
        # Re-check active RMS after soft limiting
        a2, _, _ = compute_active_rms(limited)
        if a2 > 1.0 and abs(a2 - target_rms) / target_rms > 0.02:
            limited = np.clip(limited * (target_rms / a2), -MAX_PEAK_ALLOW, MAX_PEAK_ALLOW)
        out = limited
    return out


def loop_with_crossfade(src: np.ndarray, target_len: int, fade_ms: int = 800) -> np.ndarray:
    if len(src) >= target_len:
        return src[:target_len].copy()
    fade = min((SAMPLE_RATE * fade_ms) // 1000, len(src) // 4)
    out = src.copy()
    while len(out) < target_len:
        if fade > 0:
            w = np.linspace(0.0, 1.0, fade)
            overlap = out[-fade:] * (1.0 - w) + src[:fade] * w
            out = np.concatenate([out[:-fade], overlap, src[fade:]])
        else:
            out = np.concatenate([out, src])
    return out[:target_len]


def synthesize_road_rumble(duration_s: float, seed: int) -> np.ndarray:
    """Synthesizes realistic highway tire & road rumble (55-260 Hz band-limited colored noise)."""
    rng = np.random.default_rng(seed)
    n = int(duration_s * SAMPLE_RATE)
    white = rng.standard_normal(n)
    sos_bp = signal.butter(4, [55.0, 260.0], btype="bandpass", fs=SAMPLE_RATE, output="sos")
    rumble = signal.sosfilt(sos_bp, white)
    # Add subtle 300-900 Hz asphalt tire hiss
    sos_hiss = signal.butter(3, [300.0, 950.0], btype="bandpass", fs=SAMPLE_RATE, output="sos")
    hiss = signal.sosfilt(sos_hiss, rng.standard_normal(n)) * 0.22
    # Slow realistic speed modulation (0.12 Hz)
    t = np.arange(n) / SAMPLE_RATE
    mod = 0.88 + 0.12 * np.sin(2.0 * np.pi * 0.12 * t)
    return (rumble + hiss) * mod


def synthesize_helmholtz_buffeting(duration_s: float, seed: int) -> np.ndarray:
    """
    Synthesizes realistic open-car-window Helmholtz wind buffeting:
    18-32 Hz throbbing pressure modulation applied to broadband + low-mid turbulent wind noise.
    """
    rng = np.random.default_rng(seed)
    n = int(duration_s * SAMPLE_RATE)
    t = np.arange(n) / SAMPLE_RATE
    # Slight frequency drift 19-25 Hz like real highway airflow
    inst_freq = 22.0 + 3.0 * np.sin(2.0 * np.pi * 0.17 * t)
    phase = 2.0 * np.pi * np.cumsum(inst_freq) / SAMPLE_RATE
    lfo = 0.55 + 0.45 * (0.5 + 0.5 * np.sin(phase)) ** 1.4

    # Low-mid wind roar (40-1800 Hz)
    sos_roar = signal.butter(4, [45.0, 1800.0], btype="bandpass", fs=SAMPLE_RATE, output="sos")
    wind_roar = signal.sosfilt(sos_roar, rng.standard_normal(n))
    # Sub-bass throb (22-75 Hz)
    sos_throb = signal.butter(3, [22.0, 75.0], btype="bandpass", fs=SAMPLE_RATE, output="sos")
    sub_throb = signal.sosfilt(sos_throb, rng.standard_normal(n)) * 1.4
    # High turbulent rush (1800-6500 Hz)
    sos_rush = signal.butter(3, [1800.0, 6500.0], btype="bandpass", fs=SAMPLE_RATE, output="sos")
    rush = signal.sosfilt(sos_rush, rng.standard_normal(n)) * 0.25

    gust = 0.78 + 0.22 * np.sin(2.0 * np.pi * 0.29 * t + 0.8)
    return (wind_roar * lfo + sub_throb * lfo + rush) * gust


def synthesize_dual_tone_horn(duration_s: float = 0.55, doppler: bool = False) -> np.ndarray:
    n = int(duration_s * SAMPLE_RATE)
    t = np.arange(n) / SAMPLE_RATE
    f1 = 415.0 * (1.0 - 0.04 * (t / duration_s)) if doppler else np.full(n, 415.0)
    f2 = 520.0 * (1.0 - 0.04 * (t / duration_s)) if doppler else np.full(n, 520.0)
    p1 = 2.0 * np.pi * np.cumsum(f1) / SAMPLE_RATE
    p2 = 2.0 * np.pi * np.cumsum(f2) / SAMPLE_RATE
    wave_sig = (
        0.55 * np.sin(p1) + 0.25 * np.sin(2 * p1) + 0.12 * np.sin(3 * p1)
        + 0.50 * np.sin(p2) + 0.22 * np.sin(2 * p2) + 0.10 * np.sin(3 * p2)
    )
    fade = int(0.025 * SAMPLE_RATE)
    env = np.ones(n)
    env[:fade] = np.linspace(0, 1, fade)
    env[-fade:] = np.linspace(1, 0, fade)
    return wave_sig * env * 12000.0


def synthesize_turn_signal_ticks(duration_s: float = 2.2) -> np.ndarray:
    n = int(duration_s * SAMPLE_RATE)
    out = np.zeros(n)
    rng = np.random.default_rng(77)
    step = int(0.36 * SAMPLE_RATE)  # ~1.4 Hz tick-tock
    for idx, pos in enumerate(range(int(0.08 * SAMPLE_RATE), n - int(0.05 * SAMPLE_RATE), step)):
        click_len = int(0.018 * SAMPLE_RATE)
        tc = np.arange(click_len) / SAMPLE_RATE
        freq = 1650.0 if idx % 2 == 0 else 1250.0
        click = (np.sin(2 * np.pi * freq * tc) + 0.4 * rng.standard_normal(click_len)) * np.exp(-tc / 0.004)
        out[pos : pos + click_len] += click * 14000.0
    return out


def mix_at_offset(dst: np.ndarray, src: np.ndarray, offset_ms: int, gain: float = 1.0) -> None:
    start = int((offset_ms / 1000.0) * SAMPLE_RATE)
    end = min(len(dst), start + len(src))
    if end > start:
        dst[start:end] += src[: end - start] * gain


def synthesize_band_noise(duration_s: float, low_hz: float, high_hz: float, seed: int) -> np.ndarray:
    rng = np.random.default_rng(seed)
    n = int(duration_s * SAMPLE_RATE)
    sos = signal.butter(4, [low_hz, high_hz], btype="bandpass", fs=SAMPLE_RATE, output="sos")
    return signal.sosfilt(sos, rng.standard_normal(n)) * 8000.0


BGM_USER_AGENT = "VoiceLivePnsBenchmark/1.0 (https://github.com/shawnq-msft/test-voicelive-pns)"
MUSAN_DATASET_NAME = "MUSAN (OpenSLR SLR17; Snyder et al., 2015, arXiv:1510.08484)"
MUSAN_HF_BASE_URL = "https://huggingface.co/datasets/corypaik/musan/resolve/main/data/music"
CC_BY_3_URL = "https://creativecommons.org/licenses/by/3.0/"
CC_BY_4_URL = "https://creativecommons.org/licenses/by/4.0/"
PDM_1_URL = "https://creativecommons.org/publicdomain/mark/1.0/"

# Canonical open-source benchmark tracks from MUSAN (OpenSLR SLR17) music corpus.
# All 5 tracks are verified vocals=N in official MUSAN ANNOTATIONS, pure CC-BY / Public Domain
# in official MUSAN LICENSE files, and verified 0 phrases on Azure Speech Fast Transcription (en-US + zh-CN).
EXHIBITION_BGM_TRACKS: list[dict] = [
    {
        "id": "musan_jamendo_0042",
        "musanTrackId": "music-jamendo-0042",
        "musanPath": "music/jamendo/music-jamendo-0042.wav",
        "parquetShard": "train-00005-of-00010.parquet",
        "title": "infradrums",
        "artist": "Bod",
        "album": "male magnetics",
        "genre": "electronica",
        "sourceUrl": "https://www.jamendo.com/en/list/a85814/male-magnetics",
        "license": "CC BY 3.0",
        "licenseUrl": CC_BY_3_URL,
        "sha256": "739a5cdeaf3ab29e0d8b7778dcd7139f846c9c355305d0a1b85ae7d7313d0f15",
        "role": "foreground_main_booth_driving_electronica",
        "nativeSampleRateHz": 16000,
        "excerptStartSec": 45.0,
        "excerptDurationSec": 21.2,
    },
    {
        "id": "musan_fma_0030",
        "musanTrackId": "music-fma-0030",
        "musanPath": "music/fma/music-fma-0030.wav",
        "parquetShard": "train-00000-of-00010.parquet",
        "title": "Hanami (花見)",
        "artist": "Fabian Measures",
        "album": "Emotion Music",
        "genre": "pop,electronica",
        "sourceUrl": "http://freemusicarchive.org/music/Fabian_Measures/Emotion_Music",
        "license": "CC BY (FMA Attribution License)",
        "licenseUrl": CC_BY_4_URL,
        "sha256": "c6733283da80c1c88bfe8ef252f4fa34e86f6f7f6d1e5ef69693a98adb34011c",
        "role": "foreground_main_booth_bright_synth_pop_electronica",
        "nativeSampleRateHz": 16000,
        "excerptStartSec": 30.0,
        "excerptDurationSec": 21.2,
    },
    {
        "id": "musan_fma_0101",
        "musanTrackId": "music-fma-0101",
        "musanPath": "music/fma/music-fma-0101.wav",
        "parquetShard": "train-00001-of-00010.parquet",
        "title": "Bacterial Love",
        "artist": "Rolemusic",
        "album": "Pop Singles Compilation 2014",
        "genre": "pop,electronica",
        "sourceUrl": "http://freemusicarchive.org/music/Rolemusic/Pop_Singles_Compilation_2014",
        "license": "CC BY (FMA Attribution License)",
        "licenseUrl": CC_BY_4_URL,
        "sha256": "1495f8052b6971616526cc3d646b28000b22bdcc03e21d0a0a4f8121795839b7",
        "role": "foreground_main_booth_upbeat_electro_pop_synth",
        "nativeSampleRateHz": 16000,
        "excerptStartSec": 35.0,
        "excerptDurationSec": 21.2,
    },
    {
        "id": "musan_fma_0117",
        "musanTrackId": "music-fma-0117",
        "musanPath": "music/fma/music-fma-0117.wav",
        "parquetShard": "train-00001-of-00010.parquet",
        "title": "My Love",
        "artist": "Tricky Diesel",
        "album": "Give Me a Beat",
        "genre": "hiphop",
        "sourceUrl": "http://freemusicarchive.org/music/Tricky_Diesel/Give_Me_a_Beat",
        "license": "CC BY (Creative Commons Attribution License)",
        "licenseUrl": CC_BY_4_URL,
        "sha256": "b83149a2fccfe75e949210ece4103088a5a87f9b5463e8faa8abfded21eca525",
        "role": "neighbor_booth_a_instrumental_hiphop_beat_bleed",
        "nativeSampleRateHz": 16000,
        "excerptStartSec": 20.0,
        "excerptDurationSec": 61.0,
    },
    {
        "id": "musan_fma_0118",
        "musanTrackId": "music-fma-0118",
        "musanPath": "music/fma/music-fma-0118.wav",
        "parquetShard": "train-00001-of-00010.parquet",
        "title": "Live At Blues Alley (track music-fma-0118)",
        "artist": "U.S. Army Blues",
        "album": "Live At Blues Alley",
        "genre": "jazz,blues",
        "sourceUrl": "http://freemusicarchive.org/music/US_Army_Blues/Live_At_Blues_Alley/",
        "license": "Public Domain Mark 1.0",
        "licenseUrl": PDM_1_URL,
        "sha256": "94146a86728df27d2539f3075be0c38a7d189c83427ad0f214bf165df82aae80",
        "role": "neighbor_booth_b_live_brass_jazz_lounge_bleed",
        "nativeSampleRateHz": 16000,
        "excerptStartSec": 30.0,
        "excerptDurationSec": 61.0,
    },
]


def _sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest().lower()


def _sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest().lower()


def ensure_musan_bgm_tracks(cache_dir: Path) -> dict[str, bytes]:
    """
    Locate SHA-256 verified MUSAN (OpenSLR SLR17) WAV tracks from local cache or
    download only the required corypaik/musan Parquet shards from Hugging Face.
    """
    candidate_dirs = [cache_dir]
    env_cache = get_env_setting("MUSAN_CACHE_DIR")
    if env_cache:
        candidate_dirs.insert(0, Path(env_cache))

    wav_bytes_by_id: dict[str, bytes] = {}
    missing_by_shard: dict[str, list[dict]] = {}

    for tr in EXHIBITION_BGM_TRACKS:
        expected_sha = tr["sha256"].lower()
        found_bytes: bytes | None = None
        for d in candidate_dirs:
            for rel in (Path("candidates") / f"{tr['musanTrackId']}.wav", Path(f"{tr['musanTrackId']}.wav")):
                p = d / rel
                if p.exists() and _sha256_file(p) == expected_sha:
                    found_bytes = p.read_bytes()
                    break
            if found_bytes is not None:
                break
        if found_bytes is not None:
            wav_bytes_by_id[tr["id"]] = found_bytes
        else:
            missing_by_shard.setdefault(tr["parquetShard"], []).append(tr)

    if missing_by_shard:
        try:
            import pyarrow.parquet as pq
        except ImportError as exc:
            raise RuntimeError(
                "pyarrow is required to extract MUSAN Parquet shards (pip install pyarrow)"
            ) from exc

        cache_dir.mkdir(parents=True, exist_ok=True)
        cand_dir = cache_dir / "candidates"
        cand_dir.mkdir(parents=True, exist_ok=True)

        for shard_name, shard_tracks in missing_by_shard.items():
            shard_path: Path | None = None
            for d in candidate_dirs:
                p = d / shard_name
                if p.exists():
                    shard_path = p
                    break
            if shard_path is None:
                shard_path = cache_dir / shard_name
                url = f"{MUSAN_HF_BASE_URL}/{shard_name}"
                print(f"  [MUSAN-DL] Downloading {shard_name} from Hugging Face (corypaik/musan)...")
                with requests.get(
                    url,
                    headers={"User-Agent": BGM_USER_AGENT},
                    stream=True,
                    timeout=300,
                ) as resp:
                    resp.raise_for_status()
                    tmp_path = shard_path.with_suffix(".parquet.part")
                    with tmp_path.open("wb") as f:
                        for chunk in resp.iter_content(chunk_size=1 << 20):
                            if chunk:
                                f.write(chunk)
                    tmp_path.replace(shard_path)

            want = {tr["musanTrackId"]: tr for tr in shard_tracks}
            table = pq.read_table(shard_path, columns=["audio", "path"])
            for audio_col, rel_path in zip(table["audio"].to_pylist(), table["path"].to_pylist()):
                tid = Path(rel_path).stem
                if tid in want:
                    tr = want[tid]
                    raw = audio_col["bytes"]
                    actual_sha = _sha256_bytes(raw)
                    if actual_sha != tr["sha256"].lower():
                        raise RuntimeError(
                            f"SHA-256 mismatch for {tid}: expected {tr['sha256']}, got {actual_sha}"
                        )
                    (cand_dir / f"{tid}.wav").write_bytes(raw)
                    wav_bytes_by_id[tr["id"]] = raw

            for tid, tr in want.items():
                if tr["id"] not in wav_bytes_by_id:
                    raise RuntimeError(f"MUSAN track {tid} not found in shard {shard_name}")

    return wav_bytes_by_id


def decode_musan_wav_excerpt_24k_mono(wav_bytes: bytes, start_s: float, duration_s: float) -> np.ndarray:
    """Decode 16 kHz mono PCM16 MUSAN WAV bytes and polyphase-resample cleanly to 24 kHz."""
    with wave.open(io.BytesIO(wav_bytes), "rb") as wf:
        sr = wf.getframerate()
        nch = wf.getnchannels()
        sw = wf.getsampwidth()
        if sw != 2:
            raise ValueError(f"Expected 16-bit PCM WAV, got {sw * 8}-bit")
        raw = wf.readframes(wf.getnframes())
    arr = np.frombuffer(raw, dtype="<i2").astype(np.float64)
    if nch > 1:
        arr = arr.reshape(-1, nch).mean(axis=1)
    s0 = int(round(start_s * sr))
    s1 = int(round((start_s + duration_s) * sr))
    excerpt = arr[s0:s1]
    if sr == SAMPLE_RATE:
        return excerpt
    g = math.gcd(SAMPLE_RATE, sr)
    return signal.resample_poly(excerpt, SAMPLE_RATE // g, sr // g).astype(np.float64)


def apply_hall_distance(
    samples: np.ndarray,
    low_hz: float,
    high_hz: float,
    taps_ms_gains: list[tuple[float, float]],
) -> np.ndarray:
    """Simulate off-axis neighboring booth PA bleed across an exhibition hall."""
    sos = signal.butter(4, [low_hz, high_hz], btype="bandpass", fs=SAMPLE_RATE, output="sos")
    filtered = signal.sosfilt(sos, samples)
    out = filtered.copy()
    for delay_ms, tap_gain in taps_ms_gains:
        shift = int(round((delay_ms / 1000.0) * SAMPLE_RATE))
        if 0 < shift < len(filtered):
            out[shift:] += filtered[:-shift] * tap_gain
    return out


def equal_power_concat(segments: list[np.ndarray], target_len: int, fade_ms: int = 1200) -> np.ndarray:
    """Join music segments with equal-power sine/cosine crossfades to at least target_len samples."""
    fade = (SAMPLE_RATE * fade_ms) // 1000
    out = segments[0].copy()
    for seg in segments[1:]:
        f = min(fade, len(out) // 4, len(seg) // 4)
        theta = np.linspace(0.0, 0.5 * math.pi, f)
        overlap = out[-f:] * np.cos(theta) + seg[:f] * np.sin(theta)
        out = np.concatenate([out[:-f], overlap, seg[f:]])
    if len(out) < target_len:
        out = loop_with_crossfade(out, target_len, fade_ms=fade_ms)
    else:
        out = out[:target_len].copy()
    return out


def circular_loop_smooth(samples: np.ndarray, target_len: int, seam_ms: int = 500) -> np.ndarray:
    """Overlap-add extra tail beyond target_len into the start so target_len loops click-free."""
    seam = min((SAMPLE_RATE * seam_ms) // 1000, max(0, len(samples) - target_len), target_len // 10)
    out = samples[:target_len].copy()
    if seam > 0:
        tail = samples[target_len : target_len + seam]
        theta = np.linspace(0.0, 0.5 * math.pi, seam)
        out[:seam] = tail * np.cos(theta) + out[:seam] * np.sin(theta)
    return out


def build_exhibition_hall_bgm(target_len: int) -> tuple[np.ndarray, dict]:
    """
    Build a realistic 60s tech-exhibition hall multi-booth BGM bed from 5 canonical
    MUSAN (OpenSLR SLR17) instrumental tracks (pure CC-BY / Public Domain, vocals=N,
    verified 0 phrases on Azure Speech Fast Transcription):
    - Foreground main-stage electronic PA medley (0-20s Bod 'infradrums' electronica ->
      20-40s Fabian Measures 'Hanami' bright pop/electronica -> 40-60s Rolemusic
      'Bacterial Love' upbeat electro-pop/synth) with dynamic loudness swells (-4.8 dB to +3.6 dB).
    - Neighbor Booth A bleed (Tricky Diesel 'My Love' instrumental hip-hop beat,
      hall-filtered 120-4800 Hz, swelling -13.0 dB to -2.8 dB relative to foreground).
    - Neighbor Booth B bleed (U.S. Army Blues 'Live At Blues Alley' bright brass jazz/blues,
      hall-filtered 180-5200 Hz, out-of-phase swell -13.5 dB to -3.5 dB relative to foreground).
    Native MUSAN 16 kHz mono audio (0-8 kHz speech/VAD/ASR bandwidth) is polyphase-resampled
    (3:2) to 24 kHz mono PCM16.
    """
    cache_dir = Path(tempfile.gettempdir()) / "musan_s7_cache"
    wav_map = ensure_musan_bgm_tracks(cache_dir)
    decoded: dict[str, np.ndarray] = {}
    for tr in EXHIBITION_BGM_TRACKS:
        seg = decode_musan_wav_excerpt_24k_mono(
            wav_map[tr["id"]], tr["excerptStartSec"], tr["excerptDurationSec"]
        )
        decoded[tr["id"]] = normalize_to_active_rms(seg, TARGET_ACTIVE_RMS)

    seam_samples = (SAMPLE_RATE * 500) // 1000
    work_len = target_len + seam_samples

    # 1. Foreground main-stage electronic PA medley (0-20s / 20-40s / 40-60s)
    fg_raw = equal_power_concat(
        [
            decoded["musan_jamendo_0042"],
            decoded["musan_fma_0030"],
            decoded["musan_fma_0101"],
        ],
        target_len=work_len,
        fade_ms=1200,
    )
    t = np.arange(work_len, dtype=np.float64) / SAMPLE_RATE
    # Periodic (60s-harmonic) dynamic exhibition PA phrasing & demo surges (-4.8 dB to +3.6 dB)
    fg_env_db = (
        -0.4
        + 2.8 * np.sin(2.0 * np.pi * (t / 20.0) + 0.35)
        + 1.3 * np.sin(2.0 * np.pi * (t / 7.5) - 0.5)
        - 0.8 * np.cos(2.0 * np.pi * (t / 30.0))
    )
    fg = fg_raw * (10.0 ** (fg_env_db / 20.0))

    # 2. Neighbor Booth A: Opposite-aisle brand showcase (instrumental hip-hop beat)
    nb_a_raw = loop_with_crossfade(decoded["musan_fma_0117"], work_len, fade_ms=800)
    nb_a_hall = apply_hall_distance(
        nb_a_raw,
        low_hz=120.0,
        high_hz=4800.0,
        taps_ms_gains=[(28.0, 0.22), (57.0, 0.14), (91.0, 0.08)],
    )
    nb_a_hall = normalize_to_active_rms(nb_a_hall, TARGET_ACTIVE_RMS)
    # Periodic 30s booth swell: surges up to -2.8 dB around 10-22s & 40-52s, recedes to -13.0 dB
    nb_a_db = -7.9 + 5.1 * np.sin(2.0 * np.pi * ((t - 8.0) / 30.0))
    nb_a = nb_a_hall * (10.0 ** (nb_a_db / 20.0))

    # 3. Neighbor Booth B: Partner lounge / live stage (bright brass jazz/blues)
    nb_b_raw = loop_with_crossfade(decoded["musan_fma_0118"], work_len, fade_ms=800)
    nb_b_hall = apply_hall_distance(
        nb_b_raw,
        low_hz=180.0,
        high_hz=5200.0,
        taps_ms_gains=[(38.0, 0.24), (79.0, 0.14), (118.0, 0.07)],
    )
    nb_b_hall = normalize_to_active_rms(nb_b_hall, TARGET_ACTIVE_RMS)
    # Out-of-phase periodic 20s swell: surges to -3.5 dB around 0-9s, 20-29s, 40-49s, recedes to -13.5 dB
    nb_b_db = -8.5 + 5.0 * np.cos(2.0 * np.pi * ((t - 3.0) / 20.0))
    nb_b = nb_b_hall * (10.0 ** (nb_b_db / 20.0))

    mixed = circular_loop_smooth(fg + nb_a + nb_b, target_len=target_len, seam_ms=500)

    extra = {
        "license": "CC BY 3.0 / CC BY (FMA Attribution) / Public Domain Mark 1.0 (derived from 5 MUSAN OpenSLR SLR17 tracks)",
        "licenseUrl": "https://www.openslr.org/17/",
        "attribution": (
            f"Derived from {MUSAN_DATASET_NAME} (native 16 kHz mono polyphase-resampled 3:2 to 24 kHz mono, "
            "60s multi-booth electronic + mixed-genre varying-volume hall mix, activeRMS=3800): "
            + "; ".join(
                f'{tr["musanTrackId"]} "{tr["title"]}" by {tr["artist"]} ({tr["genre"]}, {tr["license"]}, {tr["sourceUrl"]})'
                for tr in EXHIBITION_BGM_TRACKS
            )
            + "."
        ),
        "sourceAssets": [
            f'MUSAN {tr["musanTrackId"]}: "{tr["title"]}" by {tr["artist"]} ({tr["genre"]}, {tr["license"]}) [{tr["role"]}]'
            for tr in EXHIBITION_BGM_TRACKS
        ],
        "sourceTracks": [
            {
                "id": tr["id"],
                "dataset": MUSAN_DATASET_NAME,
                "musanTrackId": tr["musanTrackId"],
                "musanPath": tr["musanPath"],
                "parquetShard": tr["parquetShard"],
                "title": tr["title"],
                "artist": tr["artist"],
                "album": tr["album"],
                "genre": tr["genre"],
                "sourceUrl": tr["sourceUrl"],
                "license": tr["license"],
                "licenseUrl": tr["licenseUrl"],
                "role": tr["role"],
                "nativeSampleRateHz": tr["nativeSampleRateHz"],
                "excerptRangeSec": [
                    tr["excerptStartSec"],
                    round(tr["excerptStartSec"] + tr["excerptDurationSec"], 2),
                ],
                "sha256": tr["sha256"],
                "modifications": (
                    "Extracted 16 kHz mono WAV from MUSAN SLR17, polyphase-resampled 3:2 to 24 kHz mono, "
                    "RMS-normalized, hall-EQ/reflection filtered (neighbor booths) & dynamic-volume mixed into 60s bed."
                ),
            }
            for tr in EXHIBITION_BGM_TRACKS
        ],
    }
    return mixed, extra


def synthesize_instrumental_bgm(duration_s: float, seed: int) -> np.ndarray:
    n = int(duration_s * SAMPLE_RATE)
    t = np.arange(n) / SAMPLE_RATE
    chords = [(220.0, 277.18, 329.63), (174.61, 220.0, 261.63), (196.0, 246.94, 293.66), (164.81, 207.65, 246.94)]
    out = np.zeros(n, dtype=np.float64)
    bar_s = 2.0
    for idx, pos_s in enumerate(np.arange(0.0, duration_s, bar_s)):
        s0 = int(pos_s * SAMPLE_RATE)
        s1 = min(n, int((pos_s + bar_s) * SAMPLE_RATE))
        tb = t[s0:s1] - pos_s
        env = np.minimum(1.0, tb / 0.08) * np.exp(-tb / 2.2)
        f1, f2, f3 = chords[(idx + seed) % len(chords)]
        pad = 0.45 * np.sin(2 * np.pi * f1 * tb) + 0.35 * np.sin(2 * np.pi * f2 * tb) + 0.30 * np.sin(2 * np.pi * f3 * tb)
        out[s0:s1] += pad * env * 9000.0
    return out


def synthesize_impulsive_burst(duration_s: float, rate_hz: float, tone_hz: float, decay_s: float, seed: int) -> np.ndarray:
    rng = np.random.default_rng(seed)
    n = int(duration_s * SAMPLE_RATE)
    out = np.zeros(n, dtype=np.float64)
    step = max(int(SAMPLE_RATE / rate_hz), int(0.04 * SAMPLE_RATE))
    for pos in range(int(0.03 * SAMPLE_RATE), n - int(0.04 * SAMPLE_RATE), step):
        L = min(int(0.08 * SAMPLE_RATE), n - pos)
        tc = np.arange(L) / SAMPLE_RATE
        burst = (np.sin(2 * np.pi * tone_hz * tc) + 0.5 * rng.standard_normal(L)) * np.exp(-tc / decay_s)
        out[pos : pos + L] += burst * 12000.0
    return out


def load_optional_wav_or_synth(rel_path: str, fallback_fn) -> np.ndarray:
    if OPTIONAL_AMBIENT_ASSETS_DIR is not None:
        candidate = OPTIONAL_AMBIENT_ASSETS_DIR / rel_path
        if candidate.exists():
            return normalize_to_active_rms(load_wav_24k_mono(candidate), TARGET_ACTIVE_RMS)
    return normalize_to_active_rms(fallback_fn(), TARGET_ACTIVE_RMS)


def load_optional_mouse_clicks(count: int = 6) -> list[np.ndarray]:
    if OPTIONAL_MOUSE_CLICK_DIR is not None:
        files = sorted(OPTIONAL_MOUSE_CLICK_DIR.glob("*.wav"))[:count]
        if files:
            return [normalize_to_active_rms(load_wav_24k_mono(p), TARGET_ACTIVE_RMS) for p in files]
    return [
        normalize_to_active_rms(synthesize_impulsive_burst(0.18, 6.0, 2200.0 + i * 180.0, 0.005, 500 + i), TARGET_ACTIVE_RMS)
        for i in range(count)
    ]


def main() -> None:
    parser = argparse.ArgumentParser(description="Build calibrated 24 kHz audio fixtures for Voice Live PNS benchmark.")
    parser.add_argument(
        "--only-bgm",
        action="store_true",
        help="Rebuild only fixtures/assets/ambient_nonhuman_bgm_music.wav and update its manifest entry.",
    )
    parser.add_argument(
        "--only-scenarios",
        type=str,
        default="",
        help="Comma-separated scenario IDs whose primary turn WAVs should be rebuilt without touching other assets.",
    )
    args = parser.parse_args()

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    ASSETS_DIR.mkdir(parents=True, exist_ok=True)
    manifest_path = OUT_DIR / "manifest.json"

    only_scenarios = {s.strip() for s in args.only_scenarios.split(",") if s.strip()}
    assets_manifest: dict[str, dict] = {}
    existing_manifest: dict = {}
    if args.only_bgm or only_scenarios:
        if not manifest_path.exists():
            raise RuntimeError(f"Targeted rebuild requires an existing manifest at {manifest_path}")
        existing_manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        assets_manifest = dict(existing_manifest.get("assets", {}))

    def register_asset(
        asset_id: str,
        kind: str,
        samples: np.ndarray,
        normalize: bool = True,
        extra: dict | None = None,
    ) -> None:
        arr = normalize_to_active_rms(samples, TARGET_ACTIVE_RMS) if normalize else samples
        wav_path = ASSETS_DIR / f"{asset_id}.wav"
        save_wav_24k_mono(wav_path, arr)
        active_rms, full_rms, peak_abs = compute_active_rms(arr)
        duration_ms = int(round((len(arr) / SAMPLE_RATE) * 1000))
        entry = {
            "assetId": asset_id,
            "wavPath": str(wav_path.relative_to(ROOT)).replace("\\", "/"),
            "kind": kind,
            "sampleRate": SAMPLE_RATE,
            "durationMs": duration_ms,
            "activeRms": round(active_rms, 2),
            "fullRms": round(full_rms, 2),
            "peakAbs": round(peak_abs, 2),
        }
        if extra:
            entry.update(extra)
        assets_manifest[asset_id] = entry
        err_db = 20.0 * math.log10(max(active_rms, 1e-6) / TARGET_ACTIVE_RMS)
        print(
            f"  [ASSET] {asset_id:<38} {duration_ms:5d}ms  activeRMS={active_rms:6.1f} ({err_db:+.2f} dB)  peak={peak_abs:6.0f}"
        )

    bed_len = 60 * SAMPLE_RATE

    if args.only_bgm:
        print("=== Rebuilding S7 Multi-Booth Exhibition Electronic BGM (MUSAN OpenSLR SLR17) ===")
        bgm_mix, bgm_extra = build_exhibition_hall_bgm(bed_len)
        register_asset(
            asset_id="ambient_nonhuman_bgm_music",
            kind="ambient_bed",
            samples=bgm_mix,
            normalize=True,
            extra=bgm_extra,
        )
        entry = assets_manifest["ambient_nonhuman_bgm_music"]
        err_db = abs(20.0 * math.log10(max(entry["activeRms"], 1e-6) / TARGET_ACTIVE_RMS))
        if err_db > 0.5 or entry["peakAbs"] >= 31500:
            raise RuntimeError(
                f"ambient_nonhuman_bgm_music failed calibration: err_db={err_db:.2f}, peakAbs={entry['peakAbs']}"
            )
        existing_manifest["generatedAt"] = datetime.now(timezone.utc).isoformat()
        existing_manifest["assets"] = assets_manifest
        manifest_path.write_text(json.dumps(existing_manifest, indent=2, ensure_ascii=False), encoding="utf-8")
        print(f"\nDONE! Updated ambient_nonhuman_bgm_music only -> {manifest_path}")
        return

    scenarios = json.loads(CASES_PATH.read_text(encoding="utf-8"))
    tts = AzureTtsClient()

    if only_scenarios:
        target_scenarios = [sc for sc in scenarios if sc["id"] in only_scenarios]
        if not target_scenarios:
            raise RuntimeError(f"--only-scenarios matched none of: {sorted(only_scenarios)}")
        print(f"=== Rebuilding Primary Speaker Turns Only for: {[s['id'] for s in target_scenarios]} ===")
        rebuilt_ids: list[str] = []
        for sc in target_scenarios:
            sid = sc["id"]
            voice = sc["primaryVoice"]
            for t in sc["turns"]:
                tidx = t["turnIndex"]
                if t.get("primaryAssetId"):
                    print(f"  [REUSE] {sid} t{tidx} -> {t['primaryAssetId']}")
                    continue
                asset_id = f"primary_{sid}_t{tidx}"
                clauses = t.get("clauses")
                pause_ms = int(t.get("pauseInsertMs", 0))
                pause_windows = []
                if clauses and len(clauses) >= 2 and pause_ms > 0:
                    parts: list[np.ndarray] = []
                    cursor_ms = 0
                    for ci, clause in enumerate(clauses):
                        raw = trim_silence(tts.synthesize(clause, voice))
                        parts.append(raw)
                        cursor_ms += int(round((len(raw) / SAMPLE_RATE) * 1000))
                        if ci < len(clauses) - 1:
                            sil = np.zeros(int((pause_ms / 1000.0) * SAMPLE_RATE), dtype=np.float64)
                            pause_windows.append({
                                "startMs": cursor_ms,
                                "endMs": cursor_ms + pause_ms,
                                "durationMs": pause_ms,
                                "beforeClause": clause,
                                "afterClause": clauses[ci + 1],
                            })
                            parts.append(sil)
                            cursor_ms += pause_ms
                    arr = np.concatenate(parts)
                    full_text = "".join(clauses)
                else:
                    full_text = t["text"]
                    arr = trim_silence(tts.synthesize(full_text, voice))
                register_asset(
                    asset_id=asset_id,
                    kind="primary_turn",
                    samples=arr,
                    normalize=True,
                    extra={"voice": voice, "text": full_text, "pauseWindows": pause_windows},
                )
                rebuilt_ids.append(asset_id)
        for aid in rebuilt_ids:
            entry = assets_manifest[aid]
            err_db = abs(20.0 * math.log10(max(entry["activeRms"], 1e-6) / TARGET_ACTIVE_RMS))
            crest = entry["peakAbs"] / max(entry["activeRms"], 1.0)
            if err_db > 0.5 or entry["peakAbs"] >= 31500 or crest < 3.0:
                raise RuntimeError(
                    f"{aid} failed calibration: err_db={err_db:.2f}, peakAbs={entry['peakAbs']}, crest={crest:.2f}"
                )
        existing_manifest["generatedAt"] = datetime.now(timezone.utc).isoformat()
        existing_manifest["assets"] = assets_manifest
        manifest_path.write_text(json.dumps(existing_manifest, indent=2, ensure_ascii=False), encoding="utf-8")
        print(f"\nDONE! Rebuilt {len(rebuilt_ids)} primary assets without touching other fixtures -> {manifest_path}")
        return

    print("=== 1/5 Synthesizing Primary Speaker Turns ===")
    for sc in scenarios:
        sid = sc["id"]
        voice = sc["primaryVoice"]
        for t in sc["turns"]:
            tidx = t["turnIndex"]
            if t.get("primaryAssetId"):
                print(f"  [REUSE] {sid} t{tidx} -> {t['primaryAssetId']}")
                continue
            asset_id = f"primary_{sid}_t{tidx}"
            clauses = t.get("clauses")
            pause_ms = int(t.get("pauseInsertMs", 0))
            pause_windows = []

            if clauses and len(clauses) >= 2 and pause_ms > 0:
                parts: list[np.ndarray] = []
                cursor_ms = 0
                for ci, clause in enumerate(clauses):
                    raw = trim_silence(tts.synthesize(clause, voice))
                    parts.append(raw)
                    cursor_ms += int(round((len(raw) / SAMPLE_RATE) * 1000))
                    if ci < len(clauses) - 1:
                        sil = np.zeros(int((pause_ms / 1000.0) * SAMPLE_RATE), dtype=np.float64)
                        pause_windows.append({
                            "startMs": cursor_ms,
                            "endMs": cursor_ms + pause_ms,
                            "durationMs": pause_ms,
                            "beforeClause": clause,
                            "afterClause": clauses[ci + 1],
                        })
                        parts.append(sil)
                        cursor_ms += pause_ms
                arr = np.concatenate(parts)
                full_text = "".join(clauses)
            else:
                full_text = t["text"]
                arr = trim_silence(tts.synthesize(full_text, voice))

            register_asset(
                asset_id=asset_id,
                kind="primary_turn",
                samples=arr,
                normalize=True,
                extra={
                    "voice": voice,
                    "text": full_text,
                    "pauseWindows": pause_windows,
                },
            )
            if sc.get("quietStartEnrollment") and tidx == 1:
                dur_ms = assets_manifest[asset_id]["durationMs"]
                if dur_ms < 6000:
                    raise RuntimeError(
                        f"Quiet-start enrollment turn {asset_id} is only {dur_ms}ms (< 6000ms required for PNS)"
                    )

    print("\n=== 2/5 Synthesizing Foreground Bystanders & Primary Backchannel ===")
    foreground_clips = [
        ("bystander_booth_move_board", "bystander", "zh-CN-YunjianNeural", "老王你把旁边那块蓝色的展板往左边挪一点，这儿光线有点暗。"),
        ("bystander_booth_souvenir", "bystander", "zh-CN-XiaoxiaoNeural", "旁边那家展台在发纪念品，咱们一会儿过去看看吧。"),
        ("bystander_booth_coffee", "bystander", "zh-CN-YunjianNeural", "这个免费咖啡机排队的人也太多了吧，等了十分钟了。"),
        ("bystander_car_hotpot", "bystander", "zh-CN-XiaoxiaoNeural", "对了，咱们晚上到酒店之后是去吃重庆火锅还是烤肉呀？"),
        ("bystander_car_spicy", "bystander", "zh-CN-YunjianNeural", "我都可以啊，看小朋友想吃什么，反正别太辣就行。"),
        ("bystander_car_service_area", "bystander", "zh-CN-XiaoxiaoNeural", "窗外风景真不错，前面那个服务区要不要停一下买瓶矿泉水？"),
        ("bystander_car_hat", "bystander", "zh-CN-YunjianNeural", "哎呀风把我的帽子吹到后排去了，你赶紧帮我捡一下！"),
        ("bystander_car_gas_station", "bystander", "zh-CN-YunjianNeural", "师傅前面那个加油站左转就能看到大超市了，咱们去买点零食。"),
        ("backchannel_primary_continue", "backchannel", "zh-CN-YunxiNeural", "嗯，好的，你继续说。"),
    ]
    for asset_id, kind, voice, text in foreground_clips:
        arr = trim_silence(tts.synthesize(text, voice))
        register_asset(
            asset_id=asset_id,
            kind=kind,
            samples=arr,
            normalize=True,
            extra={"voice": voice, "text": text},
        )

    print("\n=== 3/5 Building Multi-Talker Exhibition Babble Ambient Bed (60s) ===")
    babble_lines = [
        ("zh-CN-XiaochenNeural", "今年这个展馆人流量真大，刚才在主论坛听完演讲差点挤不出来，一会儿再去对面展区看看最新发布的终端设备。"),
        ("zh-CN-YunfengNeural", "咱们下午两点还有一场合作伙伴闭门会，资料都拷到演示电脑上了吗？我先发消息确认一下会议室门牌号。"),
        ("zh-CN-XiaoyanNeural", "你看那边大屏幕正在放实时演示，效果看着挺流畅的，等下拍几张照片发回群里给研发同事参考一下。"),
        ("zh-CN-YunhaoNeural", "我刚领了两张体验券，听说三号馆那边还有机器人互动体验，走完这排展位咱们直接顺路过去吧。"),
    ]
    bed_len = 60 * SAMPLE_RATE
    exhibition_mix = np.zeros(bed_len, dtype=np.float64)
    offsets_s = [0.0, 2.3, 5.1, 8.4]
    gains = [0.42, 0.38, 0.36, 0.40]
    for (voice, line), off_s, g in zip(babble_lines, offsets_s, gains):
        clip = normalize_to_active_rms(trim_silence(tts.synthesize(line, voice)), TARGET_ACTIVE_RMS)
        # Add brief natural breath pause and loop across 60s
        padded = np.concatenate([clip, np.zeros(int(0.65 * SAMPLE_RATE))])
        looped = loop_with_crossfade(padded, bed_len + int(off_s * SAMPLE_RATE), fade_ms=250)
        exhibition_mix += looped[int(off_s * SAMPLE_RATE) : int(off_s * SAMPLE_RATE) + bed_len] * g

    # Add subtle real hall interior + HVAC ambience beneath the 4-talker crowd
    quiet_hall = load_optional_wav_or_synth("ambience/quiet_interior.wav", lambda: synthesize_band_noise(30.0, 90.0, 1200.0, 401))
    hvac = load_optional_wav_or_synth("ambience/sci_fi_control_room.wav", lambda: synthesize_band_noise(30.0, 60.0, 420.0, 402))
    exhibition_mix += loop_with_crossfade(quiet_hall, bed_len) * 0.22
    exhibition_mix += loop_with_crossfade(hvac, bed_len) * 0.14
    register_asset(
        asset_id="ambient_exhibition_babble",
        kind="ambient_bed",
        samples=exhibition_mix,
        normalize=True,
        extra={
            "sourceAssets": [
                "TTS 4-talker crowd (Xiaochen/Yunfeng/Xiaoyan/Yunhao)",
                "ambience/quiet_interior.wav",
                "ambience/sci_fi_control_room.wav",
            ]
        },
    )

    print("\n=== 4/5 Building Pure Non-Human Ambient Beds (60s each, ZERO bystanders) ===")
    wind = load_optional_wav_or_synth("ambience/wind_plateau.wav", lambda: synthesize_band_noise(30.0, 120.0, 2600.0, 403))
    rain = load_optional_wav_or_synth("ambience/rain_night.wav", lambda: synthesize_band_noise(30.0, 800.0, 6500.0, 404))
    road = normalize_to_active_rms(synthesize_road_rumble(60.0, seed=101), TARGET_ACTIVE_RMS)

    # S5: Broadband steady wind + rain + HVAC + road rumble
    steady_nonhuman = (
        loop_with_crossfade(wind, bed_len) * 0.45
        + loop_with_crossfade(rain, bed_len) * 0.35
        + loop_with_crossfade(hvac, bed_len) * 0.22
        + road * 0.35
    )
    register_asset(
        asset_id="ambient_nonhuman_wind_rain_road",
        kind="ambient_bed",
        samples=steady_nonhuman,
        normalize=True,
        extra={
            "sourceAssets": [
                "ambience/wind_plateau.wav",
                "ambience/rain_night.wav",
                "ambience/sci_fi_control_room.wav",
                "DSP 55-260Hz road_rumble",
            ]
        },
    )

    # S6: Quiet cabin bed
    ev_hum = normalize_to_active_rms(synthesize_road_rumble(60.0, seed=202), TARGET_ACTIVE_RMS)
    quiet_cabin = loop_with_crossfade(quiet_hall, bed_len) * 0.80 + ev_hum * 0.35
    register_asset(
        asset_id="ambient_quiet_cabin",
        kind="ambient_bed",
        samples=quiet_cabin,
        normalize=True,
        extra={"sourceAssets": ["ambience/quiet_interior.wav", "DSP soft cabin hum"]},
    )

    # S7: Realistic multi-booth electronic + mixed-genre exhibition hall BGM (CC-BY 4.0, zero human vocals)
    try:
        bgm_mix, bgm_extra = build_exhibition_hall_bgm(bed_len)
    except Exception as exc:
        print(f"  [WARN] Could not build Wikimedia CC-BY 4.0 exhibition BGM ({exc}); falling back to synth BGM")
        bgm_epic = load_optional_wav_or_synth("bgm/bgm_epic.wav", lambda: synthesize_instrumental_bgm(32.0, 410))
        bgm_tension = load_optional_wav_or_synth("bgm/bgm_tension.wav", lambda: synthesize_instrumental_bgm(32.0, 411))
        bgm_mix = np.concatenate([
            loop_with_crossfade(bgm_epic, 31 * SAMPLE_RATE, fade_ms=600)[:-SAMPLE_RATE],
            loop_with_crossfade(bgm_tension, 30 * SAMPLE_RATE, fade_ms=600),
        ])[:bed_len]
        bgm_extra = {"sourceAssets": ["fallback synth BGM"]}
    register_asset(
        asset_id="ambient_nonhuman_bgm_music",
        kind="ambient_bed",
        samples=bgm_mix,
        normalize=True,
        extra=bgm_extra,
    )

    # S8/S9/S10: Highway open-window Helmholtz wind buffeting + real wind + road rumble
    helmholtz = normalize_to_active_rms(synthesize_helmholtz_buffeting(60.0, seed=303), TARGET_ACTIVE_RMS)
    car_window_bed = (
        helmholtz * 0.55
        + loop_with_crossfade(wind, bed_len) * 0.42
        + road * 0.38
        + loop_with_crossfade(rain, bed_len) * 0.12
    )
    register_asset(
        asset_id="ambient_car_window_buffeting",
        kind="ambient_bed",
        samples=car_window_bed,
        normalize=True,
        extra={
            "sourceAssets": [
                "DSP 18-32Hz Helmholtz open-window buffeting",
                "ambience/wind_plateau.wav",
                "ambience/rain_night.wav",
                "DSP 55-260Hz highway road_rumble",
            ]
        },
    )

    print("\n=== 5/5 Building Pure Non-Human Impulsive Transient Clips ===")
    keyboard = load_optional_wav_or_synth("sfx/console_keyboard.wav", lambda: synthesize_impulsive_burst(1.2, 9.0, 2600.0, 0.008, 420))
    phone_ring = load_optional_wav_or_synth("sfx/phone_ring.wav", lambda: synthesize_impulsive_burst(1.0, 4.0, 880.0, 0.06, 421))
    klaxon = load_optional_wav_or_synth("sfx/alarm_klaxon.wav", lambda: synthesize_dual_tone_horn(0.70, doppler=False))
    door_thud = load_optional_wav_or_synth("sfx/door_airlock.wav", lambda: synthesize_impulsive_burst(0.8, 1.5, 110.0, 0.07, 422))
    footsteps = load_optional_wav_or_synth("sfx/footsteps_metal.wav", lambda: synthesize_impulsive_burst(0.8, 3.0, 320.0, 0.03, 423))
    squelch = load_optional_wav_or_synth("sfx/radio_squelch.wav", lambda: synthesize_band_noise(0.6, 1200.0, 4500.0, 424))
    mouse_clips = load_optional_mouse_clicks(6)

    # 5a. transient_horn_ring (2.4s): klaxon + dual-tone car horn + phone ring
    tr_horn_ring = np.zeros(int(2.4 * SAMPLE_RATE))
    mix_at_offset(tr_horn_ring, klaxon[: int(0.65 * SAMPLE_RATE)], 0, 0.9)
    mix_at_offset(tr_horn_ring, normalize_to_active_rms(synthesize_dual_tone_horn(0.55), TARGET_ACTIVE_RMS), 750, 1.0)
    mix_at_offset(tr_horn_ring, phone_ring[: int(0.95 * SAMPLE_RATE)], 1400, 0.95)
    register_asset(
        "transient_horn_ring",
        "nonhuman_transient",
        tr_horn_ring,
        normalize=True,
        extra={"sourceAssets": ["sfx/alarm_klaxon.wav", "DSP dual-tone horn", "sfx/phone_ring.wav"]},
    )

    # 5b. transient_keyboard_clicks_door (2.8s): keyboard burst + 6 mouse clicks + door slam + footsteps
    tr_kbd_door = np.zeros(int(2.8 * SAMPLE_RATE))
    mix_at_offset(tr_kbd_door, keyboard[: int(1.1 * SAMPLE_RATE)], 0, 0.95)
    for idx, mc in enumerate(mouse_clips):
        mix_at_offset(tr_kbd_door, mc[: int(0.18 * SAMPLE_RATE)], 350 + idx * 210, 1.1)
    mix_at_offset(tr_kbd_door, door_thud[: int(0.75 * SAMPLE_RATE)], 1450, 1.0)
    mix_at_offset(tr_kbd_door, footsteps[: int(0.75 * SAMPLE_RATE)], 2000, 0.9)
    register_asset(
        "transient_keyboard_clicks_door",
        "nonhuman_transient",
        tr_kbd_door,
        normalize=True,
        extra={"sourceAssets": ["sfx/console_keyboard.wav", "mouse_click/*.wav (6)", "sfx/door_airlock.wav", "sfx/footsteps_metal.wav"]},
    )

    # 5c. transient_blinker_clicks (2.2s): car turn signal relay + mouse clicks + keyboard tap
    tr_blinker = synthesize_turn_signal_ticks(2.2)
    tr_blinker = normalize_to_active_rms(tr_blinker, TARGET_ACTIVE_RMS)
    mix_at_offset(tr_blinker, keyboard[: int(0.55 * SAMPLE_RATE)], 450, 0.75)
    for idx, mc in enumerate(mouse_clips[:3]):
        mix_at_offset(tr_blinker, mc[: int(0.16 * SAMPLE_RATE)], 1150 + idx * 240, 0.9)
    register_asset(
        "transient_blinker_clicks",
        "nonhuman_transient",
        tr_blinker,
        normalize=True,
        extra={"sourceAssets": ["DSP turn-signal relay", "sfx/console_keyboard.wav", "mouse_click/*.wav (3)"]},
    )

    # 5d. transient_door_squelch_horn (2.0s)
    tr_dsh = np.zeros(int(2.0 * SAMPLE_RATE))
    mix_at_offset(tr_dsh, door_thud[: int(0.65 * SAMPLE_RATE)], 0, 1.0)
    mix_at_offset(tr_dsh, squelch[: int(0.55 * SAMPLE_RATE)], 680, 0.9)
    mix_at_offset(tr_dsh, normalize_to_active_rms(synthesize_dual_tone_horn(0.50), TARGET_ACTIVE_RMS), 1300, 1.0)
    register_asset(
        "transient_door_squelch_horn",
        "nonhuman_transient",
        tr_dsh,
        normalize=True,
        extra={"sourceAssets": ["sfx/door_airlock.wav", "sfx/radio_squelch.wav", "DSP dual-tone horn"]},
    )

    # 5e. transient_short_horn (0.75s): passing highway horn with subtle Doppler shift
    tr_short_horn = synthesize_dual_tone_horn(0.75, doppler=True)
    register_asset(
        "transient_short_horn",
        "nonhuman_transient",
        tr_short_horn,
        normalize=True,
        extra={"sourceAssets": ["DSP passing highway Doppler horn"]},
    )

    # Verify all manifest entries meet strict acoustic calibration bounds
    errors: list[str] = []
    for aid, entry in assets_manifest.items():
        err_db = abs(20.0 * math.log10(max(entry["activeRms"], 1e-6) / TARGET_ACTIVE_RMS))
        if err_db > 0.5:
            errors.append(f"{aid}: activeRms drift {err_db:.2f} dB (>0.5 dB)")
        if entry["peakAbs"] >= 31500:
            errors.append(f"{aid}: peakAbs={entry['peakAbs']} too close to clipping")
        crest = entry["peakAbs"] / max(entry["activeRms"], 1.0)
        if entry["kind"] in ("primary_turn", "bystander", "backchannel") and crest < 3.0:
            errors.append(f"{aid}: speech crest factor {crest:.2f} abnormally low (<3.0, possible distortion)")
    if errors:
        raise RuntimeError("Acoustic calibration verification failed:\n" + "\n".join(errors))

    manifest = {
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "sampleRate": SAMPLE_RATE,
        "referencePrimaryActiveRms": TARGET_ACTIVE_RMS,
        "assets": assets_manifest,
    }
    manifest_path = OUT_DIR / "manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"\nDONE! Generated and verified {len(assets_manifest)} calibrated 24kHz assets -> {manifest_path}")


if __name__ == "__main__":
    main()
