// Creates its own short-lived cluster. No remote endpoints, URLs or shared data.
import { spawnSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { createServer } from 'node:net';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import pg from 'pg';

const bin = process.env.UIT_TEST_PG_BIN;
if (!bin) throw Error('Set UIT_TEST_PG_BIN to a local PostgreSQL 17 bin directory.');
for (const k of Object.keys(process.env)) if (/^(PG|DATABASE_URL)/i.test(k)) delete process.env[k];
const host = '127.0.0.1';
const probe = createServer().listen(0, host);
await once(probe, 'listening');
const { port } = probe.address();
await new Promise(done => probe.close(done));
const root = mkdtempSync(join(tmpdir(), 'uit-synthetic-'));
const data = join(root, 'cluster');
const seed = join(root, 'init');
const password = randomBytes(32).toString('hex');
const connections = [];
const ddl = readFileSync(new URL('../server/migrations/001-preview.sql', import.meta.url), 'utf8');
function local(name, args) {
  const cmd = join(bin, name + (process.platform === 'win32' ? '.exe' : ''));
  const result = spawnSync(cmd, args, { stdio: 'ignore', windowsHide: true, timeout: 45000 });
  if (result.status !== 0) throw Error(name + ' failed in disposable cluster.');
}
let started = false;
try {
  writeFileSync(seed, password, { mode: 0o600, flag: 'wx' });
  local('initdb', ['-D', data, '-U', 'fixture', '--encoding=UTF8', '--locale=C',
    '--auth=scram-sha-256', '--pwfile=' + seed, '--no-sync']);
  rmSync(seed);
  local('pg_ctl', ['-D',data,'-o','-p ' + port + ' -h ' + host,'-w','start']);
  started = true;
  for (let i=0; i<2; i++) {
    const c = new pg.Client({ host, port, user:'fixture', password, database:'postgres', ssl:false, connectionTimeoutMillis:5000 });
    await c.connect();
    connections.push(c);
    await c.query('SET statement_timeout=5000');
    await c.query(ddl);
    await c.query('SET search_path=uit_preview,pg_catalog');
  }
  const [a,b] = connections;
  const now = new Date().toISOString();
  for (const email of ['a@campus.invalid','b@campus.invalid']) {
    await a.query('INSERT INTO users(email,password_hash,created_at,email_verified_at) VALUES($1,$2,$3,$3)',
      [email, randomUUID(), now]);
  }
  async function like(c, from, to) {
    await c.query('BEGIN');
    const pair = [Math.min(from,to),Math.max(from,to)];
    await c.query('SELECT pg_advisory_xact_lock($1,$2)',pair);
    await c.query("INSERT INTO swipes(swiper_id,target_id,action,created_at) VALUES($1,$2,'like',$3) ON CONFLICT DO NOTHING", [from,to,now]);
    await c.query(`INSERT INTO matches(user_a,user_b,created_at)
      SELECT $1::integer,$2::integer,$3 WHERE EXISTS
      (SELECT 1 FROM swipes WHERE swiper_id=$4 AND target_id=$5 AND action='like')
      ON CONFLICT DO NOTHING`, [...pair,now,to,from]);
    await c.query('COMMIT');
  }
  await Promise.all([like(a,1,2),like(b,2,1)]);
  const pairs = await a.query('SELECT id FROM matches');
  assert.equal(pairs.rowCount,1);
  const key = randomUUID();
  const results = await Promise.all(connections.map(c => c.query(
    'INSERT INTO messages(match_id,sender_id,body,created_at,client_id) VALUES($1,1,$2,$3,$4) ON CONFLICT DO NOTHING',
    [pairs.rows[0].id, 'Synthetic hello', now, key])));
  assert.equal(results[0].rowCount+results[1].rowCount,1);
  await a.query('DELETE FROM users WHERE id=2');
  for (const table of ['swipes','matches','messages']) assert.equal((await b.query('SELECT 1 FROM ' + table)).rowCount,0);
  console.log('PostgreSQL baseline applied twice. Reciprocal likes, duplicate send and cascade passed.');
} catch (e) {
  console.error('Local PostgreSQL test failed', e.code || e.name, e.position || '', e.stack?.split('\n').find(l=>l.includes('check-postgres.mjs:'))?.trim());
  process.exitCode = 1;
} finally {
  await Promise.allSettled(connections.map(c=>c.end()));
  if (started) local('pg_ctl', ['-D',data,'-m','fast','-w','stop']);
  assert.equal(dirname(resolve(root)),resolve(tmpdir()));
  rmSync(root,{recursive:true,force:true,maxRetries:5});
}
