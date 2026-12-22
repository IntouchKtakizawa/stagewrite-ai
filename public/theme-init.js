// Apply the saved theme before first paint to avoid a flash. Kept as a file (not inline) so the
// Content-Security-Policy can forbid inline scripts.
(function () {
  var t = 'system';
  try { t = localStorage.getItem('sw2:theme') || t; } catch (e) { /* storage is blocked: follow the system */ }
  var d = t === 'dark' || (t !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = d ? 'dark' : 'light';
  var tags = document.querySelectorAll('meta[name="theme-color"]');
  for (var i = 0; i < tags.length; i++) tags[i].setAttribute('content', d ? '#201d1a' : '#efebe2');
})();
