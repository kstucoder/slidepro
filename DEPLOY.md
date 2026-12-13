# DEPLOY — Botni ishga tushirish bo'yicha bosqichma-bosqich qo'llanma

Bu qo'llanma sizni noldan to tayyor ishlayotgan botgacha olib boradi. Tartib bilan bajaring.

---

## 0-QISM. Avval kerak bo'ladigan narsalar (tayyorgarlik)

Deploydan oldin quyidagi 4 ta narsani yig'ib oling. Hammasini bir joyga (masalan bloknotga) yozib qo'ying.

### 0.1. Telegram bot tokeni (BotFather)
1. Telegramda **@BotFather** ni oching.
2. `/newbot` buyrug'ini yuboring.
3. Botga nom bering (masalan: `Taqdimot Yaratuvchi`).
4. Username bering — `_bot` bilan tugashi shart (masalan: `taqdimot_yaratuvchi_bot`).
5. BotFather sizga **token** beradi, masalan:
   `123456789:AAH...xyz`
   👉 Buni saqlang — bu `BOT_TOKEN`.

### 0.2. O'zingizning Telegram ID raqamingiz (admin uchun)
1. Telegramda **@userinfobot** ni oching, `/start` bosing.
2. U sizga `Id: 123456789` ko'rinishida raqam beradi.
   👉 Buni saqlang — bu `ADMIN_IDS`. (Bir nechta admin bo'lsa, vergul bilan: `111,222`)

### 0.3. AI API kaliti (kamida bittasi, ikkalasi ham bo'lsa zo'r)
**Anthropic (Claude):**
1. https://console.anthropic.com ga kiring.
2. **API Keys** → yangi kalit. `sk-ant-...` bilan boshlanadi.
   👉 Bu `ANTHROPIC_API_KEY`.

**OpenAI (GPT) — ixtiyoriy, lekin tavsiya etiladi:**
1. https://platform.openai.com ga kiring.
2. **API keys** → yangi kalit. `sk-...` bilan boshlanadi.
   👉 Bu `OPENAI_API_KEY`.

> Ikkala kalit ham bo'lsa, admin "Ikkalasi" rejimini yoqishi mumkin — biri ishlamasa (server band, xato) bot avtomatik ikkinchisiga o'tadi. Hisoblaringizda balans (credit) bo'lishi kerak.

### 0.4. Karta raqami (manual to'lov uchun)
Pul tushadigan karta raqami va egasining ismi. Masalan: `8600 1234 5678 9012`, `Aliyev Vali`.

### 0.5. Akkauntlar
- **GitHub** akkaunti (kodni saqlash uchun) — github.com
- **Railway** akkaunti — railway.app (Render ham bo'ladi, pastda alohida)

---

## 1-QISM. Kodni GitHub'ga joylash

### 1.1. Loyihani kompyuteringizga oching
`taqdimot-bot.zip` ni yeching (extract). Ichida `pptx-bot` papkasi bo'ladi.

### 1.2. GitHub'da yangi repo yarating
1. github.com → o'ng yuqoridagi **+** → **New repository**.
2. Nom bering (masalan `taqdimot-bot`), **Private** qilib qo'ying (maxfiy).
3. **Create repository**.

### 1.3. Kodni yuklang
Eng oson yo'l (terminalsiz) — GitHub web orqali:
1. Yangi repo sahifasida **uploading an existing file** havolasiga bosing.
2. `pptx-bot` ichidagi BARCHA fayl va papkalarni torting (drag-drop).
3. **Commit changes**.

Terminal bilan ishlaganlar uchun:
```bash
cd pptx-bot
git init
git add .
git commit -m "birinchi versiya"
git branch -M main
git remote add origin https://github.com/SIZNING_USERNAME/taqdimot-bot.git
git push -u origin main
```

> ⚠️ `.env` faylini HECH QACHON GitHub'ga yuklamang (u `.gitignore` da, demak avtomatik chiqarib tashlanadi). Maxfiy ma'lumotlar faqat Railway sozlamalarida bo'ladi.

---

## 2-QISM. Railway'ga deploy qilish

### 2.1. Yangi loyiha
1. railway.app ga kiring (GitHub bilan login qiling).
2. **New Project** → **Deploy from GitHub repo**.
3. Ro'yxatdan `taqdimot-bot` repo'ngizni tanlang.
4. Railway `Dockerfile` ni avtomatik aniqlaydi va qurishni boshlaydi.

### 2.2. Muhit o'zgaruvchilarini (Variables) qo'shish
1. Loyihangizdagi service'ni bosing → **Variables** tab.
2. **Raw Editor** (yoki yangiсини qo'shish) orqali quyidagilarni kiriting:

```
BOT_TOKEN=123456789:AAH...xyz
ADMIN_IDS=123456789

ANTHROPIC_API_KEY=sk-ant-...
MODEL=claude-sonnet-4-6
OPENAI_API_KEY=sk-...
OPENAI_MODEL=gpt-4o
LLM_PROVIDER=anthropic

DB_PATH=/data/bot.sqlite

BASE_PRICE=0
PRICE_PER_SLIDE=5000
CURRENCY=so'm
MIN_SLIDES=6
MAX_SLIDES=20

CARD_NUMBER=8600 1234 5678 9012
CARD_HOLDER=Aliyev Vali

MANUAL_ENABLED=false   # karta + chek; true qilsangiz yoqiladi
INPAY_ENABLED=true
INPAY_SECRET_KEY=...   # faqat Railway Variables'da saqlang

BACKUP_CHAT_ID=        # ixtiyoriy: baza nusxasi yuboriladigan chat yoki kanal ID
BACKUP_EVERY_HOURS=24  # ixtiyoriy
```

> `OPENAI_API_KEY` bo'lmasa, uni qoldirib keting — bot faqat Anthropic bilan ishlaydi. Ikkalasi bo'lsa, admin panel orqali rejimni tanlaysiz.
> Botda faqat ikki to'lov usuli bor: inPAY va karta + chek. Karta sukut bo'yicha o'chiq.

### 2.3. Volume ulash (MUHIM — baza saqlanishi uchun)
Bu qadamsiz har redeploy'da buyurtmalar o'chib ketadi.
1. Service → **Settings** (yoki service'ga o'ng tugma) → **Volumes** → **Add Volume**.
2. **Mount path** ga `/data` yozing.
3. Saqlang. (Yuqoridagi `DB_PATH=/data/bot.sqlite` shu volume ichiga yozadi.)

### 2.4. Public domen olish (ixtiyoriy, faqat inPAY webhook'i uchun)
1. Service → **Settings** → **Networking** → **Generate Domain**.
2. Railway sizga manzil beradi, masalan `https://taqdimot-bot-production.up.railway.app`.
3. Bu manzilni **Variables** ga qo'shing:
```
PUBLIC_URL=https://taqdimot-bot-production.up.railway.app
PORT=3000
```

### 2.5. Redeploy
O'zgaruvchilarni qo'shgach, Railway odatda avtomatik qayta deploy qiladi. Bo'lmasa **Deployments** → **Redeploy**.

### 2.6. Loglarni tekshirish
**Deployments** → joriy deploy → **Logs**. Quyidagini ko'rsangiz — hammasi joyida:
```
HTTP server: port 3000
Bot ishga tushdi (long polling).
```

---

## 3-QISM. Botni sinab ko'rish (karta + chek bilan, avval admin panelda yoqing)

1. Telegramda o'z botingizni oching (`@username_bot`), `/start` bosing.
2. **🎨 Taqdimot yaratish** → mavzu yozing → sahifa sonini tanlang.
3. **🤖 AI o'zi yozsin** ni tanlang (yoki kontent yuklang).
4. Narx va karta raqami ko'rinadi → "to'lov qildim" deb chek (istalgan rasm) yuboring.
5. Admin akkauntingizga (siz!) chek + **✅ Tasdiqlash** tugmasi keladi.
6. **Tasdiqlash** ni bosing → bot taqdimotni yaratib, foydalanuvchiga `.pptx` yuboradi.

Agar shu ishlasa — bot to'liq tayyor. 🎉

### Admin panelni tekshirish
Botda **🛠 Admin panel** tugmasi (faqat adminlarda ko'rinadi):
- **📊 Buyurtmalar** — ✅ tasdiqlangan / ⏳ tasdiqlanmagan / 📋 hammasi
- **💳 To'lov usullari** — Karta / inPAY yoqish-o'chirish
- **🤖 AI provayder** — Anthropic / OpenAI / Ikkalasi (zaxirali)
- **💰 Narx** va **💳 Karta** — o'zgartirish
- **🎁 Bepul foydalanuvchilar** — ID bo'yicha qo'shish/o'chirish (ular to'lovsiz ishlaydi)
- **👥 Adminlar** (faqat bosh admin) — yangi admin qo'shish/o'chirish

> Bosh adminlar = `ADMIN_IDS` dagi shaxslar (o'chirib bo'lmaydi). Ular yangi adminlar va bepul foydalanuvchilarni boshqaradi. Adminlar va bepul foydalanuvchilar avtomatik to'lovsiz taqdimot yaratadi.

---

## 4.5-QISM. (Ixtiyoriy) Yetkazish kanali + kesh

Tayyor taqdimotlarni alohida kanalga saqlash va bir xil so'rovlarni keshdan tez berish uchun:

1. Telegramda yangi **kanal** yarating (masalan "SlidePro Arxiv").
2. Botingizni (`@Slide777`) o'sha kanalga **administrator** qilib qo'shing (post yuborish huquqi bilan).
3. Kanal ID'sini oling: kanalga biror post yuboring, uni `@username_to_id_bot` yoki shунга o'xshash botga forward qiling. ID `-100...` bilan boshlanadi. (Yoki communal kanal bo'lsa `@kanalusername` ham bo'ladi.)
4. Railway Variables'ga qo'shing:
   ```
   DELIVERY_CHANNEL_ID=-1001234567890
   ```
5. Redeploy. Endi har bir tayyor fayl kanalga ham yuboriladi. Bir xil mavzu + slayd soni qayta so'ralsa, bot uni qaytadan yaratmasdan keshdan darhol yuboradi (API tejaladi).

> Kanal ixtiyoriy — `DELIVERY_CHANNEL_ID` bo'sh bo'lsa, bot oddiy ishlaydi (faqat foydalanuvchiga yuboradi, kesh ishlamaydi).

## 5-QISM. Muammolarni hal qilish (troubleshooting)

**Bot javob bermayapti**
- Loglarda `Bot ishga tushdi` bormi? Yo'q bo'lsa `BOT_TOKEN` xato.
- Bitta token bilan ikkita joyda bot ishlamasin (lokal + Railway). Bittasini to'xtating.

**"ADMIN_IDS yetishmaydi" yoki shunga o'xshash xato**
- Variables'da `BOT_TOKEN`, `ANTHROPIC_API_KEY`, `ADMIN_IDS` to'g'ri kiritilganini tekshiring.

**Taqdimot yaratishda xato / "API xatosi"**
- Anthropic hisobingizda balans (credit) bormi? `ANTHROPIC_API_KEY` to'g'rimi?
- Loglardan aniq xatoni o'qing.

**Redeploy'dan keyin buyurtmalar yo'qoldi**
- Volume ulanmagan yoki `DB_PATH` `/data` ichida emas (2.3-bosqich).

**Admin tugmasi ko'rinmayapti**
- `ADMIN_IDS` da aynan sizning Telegram ID'ingiz borligini tekshiring (@userinfobot).

**Build (qurish) xatosi**
- Loglarni o'qing. Dockerfile native kutubxonalarni (sharp, sqlite) o'zi quradi; odatda muammosiz.

---

## Qisqa xulosa (tezkor eslatma)

1. BotFather → token
2. @userinfobot → admin ID
3. console.anthropic.com → API kalit
4. Kodni GitHub'ga
5. Railway → repo'dan deploy
6. Variables (token, key, admin, karta) + Volume `/data`
7. Domen → `PUBLIC_URL`
8. Loglarda "Bot ishga tushdi"
9. Telegramda sinab ko'r → admin tasdiq → tayyor

Omad! Savol bo'lsa, qaysi bosqichda muammo borligini ayting.
