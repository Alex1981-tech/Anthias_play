

 Наступні кроки

  1. Дочекатися завершення GitHub Actions білда (~30-60 хв)
  2. Provision Pi5 через FM → перевірити що визначає pi5 і тягне правильні образи
  3. Перевірити phone-home → device_type встановлюється автоматично

  Plan записаний у /home/serv/Anthias/PI5-PLAN.md.




# Pi5 Player Support — План реалізації

## Статус: РЕАЛІЗОВАНО (2026-02-18)

## Що зроблено

### 1. GitHub Actions — побудова Pi5 образів
**Файл:** `Antias Play/.github/workflows/build.yml`

Додано 2 нових jobs (паралельно з Pi4):
- **`build-pi5`** — matrix job для server, celery, nginx, redis, websocket (arm64)
- **`build-viewer-pi5`** — окремий job для viewer (arm64 native, `Dockerfile.viewer-pi5`)
- **`release`** — оновлено `needs` та body з Pi5 образами

Теги: `latest-pi5-64`, `v$VERSION-pi5-64`, `$SHA-pi5-64`

GHCR матиме 12 образів (6 Pi4 + 6 Pi5).

### 2. Compose шаблон для Pi5
**Файл (новий):** `anthias-fleet-manager/provision/templates/docker-compose-player-pi5.yml`

Відмінності від Pi4:
- Всі образи: `latest-pi5-64`
- `DEVICE_TYPE=pi5`
- Немає `/dev/vchiq` (Pi5 не має)
- Немає `QT_QPA_EGLFS_FORCE888=1` (Pi4-специфічне)
- **`redis-init`** сервіс — фікс Balena дедлоку (set `host_agent_ready`, `ip_addresses_ready`, `ip_addresses` в Redis)
- Server `depends_on: redis-init: condition: service_completed_successfully`
- CEC devices: `/dev/cec0` + `/dev/cec1`

### 3. Player model — device_type поле
**Файл:** `anthias-fleet-manager/players/models.py`

```python
DEVICE_TYPE_CHOICES = [('pi4', 'Raspberry Pi 4'), ('pi5', 'Raspberry Pi 5'), ('unknown', 'Unknown')]
device_type = models.CharField(max_length=10, choices=DEVICE_TYPE_CHOICES, default='unknown', blank=True)
```

**Міграція:** `0012_player_device_type.py`

Серіалізатори оновлені — `device_type` в `PlayerSerializer` та `PlayerListSerializer` (read-only).

### 4. Provisioning — визначення Pi моделі
**Файл:** `anthias-fleet-manager/players/provision.py`

- Step 1: `cat /proc/device-tree/model` → визначає `pi4` або `pi5`
- Step 5: `_render_compose()` приймає `device_type` → вибирає правильний шаблон
- Step 7: `docker pull` з тегом `latest-{device_type}-64`
- Кінець: зберігає `device_type` в Player об'єкті

### 5. Player VLC для Pi5
**Файл:** `Antias Play/viewer/media_player.py`

Додано `'pi5'` до `MediaPlayerProxy.get_instance()` → VLC використовується і для Pi5.

### 6. FM Update-check для Pi5
**Файл:** `anthias-fleet-manager/players/views.py`

- `_get_latest_player_version(device_type='pi4')` — приймає device_type
- `update_check` — вибирає тег на основі `player.device_type`
- Кеш розділений: `player:latest_version:pi4` та `player:latest_version:pi5`

### 7. Phone-home auto-detect
**Файл:** `anthias-fleet-manager/players/views.py` (`register_player`)

При phone-home з info payload, FM автоматично визначає device_type з:
- `info.device_model` (e.g. "Raspberry Pi 5 Model B Rev 1.1")
- `info.device_type` env (e.g. "pi5")

## Репозиторії

| Repo | Commit | Що змінено |
|------|--------|-----------|
| `Alex1981-tech/Anthias_play` | `aa2ce07` | build.yml + Dockerfile.viewer-pi5 + media_player.py |
| `Alex1981-tech/Anthias-fleet-manager` | `eebe36e` | models + migration + provision + views + compose template |

## Верифікація

1. Push в Player repo → GitHub Actions збирає 6 Pi4 + 6 Pi5 образів
2. FM → Provision Pi5 → визначає `pi5` → завантажує `latest-pi5-64`
3. Pi5 стартує з redis-init → API → phone-home → device_type збережено
4. FM → Update check → правильний тег (`latest-pi5-64`)
5. Pi4 не зачіпається

## Очікування

- GitHub Actions білд Pi5 образів займе ~30-60 хв (перший раз, потім кеш)
- Provision Pi5 можна буде робити після появи образів на GHCR
- Існуючі Pi4 плеєри отримають `device_type='unknown'` → phone-home оновить на `pi4`
