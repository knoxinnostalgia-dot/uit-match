import { createHash } from 'node:crypto';

// Separate protected deployment, fresh database and a single operator-approved
// recipient. Never interpret a client-provided address as a delivery target.
export function ownerConfig(env) {
  if (env.UIT_MAIL_MODE === undefined) return null;
  const { UIT_MAIL_TO: to, UIT_MAIL_FROM: from, UIT_MAIL_SEND_KEY: key } = env;
  const address = value => typeof value === 'string' && value.length <= 254 &&
    !value.includes('..') && /^[a-z0-9_+-][a-z0-9._+-]{0,63}@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(value);
  if (env.UIT_MAIL_MODE !== 'owner-only' || !address(to) || !address(from) ||
      [to,from].some(v=>/\.(invalid|example|test|localhost)$/.test(v)) ||
      !/^re_[a-zA-Z0-9_-]{16,}$/.test(key || '') || env.UIT_MAIL_ENABLED === 'true') {
    throw Error('Incomplete owner-only delivery settings.');
  }
  const identity = createHash('sha256').update('uit-mail-test:' + to).digest('hex').slice(0,48);
  return { to, from, key, alias: 'mail-' + identity + '@campus.invalid' };
}

export async function sendOwnerCode(config, code, id, transport = fetch) {
  const response = await transport('https://api.resend.com/emails', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(5000),
    headers: { Authorization: 'Bearer ' + config.key, 'Content-Type': 'application/json', 'Idempotency-Key': id },
    body: JSON.stringify({
      from: config.from, to: [config.to], subject: 'UIT Match private mailbox test',
      text: 'Your UIT Match test code is ' + code + '. Use it in the same browser within 10 minutes. Never share it. Ignore this message if you did not request it.',
    }),
  });
  if (!response.ok || !(await response.json()).id) throw Error('Test delivery not accepted.');
}
