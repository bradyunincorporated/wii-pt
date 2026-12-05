export const DEFAULT_OPENAI_BASE: string;
export const DEFAULT_LIVE_MODEL: string;
export const DEFAULT_THINKING_MODEL: string;
export const DEFAULT_THINKING_SERVICE_TIER: string;
export const DEFAULT_THINKING_REASONING_EFFORT: string;
export const THINKING_TIMEOUT_MS: number;
export const MAX_SDP_BODY: number;
export const MAX_HANGUP_BODY: number;
export const MAX_THINK_BODY: number;
export const MAX_IMAGE_DATA_URL: number;
export const MAX_QUESTION_CHARS: number;
export const MAX_CONTEXT_CHARS: number;
export const SESSION_ID_RE: RegExp;

export type VoiceEnv = Record<string, string | undefined>;

export interface ThinkingConfig {
  model: string;
  serviceTier: string;
  reasoningEffort: string;
}

export interface ThinkInput {
  cameraAvailable: boolean;
  imageDataUrl: string | null;
  question: string;
  context: string;
}

export function resolveThinkingConfig(env: VoiceEnv): ThinkingConfig | { error: string };
export function validateSdpOffer(sdp: unknown): sdp is string;
export function buildLiveSessionRequest(
  env: VoiceEnv,
  options: { sdp: string; mode?: unknown; allowSnapshots?: unknown; allowCoaching?: unknown },
): Record<string, unknown>;
export function parseThinkInput(
  body: unknown,
  options?: { requireImage?: boolean },
): { input: ThinkInput } | { error: string; status: number };
export function buildThinkingRequest(
  config: ThinkingConfig,
  input: ThinkInput,
  options?: { legacySnapshot?: boolean },
): Record<string, unknown>;
export function requestsCameraFrame(payload: unknown): boolean;
export function extractResponseText(payload: unknown): string;
export function servedServiceTier(payload: unknown): string | null;
export function isFastTier(tier: string | null): boolean;
