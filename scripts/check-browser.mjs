import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdirSync,existsSync } from 'node:fs';
import { resolve } from 'node:path';

const hosted=process.argv.includes('--preview');
if (!hosted && !existsSync('web/dist/index.html')) throw new Error('Run the web build first.');
for (const key of Object.keys(process.env)) {
  if (key.endsWith('BLOB_READ_WRITE_TOKEN') || /^(VERCEL|BLOB_STORE_ID|UIT_(?!TEST_PG_BIN)|SMTP_|DATABASE_URL)/.test(key)) delete process.env[key];
}
Object.assign(process.env, { NODE_ENV:'test', DB_PATH:':memory:', ALLOWED_EMAIL_DOMAINS:'campus.invalid' });
const inbox = new Map();
let server, fixture;
if(hosted){
  const {startPreview}=await import('./preview-fixture.mjs');
  fixture=await startPreview();
  server=fixture.server;
}else{
  const {default:app}=await import('../server/src/index.js');
  app.locals.testMailbox = async (address,code) => inbox.set(address,code);
  server=app.listen(0,'127.0.0.1');
  await once(server,'listening');
}
const __dirname=resolve('test-results', hosted?'protected':'local');
mkdirSync(__dirname,{recursive:true});
const url='http://127.0.0.1:' + server.address().port, pw=randomUUID(), tag=Date.now().toString(36), errors=[];
const btn=(p,name)=>p.getByRole('button',{name,exact:true}).first();
async function shot(p,name,ms=400){await p.waitForTimeout(ms);console.log(name,await p.evaluate(()=>[innerWidth,document.documentElement.scrollWidth,document.documentElement.scrollHeight]));assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'horizontal overflow on '+name);
await p.screenshot({path:__dirname+'/'+name+'.png'})}
const b=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});let current;
async function setup(name,mobile){
const p=current=await b.newPage({viewport:mobile?{width:390,height:844}:{width:1250,height:840},isMobile:mobile,hasTouch:mobile,reducedMotion:mobile?'reduce':'no-preference'});p.setDefaultTimeout(8500);p.on('response',r=>{if(r.url().includes('/uploads/')&&r.status()!==200)errors.push('image '+r.status())});p.on('pageerror',e=>errors.push(e.message));
await p.route('**/*',r=>r.request().url().startsWith(url+'/') ? r.continue() : r.abort());
if(hosted) {
  p.on('response',r=>{
    if (r.status()>=400 && !r.url().endsWith('/api/auth/me') && !r.url().endsWith('/entrance/heart.glb')) {
      console.log('preview response',r.request().method(),new URL(r.url()).pathname.split('/')[1],r.status());
    }
  });
  p.on('console',msg=>{ if(msg.type()==='error' && /Content Security Policy/i.test(msg.text()))console.log('CSP restriction'); });
}
await p.goto(url);
if(hosted){
  await p.locator('[name=key]').fill(fixture.key);
  const unlocked=p.waitForResponse(r=>r.url()===url+'/unlock');
  await btn(p,'Open preview').click();
  assert.equal((await unlocked).status(),303);
  await p.locator('.entrance').waitFor({timeout:12000});
  const test=await p.request.get(url+'/entrance/heart.glb');
  assert.equal(test.status(),404);
  assert.equal((await p.request.get(url+'/api/auth/me')).status(),401);
  const options=await (await p.request.get(url+'/api/meta')).json();
  assert.ok(options.synthetic && !options.emailDelivery);
}
if(!mobile){await p.waitForSelector('canvas');await p.locator('.entrance-still').waitFor({state:'detached'});await shot(p,'webgl');await p.mouse.wheel(0,860);await p.waitForTimeout(1200);await p.keyboard.press('ArrowUp');await shot(p,'touch',1350)}
await p.locator('.entrance-skip').click();await p.locator('.auth-card').waitFor();await p.waitForTimeout(600);
await p.focus('#email');await shot(p,'login'+name);await p.locator('.auth-choices button').last().click();const email=name.toLowerCase()+tag+'@campus.invalid';
await p.focus('#email');await shot(p,'register'+name);assert.equal(await p.locator('#password').count(),0);
await p.fill('#email',email);await p.locator('.auth-submit').click();await p.waitForSelector(hosted?'#demo-inbox':'#code');await shot(p,'verify'+name);
if(!hosted){assert.ok(inbox.has(email));await p.fill('#code',inbox.get(email));}await p.locator('.auth-submit').click();await p.waitForSelector('#password');await p.focus('#password');await shot(p,'password'+name);
await p.fill('#password',pw);await p.locator('input[type=checkbox]').check();
await p.locator('.auth-submit').click();await p.waitForSelector('#name');await p.waitForTimeout(800);
await p.fill('#name',name);await p.fill('#bio',"O’Test's <b>quiet library</b>");await p.fill('#dob','2003-06-12');await p.selectOption('#major',{label:'Software Engineering'});
if(hosted) await p.locator('.photo-add').click();else await p.locator('input[type=file]').setInputFiles('web/public/entrance/twilight-mobile.webp');await shot(p,'onboard'+name);
await p.selectOption('#intention',{label:'Friendship'});await btn(p,'+ Add a prompt').click();await p.locator('.prompt-editor textarea').fill('Chess on the library steps');
await p.locator('.chips button').filter({hasText:'Chess'}).first().click();for(let box of await p.locator('input[type=checkbox]').all())await box.check();
await btn(p,'Continue').click();await p.waitForSelector('.tt');await shot(p,'time'+name);
await p.locator('.tt-cell').first().focus();await p.keyboard.press('Space');assert.equal(await p.locator('.tt-cell').first().getAttribute('aria-pressed'),'true');
await p.locator('.stage button.btn').first().click();await p.waitForURL('**/discover');await p.waitForTimeout(1000);return p}
try{
const a=await setup('Luna',false);await shot(a,'empty');
const bpage=await setup('Kai',true);await bpage.locator('.card.is-top').waitFor();await shot(bpage,'deckmobile');
const nav=async(p,route)=>p.locator('nav a[href="/'+route+'"]').click();
const save=async p=>{const request=p.waitForResponse(r=>r.url().endsWith('/api/profile/me') && r.request().method()==='PUT');await btn(p,'Save changes').click();assert.equal((await request).status(),200);await p.waitForSelector('.save-state.ok')};
await bpage.getByRole('link',{name:'Edit discovery filters'}).click();
await bpage.locator('#filters select').first().selectOption({label:'Cyber Security'});await save(bpage);await nav(bpage,'discover');await bpage.locator('.empty-deck').waitFor();
await bpage.getByRole('link',{name:'Edit discovery filters'}).click();await btn(bpage,'Clear filters').click();await save(bpage);await nav(bpage,'discover');await bpage.locator('.card.is-top').waitFor();
console.log('filtered deck and recovery OK');
const bio=bpage.locator('.panel-bio');
assert.match(await bio.innerText(),/<b>quiet library<\/b>/);
assert.equal(await bio.locator('b').count(),0);
const touch=await bpage.context().newCDPSession(bpage);
for(const x of [310,265,215,170,100,55]){
  await touch.send('Input.dispatchTouchEvent',{type:x===310?'touchStart':'touchMove',touchPoints:[{x,y:338}]});
  await bpage.waitForTimeout(28);
}
await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
await bpage.locator('.rewind').click();await bpage.locator('.card.is-top').waitFor();
await btn(bpage,'Spark').click();await bpage.selectOption('#like-item','prompt:0');await bpage.fill('#spark','Let’s play a game');await shot(bpage,'sparkmobile');await btn(bpage,'Send like').click();await bpage.waitForTimeout(500);
current=a;await a.reload();await a.waitForSelector('.card.is-top');await shot(a,'deckdesktop');await a.keyboard.press('ArrowRight');await a.waitForSelector('.modal');await shot(a,'match',750);
await btn(a,'Keep looking').click();await a.locator('nav a[href="/matches"]').click();await shot(a,'inbox');await a.locator('a[href^="/matches/"]').first().click();
if(!await a.locator('.composer').count())await a.getByText('Chat',{exact:true}).first().click();
await a.locator('.composer input').fill('Hello from a test account');await btn(a,'Send').click();await shot(a,'chat');
current=bpage;await bpage.locator('nav a[href="/matches"]').click();await bpage.locator('.count-badge').first().waitFor();await bpage.locator('a[href^="/matches/"]').first().click();await bpage.locator('.bubble').filter({hasText:'Hello from a test account'}).waitFor();await shot(bpage,'chatmobile');
await btn(bpage,'Plan a date').click();await btn(bpage,'Suggest').waitFor();await shot(bpage,'plan');await btn(bpage,'Suggest').click();await bpage.locator('.plan.proposed').first().waitFor();
await a.reload();await btn(a,'Accept').click();await a.locator('.plan.accepted').waitFor();await bpage.reload();await bpage.locator('.plan.accepted').waitFor();await shot(bpage,'accepted');
console.log('plan accepted by both');
await bpage.context().setOffline(true);await bpage.locator('.offline-info').waitFor();await bpage.fill('.composer input','Unsent test');await btn(bpage,'Send').click();await bpage.locator('.error-box').waitFor();assert.ok(await bpage.locator('.composer input').inputValue()==='Unsent test');await bpage.context().setOffline(false);
console.log('offline draft preserved');
await bpage.locator('nav a[href="/profile"]').click();await shot(bpage,'profilemobile');await bpage.locator('#displayName').fill('Kai Test');await btn(bpage,'Save changes').click();await bpage.locator('.save-state.ok').waitFor();
await bpage.locator('nav a[href="/free-time"]').click();await shot(bpage,'weekmobile');
await bpage.locator('.tt-cell').nth(2).click(); await bpage.locator('.save-state.ok').waitFor();
await nav(bpage,'profile');await bpage.locator('.photo-add').locator('..').locator('.photo-tile').first().waitFor();
await bpage.locator('.photo-tile .remove').first().click();await bpage.locator('.photo-tile').waitFor({state:'detached'});
if(hosted) await bpage.locator('.photo-add').click();else await bpage.locator('input[type=file]').setInputFiles('web/public/entrance/twilight-mobile.webp');await bpage.locator('.photo-tile').first().waitFor();
await bpage.locator('.quick-links a[href$="#visibility"]').click();await bpage.locator('#visibility input').last().uncheck();await save(bpage);await nav(bpage,'discover');await bpage.getByText('Discovery is paused').waitFor();
await nav(bpage,'matches');await bpage.locator('.match-row').first().click();await btn(bpage,'More').click();await btn(bpage,'Report').click();await bpage.fill('#report-details','Fictional scenario');await btn(bpage,'Submit report and block').click();await bpage.waitForURL('**/matches');await a.reload();await a.waitForURL('**/matches');console.log('pause, block/report and peer revocation OK');
await btn(bpage,'Sign out').click();await bpage.locator('.entrance-skip').click();await bpage.fill('#email','kai'+tag+'@campus.invalid');await bpage.fill('#password',pw);await bpage.locator('.auth-submit').click();await bpage.waitForSelector('nav');
await nav(bpage,'profile');await bpage.locator('.quick-links a[href$="#account"]').click();await bpage.locator('.account-removal summary').click();await bpage.fill('#confirm-delete',pw);await bpage.locator('.account-removal input[type=checkbox]').check();await btn(bpage,'Permanently delete my account').click();await bpage.waitForSelector('.entrance');console.log('password-only login and account deletion OK');
const c=await setup('Nova',true);
await c.waitForSelector('.card.is-top');
const like=c.waitForResponse(r=>r.url().endsWith('/api/swipes'));
await c.locator('.deck-actions .like').first().click();
assert.equal((await like).ok(),true);
await nav(a,'discover');await a.waitForSelector('.card.is-top');await a.keyboard.press('ArrowRight');
await a.waitForSelector('.modal');await btn(a,'Keep looking').click();await nav(a,'matches');
await a.locator('a[href^="/matches/"]').first().click();await btn(a,'More').click();await btn(a,'Unmatch').click();
await a.waitForURL('**/matches');
const refresh=c.waitForResponse(r=>r.url().endsWith('/api/matches'));
await nav(c,'matches');
assert.equal((await (await refresh).json()).matches.length,0);
console.log('Touch pass, inert text and reciprocal unmatch OK');
console.log('errors',errors);assert.deepEqual(errors,[]);
} catch(e){
  console.error('Browser check failed',e.name, e.stack?.split('\n').find(s=>s.includes('check-browser.mjs:'))?.trim());
  console.error('last selectors',String(e.message).split('\n').filter(x=>x.includes('waiting for')).slice(0,1).map(x=>x.slice(0,110)));
  if(current)console.log('Visible page',await current.title(), 'JS error count', errors.length);
  process.exitCode=1;
} finally {await b.close();if(fixture)await fixture.close();else server.close();}
