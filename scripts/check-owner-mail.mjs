import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { startFixtureDatabase } from './fixture-postgres.mjs';
import { fixtureStorage } from '../server/src/postgres.js';
import { ownerConfig, sendOwnerCode } from '../server/src/owner-mail.js';

for (const key of Object.keys(process.env)) {
  if (key.endsWith('BLOB_READ_WRITE_TOKEN') || /^(VERCEL|BLOB_STORE_ID|UIT_(?!TEST_PG_BIN)|SMTP_|DATABASE_URL)/.test(key)) delete process.env[key];
}
Object.assign(process.env,{NODE_ENV:'test',DB_PATH:':memory:',ALLOWED_EMAIL_DOMAINS:'campus.invalid'});
const email='operator@example.org';
const password=randomUUID();
const env={UIT_MAIL_MODE:'owner-only',UIT_MAIL_TO:email,UIT_MAIL_FROM:'sender@example.org',
  UIT_MAIL_SEND_KEY:'re_'+randomBytes(24).toString('hex')};
assert.throws(()=>ownerConfig({...env,UIT_MAIL_TO:email+',another@example.org'}));
assert.throws(()=>ownerConfig({...env,UIT_MAIL_SEND_KEY:''}));
const config=ownerConfig(env);
let db, end, server, last, failed=true, sent=0;
try {
  db=await startFixtureDatabase();
  end=fixtureStorage(db.connection, config);
  const {default:app}=await import('../server/src/index.js');
  // Exercise production envelope construction without opening a provider socket.
  app.locals.testMailbox=async (alias,code)=>{
    assert.ok(alias===config.alias);
    await sendOwnerCode(config,code,randomUUID(),async (url,options)=>{
      const body=JSON.parse(options.body);
      assert.ok(url==='https://api.resend.com/emails' && body.to.length===1 && body.to[0]===email);
      assert.ok(body.text.includes(code) && !body.subject.includes(code));
      if(failed) return {ok:false};
      last=code;
      sent++;
      return {ok:true,json:async()=>({id:randomUUID()})};
    });
  };
  server=app.listen(0,'127.0.0.1');
  await once(server,'listening');
  const base='http://127.0.0.1:'+server.address().port+'/api/';
  async function call(path,body,status,cookie='') {
    const r=await fetch(base+path,{method:body?'POST':'GET',
      headers:{'X-UIT-Request':'1','Content-Type':'application/json',Cookie:cookie},body:JSON.stringify(body)});
    assert.equal(r.status,status,path);
    const raw=await r.text();
    assert.ok(!raw.includes(email) && !raw.includes(config.key) && (!last || !raw.includes(last)));
    return {...JSON.parse(raw),cookie:r.headers.getSetCookie().map(x=>x.split(';')[0]).join('; ')};
  }
  await call('meta',undefined,503);
  await db.a.query(readFileSync('server/migrations/owner-mail-only.sql','utf8'));
  const meta=await call('meta',undefined,200);
  assert.ok(meta.ownerMail && meta.synthetic && meta.emailDelivery);
  await call('auth/signup',{email:'other@example.org'},400);
  await call('auth/signup',{email:config.alias},400);
  await call('auth/signup',{email},424);
  await call('auth/signup',{email},429);
  const cooldown=()=>db.a.query('UPDATE delivery_limits SET last_at=0');
  await cooldown();
  failed=false;
  const pending=await call('auth/signup',{email},202);
  await call('auth/verify',{confirmSyntheticMailbox:true},400,pending.cookie);
  await call('auth/verify',{code:last},400);
  await call('auth/resend',{},429,pending.cookie);
  await cooldown();
  const next=await call('auth/resend',{},202,pending.cookie);
  await db.a.query('UPDATE email_challenges SET expires_at=0');
  await call('auth/verify',{code:last},400,next.cookie);
  await cooldown();
  const final=await call('auth/signup',{email},202);
  const row=(await db.a.query('SELECT email,code_hash FROM email_challenges')).rows[0];
  assert.ok(row.email===config.alias && row.code_hash.length===64 && row.code_hash!==last);
  const proof=await call('auth/verify',{code:last},200,final.cookie);
  assert.ok(proof.passwordRequired);
  await call('auth/verify',{code:last},400,final.cookie);
  const account=await call('auth/complete',{email,password,adult:true},200,proof.cookie);
  assert.ok(!account.user.moderator && !account.user.emailVerified);
  const again=await call('auth/login',{email,password},200);
  assert.equal(account.user.id,again.user.id);
  assert.equal(sent,3);
  console.log('Owner-only PostgreSQL flow passed with mocked mail. No external delivery.');
} catch(e) {
  console.error('Owner test failed',e.code||e.name,e.stack?.match(/check-owner-mail.mjs:\d+/)?.[0],Number.isInteger(e.actual)?e.actual:'');
  process.exitCode=1;
} finally {
  if(server) await new Promise(done=>server.close(done));
  await end?.();
  await db?.close();
}
