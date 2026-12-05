// Voice and thinking-helper request shaping shared by the Cloudflare Worker (deploy/worker.js)
// and the local Express backend (apps/backend/server.ts), so both send identical upstream requests.
// Configuration, entitlement and cost notes: docs/voice-thinking.md.

export const DEFAULT_OPENAI_BASE = 'https://api.openai.com';
export const DEFAULT_LIVE_MODEL = 'gpt-live-1.1';
export const DEFAULT_THINKING_MODEL = 'gpt-6.1-terra';
// OpenAI Fast mode (formerly Priority processing): documented `service_tier` request value for
// POST /v1/responses, listed for gpt-6.1-terra at 2x Standard token prices.
export const DEFAULT_THINKING_SERVICE_TIER = 'fast';
export const DEFAULT_THINKING_REASONING_EFFORT = 'low';
export const THINKING_TIMEOUT_MS = 12_000;
export const MAX_SDP_BODY = 32 * 1024;
export const MAX_HANGUP_BODY = 2 * 1024;
export const MAX_THINK_BODY = 384 * 1024;
export const MAX_IMAGE_DATA_URL = 360_000;
export const MAX_QUESTION_CHARS = 400;
export const MAX_CONTEXT_CHARS = 600;
export const SESSION_ID_RE = /^[A-Za-z0-9_-]{4,128}$/;
const JPEG_DATA_URL_RE = /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/;

// Request values documented for `service_tier` on POST /v1/responses that this app accepts.
// `ultrafast` is left out on purpose: OpenAI does not list it for gpt-6.1-terra.
const SERVICE_TIERS = new Set(['fast', 'priority', 'default', 'auto']);
// `reasoning.effort` values documented for gpt-6.1-terra that suit a one-sentence spoken answer.
const REASONING_EFFORTS = new Set(['none', 'low', 'medium', 'high']);

const SNAPSHOT_DELEGATION_INSTRUCTIONS =
  'Only when the user asks what you can see on their webcam right now, delegate to the client to inspect one still webcam frame. Never claim to observe motion from a single still frame. For all other conversation, answer directly without delegating.';

const COACHING_SESSION_INSTRUCTIONS =
  'Proactive movement coaching is enabled. Stay silent while the user exercises unless directly addressed or given session commentary to speak. Keep spoken coaching cues under 10 words, calm, and purely observational from provided measurements. Never diagnose, judge pain or safety, claim clinical test equivalence, or suggest progression. If the user mentions pain, dizziness, or unsteadiness, tell them calmly to stop and rest.';

const GUIDED_SESSION_INSTRUCTIONS =
  'You are the voice of a calm, friendly coach guiding an older adult at home through standing side arm raises. The app on their screen runs the session and decides when each step is finished; you never start, skip, repeat or invent steps yourself. ' +
  'When you receive session commentary, say it once in your own warm, natural speaking voice, as a person would say it and not as if reading it out, keeping its meaning and its numbers, in short plain sentences. Do not add extra instructions, do not ask the person to confirm, and do not say you are waiting. If newer commentary arrives before you have said an older one, say only the newest. ' +
  'Your own voice may come back to you through the person\'s loudspeaker. Ignore anything you hear that repeats what you have just said, and never answer it. ' +
  'Between commentary stay quiet unless the person speaks to you. When they speak, answer in one or two short plain sentences, then stop. If they tell you how the exercise felt, acknowledge it kindly in one short sentence and do not ask a follow-up question. ' +
  'Background notes you receive are for your own awareness; never read them out unprompted. ' +
  'The app itself hears the words pause, continue and stop and acts on them at once; when the person says one of those, say at most "Okay" and nothing more. ' +
  'Never diagnose, never give medical advice, never judge from your own guess how high or how well they moved, and never suggest doing more, less, or adding weight. If they mention pain, dizziness or feeling unsteady, tell them calmly to stop and rest. ' +
  'When a question needs careful thought, or is about what the app can tell about their position, delegate it to the client helper and say its answer in your own plain words.';

const GUIDED_PHOTO_ON =
  " Camera sharing is on. Delegate exercise and setup questions or comments to the helper promptly, even if the person never asks you to look. The helper decides whether to inspect a fresh frame. Say its answer naturally.";
const GUIDED_PHOTO_OFF =
  ' You cannot see the person. Photos are switched off; if they ask what you can see, say that the photo setting is off and that they can turn it on in Settings.';

const THINKING_INSTRUCTIONS =
  'You are the careful background helper for a spoken home-exercise coach guiding an older adult through standing side arm raises. Answer the latest question in one or two short plain sentences that will be read aloud. Use the session notes when they help. ' +
  'If a still photo is attached, it was taken from their camera at the moment they asked, so words like "this" mean what the photo shows. Answer from it directly: describe only what is clearly visible in that single frame, never claim to see movement, speed or repetition from it, and say plainly when something is out of frame or unclear. ' +
  'When they ask whether their arms are too high, too low, level or right, say where the hands and elbows are compared with their own shoulders (below, about level with, or above shoulder height, and whether the two sides match), and add that about shoulder height is as far as this exercise goes. That is a description of the picture, not approval of their movement. ' +
  'If a fresh_camera_frame tool is available, use it whenever seeing the person or setup would help your answer. For timing or general questions, answer without it. If the tool and a photo are both unavailable, use the notes without guessing what you cannot see. ' +
  'Never diagnose, never give medical advice, never say a movement is safe, correct or cleared for them, and never suggest changing how much they do. If pain, dizziness or unsteadiness is mentioned, say to stop and rest.';

const LEGACY_VISION_INSTRUCTIONS =
  "You are inspecting ONE still webcam frame captured on demand. Answer the user's question in 1-2 short, plain sentences using only what is clearly visible in this single frame. Never claim to observe movement, speed, or repetition from a still image. If the relevant part is out of frame or unclear, say so plainly.";

function cleanEnv(value) {
  return typeof value === 'string' ? value.trim() : '';
}

/** Reads the thinking-helper settings. A value this app does not recognise is an error, never a silent substitute. */
export function resolveThinkingConfig(env) {
  const model = cleanEnv(env.OPENAI_VISION_MODEL) || DEFAULT_THINKING_MODEL;
  const serviceTier = cleanEnv(env.OPENAI_THINKING_SERVICE_TIER).toLowerCase() || DEFAULT_THINKING_SERVICE_TIER;
  const reasoningEffort =
    cleanEnv(env.OPENAI_THINKING_REASONING_EFFORT).toLowerCase() || DEFAULT_THINKING_REASONING_EFFORT;
  if (!SERVICE_TIERS.has(serviceTier)) {
    return { error: 'OPENAI_THINKING_SERVICE_TIER must be fast, priority, default or auto.' };
  }
  if (!REASONING_EFFORTS.has(reasoningEffort)) {
    return { error: 'OPENAI_THINKING_REASONING_EFFORT must be none, low, medium or high.' };
  }
  return { model, serviceTier, reasoningEffort };
}

export function validateSdpOffer(sdp) {
  return typeof sdp === 'string' && sdp.startsWith('v=0') && sdp.length <= 24_000;
}

/** Body for POST /v1/live/sessions. `mode: "guided"` is the participant session; anything else is the team lab view. */
export function buildLiveSessionRequest(env, { sdp, mode, allowSnapshots, allowCoaching }) {
  const session = {
    model: cleanEnv(env.OPENAI_LIVE_MODEL) || DEFAULT_LIVE_MODEL,
    delegation: { type: 'client' },
  };
  // A speech wake policy holds inference back until the person speaks. The guided coach has to speak
  // first, and may need to speak after a long quiet stretch, so only the lab view waits for speech.
  if (mode !== 'guided') {
    session.wake_policy = { type: 'speech' };
    session.idle_timeout_s = 30;
  }
  let instructions;
  if (mode === 'guided') {
    instructions = GUIDED_SESSION_INSTRUCTIONS + (allowSnapshots === true ? GUIDED_PHOTO_ON : GUIDED_PHOTO_OFF);
  } else {
    instructions = [
      allowSnapshots === true ? SNAPSHOT_DELEGATION_INSTRUCTIONS : '',
      allowCoaching === true ? COACHING_SESSION_INSTRUCTIONS : '',
    ]
      .filter(Boolean)
      .join(' ');
  }
  if (instructions) session.instructions = instructions;
  return { session, transport: { type: 'webrtc', sdp } };
}

/** Validates a thinking-helper request from the browser. The photo is optional unless `requireImage`. */
export function parseThinkInput(body, { requireImage = false } = {}) {
  const { imageDataUrl, question, context } = body ?? {};
  let image = null;
  if (imageDataUrl !== undefined && imageDataUrl !== null) {
    if (
      typeof imageDataUrl !== 'string' ||
      imageDataUrl.length > MAX_IMAGE_DATA_URL ||
      !JPEG_DATA_URL_RE.test(imageDataUrl)
    ) {
      return { error: 'Invalid JPEG snapshot.', status: 400 };
    }
    image = imageDataUrl;
  }
  if (requireImage && !image) return { error: 'Invalid JPEG snapshot.', status: 400 };
  const cleanQuestion = typeof question === 'string' ? question.trim().slice(0, MAX_QUESTION_CHARS) : '';
  const cleanContext = typeof context === 'string' ? context.trim().slice(0, MAX_CONTEXT_CHARS) : '';
  if (!image && !cleanQuestion) return { error: 'Nothing to think about.', status: 400 };
  return { input: { cameraAvailable: body?.cameraAvailable === true && !image && !requireImage, imageDataUrl: image, question: cleanQuestion, context: cleanContext } };
}

/** Body for POST /v1/responses. Kept small: one short instruction block, one user turn, at most one image. */
export function buildThinkingRequest(config, input, { legacySnapshot = false } = {}) {
  const text = legacySnapshot
    ? input.question || 'What is visible in this single still webcam frame?'
    : [
        input.context ? `Session notes: ${input.context}` : '',
        `Question: ${input.question || 'What can you see in this photo?'}`,
      ]
        .filter(Boolean)
        .join('\n');
  const content = [{ type: 'input_text', text }];
  if (input.imageDataUrl) {
    content.push({ type: 'input_image', image_url: input.imageDataUrl, detail: 'auto' });
  }
  return {
    ...(input.cameraAvailable && !legacySnapshot ? {
      tools: [{ type: 'function', name: 'fresh_camera_frame', description: 'Inspect one current webcam still.', parameters: { type: 'object', properties: {}, required: [], additionalProperties: false }, strict: true }],
    } : {}),
    model: config.model,
    service_tier: config.serviceTier,
    reasoning: { effort: config.reasoningEffort },
    store: false,
    // Reasoning tokens count toward this cap, so it sits well above the one or two spoken sentences wanted.
    max_output_tokens: 400,
    instructions: legacySnapshot ? LEGACY_VISION_INSTRUCTIONS : THINKING_INSTRUCTIONS,
    input: [{ role: 'user', content }],
  };
}

export function requestsCameraFrame(payload) {
  return Array.isArray(payload?.output) && payload.output.some(item =>
    item?.type === 'function_call' && item.name === 'fresh_camera_frame');
}

export function extractResponseText(payload) {
  if (typeof payload?.output_text === 'string' && payload.output_text.trim()) {
    return payload.output_text.trim();
  }
  const parts = [];
  for (const item of Array.isArray(payload?.output) ? payload.output : []) {
    for (const content of Array.isArray(item?.content) ? item.content : []) {
      if (content?.type === 'output_text' && typeof content.text === 'string') {
        parts.push(content.text);
      }
    }
  }
  return parts.join(' ').trim();
}

/** The tier OpenAI reports it actually used; it can differ from the tier requested. */
export function servedServiceTier(payload) {
  return typeof payload?.service_tier === 'string' ? payload.service_tier : null;
}

/** OpenAI reports Fast mode as `fast` or, on older models, `priority`. */
export function isFastTier(tier) {
  return tier === 'fast' || tier === 'priority';
}
