# Model Table

One-page cheat sheet of LLM model names by tier, served at https://models.kmad.ai.

## How it works

- `index.html` is the page template (`<!--ROWS-->`, `<!--PICKS-->`, `<!--UPDATED-->`, `<!--CHANGELOG-->` markers).
- `data.json` is the seed table: provider rows × 4 tiers, each model pinned to an OpenRouter id.
- `worker/` is the Cloudflare Worker `model-table` (custom domain `models.kmad.ai`). It fetches the template and data from this repo's `main` branch and renders the page.

## Weekly refresh (cron: Mondays 14:00 UTC)

1. Load the current table (KV `data`; if repo `data.json` changed since, start from the repo copy).
2. Pull the OpenRouter catalog and update every price deterministically.
3. Collect catalog models from tracked providers that appeared since the last check, plus table entries that vanished.
4. If there are any, ask Workers AI (`@cf/deepseek-ai/deepseek-v4.1-flash-1017`, JSON-schema output) for minimal edits: replace / add / remove / note, plus optional quick-pick fixes.
5. Validate the edits (ids must exist in the catalog, ≤8 changes, ≤2 models per cell; prices always come from the catalog, never from the LLM), then save to KV with a log entry `log:YYYY-MM-DD` (kept ~400 days).

Changes live in KV, not git. To make a manual edit stick, edit `data.json` and push; the next render/refresh rebases on it.

## Operations

```sh
cd worker
wrangler deploy                                   # after changing worker code
source .dev.vars                                  # REFRESH_KEY (gitignored; also stored as a Worker secret)
curl -X POST -H "Authorization: Bearer $REFRESH_KEY" https://models.kmad.ai/refresh            # run now
curl -X POST -H "Authorization: Bearer $REFRESH_KEY" "https://models.kmad.ai/refresh?dry&force" # preview against the 40 newest catalog models, no save
wrangler kv key list --binding KV --remote        # see log:* entries
wrangler tail                                     # watch the cron run
```

`https://models.kmad.ai/data.json` serves the live table data.
