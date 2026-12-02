// Serves models.kmad.ai from GitHub Pages (kmad/model-table), so a git push deploys.
const ORIGIN = "https://kmad.github.io/model-table";
export default {
  async fetch(req) {
    const { pathname, search } = new URL(req.url);
    const res = await fetch(ORIGIN + pathname + search, { cf: { cacheTtlByStatus: { "200-299": 300, "300-599": 0 } } });
    const out = new Response(res.body, res);
    out.headers.delete("x-github-request-id");
    return out;
  },
};
