/* hoverconsult.com additions (added to every corporate page by tools/vercel-build.mjs).
   1. Tells the staff console what happens on the site, through the same-origin gateway (/api/public, channel "site"):
      - a copy of every website form after the browser accepts it (the page's own handler still sends it as before)
      - the first use of the load estimator in a visit, and each Power Clinic article read
      No cookies; one random visit id in sessionStorage so a refresh is not counted twice. Files are never copied.
   2. Header menu on the new pages, Jobs delivered photos on the home page and /our-work/, photo lightbox. */
(function () {
  'use strict';
  var API = '/api/public';
  var LEAD_FORMS = {
    bookingForm: 'CONSULTATION_BOOKING', requestForm: 'TECH_REVIEW_REQUEST', quoteVerifyForm: 'QUOTE_VERIFICATION',
    evAssessmentForm: 'EV_ASSESSMENT', clinicForm: 'CLINIC_SUBMISSION', productReviewForm: 'PRODUCT_REVIEW', newsletterForm: 'NEWSLETTER_SIGNUP'
  };
  var SKIP = { attribution: 1, consent: 1, quoteFile: 1, quoteImage: 1, paymentProof: 1 };

  function session() {
    try {
      var s = sessionStorage.getItem('hc:visit');
      if (!s) { s = 'v-' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36); sessionStorage.setItem('hc:visit', s); }
      return s;
    } catch (e) { return ''; }
  }
  function send(operation, payload, keepalive) {
    if (!window.fetch) return Promise.resolve(null);
    return fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, keepalive: !!keepalive,
      body: JSON.stringify({ channel: 'site', operation: operation, payload: payload }) })
      .then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
  }
  window.HCSite = { send: send, session: session };

  /* ---- activity ---- */
  function activity(type, title) { send('site.event', { type: type, page: location.pathname, title: (title || '').slice(0, 200), session: session() }, true); }
  var art = document.body && document.body.dataset && document.body.dataset.articleId;
  if (art) activity('CLINIC_VIEW', document.body.dataset.articleTitle || document.title.replace(/\s*\|.*$/, ''));
  var calc = document.getElementById('calculator');
  if (calc) {
    var started = false;
    var start = function () { if (started) return; started = true; activity('CALCULATOR_START', 'Load estimator'); };
    ['input', 'change'].forEach(function (ev) { calc.addEventListener(ev, start, { capture: true }); });
    calc.addEventListener('click', function (e) { if (e.target.closest('button,select')) start(); }, { capture: true });
  }

  /* ---- copies of website forms ---- */
  function fieldsOf(form) {
    var out = {}, n = 0;
    new FormData(form).forEach(function (v, k) {
      if (typeof v !== 'string' || SKIP[k] || n >= 28 || !/^[A-Za-z][A-Za-z0-9_]{0,40}$/.test(k)) return;
      if (v.trim()) { out[k] = v.slice(0, 2000); n++; }
    });
    var svc = form.querySelector('#paymentService');
    if (svc && svc.selectedOptions && svc.selectedOptions[0]) out.paymentService = svc.selectedOptions[0].textContent.slice(0, 200);
    if (form.id === 'requestForm') { var est = document.getElementById('estimateTitle'); if (est && !/Build your load/.test(est.textContent)) out.estimate = est.textContent.trim().slice(0, 300); }
    var files = [].slice.call(form.querySelectorAll('input[type=file]')).filter(function (i) { return i.files && i.files.length; }).map(function (i) { return i.files[0].name; });
    if (files.length) out.attachments = files.join(', ').slice(0, 500) + ' (sent to the website inbox, not copied here)';
    if (document.body.dataset.articleTitle) out.articleTitle = document.body.dataset.articleTitle.slice(0, 200);
    return out;
  }
  var sentKeys = {};
  document.addEventListener('submit', function (e) {
    var form = e.target; if (!(form instanceof HTMLFormElement)) return;
    var type = LEAD_FORMS[form.id] || (form.classList.contains('inline-comment') || form.closest('.comments,.article-comments,#comments') ? 'CLINIC_COMMENT' : '');
    if (!type) return;
    if (form.checkValidity && !form.checkValidity()) return;
    var hp = form.querySelector('[name=website]'); if (hp && hp.value) return;
    var fields = fieldsOf(form), key = type + JSON.stringify(fields);
    if (!Object.keys(fields).length || sentKeys[key]) return;
    sentKeys[key] = 1;
    send('site.lead', { type: type, page: location.pathname, fields: fields }, true);
  }, true);

  /* ---- header menu on pages built from website/_layout.html ---- */
  var toggle = document.querySelector('[data-hc-menu]');
  if (toggle) toggle.addEventListener('click', function () {
    var nav = document.getElementById('primaryNav'), open = !nav.classList.contains('open');
    nav.classList.toggle('open', open); toggle.setAttribute('aria-expanded', String(open));
    document.getElementById('siteHeader').classList.toggle('menu-active', open);
  });

  /* ---- Jobs delivered photos ---- */
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function safeImg(u) { return /^https:\/\/(drive\.google\.com\/thumbnail\?id=[\w-]+&sz=w\d+|lh3\.googleusercontent\.com\/[\w\/=-]+)$/.test(u || '') ? u : ''; }
  function tile(g) {
    var url = safeImg(g.imageUrl); if (!url) return '';
    var sub = [g.location, g.systemSize, g.completedOn ? new Date(g.completedOn + 'T12:00:00Z').toLocaleDateString('en-GB', { month: 'short', year: 'numeric' }) : ''].filter(Boolean).join(' · ');
    return '<figure class="hc-tile"><img src="' + esc(url) + '" alt="' + esc(g.title + (g.location ? ', ' + g.location : '')) + '" loading="lazy" referrerpolicy="no-referrer">' +
      '<figcaption><b>' + esc(g.title) + '</b>' + (sub ? '<small>' + esc(sub) + '</small>' : '') + (g.caption ? '<br>' + esc(g.caption) : '') + '</figcaption><button type="button" aria-label="Enlarge photo: ' + esc(g.title) + '"></button></figure>';
  }
  var grids = document.querySelectorAll('[data-hc-gallery]');
  if (grids.length) send('site.gallery', {}).then(function (r) {
    var items = r && r.success && Array.isArray(r.data) ? r.data : [];
    if (!items.length) return; // keep the illustrative tiles that the build put in the page
    grids.forEach(function (grid) {
      var max = Number(grid.getAttribute('data-hc-gallery')) || 60, html = items.slice(0, max).map(tile).join('');
      if (html) { grid.innerHTML = html; grid.setAttribute('data-live', 'true'); }
      var note = document.querySelector('[data-hc-gallery-note]'); if (note) note.hidden = true;
    });
  });
  var box;
  document.addEventListener('click', function (e) {
    var b = e.target.closest('.hc-tile button'); if (!b) return;
    var img = b.parentNode.querySelector('img'), cap = b.parentNode.querySelector('figcaption');
    if (!box) {
      box = document.createElement('div'); box.className = 'hc-lightbox'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.hidden = true;
      box.innerHTML = '<button type="button" aria-label="Close">✕</button><img alt=""><p></p>';
      box.addEventListener('click', function (ev) { if (ev.target === box || ev.target.tagName === 'BUTTON') close(); });
      document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape' && !box.hidden) close(); });
      document.body.appendChild(box);
    }
    box.querySelector('img').src = img.src; box.querySelector('img').alt = img.alt; box.querySelector('p').textContent = cap ? cap.textContent : '';
    box.hidden = false; box.querySelector('button').focus(); box._from = b;
    function close() { box.hidden = true; if (box._from) box._from.focus(); }
  });
})();
