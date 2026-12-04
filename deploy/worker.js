const cookie = '__Host-wii-session';
const week = 7 * 24 * 3600;
const privateHeaders = { 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' };

function gate(message = '', status = 401) {
  return new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Unlock wii-pt</title><style>body{font:1.1rem system-ui;max-width:23rem;margin:15vh auto;padding:1rem}input,button{font:inherit;padding:.6rem;margin:.4rem 0}label{display:block}</style><h1>wii-pt</h1><form method="post" action="/unlock"><label for="pin">Team PIN</label><input id="pin" name="pin" type="password" inputmode="numeric" maxlength="12" required><button>Unlock</button></form><p>${message}</p></html>`, {status, headers: {...privateHeaders, 'content-type':'text/html;charset=utf-8', 'content-security-policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'"}});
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
  if (!parsed || Number(parsed[1]) <= now || Number(parsed[1]) > now+week || parsed[2] !== await sessionSignature(secret, parsed[1])) return gate();
  if (url.pathname === '/api/health') return Response.json({status:'ok'}, {headers:privateHeaders});
  const asset = await env.ASSETS.fetch(req);
  const response = new Response(asset.body, asset);
  for (const [key,value] of Object.entries(privateHeaders)) response.headers.set(key,value);
  return response;
}};
