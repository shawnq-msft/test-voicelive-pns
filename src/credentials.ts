import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse as parseDotenv } from "dotenv";
import { AzureCliCredential } from "@azure/identity";

export interface VoiceLiveCandidate {
  id: string;
  resourceName: string;
  endpoint: string;
  region: string;
  sourceLabel: string;
  authMode: "api-key" | "entra-id";
  apiKey?: string;
  subscription?: string;
  defaultApiVersions: string[];
  defaultModels: string[];
}

export interface SpeechTtsCandidate {
  id: string;
  ttsUrl: string;
  region: string;
  sourceLabel: string;
  apiKey: string;
}

function readEnvFile(path: string): Record<string, string> {
  if (!existsSync(path)) return {};
  try {
    return parseDotenv(readFileSync(path, "utf-8"));
  } catch {
    return {};
  }
}

function normalizeEndpoint(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, "");
  const u = new URL(trimmed);
  return `${u.protocol}//${u.host}`;
}

export function sanitizeSecretText(input: unknown): string {
  const msg = input instanceof Error ? input.message : String(input);
  return msg
    .replace(/Bearer\s+\S+/gi, "Bearer [redacted]")
    .replace(/(api[-_]?key[=:\s]+)[^\s&"']+/gi, "$1[redacted]")
    .replace(/(Ocp-Apim-Subscription-Key[=:\s]+)[^\s&"']+/gi, "$1[redacted]")
    .replace(/([?&](?:api-key|access_token|authorization)=)[^&\s]*/gi, "$1[redacted]")
    .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, "[redacted-jwt]")
    .slice(0, 2000);
}

/**
 * Discovers Azure Voice Live credentials from `process.env` and workspace `.env`
 * without persisting or printing any secrets.
 *
 * Supported variables:
 *   VOICELIVE_ENDPOINT (or VOICE_LIVE_ENDPOINT) — e.g. https://<your-resource>.cognitiveservices.azure.com
 *   VOICELIVE_API_KEY  (or VOICE_LIVE_API_KEY)  — optional; omit to authenticate via Azure CLI Entra ID
 *   VOICELIVE_REGION                            — optional region label (default: eastus2)
 *   VOICELIVE_API_VERSION                       — optional default API version override
 *   VOICELIVE_MODEL                             — optional default model override
 */
export function discoverVoiceLiveCandidates(workspaceRoot: string): VoiceLiveCandidate[] {
  const candidates: VoiceLiveCandidate[] = [];
  const seen = new Set<string>();

  const pushCandidate = (c: VoiceLiveCandidate) => {
    const key = `${c.endpoint.toLowerCase()}|${c.authMode}`;
    if (seen.has(key)) return;
    seen.add(key);
    candidates.push(c);
  };

  const localEnv = readEnvFile(join(workspaceRoot, ".env"));
  const explicitEndpoint =
    process.env.VOICELIVE_ENDPOINT ??
    process.env.VOICE_LIVE_ENDPOINT ??
    process.env.AZURE_VOICELIVE_ENDPOINT ??
    localEnv.VOICELIVE_ENDPOINT ??
    localEnv.VOICE_LIVE_ENDPOINT ??
    localEnv.AZURE_VOICELIVE_ENDPOINT;
  const explicitKey =
    process.env.VOICELIVE_API_KEY ??
    process.env.VOICE_LIVE_API_KEY ??
    process.env.AZURE_VOICELIVE_API_KEY ??
    localEnv.VOICELIVE_API_KEY ??
    localEnv.VOICE_LIVE_API_KEY ??
    localEnv.AZURE_VOICELIVE_API_KEY;
  const region =
    process.env.VOICELIVE_REGION ??
    localEnv.VOICELIVE_REGION ??
    process.env.AZURE_SPEECH_REGION ??
    localEnv.AZURE_SPEECH_REGION ??
    "eastus2";
  const prefApi = process.env.VOICELIVE_API_VERSION ?? localEnv.VOICELIVE_API_VERSION;
  const prefModel = process.env.VOICELIVE_MODEL ?? localEnv.VOICELIVE_MODEL;

  const defaultApiVersions = Array.from(
    new Set([prefApi, "2026-07-15", "2026-01-01-preview", "2025-10-01"].filter(Boolean) as string[]),
  );
  const defaultModels = Array.from(
    new Set([prefModel, "gpt-realtime-2.1", "gpt-realtime", "gpt-realtime-1.5", "gpt-4.1"].filter(Boolean) as string[]),
  );

  if (explicitEndpoint) {
    const ep = normalizeEndpoint(explicitEndpoint);
    const host = new URL(ep).hostname.split(".")[0] ?? "custom";
    if (explicitKey) {
      pushCandidate({
        id: `env-${host}`,
        resourceName: host,
        endpoint: ep,
        region,
        sourceLabel: "workspace/process env (api-key)",
        authMode: "api-key",
        apiKey: explicitKey,
        defaultApiVersions,
        defaultModels,
      });
    }
    pushCandidate({
      id: `env-${host}-entra`,
      resourceName: host,
      endpoint: ep,
      region,
      sourceLabel: "AzureCliCredential",
      authMode: "entra-id",
      subscription: process.env.VOICELIVE_SUBSCRIPTION || localEnv.VOICELIVE_SUBSCRIPTION || undefined,
      defaultApiVersions,
      defaultModels,
    });
  }

  return candidates;
}

export function discoverSpeechTtsCandidates(workspaceRoot: string): SpeechTtsCandidate[] {
  const out: SpeechTtsCandidate[] = [];
  const localEnv = readEnvFile(join(workspaceRoot, ".env"));
  const speechKey = process.env.AZURE_SPEECH_KEY ?? localEnv.AZURE_SPEECH_KEY;
  const speechRegion = process.env.AZURE_SPEECH_REGION ?? localEnv.AZURE_SPEECH_REGION;
  const speechEndpoint = process.env.AZURE_SPEECH_ENDPOINT ?? localEnv.AZURE_SPEECH_ENDPOINT;

  if (speechKey && speechEndpoint) {
    const ep = normalizeEndpoint(speechEndpoint);
    out.push({
      id: `endpoint-${speechRegion || "custom"}`,
      ttsUrl: `${ep}/tts/cognitiveservices/v1`,
      region: speechRegion || "custom",
      sourceLabel: "workspace/process env (AZURE_SPEECH_ENDPOINT)",
      apiKey: speechKey,
    });
  }

  if (speechKey && speechRegion) {
    out.push({
      id: `regional-${speechRegion}`,
      ttsUrl: `https://${speechRegion}.tts.speech.microsoft.com/cognitiveservices/v1`,
      region: speechRegion,
      sourceLabel: "workspace/process env (AZURE_SPEECH_REGION)",
      apiKey: speechKey,
    });
  }

  return out;
}

export async function buildVoiceLiveAuthHeaders(
  candidate: VoiceLiveCandidate,
): Promise<Record<string, string>> {
  if (candidate.authMode === "api-key") {
    if (!candidate.apiKey) {
      throw new Error(`Candidate ${candidate.id} missing apiKey`);
    }
    return {
      "api-key": candidate.apiKey,
      "x-ms-useragent": "test-voicelive-pns/1.0.0",
    };
  }
  const cred = new AzureCliCredential({ subscription: candidate.subscription });
  let token: string | null = null;
  for (const scope of ["https://ai.azure.com/.default", "https://cognitiveservices.azure.com/.default"]) {
    try {
      const resp = await cred.getToken(scope);
      if (resp?.token) {
        token = resp.token;
        break;
      }
    } catch {
      // try next scope
    }
  }
  if (!token) {
    throw new Error(`Failed to acquire Entra ID token for ${candidate.id}`);
  }
  return {
    Authorization: `Bearer ${token}`,
    "x-ms-useragent": "test-voicelive-pns/1.0.0",
  };
}

export function buildVoiceLiveWsUrl(endpoint: string, apiVersion: string, model: string): string {
  const u = new URL(endpoint);
  u.protocol = u.protocol === "https:" ? "wss:" : "ws:";
  u.pathname = "/voice-live/realtime";
  u.searchParams.set("api-version", apiVersion);
  u.searchParams.set("model", model);
  return u.toString();
}
