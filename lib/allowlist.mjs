// Explicit operations the browser may reach through the Vercel gateway.
// Public channels: the Apps Script doPost already routes these to its own allowlists
// (portalHandle_, payHandle_, supHandle_, siteHandle_) and validates every payload itself.
export const PUBLIC_CHANNELS = {
  customer: new Set(['portal.config', 'portal.prices', 'portal.recommend', 'portal.quote', 'portal.order', 'portal.ticket',
    'portal.registerSystem', 'portal.referral.join', 'portal.referral.status', 'portal.ticketPhoto', 'portal.ticketStatus']),
  pay: new Set(['pay.view', 'pay.submitEvidence', 'pay.paystackStart', 'pay.paystackReport', 'pay.receipt']),
  supplier: new Set(['sup.view', 'sup.submit', 'sup.confirmAll']),
  // hoverconsult.com pages: activity, form copies, careers and gallery (apps-script/Website.gs siteHandle_)
  site: new Set(['site.event', 'site.lead', 'site.jobs', 'site.apply', 'site.applicationStatus', 'site.gallery']),
};

// Signed-envelope operations (verifyEnvelope_ + route_ in Apps Script). Copied from the original
// gateway (gateway/lib/security.mjs). Staff operations need a verified Google identity; Apps Script
// still applies requireRole_ to every one of them.
export const SIGNED_PUBLIC_OPS = new Set(['health.check', 'config.public', 'quote.calculate', 'quote.previewAcceptance', 'quote.accept',
  'installation.previewHandover', 'installation.acceptHandover']);
export const STAFF_OPS = new Set(('auth.session staff.invite workspace.list diagnostics.run service.create installation.photo customer.create customer.list ' +
  'property.create quote.create quote.read quote.revise quote.issueAcceptance payment.record payment.balance catalog.list customer.import consent.record ' +
  'email.queue email.bulkQueue quote.pdf procurement.record report.preview report.generate notification.enqueueAppointment notification.list ' +
  'notification.cancel appointment.create appointment.reschedule appointment.cancel appointment.list maintenance.createDraft maintenance.list ' +
  'asset.scanOpportunities asset.listOpportunities service.diagnostic service.reviewDiagnostic service.readReports service.estimate ' +
  'asset.registerExternal service.issueToken service.assign asset.passport stock.receipt stock.list asset.equipmentRecord asset.activate ' +
  'installation.reconcile installation.issueHandover installation.checklist installation.test installation.review installation.evidenceRead ' +
  'installation.release installation.read installation.dispatch installation.receive followup.create').split(' '));

const TOKEN_OPS = ['quote.previewAcceptance', 'quote.accept', 'installation.previewHandover', 'installation.acceptHandover'];

// Vercel functions accept at most 4.5 MB request bodies. Larger uploads (payment evidence,
// supplier quotes) go straight from the browser to Apps Script, as on GitHub Pages.
export const MAX_GATEWAY_BODY = 4_000_000;

export function validatePublic(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error('INVALID_INPUT');
  if (!Object.keys(input).every(k => ['channel', 'operation', 'payload'].includes(k))) throw Error('INVALID_INPUT');
  const ops = PUBLIC_CHANNELS[input.channel];
  if (!ops || !ops.has(input.operation)) throw Error('INVALID_INPUT');
  const p = input.payload ?? {};
  if (typeof p !== 'object' || Array.isArray(p) || p === null) throw Error('INVALID_INPUT');
  return { channel: input.channel, operation: input.operation, payload: p };
}

export function validateSigned(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || !Object.keys(input).every(k => ['operation', 'payload'].includes(k))) throw Error('INVALID_INPUT');
  if (!SIGNED_PUBLIC_OPS.has(input.operation) && !STAFF_OPS.has(input.operation)) throw Error('INVALID_INPUT');
  const p = input.payload ?? {};
  if (typeof p !== 'object' || Array.isArray(p) || !p) throw Error('INVALID_INPUT');
  if (TOKEN_OPS.includes(input.operation) && !/^[-_a-zA-Z0-9]{43}$/.test(p.token || '')) throw Error('INVALID_INPUT');
  if (input.operation === 'quote.calculate' && (typeof p.packageId !== 'string' || p.packageId.length > 100 || !['residential', 'institutional'].includes(p.customerType))) throw Error('INVALID_INPUT');
  return p;
}
