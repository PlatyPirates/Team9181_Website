# NAS file storage migration (Option A)

**Goal:** keep Supabase for the database and sign-in, and move every uploaded file (photos, receipts, documents, training media) off Supabase Storage onto the Ugreen DXP4800 NAS. Files stop counting against Supabase's free-plan limits (1 GB file storage, 5 GB egress), and the NAS's RAID pool becomes the team's file store.

**Status:** plan only. No app code has changed yet.

---

## 0. One change from the original idea: Garage instead of MinIO

MinIO's free Community Edition is no longer an option. MinIO stopped publishing Docker images and binaries in October 2025, marked the repo unmaintained in February 2026, and archived it in April 2026. The last image still runs, but it will never get a security fix, and this server faces the internet.

This plan uses **[Garage](https://garagehq.deuxfleurs.fr/)** instead:

- It speaks the same S3 API, so the app code is identical (`@aws-sdk/client-s3`). Swapping to another S3 server later (SeaweedFS, RustFS, Cloudflare R2, Backblaze B2) is a config change, not a rewrite.
- It is built for small single-node setups: about 1 GB RAM and one small container. It fits next to InvenTree and Jellyfin on the DXP4800.
- It supports everything we need: SigV4 presigned URLs, bucket CORS, multipart uploads, ListObjectsV2, path-style URLs.
- v2.6 (Nov 2026) added a built-in web UI on the admin port, so you get a console like MinIO's.
- It is run by a nonprofit (Deuxfleurs) and has active NLnet funding.

What Garage does not have is **object versioning**. Section 6 covers that with a nightly backup that keeps deleted and overwritten files for 30 days.

---

## 1. Current state audit (branch `dev`, Dec 14 2026)

Every bucket is **private**. Nothing uses public URLs. Uploads go straight from the browser to Supabase, and Storage RLS policies decide who can upload. Reads use signed URLs.

### Buckets

| Bucket | Created in | Size cap | Types | Who can upload (RLS) | Who can read (RLS) | DB columns holding paths |
|---|---|---|---|---|---|---|
| `avatars` | 0008_profile | 5 MB | jpg, png, webp | `can_edit_profile(avatar_owner(name))` | same | `profiles.photo_path` |
| `funding` | 0011_funding | 25 MB | pdf, office docs, images… | `funding_can(...)` | `funding_can(...)` | `funders.logo_path`, `funding_documents.storage_path` |
| `finance` | 0012_finance | 25 MB | pdf, images, csv, txt | `fin_can_attach_expense(...)` | `fin_can_see_expense(...)` | `fin_expenses.receipt_path` (0012 line 327) |
| `purchases` | 0014_purchases | 25 MB | pdf, images, txt | purchases policy | purchases policy | `pur_files.path` (+ `pur_files.bucket`, which can also say `finance`), `pur_vendors.tax_cert_path` |
| `training` | 0025_training, 0026 | 50 MB | any | `trn_can_edit(...)` for `modules/`, owner for `evidence/` | active members | module `content`/`cover` JSON (image paths), `trn_task_claims.evidence_path` |
| `attendance` | 0030_attendance_tracking | 10 MB | images | own folder (`{uid}/...`) | own folder | `att_sessions.photo_path` |
| `inventory` | 0038_inventory | 5 MB | jpg, png, webp | `inv_can('edit_parts' / 'request_edits' / 'add_parts')` | `inv_can('open_app')` | `inv_parts.photos text[]` (and a `_t.jpg` thumbnail beside each) |

### Call sites (27)

**Browser uploads** (need a presigned PUT URL instead):

- `components/profile/AvatarPanel.tsx:76` (avatars)
- `app/portal/sponsors/funders/[id]/FunderForm.tsx:73` (funding)
- `app/portal/sponsors/items/[id]/client.tsx:227` (funding)
- `app/portal/finances/_components/client.tsx:78` (finance)
- `app/portal/purchases/_components/client.tsx:582, 614` (purchases)
- `app/portal/training/edit/[id]/Editor.tsx:91` (training)
- `components/training/Interactive.tsx:264` (training evidence)
- `app/portal/attendance/_components/track.tsx:26` (attendance)
- `lib/inventory-client.ts:100, 102` (inventory photo + thumbnail)

**Browser signed URLs** (the S3 secret can't be in the browser, so these need a signer):

- `app/portal/training/edit/[id]/Editor.tsx:93`
- `lib/inventory-client.ts:80`

**Server signed URLs** (sign locally with the SDK, no network call):

- `lib/profile-server.ts:67`, `lib/funding-server.ts:76`, `lib/finance-server.ts:91`, `lib/purchases-server.ts:162`, `lib/training-server.ts:62`, `lib/attendance-server.ts:200`, `app/portal/purchases/vendors/[id]/page.tsx:29`

**Server deletes / lists:**

- `app/portal/profile/actions.ts:247, 267`
- `app/portal/finances/actions.ts:114, 145`
- `app/portal/purchases/actions.ts:488, 532`
- `app/portal/training/actions.ts:118-119` (list a module folder, then delete it)

**Good news:** paths stored in the database don't need to change. The new store keeps the same `bucket` + `path` pair as the object key (`{bucket}/{path}`), so no table migration is needed.

> Check `main` and your local uncommitted work for any newer upload code before starting. This audit covers `origin/dev` at `26e1902`.

---

## 2. Target architecture

```mermaid
flowchart LR
  subgraph Browser
    U[Member's browser]
  end
  subgraph Vercel
    N[Next.js app<br/>server components + actions]
  end
  subgraph Supabase
    DB[(Postgres + Auth<br/>unchanged)]
    EF[Edge Function<br/>files-sign]
  end
  subgraph Cloudflare
    CF[files.team9181.org<br/>Tunnel edge]
  end
  subgraph Home["DXP4800 NAS (home LAN)"]
    CD[cloudflared]
    G[Garage S3<br/>:3900]
    UI[Garage web UI<br/>:3903 LAN only]
    BK[rclone backup job]
    RAID[(RAID pool<br/>/volume1)]
    B2[(2nd disk / volume<br/>local backup)]
  end
  OFF[(Backblaze B2 or R2<br/>off-site, optional)]

  U -- pages, server actions --> N
  N -- queries --> DB
  N -- sign GET URLs locally<br/>delete/list via S3 API --> CF
  U -- ask for upload / view URL<br/>with Supabase JWT --> EF
  EF -- permission check RPC --> DB
  U -- PUT / GET with presigned URL --> CF
  CF -- outbound tunnel --> CD --> G --> RAID
  BK --> G
  BK --> B2
  BK -. weekly .-> OFF
```

### How a request flows

- **Viewing a file (server-rendered page):** the page already loads the row through RLS, so the server knows the user may see it. `lib/files.ts` signs a GET URL locally (pure crypto, no network, well under 1 ms CPU) and the browser loads the file straight from `files.team9181.org`. The bytes never touch Vercel.
- **Uploading:** the browser asks the `files-sign` Supabase Edge Function for a presigned PUT URL, sending its Supabase session token. The function calls a new SQL function `public.file_can(bucket, path, 'insert')` *as that user*, which runs the exact same checks the Storage RLS policies run today. If allowed, it returns a URL valid for 5 minutes that is locked to that key, content type, and size. The browser PUTs the file directly to the NAS.
- **Why an Edge Function and not a server action:** today uploads cost Vercel nothing because they go browser → Supabase. Signing in a Supabase Edge Function keeps it that way (free plan: 500k invocations/month), which matters with the Hobby CPU budget. Server-rendered signing stays in Next because it is free there.
- **Deleting:** server actions call `files.remove()` (S3 DeleteObjects over the tunnel), same as today's `storage.remove()`.

### Permissions: one source of truth

New migration `00xx_file_can.sql` adds:

```sql
create or replace function public.file_can(p_bucket text, p_name text, p_op text)
returns boolean language sql stable security invoker as $$
  select case p_bucket
    when 'avatars'    then public.can_edit_profile(public.avatar_owner(p_name))
    when 'inventory'  then case p_op when 'select' then public.inv_can('open_app')
                                      when 'delete' then public.inv_can('edit_parts')
                                      else public.inv_can('edit_parts') or public.inv_can('request_edits') or public.inv_can('add_parts') end
    -- …one branch per bucket, copied from that bucket's storage.objects policies…
    else false end
$$;
```

Plus a table `file_rules(bucket, max_bytes, mime_types[])` copied from today's `storage.buckets` limits, so the signer enforces the same size and type limits Supabase enforced.

---

## 3. NAS setup on the DXP4800

The DXP4800 runs UGOS Pro with the **Docker** app (Projects = Docker Compose). It has an Intel N100 and 8 GB RAM. Garage needs about 1 GB, so **you don't need to turn off Jellyfin** for this plan.

### 3.1 Folders

In **Files**, create a shared folder `docker` on your main RAID volume if you don't have one, then:

```
/volume1/docker/garage/meta      # Garage metadata (small; put on the NVMe SSD pool if you have one)
/volume1/docker/garage/data      # the actual files (HDD RAID pool)
/volume1/docker/garage/garage.toml
/volume2/backup/garage-mirror    # nightly local backup; a DIFFERENT volume/disk if possible
```

If you have an NVMe SSD volume, point `meta` at it. Garage's metadata database is small and benefits from SSD.

### 3.2 `garage.toml`

Generate secrets on any machine with `openssl rand -hex 32` (RPC secret) and `openssl rand -base64 32` (admin + metrics tokens).

```toml
metadata_dir = "/var/lib/garage/meta"
data_dir     = "/var/lib/garage/data"
db_engine    = "lmdb"
metadata_auto_snapshot_interval = "6h"   # crash-safe snapshot of the metadata DB

replication_factor = 1                     # single node; RAID handles disk redundancy

rpc_bind_addr   = "[::]:3901"
rpc_public_addr = "127.0.0.1:3901"
rpc_secret      = "PASTE_HEX_32"

[s3_api]
s3_region     = "us-east-1"                # match S3_REGION in the app
api_bind_addr = "[::]:3900"
root_domain   = ".s3.team9181.org"        # unused (we use path-style), but required

[admin]
api_bind_addr = "[::]:3903"
admin_token   = "PASTE_ADMIN_TOKEN"
metrics_token = "PASTE_METRICS_TOKEN"
```

### 3.3 Docker Compose project

**Docker → Project → Create**, name `files`, path `/volume1/docker/garage`, and paste:

```yaml
services:
  garage:
    image: dxflrs/garage:v2.6.0        # pin a release; check garagehq.deuxfleurs.fr for the latest v2.x
    container_name: garage
    restart: unless-stopped
    volumes:
      - /volume1/docker/garage/garage.toml:/etc/garage.toml:ro
      - /volume1/docker/garage/meta:/var/lib/garage/meta
      - /volume1/docker/garage/data:/var/lib/garage/data
    ports:
      - "3903:3903"                    # web UI + admin API, LAN only (no router forward)
    # 3900 (S3) is NOT published; cloudflared reaches it on the compose network

  cloudflared:
    image: cloudflare/cloudflared:latest
    container_name: cloudflared
    restart: unless-stopped
    command: tunnel --no-autoupdate run
    environment:
      - TUNNEL_TOKEN=PASTE_TUNNEL_TOKEN
    depends_on: [garage]

  backup:
    image: rclone/rclone:latest
    container_name: garage-backup
    restart: unless-stopped
    entrypoint: ["/bin/sh", "-c"]
    command: ["while true; do sh /config/backup.sh; sleep 86400; done"]
    volumes:
      - /volume1/docker/garage/rclone:/config
      - /volume2/backup/garage-mirror:/mirror
```

(Swap the `sleep` loop for a UGOS scheduled task if you prefer: **Control Panel → Task Scheduler → run `docker exec garage-backup sh /config/backup.sh` at 3 AM**.)

### 3.4 First-run Garage commands

From **Docker → Containers → garage → Terminal** (or `ssh` + `docker exec -it garage /garage ...`):

```sh
/garage status                                   # copy the node ID
/garage layout assign -z home -c 2T <node_id>    # capacity = how much of the pool Garage may use
/garage layout apply --version 1

/garage bucket create team9181-files
/garage key create team9181-app                  # prints Access Key ID + Secret: save to your password manager
/garage bucket allow --read --write --owner team9181-files --key team9181-app

/garage key create team9181-backup
/garage bucket allow --read team9181-files --key team9181-backup   # read-only key for backups
```

Garage buckets are private by default. **Never run `garage bucket website --allow`** on this bucket.

### 3.5 CORS (lets the browser PUT/GET directly)

From any machine with the AWS CLI, using the `team9181-app` key:

```json
{ "CORSRules": [{
  "AllowedOrigins": ["https://www.team9181.org", "https://team9181.org",
                     "https://www.preview.team9181.org", "https://preview.team9181.org",
                     "http://192.168.50.214:3000",
                     "http://localhost:3000"],
  "AllowedMethods": ["GET", "PUT", "HEAD"],
  "AllowedHeaders": ["*"],
  "ExposeHeaders": ["ETag"],
  "MaxAgeSeconds": 3600 }] }
```

```sh
aws s3api put-bucket-cors --endpoint-url https://files.team9181.org \
  --bucket team9181-files --cors-configuration file://cors.json
```

### 3.6 Getting it on the internet: Cloudflare Tunnel (recommended)

A tunnel is an outbound connection from the NAS to Cloudflare. You don't open any router ports, your home IP stays hidden, a changing home IP doesn't matter, and you get Cloudflare's free DDoS protection and TLS certificate.

**The catch:** Cloudflare Tunnel needs the domain's DNS to be hosted on Cloudflare. Porkbun stays your registrar (you keep paying Porkbun, nothing transfers), but you change `team9181.org`'s **nameservers** to Cloudflare's. Do it carefully, because the site and email DNS move with it:

1. Create a free Cloudflare account → **Add a domain** → `team9181.org` → Free plan.
2. Cloudflare scans and imports existing records. **Compare against Porkbun's DNS page line by line** and add anything missing. Expect: Vercel records for `@`, `www`, `preview`/`www.preview`; Resend records (DKIM `resend._domainkey`, SPF/MX on the `send` subdomain, DMARC); any verification TXT records (Google, Vercel).
3. Set **every Vercel record to "DNS only" (grey cloud)**. Vercel wants to terminate TLS itself; proxying it through Cloudflare causes redirect loops and breaks Vercel's certificate renewals.
4. In Porkbun → Domain → **Authoritative Nameservers**, replace Porkbun's with the two Cloudflare gives you. Propagation is usually under an hour. Check that www.team9181.org, preview, and Join Us emails still work.
5. Cloudflare → **Zero Trust → Networks → Tunnels → Create tunnel** (cloudflared) → name `nas` → copy the token into the compose file.
6. **Public hostname:** `files.team9181.org` → Service `HTTP` → `garage:3900`. Leave "HTTP Host Header" empty so the original `files.team9181.org` host reaches Garage (presigned URL signatures include the host).
7. Cloudflare → `team9181.org` → **Caching → Cache Rules**: bypass cache for `files.team9181.org` (signed URLs are per-user and short-lived; caching them adds nothing).

**If you'd rather not move team9181.org's DNS:** put a spare domain you own on Cloudflare and use `files.<spare-domain>` instead. Presigned URLs work fine on a different domain. Everything else in this plan is the same.

**Alternative without Cloudflare:** a Porkbun A record for `files` pointing at your home IP, a router forward of 443 to the NAS, UGOS's built-in reverse proxy (or a Caddy container) for TLS, and a Porkbun-API dynamic DNS updater container. This works, but it exposes your home IP, needs a port open, and breaks briefly whenever the ISP changes your IP. Not recommended.

**If the app also moves to the NAS** (see `docs/NAS-APP-HOSTING.md`): the nameserver move is one shared step, and `files.team9181.org` becomes one more public hostname on that same tunnel, pointing at `garage:3900`. Preview would move to `preview.team9181.org`, since Cloudflare's free certificate covers only one subdomain level. Signing in a Supabase Edge Function matters less once Vercel's CPU budget is gone; signing could then live in the app itself.

Cloudflare's free plan limits each request body to 100 MB. Our biggest bucket limit is 50 MB (training), so that's fine.

---

## 4. App code changes (to do later, not in this PR)

### Packages

```
npm i @aws-sdk/client-s3 @aws-sdk/s3-request-presigner
```

### Environment variables (Vercel Production + Preview, and `.env.local`)

| Name | Value |
|---|---|
| `S3_ENABLED` | `0` until cutover, then `1` |
| `S3_ENDPOINT` | `https://files.team9181.org` |
| `S3_REGION` | `us-east-1` (matches `s3_region` in garage.toml) |
| `S3_BUCKET` | `team9181-files` |
| `S3_ACCESS_KEY` | `team9181-app` key ID |
| `S3_SECRET_KEY` | `team9181-app` secret (server-only, never `NEXT_PUBLIC_`) |

Same five S3 values go into **Supabase → Edge Functions → Secrets** for `files-sign`.

Preview and Production share one Supabase project, so they share one bucket.

### New files

- **`lib/files.ts`** (server-only, `import "server-only"`): one S3 client (`forcePathStyle: true`), plus
  - `signedUrl(bucket, path, seconds)` and `signedUrls(bucket, paths, seconds)`: same return shape as Supabase's `createSignedUrls` so `lib/*-server.ts` change by one line
  - `remove(bucket, paths[])` → `DeleteObjects`
  - `list(bucket, prefix)` → `ListObjectsV2`
  - `put(bucket, path, body, contentType)` for server-side writes and the migration script
  - When `S3_ENABLED !== "1"`, each function calls the existing Supabase Storage method instead. That's the feature flag.
  - Key = `${bucket}/${path}`.
- **`lib/files-client.ts`** (browser): `uploadFile(bucket, path, file)` and `viewUrls(bucket, paths)`. Both call the `files-sign` Edge Function with the user's session, then `fetch(url, { method: "PUT", body })`. Falls back to `supabase.storage` when the flag is off (expose `NEXT_PUBLIC_S3_ENABLED`).
- **`supabase/functions/files-sign/index.ts`**: Deno function. Verifies the JWT, calls `rpc('file_can', …)` as the user, checks `file_rules` size/type, and returns presigned URLs (PUT 5 min, GET 1 h). Uses `npm:@aws-sdk/s3-request-presigner`.
- **`supabase/migrations/00xx_file_can.sql`**: `file_can()` + `file_rules` (section 2).
- **`components/FileImage.tsx`**: `<img>` with `onError` → shows a "File storage is offline" placeholder (section 7).

### Call-site edits

Each of the 27 lines in section 1 changes from `sb.storage.from(X).method(...)` to `files.method(X, ...)` or `uploadFile(X, ...)`. No table, path, or UI changes.

---

## 5. Migration script

`scripts/migrate-storage-to-s3.mjs`, run once from your PC (`node --env-file=.env.local scripts/migrate-storage-to-s3.mjs`):

1. Uses the Supabase **service role** client and the S3 client.
2. For each bucket in `['avatars','funding','finance','purchases','training','attendance','inventory']`, walks every folder recursively with `storage.from(b).list(prefix, { limit: 1000, offset })`.
3. For each object: `HeadObject` on `${b}/${path}` in Garage. If it already exists with the same size, skip it (makes the script safe to re-run).
4. Otherwise `download()` from Supabase and `PutObject` to Garage with the same content type. Streams one file at a time, 4 in parallel.
5. Logs `bucket/path  bytes  copied|skipped|FAILED` to the console and to `migrate-log.csv`, and ends with totals per bucket.
6. `--verify` mode: lists both sides and reports anything missing or a different size.

Run it twice: once before the flag flip (bulk copy) and once right after (picks up anything uploaded in between).

---

## 6. Backups

RAID protects against one disk dying. It does **not** protect against deleting the wrong thing, ransomware, a bad Garage upgrade, or the NAS itself failing. And Garage has no versioning, so backups are the undo button.

**Nightly local copy** (`/volume1/docker/garage/rclone/backup.sh`, run by the `backup` container):

```sh
#!/bin/sh
D=$(date +%F)
rclone sync garage:team9181-files /mirror/current \
  --backup-dir /mirror/deleted/$D \
  --transfers 4 --log-file /mirror/backup.log --log-level INFO
# keep deleted/overwritten files for 30 days
find /mirror/deleted -mindepth 1 -maxdepth 1 -type d -mtime +30 -exec rm -rf {} +
```

`rclone.conf` (same folder) uses the read-only `team9181-backup` key against `http://garage:3900` (inside the compose network, no tunnel).

Point `/mirror` at a **different volume or disk** than the Garage data (a second storage pool, or a USB drive in the DXP4800's front port). Plain files on disk mean you can restore with a simple `rclone copy` back, even onto a brand-new Garage or a cloud bucket.

**Weekly off-site (optional, recommended once the files matter):**

- **Backblaze B2:** first 10 GB free, then about $6/TB-month. Add a second `rclone sync` to `b2:team9181-backup` on Sundays.
- **Cloudflare R2:** 10 GB free with no egress fees, and it's already your DNS provider.

Either way, set a bucket lifecycle rule to keep old versions 30 days.

**Bonus while you're at it:** Supabase's free plan has no point-in-time restore. A nightly `pg_dump` of the database into `/mirror/db/` costs nothing and is a good safety net. Separate task, not in this plan.

**Test a restore** once after setup: delete a test file, then restore it from `/mirror/deleted/`.

---

## 7. When the NAS is down

v1 has **no automatic fallback**. If the NAS, the home internet, or the power is out:

- The site, sign-in, and every app keep working. The database is still on Supabase.
- Images show a "File storage is offline" placeholder (`FileImage` `onError`). Download links fail with a friendly message.
- Uploads fail with "File storage is offline right now, try again later." The form keeps what was typed (the usual `useKeptActionState` pattern).
- Nothing is lost. Rows that point at files are untouched, and the files come back when the NAS does.

**Alerting:** a free UptimeRobot (or Healthchecks.io) HTTP check on `https://files.team9181.org/` every 5 min. Garage answers `403 AccessDenied` when healthy. A `502`/`530` from Cloudflare means the NAS or tunnel is down. Send the alert to the team's existing ntfy topic.

A UPS on the NAS (UGOS supports USB UPS shutdown) covers short power blips.

---

## 8. Rollout order

1. **Stand up Garage empty** (section 3): compose project, layout, bucket, keys, tunnel, CORS. Upload a test file with the AWS CLI and open a presigned URL in a browser through `files.team9181.org`.
2. **Ship the app code behind the flag** (section 4) with `S3_ENABLED=0`. Nothing changes for users. Deploy to `dev`/preview, then `main`.
3. **Test one bucket on preview.** Temporarily treat only `inventory` as S3 (an `S3_BUCKETS=inventory` allow-list during testing). Add, view, and delete part photos. Check the CPU meter and Vercel logs.
4. **Run the migration script** (bulk copy) and then `--verify`.
5. **Flip `S3_ENABLED=1`** in Vercel Production + Preview and redeploy. Re-run the migration script right away to catch the gap.
6. **Verify** each app: avatar upload/view, sponsor docs and logos, receipts, purchase files and tax certificates, training media and evidence, attendance photos, inventory photos. Confirm the nightly backup ran.
7. **Wait 2 weeks.** Supabase still has every file, so flipping the flag back is a full rollback.
8. **Clean up:** delete all objects from the Supabase buckets (Dashboard → Storage, or a `--purge` mode in the script) and add a migration that drops the `storage.objects` policies. Keep the bucket rows so the flag can still fall back if ever needed.

---

## 9. Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Residential **upload speed** (e.g. 20–40 Mbps up) | Downloads by members are bounded by your home upload. A 25 MB PDF at 20 Mbps takes about 10 s. | Files are mostly photos ≤1600 px and small PDFs. Inventory already resizes in the browser. Check your speed at speed.cloudflare.com. Many viewers at once (a team meeting) share the pipe. |
| **Dynamic home IP** | Direct DNS would break when it changes | Cloudflare Tunnel connects outbound. IP changes don't matter. |
| **NAS disk failure** | Data loss | RAID on the pool + nightly mirror on a different disk + optional off-site. Check UGOS's SMART alerts are emailed to you. |
| **Whole-NAS failure / theft / fire** | Data loss | Off-site rclone to B2 or R2. |
| **Accidental public bucket** | Private receipts, student photos, tax certificates exposed | Garage buckets are private by default. Never enable website mode. Only presigned URLs (≤1 h GET, 5 min PUT). Admin UI port 3903 is LAN-only, never in the tunnel. Read-only backup key. |
| **Leaked S3 secret** | Full bucket access | Only in Vercel + Supabase secrets, never `NEXT_PUBLIC_`. Rotate with `garage key delete` + `garage key create`. |
| **Permission drift** | The new signer allows what RLS would have refused | `file_can()` copies the policy logic in one place. Test each app with a student account before the flip. |
| **Garage project health** | Abandonment like MinIO | Standard S3 API. Moving to SeaweedFS, RustFS, R2, or B2 is env vars + one rclone copy. |
| **Cloudflare DNS move** breaks site or email | Downtime, Join Us emails fail | Compare every record before switching nameservers. Vercel records grey-cloud. Or use a spare domain for files. |
| **Power / ISP outage** | Files unavailable (site still up) | Placeholder UI, UptimeRobot → ntfy alert, UPS. |
| **Supabase free-plan pausing** | Unrelated to files, but the DB pauses after 7 days of no activity | The existing background cron keeps it active. |

---

## Checklist

**NAS (you)**
- [ ] Create `docker/garage/{meta,data,rclone}` folders; pick a second volume/disk for `backup/garage-mirror`
- [ ] Generate RPC secret + admin + metrics tokens; write `garage.toml`
- [ ] Create the `files` Docker project (garage + cloudflared + backup)
- [ ] `garage layout assign` + `apply`; create bucket `team9181-files`
- [ ] Create keys `team9181-app` (read/write/owner) and `team9181-backup` (read); save to password manager
- [ ] Open the Garage web UI at `http://<NAS-IP>:3903` (LAN only) and confirm the bucket shows up

**DNS + tunnel (you)**
- [ ] Add `team9181.org` (or a spare domain) to Cloudflare, Free plan
- [ ] Match every Porkbun record in Cloudflare; Vercel records = DNS only
- [ ] Switch nameservers at Porkbun; confirm site, preview, and Join Us emails still work
- [ ] Create tunnel `nas`, paste token, public hostname `files.team9181.org` → `http://garage:3900`
- [ ] Cache rule: bypass cache for `files.team9181.org`
- [ ] Apply bucket CORS; test a presigned GET + PUT from a browser

**Backups (you)**
- [ ] Write `rclone.conf` + `backup.sh`; run it once by hand
- [ ] Test a restore from `deleted/`
- [ ] (Optional) B2 or R2 off-site weekly sync
- [ ] UptimeRobot check → ntfy

**App (Claude, on your go)**
- [ ] `lib/files.ts`, `lib/files-client.ts`, `files-sign` Edge Function, `file_can` migration, `FileImage`
- [ ] Swap the 27 call sites; ship with `S3_ENABLED=0`
- [ ] Add S3 env vars to Vercel + Supabase secrets
- [ ] Migration script with `--verify`

**Cutover**
- [ ] Test inventory on preview through S3
- [ ] Bulk copy → verify → flip `S3_ENABLED=1` → re-run copy
- [ ] Walk every app with a Lead and a student account
- [ ] After 2 weeks: purge Supabase Storage objects, drop old storage policies
