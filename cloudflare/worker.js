const legacyHost = "stagewrite-studio.devfoundy.workers.dev";
const productionHost = "stagewrite.is-local.org";

export default {
  fetch(request, env) {
    const url = new URL(request.url);
    if (url.hostname === legacyHost) {
      url.hostname = productionHost;
      url.protocol = "https:";
      return Response.redirect(url, 301);
    }

    return env.ASSETS.fetch(request);
  },
};
