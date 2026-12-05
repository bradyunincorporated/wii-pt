import express from "express";
import { Effect } from "effect";
import { resolve } from "node:path";

const DEFAULT_OPENAI_BASE = "https://api.openai.com";
const DEFAULT_LIVE_MODEL = "gpt-live-1.1";
const DEFAULT_VISION_MODEL = "gpt-6.1-terra";
const MAX_IMAGE_DATA_URL = 360_000;
const SESSION_ID_RE = /^[A-Za-z0-9_-]{4,128}$/;
const JPEG_DATA_URL_RE = /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/;

const SNAPSHOT_DELEGATION_INSTRUCTIONS =
  "Only when the user asks what you can see on their webcam right now, delegate to the client to inspect one still webcam frame. Never claim to observe motion from a single still frame. For all other conversation, answer directly without delegating.";

const COACHING_SESSION_INSTRUCTIONS =
  "Proactive movement coaching is enabled. Stay silent while the user exercises unless directly addressed or given session commentary to speak. Keep spoken coaching cues under 10 words, calm, and purely observational from provided measurements. Never diagnose, judge pain or safety, claim clinical test equivalence, or suggest progression. If the user mentions pain, dizziness, or unsteadiness, tell them calmly to stop and rest.";

const VISION_INSTRUCTIONS =
  "You are inspecting ONE still webcam frame captured on demand. Answer the user's question in 1-2 short, plain sentences using only what is clearly visible in this single frame. Never claim to observe movement, speed, or repetition from a still image. If the relevant part is out of frame or unclear, say so plainly.";

const app = express();
const health = Effect.succeed({ status: "ok" });

// Lightweight per-IP sliding-window rate limit for local dev parity (20 voice calls/snapshots per 60s).
const rateBuckets = new Map<string, number[]>();
function allowVoiceRequest(ip: string): boolean {
  const now = Date.now();
  const windowStart = now - 60_000;
  const recent = (rateBuckets.get(ip) ?? []).filter((ts) => ts > windowStart);
  if (recent.length >= 20) {
    rateBuckets.set(ip, recent);
    return false;
  }
  recent.push(now);
  rateBuckets.set(ip, recent);
  return true;
}

function extractResponseText(payload: unknown): string {
  const obj = payload as { output_text?: unknown; output?: Array<{ content?: Array<{ type?: unknown; text?: unknown }> }> } | null;
  if (typeof obj?.output_text === "string" && obj.output_text.trim()) {
    return obj.output_text.trim();
  }
  const parts: string[] = [];
  for (const item of Array.isArray(obj?.output) ? obj.output : []) {
    for (const content of Array.isArray(item?.content) ? item.content : []) {
      if (content?.type === "output_text" && typeof content.text === "string") {
        parts.push(content.text);
      }
    }
  }
  return parts.join(" ").trim();
}

function openaiBase(): string {
  return (process.env.OPENAI_API_BASE || DEFAULT_OPENAI_BASE).replace(/\/+$/, "");
}

app.use("/api/voice", (_req, res, next) => {
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  next();
});

app.get("/api/health", (_req, res) => {
  res.json(Effect.runSync(health));
});

app.post("/api/voice/session", express.json({ limit: "32kb" }), async (req, res) => {
  if (!allowVoiceRequest(req.ip || "local")) {
    res.status(429).json({ error: "Too many voice requests. Try again in a minute." });
    return;
  }
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    res.status(503).json({ error: "Voice API is not configured." });
    return;
  }
  const { sdp, allowSnapshots, allowCoaching } = (req.body ?? {}) as {
    sdp?: unknown;
    allowSnapshots?: unknown;
    allowCoaching?: unknown;
  };
  if (typeof sdp !== "string" || !sdp.startsWith("v=0") || sdp.length > 24_000) {
    res.status(400).json({ error: "Invalid SDP offer." });
    return;
  }
  const session: Record<string, unknown> = {
    model: process.env.OPENAI_LIVE_MODEL || DEFAULT_LIVE_MODEL,
    wake_policy: { type: "speech" },
    idle_timeout_s: 30,
    delegation: { type: "client" },
  };
  const instructions = [
    allowSnapshots === true ? SNAPSHOT_DELEGATION_INSTRUCTIONS : "",
    allowCoaching === true ? COACHING_SESSION_INSTRUCTIONS : "",
  ]
    .filter(Boolean)
    .join(" ");
  if (instructions) {
    session.instructions = instructions;
  }
  try {
    const upstream = await fetch(`${openaiBase()}/v1/live/sessions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ session, transport: { type: "webrtc", sdp } }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!upstream.ok) {
      res
        .status(upstream.status === 429 ? 429 : 502)
        .json({ error: upstream.status === 429 ? "OpenAI rate limit reached." : "OpenAI Live session failed." });
      return;
    }
    const payload = (await upstream.json().catch(() => null)) as {
      session?: { id?: unknown };
      transport?: { sdp?: unknown };
    } | null;
    if (typeof payload?.session?.id !== "string" || typeof payload?.transport?.sdp !== "string") {
      res.status(502).json({ error: "Unexpected response from OpenAI Live." });
      return;
    }
    res.status(201).json({ sessionId: payload.session.id, sdp: payload.transport.sdp });
  } catch {
    res.status(502).json({ error: "Could not reach OpenAI Live." });
  }
});

app.post("/api/voice/hangup", express.json({ limit: "2kb" }), async (req, res) => {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    res.status(503).json({ error: "Voice API is not configured." });
    return;
  }
  const { sessionId } = (req.body ?? {}) as { sessionId?: unknown };
  if (typeof sessionId !== "string" || !SESSION_ID_RE.test(sessionId)) {
    res.status(400).json({ error: "Invalid session ID." });
    return;
  }
  try {
    await fetch(`${openaiBase()}/v1/live/sessions/${encodeURIComponent(sessionId)}/hangup`, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(8_000),
    });
  } catch {
    // Best-effort teardown; client already closed WebRTC.
  }
  res.json({ ok: true });
});

app.post("/api/voice/snapshot", express.json({ limit: "384kb" }), async (req, res) => {
  if (!allowVoiceRequest(req.ip || "local")) {
    res.status(429).json({ error: "Too many voice requests. Try again in a minute." });
    return;
  }
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    res.status(503).json({ error: "Voice API is not configured." });
    return;
  }
  const { imageDataUrl, question } = (req.body ?? {}) as { imageDataUrl?: unknown; question?: unknown };
  if (
    typeof imageDataUrl !== "string" ||
    imageDataUrl.length > MAX_IMAGE_DATA_URL ||
    !JPEG_DATA_URL_RE.test(imageDataUrl)
  ) {
    res.status(400).json({ error: "Invalid JPEG snapshot." });
    return;
  }
  const cleanQuestion =
    typeof question === "string" && question.trim()
      ? question.trim().slice(0, 400)
      : "What is visible in this single still webcam frame?";
  try {
    const upstream = await fetch(`${openaiBase()}/v1/responses`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: process.env.OPENAI_VISION_MODEL || DEFAULT_VISION_MODEL,
        store: false,
        max_output_tokens: 120,
        instructions: VISION_INSTRUCTIONS,
        input: [
          {
            role: "user",
            content: [
              { type: "input_text", text: cleanQuestion },
              { type: "input_image", image_url: imageDataUrl, detail: "auto" },
            ],
          },
        ],
      }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!upstream.ok) {
      res
        .status(upstream.status === 429 ? 429 : 502)
        .json({ error: upstream.status === 429 ? "Vision rate limit reached." : "Snapshot analysis failed." });
      return;
    }
    const payload = await upstream.json().catch(() => null);
    const description = extractResponseText(payload);
    if (!description) {
      res.status(502).json({ error: "Vision model returned no description." });
      return;
    }
    res.json({ description });
  } catch {
    res.status(502).json({ error: "Could not reach vision model." });
  }
});

app.use(express.static(resolve("apps/frontend/dist")));

const port = Number(process.env.PORT ?? 3000);
app.listen(port, () => console.log(`Listening on port ${port}`));
