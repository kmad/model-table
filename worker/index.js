// Serves models.kmad.ai straight from the GitHub repo (kmad/model-table@main), so a git push deploys.
const ORIGIN = "https://raw.githubusercontent.com/kmad/model-table/main";
const TYPES = { html: "text/html; charset=utf-8", css: "text/css", js: "text/javascript", svg: "image/svg+xml", png: "image/png", ico: "image/x-icon", json: "application/json" };
export default {
  async fetch(req) {
    let { pathname } = new URL(req.url);
    if (pathname.endsWith("/")) pathname += "index.html";
    if (pathname.startsWith("/worker/")) return new Response("Not found", { status: 404 });
    const res = await fetch(ORIGIN + pathname, { cf: { cacheTtlByStatus: { "200-299": 300, "300-599": 0 } } });
    if (!res.ok) return new Response("Not found", { status: 404 });
    const ext = pathname.split(".").pop();
    return new Response(res.body, {
      headers: { "content-type": TYPES[ext] || "application/octet-stream", "cache-control": "public, max-age=300" },
    });
  },
};
