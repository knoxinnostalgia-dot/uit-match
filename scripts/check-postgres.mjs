import { startFixtureDatabase } from './fixture-postgres.mjs';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import { fixtureStorage } from '../server/src/postgres.js';

for (const k of Object.keys(process.env)) {
  if (k.endsWith('BLOB_READ_WRITE_TOKEN') || /^(BLOB_STORE_ID|VERCEL|SMTP_|UIT_(?!TEST_PG_BIN)|DATABASE_URL)/.test(k)) delete process.env[k];
}
Object.assign(process.env,{ NODE_ENV:'test', ALLOWED_EMAIL_DOMAINS:'campus.invalid', DB_PATH:':memory:' });
let fixture, closePool, server;
try {
  fixture = await startFixtureDatabase();
  console.log('Schema applied twice. Restricted role and fictional address constraints passed.');
  closePool = fixtureStorage(fixture.connection);
  const { default: app } = await import('../server/src/index.js');
  server = app.listen(0,'127.0.0.1');
  await once(server,'listening');
  const base = 'http://127.0.0.1:' + server.address().port + '/api';
  const password = randomUUID();
  const call = async (actor, path, method='GET', payload, status=200) => {
    const headers = { 'X-UIT-Request':'1' };
    if (actor?.cookie) headers.Cookie=actor.cookie;
    if (actor?.user) headers['X-UIT-Viewer']=String(actor.user.id);
    if (payload) headers['Content-Type']='application/json';
    const res = await fetch(base + path, { method, headers, body: JSON.stringify(payload) });
    if (status) assert.equal(res.status, status, path + ' got ' + res.status);
    const body = await res.json().catch(()=>({}));
    assert.ok(!body.token && !body.otp && !body.password_hash);
    return { ...body, status:res.status, cookie:res.headers.getSetCookie().map(c=>c.split(';')[0]).join('; ') };
  };
  const meta=await call(null,'/meta');
  assert.ok(meta.synthetic && !meta.emailDelivery);
  await call(null,'/auth/signup','POST',{email:'absent@other.invalid'},400);
  await call(null,'/auth/local-preview','POST',{},404);
  await call(null,'/auth/verify','POST',{confirmSyntheticMailbox:true},400);
  const join = async name => {
    const email=name+'@campus.invalid';
    const pending=await call(null,'/auth/signup','POST',{email},202);
    const grant=await call(pending,'/auth/verify','POST',{confirmSyntheticMailbox:true});
    assert.ok(grant.passwordRequired);
    await call(pending,'/auth/verify','POST',{confirmSyntheticMailbox:true},400);
    const actor=await call(grant,'/auth/complete','POST',{email,password,adult:true});
    assert.ok(!actor.user.emailVerified && !actor.user.moderator);
    await call(actor,'/profile/me','PUT',{displayName:name, birthdate:'2001-02-03', gender:'woman',
      interestedIn:'everyone', studyYear:2,studySemester:1,major:'Software Engineering',paused:false,consent:true,
      interests:['Chess'], intention:'Friendship'});
    await call(actor,'/profile/availability','PUT',{enabled:true,cells:[{day:1,slot:'lunch'}]});
    return actor;
  };
  const a=await join('Aster'), b=await join('Juniper'), outsider=await join('Piper');
  await call(a,'/moderation','GET',undefined,403);
  const deck=await call(a,'/discover');
  assert.equal(deck.cards.length,2);
  assert.ok(!deck.cards[0].email && !deck.cards[0].birthdate && !deck.cards[0].freeTime.slots.length);
  const like=(x,y)=>call(x,'/swipes','POST',{targetId:y.user.id,action:'like'});
  const results=await Promise.all([like(a,b),like(b,a)]);
  assert.equal(results.filter(x=>x.match).length,1);
  const id=results.find(x=>x.match).match.id;
  const path='/matches/'+id;
  const messages=path+'/messages';
  await call(outsider,messages,'GET',undefined,404);
  const msg={clientId:randomUUID(),body:'Synthetic hello'};
  const sends=await Promise.all([0,1].map(()=>call(a,messages,'POST',msg,0)));
  assert.deepEqual(sends.map(x=>x.status).sort(),[200,201]);
  assert.equal((await call(b,'/notifications')).unread,1);
  assert.equal((await call(b,messages)).messages.length,1);
  const slot={activity:'coffee',title:'Practice plan',day:1,slot:'lunch',clientId:randomUUID()};
  const plan=(await call(a,path+'/plans','POST',slot,201)).plan;
  await call(b,'/plans/'+plan.id+'/respond','POST',{status:'accepted'});
  await call(b,'/plans/'+plan.id+'/respond','POST',{status:'accepted'},409);
  process.env.UIT_LIMIT_MESSAGE='0';
  await call(b,messages,'POST',{body:'Rejected'},429);
  delete process.env.UIT_LIMIT_MESSAGE;
  await call(a,'/reports','POST',{userId:b.user.id,reason:'Synthetic review',block:true});
  await call(b,path,'GET',undefined,404);
  await call(b,'/auth/logout','POST',{});
  await call(b,'/auth/me','GET',undefined,401);
  const fresh=await call(null,'/auth/login','POST',{email:'juniper@campus.invalid',password});
  assert.equal(fresh.user.id,b.user.id);
  await call(fresh,'/profile/me','DELETE',{password});
  assert.equal((await fixture.a.query('SELECT count(*)::int AS n FROM messages')).rows[0].n,0);
  console.log('Real API with PostgreSQL passed registration, access, concurrency, notification, plan, budget, block, login and deletion.');
} catch(e) {
  console.error('PostgreSQL check failed',e.code||e.name, e.code==='ERR_ASSERTION' ? e.message.split('\n')[0].slice(0,110) : '',
    e.stack?.split('\n').filter(l=>l.includes('check-postgres.mjs:')).map(l=>l.match(/mjs:\d+/)?.[0]));
  process.exitCode=1;
} finally {
  if(server) await new Promise(resolve=>server.close(resolve));
  await closePool?.();
  await fixture?.close();
}
