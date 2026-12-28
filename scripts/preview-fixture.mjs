import { startFixtureDatabase } from './fixture-postgres.mjs';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { randomBytes, createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve, join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

export function verifiedTree() {
  const folder=readFileSync('work/preview-path.txt','utf8').replaceAll('\\','/');
  if(!/^work\/uit-preview-[a-z0-9]{6}$/i.test(folder)) throw Error('Invalid preview path.');
  const root=resolve(folder);
  const lines=readFileSync('work/preview-manifest.txt','utf8').trim().split('\n');
  const hashes=[];
  for(const entry of readdirSync(root,{recursive:true,withFileTypes:true})){
    assert.ok(!entry.isSymbolicLink());
    if(!entry.isFile())continue;
    const file=join(entry.parentPath,entry.name);
    hashes.push(createHash('sha256').update(readFileSync(file)).digest('hex')+'  '+relative(root,file).replaceAll('\\','/'));
  }
  assert.ok(hashes.sort().join('\n')===lines.join('\n'),'Preview changed. Rebuild first.');
  return root;
}

export async function startPreview() {
  const root=verifiedTree();
  if(process.env.VERCEL || process.env.NODE_ENV!=='test') throw Error('Loopback tests only.');
  const db=await startFixtureDatabase();
  const load=name=>import(pathToFileURL(join(root,'src',name+'.js')).href);
  let end;
  const server=createServer();
  async function close() {
    if(server.listening) await new Promise(done=>server.close(done));
    await end?.();
    await db.close();
  }
  try {
    const {fixtureStorage}=await load('postgres');
    end=fixtureStorage(db.connection);
    const {default:api}=await load('index');
    const {protectedSite}=await load('preview');
    const key=randomBytes(32).toString('base64url');
    server.listen(0,'127.0.0.1');
    await once(server,'listening');
    const origin='http://127.0.0.1:'+server.address().port;
    const site=join(root,'site');
    server.on('request',protectedSite(api,site,key,origin));
    const asset=readdirSync(join(site,'assets')).find(n=>n.endsWith('.js'));
    for(const path of ['/','/index.html','/matches','/api/meta','/api/auth/session','/uploads/example.webp','/entrance/reaching.webp','/assets/'+asset]){
      const res=await fetch(origin+path);
      assert.equal(res.status,401);
      assert.equal(res.headers.get('cache-control'),'private, no-store');
      assert.ok(!(await res.text()).includes(key));
    }
    const login=await fetch(origin+'/unlock',{method:'POST',headers:{origin},body:new URLSearchParams({key:'wrong'})});
    assert.equal(login.status,401);
    assert.ok(!login.headers.has('set-cookie'));
    console.log('Anonymous and invalid-key requests denied across site, assets, API and media.');
    return {server,close,key};
  } catch(e) {await close();throw e;}
}
