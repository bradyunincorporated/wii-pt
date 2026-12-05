import {
  DEFAULT_OPENAI_BASE,
  MAX_HANGUP_BODY,
  MAX_SDP_BODY,
  MAX_THINK_BODY,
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
} from '../shared/voice-core.js';

const cookie = '__Host-wii-session';
const week = 7 * 24 * 3600;
const privateHeaders = { 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' };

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

// OPENAI_API_BASE is only for pointing a local `wrangler dev` at a stand-in upstream.
function openaiBase(env) {
  return (env.OPENAI_API_BASE || DEFAULT_OPENAI_BASE).replace(/\/+$/, '');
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
    const { sdp, mode, allowSnapshots, allowCoaching } = parsed.data;
    if (!validateSdpOffer(sdp)) return jsonError('Invalid SDP offer.', 400);
    let upstream;
    try {
      upstream = await fetch(`${openaiBase(env)}/v1/live/sessions`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify(buildLiveSessionRequest(env, { sdp, mode, allowSnapshots, allowCoaching })),
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      return jsonError('Could not reach OpenAI Live.', 502);
    }
    if (!upstream.ok) {
      const msg = upstream.status === 429 ? 'OpenAI rate limit reached.' : 'OpenAI Live session failed.';
      return jsonError(msg, upstream.status === 429 ? 429 : 502);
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
      await fetch(`${openaiBase(env)}/v1/live/sessions/${encodeURIComponent(sessionId)}/hangup`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${env.OPENAI_API_KEY}` },
        signal: AbortSignal.timeout(8_000),
      });
    } catch {
      // Best-effort teardown; client already closed WebRTC.
    }
    return Response.json({ ok: true }, { headers: privateHeaders });
  }

  // /api/voice/think is the thinking helper behind the spoken coach (photo optional).
  // /api/voice/snapshot is the older photo-only route the team lab view still calls.
  if (url.pathname === '/api/voice/think' || url.pathname === '/api/voice/snapshot') {
    const legacySnapshot = url.pathname === '/api/voice/snapshot';
    const config = resolveThinkingConfig(env);
    if (config.error) return jsonError(config.error, 503);
    const parsed = await readJsonBody(req, MAX_THINK_BODY);
    if (parsed.error) return jsonError(parsed.error, parsed.status);
    const checked = parseThinkInput(parsed.data, { requireImage: legacySnapshot });
    if (checked.error) return jsonError(checked.error, checked.status);
    const started = Date.now();
    let upstream;
    try {
      upstream = await fetch(`${openaiBase(env)}/v1/responses`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify(buildThinkingRequest(config, checked.input, { legacySnapshot })),
        // The browser aborts a question that is no longer wanted; pass that on so the model stops too.
        signal: AbortSignal.any([req.signal, AbortSignal.timeout(THINKING_TIMEOUT_MS)]),
      });
    } catch {
      return jsonError('Could not reach the thinking model.', 502);
    }
    if (!upstream.ok) {
      // No retry on another tier or model: a refused request is reported, not quietly rerouted.
      return jsonError(
        upstream.status === 429 ? 'Thinking model rate limit reached.' : 'The thinking model refused the request.',
        upstream.status === 429 ? 429 : 502,
      );
    }
    const payload = await upstream.json().catch(() => null);
    if (checked.input.cameraAvailable && requestsCameraFrame(payload)) {
      return Response.json({ requestFrame: true }, { headers: privateHeaders });
    }
    const answer = extractResponseText(payload);
    if (!answer) return jsonError('The thinking model returned no answer.', 502);
    return Response.json(
      {
        answer,
        description: answer,
        model: config.model,
        requestedServiceTier: config.serviceTier,
        serviceTier: servedServiceTier(payload),
        ms: Date.now() - started,
      },
      { headers: privateHeaders },
    );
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
