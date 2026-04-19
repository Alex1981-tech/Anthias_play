# План: Event-слот + Переробка модалки додавання слотів

## 1. Фронтенд — модалка додавання слотів (Fleet Manager)

### Крок 1: Вибір типу слота
Натискаємо "Додати слот" → з'являється модалка з 3 кнопками-картками:

1. **За замовчуванням** (Default)
   - Іконка: зірка
   - Пояснення: "Грає коли жоден інший слот не активний. Допускається лише один."

2. **Часовий** (Time)
   - Іконка: годинник
   - Пояснення: "Грає у заданому діапазоні часу у вибрані дні тижня."

3. **Подія** (Event)
   - Іконка: блискавка/прапор
   - Пояснення: "Одноразово або за розкладом. Контент грає по порядку без зациклення. Найвищий пріоритет."

### Крок 2: Форма для обраного типу
При натисканні кнопки — модалка розширюється і показує форму:

**Default форма:**
- Назва слота

**Time форма:**
- Назва слота
- Час початку / Час закінчення
- Дні тижня

**Event форма:**
- Назва слота
- Час початку
- Кінець: авто-розрахований з тривалості контенту (показується як info)
- Повторення: Одноразово / Щодня / Обрані дні
  - Одноразово: поле "Дата"
  - Щодня: без додаткових полів (або опціональний діапазон дат)
  - Обрані дні: кнопки днів тижня (як у time slot)
- Опціонально: дата початку / дата закінчення (діапазон)

### Файли для зміни:
- `static/src/components/players/player-schedule.tsx` — SlotFormModal
- `static/src/locales/en.json` — нові ключі
- `static/src/locales/uk.json` — переклади
- `static/src/types.ts` — оновити ScheduleSlot інтерфейс

---

## 2. Бекенд Pi — підтримка event-слотів

### Модель (ScheduleSlot):
Нові поля:
- `slot_type`: CharField choices=('default','time','event'), default='time'
- `start_date`: DateField, null=True, blank=True (для одноразових подій)
- `end_date`: DateField, null=True, blank=True (опціональний кінець діапазону)
- `no_loop`: BooleanField, default=False (True для event-слотів)

Існуючі поля що використовуються:
- `time_from` — час початку (для event = час запуску)
- `time_to` — авто-розрахований для event (time_from + сума тривалостей)
- `days_of_week` — для повторюваних подій
- `is_default` — залишається для default-слотів

### Серіалізатор:
- Валідація: event-слот не може бути default
- `time_to` readonly для event-слотів (авто)
- При зміні items в event-слоті — перераховувати time_to

### Пріоритет відтворення (scheduler):
1. **Event** (найвищий) — перевірка: поточна дата/час в межах event
2. **Time** — як зараз
3. **Default** — фоновий

### Логіка active check для event:
```
Якщо slot_type == 'event':
  Якщо start_date задано (одноразово):
    active = (today == start_date) AND (time_from <= now < time_from + content_duration)
  Інакше (повторюваний):
    active = (weekday in days_of_week) AND (time_from <= now < time_from + content_duration)
    AND (start_date is None OR today >= start_date)
    AND (end_date is None OR today <= end_date)
```

### Viewer (відтворення):
- Для event-слотів: грати items по sort_order, не зациклювати
- Коли останній item доіграв → повернутись до звичайного розкладу

### Файли на Pi для зміни:
- `api/models/schedule.py` — нові поля
- `api/serializers/schedule.py` — валідація + авто time_to
- `api/views/schedule.py` — оновити status endpoint
- `anthias_app/scheduler.py` або аналог — пріоритет
- Міграція

---

## 3. Fleet Manager бекенд
- Проксі API вже передає всі поля — додаткових змін не потрібно
  (Fleet Manager просто прокидає JSON між фронтендом і Pi API)

---

## Порядок реалізації:
1. ✅ i18n ключі (en.json + uk.json) для нового UI
2. ✅ types.ts — оновити інтерфейси
3. ✅ Переробити SlotFormModal (3-крокова модалка)
4. ✅ Pi бекенд: модель + міграція (0005_schedule_slot_event_fields)
5. ✅ Pi бекенд: серіалізатор + views (пріоритет event > time > default, авто time_to)
6. ✅ Pi scheduler: пріоритет event > time > default
7. ✅ Pi viewer: no-loop для event-слотів (Scheduler.no_loop_done)
8. ✅ Деплой на Pi + міграція + API тест пройдений
