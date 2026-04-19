# PLAN: Schedule Slots (Розклад за часом доби)

> Anthias Player + Fleet Manager
> Дата: 2026-02-12
> Підхід: педантичний, без скорочень

---

## Концепція

Додати на **плеєр** можливість створювати часові слоти (розклад), в яких
групуються існуючі assets. Плеєр повністю автономний — розклад живе в його БД,
viewer читає його напряму. Fleet Manager — лише зручний UI-проксі.

```
Слот "Ранок"   09:00–12:00  Пн–Пт   → [image1.jpg, video1.mp4, promo.jpg]
Слот "День"    12:00–19:00  Пн–Нд   → [video1.mp4, webpage.url]
Слот "Вечір"   19:00–23:00  Пт–Сб   → [party.mp4]
За замовчув.   (решта часу)          → [logo.jpg]
```

Один asset може бути в кількох слотах. Якщо слотів немає — поточна поведінка
(legacy mode: asset.is_active() по start_date/end_date).

---

## Архітектура: де що живе

```
┌─────────────────────────────────────────────────────────────┐
│                     ANTHIAS PLAYER                           │
│                                                             │
│  SQLite DB                                                  │
│  ├─ assets (існуюча таблиця — без змін)                     │
│  ├─ schedule_slots (НОВА)                                   │
│  └─ schedule_slot_items (НОВА)                              │
│                                                             │
│  Django API (v2)                                            │
│  ├─ /api/v2/assets/... (існуючі — без змін)                 │
│  └─ /api/v2/schedule/... (НОВІ ендпоінти)                   │
│                                                             │
│  Viewer (scheduling.py)                                     │
│  └─ generate_asset_list() — МОДИФІКАЦІЯ:                    │
│     якщо є слоти → визначити активний слот → його assets    │
│     якщо слотів нема → legacy поведінка                     │
│                                                             │
│  React UI (static/src/)                                     │
│  └─ Нова вкладка "Schedule" поруч з assets                  │
│                                                             │
└─────────────────────────────────────────────────────────────┘
          ▲ API проксі
          │
┌─────────────────────────────────────────────────────────────┐
│                    FLEET MANAGER                             │
│                                                             │
│  players/views.py                                           │
│  └─ Proxy-ендпоінти до /api/v2/schedule/*                   │
│                                                             │
│  React UI (player-detail.tsx)                               │
│  └─ Секція "Розклад" з управлінням слотами                  │
│                                                             │
└─────────────────────────────────────────────────────────────┘
```

---

## Фаза 1: Player — Моделі та міграції

### Файли

- `anthias_app/models.py` — додати 2 моделі
- `anthias_app/migrations/0003_schedule_slots.py` — нова міграція

### Модель `ScheduleSlot`

```python
class ScheduleSlot(models.Model):
    slot_id = models.TextField(
        primary_key=True,
        default=generate_asset_id,  # uuid4().hex — вже є helper
        editable=False,
    )
    name = models.TextField(default='')
    time_from = models.TimeField()          # e.g. 09:00
    time_to = models.TimeField()            # e.g. 12:00
    days_of_week = models.TextField(        # JSON: [1,2,3,4,5] = Пн–Пт
        default='[1,2,3,4,5,6,7]',         # isoweekday: 1=Mon, 7=Sun
    )
    is_default = models.BooleanField(       # "поза розкладом"
        default=False,
    )
    sort_order = models.IntegerField(default=0)

    class Meta:
        db_table = 'schedule_slots'
        ordering = ['sort_order', 'time_from']
```

**Правила:**
- `is_default=True` — спеціальний слот, `time_from` / `time_to` / `days_of_week` ігноруються.
  Грає коли жоден інший слот не активний.
- Максимум один `is_default=True` слот (валідація в API).
- `time_from > time_to` = нічний слот (22:00→06:00). Активний коли
  `now >= time_from OR now < time_to`. День тижня — по дню старту.
- Слоти НЕ ПОВИННІ перетинатися (валідація в API).

**Метод `is_currently_active(self)`:**

```python
import json
from django.utils import timezone

def is_currently_active(self):
    """Чи зараз цей слот активний?"""
    if self.is_default:
        return False  # default перевіряється окремо (коли нічого іншого)

    now = timezone.localtime()
    current_time = now.time()
    current_weekday = now.isoweekday()  # 1=Mon, 7=Sun

    days = json.loads(self.days_of_week)

    if self.time_from < self.time_to:
        # Звичайний слот (09:00–12:00)
        return current_weekday in days and self.time_from <= current_time < self.time_to
    else:
        # Нічний слот (22:00–06:00)
        if current_time >= self.time_from:
            # Вечірня частина (22:00–23:59) — день тижня = поточний
            return current_weekday in days
        elif current_time < self.time_to:
            # Ранкова частина (00:00–06:00) — день тижня = вчорашній
            yesterday = current_weekday - 1 if current_weekday > 1 else 7
            return yesterday in days
        return False
```

### Модель `ScheduleSlotItem`

```python
class ScheduleSlotItem(models.Model):
    item_id = models.TextField(
        primary_key=True,
        default=generate_asset_id,
        editable=False,
    )
    slot = models.ForeignKey(
        ScheduleSlot,
        on_delete=models.CASCADE,
        related_name='items',
    )
    asset = models.ForeignKey(
        Asset,
        on_delete=models.CASCADE,
        related_name='slot_items',
    )
    sort_order = models.IntegerField(default=0)
    duration_override = models.BigIntegerField(
        blank=True, null=True,  # null = використовувати asset.duration
    )

    class Meta:
        db_table = 'schedule_slot_items'
        ordering = ['sort_order']
        unique_together = [['slot', 'asset']]  # один asset один раз у слоті
```

**`unique_together`**: один і той самий asset може бути в РІЗНИХ слотах,
але не двічі в ОДНОМУ слоті.

### Міграція

```
python manage.py makemigrations anthias_app --name schedule_slots
python manage.py migrate
```

Зворотна сумісність: порожні таблиці = legacy mode (нічого не ламається).

---

## Фаза 2: Player — API ендпоінти

### Файли

- `api/serializers/v2.py` — додати серіалізатори
- `api/views/v2.py` — додати views
- `api/urls/v2.py` — додати маршрути

### Ендпоінти

```
GET    /api/v2/schedule/slots/                     — список слотів
POST   /api/v2/schedule/slots/                     — створити слот
GET    /api/v2/schedule/slots/<slot_id>/            — деталі слота
PUT    /api/v2/schedule/slots/<slot_id>/            — оновити слот
DELETE /api/v2/schedule/slots/<slot_id>/            — видалити слот

GET    /api/v2/schedule/slots/<slot_id>/items/      — assets в слоті
POST   /api/v2/schedule/slots/<slot_id>/items/      — додати asset до слота
PUT    /api/v2/schedule/slots/<slot_id>/items/<id>/  — оновити item (sort, duration)
DELETE /api/v2/schedule/slots/<slot_id>/items/<id>/  — прибрати asset зі слота

POST   /api/v2/schedule/slots/<slot_id>/items/order/ — змінити порядок items

GET    /api/v2/schedule/status/                     — поточний стан розкладу
```

### Серіалізатори

```python
class ScheduleSlotSerializer(serializers.ModelSerializer):
    items = serializers.SerializerMethodField()
    is_currently_active = serializers.SerializerMethodField()

    class Meta:
        model = ScheduleSlot
        fields = [
            'slot_id', 'name', 'time_from', 'time_to',
            'days_of_week', 'is_default', 'sort_order',
            'items', 'is_currently_active',
        ]
        read_only_fields = ['slot_id', 'items', 'is_currently_active']

    def get_items(self, obj):
        return ScheduleSlotItemSerializer(obj.items.all(), many=True).data

    def get_is_currently_active(self, obj):
        return obj.is_currently_active()


class ScheduleSlotItemSerializer(serializers.ModelSerializer):
    asset_name = serializers.CharField(source='asset.name', read_only=True)
    asset_uri = serializers.CharField(source='asset.uri', read_only=True)
    asset_mimetype = serializers.CharField(source='asset.mimetype', read_only=True)
    asset_duration = serializers.IntegerField(source='asset.duration', read_only=True)
    effective_duration = serializers.SerializerMethodField()

    class Meta:
        model = ScheduleSlotItem
        fields = [
            'item_id', 'slot', 'asset_id', 'sort_order',
            'duration_override', 'asset_name', 'asset_uri',
            'asset_mimetype', 'asset_duration', 'effective_duration',
        ]
        read_only_fields = ['item_id', 'effective_duration']

    def get_effective_duration(self, obj):
        return obj.duration_override if obj.duration_override is not None else obj.asset.duration
```

### Валідації

**Створення/оновлення слота:**

1. `is_default=True`: перевірити що інший default не існує.
2. `time_from == time_to`: заборонити (пустий слот).
3. Перетин з існуючими слотами: для кожного дня тижня нового слота перевірити
   що часовий інтервал не перетинається з жодним іншим слотом на цей день.
   Алгоритм перетину з урахуванням нічних слотів:

```python
def _time_ranges_overlap(slot_a, slot_b):
    """Чи перетинаються два часових інтервали?
    Кожен представлений як (time_from, time_to).
    time_from > time_to означає нічний перехід.
    """
    def expand(tf, tt):
        """Перетворити в список (start_minutes, end_minutes) інтервалів за добу."""
        sf = tf.hour * 60 + tf.minute
        st = tt.hour * 60 + tt.minute
        if sf < st:
            return [(sf, st)]
        else:
            # Нічний: 22:00–06:00 → [(22*60, 24*60), (0, 6*60)]
            return [(sf, 24 * 60), (0, st)]

    for a_start, a_end in expand(slot_a[0], slot_a[1]):
        for b_start, b_end in expand(slot_b[0], slot_b[1]):
            if a_start < b_end and b_start < a_end:
                return True
    return False
```

4. Перевірити перетин тільки для днів, де обидва слоти активні
   (перетин `days_of_week`).

**Додавання item до слота:**

1. `asset_id` повинен існувати.
2. `unique_together(slot, asset)` — дублі заборонені.

### Ендпоінт `/api/v2/schedule/status/`

Повертає:
```json
{
  "schedule_enabled": true,
  "current_slot": {
    "slot_id": "abc123",
    "name": "Ранок",
    "time_from": "09:00",
    "time_to": "12:00"
  },
  "next_change_at": "2026-02-12T12:00:00",
  "total_slots": 3,
  "using_default": false
}
```

`schedule_enabled` = `ScheduleSlot.objects.exists()`

---

## Фаза 3: Player — Viewer (schedule-aware playback)

### Файли

- `viewer/scheduling.py` — модифікація `generate_asset_list()`

### Логіка

Це **ключова зміна**. Viewer перевіряє наявність слотів у БД.
Якщо слоти є — використовує schedule mode. Якщо ні — legacy.

```python
# viewer/scheduling.py

from anthias_app.models import Asset, ScheduleSlot, ScheduleSlotItem

def generate_asset_list():
    """Побудувати плейлист для viewer."""

    slots = list(ScheduleSlot.objects.all())

    if not slots:
        # ── LEGACY MODE (поточна поведінка, без змін) ──
        assets = Asset.objects.all()
        deadlines = [...]  # існуючий код
        playlist = [...]   # існуючий код
        return playlist, deadline

    # ── SCHEDULE MODE ──

    # 1. Знайти активний слот
    active_slot = None
    default_slot = None

    for slot in slots:
        if slot.is_default:
            default_slot = slot
        elif slot.is_currently_active():
            active_slot = slot
            break

    if active_slot is None:
        active_slot = default_slot  # fallback на default

    if active_slot is None:
        # Слоти є, але зараз нічого не активне і нема default
        deadline = _calc_next_slot_start(slots)
        return [], deadline

    # 2. Побудувати плейлист з items цього слота
    items = ScheduleSlotItem.objects.filter(
        slot=active_slot,
    ).select_related('asset').order_by('sort_order')

    playlist = []
    for item in items:
        asset = item.asset
        if not asset.is_enabled:
            continue
        asset_dict = {
            k: v for k, v in asset.__dict__.items()
            if k not in ['_state', 'md5']
        }
        # Застосувати duration override
        if item.duration_override is not None:
            asset_dict['duration'] = item.duration_override
        playlist.append(asset_dict)

    if settings['shuffle_playlist']:
        shuffle(playlist)

    # 3. Розрахувати deadline (коли слот закінчується)
    deadline = _calc_slot_deadline(active_slot, slots)

    return playlist, deadline


def _calc_slot_deadline(active_slot, all_slots):
    """Коли поточний слот закінчується?"""
    if active_slot.is_default:
        # Default слот: deadline = початок найближчого не-default слота
        return _calc_next_slot_start(
            [s for s in all_slots if not s.is_default]
        )

    now = timezone.localtime()
    current_time = now.time()

    if active_slot.time_from < active_slot.time_to:
        # Звичайний слот: закінчується сьогодні
        return now.replace(
            hour=active_slot.time_to.hour,
            minute=active_slot.time_to.minute,
            second=0, microsecond=0,
        )
    else:
        # Нічний слот (22:00–06:00)
        if current_time >= active_slot.time_from:
            # Вечірня частина → deadline = завтра time_to
            tomorrow = now + timedelta(days=1)
            return tomorrow.replace(
                hour=active_slot.time_to.hour,
                minute=active_slot.time_to.minute,
                second=0, microsecond=0,
            )
        else:
            # Ранкова частина → deadline = сьогодні time_to
            return now.replace(
                hour=active_slot.time_to.hour,
                minute=active_slot.time_to.minute,
                second=0, microsecond=0,
            )


def _calc_next_slot_start(non_default_slots):
    """Найближчий момент коли якийсь слот стане активним."""
    import json
    now = timezone.localtime()
    current_time = now.time()
    current_weekday = now.isoweekday()

    candidates = []

    for slot in non_default_slots:
        days = json.loads(slot.days_of_week)
        # Перевірити сьогодні і наступні 7 днів
        for day_offset in range(8):
            check_date = now + timedelta(days=day_offset)
            check_weekday = check_date.isoweekday()
            if check_weekday not in days:
                continue

            candidate = check_date.replace(
                hour=slot.time_from.hour,
                minute=slot.time_from.minute,
                second=0, microsecond=0,
            )
            if candidate > now:
                candidates.append(candidate)
                break  # Найближчий день для цього слота знайдено

    return min(candidates) if candidates else None
```

### Deadline та refresh_playlist()

Існуючий `Scheduler.refresh_playlist()` вже перевіряє deadline:

```python
if self.deadline and self.deadline <= timezone.now():
    self.update_playlist()
```

Наша `_calc_slot_deadline()` повертає момент переключення слотів.
Коли deadline настає — viewer автоматично перечитує плейлист
і отримує assets нового слота. **Змін в Scheduler класі мінімум.**

### DB mtime detection

Вже працює: будь-який запис в SQLite (створення слота, додавання item)
змінює mtime файлу → viewer помічає → `refresh_playlist()` →
`generate_asset_list()` з новим слотом.

---

## Фаза 4: Player — Frontend (React UI)

### Файли

- `static/src/components/schedule/` — новий каталог
  - `schedule-page.tsx` — головний компонент
  - `slot-card.tsx` — картка одного слота
  - `slot-form-modal.tsx` — модалка створення/редагування слота
  - `slot-items.tsx` — список assets у слоті
  - `add-item-modal.tsx` — вибір asset для додавання до слота
- `static/src/store/schedule-slice.ts` — Redux slice
- `static/src/services/schedule-api.ts` — API клієнт
- `static/src/types.ts` — нові типи
- `static/src/components/app.tsx` — додати роут
- `static/src/locales/en.json`, `uk.json` — переклади

### Типи

```typescript
interface ScheduleSlot {
  slot_id: string
  name: string
  time_from: string        // "09:00"
  time_to: string          // "12:00"
  days_of_week: number[]   // [1,2,3,4,5]
  is_default: boolean
  sort_order: number
  items: ScheduleSlotItem[]
  is_currently_active: boolean
}

interface ScheduleSlotItem {
  item_id: string
  slot: string             // slot_id
  asset_id: string
  sort_order: number
  duration_override: number | null
  asset_name: string
  asset_uri: string
  asset_mimetype: string
  asset_duration: number
  effective_duration: number
}

interface ScheduleStatus {
  schedule_enabled: boolean
  current_slot: ScheduleSlot | null
  next_change_at: string | null
  total_slots: number
  using_default: boolean
}
```

### UI компонент (schedule-page.tsx)

```
┌─ Schedule ─────────────────────────── [+ Додати слот] ─┐
│                                                         │
│  Зараз активний: "Ранок" (09:00–12:00)                  │
│  Наступна зміна: 12:00                                  │
│                                                         │
│  ┌─ 🕐 Ранок ── 09:00–12:00 ── Пн Вт Ср Чт Пт ─[✎][✕]┐│
│  │  drag-and-drop список assets:                        ││
│  │  ≡ image1.jpg         30s              [✕]           ││
│  │  ≡ video1.mp4         --               [✕]           ││
│  │  ≡ promo.jpg          15s (override)   [✕]           ││
│  │                      [+ Додати asset]                ││
│  └──────────────────────────────────────────────────────┘│
│                                                         │
│  ┌─ 🕐 День ── 12:00–19:00 ── Пн–Нд ──────────[✎][✕]──┐│
│  │  ≡ video1.mp4         --               [✕]           ││
│  │  ≡ webpage.url        60s              [✕]           ││
│  │                      [+ Додати asset]                ││
│  └──────────────────────────────────────────────────────┘│
│                                                         │
│  ┌─ 🌙 За замовчуванням (поза розкладом) ───────[✎][✕]──┐│
│  │  ≡ logo.jpg           10s              [✕]           ││
│  │                      [+ Додати asset]                ││
│  └──────────────────────────────────────────────────────┘│
└─────────────────────────────────────────────────────────┘
```

**Де розмістити**: нова вкладка в навігації (поруч з existing Assets).
URL: `/schedule`.

### Модалка створення слота (slot-form-modal.tsx)

Поля:
- Name (текст)
- Time from (input time)
- Time to (input time)
- Days of week (чекбокси: Пн Вт Ср Чт Пт Сб Нд)
- Is default (чекбокс — якщо true, time/days disabled)

Валідація на клієнті:
- time_from != time_to
- Попередження якщо нічний слот (from > to)
- Серверна валідація на перетини

### Модалка додавання asset (add-item-modal.tsx)

Список всіх існуючих assets (що не в цьому слоті).
Клік → додає до слота. Можна задати duration override.

---

## Фаза 5: Fleet Manager — Backend (proxy)

### Файли

- `players/views.py` — нові action-и в PlayerViewSet
- `players/services.py` — нові методи в AnthiasAPIClient

### Нові методи AnthiasAPIClient

```python
# Schedule slots
def get_schedule_slots(self):
    return self._request('GET', '/api/v2/schedule/slots/').json()

def create_schedule_slot(self, data):
    return self._request('POST', '/api/v2/schedule/slots/', json=data).json()

def get_schedule_slot(self, slot_id):
    return self._request('GET', f'/api/v2/schedule/slots/{slot_id}/').json()

def update_schedule_slot(self, slot_id, data):
    return self._request('PUT', f'/api/v2/schedule/slots/{slot_id}/', json=data).json()

def delete_schedule_slot(self, slot_id):
    return self._request('DELETE', f'/api/v2/schedule/slots/{slot_id}/')

# Slot items
def get_slot_items(self, slot_id):
    return self._request('GET', f'/api/v2/schedule/slots/{slot_id}/items/').json()

def add_slot_item(self, slot_id, data):
    return self._request('POST', f'/api/v2/schedule/slots/{slot_id}/items/', json=data).json()

def update_slot_item(self, slot_id, item_id, data):
    return self._request('PUT', f'/api/v2/schedule/slots/{slot_id}/items/{item_id}/', json=data).json()

def delete_slot_item(self, slot_id, item_id):
    return self._request('DELETE', f'/api/v2/schedule/slots/{slot_id}/items/{item_id}/')

def reorder_slot_items(self, slot_id, item_ids):
    return self._request('POST', f'/api/v2/schedule/slots/{slot_id}/items/order/', json={'ids': item_ids}).json()

# Schedule status
def get_schedule_status(self):
    return self._request('GET', '/api/v2/schedule/status/').json()
```

### Нові ViewSet actions

```python
# В PlayerViewSet:

@action(detail=True, methods=['get', 'post'], url_path='schedule/slots')
def schedule_slots(self, request, pk=None):
    """Proxy: list/create schedule slots."""

@action(detail=True, methods=['get', 'put', 'delete'], url_path='schedule/slots/(?P<slot_id>[^/]+)')
def schedule_slot_detail(self, request, pk=None, slot_id=None):
    """Proxy: get/update/delete a slot."""

@action(detail=True, methods=['get', 'post'], url_path='schedule/slots/(?P<slot_id>[^/]+)/items')
def schedule_slot_items(self, request, pk=None, slot_id=None):
    """Proxy: list/add items in slot."""

@action(detail=True, methods=['put', 'delete'], url_path='schedule/slots/(?P<slot_id>[^/]+)/items/(?P<item_id>[^/]+)')
def schedule_slot_item_detail(self, request, pk=None, slot_id=None, item_id=None):
    """Proxy: update/delete item."""

@action(detail=True, methods=['get'], url_path='schedule/status')
def schedule_status(self, request, pk=None):
    """Proxy: current schedule status."""
```

---

## Фаза 6: Fleet Manager — Frontend (Schedule UI)

### Файли

- `static/src/components/players/player-schedule.tsx` — компонент розкладу
- `static/src/components/players/player-detail.tsx` — інтеграція
- `static/src/services/api.ts` — нові API-виклики
- `static/src/locales/en.json`, `uk.json` — переклади

### Зміни в player-detail.tsx

Структура сторінки:

```
┌─ Info + Screenshot (без змін) ──────────────────────────┐
└─────────────────────────────────────────────────────────┘

┌─ Розклад ──────────── [+ Додати слот] ──────────────────┐
│  (компонент PlayerSchedule)                              │
│  Відображення слотів, управління items                    │
│  Якщо розклад пустий — показати банер:                    │
│  "Розклад не налаштовано. Створіть перший слот            │
│   або використовуйте класичний режим нижче."              │
└──────────────────────────────────────────────────────────┘

┌─ Активні ресурси (поточний вигляд) ─────────────────────┐
│  Кнопки ◀ Попередній / Наступний ▶ / Додати з контенту  │
│  Таблиця assets (read-write, як зараз)                   │
└──────────────────────────────────────────────────────────┘

┌─ Неактивні ресурси (поточний вигляд) ───────────────────┐
└──────────────────────────────────────────────────────────┘
```

Розклад і класичні assets **співіснують** в UI. Якщо розклад
налаштований — відображається банер "Розклад активний, плеєр
використовує слоти для відтворення". Класичний вигляд assets
залишається для перегляду/управління самими ресурсами.

### API виклики (api.ts)

```typescript
// Schedule
scheduleSlots(id: string): Promise<ScheduleSlot[]>
createScheduleSlot(id: string, data: Partial<ScheduleSlot>): Promise<ScheduleSlot>
updateScheduleSlot(id: string, slotId: string, data: Partial<ScheduleSlot>): Promise<ScheduleSlot>
deleteScheduleSlot(id: string, slotId: string): Promise<void>

scheduleSlotItems(id: string, slotId: string): Promise<ScheduleSlotItem[]>
addScheduleSlotItem(id: string, slotId: string, data: { asset_id: string; duration_override?: number }): Promise<ScheduleSlotItem>
updateScheduleSlotItem(id: string, slotId: string, itemId: string, data: Partial<ScheduleSlotItem>): Promise<ScheduleSlotItem>
deleteScheduleSlotItem(id: string, slotId: string, itemId: string): Promise<void>
reorderScheduleSlotItems(id: string, slotId: string, itemIds: string[]): Promise<void>

scheduleStatus(id: string): Promise<ScheduleStatus>
```

---

## Фаза 7: Тестування та деплой

### Player — тести

1. **Unit: models** — `is_currently_active()` для звичайного, нічного,
   default слота. Граничні випадки (рівно time_from, рівно time_to, опівночі).
2. **Unit: viewer** — `generate_asset_list()` в schedule mode:
   - Пустий розклад → legacy
   - Один слот активний → його assets
   - Нічний слот → правильний вибір
   - Default слот → коли нічого іншого
   - Нема нічого → порожній плейлист
   - Asset disabled → пропускається
   - duration_override → застосовується
3. **Unit: API** — CRUD слотів, валідація перетинів, unique_together items.
4. **Integration: viewer loop** — створити слот з items, переконатися що
   viewer показує правильні assets і переключається при зміні слота.

### FM — тести

1. **Proxy endpoints** — перевірити що всі CRUD проксюються коректно.
2. **Frontend** — manual testing на реальному плеєрі.

### Порядок деплою

1. Зібрати новий Docker image плеєра з міграціями
2. Задеплоїти на Pi (docker compose down/up)
3. Перевірити що legacy mode працює (слотів нема → все як раніше)
4. Створити тестовий слот через API/UI
5. Перевірити що viewer переключився на schedule mode
6. Задеплоїти FM з новим UI
7. Перевірити управління розкладом через FM

---

## Порядок виконання (покроково)

```
Фаза 1 — Player моделі       ████░░░░░░  ~30 хв
Фаза 2 — Player API           █████░░░░░  ~45 хв
Фаза 3 — Player viewer        ███░░░░░░░  ~30 хв
Фаза 4 — Player frontend      ██████░░░░  ~60 хв
── ДЕПЛОЙ НА PI, ТЕСТИ ──     ██░░░░░░░░  ~15 хв
Фаза 5 — FM backend           ███░░░░░░░  ~30 хв
Фаза 6 — FM frontend          █████░░░░░  ~45 хв
── ДЕПЛОЙ FM, ТЕСТИ ──        ██░░░░░░░░  ~15 хв
```

---

## Ризики та рішення

| Ризик | Рішення |
|-------|---------|
| Viewer не бачить нові моделі | Viewer імпортує Django ORM → моделі доступні автоматично після міграції |
| SQLite locking (viewer reads during API writes) | SQLite WAL mode (вже ввімкнений) дозволяє конкурентні читання |
| Timezone issues в time_from/time_to | Використовувати `timezone.localtime()` в viewer, `TimeField` зберігає naive time |
| Перетин нічних слотів складний | Валідація через expand() в хвилини (0–1440) з нічним розбиттям |
| Видалення asset ламає розклад | CASCADE delete на FK → item автоматично видаляється зі слотів |
| Legacy mode має працювати | Перевірка `ScheduleSlot.objects.exists()` — якщо False, весь старий код |

---

## Що НЕ входить в цей план

- Drag-and-drop порядок слотів (можна додати потім)
- Копіювання розкладу між плеєрами через FM (окрема фіча)
- Візуальна timeline-шкала (можна додати потім)
- Пріоритети слотів (заборонено перетини — не потрібно)
- Складні recurrence rules (тільки дні тижня)
