# Anthias Fleet Manager — Audit & Fixes (2026-02-12)

## Audit: Performance & Reliability Issues

### Critical

1. **Playback tracking could mark player offline** — `_track_playback()` was called inside the main `try` block in `poll_player()`. Any DB error (e.g., duplicate insert) would trigger `except Exception` setting `is_online=False`, even though `get_info()` succeeded.
   - Files: `players/tasks.py:30, :51, :64, :70`

2. **Duplicate/500 risk on player registration** — `Player.url` had no unique constraint; `register_player()` used `get(url=...)` catching only `DoesNotExist`. Duplicate URLs would cause `MultipleObjectsReturned`.
   - Files: `players/models.py:33`, `players/views.py:583`

3. **No retry/backoff** — `max_retries=0` on all tasks, no HTTP-level retry on 5xx/429. Transient network issues caused immediate failures.
   - Files: `players/tasks.py:9`, `deploy/tasks.py:121`, `players/services.py:55`

4. **Fan-out polling without dedup** — `poll_all_players()` dispatched per-player tasks with no guard against overlapping cycles. Under load, queue could be overwhelmed.
   - Files: `players/tasks.py:109, :121`

### Performance

5. **No DRF pagination** — All list endpoints returned full result sets. `/api/media/` with many files would cause memory pressure.
   - Files: `fleet_manager/settings.py:132`, `deploy/views.py:42`, `players/views.py:37`

6. **PlaybackLog: N INSERT per poll cycle** — Individual `create()` calls without dedup. No unique constraint.
   - Files: `players/tasks.py:85`, `players/models.py:122`

7. **Deploy progress: write amplification** — `execute_deploy` saved full JSON progress after each player.
   - Files: `deploy/tasks.py:300, :329`

8. **`fetch_og_image()` sync in request thread** — Up to 5s network delay when adding URL content.
   - Files: `deploy/views.py:14, :65`

9. **No connection pooling** — `AnthiasAPIClient` created new TCP connections on every request (no `requests.Session`).
   - Files: `players/services.py:55`

### Frontend/Operational

10. **Blob URL leak** — Screenshot blob URLs were not revoked on component unmount.
    - Files: `static/src/components/players/player-detail.tsx:239, :311`

11. **Gunicorn serving large media files** — No nginx reverse proxy. Sync workers blocked and crashed (SIGKILL/OOM) on 200MB+ videos.
    - Root cause of the reported slowness.

---

## Implemented Fixes

### Fix 1: Playback Tracking Isolation
**File:** `players/tasks.py`
- Moved `_track_playback()` call outside the main `try/except PlayerConnectionError` block
- Wrapped it in a separate `try/except Exception` that only logs the error without affecting `is_online`
- Replaced N individual `PlaybackLog.objects.create()` with `bulk_create(ignore_conflicts=True)`

### Fix 2: Player.url Unique + register_player
**Files:** `players/models.py`, `players/views.py`, migration `0006_url_unique_playback_dedup`
- Added `unique=True` to `Player.url` field
- Added `UniqueConstraint(fields=['player', 'asset_id', 'timestamp', 'event'])` on `PlaybackLog`
- Rewrote `register_player()` to use `update_or_create()` with `create_defaults` (preserves existing names on heartbeat)

### Fix 3: Retry/Backoff + Connection Pooling
**File:** `players/services.py`
- Replaced bare `requests.request()` with a module-level `requests.Session` using `HTTPAdapter` with `Retry(total=3, backoff_factor=0.5, status_forcelist=[429,500,502,503,504])`
- Pool: `pool_connections=10, pool_maxsize=10` for TCP connection reuse

### Fix 4: DRF Pagination
**Files:** `fleet_manager/settings.py`, `players/views.py`, `static/src/services/api.ts`
- Added global `PageNumberPagination` with `PAGE_SIZE=100`
- Disabled on `PlayerViewSet` and `GroupViewSet` (`pagination_class = None`) — small collections
- Updated `media.list()` and `deploy.list()` in frontend to unwrap `results` from paginated response

### Fix 5: Separate Celery Queues
**Files:** `fleet_manager/settings.py`, `deploy/tasks.py`, `docker-compose.yml`
- `CELERY_TASK_ROUTES`: `transcode_video` and `generate_image_thumbnail` → `transcode` queue
- New `celery-transcode` service (concurrency=1) handles CPU-heavy ffmpeg tasks
- Existing `celery-worker` (concurrency=4) handles I/O-bound poll/deploy tasks
- ffmpeg can no longer block polling or deployments

### Fix 6: Blob URL Leak + Async fetch_og_image
**Files:** `static/src/components/players/player-detail.tsx`, `deploy/views.py`, `deploy/tasks.py`
- Added `URL.revokeObjectURL()` cleanup in `useEffect` return for screenshot blob URLs
- Moved `fetch_og_image()` from synchronous call in `MediaFileViewSet.perform_create()` to async Celery task `fetch_og_image_task` — API response is now instant for URL content

### Fix 7: Nginx Reverse Proxy (done earlier)
**Files:** `nginx.conf`, `docker-compose.yml`
- Added nginx to serve `/static/` and `/media/` directly with `sendfile`
- Gunicorn only handles API/page requests — no more worker crashes on large video files
- 203MB video now served in 0.3s (previously crashed workers)

### Fix 8: Redis & Docker Cleanup (done earlier)
- Cleared ~2000 stale `celery-task-meta-*` keys from Redis
- Added `CELERY_RESULT_EXPIRES = 3600` to auto-expire task results
- Added Django Redis cache backend for distributed locking
- Cleaned Docker images/build cache: freed ~10GB disk (86% → 68%)

### Fix 9: Poll Deduplication
**File:** `players/tasks.py`
- `poll_all_players()` now acquires a Redis lock (120s TTL) via `cache.add()`
- Overlapping poll cycles are skipped with a log message

### Fix 10: Deploy Progress Write Amplification
**File:** `deploy/tasks.py`
- `execute_deploy` now saves progress every 5 players instead of after each one
- Final save after the loop flushes remaining progress
- Reduces DB write operations by up to 5x for large deployments

### Fix 11: Tests
**Files:** `players/tests.py`, `deploy/tests.py`
- 28 tests covering models, API endpoints, services, tasks, and critical fixes
- Key regression tests:
  - `test_playback_error_does_not_affect_online_status` — ensures Fix 1 works
  - `test_url_unique_constraint` — ensures Fix 2 works
  - `test_list_players_returns_array` / `test_list_media_returns_paginated` — ensures Fix 4 works
  - `test_register_player_updates_existing` — ensures heartbeat doesn't overwrite player names
  - `test_create_url_media_dispatches_og_task` — ensures og:image fetch is async

---

## Architecture After Fixes

```
                    ┌─────────┐
  Port 9000 ──────►│  nginx   │──► /static/, /media/ (sendfile)
                    └────┬────┘
                         │ proxy
                    ┌────▼────┐
                    │ gunicorn │ (3 workers, API only)
                    └────┬────┘
                         │
              ┌──────────┼──────────┐
              │          │          │
         ┌────▼───┐ ┌───▼───┐ ┌───▼────┐
         │ Redis  │ │ PgSQL │ │ Celery │
         │ cache  │ │  DB   │ │  beat  │
         └────────┘ └───────┘ └───┬────┘
                                  │
                    ┌─────────────┼─────────────┐
                    │                           │
              ┌─────▼──────┐             ┌──────▼───────┐
              │   worker   │             │  transcode   │
              │ (4 conc.)  │             │  (1 conc.)   │
              │ poll/deploy│             │ ffmpeg/thumb  │
              └────────────┘             └──────────────┘
```
