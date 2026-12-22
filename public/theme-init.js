// Apply the saved theme before first paint to avoid a flash. Kept as a file (not inline) so the
// Content-Security-Policy can forbid inline scripts.
try {
  var t = localStorage.getItem('sw2:theme') || 'system';
  var d = t === 'dark' || (t === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = d ? 'dark' : 'light';
} catch {}
