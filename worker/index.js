// Serves models.kmad.ai from GitHub Pages (kmad.ai/model-table/), so a git push deploys.
const ORIGIN = "https://kmad.ai/model-table";
export default {
  async fetch(req) {
    const url = new URL(req.url);
    const path = url.pathname === "/" ? "/" : url.pathname;
    const res = await fetch(ORIGIN + path + url.search, { cf: { cacheTtl: 300, cacheEverything: true } });
    const out = new Response(res.body, res);
    out.headers.delete("x-github-request-id");
    return out;
  },
};
