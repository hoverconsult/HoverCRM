// Signed envelope, byte-compatible with verifyEnvelope_ in apps-script/Security.gs:
//   signature = base64url(HMAC-SHA256(API_SIGNING_SECRET, ts + "\n" + nonce + "\n" + body)), no padding
//   ts = ms epoch (Apps Script allows ±120 s), nonce = hex (32-64 chars, single use), body = JSON string.
import { createHmac, randomBytes, randomUUID } from 'node:crypto';

export function envelope(operation, payload, identity, secret, now = Date.now()) {
  if (!secret || secret.length < 43) throw Error('CONFIG');
  const body = JSON.stringify({ operation, payload, identity, requestId: randomUUID() });
  if (body.length > 100000) throw Error('INVALID_INPUT');
  const ts = now, nonce = randomBytes(24).toString('hex');
  return { body, ts, nonce, signature: createHmac('sha256', secret).update(`${ts}\n${nonce}\n${body}`).digest('base64url') };
}
