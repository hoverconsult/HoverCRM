// Cookie and storage notice for SolarMallGH and hoverconsult.com. Self-contained (no imports) so the corporate
// site can load it too. We only use storage the site needs to work, so this is a notice, not a consent switch;
// if analytics or advertising tags are ever added, they must wait for an explicit "Accept" here first.
(function () {
  var KEY = 'hc:cookie-notice', POLICY = 'https://hoverconsult.com/cookies/';
  try { if (localStorage.getItem(KEY)) return; } catch (e) { return; }
  function show() {
    if (document.getElementById('hc-cookie')) return;
    var bar = document.createElement('div');
    bar.id = 'hc-cookie'; bar.setAttribute('role', 'region'); bar.setAttribute('aria-label', 'Cookie notice');
    bar.style.cssText = 'position:fixed;left:12px;right:12px;bottom:12px;z-index:2147483000;max-width:640px;margin:0 auto;background:#000D21;color:#fff;border-top:3px solid #F5B91B;border-radius:12px;padding:14px 16px;box-shadow:0 8px 30px rgba(0,0,0,.35);font:15px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;display:flex;gap:12px;align-items:center;flex-wrap:wrap';
    var p = document.createElement('p');
    p.style.cssText = 'margin:0;flex:1 1 260px';
    p.appendChild(document.createTextNode('We use only the cookies and browser storage this site needs to work, such as your shopping list and payment session. No advertising or tracking cookies. '));
    var a = document.createElement('a'); a.href = POLICY; a.textContent = 'Cookie policy'; a.style.cssText = 'color:#F5B91B;font-weight:700';
    p.appendChild(a);
    var b = document.createElement('button'); b.type = 'button'; b.textContent = 'OK';
    b.style.cssText = 'font:inherit;font-weight:800;min-height:44px;min-width:88px;padding:8px 18px;border-radius:999px;border:0;background:#F5B91B;color:#000D21;cursor:pointer';
    b.addEventListener('click', function () { try { localStorage.setItem(KEY, JSON.stringify({ ok: 'essential', at: new Date().toISOString() })); } catch (e) {} bar.remove(); });
    var tab = document.querySelector('.tabbar, .mobile-action-bar'); // sit above a fixed bottom bar when there is one
    if (tab && getComputedStyle(tab).position === 'fixed' && getComputedStyle(tab).display !== 'none') bar.style.bottom = (tab.offsetHeight + 12) + 'px';
    bar.appendChild(p); bar.appendChild(b); document.body.appendChild(bar);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', show); else show();
})();
