// Creates its own short-lived cluster. No remote endpoints, URLs or shared data.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { createServer } from 'node:net';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import pg from 'pg';

export async function startFixtureDatabase() {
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
  const database = 'uit_match_preview';
  async function open(name) {
    const c = new pg.Client({ host, port, user:'fixture', password, database:name, ssl:false, connectionTimeoutMillis:5000 });
    await c.connect();
    connections.push(c);
    await c.query('SET statement_timeout=5000');
    return c;
  }
  const admin = await open('postgres');
  await admin.query('CREATE DATABASE uit_match_preview');
  const a = await open(database);
  const b = await open(database);
  const grants = readFileSync(new URL('../server/migrations/002-preview-runtime.sql', import.meta.url), 'utf8');
  for (const client of [a,b]) {
    await client.query(ddl);
    await client.query(grants);
    await client.query('SET search_path=uit_preview,pg_catalog');
  }
  const ephemeral = randomBytes(32).toString('hex');
  await a.query("ALTER ROLE uit_preview_runtime LOGIN PASSWORD '" + ephemeral + "'");
  const connection = { host, port, database, user: 'uit_preview_runtime', password: ephemeral, ssl: false };
  const runtime = new pg.Client(connection);
  await runtime.connect();
  connections.push(runtime);
  await assert.rejects(runtime.query('SELECT * FROM uit_preview.moderators'), { code:'42501' });
  await assert.rejects(runtime.query('DELETE FROM uit_preview.preview_identity'), { code:'42501' });
  await assert.rejects(runtime.query("INSERT INTO uit_preview.users(email,password_hash,created_at) VALUES('fake@wrong.invalid','','')"), {code:'23514'});
  return { a, b, connection, close };
} catch (e) {
  await close();
  throw e;
}
async function close() {
  await Promise.allSettled(connections.map(c=>c.end()));
  if (started) local('pg_ctl', ['-D',data,'-m','fast','-w','stop']);
  assert.equal(dirname(resolve(root)),resolve(tmpdir()));
  rmSync(root,{recursive:true,force:true,maxRetries:5});
}
}
