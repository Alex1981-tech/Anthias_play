# Anthias Project — Claude Memory

## Server Environment

- **Local server**: 192.168.91.92 (sudo: 258456)
- **Raspberry Pi 4**: 192.168.91.85 (user: pi, pass: 258456, Docker + Docker Compose)
- **User language**: Ukrainian for conversation

## Projects

### Anthias Fleet Manager
- **Path**: `/home/serv/Anthias/anthias-fleet-manager`
- **Stack**: Django 4.2 + DRF + React 19 + TypeScript + Bootstrap 5.3
- **Docker**: local, port 9000, admin/admin
- **GitHub**: `Alex1981-tech/Anthias-fleet-manager` (branch `main`) — FM-specific repo (files in root)
- **Monorepo**: `Alex1981-tech/Antias_play_serv` (branch `main`) — contains FM + Player as subdirs
- **DB**: PostgreSQL 16 in Docker, Redis 7, Celery worker + beat
- **GHCR**: `ghcr.io/alex1981-tech/anthias-fleet-manager:latest` (also `:VERSION` tags)
- **Version**: 1.7.5 (set in `static/src/changelog.ts`, injected via Docker build args; fallback reads from changelog.ts for local builds)
- **ASGI**: Daphne (not gunicorn) — handles HTTP + WebSocket in one process
- **Two instances**:
  - 192.168.91.92:9000 — dev/test (local Docker builds)
  - 192.168.91.86:9000 — production (GHCR image updates via `updater` sidecar container)
- **Update mechanism**: `updater` container (`docker:27-cli`) with docker.sock + `.:/project:ro`; web triggers `docker compose pull && docker compose up -d` via exec in updater
- **Nginx auto-update**: `update-nginx-conf.py` — on web startup, compares bundled nginx.conf with running nginx config via Docker API exec, writes + reloads if different. Requires nginx bind mount WITHOUT `:ro`
- **Push to FM repo**: clone `/tmp/fm-push`, rsync from local, commit+push (different git history)

### Anthias Player on Pi4
- **Deployed**: 192.168.91.85 via Docker (port 80)
- **Local source**: `/home/serv/Anthias/Antias Play/`
- **Pi destination**: `pi@192.168.91.85:~/screenly/`
- **Compose**: `~/screenly/docker-compose.yml` on Pi (Pi-specific, NOT synced from local)
- **Images**: `ghcr.io/alex1981-tech/anthias-*:latest-pi4-64` (custom, built by GitHub Actions)
- **Container names**: `screenly-anthias-server-1`, `screenly-anthias-viewer-1`, `screenly-anthias-nginx-1` (use `docker compose` service names, not container names)
- **Phone-home**: systemd timer, auto-registers with fleet manager
- **Audio fix**: `/home/pi/.asoundrc` mounted as `/etc/asound.conf:ro` (viewer runs as user `viewer`)
- **VLC audio**: custom `media_player.py`, uses `sysdefault:CARD=vc4hdmiN` with HDMI auto-detect
- **HDMI**: A-1 = card 1 = vc4hdmi0 (connected), A-2 = card 2 = vc4hdmi1

### Deployment Pipeline (Local -> Pi4) — set up 2026-02-13
- **Auto-deploy service**: `anthias-autodeploy.service` (systemd, enabled)
  - Service file: `/etc/systemd/system/anthias-autodeploy.service`
  - Script: `/home/serv/Anthias/Antias Play/auto-deploy.sh`
  - Watches `/home/serv/Anthias/Antias Play/` with `inotifywait`, debounces 5s
  - Syncs via rsync (include-based, NOT `--delete`) -> restarts containers
  - Logs: `journalctl -u anthias-autodeploy -f`
- **Manual deploy**: `/home/serv/Anthias/Antias Play/deploy-to-pi.sh`
  - `./deploy-to-pi.sh` — sync + restart
  - `./deploy-to-pi.sh --build` — npm build + sync + restart
  - `./deploy-to-pi.sh --sync` — sync only, no restart
- **How it works**: rsync uses include-based approach (only syncs bind-mounted dirs)
  - Synced: `api/`, `anthias_app/`, `anthias_django/`, `lib/`, `static/dist/`, `static/sass/`, `static/src/`, `templates/`, `viewer/`, `bin/`, `requirements/`, `settings.py`, `manage.py`, etc.
  - NOT synced: `docker-compose.yml` (Pi-specific), `staticfiles/` (auto-generated), `node_modules/`, `.git/`
- **Restart order**: server first (runs collectstatic + gunicorn) -> wait for ready -> nginx + viewer
- **Persistence**: bind mounts in docker-compose.yml map host dirs into containers
  - `~/screenly/anthias_app/` -> `/usr/src/app/anthias_app` (server)
  - `~/screenly/api/` -> `/usr/src/app/api` (server)
  - `~/screenly/lib/` -> `/usr/src/app/lib` (server)
  - `~/screenly/static/dist/` -> `/usr/src/app/static/dist:ro` (server, nginx)
  - `~/screenly/staticfiles/` -> `/data/screenly/staticfiles` (server, nginx) — auto-rebuilt by `collectstatic --clear` on every server start
  - `~/screenly/viewer/media_player.py` -> `/usr/src/app/viewer/media_player.py:ro` (viewer)
- **CRITICAL**: `start_server.sh` runs `collectstatic --clear` on EVERY container start -> regenerates `staticfiles/` from `static/dist/`. So `static/dist/` must have correct built files.
- **CRITICAL**: Never use `rsync --delete` for Pi sync — it can wipe Pi-specific files like `docker-compose.yml`

## Key Features Implemented

### Security/Reliability (10 fixes, 2026-02-12)
See `/home/serv/Anthias/Проблемы.md` for details.
1. API auth: IsAuthenticated by default
2. Production defaults: DEBUG=False, fail-fast without SECRET_KEY
3. Transcode: safe file replacement
4. Registration: get_or_create + IntegrityError retry
5. SSRF: `_is_safe_url()` blocks private networks
6. Poll lock: explicit release in finally, 300s TTL
7. Input validation: `_safe_int()` returns 400
8. Playback tracking: validates entry is dict
9. Phonehome: server URL validated
10. Password decrypt: logs warning on failure

### Content Page Redesign (2026-02-12)
- **MediaFolder model** (UUID PK, name) + `folder` FK on MediaFile (nullable, SET_NULL)
- **API**: `/api/folders/` CRUD ViewSet with `file_count` annotation (DRF paginated — unwrap `results`)
- **API**: `/api/media/` filters — `?folder=<id|none>&file_type=<type>`
- **Content page** (`deploy-form.tsx`):
  - "Add" button -> modal with File/URL tabs (replaced two big blocks)
  - Type filter chips: All / Video / Image / Web
  - Windows-style folder icons (yellow, 2-line name wrap, click to filter)
  - Select dropdown on each card to move files between folders
  - "Delete folder" button on filter bar (appears when folder is active, right-aligned)
- **Player content picker** (`player-detail.tsx`): same filters + folder icons
- **Migration**: `0007_mediafolder_mediafile_folder.py`

### Schedule Slots System (2026-02-13)

#### Player (Pi4) — scheduling engine
- **Models**: `ScheduleSlot` (default/time/event types), `ScheduleSlotItem`, `ViewLog`
- **Migrations**: `0003_viewlog.py`, `0004_schedule_slots.py`, `0005_schedule_slot_event_fields.py`
- **Scheduling engine** (`viewer/scheduling.py`): priority-based slot activation
  - Priority: event > time > default; events play content once without loop
  - `days_of_week` filter (1=Mon..7=Sun); daily events use `[1,2,3,4,5,6,7]`
  - **Deadline timer**: `threading.Timer` in `Scheduler` fires `skip_event.set()` when deadline arrives, interrupting current asset mid-playback so events start on time (without waiting for asset to finish)
- **Schedule API** (`api/views/schedule.py`, `api/serializers/schedule.py`):
  - CRUD for slots and items, reorder, status endpoint
- **Schedule UI** (`static/src/components/schedule/`):
  - `schedule-page.tsx`, `slot-card.tsx`, `slot-form-modal.tsx`, `add-item-modal.tsx`
  - Redux store: `store/schedule/` (slice, thunks, selectors)

#### Fleet Manager — schedule management per player
- **Component**: `player-schedule.tsx` — full schedule management UI
  - Slot types: default, time, event with recurrence (once/daily/weekly)
  - Content picker modal: add assets from player inventory or content library
  - Inline duration editing, drag-to-reorder items
  - `onSlotsLoaded` callback prop passes slot data up to parent
- **Component**: `schedule-timeline.tsx` — visual timeline
  - **Day view**: 24h horizontal bar with colored slot blocks + current time marker (red line)
  - **Week view**: 7 rows (Mon-Sun), each a mini 24h timeline with day numbers
  - **Date picker**: native `<input type="date">` calendar dropdown + "Today" button
  - **Colors**: yellow = default (`#ffc107`, bg `rgba(255,193,7,0.25)`), purple = time (`#8819c7`, bg `rgba(136,25,199,0.45)`), red = event triangles (`#dc3545`)
  - **Event markers**: SVG triangles pointing DOWN (vertex toward track), label above
  - **Key fix**: `getSlotColor()` checks `slot.is_default` first (default slots may have `slot_type !== 'default'` in API data)
  - CSS classes: `.fm-timeline-*`; dark mode overrides in `[data-bs-theme="dark"]`
- **Integration** (`player-detail.tsx`): `scheduleSlots` state + `handleSlotsLoaded` callback, renders `<ScheduleTimeline>` between info card and schedule section
- **i18n**: `schedule.timeline.*` keys in en.json/uk.json (title, day, week, defaultSlot, timeSlot, eventSlot, items, noSlots, today)

### Video Screenshot Fix (2026-02-13)
- **Problem**: `/dev/fb0` framebuffer capture works for images/web, but VLC on Pi4 uses hardware video overlay that bypasses framebuffer -> black screenshot for video
- **Solution**: `ScreenshotViewV2` in `api/views/v2.py` now checks `viewlog.db` for currently playing asset:
  - If video is playing: extracts frame via `ffmpeg -ss <elapsed> -i <file> -frames:v 1` (scaled to 640px, quality 60 -> ~15KB)
  - If image/web: falls back to framebuffer capture as before
- **How it knows what's playing**: `_log_playback()` in `viewer/__init__.py` writes to `/data/.screenly/viewlog.db` on every asset start. Both server and viewer containers share this via `/data/.screenly` bind mount.
- **File**: `api/views/v2.py` — `ScreenshotViewV2._get_current_video()` + `_ffmpeg_frame()`

### Auto-Deploy via GHCR + Watchtower (2026-02-15)
- **CI/CD Pipeline**: Push to main → GitHub Actions builds Docker image → pushes to GHCR
  - Image: `ghcr.io/alex1981-tech/anthias-fleet-manager:latest` + `:VERSION` + `:sha`
  - Workflow: `.github/workflows/deploy.yml` — checkout, login GHCR, extract version from `changelog.ts`, build+push
  - Build args: `APP_VERSION` + `BUILD_DATE` injected into Dockerfile
- **Updater sidecar**: `docker:27-cli` container with docker.sock + `.:/project:ro`
  - Web triggers `docker compose pull && docker compose up -d` via exec in updater
  - Labeled services (Watchtower-compatible): web, celery-worker, celery-transcode, celery-beat
- **Backend API** (`fleet_manager/system_views.py`):
  - `GET /api/system/version/` — current APP_VERSION + BUILD_DATE from settings
  - `GET /api/system/update-check/` — queries GitHub releases API, cached 5 min in Redis, semver comparison
  - `POST /api/system/update/` — triggers `_trigger_compose_update()` in background thread via updater container exec (avoids response loss during container restart)
  - `GET/PATCH /api/system/settings/` — auto_update toggle stored in Redis cache
  - `GITHUB_REPO = 'Alex1981-tech/Anthias-fleet-manager'` in system_views.py
- **APP_VERSION fallback** (`fleet_manager/settings.py`): if `APP_VERSION` env is empty or `'dev'`, reads version from `static/src/changelog.ts` (regex parse)
- **Frontend**:
  - Settings page: "Updates" card — version badge, build date, check/update buttons, auto-update toggle
  - Navbar: `.fm-update-dot` green pulsing dot next to version badge when update available
  - API client: `system` object in `api.ts` with 5 methods
  - i18n: `updates.*` keys in all 5 locales
- **Push to FM repo**: FM repo (`Anthias-fleet-manager`) has different git history — use `/tmp/fm-push` clone + rsync workflow
  ```bash
  cd /tmp && rm -rf fm-push && git clone git@github.com:Alex1981-tech/Anthias-fleet-manager.git fm-push
  rsync -av --exclude='.git' --exclude='node_modules' --exclude='.env' --exclude='__pycache__' --exclude='static/dist' --delete /home/serv/Anthias/anthias-fleet-manager/ /tmp/fm-push/
  cd /tmp/fm-push && git add -A && git commit -m "..." && git push origin main
  ```

### Player Update via Fleet Manager (Phase 2, 2026-02-16)
- **Architecture**: FM UI → FM API → Player API → Watchtower HTTP API (on Pi)
  - FM also queries GHCR OCI registry for latest SHA (cached 5 min)
- **Player side**:
  - `POST /api/v2/update` — triggers Watchtower HTTP API (`http://watchtower:8080/v1/update`)
  - `WATCHTOWER_TOKEN` env on server service, `WATCHTOWER_HTTP_API_TOKEN` + `WATCHTOWER_HTTP_API_UPDATE` on watchtower
  - `WATCHTOWER_HTTP_API_PERIODIC_POLLS=true` — keeps periodic polling alongside HTTP API
  - Files: `api/views/v2.py` (UpdateViewV2), `api/urls/v2.py`
- **FM backend** (`players/views.py`):
  - `GET /api/players/{id}/update-check/` — gets player version via `/api/v2/info`, gets latest SHA from GHCR OCI registry (anonymous token + tags/list), compares
  - `POST /api/players/{id}/update/` — proxies to player's `/api/v2/update`
  - `_get_latest_player_version()` — OCI registry API (ghcr.io/token → ghcr.io/v2/.../tags/list), cached 5 min in Redis
  - `trigger_update()` in `AnthiasAPIClient` (`services.py`)
  - **DRF gotcha**: cannot name action `update` (conflicts with built-in PUT route) — use `trigger_update` with `url_path='update'`
- **FM frontend** (`player-detail.tsx`):
  - Version row: shows SHA + check update button (outline) or update button (warning) or checkmark (up to date)
  - API: `players.updateCheck(id)`, `players.triggerUpdate(id)` in `api.ts`
  - Type: `PlayerUpdateCheckResult` in `types.ts`
  - i18n: `players.checkUpdate/updateAvailable/upToDate/updatePlayer/updateConfirm/updateTriggered/updateFailed/checking/updating`
- **GHCR OCI registry API** (anonymous access):
  1. GET `https://ghcr.io/token?scope=repository:{owner}/{image}:pull` → bearer token
  2. GET `https://ghcr.io/v2/{owner}/{image}/tags/list` with bearer → tags array
  3. First SHA tag (not `latest-*`) = newest version

### Administration Features (v1.7.0, 2026-02-17)

#### RBAC / User Management
- **Roles**: viewer (read-only), editor (CRUD content/schedules), admin (full access including users/provisioning)
- **Implementation**: Django Groups + custom DRF permissions (`IsViewer`, `IsEditor`, `IsAdmin` in `fleet_manager/permissions.py`)
- **User API** (`fleet_manager/user_views.py`): `GET/POST /api/users/`, `PATCH/DELETE /api/users/{id}/`, `GET /api/users/me/`
- **Frontend**: `users-settings.tsx` — users table in Settings (admin-only), add/edit user modal with role select
- **Migration**: `0010_rbac_groups.py` — creates 3 groups, assigns existing admin user to admin group

#### Audit Log
- **Model** (`deploy/models.py`): `AuditLog` — UUID PK, timestamp, user FK, action, target_type, target_id, target_name, details (JSON), ip_address
- **Utility** (`deploy/audit.py`): `log_action(request, action, target_type, target_id, target_name, details)` — called from all write operations
- **Coverage** (v1.7.2): 49+ operations tracked — login/logout, player CRUD/reboot/shutdown/CEC, asset CRUD/deploy, schedule slot CRUD/items, media/folder CRUD, CCTV start/stop, settings, user management, bulk actions
- **API** (`deploy/audit_views.py`): `GET /api/audit/` — admin-only, paginated, filters: `?user=&action=&target_type=&from=&to=`
- **Frontend**: `audit-log.tsx` — table with filters, colored action badges, expandable details

#### Remote Terminal (Web SSH)
- **Architecture**: Browser → xterm.js → WebSocket → Django Channels consumer → Paramiko SSH → Pi
- **Backend**:
  - `fleet_manager/asgi.py` — ASGI app with `ProtocolTypeRouter` (HTTP + WebSocket)
  - `players/routing.py` — `ws/terminal/<player_id>/`
  - `players/consumers.py` — `TerminalConsumer(AsyncWebsocketConsumer)`: SSH via Paramiko, raw ANSI text output (NOT JSON), idle disconnect after 30 min
  - Dependencies: `channels[daphne]`, `channels_redis`
- **Frontend** (`player-terminal.tsx`):
  - xterm.js terminal with Catppuccin Mocha theme
  - Cheatsheet sidebar (FaBook toggle): 5 groups — Docker, System, Network, Anthias API, Config Files
  - Click-to-run commands (sends `cmd + '\n'` to WebSocket)
  - Commands use `cd ~/screenly && docker compose ...` (not hardcoded container names)
- **Nginx**: `location /ws/` block with `proxy_http_version 1.1`, `Upgrade`, `Connection "upgrade"`, 1800s timeouts
- **SSH credentials**: stored on Player model (`username`, `password`); auto-set to `pi`/`258456` on phone-home registration
- **Key fix (v1.7.1)**: all status messages use raw ANSI escape codes (`\x1b[33m` yellow, `\x1b[32m` green, `\x1b[31m` red), not JSON wrappers

#### Bulk Provisioning
- **Model** (`players/models.py`): `BulkProvisionTask` — UUID PK, status, scan_method, discovered/selected IPs, results JSON
- **Backend** (`players/bulk_provision.py`, `players/bulk_views.py`):
  - Network scan: ARP (`arp -a`), IP range (SSH port probe), manual entry
  - Pi detection: SSH with default creds, check `uname -m` = aarch64
  - Celery task: iterates selected IPs, calls existing `provision_player()` per Pi
- **Frontend** (`bulk-provision.tsx`): multi-step wizard — scan method → review IPs → progress → results

### Fleet Manager — Other Features
- **Player screenshot proxy** (`players/views.py`): proxies screenshot requests to player API with video frame support
- **API error translation** (`static/src/utils/translateError.ts`): maps backend error codes to i18n keys
- **Favicon/logo**: `static/img/favicon.svg`, `static/img/logo.svg`

## Technical Notes
- DRF ViewSets return paginated `{count, results}` — frontend must unwrap `.results`
- Migrations created in Docker must be copied to host: `docker compose cp web:/app/deploy/migrations/ deploy/migrations/`
- Build FM: `docker compose -f docker-compose.yml -f docker-compose.dev.yml build web && docker compose up -d` (in `/home/serv/Anthias/anthias-fleet-manager`)
- SASS files in `static/sass/` (NOT `static/src/sass/`)
- CSS prefix: `fm-*` for custom components
- i18n: `static/src/locales/{en,uk}.json`, keys follow `section.key` pattern
- Git repo root: `/home/serv/Anthias/` (contains both `anthias-fleet-manager/` and `Antias Play/`)
- Default slot gotcha: API may return `is_default: true` with `slot_type` != `'default'` — always check `is_default` flag first
- Daphne replaces gunicorn — handles HTTP + WebSocket, CMD in Dockerfile: `daphne -b 0.0.0.0 -p 8000 fleet_manager.asgi:application`
- Nginx bind mount must be WITHOUT `:ro` for auto-update to work
- nginx.conf requires `location /ws/` block for WebSocket terminal — auto-synced by `update-nginx-conf.py` on every web startup
- Pi SSH credentials: auto-set to `pi`/`258456` on phone-home registration; stored encrypted on Player model
- 86 updates ONLY via GitHub releases (GHCR → updater container), 92 is for local dev/test builds
- Docker-compose.yml on remote hosts is NOT auto-updated — only Docker images are

### Silent Boot (2026-02-13)
- **Script**: `bin/setup-silent-boot.sh` — idempotent, runs once on first deploy
- **What it does**: disables rainbow splash, kernel text, logo, cursor; redirects console to tty3; disables getty@tty1; installs `fbi` and creates `anthias-splash.service` that shows `standby.png` on `/dev/fb0` immediately on boot
- **Flag**: `/home/pi/.screenly/.silent-boot-done` — prevents re-running
- **Integration**: called from `deploy-to-pi.sh` (after sync) and `auto-deploy.sh` (on service start)
- **Requires reboot** after first run to take effect

## GitHub Repositories

### Fleet Manager
- **GitHub**: `Alex1981-tech/Anthias-fleet-manager` (public, MIT)
- **URL**: https://github.com/Alex1981-tech/Anthias-fleet-manager
- **Local**: `/home/serv/Anthias/anthias-fleet-manager`
- **README**: з описом, скріншотами (English locale), quick start
- **`.gitignore`**: виключає AUDIT.md, CLAUDE.md, PROVISION_PLAN.md
- **Git config**: user.name="Alex", user.email="alkuzv@gmail.com"

### Anthias Fork (upstream contributions)
- **GitHub**: `Alex1981-tech/Anthias` (fork of `Screenly/Anthias`)
- **URL**: https://github.com/Alex1981-tech/Anthias
- **Local**: `/home/serv/Anthias/Anthias-fork`
- **gh CLI**: authenticated as `Alex1981-tech`

### Contributions to Screenly/Anthias (2026-02-15)

**Pull Requests:**

| # | PR | Branch | Опис | Статус |
|---|-----|--------|------|--------|
| 1 | [#2667](https://github.com/Screenly/Anthias/pull/2667) | `fix/hdmi-audio-detection` | VLC HDMI audio auto-detection — `_detect_hdmi_audio_device()` checks `/sys/class/drm/`, `sysdefault:CARD=` | Очікує review |
| 2 | [#2668](https://github.com/Screenly/Anthias/pull/2668) | `feature/screenshot-endpoint` | `GET /api/v2/screenshot` — video frame via ffmpeg + framebuffer fallback + 5s cache | Очікує review |
| 3 | [#2669](https://github.com/Screenly/Anthias/pull/2669) | `feature/silent-boot-setup` | `bin/setup_silent_boot.sh` — idempotent, auto-detect Bookworm/older paths, fbi splash service | Очікує review |
| 4 | [#2670](https://github.com/Screenly/Anthias/pull/2670) | `feature/playback-viewlog` | viewlog.db tracking — `_log_playback()` in viewer, `_get_viewlog()` in API, replaces "Not yet implemented" | Очікує review |

**Issues:**

| # | Issue | Опис |
|---|-------|------|
| 1 | [#2671](https://github.com/Screenly/Anthias/issues/2671) | Feature proposal: Schedule slots engine (default/time/event types, priority, deadline timer) — чекаємо відповідь мейнтейнерів |

**TODO**: Перевірити відповіді мейнтейнерів на PR та Issue. Notifications приходять на GitHub та email (alkuzv@gmail.com). Перевірка: `gh notifications --repo Screenly/Anthias`

### Fleet Manager — History Page Filters (2026-02-15)
- `<input type="datetime-local">` замість `<input type="date">` — вибір дати + часу
- Фільтр по контенту: `<select>` dropdown з назвами ассетів з історії (НЕ текстовий пошук)
- Backend: `asset_names` list (distinct) в відповіді API, exact match фільтр
- Файли: `deploy-history.tsx`, `api.ts`, `players/views.py`, `types.ts`, `en.json`, `uk.json`

### CCTV Streams (2026-02-15)
- **Архітектура**: FM → Django API → ffmpeg (RTSP → mosaic/rotation → HLS + JPEG snapshot) → nginx serves files → CCTV player HTML page
- **Інтеграція**: CCTV додається через "+Додати" на Content page (вкладка "CCTV"), не окрема сторінка
- **Плеєр**: URL `http://FM:9000/cctv/<config_id>/` додається як web-asset на Pi player
- **Display modes**: mosaic (сітка камер на одному кадрі) | rotation (по одній камері, перемикання JS)
- **Credentials**: вбудовуються в RTSP URL (немає окремих полів username/password)

#### Backend
- **Models** (`deploy/models.py`):
  - `CctvConfig` (UUID PK, name, display_mode, rotation_interval, resolution, fps, is_active, last_requested_at, media_file FK)
  - `CctvCamera` (UUID PK, config FK, name, rtsp_url, sort_order)
  - `MediaFile.file_type` = `'cctv'` — CCTV з'являється як звичайний ассет на Content page
- **Migrations**: `0008_cctvconfig_cctvcamera.py`, `0009_cctv_content_integration.py`
- **API** (`deploy/cctv_views.py`):
  - CRUD `/api/cctv/` — create автоматично створює MediaFile(file_type='cctv')
  - Start/stop/status per config
  - **Public endpoint** (AllowAny): `POST /api/cctv/<id>/request-start/` — player calls before showing
- **ffmpeg service** (`deploy/cctv_service.py`):
  - `build_mosaic_command()` — N камер → scale → overlay на сітку → `split=2[hls][snap]` → dual output
  - `build_rotation_command()` — per-camera HLS streams, JS handles rotation
  - Output 1: HLS (`stream.m3u8` + `seg_*.ts`) — for desktop browsers
  - Output 2: JPEG snapshot (`snapshot.jpg`, `-update 1 -f image2`, refreshed every 2s) — for Pi player
  - PIDs stored in Redis cache, process groups killed on stop
- **Player view** (`fleet_manager/urls.py`): `cctv_player_view` — auto-starts stream on page open, updates `last_requested_at`
- **SSRF bypass**: `/cctv/` URLs exempt from `_is_safe_url()` check (private network is expected)

#### Stream Lifecycle
1. **FM auto-start**: `cctv_player_view` calls `start_stream()` when page opened
2. **Keepalive**: JS pings `POST /api/cctv/<id>/request-start/` every 60s while page is open
3. **Player fallback**: `_request_cctv_start()` in `viewer/__init__.py` — POST to FM before showing CCTV asset; if FM unavailable → skip asset
4. **Auto-stop**: Celery checks `last_requested_at` — stops stream after 5 min inactivity

#### Frontend
- **Content page** (`deploy-form.tsx`): "+Додати" modal has 3 tabs: File/URL/CCTV
  - CCTV form (`cctv-form-modal.tsx`): cameras list, display mode, resolution, fps (no username/password fields)
  - CCTV assets show camera icon + "CCTV" badge; edit opens CCTV form (both grid and list views)
  - Delete CCTV asset → cascades to CctvConfig + stops ffmpeg
- **API client** (`static/src/services/api.ts`): `cctv.list/get/create/update/delete/start/stop/status/requestStart`
- **Types** (`static/src/types.ts`): `CctvConfig`, `CctvCamera`, `MediaFile.cctv_config?`
- **i18n**: `cctv.*`, `content.tabCctv/addCctv/cctvBadge/filterCctv` keys in all 5 locale files

#### CCTV Player HTML (`templates/cctv_player.html`)
- **Strategy**: try HLS first (hls.js from CDN), fallback to JPEG snapshot auto-refresh
- **Keepalive**: `fetch(POST /api/cctv/<id>/request-start/)` every 60s
- **HLS**: loads hls.js dynamically, checks `Hls.isSupported()`, 8s timeout before fallback
- **Snapshot mode**: `<img>` tag + `setInterval(loadSnapshot, 2000)` with `?t=Date.now()` cache-busting
- **Why snapshot**: Pi4's Qt WebEngine doesn't support MSE/H.264 for HLS; VLC has dimension/deadlock issues with HLS over HTTP

#### Player CCTV Fallback (`viewer/__init__.py`)
- `_is_cctv_url(uri)`: checks if URL contains `/cctv/`
- `_request_cctv_start(uri)`: POST to FM's public endpoint, waits for snapshot (max 10s)
- In `asset_loop()`: before `view_webpage()`, if CCTV URL → request start → if fails → skip asset

#### Docker / nginx
- ffmpeg installed in web/celery Dockerfile (`apt-get install -y ffmpeg`)
- ffmpeg runs as subprocess from web container (NOT celery — direct subprocess.Popen)
- HLS files in `media_files` volume (`/app/media/cctv/<config_id>/`)
- nginx: `/media/cctv/` location with `no-cache`, CORS, MIME types (m3u8, ts, jpg)

#### Key Gotchas
- Qt WebEngine on Pi4 has NO MSE support → HLS via hls.js doesn't work → use JPEG snapshot fallback
- VLC on Pi4 can't play HLS over HTTP reliably (dimension errors, buffer deadlocks)
- ffmpeg process dies on container restart — `is_active` stays True but PIDs are stale; must manually restart stream via API
- Screenshot works with snapshot mode (browser renders `<img>`) but NOT with VLC (hardware overlay = black)

## TODO — Future Sessions

### Перевірити відповіді Screenly/Anthias
- PR #2667–#2670 та Issue #2671
- Якщо є review comments — відповісти / виправити
- Якщо Schedule slots Issue схвалений — зробити PR (можливо розбити на частини: models+engine, потім API)
- Команда: `gh pr status --repo Screenly/Anthias` або `gh notifications --repo Screenly/Anthias`

### IR Fallback Power Control (2026-02-18)
- **Problem**: After power loss, TV doesn't init HDMI-CEC bus on cold start — Pi can't wake TV via CEC
- **Solution**: DFR0095 IR transmitter on GPIO18 as CEC fallback
- **Architecture**: `IrController` detects `/dev/lirc*` TX device → `CecController.wake()` falls back to IR when CEC unavailable
- **Multi-protocol**: Samsung (samsung36), LG (nec), Sony (sony15), Panasonic (panasonic), Philips (rc6_mce) + custom protocol
- **Settings**: `ir_enabled`, `ir_protocol`, `ir_power_scancode` in `screenly.conf` (viewer section)
- **Player API**: `GET /api/v2/ir/status`, `POST /api/v2/ir/test`
- **FM Backend**: `GET /api/players/{id}/ir-status/`, `POST /api/players/{id}/ir-test/` (with audit log)
- **FM Frontend**: IR Fallback section in Settings modal — brand preset dropdown, protocol/scancode inputs, Test IR button
- **Hardware**: `bin/setup-ir-transmitter.sh` — adds `dtoverlay=gpio-ir-tx,gpio_pin=18`, installs v4l-utils, requires reboot
- **Docker**: `settings.py` + `ir_controller.py` bind-mounted to server & viewer; no `/dev/lirc0` device mount (viewer is privileged)
- **Files**: `viewer/ir_controller.py`, `viewer/cec_controller.py` (modified), `settings.py` (3 IR defaults), `api/views/v2.py` (IrStatusViewV2, IrTestViewV2), `api/urls/v2.py`, `api/serializers/v2.py`
- **FM files**: `players/services.py` (+2 methods), `players/views.py` (+2 actions), `types.ts` (IrStatus), `api.ts` (+2 methods), `player-detail.tsx` (IR section), `en.json`/`uk.json` (9 IR keys)

## Cleaned Up
- x86 player (192.168.88.226) — removed
- garlic-hub, garlic-player, My_garlic CMS — removed (2026-02-11)
