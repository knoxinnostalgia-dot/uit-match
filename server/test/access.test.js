import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import test from 'node:test';

for (const key of Object.keys(process.env)) {
  if (key.endsWith('BLOB_READ_WRITE_TOKEN') || /^(VERCEL|BLOB_STORE_ID|UIT_|SMTP_|DATABASE_URL)/.test(key)) delete process.env[key];
}
Object.assign(process.env, { NODE_ENV: 'test', DB_PATH: ':memory:', ALLOWED_EMAIL_DOMAINS: 'campus.invalid' });
const { default: app } = await import('../src/index.js');
const { run, get } = await import('../src/db.js');
const { hashPassword } = await import('../src/auth.js');

test('registration, mailbox proof, privilege boundaries and revocation', async t => {
  const server = app.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(() => server.close());
  const base = 'http://127.0.0.1:' + server.address().port + '/api/';
  const inbox = new Map();
  const email = 'sample@campus.invalid';
  const password = randomUUID();
  const details = { email, password, adult: true };
  const challenge = { email };
  async function request(path, expected, body, as, headers = {}) {
    const res = await fetch(base + path, {
      method: body ? 'POST' : 'GET', headers: {
        'X-UIT-Request': '1', 'Content-Type': 'application/json',
        ...(as?.cookie ? { Cookie: as.cookie } : {}),
        ...(as?.user ? { 'X-UIT-Viewer': String(as.user.id) } : {}), ...headers,
      }, body: body ? JSON.stringify(body) : undefined,
    });
    assert.equal(res.status, expected, path + ' status ' + res.status);
    const data = await res.json().catch(() => ({}));
    const cookies = res.headers.getSetCookie();
    for (const c of cookies) assert.ok(c.includes('HttpOnly') && c.includes('SameSite=Strict'));
    assert.ok(!data.token && !data.password && !data.password_hash && !data.otp);
    assert.match(res.headers.get('cache-control'), /no-store/);
    return { ...data, cookie: cookies.map(c => c.split(';')[0]).join('; ') };
  }
  const signup = (body, status = 202) => request('auth/signup', status, body);
  const verify = (as, code, status = 400) => request('auth/verify', status, { code }, as);
  const release = () => run('UPDATE delivery_limits SET last_at=0');
  await t.test('no provider means no signup and no public demo login', async () => {
    await signup(challenge, 503);
    await request('auth/local-preview', 404, {});
    assert.equal(get('SELECT count(*) n FROM users').n, 0);
    app.locals.testMailbox = async (address, code) => inbox.set(address, code);
    await signup({ email: 'two,addresses@campus.invalid' }, 400);
    await signup({ ...details, moderator: true }, 400);
    await request('auth/complete', 400, details);
    await request('auth/signup', 403, challenge, null, { 'X-UIT-Request': '' });
    await request('auth/signup', 403, challenge, null, { 'Sec-Fetch-Site': 'cross-site' });
  });
  let account;
  await t.test('bound challenge, cooldown, rotated code, adult flag, concurrent completion, replay', async () => {
    const start = await signup(challenge);
    assert.ok(!start.user && start.verificationRequired);
    const initial = inbox.get(email);
    assert.ok(initial && !JSON.stringify(start).includes(initial));
    await verify(null, initial);
    await verify(start, 'wrong');
    await request('auth/resend', 429, {}, start);
    release();
    const next = await request('auth/resend', 202, {}, start);
    await verify(start, initial);
    const current = inbox.get(email);
    if (current !== initial) await verify(next, initial);
    const proof = await verify(next, current, 200);
    assert.ok(proof.passwordRequired);
    assert.equal(get('SELECT count(*) n FROM users').n, 0);
    await request('discover', 401, null, proof);
    await verify(next, current);
    await request('auth/complete', 400, { ...details, adult: false }, proof);
    await request('auth/complete', 400, { ...details, email: 'other@campus.invalid' }, proof);
    const pair = await Promise.allSettled([request('auth/complete',200,details,proof),request('auth/complete',200,details,proof)]);
    assert.equal(pair.filter(v=>v.status==='fulfilled').length,1);
    assert.equal(pair.find(v=>v.status==='rejected').reason.actual,400);
    account = pair.find(v=>v.status==='fulfilled').value;
    assert.ok(account.user.emailVerified && !account.user.moderator);
    await request('auth/complete',400,details,proof);
    assert.equal(get('SELECT count(*) n FROM users').n, 1);
  });
  await t.test('owner-only review, stale browser identity, forged grants and session replay', async () => {
    await request('moderation',403,null,account, { 'X-Admin':'true' });
    await request('moderation/1',403,{ decision:'dismissed', moderator:true },account);
    await request('auth/me',401,null,account,{ 'X-UIT-Viewer': '1000' });
    await request('auth/me',401,null,{user:account.user,cookie:account.cookie.split('; ').find(x=>x.startsWith('uit_media='))});
    await request('auth/logout',403,{},account, { 'X-UIT-Request':'' });
    await request('auth/me',200,null,account);
    await request('auth/logout',200,{},account);
    await request('auth/me',401,null,account);
    await request('auth/session',204,null,account);
    release();
    const duplicate = await signup(challenge);
    const known = await verify(duplicate,inbox.get(email),200);
    assert.ok(known.signInRequired && !known.user && !known.passwordRequired);
    app.locals.testMailbox = undefined;
    const login = await request('auth/login',200,details);
    assert.equal(login.user.id,account.user.id);
    const wrong = await request('auth/login',401,{...details,password:randomUUID()});
    const missing = await request('auth/login',401,{...details,email:'empty@campus.invalid'});
    assert.equal(wrong.error,missing.error);
    app.locals.testMailbox = async (address,code)=>inbox.set(address,code);
  });
  await t.test('expiration, attempt limit, delivery quota and old password-only account upgrade', async ctx => {
    // Start a fresh IP window without changing server limits.
    const clock = Date.now.bind(Date);
    ctx.mock.method(Date, 'now', () => clock() + 61_000);
    const late = {email:'late@campus.invalid'};
    const stale = await signup(late);
    run('UPDATE email_challenges SET expires_at=0');
    await verify(stale,inbox.get(late.email));
    const trial = {email:'trial@campus.invalid'};
    const challenge = await signup(trial);
    run('UPDATE email_challenges SET tries=4');
    await verify(challenge,'invalid');
    await verify(challenge,inbox.get(trial.email));
    process.env.UIT_LIMIT_EMAIL='0';
    await signup({email:'capacity@campus.invalid'},429);
    delete process.env.UIT_LIMIT_EMAIL;
    const old = {email:'old@campus.invalid',password};
    run('INSERT INTO users(email,password_hash,created_at) VALUES(?,?,?)',old.email,await hashPassword(password),new Date().toISOString());
    const first = await request('auth/login',202,old);
    assert.ok(!first.user);
    const confirmed = await verify(first,inbox.get(old.email),200);
    assert.ok(confirmed.user.emailVerified);
    assert.ok((await request('auth/login',200,old)).user.emailVerified);
  });
});
