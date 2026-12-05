const cookie = '__Host-wii-session';
const week = 7 * 24 * 3600;
const privateHeaders = { 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' };
const OPENAI_BASE = 'https://api.openai.com';
const DEFAULT_LIVE_MODEL = 'gpt-live-1.1';
const DEFAULT_VISION_MODEL = 'gpt-6.1-terra';
const MAX_SDP_BODY = 32 * 1024;
const MAX_HANGUP_BODY = 2 * 1024;
const MAX_SNAPSHOT_BODY = 384 * 1024;
const MAX_IMAGE_DATA_URL = 360_000;
const SESSION_ID_RE = /^[A-Za-z0-9_-]{4,128}$/;
const JPEG_DATA_URL_RE = /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/;

const SNAPSHOT_DELEGATION_INSTRUCTIONS =
  'Only when the user asks what you can see on their webcam right now, delegate to the client to inspect one still webcam frame. Never claim to observe motion from a single still frame. For all other conversation, answer directly without delegating.';

const COACHING_SESSION_INSTRUCTIONS =
  'Proactive movement coaching is enabled. Stay silent while the user exercises unless directly addressed or given session commentary to speak. Keep spoken coaching cues under 10 words, calm, and purely observational from provided measurements. Never diagnose, judge pain or safety, claim clinical test equivalence, or suggest progression. If the user mentions pain, dizziness, or unsteadiness, tell them calmly to stop and rest.';

const VISION_INSTRUCTIONS =
  "You are inspecting ONE still webcam frame captured on demand. Answer the user's question in 1-2 short, plain sentences using only what is clearly visible in this single frame. Never claim to observe movement, speed, or repetition from a still image. If the relevant part is out of frame or unclear, say so plainly.";

function gate(message = '', status = 401) {
  return new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Unlock wii-pt</title><style>body{font:1.1rem system-ui;max-width:23rem;margin:15vh auto;padding:1rem}input,button{font:inherit;padding:.6rem;margin:.4rem 0}label{display:block}</style><h1>wii-pt</h1><form method="post" action="/unlock"><label for="pin">Team PIN</label><input id="pin" name="pin" type="password" inputmode="numeric" maxlength="12" required><button>Unlock</button></form><p>${message}</p></html>`, {status, headers: {...privateHeaders, 'content-type':'text/html;charset=utf-8', 'content-security-policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'"}});
}

function jsonError(error, status) {
  return Response.json({ error }, { status, headers: privateHeaders });
}

async function readJsonBody(req, maxBytes) {
  if (!req.headers.get('content-type')?.toLowerCase().includes('application/json')) {
    return { error: 'Expected application/json.', status: 400 };
  }
  const declared = Number(req.headers.get('content-length') || 0);
  if (declared > maxBytes) return { error: 'Request too large.', status: 413 };
  const text = await req.text();
  if (text.length > maxBytes) return { error: 'Request too large.', status: 413 };
  try {
    const data = JSON.parse(text);
    return data && typeof data === 'object' ? { data } : { error: 'Invalid JSON body.', status: 400 };
  } catch {
    return { error: 'Invalid JSON body.', status: 400 };
  }
}

function extractResponseText(payload) {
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

async function handleVoiceRoute(req, env, url) {
  if (req.method !== 'POST') return jsonError('Method not allowed.', 405);
  if (req.headers.get('origin') !== url.origin) return jsonError('Origin mismatch.', 403);
  if (env.VOICE_LIMIT) {
    const { success } = await env.VOICE_LIMIT.limit({ key: req.headers.get('CF-Connecting-IP') || 'unknown' });
    if (!success) return jsonError('Too many voice requests. Try again in a minute.', 429);
  }
  if (!env.OPENAI_API_KEY) return jsonError('Voice API is not configured.', 503);

  const authHeaders = {
    Authorization: `Bearer ${env.OPENAI_API_KEY}`,
    'Content-Type': 'application/json',
  };

  if (url.pathname === '/api/voice/session') {
    const parsed = await readJsonBody(req, MAX_SDP_BODY);
    if (parsed.error) return jsonError(parsed.error, parsed.status);
    const { sdp, allowSnapshots, allowCoaching } = parsed.data;
    if (typeof sdp !== 'string' || !sdp.startsWith('v=0') || sdp.length > 24_000) {
      return jsonError('Invalid SDP offer.', 400);
    }
    const session = {
      model: env.OPENAI_LIVE_MODEL || DEFAULT_LIVE_MODEL,
      wake_policy: { type: 'speech' },
      idle_timeout_s: 30,
      delegation: { type: 'client' },
    };
    const instructions = [
      allowSnapshots === true ? SNAPSHOT_DELEGATION_INSTRUCTIONS : '',
      allowCoaching === true ? COACHING_SESSION_INSTRUCTIONS : '',
    ]
      .filter(Boolean)
      .join(' ');
    if (instructions) {
      session.instructions = instructions;
    }
    let upstream;
    try {
      upstream = await fetch(`${OPENAI_BASE}/v1/live/sessions`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ session, transport: { type: 'webrtc', sdp } }),
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      return jsonError('Could not reach OpenAI Live.', 502);
    }
    if (!upstream.ok) {
      const status = upstream.status === 429 ? 429 : upstream.status === 401 || upstream.status === 403 ? 502 : 502;
      const msg = upstream.status === 429 ? 'OpenAI rate limit reached.' : 'OpenAI Live session failed.';
      return jsonError(msg, status);
    }
    const payload = await upstream.json().catch(() => null);
    const sessionId = payload?.session?.id;
    const answerSdp = payload?.transport?.sdp;
    if (typeof sessionId !== 'string' || typeof answerSdp !== 'string') {
      return jsonError('Unexpected response from OpenAI Live.', 502);
    }
    return Response.json({ sessionId, sdp: answerSdp }, { status: 201, headers: privateHeaders });
  }

  if (url.pathname === '/api/voice/hangup') {
    const parsed = await readJsonBody(req, MAX_HANGUP_BODY);
    if (parsed.error) return jsonError(parsed.error, parsed.status);
    const { sessionId } = parsed.data;
    if (typeof sessionId !== 'string' || !SESSION_ID_RE.test(sessionId)) {
      return jsonError('Invalid session ID.', 400);
    }
    try {
      await fetch(`${OPENAI_BASE}/v1/live/sessions/${encodeURIComponent(sessionId)}/hangup`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${env.OPENAI_API_KEY}` },
        signal: AbortSignal.timeout(8_000),
      });
    } catch {
      // Best-effort teardown; client already closed WebRTC.
    }
    return Response.json({ ok: true }, { headers: privateHeaders });
  }

  if (url.pathname === '/api/voice/snapshot') {
    const parsed = await readJsonBody(req, MAX_SNAPSHOT_BODY);
    if (parsed.error) return jsonError(parsed.error, parsed.status);
    const { imageDataUrl, question } = parsed.data;
    if (typeof imageDataUrl !== 'string' || imageDataUrl.length > MAX_IMAGE_DATA_URL || !JPEG_DATA_URL_RE.test(imageDataUrl)) {
      return jsonError('Invalid JPEG snapshot.', 400);
    }
    const cleanQuestion =
      typeof question === 'string' && question.trim()
        ? question.trim().slice(0, 400)
        : 'What is visible in this single still webcam frame?';
    let upstream;
    try {
      upstream = await fetch(`${OPENAI_BASE}/v1/responses`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          model: env.OPENAI_VISION_MODEL || DEFAULT_VISION_MODEL,
          store: false,
          max_output_tokens: 120,
          instructions: VISION_INSTRUCTIONS,
          input: [
            {
              role: 'user',
              content: [
                { type: 'input_text', text: cleanQuestion },
                { type: 'input_image', image_url: imageDataUrl, detail: 'auto' },
              ],
            },
          ],
        }),
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      return jsonError('Could not reach vision model.', 502);
    }
    if (!upstream.ok) {
      return jsonError(upstream.status === 429 ? 'Vision rate limit reached.' : 'Snapshot analysis failed.', upstream.status === 429 ? 429 : 502);
    }
    const payload = await upstream.json().catch(() => null);
    const description = extractResponseText(payload);
    if (!description) return jsonError('Vision model returned no description.', 502);
    return Response.json({ description }, { headers: privateHeaders });
  }

  return jsonError('Not found.', 404);
}

async function sessionSignature(secret, expires) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), {name:'HMAC', hash:'SHA-256'}, false, ['sign']);
  const bytes = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(expires)));
  return Array.from(bytes, b => b.toString(16).padStart(2,'0')).join('');
}

export default { async fetch(req, env) {
  if (!env.TEAM_PIN || !env.SESSION_KEY) return gate('Access is not configured.', 503);
  const url = new URL(req.url);
  const now = Math.floor(Date.now()/1000);
  const secret = env.SESSION_KEY + ':' + env.TEAM_PIN;
  if (url.pathname === '/unlock' && req.method === 'POST') {
    if (req.headers.get('origin') !== url.origin) return gate('Open the site and try again.', 403);
    const {success} = await env.LOGIN_LIMIT.limit({key:req.headers.get('CF-Connecting-IP') || 'unknown'});
    if (!success) return gate('Too many attempts. Try again in a minute.', 429);
    if (!req.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded') || Number(req.headers.get('content-length') || 0) > 512) return gate('Invalid request.', 400);
    if (new URLSearchParams(await req.text()).get('pin') !== env.TEAM_PIN) return gate('Incorrect PIN.');
    const expires = String(now + week);
    const signature = await sessionSignature(secret, expires);
    return new Response(null, {status:303, headers:{...privateHeaders, location:'/', 'set-cookie':`${cookie}=${expires}.${signature}; Max-Age=${week}; Path=/; Secure; HttpOnly; SameSite=Strict`}});
  }
  const token = (req.headers.get('cookie') || '').split(';').map(s=>s.trim()).find(s=>s.startsWith(cookie+'='))?.slice(cookie.length+1);
  const parsed = /^(\d{10})\.([a-f0-9]{64})$/.exec(token || '');
  if (!parsed || Number(parsed[1]) <= now || Number(parsed[1]) > now+week || parsed[2] !== await sessionSignature(secret, parsed[1])) {
    return url.pathname.startsWith('/api/') ? jsonError('Session expired. Reload and unlock.', 401) : gate();
  }
  if (url.pathname === '/api/health') return Response.json({status:'ok'}, {headers:privateHeaders});
  if (url.pathname.startsWith('/api/voice/')) return handleVoiceRoute(req, env, url);
  const asset = await env.ASSETS.fetch(req);
  const response = new Response(asset.body, asset);
  for (const [key,value] of Object.entries(privateHeaders)) response.headers.set(key,value);
  return response;
}};
