// A standalone loopback-only fixture process. Never imported by the app.
import { randomUUID } from 'node:crypto';
import express from 'express';
import sharp from 'sharp';
if (process.env.VERCEL || process.env.NODE_ENV === 'production') throw new Error('Preview unavailable here.');
for (const k of Object.keys(process.env)) {
  if (k.endsWith('BLOB_READ_WRITE_TOKEN') || /^(BLOB_STORE_ID|UIT_|SMTP_|DATABASE_URL)/.test(k)) delete process.env[k];
}
Object.assign(process.env, { NODE_ENV: 'test', DB_PATH: ':memory:', ALLOWED_EMAIL_DOMAINS: 'campus.invalid', UIT_PREVIEW: '1' });
const { default: app } = await import('../server/src/index.js');
const { authRouter } = await import('../server/src/routes/auth.js');
const { createSession, hashPassword, throttle } = await import('../server/src/auth.js');
const { run, nowIso, usesBlob } = await import('../server/src/db.js');
const { DB_PATH } = await import('../server/src/config.js');
if (DB_PATH !== ':memory:' || usesBlob()) throw new Error('Preview requires isolated memory storage.');
app.locals.preview = true;
const hash = await hashPassword(randomUUID());
const palette = [['#705989','#ed9ba3'],['#313c73','#ffa890'],['#395f69','#ebb582'],['#493960','#d18295'],['#332756','#aaa1d8']];
async function makeProfile(i) {
  const id = run('INSERT INTO users(email,password_hash,created_at,email_verified_at) VALUES(?,?,?,?)',
    randomUUID() + '@campus.invalid', hash, nowIso(), nowIso()).lastInsertRowid;
  if (i === -1) return id;
  const [name,major,bio,answer,tags] = [
    ['River','Software Engineering','Collecting sunsets between classes.','A coffee and a quiet corner.',['Coffee','Photography','Chess']],
    ['Luna','Knowledge Engineering','Film camera in my bag, pocket chess set in my jacket.','A walk to the tea shop with a friend.',['Photography','Chess','Coffee']],
    ['Kai','Business Information Systems','I draw buildings on the backs of lecture notes.','Trading sketches over a cup of tea.',['Painting','Coffee']],
    ['Nova','Cyber Security','Usually somewhere near the badminton court.','One quick game before class.',['Badminton','Cycling','Chess']],
    ['Sky','Embedded Systems','Learning to cook one street food recipe each weekend.','Comparing notes on the best snacks.',['Street food','Cooking']],
  ][i];
  const [a,b] = palette[i];
  const picture = Buffer.from(`<svg width="760" height="920" xmlns="http://www.w3.org/2000/svg">
    <defs><linearGradient id="d" x2="0" y2="1"><stop stop-color="${a}"/><stop offset=".74" stop-color="${b}"/></linearGradient></defs>
    <rect width="760" height="920" fill="url(#d)"/><circle cx="${250+i*55}" cy="303" r="123" fill="#ffe6c5"/>
    <path d="M0 490 Q155 400 400 470T760 425V920H0Z" fill="${a}" opacity=".58"/>
    <path d="M0 396 Q240 537 400 507T760 528V920H0Z" fill="${a}"/>
    <path d="M0 621Q430 410 760 640V920H0Z" fill="#261d42" opacity=".8"/>
    <path d="M162 180q0 26 28 26-28 0-28 26 0-26-28-26 28 0 28-26M558 123q0 18 18 18-18 0-18 18 0-18-18-18 18 0 18-18" fill="#fff4d9"/>
    </svg>`);
  const image = await sharp(picture).webp().toBuffer();
  const url = '/uploads/' + randomUUID() + '.webp';
  run('INSERT INTO private_photos(url,owner_id,image) VALUES(?,?,?)',url,id,image);
  run(`INSERT INTO profiles(user_id,display_name,birthdate,gender,interested_in,major,study_year,study_semester,
    bio,interests,photos,is_complete,updated_at,paused,consented_at,campus_visible,prompts,intention,free_time_enabled)
    VALUES(?,?,?,?,'everyone',?,?,?,?,?,?,1,?,0,?,1,?,'Friendship',1)`,
    id,name,(2001+i)+'-04-14',i%2?'woman':'man',major,i%4+1,1,bio,JSON.stringify(tags),JSON.stringify([url]),nowIso(),nowIso(),
    JSON.stringify([{question:'My ideal lecture break', answer}]));
  run("INSERT INTO availability(user_id,day,slot) VALUES(?,1,'lunch')",id);
  return id;
}
const people = [];
for (let i=0;i<5;i++) people.push(await makeProfile(i));
const [river,luna,kai] = people;
run("INSERT INTO swipes(swiper_id,target_id,action,created_at) VALUES(?,?,'like',?)",luna,river,nowIso());
for (const [a,b] of [[river,kai],[kai,river]]) run("INSERT INTO swipes(swiper_id,target_id,action,created_at) VALUES(?,?,'like',?)",a,b,nowIso());
const match = run('INSERT INTO matches(user_a,user_b,created_at) VALUES(?,?,?)',river,kai,nowIso()).lastInsertRowid;
run('INSERT INTO messages(match_id,sender_id,body,created_at) VALUES(?,?,?,?)',match,kai,'Tea after class on Tuesday?',nowIso());
authRouter.post('/local-preview', throttle(10), async (req,res,next) => {
  try {
    const id = req.body?.fresh === true ? await makeProfile(-1) : river;
    await createSession(id,res);
    res.json({ ok:true });
  } catch (err) { next(err); }
});
const server = express();
const host = '127.0.0.1:4178';
server.use((req,res,next) => {
  if (req.get('host') !== host || (req.get('origin') && req.get('origin') !== 'http://' + host)) return res.sendStatus(403);
  if (['/api/auth/login','/api/auth/signup','/api/auth/verify','/api/auth/resend','/api/auth/complete'].includes(req.path)) return res.sendStatus(403);
  next();
});
server.use(app);
server.listen(4178,'127.0.0.1',() => console.log('Fictional preview at http://' + host));
