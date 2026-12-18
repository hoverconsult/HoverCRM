/* /our-work/: Facebook page feed, loaded only when the visitor asks (Facebook sets its own cookies). Photos: hc-site.js (site.gallery). */
(function () {
  'use strict';
  var btn = document.getElementById('fbLoad'); if (!btn) return;
  btn.addEventListener('click', function () {
    var page = encodeURIComponent('https://www.facebook.com/Hoverconsult'), f = document.createElement('iframe');
    f.src = 'https://www.facebook.com/plugins/page.php?href=' + page + '&tabs=timeline&width=500&height=620&small_header=true&adapt_container_width=true&hide_cover=false&show_facepile=false';
    f.title = 'Hover Consult on Facebook'; f.loading = 'lazy'; f.setAttribute('allow', 'encrypted-media; clipboard-write'); f.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
    var box = document.getElementById('fbFeed'); box.replaceChildren(f);
  });
})();
