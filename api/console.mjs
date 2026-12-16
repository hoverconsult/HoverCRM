// GET /solarmallgh/crm (rewritten here) — transitional route to the staff console.
// The console (apps-script/Index.html) depends on google.script.run, so it keeps running on the
// Apps Script web app. This keeps one bookmarkable address on hoverconsult.com.
import { gasUrl } from '../lib/apps-script-client.mjs';
import { fail } from '../lib/http.mjs';

export default function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return fail(res, 405, 'METHOD');
  const target = gasUrl();
  if (!target) return fail(res, 503, 'CONFIG');
  res.statusCode = 302;
  res.setHeader('Location', target.toString());
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.end();
}
