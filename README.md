# Угода про навчання з тактичної медицини

Node.js 18+ · Express · SQLite (better-sqlite3) · PDFKit. Інтерфейс українською.

## Запуск
```
npm install
ADMIN_USER=admin ADMIN_PASSWORD='ваш-надійний-пароль' npm start
```
- Сайт: http://localhost:3000 · Адмінка: http://localhost:3000/admin.html
- Якщо `ADMIN_PASSWORD` не задано, пароль буде надруковано в консоль при першому запуску (створюється лише раз).
- Змінні: `PORT` (3000), `DATA_DIR` (./storage — БД і квитанції, поза публічною папкою), `NODE_ENV=production` (Secure-cookie; потрібен HTTPS через reverse proxy, напр. Nginx/Caddy).
- Шрифти DejaVu (кирилиця для PDF) лежать у `fonts/`.
- Резервні копії: копіюйте теку `storage/`.

## Безпека
Паролі — scrypt; сесії — HttpOnly+SameSite=Strict cookie; квитанції лише через авторизований маршрут, імена файлів випадкові; ліміт спроб входу; ролі (`users.role`, зараз `admin`).

## Публікація за посиланням (Render)
1. Завантажте теку проєкту в новий репозиторій GitHub.
2. На render.com: New → Blueprint → оберіть репозиторій (підхопиться `render.yaml`).
3. Вкажіть `ADMIN_PASSWORD` і натисніть Apply. Через кілька хвилин сайт буде за адресою `https://<назва>.onrender.com`, адмінка — `/admin.html`.
Диск `/data` (платний план) зберігає базу й квитанції між перезапусками. Для Railway/Fly.io/VPS використовуйте `Dockerfile` і змонтуйте том у `/data`.
