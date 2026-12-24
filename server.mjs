import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('.', import.meta.url));
const types = {'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.svg':'image/svg+xml'};
const server = createServer(async (req,res) => {
  const url = new URL(req.url || '/', 'http://localhost');
  if (url.pathname === '/api/health') { res.writeHead(200, {'content-type':'application/json'}); return res.end(JSON.stringify({status:'ok',service:'notemetq-website'})); }
  if (url.pathname === '/api/public-config') { res.writeHead(200, {'content-type':'application/json','cache-control':'no-store'}); return res.end(JSON.stringify({product:'NOTEMETQ',version:'0.9.0',repository:'https://github.com/yathgamingh-lang/NOTEMETQ',releases:'https://github.com/yathgamingh-lang/NOTEMETQ/releases'})); }
  try { const file = await readFile(join(root,'index.html')); res.writeHead(200, {'content-type':types[extname('index.html')], 'x-content-type-options':'nosniff','referrer-policy':'strict-origin-when-cross-origin'}); res.end(file); }
  catch { res.writeHead(500); res.end('Website unavailable'); }
});
const port = Number(process.env.PORT || 3000);
server.listen(port,'0.0.0.0',()=>console.log('NOTEMETQ website listening on '+port));