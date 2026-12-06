# FulfillOps Frontend

![CI](https://github.com/gopichand-retail-apps/fulfillops-frontend/actions/workflows/ci.yml/badge.svg)
**Live demo:** https://fulfillops-frontend.vercel.app/

[Architecture guide](docs/architecture.md) — source map, workflows, contracts, data, security, and checks.

## Repository layout and Windows workflow

This is the FulfillOps React/Vite frontend repository. It keeps its own Git history, origin, package manifest, and lockfile; the API is the independent [fulfillops-backend](https://github.com/gopichand-retail-apps/fulfillops-backend) repository. Place the pair under one FulfillOps folder to use the supplied single-folder VS Code workspace.

Use Node **24.15.0** and npm with the committed lockfile. From this repository in PowerShell:

```powershell
npm.cmd ci
npm.cmd run dev
```

The client is at http://127.0.0.1:5201; start the API separately. For both services in the complete Retail Apps workspace, use `./scripts/Start-Apps.ps1 -App FulfillOps` from the workspace root. Use `-EnvironmentName IT` only for the independent IT copies.

See the [app overview](docs/architecture.md#1-scope-users-and-repository-boundary) and [canonical architecture](docs/architecture.md). The architecture guide is included in this repository. No cross-app backend integration is added by this organization change.

React + TypeScript warehouse console. This is an independent repository from
`fulfillops-backend`; open both in VS Code with `../FulfillOps.code-workspace`.

## Run

```bash
npm ci
npm run dev
```

The Vite server binds to `127.0.0.1:5201` and uses strict port binding. Start the
API separately in `../fulfillops-backend` on `127.0.0.1:5202`.

The source default is `VITE_IS_MOCK=true`. Mock and live-selection modes select
different build-time API URLs: `VITE_MOCK_API_BASE_URL` and
`VITE_REAL_API_BASE_URL`. In local development, mock mode defaults to the
loopback API. Live-selection mode requires an explicit endpoint; it does not
silently fall back. `VITE_API_BASE_URL` remains a development-only mock alias.
These public build-time values are not credentials. When pointing at the local backend, storage persists across restarts only if the backend runs with `FULFILLOPS_STORAGE=sqlite` (`memory` is default); `VITE_IS_MOCK=false` alone does not configure a production API or identity provider. See `.env.example`.

### Warehouse session & content-model resilience

- **Warehouse-scoped sessions**: `useDemoSession` fetches active profiles from `/auth/profiles` (including `warehouseId`, `warehouseName`, and `timeZone` across synthetic warehouses such as North DC `WH-04` and South DC `WH-09`), creates the default `picker` session before issuing read requests (`/summary`, `/orders`, `/returns`), and reloads warehouse queues/metrics when switching profiles/warehouses.
- **Content-model fallback (`public/fulfillops-model.json`)**: `ContentProvider` fetches `/fulfillops-model.json` with `cache: 'no-store'` and falls back to the build-time bundled, Zod-validated copy if the network request, JSON parse, schema validation, or metadata check fails, displaying a polite `role="status"` banner with a `Retry` action that refetches without cache and clears the banner upon recovery.

## Verify

```powershell
npm.cmd run format:check
npm.cmd run lint
npm.cmd run typecheck
npm.cmd run test:cov
$env:VITE_IS_MOCK = "true"; npm.cmd run test:e2e
$env:VITE_IS_MOCK = "false"; npm.cmd run test:e2e
npm.cmd run build
```

Frontend unit/integration tests pass >=90% aggregate statements, branches, functions, and lines under strict TypeScript (`"strict": true`). Current per-file coverage notes are recorded in [validation status](docs/architecture.md#13-dated-verification-and-limitations).

Playwright (`npm.cmd run test:e2e`) uses cross-platform `env: { PORT: '5212' }` on its `webServer` configuration (working on both Windows and POSIX CI without Unix shell prefixes). Run mock and live-selection modes separately, each starting an API on an isolated loopback port (or against a seeded SQLite file when `FULFILLOPS_STORAGE=sqlite` and `FULFILLOPS_DB_FILE` are exported) while making the unselected endpoint unavailable.

Install Chromium once with `npx playwright install chromium`. The browser suite verifies localized model loading, bundled fallback + Retry recovery, `WH-04`/`WH-09` warehouse workflows (`allocate -> pick -> pack -> ship -> return`), lost-reply `Idempotency-Key` recovery (`lost-reply-recovery.spec.ts`), and responsive/keyboard layout checks across `320`, `390`, `768`, and `1280` px (`keyboard-and-layout.spec.ts`).

## Write safety and recovery

Allocate, pick, pack, ship and return requests follow the stable intent key pattern (Stage B, FUL-04 slice):

- The `Idempotency-Key` is created when the operator confirms an action and is held in memory only, never in
  browser storage.
- A retry, or pressing the same action again while it is unresolved, resends the same key and the order version
  captured at confirmation, so the API replays its first result instead of applying the action twice. Each attempt
  still sends its own `X-Request-Id`.
- A different item, quantity, reason or action gets a new key. A confirmed result, a definitive rejection (for
  example a stale order or a role denial) or a warehouse profile change discards the key.
- When the outcome is unknown (network failure, no reply within 10 seconds, a 5xx, or an unreadable reply), a
  "Waiting for confirmation" banner offers "Retry safely" and "Discard attempt". A replayed result reads
  "Confirmed. This was already recorded and was not repeated."

Keyboard and handheld use: opening an order in the handheld layout moves focus to the order heading; Back returns
focus to the same queue row; after each confirmed change focus moves to the next pickable line (or the next-action
heading); controls stay focusable while a request is pending; a confirmed pick announces the remaining quantity
through the status message. Handheld Back, pick and recovery-banner controls are at least 44 px tall. The "Packed today" figure is
computed by the API (see the backend README for `WAREHOUSE_TIME_ZONE`).

## Demo limits

The profile selector uses synthetic local warehouse memberships, not external user identity. Order data is synthetic; depending on backend configuration (`FULFILLOPS_STORAGE`), backend order state and replay keys are either held in memory (reset on restart) or stored in local loopback SQLite (`sqlite`). Selecting a profile creates an HttpOnly server-managed session cookie; API reads wait for session readiness before fetching queues/summary. Shipment tracking is simulated locally. Mode E2E proves URL selection and API-backed routing, not a production identity provider or carrier webhook.

## Vercel frontend configuration

Import this frontend's GitHub repository as its own Vercel project. Set **Root Directory** to the repository root (`./`), **Node.js Version** to **24.x**, and keep the checked-in [vercel.json](vercel.json). It selects Vite, dist output, and browser-route fallback with `npm ci` and `npm run build`. The SPA fallback excludes /api and /socket.io so missing backend routes do not return HTML.

Set `VITE_IS_MOCK=true` and `VITE_MOCK_API_BASE_URL` to an approved isolated HTTPS API **base including /api/v1**. For the other selector, set `VITE_IS_MOCK=false` and `VITE_REAL_API_BASE_URL`. The [environment template](.env.vercel.example) lists exact names; it is documentation, not an automatically loaded production configuration. Replace its reserved .invalid host. Changing mode or endpoints requires a new build/deployment. Both selectors still call an API; neither creates a browser-only backend or real provider integration.

Production Vite assets do not contain the development proxy; requests use the configured absolute API URL. A hosted API needs independently verified identity, persistence, exact origin/CORS and session/CSRF settings. Existing APIs remain local-only; localhost in a deployed bundle would point at the visitor or build machine.

The configuration adds noindex, frame/content-type/referrer/permission protections and no-store for the active UI model. Headers and noindex do not provide access control. Keep preview deployment protection enabled and use synthetic data. Hosted routing, cookies, headers, and user workflows have **not** been verified; no deployment is performed.

Known release gaps: Backend HTTP sessions remain in process memory across restarts even when `FULFILLOPS_STORAGE=sqlite`; external OIDC/SSO identity and live carrier integrations (`FUL-03`, `FUL-05`) are not implemented.
