// Offline heuristic. Never echo a match, line, filename, commit text or credential.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const rules = new Map([
  ['private key', /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----/],
  ['authenticated URL', /(?:postgres(?:ql)?|mongodb(?:\+srv)?|redis|https?|smtp[s]?):\/\/[^\s/\x22\x27:@]+:[^\s/\x22\x27@]+@/i],
  ['cloud token', /\b(?:github_pat_|gh[pousr]_|sk-(?:proj-|live-)?|sk_live_|vercel_blob_rw_|vcp_|npg_|xox[baprs]-|AIza|AKIA|ASIA|SG\.|re_)[a-zA-Z0-9._-]{16,}/],
  ['signed bearer', /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{16,}/],
  ['credential assignment', /(?<!\?["'])\b(?:api[_-]?key|auth[_-]?token|secret|session[_-]?secret|client[_-]?secret|access[_-]?token|smtp[_-]?pass|password|database[_-]?url)["']?\s*[:=]\s*["'](?!(?:current|new|confirm)-password["'])[^"'\s]{12,}["']/i],
  ['browser credential setting', /\bVITE_[A-Z0-9_]*(?:KEY|DB_URL|DATABASE|SECRET|TOKEN|PASS|SMTP|CREDENTIAL)[A-Z0-9_]*/],
  ['authorization value', /\b(?:Basic|Bearer)\s+[A-Za-z0-9+/_=-]{20,}/],
  ['mail credential', /\b(?:smtp_pass|api_key|access_token|client_secret)\s*=\s*[a-z0-9_+/=.:-]{16,}/i],
]);
const unsafePath = /(?:^|\/)(?:\.env(?:\..*)?|\.npmrc|secrets|private|uploads|server\/data)(?:\/|$)|\.(?:db(?:-wal|-shm)?|sqlite\d?|log|key|pem|har|pfx)$/i;
const counts = {};
const problems = [];
function inspect(scope, bytes, path = '') {
  const index = counts[scope] = (counts[scope] || 0) + 1;
  if (unsafePath.test(path) && !path.endsWith('.env.example')) problems.push([scope, index, 'sensitive file type']);
  const text = bytes.toString('latin1');
  for (const [name, pattern] of rules) if (pattern.test(text)) problems.push([scope, index, name]);
}

function git(...args) {
  return execFileSync('git', args, { maxBuffer: 128 * 1024 * 1024, stdio: ['pipe','pipe','pipe'] });
}
function scanDist(dir, scope='build') {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const file = join(dir, e.name);
    if (e.isDirectory()) scanDist(file,scope);
    if (e.isFile()) inspect(scope, readFileSync(file), file.replaceAll('\\','/'));
  }
}

try {
  const files = git('ls-files','-z','--cached','--others','--exclude-standard').toString().split('\0').filter(Boolean);
  for (const file of new Set(files)) if (existsSync(file)) inspect('working', readFileSync(file), file);
  const named = new Map();
  for (const line of git('rev-list','--objects','--all').toString().trim().split('\n')) {
    const [id, ...rest] = line.split(' ');
    named.set(id, rest.join(' '));
  }
  for (const item of git('ls-files','--stage','-z').toString().split('\0').filter(Boolean)) {
    const [meta, file] = item.split('\t');
    named.set(meta.split(' ')[1], file);
  }
  const batch = execFileSync('git', ['cat-file','--batch'], {
    input: [...named.keys()].join('\n') + '\n', maxBuffer: 256 * 1024 * 1024, stdio: ['pipe','pipe','pipe'],
  });
  let i = 0;
  while (i < batch.length) {
    const end = batch.indexOf(10, i);
    const [oid, type, length] = batch.subarray(i, end).toString().split(' ');
    if (!Number.isInteger(Number(length))) throw new Error();
    i = end + 1;
    if (type !== 'tree') inspect('history+index', batch.subarray(i, i + Number(length)), named.get(oid));
    i += Number(length) + 1;
  }
  if (existsSync('web/dist')) scanDist('web/dist');
  else if (process.argv.includes('--require-build')) throw new Error();
  if (process.argv.includes('--preview')) {
    const {verifiedTree}=await import('./preview-fixture.mjs');
    scanDist(verifiedTree(),'preview');
  }
  console.log('Scanned', counts);
  for (const [scope, index, category] of problems) console.error(scope, 'item', index, category);
  if (problems.length) process.exitCode = 1;
  else console.log('No matching credential patterns.');
} catch {
  console.error('Scan incomplete. Confirm Git access, file availability and build output.');
  process.exitCode = 2;
}
