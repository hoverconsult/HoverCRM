// Customer channel to the Apps Script web app. text/plain avoids a CORS preflight,
// which Apps Script cannot answer; the exec URL's redirect response is CORS-readable.
const cfg = () => window.HC_CONFIG || {};

export const apiReady = () => /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(cfg().apiUrl || '');

export async function api(operation, payload = {}, channel = 'customer') {
  if (!apiReady()) throw Object.assign(Error('OFFLINE'), { code: 'NOT_CONFIGURED' });
  const res = await fetch(cfg().apiUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ channel, operation, payload }),
    signal: AbortSignal.timeout(channel === 'customer' ? 30000 : 90000),
  });
  if (!res.ok) throw Object.assign(Error('HTTP ' + res.status), { code: 'UNAVAILABLE' });
  const out = await res.json();
  if (!out.success) throw Object.assign(Error(out.error?.code || 'ERROR'), { code: out.error?.code || 'ERROR' });
  return out.data;
}

export const ERROR_TEXT = {
  INVALID_INPUT: 'Some details look wrong. Check your phone number (Ghana format, e.g. 024 123 4567) and required fields.',
  RETRYABLE: 'We have received several requests from this number. Wait a few minutes, or message us on WhatsApp.',
  CONFLICT: 'This package needs a corrected design. Use "Request a corrected design" instead.',
  NOT_FOUND: 'We could not find that record. Check the code and phone number.',
  NOT_CONFIGURED: 'Online submission is not switched on yet. Send your request on WhatsApp instead.',
};
export const errorText = e => ERROR_TEXT[e?.code] || 'We could not reach Hover Consult right now. Send your request on WhatsApp instead.';
