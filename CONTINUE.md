# Продовження роботи — слоти на головній сторінці плеєра

## Що зроблено
- **`/home/serv/Anthias/Antias Play/static/src/components/home.tsx`** — ОНОВЛЕНО
  - Додано імпорти schedule Redux (fetchScheduleSlots, fetchScheduleStatus, selectScheduleSlots, selectScheduleStatus, selectDefaultSlot, selectNonDefaultSlots, deleteScheduleSlot)
  - Додано імпорти компонентів SlotCard та SlotFormModal
  - При наявності слотів (`hasSlots`) на головній сторінці показується:
    1. Статус-бар (який слот зараз активний, наступна зміна)
    2. Слот за замовчуванням (FaStar)
    3. Заплановані часові слоти (FaClock)
    4. Кнопка "Додати слот"
  - Нижче — стандартні секції Active/Inactive assets
  - Модалка створення нового слоту (SlotFormModal)

## Що треба зробити
1. **Збірка фронтенду** (bash не працював):
   ```bash
   cd "/home/serv/Anthias/Antias Play" && npm run build
   ```
2. **Синхронізація на Pi** (rsync або auto-deploy має підхопити):
   ```bash
   rsync -avz --exclude='node_modules' --exclude='.git' --exclude='__pycache__' --exclude='docker-compose.yml' --exclude='staticfiles' "/home/serv/Anthias/Antias Play/" pi@192.168.91.85:~/screenly/
   ```
3. **Скопіювати зібраний JS в staticfiles на Pi** (collectstatic перезаписує):
   ```bash
   ssh pi@192.168.91.85 "sudo cp ~/screenly/static/dist/js/anthias.js ~/screenly/staticfiles/dist/js/anthias.js"
   ```
4. **Перевірити в браузері** http://192.168.91.85 — слоти мають відображатися на головній

## Контекст
- Плеєр на Pi4: 192.168.91.85, Docker, порт 80
- Код плеєра: `/home/serv/Anthias/Antias Play/`
- Розклад працює на бекенді (viewer показує тільки asset-и з активного слоту)
- API слотів: `/api/v2/schedule/slots`, `/api/v2/schedule/status` — працюють
- Проблема була: `home.tsx` не інтегрував компоненти слотів, вони були тільки на окремій сторінці `/schedule`
- Всі i18n ключі (en.json, uk.json) вже є — секція `slots.*`
- Відповідай українською
