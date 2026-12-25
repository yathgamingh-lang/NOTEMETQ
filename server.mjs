import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, sep, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('.', import.meta.url)));
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon'
};


const STUDIO_ORIGIN = "https://notemetq-portal.onrender.com";
async function readJson(req, limit = 65536) {
  const chunks = []; let size = 0;
  for await (const chunk of req) { size += chunk.length; if (size > limit) throw new Error("Request body is too large."); chunks.push(chunk); }
  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
}
function sendJson(res, status, data) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(data));
}
async function authorizeStudio(req) {
  const token = (req.headers.authorization || "").replace(/^Bearer\s+/i, "").trim();
  if (!token) throw Object.assign(new Error("Connect GitHub in NOTEMETQ Studio first."), { status: 401 });
  const check = await fetch("https://api.github.com/user", { headers: { authorization: "Bearer " + token, accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28" }, signal: AbortSignal.timeout(9000) });
  if (!check.ok) throw Object.assign(new Error("GitHub token was rejected. Reconnect with a token that has repo and workflow scopes."), { status: 401 });
  const user = await check.json();
  if ((user.login || "").toLowerCase() !== "yathgamingh-lang") throw Object.assign(new Error("This Studio backend is restricted to the NOTEMETQ owner GitHub account."), { status: 403 });
  return user;
}
async function v0Request(path, method = "GET", body) {
  if (!process.env.V0_API_KEY) throw Object.assign(new Error("v0 is not configured yet. Add V0_API_KEY to the Render service environment."), { status: 503 });
  const upstream = await fetch("https://api.v0.dev/v2" + path, { method, headers: { authorization: "Bearer " + process.env.V0_API_KEY, accept: "application/json", ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(120000) });
  const raw = await upstream.text(); let data; try { data = JSON.parse(raw); } catch { data = { message: raw.slice(0, 2000) }; }
  return { status: upstream.status, data };
}

import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import pg from 'pg';

const { Pool } = pg;
const scryptAsync = promisify(scryptCallback);
const authPool = process.env.DATABASE_URL ? new Pool({ connectionString: process.env.DATABASE_URL, max: 5, ssl: { rejectUnauthorized: false }, idleTimeoutMillis: 30000, connectionTimeoutMillis: 8000 }) : null;
const AUTH_COOKIE = 'notemetq_web_session';
const WEB_SESSION_DAYS = 30;
const DESKTOP_SESSION_DAYS = 90;
const authAttempts = new Map();

function digest(value) { return createHash('sha256').update(String(value)).digest('hex'); }
function randomToken() { return randomBytes(32).toString('base64url'); }
function accountRateLimit(req, key, max = 10) {
  const ip = req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.socket.remoteAddress || 'unknown';
  const k = ip + ':' + key, now = Date.now(), old = authAttempts.get(k);
  if (!old || now - old.at > 10 * 60 * 1000) { authAttempts.set(k, { at: now, n: 1 }); return true; }
  old.n++; return old.n <= max;
}
function cookieValue(req, name) {
  const raw = req.headers.cookie || '';
  for (const part of raw.split(';')) { const at = part.indexOf('='); if (at > 0 && part.slice(0, at).trim() === name) return decodeURIComponent(part.slice(at + 1).trim()); }
  return '';
}
function setWebCookie(res, token, maxAge = WEB_SESSION_DAYS * 86400) {
  res.setHeader('set-cookie', AUTH_COOKIE + '=' + encodeURIComponent(token) + '; Path=/; HttpOnly; Secure; SameSite=None; Max-Age=' + maxAge);
}
function accountCors(req, res) {
  const origin = req.headers.origin || '';
  if (origin === STUDIO_ORIGIN) {
    res.setHeader('access-control-allow-origin', origin);
    res.setHeader('access-control-allow-credentials', 'true');
    res.setHeader('access-control-allow-methods', 'GET, POST, OPTIONS');
    res.setHeader('access-control-allow-headers', 'authorization, content-type');
    res.setHeader('access-control-max-age', '600');
    res.setHeader('vary', 'Origin');
  }
}
function requireAuthDb() {
  if (!authPool) throw Object.assign(new Error('Account service is not configured. Please try again later.'), { status: 503 });
  return authPool;
}
async function webAccount(req) {
  const token = cookieValue(req, AUTH_COOKIE); if (!token) return null;
  const db = requireAuthDb();
  const q = await db.query('SELECT u.id, u.email, u.display_name FROM nmq_web_sessions s JOIN nmq_users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.revoked_at IS NULL AND s.expires_at>now() AND u.disabled_at IS NULL', [digest(token)]);
  return q.rows[0] || null;
}
async function createWebSession(user, res) {
  const token = randomToken(), expires = new Date(Date.now() + WEB_SESSION_DAYS * 86400000);
  await requireAuthDb().query('INSERT INTO nmq_web_sessions(token_hash,user_id,expires_at) VALUES($1,$2,$3)', [digest(token), user.id, expires]);
  setWebCookie(res, token);
  return { id: user.id, email: user.email, displayName: user.display_name };
}
async function accountApi(req, res, url) {
  accountCors(req, res);
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
  try {
    const db = requireAuthDb(), path = url.pathname;
    if (path === '/api/account/register' && req.method === 'POST') {
      if (!accountRateLimit(req, 'register', 5)) return sendJson(res, 429, { message: 'Too many attempts. Wait a few minutes and try again.' });
      const b = await readJson(req), email = String(b.email || '').trim().toLowerCase(), password = String(b.password || ''), name = String(b.displayName || '').trim().slice(0, 60);
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return sendJson(res, 400, { message: 'Enter a valid email address.' });
      if (password.length < 10 || password.length > 128) return sendJson(res, 400, { message: 'Password must be 10–128 characters.' });
      if (name.length < 2) return sendJson(res, 400, { message: 'Enter your name.' });
      const salt = randomBytes(16).toString('hex'), hash = (await scryptAsync(password, salt, 64)).toString('hex');
      let q; try { q = await db.query('INSERT INTO nmq_users(email,display_name,password_salt,password_hash) VALUES($1,$2,$3,$4) RETURNING id,email,display_name', [email,name,salt,hash]); }
      catch (e) { if (e.code === '23505') return sendJson(res, 409, { message: 'An account with this email already exists. Sign in instead.' }); throw e; }
      const user = await createWebSession(q.rows[0], res);
      return sendJson(res, 201, { user, message: 'Account created.' });
    }
    if (path === '/api/account/login' && req.method === 'POST') {
      if (!accountRateLimit(req, 'login', 10)) return sendJson(res, 429, { message: 'Too many sign-in attempts. Wait a few minutes and try again.' });
      const b = await readJson(req), email = String(b.email || '').trim().toLowerCase(), password = String(b.password || '');
      const q = await db.query('SELECT id,email,display_name,password_salt,password_hash FROM nmq_users WHERE email=$1 AND disabled_at IS NULL', [email]);
      if (!q.rows.length) return sendJson(res, 401, { message: 'Email or password is incorrect.' });
      const user = q.rows[0], candidate = (await scryptAsync(password, user.password_salt, 64)).toString('hex');
      if (!timingSafeEqual(Buffer.from(candidate, 'hex'), Buffer.from(user.password_hash, 'hex'))) return sendJson(res, 401, { message: 'Email or password is incorrect.' });
      const safe = await createWebSession(user, res);
      return sendJson(res, 200, { user: safe, message: 'Signed in.' });
    }
    if (path === '/api/account/me' && req.method === 'GET') {
      const user = await webAccount(req); return user ? sendJson(res, 200, { user: { id:user.id,email:user.email,displayName:user.display_name } }) : sendJson(res, 401, { message: 'Please sign in.' });
    }
    if (path === '/api/account/logout' && req.method === 'POST') {
      const token = cookieValue(req, AUTH_COOKIE);
      if (token) await db.query('UPDATE nmq_web_sessions SET revoked_at=now() WHERE token_hash=$1 AND revoked_at IS NULL', [digest(token)]);
      setWebCookie(res, '', 0); return sendJson(res, 200, { ok: true });
    }
    if (path === '/api/account/session-code' && req.method === 'POST') {
      const user = await webAccount(req); if (!user) return sendJson(res, 401, { message: 'Please sign in again.' });
      const code = randomBytes(5).toString('hex').toUpperCase(), display = code.slice(0,4) + '-' + code.slice(4,8) + '-' + code.slice(8);
      await db.query('DELETE FROM nmq_desktop_codes WHERE user_id=$1 AND used_at IS NULL', [user.id]);
      const expires = new Date(Date.now() + 10 * 60 * 1000);
      await db.query('INSERT INTO nmq_desktop_codes(code_hash,user_id,expires_at) VALUES($1,$2,$3)', [digest(code),user.id,expires]);
      return sendJson(res, 200, { code: display, expiresAt: expires.toISOString(), note: 'This code can be used once and expires in 10 minutes.' });
    }
    if (path === '/api/account/devices' && req.method === 'GET') {
      const user = await webAccount(req); if (!user) return sendJson(res, 401, { message: 'Please sign in.' });
      const q = await db.query('SELECT device_id,device_name,created_at,last_seen_at FROM nmq_desktop_sessions WHERE user_id=$1 AND revoked_at IS NULL AND expires_at>now() ORDER BY last_seen_at DESC', [user.id]);
      return sendJson(res, 200, { devices: q.rows });
    }
    if (path === '/api/account/devices/revoke' && req.method === 'POST') {
      const user = await webAccount(req); if (!user) return sendJson(res, 401, { message: 'Please sign in.' });
      const b = await readJson(req), deviceId = String(b.deviceId || '');
      if (deviceId) await db.query('UPDATE nmq_desktop_sessions SET revoked_at=now() WHERE user_id=$1 AND device_id=$2 AND revoked_at IS NULL', [user.id,deviceId]);
      else await db.query('UPDATE nmq_desktop_sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL', [user.id]);
      return sendJson(res, 200, { ok: true });
    }
    return sendJson(res, 404, { message: 'Account API route not found.' });
  } catch (e) { return sendJson(res, e.status || 500, { message: e.message || 'Account request failed.' }); }
}
async function desktopSessionApi(req, res, url) {
  try {
    const db = requireAuthDb(), path = url.pathname;
    if (path === '/api/desktop/session/redeem' && req.method === 'POST') {
      if (!accountRateLimit(req, 'desktop-redeem', 12)) return sendJson(res, 429, { message: 'Too many code attempts. Wait a few minutes and try again.' });
      const b = await readJson(req), code = String(b.code || '').replace(/[^a-f0-9]/gi, '').toUpperCase(), deviceId = String(b.deviceId || ''), deviceName = String(b.deviceName || 'Windows PC').slice(0,100);
      if (code.length !== 10 || !/^[a-f0-9]{32}$/i.test(deviceId)) return sendJson(res, 400, { message: 'Session code or device identity is invalid.' });
      const client = await db.connect(); let user, token;
      try {
        await client.query('BEGIN');
        const found = await client.query('SELECT c.user_id,u.email,u.display_name FROM nmq_desktop_codes c JOIN nmq_users u ON u.id=c.user_id WHERE c.code_hash=$1 AND c.used_at IS NULL AND c.expires_at>now() AND u.disabled_at IS NULL FOR UPDATE OF c', [digest(code)]);
        if (!found.rows.length) { await client.query('ROLLBACK'); return sendJson(res, 401, { message: 'Session code is invalid, expired or already used. Generate a fresh code on the website.' }); }
        user = found.rows[0]; await client.query('UPDATE nmq_desktop_codes SET used_at=now() WHERE code_hash=$1', [digest(code)]);
        token = randomToken(); const expires = new Date(Date.now() + DESKTOP_SESSION_DAYS * 86400000);
        await client.query('UPDATE nmq_desktop_sessions SET revoked_at=now() WHERE user_id=$1 AND device_id=$2 AND revoked_at IS NULL', [user.user_id,deviceId]);
        await client.query('INSERT INTO nmq_desktop_sessions(token_hash,user_id,device_id,device_name,expires_at) VALUES($1,$2,$3,$4,$5)', [digest(token),user.user_id,deviceId,deviceName,expires]);
        await client.query('COMMIT');
        return sendJson(res, 200, { token, expiresAt: expires.toISOString(), user: { email:user.email, displayName:user.display_name } });
      } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
    }
    if (path === '/api/desktop/session/validate' && req.method === 'POST') {
      const token = (req.headers.authorization || '').replace(/^Bearer\s+/i,'').trim(), b = await readJson(req), deviceId = String(b.deviceId || '');
      if (!token || !/^[a-f0-9]{32}$/i.test(deviceId)) return sendJson(res, 401, { message: 'Session is not valid.' });
      const q = await db.query('UPDATE nmq_desktop_sessions SET last_seen_at=now() WHERE token_hash=$1 AND device_id=$2 AND revoked_at IS NULL AND expires_at>now() RETURNING user_id', [digest(token),deviceId]);
      if (!q.rows.length) return sendJson(res, 401, { message: 'This desktop session has expired or was revoked.' });
      const user = await db.query('SELECT email,display_name FROM nmq_users WHERE id=$1 AND disabled_at IS NULL', [q.rows[0].user_id]);
      if (!user.rows.length) return sendJson(res, 401, { message: 'This account is unavailable.' });
      return sendJson(res, 200, { valid:true, user:{email:user.rows[0].email,displayName:user.rows[0].display_name} });
    }
    return sendJson(res, 404, { message: 'Desktop session route not found.' });
  } catch (e) { return sendJson(res, e.status || 500, { message: e.message || 'Desktop session request failed.' }); }
}

async function studioApi(req, res, url) {
  const origin = req.headers.origin || "";
  if (origin === STUDIO_ORIGIN) {
    res.setHeader("access-control-allow-origin", STUDIO_ORIGIN);
    res.setHeader("access-control-allow-methods", "GET, POST, OPTIONS");
    res.setHeader("access-control-allow-headers", "authorization, content-type");
    res.setHeader("access-control-max-age", "600");
    res.setHeader("vary", "Origin");
  }
  if (req.method === "OPTIONS") { res.writeHead(204); return res.end(); }
  try {
    await authorizeStudio(req);
    if (url.pathname === "/api/studio/status" && req.method === "GET") {
      return sendJson(res, 200, { github: true, v0: !!process.env.V0_API_KEY, openai: !!process.env.OPENAI_API_KEY, vercel: !!process.env.VERCEL_TOKEN || !!process.env.V0_API_KEY, openaiModel: process.env.OPENAI_MODEL || "gpt-6.2-sol" });
    }
    if (url.pathname === "/api/studio/v0/chats" && req.method === "POST") {
      const body = await readJson(req);
      if (typeof body.message !== "string" || !body.message.trim() || body.message.length > 30000) return sendJson(res, 400, { message: "Provide a project prompt between 1 and 30,000 characters." });
      const result = await v0Request("/chats/async", "POST", { message: body.message, title: typeof body.title === "string" ? body.title.slice(0, 100) : "NOTEMETQ Studio project", privacy: "private", modelConfiguration: { modelId: "v0-pro" }, credentialAccess: { github: true, vercel: true } });
      return sendJson(res, result.status, result.data);
    }
    const v0MessageMatch = url.pathname.match(/^\/api\/studio\/v0\/chats\/([^/]+)\/messages\/([^/]+)$/);
    if (v0MessageMatch && req.method === "GET") {
      const chatId = encodeURIComponent(decodeURIComponent(v0MessageMatch[1]));
      const messageId = encodeURIComponent(decodeURIComponent(v0MessageMatch[2]));
      const result = await v0Request("/chats/" + chatId + "/messages/" + messageId);
      return sendJson(res, result.status, result.data);
    }
    const v0Match = url.pathname.match(/^\/api\/studio\/v0\/chats\/([^/]+)(?:\/(messages|deploy|files|url))?$/);
    if (v0Match) {
      const chatId = encodeURIComponent(decodeURIComponent(v0Match[1]));
      const action = v0Match[2] || "";
      if (action === "messages" && req.method === "POST") {
        const body = await readJson(req);
        if (typeof body.message !== "string" || !body.message.trim() || body.message.length > 30000) return sendJson(res, 400, { message: "Provide a follow-up message between 1 and 30,000 characters." });
        const result = await v0Request("/chats/" + chatId + "/messages/async", "POST", { message: body.message });
        return sendJson(res, result.status, result.data);
      }
      if (action === "deploy" && req.method === "POST") {
        const result = await v0Request("/chats/" + chatId + "/deploy", "POST", {});
        return sendJson(res, result.status, result.data);
      }
      if (action === "files" && req.method === "GET") {
        const result = await v0Request("/chats/" + chatId + "/files");
        return sendJson(res, result.status, result.data);
      }
      if (action === "url" && req.method === "GET") {
        const result = await v0Request("/chats/" + chatId + "/url");
        return sendJson(res, result.status, result.data);
      }
    }
    if (url.pathname === "/api/studio/openai/responses" && req.method === "POST") {
      if (!process.env.OPENAI_API_KEY) return sendJson(res, 503, { message: "ChatGPT API is not configured yet. Add OPENAI_API_KEY to the Render service environment." });
      const body = await readJson(req);
      if (!(typeof body.input === "string" || Array.isArray(body.input))) return sendJson(res, 400, { message: "A text or structured input is required." });
      const upstream = await fetch("https://api.openai.com/v1/responses", { method: "POST", headers: { authorization: "Bearer " + process.env.OPENAI_API_KEY, "content-type": "application/json" }, body: JSON.stringify({ model: process.env.OPENAI_MODEL || "gpt-6.2-sol", instructions: "You are the NOTEMETQ coding copilot. Help build, debug, explain, and improve real software. Be precise, return complete file contents when asked, and never claim that code was tested unless it was.", input: body.input }), signal: AbortSignal.timeout(120000) });
      const raw = await upstream.text(); let data; try { data = JSON.parse(raw); } catch { data = { message: raw.slice(0, 2000) }; }
      return sendJson(res, upstream.status, data);
    }
    return sendJson(res, 404, { message: "Studio API route not found." });
  } catch (error) {
    return sendJson(res, error.status || 500, { message: error.message || "Studio API request failed." });
  }
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url || '/', 'http://localhost');
  if (url.pathname.startsWith("/api/account/")) return accountApi(req, res, url);
  if (url.pathname.startsWith("/api/desktop/session/")) return desktopSessionApi(req, res, url);
  if (url.pathname.startsWith("/api/studio/")) return studioApi(req, res, url);
  if (url.pathname === '/api/health') {
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    return res.end(JSON.stringify({ status: 'ok', service: 'notemetq-website' }));
  }
  if (url.pathname === '/api/public-config') {
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    return res.end(JSON.stringify({ product: 'NOTEMETQ', version: '0.9.0', repository: 'https://github.com/yathgamingh-lang/NOTEMETQ', releases: 'https://github.com/yathgamingh-lang/NOTEMETQ/releases' }));
  }

  // Keep the legacy sleeping web-service URL as a compatibility redirect.
  // The new static-site CDN serves the website without free-instance cold starts.
  if (!url.pathname.startsWith('/api/')) {
    const destination = 'https://notemetq-portal.onrender.com' + url.pathname + url.search;
    res.writeHead(302, { location: destination, 'cache-control': 'no-store' });
    return res.end();
  }

  let pathname;
  try { pathname = decodeURIComponent(url.pathname); }
  catch { res.writeHead(400); return res.end('Bad request'); }
  if (pathname === '/') pathname = '/index.html';
  const target = resolve(root, '.' + pathname);
  if (target !== root && !target.startsWith(root + sep)) {
    res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' });
    return res.end('Forbidden');
  }

  try {
    const body = await readFile(target);
    const ext = extname(target).toLowerCase();
    res.writeHead(200, {
      'content-type': types[ext] || 'application/octet-stream',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'strict-origin-when-cross-origin',
      'cache-control': ext === '.html' ? 'no-cache' : 'public, max-age=3600'
    });
    res.end(body);
  } catch (error) {
    const status = error?.code === 'ENOENT' || error?.code === 'EISDIR' ? 404 : 500;
    res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
    res.end(status === 404 ? 'Not found' : 'Website unavailable');
  }
});

const port = Number(process.env.PORT || 3000);
server.listen(port, '0.0.0.0', () => console.log('NOTEMETQ website listening on ' + port));