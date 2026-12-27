# MCP Grader

**Will your MCP server get picked?** Paste a remote MCP endpoint and get a 0–100 score on tool descriptions, schema hygiene, token budget and simulated tool-selection rate — with concrete fixes for every weak tool.

- Live site: https://mcp-grader.yunqi-studyroom-9f3a.workers.dev
- MCP endpoint (add as a custom connector): https://mcp-grader.yunqi-studyroom-9f3a.workers.dev/mcp
- Official MCP Registry: `io.github.UPkZ9bC2K8MEvghe/mcp-grader`
- Glama connector listing: [glama.ai/mcp/connectors/io.github.UPkZ9bC2K8MEvghe/mcp-grader](https://glama.ai/mcp/connectors/io.github.UPkZ9bC2K8MEvghe/mcp-grader) [![MCP Grader MCP connector](https://glama.ai/mcp/connectors/io.github.UPkZ9bC2K8MEvghe/mcp-grader/badges/score.svg)](https://glama.ai/mcp/connectors/io.github.UPkZ9bC2K8MEvghe/mcp-grader)

> 中文速览：面向 MCP Server 开发者/数据商的免费体检工具。输入远程 MCP 地址 → 抓取 `tools/list` → 输出总分/分级、5 个维度分、18 项检查、选择率模拟、每工具问题与改写建议，可导出 Markdown/JSON 并生成分享链接。零数据授权、零合规风险，1–2 周可上线。

## Quickstart

```bash
npm install
npm run mock     # terminal 1: demo MCP server at http://localhost:8788/mcp
npm start        # terminal 2: app at http://localhost:8787
```

Open http://localhost:8787 (sample report is at `/r/sample`).

For the Cloudflare Workers version see [Deployment](#deployment) below (`npm run cf:dev` / `npm run cf:deploy`; same code, KV-backed).

```bash
npm test         # unit tests: analyzer, SSRF guard, LLM eval path
```

CLI scan (also works in CI, no server needed):

```bash
npm run scan -- http://localhost:8788/mcp --allow-local --min-score=70
# exit 1 when below thresholds; add --json / --markdown for machine or doc output
```

## MCP server endpoint (`/mcp`)

MCP Grader is itself a remote MCP server (stateless Streamable HTTP JSON-RPC), so Claude, Cursor, ChatGPT and other MCP clients can call it directly:

```bash
# example endpoint after deploy
https://mcp-grader.YOUR_SUBDOMAIN.workers.dev/mcp
```

Tools (all read-only, with `title` + `readOnlyHint`/`destructiveHint` annotations):

| Tool | What it does |
|---|---|
| `grade_mcp_server` | Scan a remote MCP server URL → score, grade, subscores, top fixes, weakest tools, share link |
| `get_grade_report` | Fetch a stored report by id (`sample` works without storage) |
| `get_grading_rubric` | Explain dimensions, weights, checks, grade thresholds |

Add it as a custom connector in Claude (Settings → Connectors → Add custom connector → paste the URL) or test with:

```bash
curl -s -X POST https://YOUR_URL/mcp -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

For directory listings: `server.json` at the repo root is an official MCP Registry manifest (replace the placeholders first); privacy policy is served at `/privacy`; icon at `/icon.svg`. Full submission checklist (Official Registry, Glama, PulseMCP, mcp.so, Claude Connectors, r/mcp) is in [LAUNCH.md](LAUNCH.md).

### Local (stdio) — via npm

```json
{
  "mcpServers": {
    "mcp-grader": {
      "command": "npx",
      "args": ["-y", "mcp-grader"]
    }
  }
}
```

`npx -y mcp-grader` starts the same 3 tools over stdio (analysis runs in-process; reports stay in memory for the session; `get_grade_report` with `sample` always works). Optional env: `ALLOW_LOCAL=1` to allow scanning localhost servers, `MCP_GRADER_BASE_URL` to override the share-link origin, `LLM_API_KEY` + `LLM_MODEL` to enable the LLM selection test.

## What it checks

**Per tool**
- Name: empty, duplicate, generic (`search`, `get_data`…), non-snake_case, too long
- Description: missing, <40 chars, placeholder text, >1200 chars, missing "use when…" trigger phrase
- Schema: missing `inputSchema`, undocumented parameters, untyped parameters, `required` pointing at unknown properties, >8 parameters, non-object root
- Safety: missing `readOnlyHint` / `destructiveHint` annotations

**Server level**
- Score 0–100 (Clarity 35% · Schema 25% · Discovery 20% · Safety 10% · Token budget 10% − severity penalty) and grade A–F
- Tool-list token estimate (`JSON chars / 4`)
- Selection test: intents derived from tool names only, matched against the whole catalog to expose vague/overlapping tools — heuristic by default, real LLM when configured
- Top fixes ranked critical → warn → info

## API

| Method | Path | Purpose |
|---|---|---|
| POST | `/api/scan` | `{ url, token? }` → fetches `tools/list`, analyzes, stores report, returns `{ id, report }` |
| GET | `/api/report/:id` | report JSON |
| GET | `/api/report/:id.md` | Markdown report (`?download=1` for attachment) |
| POST | `/api/lead` | `{ email, reportId }` → appends to `data/leads.jsonl` |
| GET | `/api/health` | health check |

## Weekly usage stats (cron)

A Cloudflare Cron Trigger (`0 1 * * 1` UTC — Mondays 09:00 Beijing time) runs the Worker's `scheduled()` handler:

- Aggregates the last 7 days from KV key metadata (no value reads): scans (`report:*`, broken down by `source`: `web` / `mcp`) and emails/leads (`lead:*`, `waitlist` vs `report`)
- Saves the summary to `stats:weekly:YYYY-MM-DD` (1-year TTL) and `stats:latest`
- Logs it: `[mcp-grader] weekly usage ...`
- Optional: if `STATS_WEBHOOK_URL` is set, POSTs `{ text, stats }` to that URL (Slack/Feishu/Discord webhook friendly)

Read stats (protected by the `ADMIN_TOKEN` secret):

```bash
curl -H "Authorization: Bearer $ADMIN_TOKEN" https://YOUR_URL/api/stats
# → { "latest": { reports: { total, inWindow, bySource }, leads: {...}, ... }, "history": [ ... ] }
```

Local test:

```bash
npx wrangler dev --test-scheduled
# create a scan or lead, then trigger the cron manually:
curl "http://localhost:8787/__scheduled?cron=0+1+*+*+1"
curl -H "Authorization: Bearer <token>" http://localhost:8787/api/stats
```

## Environment

| Variable | Default | Notes |
|---|---|---|
| `PORT` | `8787` | HTTP port |
| `NODE_ENV` | development | `production` blocks localhost scanning automatically |
| `ALLOW_LOCAL` | `1` unless production | Allow scanning `http://localhost` (dev only) |
| `SCAN_TIMEOUT_MS` | `12000` | Per-transport connect timeout |
| `DATA_DIR` | `./data` | Reports + leads JSON files (Node server) |
| `LLM_API_KEY` | — | Optional: OpenAI-compatible key for real LLM tool-selection test |
| `LLM_MODEL` | — | Optional: model name (required with `LLM_API_KEY`) |
| `LLM_BASE_URL` | `https://api.openai.com/v1` | Optional: OpenAI-compatible base URL |
| `LLM_TIMEOUT_MS` | `20000` | Per-LLM-call timeout |
| `ADMIN_TOKEN` | — | Workers secret: Bearer token for `GET /api/stats` |
| `STATS_WEBHOOK_URL` | — | Optional: POST weekly stats `{ text, stats }` to this URL |

When `LLM_API_KEY` + `LLM_MODEL` are set, each scan asks the model to pick a tool for up to 10 name-derived intents (temperature 0). If the LLM call fails, the report silently falls back to the heuristic selection test.

## Deployment

### Option A: Cloudflare Workers (free tier friendly)

The repo ships a Workers version (`worker.mjs`) with KV storage, same API and frontend.

```bash
npx wrangler login
npx wrangler kv namespace create REPORTS
# copy the printed id into wrangler.jsonc -> kv_namespaces[0].id
npx wrangler deploy
```

Optional — enable the real LLM selection test:

```bash
npx wrangler secret put LLM_API_KEY
# add "LLM_MODEL": "gpt-4o-mini" (and optional "LLM_BASE_URL") to wrangler.jsonc "vars", then redeploy
```

Local Workers dev:

```bash
cp .dev.vars.example .dev.vars   # sets ALLOW_LOCAL=1 for localhost scans
npm run mock                     # terminal 1: mock MCP server on :8788
npm run cf:dev                   # terminal 2: wrangler dev (default :8787)
```

Workers notes:
- **Workers Free**: 100,000 requests/day, 10 ms CPU per invocation, KV 100k reads / 1k writes per day. Static asset requests are free. If a heavy scan hits Error 1102 (CPU limit) or you outgrow quotas, upgrade to Workers Paid ($5/mo: 10M requests + 30M CPU-ms included); no code changes, redeploy not needed.
- Reports live in KV with a 30-day TTL; leads are stored as `lead:*` keys.
- SSRF: literal private/loopback hosts are blocked; the DNS-resolution check is skipped on Workers because Workers cannot route to private networks. The Node server does the full DNS check.
- Rate limit is best-effort per isolate; add a Cloudflare WAF rate-limit rule on `/api/scan` if you need a strict global cap.
- Do **not** set `ALLOW_LOCAL` in production vars (only in `.dev.vars`).

### Option B: Docker / VPS

```bash
docker build -t mcp-grader .
docker run -p 8787:8787 -e NODE_ENV=production -v mcp-grader-data:/app/data mcp-grader
```

Works on Railway / Render / Fly / any VPS. Set `NODE_ENV=production` (keeps SSRF localhost block on) and mount a volume for `data/`.

## Safety & privacy

- SSRF guard: https only; blocks private/loopback/link-local/metadata IPs after DNS resolution; redirects disabled.
- Your `url` is stored **without query string**; Bearer tokens are never stored or logged.
- Rate limit: 20 scans/hour/IP, 10 leads/hour/IP; JSON body capped at 16 KB.
- Reports are unlisted share links (`/r/<id>`, ~42 bits of entropy) — treat the link as the secret.
- Known limitation: DNS rebinding between check and fetch is not fully prevented; acceptable for a public scan tool with no internal network access.

## Pricing (validated on landing page)

| Plan | Price | Scope |
|---|---|---|
| Free | $0 | Unlimited scans, heuristic selection test, shareable report + Markdown/JSON |
| Pro | $29/mo per server | LLM selection test, re-scan history & diffs, CLI + CI min-score gate, priority support |
| Team | $99/mo up to 5 servers | Pro + team share links, PDF export, invoicing |

Pro/Team are currently "join waitlist" (`POST /api/lead` with `reportId=waitlist-pro|team`).

## Known limitations / roadmap (week 3+)

- Supports remote Streamable HTTP + SSE only (no local stdio servers, no OAuth flow yet — Bearer token only).
- History & diffs, CI badge, accounts/billing (Stripe), PDF export.
- Distribution: submit to MCP directories + r/mcp; free scan as lead magnet; collect emails for fix-list follow-up.
