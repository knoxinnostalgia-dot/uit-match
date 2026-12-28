import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import sharp from 'sharp';

// Never run against an existing student database or any external provider.
process.env.NODE_ENV = 'test';
delete process.env.UIT_OWNER_ID;
process.env.DB_PATH = ':memory:';
process.env.ALLOWED_EMAIL_DOMAINS = 'campus.invalid';
for (const key of Object.keys(process.env)) {
  if (key.endsWith('BLOB_READ_WRITE_TOKEN') || /^(VERCEL|BLOB_STORE_ID|UIT_|SMTP_|DATABASE_URL)/.test(key)) delete process.env[key];
}
const { default: app } = await import('../src/index.js');
const inbox = new Map();
app.locals.testMailbox = async (address, code) => inbox.set(address, code);
const { run, get } = await import('../src/db.js');

test('private campus lifecycle with independent adult sessions', async t => {
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const root = 'http://127.0.0.1:' + server.address().port;
  const password = randomUUID();
  async function call(actor, path, method = 'GET', body, expected = 200) {
    const form = body instanceof FormData;
    const headers = { 'X-UIT-Request': '1' };
    if (actor) headers.Cookie = actor.cookie;
    if (actor?.user) headers['X-UIT-Viewer'] = String(actor.user.id);
    if (body && !form) headers['Content-Type'] = 'application/json';
    const res = await fetch(root + (path.startsWith('/uploads/') ? '' : '/api') + path, {
      method, headers, body: form ? body : JSON.stringify(body),
    });
    const json = res.headers.get('content-type')?.includes('application/json');
    const data = json ? await res.json() : Buffer.from(await res.arrayBuffer());
    assert.equal(res.status, expected, method + ' ' + path + ' got ' + res.status + ' ' + (data.error ?? ''));
    if (data.user || data.verificationRequired || data.passwordRequired) {
      assert.ok(!data.token);
      data.cookie = res.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
    }
    return data;
  }
  const credentials = name => ({ email: name + '@campus.invalid', password, adult: true });
  const join = async name => {
    const pending = await call(null, '/auth/signup', 'POST', { email: credentials(name).email }, 202);
    const code = inbox.get(credentials(name).email);
    assert.ok(code && !pending.user);
    const proof = await call(pending, '/auth/verify', 'POST', { code });
    assert.ok(proof.passwordRequired && !proof.user);
    return call(proof, '/auth/complete', 'POST', credentials(name));
  };
  const profile = { displayName: 'Test Alice', gender: 'woman', birthdate: '2002-05-01', interestedIn: 'everyone',
    studyYear: 2, studySemester: 1, major: 'Cyber Security', interests: ['Chess'], consent: true, paused: false,
    intention: 'Friendship', prompts: [{ question: 'My small joy', answer: 'A quiet café' }] };
  const save = (actor, fields, status) => call(actor, '/profile/me', 'PUT', fields, status);
  const deck = async actor => (await call(actor, '/discover')).cards;
  const swipe = (actor, target, action, extra = {}, status) =>
    call(actor, '/swipes', 'POST', { targetId: target.user.id, action, ...extra }, status);
  await call(null, '/auth/signup', 'POST', { ...credentials('noteligible'), adult: false }, 400);
  await call(null, '/auth/signup', 'POST', { ...credentials('outsider'), email: 'test@other.invalid' }, 400);
  const a = await join('alice'), b = await join('bob'), c = await join('casey');
  await save(a, { ...profile, birthdate: '2099-01-01' }, 400);
  await save(a, { ...profile, birthdate: '2003-02-29' }, 400);
  await save(a, { ...profile, studyYear: 5 }, 400);
  await save(a, { ...profile, consent: false }, 400);
  await save(a, profile);
  await save(b, { ...profile, displayName: 'Test Bob', gender: 'man', paused: true });
  await save(c, { ...profile, displayName: 'Test Casey', paused: true });
  assert.equal((await deck(a)).length, 0);
  await swipe(a, b, 'like', {}, 404);
  await save(b, { paused: false });
  const [card] = await deck(a);
  assert.equal(card.major, null);
  assert.equal(card.studyYear, null);
  assert.equal(card.prompts[0].answer, 'A quiet café');
  for (const key of ['birthdate','email','interestedIn','filters','cells','studentId']) assert.ok(!(key in card));
  await save(a, { filters: { year: 2, semester: 1, major: 'Cyber Security', interest: 'Chess' } });
  assert.equal((await deck(a)).length, 0);
  await save(b, { campusVisible: true });
  assert.equal((await deck(a)).length, 1);
  await save(a, { filters: { interest: 'Cats' } });
  await swipe(a, b, 'like', {}, 404);
  await save(a, { filters: {} });
  const photo = await sharp({ create: { width: 80, height: 100, channels: 3, background: '#925798' } }).png().withMetadata().toBuffer();
  async function upload(bytes, expected) {
    const payload = new FormData();
    payload.set('photo', new Blob([bytes], { type: 'image/png' }), 'demo.png');
    return call(b, '/profile/photos', 'POST', payload, expected);
  }
  await upload('not a photo', 400);
  await upload(Buffer.alloc(4_000_001), 413);
  const { url } = await upload(photo, 201);
  await call(null, url, 'GET', undefined, 404);
  process.env.UIT_LIMIT_PHOTOBYTES = '1';
  await upload(photo, 429);
  const info = await sharp(await call(a, url)).metadata();
  delete process.env.UIT_LIMIT_PHOTOBYTES;
  process.env.UIT_LIMIT_MEDIABYTES = '0';
  await call(a, url, 'GET', undefined, 429);
  delete process.env.UIT_LIMIT_MEDIABYTES;
  assert.equal(info.format, 'webp');
  assert.equal(info.exif, undefined);
  await save(a, { photos: [url] }, 400);
  const shared = { day: 1, slot: 'lunch' };
  await call(a, '/profile/availability', 'PUT', { enabled: true, cells: [shared] });
  await call(b, '/profile/availability', 'PUT', { enabled: true, cells: [shared, { day: 3, slot: 'l1' }] });
  assert.deepEqual((await deck(a))[0].freeTime.slots, []);
  const fate = await call(a, '/fate');
  assert.equal(fate.person.userId, b.user.id);
  await save(b, { paused: true });
  assert.equal((await call(a, '/fate')).person, null);
  await call(a, url, 'GET', undefined, 404);
  await save(b, { paused: false });
  await swipe(a, b, 'pass');
  await call(a, '/swipes/rewind', 'POST');
  const first = await swipe(a, b, 'like', { sparkPrompt: 0 });
  assert.equal(first.match, null);
  assert.equal((await call(b, '/admirers')).count, 1);
  const { match } = await swipe(b, a, 'like');
  assert.equal(match.freeTime.slots.length, 1);
  assert.ok(match.sparks[0].note.includes('My small joy'));
  const path = '/matches/' + match.id;
  const messages = path + '/messages';
  await call(c, path, 'GET', undefined, 404);
  await call(c, messages, 'POST', { body: 'Denied' }, 404);
  await call(c, messages, 'GET', undefined, 404);
  const beforeMessage = (await call(b, '/notifications')).unread;
  const clientId = randomUUID();
  const one = await call(a, messages, 'POST', { body: 'Hello', clientId }, 201);
  const replay = await call(a, messages, 'POST', { body: 'Hello', clientId });
  assert.equal(replay.message.id, one.message.id);
  await call(a, messages, 'POST', { body: 'Changed', clientId }, 409);
  assert.equal((await call(b, '/notifications')).unread, beforeMessage + 1);
  assert.ok(!(await call(b, '/notifications')).messages);
  await call(c, path + '/date-ideas', 'GET', undefined, 404);
  await call(c, path + '/plans', 'POST', { title: 'Test' }, 404);
  const own = await call(c, '/profile/availability?userId=' + b.user.id);
  assert.equal(own.cells.length, 0);
  await call(c, '/profile/' + b.user.id, 'GET', undefined, 404);
  await call(c, '/reports', 'POST', { userId:b.user.id, reason:'Synthetic' },404);
  await call(c, '/blocks', 'POST', { userId:b.user.id },404);
  assert.deepEqual(await deck(c), []);
  const quoted = "O’Test's <b>plain text</b>";
  await save(a,{bio: quoted, moderator:true, emailVerified:true});
  assert.equal((await call(b,path)).match.profile.bio,quoted);
  await call(a, '/moderation', 'GET', undefined,403);
  assert.equal((await call(b, messages)).messages.at(-1).body, 'Hello');
  assert.equal((await call(a, '/matches')).matches.length, 1);
  assert.equal((await call(b,'/notifications')).unread,0);
  process.env.UIT_LIMIT_MESSAGE='0';
  await call(b,messages,'POST',{body:'Quota test'},429);
  delete process.env.UIT_LIMIT_MESSAGE;
  for (let n = 0; n < 30; n++) await call(b, messages, 'POST', { body: 'Synthetic ' + n }, 201);
  await call(b, messages, 'POST', { body: 'Wait' }, 429);
  await call(a, path, 'DELETE');
  await call(a, messages, 'GET', undefined, 404);
  await swipe(a, b, 'like', {}, 404);
  await save(c, { paused: false });
  await swipe(c, b, 'like', { sparkPhoto: 0 });
  const second = await swipe(b, c, 'like');
  await call(c, '/reports', 'POST', { userId: b.user.id, reason: 'Synthetic review' });
  await call(c, '/blocks', 'POST', { userId: b.user.id });
  await call(b, '/matches/' + second.match.id, 'GET', undefined, 404);
  await call(c, url, 'GET', undefined, 404);
  await call(c, '/moderation', 'GET', undefined, 403);
  run('INSERT INTO moderators(user_id,approved_at) VALUES(?,?)', a.user.id, new Date().toISOString());
  await call(a, '/moderation', 'GET', undefined, 403);
  process.env.UIT_OWNER_ID = String(a.user.id);
  const queue = (await call(a, '/moderation')).reports;
  assert.equal(queue.length, 1);
  await call(a, '/moderation/' + queue[0].id, 'POST', { decision: 'suspended' });
  await call(b, '/auth/me', 'GET', undefined, 401);
  await call(b, '/auth/login', 'POST', credentials('bob'), 401);
  await call(a, '/auth/logout', 'POST');
  await call(a, '/auth/me', 'GET', undefined, 401);
  const again = await call(null, '/auth/login', 'POST', credentials('alice'));
  assert.equal(again.profile.displayName, 'Test Alice');
  await call(c, '/profile/me', 'DELETE', { password: 'incorrect' }, 403);
  await call(c, '/profile/me', 'DELETE', { password });
  await call(c, '/auth/me', 'GET', undefined, 401);
  assert.equal(get('SELECT 1 FROM profiles WHERE user_id=?', c.user.id), undefined);
});
