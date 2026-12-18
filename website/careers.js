/* /careers/: open positions (site.jobs), application with CV (site.apply), status check (site.applicationStatus). */
(function () {
  'use strict';
  var send = window.HCSite && window.HCSite.send, $ = function (id) { return document.getElementById(id); };
  var TYPE = { FULL_TIME: 'Full time', PART_TIME: 'Part time', CONTRACT: 'Contract', INTERNSHIP: 'Internship', NATIONAL_SERVICE: 'National service' };
  var MAX = 2500000, jobs = [];
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function date(d) { return d ? new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : ''; }
  function status(id, text, kind) { var el = $(id); el.className = 'hc-status' + (kind ? ' ' + kind : ''); el.textContent = text; }
  function render() {
    var box = $('jobs'), sel = $('jobSelect');
    if (!jobs.length) {
      box.innerHTML = '<div class="hc-job"><h3>No open positions right now</h3><p>We are always glad to hear from qualified solar installers, electrical engineers, technicians and sales staff. Send a general application below and we will contact you when a suitable role opens.</p><a class="btn primary" href="#apply">Send a general application</a></div>';
      return;
    }
    box.innerHTML = jobs.map(function (j) {
      return '<article class="hc-job" id="job-' + esc(j.reference) + '"><h3>' + esc(j.title) + '</h3><div class="meta"><span>' + esc(j.location) + '</span><span>' + esc(TYPE[j.employmentType] || j.employmentType) + '</span>' +
        (j.department ? '<span>' + esc(j.department) + '</span>' : '') + (j.closingDate ? '<span>Apply by ' + esc(date(j.closingDate)) + '</span>' : '') + '</div><p>' + esc(j.summary) + '</p>' +
        (j.description || j.requirements ? '<details><summary>Full description and requirements</summary>' + (j.description ? '<div class="body">' + esc(j.description) + '</div>' : '') + (j.requirements ? '<h4>Requirements</h4><div class="body">' + esc(j.requirements) + '</div>' : '') + '</details>' : '') +
        '<a class="btn primary" href="#apply" data-apply="' + esc(j.jobId) + '">Apply for this role</a> <span class="hc-note">Ref ' + esc(j.reference) + '</span></article>';
    }).join('');
    jobs.forEach(function (j) { sel.add(new Option(j.title + ' — ' + j.location, j.jobId), sel.options.length - 1); });
    var want = new URLSearchParams(location.search).get('job');
    var hit = jobs.find(function (j) { return j.jobId === want || j.reference === want; });
    sel.value = hit ? hit.jobId : jobs[0].jobId;
  }
  if (!send) { $('jobs').innerHTML = '<p class="hc-note">Open positions could not be loaded. Email hoverconsult@gmail.com.</p>'; return; }
  send('site.jobs', {}).then(function (r) {
    if (!r || !r.success) { $('jobs').innerHTML = '<p class="hc-note">Open positions could not be loaded right now. You can still send a general application below.</p>'; return; }
    jobs = r.data || []; render();
  });
  document.addEventListener('click', function (e) { var a = e.target.closest('[data-apply]'); if (a) $('jobSelect').value = a.getAttribute('data-apply'); });
  function readFile(file) {
    return new Promise(function (res, rej) { var fr = new FileReader(); fr.onload = function () { res(String(fr.result).split(',')[1]); }; fr.onerror = rej; fr.readAsDataURL(file); });
  }
  var ERR = { INVALID_INPUT: 'Some details look wrong. Check your phone number (e.g. 024 123 4567), email, and that the CV is a PDF or Word file under 2.5 MB.', CONFLICT: 'You have already applied for this position with this email. We will be in touch.', NOT_FOUND: 'This position has just closed. Choose another position or send a general application.', RETRYABLE: 'Too many applications from this connection or email. Please try again in an hour.' };
  $('applyForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var f = e.currentTarget, btn = f.querySelector('[type=submit]'), d = new FormData(f), file = $('cvFile').files[0];
    if (!f.checkValidity()) { f.reportValidity(); status('applyStatus', 'Please complete the required fields.', 'err'); return; }
    if (!file && !String(d.get('cvLink') || '').trim()) { status('applyStatus', 'Attach your CV or paste a link to it.', 'err'); return; }
    if (d.get('cvLink') && !/^https:\/\//.test(d.get('cvLink'))) { status('applyStatus', 'The CV link must start with https://', 'err'); return; }
    if (file && (file.size > MAX || !/\.(pdf|docx?)$/i.test(file.name))) { status('applyStatus', 'The CV must be a PDF or Word file of at most 2.5 MB.', 'err'); return; }
    if (d.get('website')) return;
    btn.disabled = true; status('applyStatus', 'Sending your application…');
    (file ? readFile(file) : Promise.resolve(null)).then(function (b64) {
      var p = { jobId: d.get('jobId'), name: d.get('name').trim(), email: d.get('email').trim(), phone: d.get('phone').trim(), location: (d.get('location') || '').trim(), coverNote: (d.get('coverNote') || '').trim(), cvLink: (d.get('cvLink') || '').trim(), consent: true };
      if (b64) p.cv = { name: file.name, mimeType: file.type || '', base64: b64 };
      return send('site.apply', p);
    }).then(function (r) {
      if (r && r.success) { status('applyStatus', 'Application received. Your reference is ' + r.data.reference + '. A confirmation has been sent to your email.', 'ok'); f.reset(); }
      else status('applyStatus', (r && r.error && ERR[r.error.code]) || 'We could not send your application right now. Email your CV to hoverconsult@gmail.com instead.', 'err');
    }).catch(function () { status('applyStatus', 'We could not read the CV file. Try again, or paste a link to your CV.', 'err'); })
      .then(function () { btn.disabled = false; });
  });
  $('statusForm').addEventListener('submit', function (e) {
    e.preventDefault(); var f = e.currentTarget, d = new FormData(f);
    if (!f.checkValidity()) { f.reportValidity(); return; }
    status('statusResult', 'Checking…');
    send('site.applicationStatus', { reference: d.get('reference').trim().toUpperCase(), email: d.get('email').trim() }).then(function (r) {
      if (r && r.success) status('statusResult', r.data.position + ' (' + r.data.reference + '): ' + r.data.statusText + '. Last update ' + date(r.data.updatedAt) + '.', 'ok');
      else status('statusResult', r && r.error && r.error.code === 'NOT_FOUND' ? 'No application matches that reference and email.' : 'Status could not be checked right now. Please try again later.', 'err');
    });
  });
})();
