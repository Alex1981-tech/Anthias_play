# Anthias Fleet Manager — Home Assistant Integration

> Repo: `Alex1981-tech/anthias-fleet-manager-ha`
> Local: `/home/serv/Anthias/anthias-fleet-manager-ha/`
> Current version: **1.2.0**

---

## Version History

| Version | Date | Changes |
|---------|------|---------|
| 1.0.0 | 2026-02-16 | Initial: player sensors (CPU, memory, disk, uptime, IP, MAC), binary sensors (online), CEC switch, playback buttons, screenshot camera |
| 1.1.0 | 2026-02-16 | Content management services (9), schedule sensors, action buttons (reboot, shutdown, next/prev) |
| 1.2.0 | 2026-02-17 | Asset/library sensors, update services (11 total), data refresh after all mutations |

---

## v1.2.0 — Session Log (2026-02-17)

### Problem
Users couldn't see assets, slot details, or FM library from HA. All services required raw UUIDs with no way to discover them. No data refresh after mutations (wait 30s+).

### Changes (8 files)

1. **coordinator.py**
   - `"assets": []` in player entry dict
   - `async_get_assets(pid)` for online players
   - `_media_files_data` attribute, refreshed via cached `async_get_media_files()` every cycle

2. **sensor.py**
   - **Asset Count** sensor (per player): state=count, attrs=`assets[]` {id, name, mimetype, is_enabled, duration}
   - **Content Library** sensor (per FM hub): state=file count, attrs=`files[]` {id, name, file_type}
   - **Active Schedule Slot** rewritten: `slots[]` with {id, name, type, is_default, start_time, end_time, items[{item_id, asset_id, asset_name}]}

3. **services.py**
   - `update_schedule_slot` (player_id, slot_id, name?, start_time?, end_time?, days_of_week?)
   - `update_asset` (player_id, asset_id, name?, duration?, is_enabled?)
   - `await coordinator.async_request_refresh()` added to ALL 11 handlers

4. **services.yaml** — 2 new service definitions
5. **strings.json** — EN translations
6. **translations/en.json** — EN translations
7. **translations/uk.json** — UK translations
8. **manifest.json** — 1.1.0 → 1.2.0

### Release
- Commit: `04a4650` on `main`
- Release: https://github.com/Alex1981-tech/anthias-fleet-manager-ha/releases/tag/v1.2.0
- Deployed to HA, verified: Asset Count = 32, FM hub device appeared

### Result

| What | Before | After |
|------|--------|-------|
| See assets on player | No | Asset Count sensor + full list in attrs |
| See slot items | Only names | Structured slots with items |
| See FM library | No | Content Library sensor |
| Update slot | No | `update_schedule_slot` service |
| Update asset | Toggle only | `update_asset` (name, duration, enabled) |
| Data refresh | Wait 30s | Immediate after every service call |

**Totals:** 16 entities per player + 1 per FM hub, 11 services

---

## TODO — Next Session

### Dashboard Cards (user requested visual presentation)
User wants Markdown/template cards on HA dashboard instead of digging into Developer Tools → States.

**NOTE:** Entity IDs need to be verified on user's HA instance (Developer Tools → States).

Ready-to-paste YAML cards:

#### Asset Table
```yaml
type: markdown
title: "Ассети Pi 1"
content: >
  | # | Назва | Тип | Тривалість | Стан |
  |---|-------|-----|-----------|------|
  {% for a in state_attr('sensor.pi_1_pi_1_asset_count', 'assets') -%}
  | {{ loop.index }} | {{ a.name[:30] }} | {{ a.mimetype }} | {{ a.duration }}с | {{ '✅' if a.is_enabled else '❌' }} |
  {% endfor %}
  **Всього: {{ states('sensor.pi_1_pi_1_asset_count') }}**
```

#### Schedule
```yaml
type: markdown
title: "Розклад Pi 1"
content: >
  {% for s in state_attr('sensor.pi_1_pi_1_active_schedule_slot', 'slots') -%}
  **{{ s.name }}** ({{ s.type }}{{ ', default' if s.is_default else '' }})
  {% if s.start_time %}⏰ {{ s.start_time }} — {{ s.end_time }}{% endif %}
  {% if s.items | length > 0 %}
  {% for item in s.items %}  - {{ item.asset_name }}
  {% endfor %}{% else %}  _немає контенту_
  {% endif %}
  {% endfor %}
  **Активний:** {{ states('sensor.pi_1_pi_1_active_schedule_slot') }}
```

#### FM Library
```yaml
type: markdown
title: "Бібліотека FM"
content: >
  | Назва | Тип |
  |-------|-----|
  {% for f in state_attr('sensor.anthias_fleet_manager_content_library', 'files') -%}
  | {{ f.name[:40] }} | {{ f.file_type }} |
  {% endfor %}
  **Всього: {{ states('sensor.anthias_fleet_manager_content_library') }}**
```

### Possible v1.3.0
- [ ] Action buttons on dashboard (toggle asset, reboot, etc.) via tap_action → call-service
- [ ] Template sensors for "currently playing" with artwork
- [ ] Automation blueprints (schedule by time of day, alert on offline)
- [ ] HACS default repository submission

---

## Architecture

### File Structure
```
custom_components/anthias_fleet_manager/
├── __init__.py          # Entry point, forward platforms
├── manifest.json        # HACS metadata, version
├── const.py             # DOMAIN, PLATFORMS, defaults
├── config_flow.py       # UI: FM URL + credentials → token
├── coordinator.py       # DataUpdateCoordinator (polls FM API)
├── api.py               # Async aiohttp REST client (all FM endpoints)
├── sensor.py            # Metrics + schedule + asset count + content library
├── binary_sensor.py     # Online/offline per player
├── switch.py            # CEC TV on/off per player
├── button.py            # Reboot, shutdown, next/prev
├── camera.py            # Screenshot
├── services.py          # 11 service handlers
├── services.yaml        # Service UI definitions
├── strings.json         # Base strings (EN)
└── translations/
    ├── en.json
    └── uk.json
```

### Entities per player (16)
- Sensors: cpu_temp, cpu_usage, memory_usage, disk_free, uptime, ip_address, mac_address, active_schedule_slot, schedule_slot_count, asset_count
- Binary sensors: online
- Switch: display (CEC)
- Buttons: reboot, shutdown, next_track, previous_track
- Camera: screenshot

### Entities per FM hub (1)
- Sensor: content_library

### Services (11)
deploy_content, create_asset, delete_asset, toggle_asset, update_asset, create_schedule_slot, delete_schedule_slot, update_schedule_slot, add_slot_item, remove_slot_item, trigger_update

### FM Prerequisites
- Token Auth: `rest_framework.authtoken` + `POST /api/auth/token/`
- All player APIs proxied through FM (assets, schedule, CEC, playback, screenshot)
