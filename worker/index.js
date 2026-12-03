// models.kmad.ai: renders the page from index.html (template) + table data, and refreshes the data weekly.
// Data source of truth: KV "data" (written by the weekly refresh), rebased onto repo data.json whenever that file changes.
const REPO = "https://raw.githubusercontent.com/kmad/model-table/main";
const CATALOG = "https://openrouter.ai/api/v1/models";
const MODEL = "@cf/deepseek-ai/deepseek-v4.1-flash-1017";
const PROVIDERS = {
  anthropic: "Anthropic", openai: "OpenAI", google: "Google", "x-ai": "xAI", meta: "Meta",
  deepseek: "DeepSeek", moonshotai: "Moonshot", "z-ai": "Z.ai", qwen: "Alibaba", mistralai: "Mistral",
};
const TYPES = { css: "text/css", js: "text/javascript", svg: "image/svg+xml", png: "image/png", ico: "image/x-icon" };
const MAX_CHANGES = 8;

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const money = (n) => (n == null ? "?" : "$" + (n >= 1 ? +n.toFixed(2) : +n.toFixed(3)));
const per1M = (s) => Math.round(Number(s) * 1e9) / 1000;
const today = () => new Date().toISOString().slice(0, 10);
const longDate = (d) => new Date(d + "T00:00:00Z").toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
const models = (data) => data.rows.flatMap((r) => r.cells.flat());

async function repo(path, ttl = 300) {
  const res = await fetch(REPO + path, { cf: { cacheTtlByStatus: { "200-299": ttl, "300-599": 0 } } });
  return res.ok ? res : null;
}

async function sha(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// KV copy wins unless repo data.json was edited since that copy was derived from it.
async function loadData(env, ttl) {
  const [res, kv] = await Promise.all([repo("/data.json", ttl), env.KV.get("data", "json")]);
  if (!res) return kv;
  const text = await res.text();
  const seed = await sha(text);
  return kv?.seed === seed ? kv : { data: JSON.parse(text), seed };
}

function render(tpl, data) {
  const cell = (ms, i) =>
    ms.length
      ? `<td class="t${i + 1}">` +
        ms.map((m) =>
          `<span class="m">${esc(m.name)}${m.open ? ' <span class="ow">OPEN</span>' : ""}</span>` +
          `<span class="p">${money(m.in)} / ${money(m.out)}</span>` +
          (m.note ? `<span class="n">${esc(m.note)}</span>` : "")).join("") +
        "</td>"
      : `<td class="t${i + 1} na">—</td>`;
  const rows = data.rows
    .map((r) => `<tr><td class="prov">${esc(r.provider)}<small>${esc(r.sub)}</small></td>${r.cells.map(cell).join("")}</tr>`)
    .join("\n");
  const picks = data.picks.map((p) => `<div class="card"><h3>${esc(p.title)}</h3><p>${esc(p.text)}</p></div>`).join("\n");
  const log = `<p class="log">Last checked ${esc(data.checked)}: ${esc(data.summary)}</p>`;
  return tpl
    .replace("<!--ROWS-->", rows)
    .replace("<!--PICKS-->", picks)
    .replace("<!--UPDATED-->", esc(longDate(data.updated)))
    .replace("<!--CHANGELOG-->", log);
}

async function fetchCatalog() {
  const res = await fetch(CATALOG);
  if (!res.ok) throw new Error(`OpenRouter catalog: HTTP ${res.status}`);
  const { data } = await res.json();
  return new Map(
    data
      .filter((m) => !m.id.includes(":") && Number(m.pricing?.prompt) >= 0)
      .map((m) => [m.id, {
        id: m.id, name: m.name, in: per1M(m.pricing.prompt), out: per1M(m.pricing.completion),
        created: new Date(m.created * 1000).toISOString().slice(0, 10), context: m.context_length,
        description: (m.description || "").slice(0, 400),
      }]),
  );
}

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["changes", "picks", "summary"],
  properties: {
    changes: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["action", "id"],
        properties: {
          action: { enum: ["replace", "add", "remove", "note"] },
          id: { type: "string", description: "replace/remove/note: id of the existing table entry. add: id of the new model." },
          provider: { type: "string", description: "add only: provider row name" },
          tier: { type: "integer", minimum: 0, maximum: 3, description: "add only: 0 cheap, 1 mid, 2 strong, 3 frontier" },
          model: {
            type: "object",
            additionalProperties: false,
            required: ["name", "id"],
            properties: { name: { type: "string" }, id: { type: "string" }, note: { type: "string" }, open: { type: "boolean" } },
          },
          note: { type: "string", description: "note only: the new note text" },
        },
      },
    },
    picks: {
      type: ["array", "null"],
      items: { type: "object", additionalProperties: false, required: ["title", "text"], properties: { title: { type: "string" }, text: { type: "string" } } },
    },
    summary: { type: "string", description: "One or two plain sentences describing what changed and why, for the page footer." },
  },
};

const SYSTEM = `You maintain a one-page LLM reference chart: for each major provider, which model sits in each tier (0 cheap & fast, 1 mid, 2 strong, 3 frontier), with a short note. It should list only the models people actually know and use, at most 2 per cell.
Each week you get the current table, new models that appeared in the OpenRouter catalog, and table entries that disappeared from it. Propose minimal changes:
- "replace": a newer version supersedes a table entry in the same tier (e.g. GPT-6.2 Sol -> GPT-6.3 Sol). Give the full new model object.
- "add": a genuinely new, notable model fills a tier for an existing provider row.
- "remove": an entry is gone from the catalog with no successor.
- "note": a note is now stale or wrong (e.g. it says "Newest" but a newer model shipped).
Ignore batch/TEE/regional/legal/vision-experimental/contributor variants, dated snapshots of models already listed, and "-pro" twins at the same price. Model names should be short (e.g. "GPT-6.3 Sol", "Opus 5.6"). Notes are under 120 characters, plain, no hype. Mark open: true only for downloadable weights.
Only use ids from the "new models" list for replace/add. Return picks: null unless a change makes a quick pick wrong; then return the full corrected list. If nothing needs changing, return no changes and say so in the summary.`;

async function askModel(env, data, candidates, missing) {
  const table = data.rows.flatMap((r) => r.cells.flatMap((c, tier) => c.map((m) => ({ provider: r.provider, tier, name: m.name, id: m.id, note: m.note || "" }))));
  const user = JSON.stringify({ today: today(), table, picks: data.picks, new_models: candidates, missing_from_catalog: missing });
  const res = await env.AI.run(MODEL, {
    messages: [{ role: "system", content: SYSTEM }, { role: "user", content: user }],
    response_format: { type: "json_schema", json_schema: { name: "table_update", schema: SCHEMA, strict: false } },
    reasoning_effort: "high",
    max_completion_tokens: 16000,
    temperature: 0.2,
  });
  const text = res?.choices?.[0]?.message?.content ?? res?.response;
  if (!text) throw new Error("Empty model response: " + JSON.stringify(res).slice(0, 300));
  return typeof text === "string" ? JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, "")) : text;
}

const clean = (s, n) => (typeof s === "string" ? s.trim().slice(0, n) : undefined);

function applyChanges(data, plan, cat) {
  const applied = [], rejected = [];
  const find = (id) => {
    for (const r of data.rows) for (const c of r.cells) { const i = c.findIndex((m) => m.id === id); if (i >= 0) return { cell: c, i }; }
  };
  const build = (m) => {
    const c = cat.get(m?.id);
    if (!c || !clean(m.name, 40)) return null;
    return { name: clean(m.name, 40), id: c.id, ...(m.open ? { open: true } : {}), ...(clean(m.note, 160) ? { note: clean(m.note, 160) } : {}), in: c.in, out: c.out };
  };
  for (const ch of (plan.changes || []).slice(0, MAX_CHANGES)) {
    const hit = find(ch.id);
    let ok = false;
    if (ch.action === "replace" && hit && !find(ch.model?.id)) { const m = build(ch.model); if (m) { hit.cell[hit.i] = m; ok = true; } }
    else if (ch.action === "remove" && hit) { hit.cell.splice(hit.i, 1); ok = true; }
    else if (ch.action === "note" && hit && clean(ch.note, 160)) { hit.cell[hit.i].note = clean(ch.note, 160); ok = true; }
    else if (ch.action === "add") {
      const row = data.rows.find((r) => r.provider === ch.provider);
      const cell = row?.cells[ch.tier];
      const m = build({ ...ch.model, id: ch.model?.id ?? ch.id });
      if (cell && cell.length < 2 && m && !find(m.id)) { cell.push(m); ok = true; }
    }
    (ok ? applied : rejected).push(ch);
  }
  const picks = plan.picks;
  if (Array.isArray(picks) && picks.length >= 4 && picks.length <= 8 && picks.every((p) => clean(p.title, 40) && clean(p.text, 160))) {
    data.picks = picks.map((p) => ({ title: clean(p.title, 40), text: clean(p.text, 160) }));
    applied.push({ action: "picks" });
  }
  return { applied, rejected };
}

async function refresh(env, { force = false, dry = false } = {}) {
  const [{ data: base, seed }, cat] = await Promise.all([loadData(env, 0), fetchCatalog()]);
  const data = structuredClone(base);
  const since = new Date(Date.parse(data.checked) - 86400e3).toISOString().slice(0, 10);

  const prices = [], missing = [];
  for (const m of models(data)) {
    const c = cat.get(m.id);
    if (!c) { missing.push({ name: m.name, id: m.id }); continue; }
    if (m.in != null && (m.in !== c.in || m.out !== c.out)) prices.push(`${m.name} ${money(m.in)}/${money(m.out)} → ${money(c.in)}/${money(c.out)}`);
    m.in = c.in; m.out = c.out;
  }

  const known = new Set(models(data).map((m) => m.id));
  const candidates = [...cat.values()]
    .filter((c) => PROVIDERS[c.id.split("/")[0]] && !known.has(c.id) && (force || c.created >= since))
    .sort((a, b) => b.created.localeCompare(a.created))
    .slice(0, 40)
    .map((c) => ({ ...c, provider: PROVIDERS[c.id.split("/")[0]] }));

  let plan = { changes: [], picks: null, summary: "No new models." }, result = { applied: [], rejected: [] };
  if (candidates.length || missing.length) {
    plan = await askModel(env, data, candidates, missing);
    result = applyChanges(data, plan, cat);
  }

  const changed = prices.length > 0 || result.applied.length > 0;
  data.checked = today();
  if (changed) data.updated = today();
  const parts = [];
  if (result.applied.length) parts.push(clean(plan.summary, 400));
  else parts.push(candidates.length ? "New catalog models reviewed; no table changes." : "No new models.");
  if (prices.length) parts.push(`Price changes: ${prices.join("; ")}.`);
  data.summary = parts.join(" ");

  const report = { date: data.checked, changed, prices, candidates: candidates.map((c) => c.id), missing, plan, ...result };
  if (dry) return { ...report, data };
  await Promise.all([
    env.KV.put("data", JSON.stringify({ data, seed })),
    env.KV.put(`log:${data.checked}`, JSON.stringify(report), { expirationTtl: 400 * 86400 }),
  ]);
  return report;
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    let path = url.pathname;

    if (path === "/refresh") {
      if (req.method !== "POST" || req.headers.get("authorization") !== `Bearer ${env.REFRESH_KEY}`) return new Response("Forbidden", { status: 403 });
      return Response.json(await refresh(env, { force: url.searchParams.has("force"), dry: url.searchParams.has("dry") }));
    }
    if (path === "/data.json") return Response.json((await loadData(env)).data, { headers: { "cache-control": "public, max-age=300" } });
    if (path === "/" || path === "/index.html") {
      const [tpl, state] = await Promise.all([repo("/index.html"), loadData(env)]);
      if (!tpl || !state) return new Response("Upstream unavailable", { status: 502 });
      return new Response(render(await tpl.text(), state.data), {
        headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=300" },
      });
    }

    const ext = path.split(".").pop();
    if (path.startsWith("/worker/") || !TYPES[ext]) return new Response("Not found", { status: 404 });
    const res = await repo(path);
    return res ? new Response(res.body, { headers: { "content-type": TYPES[ext], "cache-control": "public, max-age=300" } }) : new Response("Not found", { status: 404 });
  },

  async scheduled(event, env, ctx) {
    ctx.waitUntil(refresh(env).then((r) => console.log(JSON.stringify(r))));
  },
};
