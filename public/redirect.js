// The old GitHub Pages address forwards to the current domain, keeping share links intact.
// A file, not inline, so the Content-Security-Policy can forbid inline scripts.
if (location.hostname === 'intouchktakizawa.github.io' &&
    /^\/stagewrite-ai(?:\/|$)/i.test(location.pathname)) {
  var destination = new URL('https://stagewrite.is-local.org/');
  destination.search = location.search;
  destination.hash = location.hash;
  location.replace(destination.href);
}
