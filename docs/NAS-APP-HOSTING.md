# Hosting the site on the NAS instead of Vercel

Plan only. Nothing in the app changes until the "Prep" steps at the end are done.

**Target:** Ugreen DXP4800 (Intel x86, UGOS Pro, Docker). Supabase stays hosted.
Domains stay registered at Porkbun. File storage (Supabase Storage → Garage on the NAS)
is a separate plan (docs/NAS-STORAGE-MIGRATION.md); `files.team9181.org` is one more hostname on the same tunnel. This doc only lists its env vars.

**Recommended shape**

```
visitor ──https──▶ Cloudflare edge ──Tunnel (outbound from NAS)──▶ cloudflared ──▶ app:3000          (www.team9181.org)
                                                                             └──▶ app-preview:3000  (preview.team9181.org)
GitHub Actions: build image ─▶ GHCR ─▶ ssh (through the tunnel) ─▶ docker compose pull && up -d
Supabase pg_cron ─▶ https://www.team9181.org/api/calendar/cron   (unchanged)
```

No ports opened on the router, the home IP stays hidden, Cloudflare issues the TLS
certificates. Caddy + Porkbun DNS-01 is kept below as Path B, for the case where DNS stays
at Porkbun and you forward port 443 instead.

---

## 0. What the repo actually depends on (checked against `dev` @ 26e1902)

- **No `vercel.json`, no Vercel crons, no `@vercel/*` packages.** Background jobs are already
  driven by Supabase pg_cron (see §7), so moving hosts doesn't move any schedule.
- **One Vercel-specific read:** `lib/site-origin.ts` uses `VERCEL_ENV === "production"` to force
  `NEXT_PUBLIC_SITE_URL` into auth emails. On the NAS set `VERCEL_ENV=production` in the prod
  env file (no code change), or later rename it to an `APP_ENV`.
- **`export const maxDuration = 60`** in the cron route is Vercel-only and harmless elsewhere.
- **No `next/image`**, so `sharp` isn't needed for image optimization. `libc6-compat` is still
  added in the Dockerfile so any native module (sharp included, if it's ever added) runs on Alpine.
- **`cacheComponents` / `"use cache"` / `cacheTag` / `revalidateTag`** all work self-hosted with
  the default cache, **as long as there is one app container per site**. Don't run two
  replicas of the same site without adding a shared cache handler.
- **Streaming (Suspense / partial prerendering) needs an unbuffered path.** Cloudflare Tunnel
  and Caddy's `reverse_proxy` both pass chunked responses through as-is. If nginx is ever put in
  front instead, turn off proxy buffering (Next's self-hosting guide, "Streaming and Suspense").
- **`NEXT_PUBLIC_*` values are baked in at build time.** Prod and preview need separate images,
  built with their own `NEXT_PUBLIC_SITE_URL`.
- **`instrumentation.ts` / `lib/cpu-meter.ts`** works on any Node server. Once off Vercel the
  daily CPU budget no longer matters: a Lead can turn it off in Admin → Site & server usage.

---

## 1. Dockerfile (repo root)

Node 24 LTS instead of 20: Node 20 reached end of life in April 2026 and Next 16 runs on 24.

```dockerfile
# syntax=docker/dockerfile:1.7
FROM node:24-alpine AS base
RUN apk add --no-cache libc6-compat
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

# ---- deps: install exactly what package-lock.json says
FROM base AS deps
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci

# ---- build: compile the standalone server
FROM base AS build
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# Public values only. They end up in the browser bundle anyway.
ARG NEXT_PUBLIC_SUPABASE_URL
ARG NEXT_PUBLIC_SUPABASE_ANON_KEY
ARG NEXT_PUBLIC_SITE_URL
ARG NEXT_PUBLIC_BASE_PATH=""
ENV NEXT_PUBLIC_SUPABASE_URL=$NEXT_PUBLIC_SUPABASE_URL \
    NEXT_PUBLIC_SUPABASE_ANON_KEY=$NEXT_PUBLIC_SUPABASE_ANON_KEY \
    NEXT_PUBLIC_SITE_URL=$NEXT_PUBLIC_SITE_URL \
    NEXT_PUBLIC_BASE_PATH=$NEXT_PUBLIC_BASE_PATH
RUN npm run build

# ---- runner: small image, non-root
FROM base AS runner
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0
RUN addgroup -S -g 1001 nodejs && adduser -S -u 1001 -G nodejs nextjs
COPY --from=build /app/public ./public
COPY --from=build --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=build --chown=nextjs:nodejs /app/.next/static ./.next/static
RUN mkdir -p .next/cache && chown -R nextjs:nodejs .next/cache
USER nextjs
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/api/health >/dev/null || exit 1
CMD ["node", "server.js"]
```

`.dockerignore` (repo root):

```
.git
.next
node_modules
.env*
!.env.example
design_Docs
docs
*.md
tsconfig.check.*
```

## 2. `next.config.ts` change and the health route

Add one line to the existing config (keep everything else):

```ts
const nextConfig: NextConfig = {
  output: "standalone",          // ← new: emits .next/standalone/server.js for Docker
  allowedDevOrigins: ["192.168.50.214"],
  // ...rest unchanged
};
```

New file `app/api/health/route.ts` (the `connection()` call keeps it from being prerendered
under `cacheComponents`, so it really answers per request):

```ts
import { connection } from "next/server";

export async function GET() {
  await connection();
  return Response.json({ ok: true, t: Date.now() }, { headers: { "Cache-Control": "no-store" } });
}
```

Local test before touching the NAS:

```bash
docker build -t team9181:test \
  --build-arg NEXT_PUBLIC_SUPABASE_URL=... \
  --build-arg NEXT_PUBLIC_SUPABASE_ANON_KEY=... \
  --build-arg NEXT_PUBLIC_SITE_URL=http://localhost:3000 .
docker run --rm -p 3000:3000 --env-file .env.local team9181:test
```

## 3. `docker-compose.yml` on the NAS

Folder on the NAS, e.g. `/volume1/docker/team9181/` holding `docker-compose.yml`,
`prod.env`, `preview.env`, and `cloudflared/`.

```yaml
name: team9181

x-app: &app
  restart: unless-stopped
  init: true
  mem_limit: 768m
  healthcheck:
    test: ["CMD", "wget", "-qO-", "http://127.0.0.1:3000/api/health"]
    interval: 30s
    timeout: 5s
    retries: 3
    start_period: 20s
  logging:
    driver: json-file
    options: { max-size: "10m", max-file: "3" }
  networks: [web]

services:
  app:
    <<: *app
    image: ghcr.io/platypirates/team9181_website:main
    env_file: ./prod.env
    volumes: [app-cache:/app/.next/cache]
    ports: ["127.0.0.1:3000:3000"]       # LAN/debug only; the tunnel talks to it over the docker network

  app-preview:
    <<: *app
    image: ghcr.io/platypirates/team9181_website:dev
    env_file: ./preview.env
    volumes: [preview-cache:/app/.next/cache]
    ports: ["127.0.0.1:3001:3000"]

  cloudflared:                             # Path A (recommended)
    image: cloudflare/cloudflared:latest
    restart: unless-stopped
    command: tunnel --no-autoupdate run
    environment:
      TUNNEL_TOKEN: ${CF_TUNNEL_TOKEN}     # from a .env next to this file, never committed
    depends_on: [app, app-preview]
    networks: [web]

  caddy:                                   # Path B only: `docker compose --profile caddy up -d`
    profiles: [caddy]
    build: ./caddy
    restart: unless-stopped
    ports: ["80:80", "443:443"]
    env_file: ./caddy.env
    volumes:
      - ./caddy/Caddyfile:/etc/caddy/Caddyfile:ro
      - caddy-data:/data
      - caddy-config:/config
    networks: [web]

networks:
  web: {}

volumes:
  app-cache: {}
  preview-cache: {}
  caddy-data: {}
  caddy-config: {}
```

Both app containers listen on 3000 inside Docker; only the host-side port differs (3000 / 3001).

## 4. Path B: Caddy with Porkbun DNS-01 (only if you skip Cloudflare)

Use this when DNS stays at Porkbun and you forward ports 80/443 on the router to the NAS.
In Porkbun: Account → API Access → create a key, then on each domain turn on **API Access**.

`caddy/Dockerfile`:

```dockerfile
FROM caddy:2-builder AS builder
RUN xcaddy build --with github.com/caddy-dns/porkbun

FROM caddy:2
COPY --from=builder /usr/bin/caddy /usr/bin/caddy
```

`caddy/Caddyfile`:

```caddy
{
	email team@platypirates.org
}

(porkbun) {
	tls {
		dns porkbun {
			api_key {env.PORKBUN_API_KEY}
			api_secret_key {env.PORKBUN_API_SECRET_KEY}
		}
	}
	encode zstd gzip
	header -Server
}

team9181.org {
	import porkbun
	redir https://www.team9181.org{uri} permanent
}

www.team9181.org {
	import porkbun
	reverse_proxy app:3000
}

www.preview.team9181.org, preview.team9181.org {
	import porkbun
	reverse_proxy app-preview:3000
}
```

`caddy.env`: `PORKBUN_API_KEY=pk1_...` and `PORKBUN_API_SECRET_KEY=sk1_...`.
Caddy passes `Host` and sets `X-Forwarded-Proto/Host`, which is what `lib/site-origin.ts`
and server actions need. Porkbun DNS then points `www` and `@` at your home IP (use a
dynamic-DNS updater such as `qmcgaw/ddns-updater`, which supports Porkbun, if the IP changes).

## 5. Path A (recommended): Cloudflare Tunnel

**Why:** no inbound ports, home IP hidden, free TLS and DDoS protection, edge caching
for the static pages, and most residential ISP terms are about *running servers on open
ports*, which this avoids.

**DNS has to live at Cloudflare.** On the free plan a Tunnel hostname must be a record in a
Cloudflare-managed zone. Your two options:

1. **Move the nameservers to Cloudflare (do this).** Add `team9181.org` to a free Cloudflare
   account, let it scan the existing records, compare against Porkbun's DNS page line by line
   (Resend DKIM/SPF/DMARC for `join@team9181.org`, any MX, Google site verification, the
   Vercel `www`/`preview` records), then in Porkbun → Domain → Authoritative Nameservers paste
   Cloudflare's two nameservers. Porkbun stays the registrar; you just edit DNS at Cloudflare.
2. **Keep Porkbun nameservers and CNAME into Cloudflare ("partial" setup).** Cloudflare only
   offers this on Business/Enterprise plans, so it isn't realistic here. Without it, the
   only no-Cloudflare path is Path B (Caddy + port forwarding).

**Preview hostname gotcha:** Cloudflare's free certificate covers `team9181.org` and
`*.team9181.org`, one level deep. `www.preview.team9181.org` is two levels and would get a
certificate error unless you buy Advanced Certificate Manager (~$10/mo). Recommendation:
serve preview at **`preview.team9181.org`** and add it to Supabase Auth → URL Configuration →
Redirect URLs (and Google OAuth redirect URIs if you test Google sync on preview).

**Setup (dashboard-managed tunnel, simplest):**

1. Cloudflare → Zero Trust → Networks → Tunnels → Create → *Cloudflared* → name `nas`.
2. Copy the token into `/volume1/docker/team9181/.env` as `CF_TUNNEL_TOKEN=...`, then
   `docker compose up -d cloudflared`. The tunnel shows *Healthy*.
3. Public hostnames on the tunnel:

| Hostname | Service |
|---|---|
| `www.team9181.org` | `http://app:3000` |
| `preview.team9181.org` | `http://app-preview:3000` |
| `ssh.team9181.org` | `ssh://<NAS LAN IP>:22` (for deploys, §8) |

   Cloudflare creates the proxied CNAMEs (`<tunnel-id>.cfargotunnel.com`) for you. Only add
   `www` at cutover (§11); add `preview` first.
4. Apex redirect: Rules → Redirect Rules → `team9181.org/*` → `https://www.team9181.org/${1}` (301),
   with a proxied `A @ 192.0.2.1` placeholder record so the rule has something to catch.
5. SSL/TLS mode: **Full**. The hop from Cloudflare to the NAS is already encrypted inside the
   tunnel, so no origin certificate is needed. (If you put Caddy behind the tunnel, use Full
   (strict) with a Cloudflare Origin Certificate in Caddy.)
6. Protect `ssh.team9181.org` with Zero Trust → Access → Application → *Self-hosted*, policy
   *Service Auth* allowing one service token (used by GitHub Actions) plus your own email.
7. Caching: Cloudflare caches static assets (`/_next/static/*`) automatically. Leave HTML
   uncached at first; the portal is per-user.

## 6. Env checklist

Grep of `process.env.*` in `app/`, `lib/`, `utils/`, `components/`, `proxy.ts`,
`instrumentation.ts` on `dev` found 24 names. Re-run before cutover, since uncommitted work
in the local repo may add more:

```bash
grep -rhoE "process\.env\.[A-Z0-9_]+" app lib utils components proxy.ts instrumentation.ts | sort -u
```

Copy the values from Vercel → Project → Settings → Environment Variables (Production column
→ `prod.env`, Preview column → `preview.env`). **Build** = Docker build arg / GitHub variable;
**Run** = the NAS env file.

| Variable | When | Prod | Preview | Notes |
|---|---|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Build + Run | same project | same | |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Build + Run | | | public key |
| `NEXT_PUBLIC_SITE_URL` | Build + Run | `https://www.team9181.org` | `https://preview.team9181.org` | links in emails, .ics |
| `NEXT_PUBLIC_BASE_PATH` | Build | empty | empty | only if served under a sub-path |
| `SUPABASE_SERVICE_ROLE_KEY` | Run | secret | secret | never `NEXT_PUBLIC_` |
| `VERCEL_ENV` | Run | `production` | unset | read by `lib/site-origin.ts` |
| `RESEND_API_KEY` | Run | secret | secret | |
| `RECRUITING_FROM_EMAIL` | Run | `Platy Pirates <join@team9181.org>` | same | default sender for the others below |
| `RECRUITING_ALERT_EMAIL` | Run | `team@platypirates.org` | | |
| `SIGNUP_ALERT_EMAIL` | Run | if set in Vercel | | new-account alerts |
| `PORTAL_FROM_EMAIL` | Run | if set | | |
| `CALENDAR_FROM_EMAIL` | Run | if set | | |
| `TRAINING_FROM_EMAIL` | Run | if set | | |
| `ATTENDANCE_FROM_EMAIL` | Run | if set | | |
| `FINANCES_FROM_EMAIL` | Run | if set | | |
| `PURCHASES_FROM_EMAIL` | Run | if set | | |
| `INVENTORY_FROM_EMAIL` | Run | if set | | |
| `NTFY_SERVER` | Run | default `https://ntfy.sh` | | phone push |
| `CALENDAR_CRON_SECRET` | Run | **must equal** Vault `calendar_cron_secret` | different or unset | `CRON_SECRET` is the fallback name |
| `CRON_SECRET` | Run | only if that's what Vercel has | | |
| `CALENDAR_ENC_KEY` | Run | **copy exactly** | | 32-byte base64; changing it breaks every saved Google sign-in |
| `CALENDAR_SYNC_ON_SAVE` | Run | `1` if you want it back | | was off to save Vercel CPU |
| `GOOGLE_CLIENT_ID` | Run | | | Google calendar sync |
| `GOOGLE_CLIENT_SECRET` | Run | | | |
| `NEXUS_API_KEY` | Run | optional | same | live queue times in Scouting |
| `NEXUS_WEBHOOK_TOKEN` | Run | optional | same | instant queue times, sent by Nexus |
| `TBA_AUTH_KEY` | Run | optional | same | teams, schedule and scores in Competition |
| `FRC_API_USERNAME`, `FRC_API_TOKEN` | Run | optional | same | backup when The Blue Alliance is down |
| `NODE_ENV`, `NEXT_RUNTIME` | — | set by the image / Next | | don't set |
| S3 / Garage vars | Run | from the storage plan | | e.g. endpoint, bucket, access key, secret, public URL |

Things that are **not** env vars but must match the hostnames:

- Supabase → Auth → URL Configuration: Site URL `https://www.team9181.org` (unchanged);
  redirect URLs add `https://preview.team9181.org/**`.
- Google Cloud → OAuth client → Authorized redirect URIs: add the preview callback
  (`/api/calendar/google/oauth/callback`) if preview needs Google sync.
- Apps Script `ENDPOINT` for the Join Us Google Forms: unchanged (`https://www.team9181.org/api/recruiting/intake`).

## 7. Crons

What exists today (nothing is defined in Vercel):

| Job | Where | Schedule | Does |
|---|---|---|---|
| `team-calendar` | pg_cron (migration 0033) | every 5 min → `cron_tick()` | Calls `cron_schedule.url` (default `https://www.team9181.org/api/calendar/cron`) with the Vault bearer secret when the Lead's schedule says it's due (default every 30 min 5 AM–midnight Central, plus one run after 11 PM for Attendance auto-close). Skips non-nightly runs when the CPU budget is "lean" (0035). |
| `purge-declined-accounts` | pg_cron (migration 0018) | daily 09:15 UTC | Pure SQL, no web call. |

**Recommendation: (c) keep pg_cron.** It already calls a public URL, so once
`www.team9181.org` points at the NAS the same job reaches the NAS with no change. Just make
sure `CALENDAR_CRON_SECRET` in `prod.env` equals the Vault secret. Check with:

```sql
select url, every_minutes, last_call_at from public.cron_schedule;
select jobname, schedule from cron.job;
```

Host cron on the NAS (a) or the UGOS task scheduler (b) would only be worth it if you wanted
jobs to keep running while Supabase is down, which they can't do anyway since the jobs read
Supabase. Don't point preview at the cron; one site running the jobs is the right number.

## 8. CI/CD (GitHub Actions → GHCR → NAS)

**Build in CI, NAS only pulls.** Actions minutes are free for public repos (and 2,000/month
private), the builders are faster than the NAS, and a failed build never touches the running
site. The DXP4800 can build locally if you ever need to (`docker compose build`), expect
several minutes and a CPU spike that slows InvenTree while it runs.

Repo settings → Secrets and variables → Actions:

- **Variables:** `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`.
- **Secrets:** `NAS_SSH_KEY` (private key of a deploy-only user on the NAS), `NAS_SSH_USER`,
  `CF_ACCESS_CLIENT_ID`, `CF_ACCESS_CLIENT_SECRET` (the service token from §5 step 6).
- On the NAS, once: `docker login ghcr.io -u <github user>` with a classic PAT that has only
  `read:packages` (or make the package public in GitHub → Packages).

`.github/workflows/deploy-nas.yml`:

```yaml
name: Deploy to NAS

on:
  push:
    branches: [main, dev]
  workflow_dispatch:

concurrency:
  group: deploy-${{ github.ref_name }}
  cancel-in-progress: true

permissions:
  contents: read
  packages: write

env:
  IMAGE: ghcr.io/platypirates/team9181_website

jobs:
  build-deploy:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - name: Pick target
        id: t
        run: |
          if [ "${GITHUB_REF_NAME}" = "main" ]; then
            echo "tag=main"    >> "$GITHUB_OUTPUT"
            echo "service=app" >> "$GITHUB_OUTPUT"
            echo "site=https://www.team9181.org" >> "$GITHUB_OUTPUT"
          else
            echo "tag=dev"             >> "$GITHUB_OUTPUT"
            echo "service=app-preview" >> "$GITHUB_OUTPUT"
            echo "site=https://preview.team9181.org" >> "$GITHUB_OUTPUT"
          fi

      - uses: docker/setup-buildx-action@v3
      - uses: docker/login-action@v3
        with:
          registry: ghcr.io
          username: ${{ github.actor }}
          password: ${{ secrets.GITHUB_TOKEN }}

      - uses: docker/build-push-action@v6
        with:
          context: .
          push: true
          platforms: linux/amd64
          tags: |
            ${{ env.IMAGE }}:${{ steps.t.outputs.tag }}
            ${{ env.IMAGE }}:${{ steps.t.outputs.tag }}-${{ github.sha }}
          build-args: |
            NEXT_PUBLIC_SUPABASE_URL=${{ vars.NEXT_PUBLIC_SUPABASE_URL }}
            NEXT_PUBLIC_SUPABASE_ANON_KEY=${{ vars.NEXT_PUBLIC_SUPABASE_ANON_KEY }}
            NEXT_PUBLIC_SITE_URL=${{ steps.t.outputs.site }}
          cache-from: type=gha,scope=${{ steps.t.outputs.tag }}
          cache-to: type=gha,mode=max,scope=${{ steps.t.outputs.tag }}

      - name: Install cloudflared
        run: |
          curl -fsSL -o cloudflared.deb https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64.deb
          sudo dpkg -i cloudflared.deb

      - name: Deploy on NAS
        env:
          KEY: ${{ secrets.NAS_SSH_KEY }}
          USER: ${{ secrets.NAS_SSH_USER }}
          CF_ID: ${{ secrets.CF_ACCESS_CLIENT_ID }}
          CF_SECRET: ${{ secrets.CF_ACCESS_CLIENT_SECRET }}
          SERVICE: ${{ steps.t.outputs.service }}
        run: |
          install -m 600 /dev/null ~/.ssh_key && printf '%s\n' "$KEY" > ~/.ssh_key
          ssh -i ~/.ssh_key -o StrictHostKeyChecking=accept-new \
            -o ProxyCommand="cloudflared access ssh --hostname %h --service-token-id $CF_ID --service-token-secret $CF_SECRET" \
            "$USER@ssh.team9181.org" \
            "cd /volume1/docker/team9181 && docker compose pull $SERVICE && docker compose up -d $SERVICE && docker image prune -f"
```

Every push to `dev` refreshes preview; every push to `main` refreshes production. The
`<tag>-<sha>` image is what makes rollback a one-liner (§11). Once this works, turn off
Vercel's Git auto-deploy (Project → Settings → Git) so both hosts aren't building.

If you'd rather not expose SSH at all, the alternative is a **self-hosted Actions runner** on
the NAS that runs only the deploy job; it connects outbound to GitHub, like the tunnel.

## 9. Build on NAS or in CI?

CI (above). The NAS stays a runtime: it pulls a finished ~150–250 MB image, swaps
containers in a few seconds, and keeps its CPU for InvenTree and the site. Local builds stay
possible for emergencies.

**Resources:** each Next container idles around 150–300 MB RAM; the `mem_limit: 768m` caps a
leak. With Jellyfin off, prod + preview + cloudflared + InvenTree fit comfortably in the
DXP4800's 8 GB.

## 10. TLS / certificates

- **Path A (Tunnel):** Cloudflare's edge certificate for `team9181.org` / `*.team9181.org`,
  issued and renewed automatically. SSL mode Full. No certificates on the NAS.
- **Path B (Caddy):** Caddy gets Let's Encrypt certificates through Porkbun DNS-01 and renews
  them itself; `caddy-data` volume keeps them across restarts. Works for any hostname depth,
  including `www.preview.team9181.org`.

## 11. Cutover and rollback

- Keep the Vercel project and its domains attached the whole time.
- Move nameservers to Cloudflare **first**, with records still pointing at Vercel and set to
  *DNS only* (grey cloud). Confirm the site and Resend email still work before going further.
- Prove preview on the NAS (`preview.team9181.org`) for at least a week of real use.
- Cutover = in the tunnel's Public hostnames add `www.team9181.org → http://app:3000`, which
  replaces the Vercel `www` CNAME. Propagation inside Cloudflare is near-instant.
- **Rollback (site):** delete that hostname from the tunnel and recreate
  `CNAME www → cname.vercel-dns.com` (DNS only). Back on Vercel in about a minute.
- **Rollback (bad build):** on the NAS, set `image: ...:main-<previous sha>` and
  `docker compose up -d app`, or re-run the previous workflow run.
- After cutover: pause Vercel (turn off Git deploys, leave the project and env vars) for
  30 days as a warm standby, then remove the domains and delete it.

## 12. Risks

| Risk | Mitigation |
|---|---|
| Residential ISP terms against hosting | Tunnel: no open inbound ports. |
| Power or ISP outage takes the site down | UPS on NAS + router; Vercel kept as a 1-minute DNS fallback for 30 days; Cloudflare "Always Online" serves cached public pages. |
| UGOS updates reboot the NAS | `restart: unless-stopped` + Docker enabled at boot; turn off auto-install of updates and apply them at a quiet time. |
| Image build time | Builds run in CI with layer cache; the site keeps serving the old container until the new one is pulled. |
| Moving DNS breaks email | Compare every Porkbun record before switching nameservers; test a Join Us email right after. |
| `CALENDAR_ENC_KEY` mistyped | Every Google sign-in stops working; copy it exactly. |
| Cron secret mismatch | `/api/calendar/cron` returns 401; check `net._http_response` in Supabase after cutover. |
| Two replicas of one site | Cache tags would go out of sync. Keep one container per site. |
| Home IP exposure (Path B only) | Use Path A, or keep Caddy and turn on Porkbun's DNS only for what's needed. |
| Secrets on the NAS | `prod.env` readable only by the deploy user (`chmod 600`); include it in NAS backups. |

---

## Sequenced checklist

**Prep (code + accounts)**

1. Add `output: "standalone"`, `app/api/health/route.ts`, `Dockerfile`, `.dockerignore` on a branch; build and run locally (§2).
2. Add `.github/workflows/deploy-nas.yml`, repo variables and secrets (§8).
3. Turn Jellyfin off; create `/volume1/docker/team9181/` with `docker-compose.yml`, empty env files, `chmod 600`.
4. Copy env values from Vercel into `prod.env` / `preview.env` using the table in §6 (and the Garage vars from the storage plan).
5. Add `team9181.org` to Cloudflare, verify every record, switch Porkbun nameservers. Records stay grey-cloud pointing at Vercel.

**Deploy preview to the NAS**

6. Create the tunnel, start `cloudflared`, add `preview.team9181.org → app-preview:3000` and the SSH hostname + Access policy.
7. Add `preview.team9181.org` to Supabase redirect URLs (and Google OAuth if needed).
8. Push to `dev`; confirm the workflow builds, pushes and deploys. Check `/api/health`, sign-in, email confirm, a Join Us submission, Google calendar connect, the kiosk.
9. Run preview on the NAS for about a week.

**Cut over main**

10. Merge `dev` → `main`; the workflow deploys `app`. Check `http://<NAS IP>:3000` before switching anything.
11. Add `www.team9181.org → app:3000` to the tunnel; add the apex redirect rule.
12. Within an hour: sign in, run "Run now" in Admin → Background schedule and confirm a 200 in Supabase, send a test email, check the public calendar and .ics feed.
13. Turn off Vercel Git auto-deploy; optionally turn off the daily CPU budget.

**Decommission Vercel (after 30 quiet days)**

14. Remove the domains from the Vercel project, delete the project, delete the old `www.preview` record.
15. Update project notes: Vercel is gone, NAS is the host.
