// Customer channel to the Apps Script web app.
// On hoverconsult.com the build sets HC_CONFIG.gatewayUrl ('/api/public'): requests go same-origin to the
// Vercel gateway, which forwards them to Apps Script. Bodies too large for a Vercel function (payment
// evidence, supplier quote files) and the GitHub Pages copy go straight to the exec URL.
// Direct calls use text/plain to avoid a CORS preflight, which Apps Script cannot answer.
const cfg = () => window.HC_CONFIG || {};
const GAS = /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/;
export const GATEWAY_MAX = 4000000;
const gateway = () => (typeof cfg().gatewayUrl === 'string' && /^\/api\/[a-z-]+$/.test(cfg().gatewayUrl) ? cfg().gatewayUrl : '');
const direct = () => (GAS.test(cfg().apiUrl || '') ? cfg().apiUrl : '');

export const apiReady = () => !!(gateway() || direct());

export function endpointFor(bodyLength) {
  if (gateway() && (bodyLength <= GATEWAY_MAX || !direct())) return { url: gateway(), viaGateway: true };
  return { url: direct(), viaGateway: false };
}

export async function api(operation, payload = {}, channel = 'customer') {
  if (!apiReady()) throw Object.assign(Error('OFFLINE'), { code: 'NOT_CONFIGURED' });
  const body = JSON.stringify({ channel, operation, payload });
  const { url, viaGateway } = endpointFor(body.length);
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': viaGateway ? 'application/json' : 'text/plain;charset=utf-8' },
    body,
    signal: AbortSignal.timeout(channel === 'customer' ? 30000 : 90000),
  });
  if (!res.ok) {
    const code = res.status === 429 ? 'RETRYABLE' : res.status === 400 ? 'INVALID_INPUT' : 'UNAVAILABLE';
    throw Object.assign(Error('HTTP ' + res.status), { code });
  }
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
