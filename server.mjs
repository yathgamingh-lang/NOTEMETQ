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