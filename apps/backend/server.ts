import express from "express";
import { Effect } from "effect";
import { resolve } from "node:path";
import {
  DEFAULT_OPENAI_BASE,
  SESSION_ID_RE,
  THINKING_TIMEOUT_MS,
  buildLiveSessionRequest,
  buildThinkingRequest,
  extractResponseText,
  requestsCameraFrame,
  parseThinkInput,
  resolveThinkingConfig,
  servedServiceTier,
  validateSdpOffer,
} from "../../shared/voice-core.js";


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
  const { sdp, mode, allowSnapshots, allowCoaching } = (req.body ?? {}) as {
    sdp?: unknown;
    mode?: unknown;
    allowSnapshots?: unknown;
    allowCoaching?: unknown;
  };
  if (!validateSdpOffer(sdp)) {
    res.status(400).json({ error: "Invalid SDP offer." });
    return;
  }
  try {
    const upstream = await fetch(`${openaiBase()}/v1/live/sessions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(buildLiveSessionRequest(process.env, { sdp, mode, allowSnapshots, allowCoaching })),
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

// /api/voice/think is the thinking helper behind the spoken coach (photo optional).
// /api/voice/snapshot is the older photo-only route the team lab view still calls.
app.post(["/api/voice/think", "/api/voice/snapshot"], express.json({ limit: "384kb" }), async (req, res) => {
  const legacySnapshot = req.path === "/api/voice/snapshot";
  if (!allowVoiceRequest(req.ip || "local")) {
    res.status(429).json({ error: "Too many voice requests. Try again in a minute." });
    return;
  }
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    res.status(503).json({ error: "Voice API is not configured." });
    return;
  }
  const config = resolveThinkingConfig(process.env);
  if ("error" in config) {
    res.status(503).json({ error: config.error });
    return;
  }
  const checked = parseThinkInput(req.body, { requireImage: legacySnapshot });
  if ("error" in checked) {
    res.status(checked.status).json({ error: checked.error });
    return;
  }
  // The browser aborts a question that is no longer wanted; pass that on so the model stops too.
  const gone = new AbortController();
  res.on("close", () => {
    if (!res.writableEnded) gone.abort();
  });
  const started = Date.now();
  try {
    const upstream = await fetch(`${openaiBase()}/v1/responses`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(buildThinkingRequest(config, checked.input, { legacySnapshot })),
      signal: AbortSignal.any([gone.signal, AbortSignal.timeout(THINKING_TIMEOUT_MS)]),
    });
    if (!upstream.ok) {
      // No retry on another tier or model: a refused request is reported, not quietly rerouted.
      res.status(upstream.status === 429 ? 429 : 502).json({
        error: upstream.status === 429 ? "Thinking model rate limit reached." : "The thinking model refused the request.",
      });
      return;
    }
    const payload = await upstream.json().catch(() => null);
    if (checked.input.cameraAvailable && requestsCameraFrame(payload)) {
      res.json({ requestFrame: true });
      return;
    }
    const answer = extractResponseText(payload);
    if (!answer) {
      res.status(502).json({ error: "The thinking model returned no answer." });
      return;
    }
    res.json({
      answer,
      description: answer,
      model: config.model,
      requestedServiceTier: config.serviceTier,
      serviceTier: servedServiceTier(payload),
      ms: Date.now() - started,
    });
  } catch {
    if (!res.headersSent && !gone.signal.aborted) {
      res.status(502).json({ error: "Could not reach the thinking model." });
    }
  }
});

app.use(express.static(resolve("apps/frontend/dist")));

const port = Number(process.env.PORT ?? 3000);
app.listen(port, () => console.log(`Listening on port ${port}`));
