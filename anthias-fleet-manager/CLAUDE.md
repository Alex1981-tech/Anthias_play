# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Anthias Fleet Manager is a Django + React web application for managing a fleet of [Anthias](https://github.com/Screenly/Anthias) digital signage players via their HTTP API (v2). It monitors player status, manages groups, deploys content (files and web pages), and executes remote commands across multiple players.

## Commands

```bash
# Frontend
npm install                              # Install JS dependencies
npm run build                            # Production webpack build → static/dist/
npm run dev                              # Watch mode with source maps
npm run lint                             # ESLint static/src

# Backend
pip install -r requirements.txt
python3 manage.py migrate                # Apply DB migrations
python3 manage.py runserver 0.0.0.0:9000 # Dev server

# Celery (requires Redis)
celery -A fleet_manager worker -l info   # Async task worker
celery -A fleet_manager beat -l info     # Periodic task scheduler

# Django admin
python3 manage.py createsuperuser        # Then access /admin/

# Docker (primary deployment method)
docker compose up -d --build             # Build & run all services
docker compose build web && docker compose up -d  # Rebuild web only
docker compose logs -f web               # View logs
docker compose down                      # Stop all
docker compose down -v                   # Stop + remove volumes (full reset)
```

## Architecture

### Backend (Django 4.2 + DRF)

Single Django project `fleet_manager/` with two apps:

- **`players/`** — Player, Group, PlayerSnapshot models (all UUID PKs except PlayerSnapshot). `AnthiasAPIClient` in `services.py` wraps HTTP calls to each player's `/api/v2/*` endpoints. ViewSet proxies player actions (info, assets, reboot, shutdown, backup). Celery tasks poll players periodically and save snapshots.
- **`deploy/`** — MediaFile and DeployTask models. MediaFile supports both uploaded files (`FileField`) and external web URLs (`source_url`). DeployTask has M2M to Players; creating a task auto-triggers `execute_deploy` Celery task that iterates players and tracks per-player progress in a JSONField.

Django serves a single `templates/index.html` at `/` (catch-all for React Router). All API endpoints live under `/api/`. Auth endpoints at `/api/auth/{login,logout,status}/`.

### Frontend (React 19 + TypeScript)

SPA in `static/src/` using:
- **Redux Toolkit** — slices: `playersSlice`, `groupsSlice`, `deploySlice`
- **React Router v7** — client-side routing
- **i18next** — 5 languages: EN, UK, FR, DE, PL (locale files in `static/src/locales/`)
- **Bootstrap 5.3** — with SASS customization, native dark mode via `data-bs-theme`
- **SweetAlert2** — for dialogs/notifications
- **react-icons** — icon library (Fa* icons)

Webpack bundles to `static/dist/js/fleet-manager.js` + `static/dist/css/fleet-manager.css`.

### Key Frontend Components

```
static/src/
├── index.tsx              # App entry point
├── i18n.ts                # i18next configuration
├── types.ts               # TypeScript interfaces (Player, Group, MediaFile, etc.)
├── services/api.ts        # API client with CSRF from cookies, XHR upload
├── store/                 # Redux slices with async thunks
├── components/
│   ├── layout/            # Sidebar, AppLayout
│   ├── dashboard/         # Dashboard with stat cards + player grid
│   ├── players/           # Player list, detail, form
│   ├── groups/            # Group management
│   ├── deploy/            # Content page: file library + deploy form
│   └── settings/          # Settings (poll interval, language, theme)
└── locales/               # en.json, uk.json, fr.json, de.json, pl.json
```

## Key Technical Details

- **Player passwords** encrypted at-rest using Fernet cipher derived from `SECRET_KEY` (SHA-256 hash)
- **CSRF**: Frontend reads `csrftoken` cookie and sends as `X-CSRFToken` header
- **File upload**: Uses XHR (not fetch) for progress tracking; supports up to 500MB (`DATA_UPLOAD_MAX_MEMORY_SIZE`)
- **Content types**: MediaFile auto-detects type by extension — `image`, `video`, `web`, `other`
- **Web thumbnails**: Backend extracts og:image/twitter:image from URLs; falls back to Google favicon service
- **Duplicate detection**: Serializer validates `name__iexact` uniqueness on MediaFile
- **Deploy flow**: POST `/api/deploy/` → `perform_create` dispatches Celery task → progress saved per-player
- **Polling**: `poll_all_players()` fans out `poll_player.delay()` per player; updates `is_online`, `last_seen`, `last_status`, saves PlayerSnapshot
- **i18n sync**: Frontend cookie `django_language` aligns with Django's `LocaleMiddleware`
- **Dark theme**: Bootstrap 5.3 `data-bs-theme="dark"` + custom SASS overrides in `_styles.scss`; inline script in `index.html` prevents flash of wrong theme
- **DB flexibility**: If `DB_ENGINE` env starts with `postgresql` → PostgreSQL, else SQLite

## Path Aliases (TypeScript + Webpack)

Defined in `tsconfig.json`, resolved by `tsconfig-paths-webpack-plugin`:

```
@/components/*  → static/src/components/*
@/store/*       → static/src/store/*
@/services/*    → static/src/services/*
@/hooks/*       → static/src/hooks/*
@/sass/*        → static/sass/*
@/types         → static/src/types.ts
@/locales/*     → static/src/locales/*
@/i18n          → static/src/i18n.ts
```

**Important**: SASS files live in `static/sass/` (NOT `static/src/sass/`).

## Docker

Multi-stage Dockerfile: Node 22 (frontend build) → Python 3.12 (runtime with gunicorn).

Services in `docker-compose.yml`:
- `web` — Django + gunicorn on port 8000 (mapped to `WEB_PORT` default 9000)
- `celery-worker` — Celery worker (4 concurrency)
- `celery-beat` — Celery beat with `DatabaseScheduler` (django_celery_beat)
- `db` — PostgreSQL 16 Alpine
- `redis` — Redis 7 Alpine

Volumes: `postgres_data`, `static_files`, `deploy_files`, `media_files`

`docker-entrypoint.sh` waits for DB, runs migrate (web only), collectstatic.

**Auto-deploy**: GitHub Actions (`.github/workflows/deploy.yml`) — on push to `main`, SSH to server → `git pull` → `docker compose build --no-cache` → `docker compose up -d`. Also `watch-deploy.sh` with inotifywait for local file-change auto-rebuild.

**Migrations note**: Migrations created inside the container must be copied to host: `docker compose cp web:/app/deploy/migrations/ deploy/migrations/`

## Environment Variables

```
DJANGO_SECRET_KEY          # Required in production
DJANGO_DEBUG               # Default: True (set False in Docker)
ALLOWED_HOSTS              # Default: * (comma-separated)
CSRF_TRUSTED_ORIGINS       # Comma-separated, e.g. http://100.73.208.118:9000

DB_ENGINE                  # django.db.backends.postgresql (auto in Docker)
DB_NAME, DB_USER, DB_PASSWORD, DB_HOST, DB_PORT

CELERY_BROKER_URL          # Default: redis://localhost:6379/0
CELERY_RESULT_BACKEND      # Default: redis://localhost:6379/0

PLAYER_POLL_INTERVAL       # Default: 60 (seconds)
PLAYER_REQUEST_TIMEOUT     # Default: 10 (seconds)
WEB_PORT                   # Default: 9000 (Docker host port)
DB_PASSWORD                # Default: fleet_manager_secret (Docker)
```

## API Endpoints

```
# Auth
POST /api/auth/login/          # { username, password }
POST /api/auth/logout/
GET  /api/auth/status/

# Players
GET/POST    /api/players/
GET/PUT/DEL /api/players/{id}/
POST        /api/players/{id}/test/
POST        /api/players/{id}/reboot/
POST        /api/players/{id}/shutdown/
GET         /api/players/{id}/info/
GET         /api/players/{id}/assets/
GET         /api/players/{id}/backup/
POST        /api/players/bulk-action/

# Groups
GET/POST    /api/groups/
GET/PUT/DEL /api/groups/{id}/

# Media Files (Content Library)
GET/POST    /api/media/          # POST: multipart file upload or JSON with source_url
GET/PATCH/DEL /api/media/{id}/   # PATCH: rename (name field)

# Deploy Tasks
GET/POST    /api/deploy/
GET         /api/deploy/{id}/
```

## Common Patterns

- All models use UUID primary keys (except PlayerSnapshot which uses BigAutoField)
- Frontend uses SweetAlert2 for all user-facing dialogs (success, error, confirm)
- Translation keys follow `section.key` pattern (e.g., `content.fileUploaded`)
- SASS entry point: `static/sass/styles.scss` imports `_variables.scss` and `_styles.scss`
- Dark mode overrides in `[data-bs-theme="dark"]` block at end of `_styles.scss`
- CSS class naming: `fm-*` prefix for custom components (fm-card, fm-btn-primary, fm-table, etc.)
