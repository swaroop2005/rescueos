# Run and deploy

[Live app](https://rescueos.swaroopchandraponnada999.workers.dev) · [Readiness](https://rescueos.swaroopchandraponnada999.workers.dev/api/health) · [Verification](verification.md)

**For a walkthrough**, use the live URL or run `npm ci && npm run dev`. The [local rehearsal](../scripts/dev.ts) seeds 100 fictional shipments in a disposable PostgreSQL cluster and replaces outbound TMS requests with a simulator. It needs no provider accounts. Live deployment is separate.

## Prepare a fresh deployment

Use Node 22.12+, npm and the checked-in lockfile. Use Bash and PostgreSQL server tools for the local database suite. Run as an unprivileged user. Use only a dedicated synthetic database and sandbox. Never point test commands at a real delivery system.

```sh
npm ci
npm run build
npm test
npm run test:db
npm run scan
npx wrangler login
npx wrangler whoami
```

Before pushing, run `npm run scan` after staging. The [check](../scripts/scan.mjs) reads the Git index, rejects private configuration files and checks [.env.example](../.env.example) for filled settings. Only `EVAL_ENABLED` and `SYNTHETIC_WRITES` may contain their documented flags. Inspect the staged diff as well. This check cannot detect every secret.

Confirm the intended Cloudflare account, free Workers plan and workers.dev subdomain. The configuration contains two Worker names. Choose different names if your account already has services with those names, and update the `MCP` binding to match.

### 1. Prepare Supabase PostgreSQL

Select the dedicated project. Connect in `psql` using the project's session-pooler connection details and a verified TLS connection. Use the owner only to provision the application. Run from the repository root on a new database. Supply a new random password using the interactive prompt.

```sql
\set ON_ERROR_STOP on
CREATE ROLE rescue_runtime LOGIN NOINHERIT NOCREATEDB NOCREATEROLE;
\password rescue_runtime
ALTER ROLE rescue_runtime SET statement_timeout = '8s';
ALTER ROLE rescue_runtime SET idle_in_transaction_session_timeout = '5s';
\i migrations/001_core.sql
\i migrations/002_dispatch.sql
\i migrations/003_shipment_history.sql
\i migrations/004_sandbox_origin.sql
\i migrations/005_brand_trials.sql
```

Apply only missing migrations on upgrades. Every migration is transactional. The app uses the private `rescue` schema. Keep it out of the exposed Data API schemas. Never supply the owner password, a database signing key or a service-role token to the browser.

Create a [Cloudflare Hyperdrive configuration for Supabase](https://developers.cloudflare.com/hyperdrive/examples/connect-to-postgres/postgres-database-providers/supabase/) using the **runtime** role. This deployment uses the direct database host on port 5432, database `postgres`, up to 10 origin connections, query caching disabled and [verify-full TLS](https://developers.cloudflare.com/hyperdrive/configuration/tls-ssl-certificates-for-hyperdrive/) with the project's trusted CA. The session pooler serves local provisioning and reporting. Hyperdrive supplies the runtime pool.

Copy `wrangler.jsonc` to `wrangler.local.jsonc` and replace `YOUR_HYPERDRIVE_ID` in that ignored copy with the new configuration ID. Leave the original file portable. Do not embed database URLs or passwords.

### Transport host change on 26 December

The [replacement sandbox](https://em6eedf3kv.ap-south-1.awsapprunner.com/) and [portal sandbox](https://d2fx6o52qv8n2b.cloudfront.net/) have separate accounts. Use two replacement keys for the live desk and private brand tests. The [judge endpoints](../README.md#judge-contract) also accept portal credentials. Automatic detection can check a portal key on both servers. For a single destination, set the optional start header described there.

Apply migration 004 before the Worker change. It leaves historical tenants unlabelled and allows one demo per transport origin. The app derives each new tenant ID from the origin and key. [Judge routing](architecture.md#which-sandbox-owns-the-shipment) uses the existing origin column. An upgrade from 1.5.0 needs no new secrets or migration. A saved case always uses its own origin for reads, writes and recovery. Unlabelled records remain inactive. Requests cannot select an arbitrary server.

Deploy the new origin and its fresh `DEMO_TMS_KEY` together using the secrets file in step 3. Keep the existing encryption and owner keys. In a fresh browser, confirm that the desk contains a report from the new demo tenant and the last transport check advances. The readiness probe tests database access and a judge smoke run uses separate credentials. Neither verifies the demo key.

Keep the old deployment and its credentials together for rollback. Check pending operations before a rollback. Changing back to an older Worker that predates origin isolation requires pausing recovery or isolating the old database first.

### 2. Set up the private model service

Use Workers AI for `@cf/google/gemma-4-26b-a4b-it`. For the fallback, enable **Inference APIs Zero Data Retention** in the intended Groq organisation's [Data Controls](https://console.groq.com/docs/your-data). Put a scoped Groq API key in a private JSON object with the single property `GROQ_KEY`. Without that secret the fallback is unavailable. Both providers are optional for the offline rehearsal.

Store [Worker secrets](https://developers.cloudflare.com/workers/configuration/secrets/) outside the checkout, with access limited to the owner. The two commands below use file paths provided by the deployer, never secret values in shell history.

```sh
npx wrangler deploy -c mcp/wrangler.jsonc --secrets-file "$PRIVATE_MCP_JSON"
```

The [private Worker](../mcp/wrangler.jsonc) has workers.dev and preview URLs disabled. Keep it route-free. Only the public Worker needs the service binding. Deploy the private Worker first so both `interpret_delivery` and `write_reply` are available when the app rolls forward. No database change is needed for the second tool.

The two calls draw from the same [daily Workers AI allowance](https://developers.cloudflare.com/workers-ai/platform/pricing/). [Groq rate limits](https://console.groq.com/docs/rate-limits) apply independently. Use the free plans, check remaining quota in the provider dashboards and keep a margin for judging. Avoid automatic hosted replays. The local suite runs without provider calls. The warm cache covers only validated generic wording. If inference is unavailable the app keeps local questions, confirmations, withdrawals and receipt checks.

### 3. Set up the public Worker

Create two separate synthetic tenants through `POST /v1/sandbox/tenants`. Pass a project name in the JSON field `name`. Keep each returned `api_key` private. The [sandbox root](https://em6eedf3kv.ap-south-1.awsapprunner.com/) gives the API contract. For an upgrade from 1.4, run migration 005 first and keep the existing demo, encryption and operator keys. Add a new sandbox credential for tests. The public Worker uses these four secrets.

| Secret | Purpose |
|---|---|
| `DEMO_TMS_KEY` | Dedicated sandbox credential. It selects the one demo tenant for the entire deployment. |
| `TRIAL_TMS_KEY` | A separate sandbox tenant shared only by private brand tests. Test creation fails if this key is absent or matches the demo key. Keep this credential out of the browser, GitHub and evaluation requests. |
| `ENCRYPTION_KEY` | 32 securely random bytes encoded as 64 hexadecimal characters. It protects stored data and derives scoped lookup digests. Preserve an offline backup. Changing it requires a planned data migration. |
| `ADMIN_KEY` | A separate randomly generated secret for owner login and controlled diagnostics. Use a different value from every other key. |

The committed config enables evaluator routes with `EVAL_ENABLED=true`, bypasses asset handling for `/api/*` and declares a one-minute schedule. Deploy the compiled assets and Worker together.

```sh
npm run build
npx wrangler deploy -c wrangler.local.jsonc --secrets-file "$PRIVATE_APP_JSON"
```

Open **Operator → Workspace access → Owner access** to manage policies on the public desk. Enter the operator key only in this password field over HTTPS. Use **Owner → Workspace access → Return to demo access** when finished. Guest judges need no owner credentials.

Preserve the version ID for rollback. Set `RESCUE_URL` to the printed HTTPS origin. The scheduler registers the demo and starts polling. To populate it sooner, an owner may use the bearer-protected `POST /api/admin/intake` with JSON `{"page":1}`, followed by subsequent pages. Respect the shared request window. The regular cursor continues independently. New reports create openings only once. Existing evaluation credentials are never used by this sweep.

### 4. Verify from outside the machine

```sh
curl --fail --silent --show-error "$RESCUE_URL/api/health"
npm run smoke -- "$RESCUE_URL" --all
npm run smoke -- "$RESCUE_URL" --all --portal
npx playwright install chromium --only-shell
RESCUE_URL="$RESCUE_URL" npm run e2e
SYNTHETIC_WRITES=1 RESCUE_URL="$RESCUE_URL" npm run e2e -- -g 'private brand test'
npm run verify:scheduler -- "$RESCUE_URL"
```

The smoke script creates disposable tenants. The browser suite expects a populated workspace with imported reports. The scheduler check needs an unclaimed case that has already passed through one reminder and a desk handoff. Follow the [report import steps](verification.md) before running these last two checks on a fresh site.

The manual [GitHub workflow](../.github/workflows/verify.yml) always builds and tests the database and browser locally, including synthetic writes to a disposable simulator. Selecting `live` adds public site checks, private brand tests in separate browser sessions, the cloud scheduler and fresh evaluation tenants on both official sandboxes. A fork should replace the workflow's `RESCUE_URL` first. It uses a standard [GitHub-hosted runner for a public repository](https://docs.github.com/en/billing/concepts/product-billing/github-actions) and needs no deployment credentials. It neither deploys nor submits the entry.

## Capacity and recovery

Free plan allowances can change. As checked on 26 Dec 2026 IST, [Workers](https://developers.cloudflare.com/workers/platform/limits/) allows 100,000 daily requests with a tight CPU budget, [Hyperdrive](https://developers.cloudflare.com/hyperdrive/platform/pricing/) allows 100,000 daily database queries and [Workers AI](https://developers.cloudflare.com/workers-ai/platform/pricing/) includes 10,000 neurons per day. [Groq](https://console.groq.com/docs/rate-limits) lists 10 requests per minute and 100 per day for the chosen fallback on Free. [Supabase Free](https://supabase.com/pricing) lists a 500 MB database and possible pausing after one inactive week. Check the actual dashboards before a large run. Keep all plans free. Suspend bulk tests if capacity is low.

| Symptom | First check and recovery |
|---|---|
| Brand tests fail to open | Confirm migration 005 and the separate test key. The guest session must accept same-site cookies. On a rate limit, wait for the countdown and retry with the same draft. A successful health probe alone cannot verify this credential. |
| Health check fails | Check database activity, Hyperdrive TLS, schema permissions and Worker bindings. Health verifies a DB read only. |
| Old last sync | Inspect the schedule and `rescue.scheduler`. Check the last successful tick and the demo credential. Allow Retry-After to expire. |
| Operation remains pending | Open **Operator → Transport status → View unverified writes**. In owner mode the menu is labelled **Owner**. Inspect the original operation ID, next check time, timeline and current TMS state. Let the scheduler reconcile it. Never create a new operation to retry an uncertain booking. |
| TMS reads work but changes are blocked | Report polling and write verification are independent. Check **Unverified writes** in the inbox. After automatic checks stop, verify the TMS externally, compare the accepted payload with consent and resolve manually. A blocked opt-out still suppresses chat locally. |
| Cloud check reports a sandbox setup error | The smoke run creates a tenant and synthetic failures on the supplied service. Only this setup retries HTTP 429 and 5xx with a limited wait and one key per fixture. Failures on an evaluator call fail the check immediately. Re-run the cloud check after service recovers, keeping the previous evidence. |
| Inference unavailable | Inspect provider quotas and private binding. The local path still handles clear instructions. Route ambiguity to the desk. |
| A regression after rollout | Identify the previous working version with `npx wrangler deployments list -c wrangler.local.jsonc`. Restore it using `npx wrangler rollback VERSION_ID -c wrangler.local.jsonc`. Use the MCP config for a private Worker regression. Keep compatible migrations in place and rerun smoke checks. |

The Worker, schedule, AI services and database are remote. A laptop, tunnel or logged-in browser is unnecessary after deployment. Free capacity has no guaranteed availability. Use synthetic inputs only and disable the evaluation flag when judging ends.
