import express from 'express';
import { createHmac, timingSafeEqual, randomBytes } from 'node:crypto';
import path from 'node:path';
import { usesPostgres } from './postgres.js';

const compare = (a,b) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const page = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Private preview · UIT Match</title><style>
*{box-sizing:border-box}body{margin:0;background:radial-gradient(ellipse at 50% 115%,#63436b,#180f2d 65%,#100e20);color:#fff6ff;font:16px/1.55 system-ui;min-height:100svh;display:grid;place-items:center}main{width:min(92%,26rem);padding:2rem;border:1px solid #ffffff3d;background:#34284788;border-radius:2rem}h1{font:2.65rem Georgia;margin:.3em 0}em,small{color:#ffc0bf}p{color:#e3d7eb}input,button{font:inherit;border-radius:1rem;border:1px solid #ffffff4d;width:100%;padding:.85rem;margin:.5em 0;color:inherit;background:#171125}button{background:#ffbdc9;color:#241128;font-weight:650;cursor:pointer}:focus-visible{outline:3px solid #ffdcbb;outline-offset:3px}
</style><main><small>PRIVATE PREVIEW</small><h1>UIT <em>Match</em></h1><p>Fictional adults only. Never enter campus credentials or personal details.</p>
<form method="post" action="/unlock" autocomplete="off"><label>Preview access key<input type="password" name="key" maxlength="128" autocomplete="off" required></label>
<button>Open preview</button></form></main></html>`;

// A second barrier protects every asset and route even if a deployment loses
// provider protection. No keys in query strings, persistent JS or HTML.
export function protectedSite(api, site, key, origin) {
  const url = new URL(origin);
  const local = process.env.NODE_ENV === 'test' && !process.env.VERCEL && url.hostname === '127.0.0.1';
  if (!usesPostgres() || !/^[A-Za-z0-9_-]{43,128}$/.test(key || '') ||
      (!local && (url.protocol !== 'https:' || url.hostname !== process.env.VERCEL_URL || process.env.VERCEL_ENV !== 'preview'))) {
    throw Error('Protected preview unavailable.');
  }
  const app = express();
  api.locals.sampleDir = path.join(site,'samples');
  app.disable('x-powered-by');
  app.disable('etag');
  const name = local ? 'uit_gate' : '__Host-uit_gate';
  const sign = value => createHmac('sha256',key).update(origin + '/' + value).digest('base64url');
  const lifetime = 4 * 60 * 60 * 1000;
  app.use((req,res,next)=>{
    res.set({
      'Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow, noarchive',
      'Referrer-Policy':'same-origin','X-Frame-Options':'DENY','X-Content-Type-Options':'nosniff',
      'Permissions-Policy':'camera=(), microphone=(), geolocation=(), payment=()',
      'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    });
    if (req.get('host') !== url.host || (req.get('origin') && req.get('origin') !== origin)) return res.sendStatus(403);
    next();
  });
  app.post('/unlock',express.urlencoded({extended:false,limit:'512b',parameterLimit:1}), (req,res)=>{
    const input = req.body?.key;
    if (req.get('origin') !== origin || typeof input !== 'string' || !/^[A-Za-z0-9_-]{43,128}$/.test(input)
        || !compare(sign(input),sign(key))) return res.status(401).type('html').send(page);
    const value = (Date.now()+lifetime) + '.' + randomBytes(18).toString('base64url');
    res.cookie(name,value+'.'+sign(value),{httpOnly:true,secure:!local,sameSite:'strict',path:'/',maxAge:lifetime});
    res.redirect(303,'/');
  });
  app.use((req,res,next)=>{
    const cookie = req.headers.cookie?.split(/;\s*/).find(c=>c.startsWith(name+'='))?.slice(name.length+1);
    const m = /^(\d{13})\.([\w-]{24})\.([\w-]{43})$/.exec(cookie || '');
    if (m && Number(m[1]) > Date.now() && compare(m[3],sign(m[1]+'.'+m[2]))) return next();
    if (req.method === 'GET' && req.path === '/') return res.status(401).type('html').send(page);
    return res.sendStatus(401);
  });
  app.use((req,res,next)=>{
    if (/^\/(?:api|uploads)(?:\/|$)/.test(req.path)) return api(req,res,next);
    if (!['GET','HEAD'].includes(req.method)) return res.sendStatus(405);
    const home = /^\/(?:index\.html|discover|admirers|matches(?:\/\d+)?|free-time|profile)?\/?$/.test(req.path);
    if (!home && !/^\/(?:assets|samples|entrance|licenses)\/[a-zA-Z0-9_-]+\.(?:woff2|js|css|webp|txt)$/.test(req.path)) return res.sendStatus(404);
    res.sendFile(home ? 'index.html' : req.path.slice(1),{root:site,cacheControl:false,acceptRanges:false,lastModified:false});
  });
  app.use((err,_req,res,_next)=>{
    if (!res.headersSent) res.sendStatus(err.status === 404 ? 404 : 400);
  });
  return app;
}
