# Model Table

One-page cheat sheet of LLM model names by tier, served at https://models.kmad.ai.

The Cloudflare Worker in `worker/` (custom domain `models.kmad.ai`) reads files from this repo's `main` branch, so editing `index.html` and pushing deploys within ~5 minutes. Redeploy the worker (`cd worker && wrangler deploy`) only when `worker/` changes.

Prices come from the OpenRouter catalog (`https://openrouter.ai/api/v1/models`).
