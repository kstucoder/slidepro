# Taqdimot Bot — Telegram orqali AI taqdimot yaratuvchi

Foydalanuvchi mavzu beradi (ixtiyoriy: o'z kontentini yuklaydi), sahifa sonini tanlaydi, to'lov qiladi — bot Claude API yordamida professional `.pptx` taqdimot yaratib yuboradi.

## Imkoniyatlar

- 🎨 13 xil zamonaviy slayd dizayni, 6 rang palitrasi (avtomatik tanlanadi)
- 📑 Har bir taqdimotda kafolatlangan struktura: titul → reja (mundarija) → asosiy bo'limlar → xulosa → foydalanilgan adabiyotlar (AI unutsa ham tizim o'zi joylashtiradi)
- 📝 Mavzu + ixtiyoriy sahifa soni (inline tugmalar yoki qo'lda kiritish, 6–20)
- 📎 Kontent: foydalanuvchi `.docx`/`.txt`/`.pdf` yoki matn yuborsa — slaydlar shunga asoslanadi; aks holda AI o'zi yozadi
- 💳 To'lov: **inPAY** (avtomatik: Uzcard, Humo, Click, Payme bitta havolada) va **karta + chek** (admin tasdiqlaydi, sukut bo'yicha o'chiq)
- 🤖 AI provayder: Anthropic (Claude), OpenAI (GPT), yoki ikkalasi (zaxirali failover) — admin tanlaydi
- 🗂 Kesh + kanal: tayyor fayllar maxsus kanalga yuboriladi; bir xil mavzu+slayd qayta so'ralsa qaytadan yaratilmaydi, keshdan tezkor beriladi
- 🛠 Professional admin panel: buyurtmalar (tasdiqlangan/tasdiqlanmagan), adminlar ro'yxati, bepul foydalanuvchilar, AI provayder, to'lov usullari, narx, karta
- 🎁 Bepul foydalanuvchilar: admin ro'yxatga olgan shaxslar to'lovsiz taqdimot yaratadi, narx va karta raqamini o'zgartirish, buyurtmalarni ko'rish
- 🗄 SQLite — foydalanuvchilar, buyurtmalar, sozlamalar saqlanadi

## Foydalanuvchi oqimi

```
/start → 🎨 Taqdimot yaratish → mavzu → sahifa soni →
  kontent (yuklash / AI yozsin) → narx + to'lov usuli →
    manual: karta ko'rsatiladi → chek yuboriladi → admin tasdiqlaydi
    avtomatik: inPAY havola → to'lov → bot holatni o'zi tekshiradi
  → taqdimot generatsiya qilinadi → foydalanuvchiga .pptx yuboriladi
```

## Texnologiyalar

- Node.js 20+, [grammY](https://grammy.dev) (Telegram bot)
- Anthropic (Claude) va/yoki OpenAI (GPT) — provayder admin tomonidan tanlanadi
- pptxgenjs (.pptx), react-icons + sharp (ikonkalar), mammoth/pdf-parse (kontent)
- better-sqlite3 (ma'lumotlar bazasi), express (to'lov webhooklari)
- **LibreOffice KERAK EMAS** — `.pptx` toza JS bilan yaratiladi

## O'rnatish (mahalliy)

```bash
npm install
cp .env.example .env     # va qiymatlarni to'ldiring
npm start
```

## Muhit o'zgaruvchilari (.env)

Majburiy: `BOT_TOKEN`, `ANTHROPIC_API_KEY`, `ADMIN_IDS` (vergul bilan).
Qolganlari `.env.example` da izohlangan (narx, karta, to'lov usullari, inPAY).

`ADMIN_IDS` ni bilish uchun: botga yozing va `@userinfobot` dan o'z Telegram ID'ingizni oling.

## Railway'ga joylash

1. Loyihani GitHub'ga yuklang.
2. Railway → New Project → Deploy from GitHub repo.
3. Railway `Dockerfile` ni avtomatik aniqlaydi (yoki Settings → Build'da tanlang).
4. **Variables** bo'limida `.env.example` dagi o'zgaruvchilarni qo'shing.
5. **Volume** ulang: Settings → Volumes → mount path `/data`, va `DB_PATH=/data/bot.sqlite` qiling (aks holda redeploy'da baza o'chadi).
6. (Ixtiyoriy) inPAY webhook'i uchun `PUBLIC_URL` ni Railway bergan domenga moslang. inPAY usiz ham ishlaydi.
7. Deploy. Bot long-polling'da ishlaydi.

## To'lov tizimlari

### Karta + chek (sukut bo'yicha o'chiq)
Yoqish uchun `MANUAL_ENABLED=true` yoki botdagi 🛠 Admin panel → 💳 To'lov usullari. Admin botdan karta raqamini o'rnatadi. Foydalanuvchi to'lab, chek (rasm) yuboradi. Adminlar chekni "✅ Tasdiqlash / ❌ Rad etish" tugmalari bilan oladi. Tasdiqlangach taqdimot avtomatik yaratiladi.

### inPAY (avtomatik, API v2)
Bitta tugma orqali Uzcard, Humo, Click va Payme bilan to'lash. Railway Variables'ga qo'shiladi:
```
INPAY_ENABLED=true
INPAY_SECRET_KEY=sk_live_...        # inPAY kabineti → API kalitlari (sinov uchun sk_test_...)
INPAY_WEBHOOK_SECRET=whsec_...      # ixtiyoriy, faqat webhook ishlatilsa
```
Bot to'lov havolasini yaratadi (`POST https://inpay.uz/api/v2/payments/`), keyin to'lov holatini o'zi so'rab turadi (`GET /payments/{id}`), shuning uchun servisga tashqi domen shart emas.
Agar Railway'da domen ochilsa va `PUBLIC_URL` hamda `INPAY_WEBHOOK_SECRET` berilsa, inPAY imzolangan webhook'ni shu manzilga ham yuboradi:
```
https://<PUBLIC_URL>/payments/inpay
```
Imzo: `X-Inpay-Signature: t=...,v1=HMAC_SHA256(sir, t + "." + tana)`. Eng kam summa 1000 so'm. Sinov kartasi (sk_test_ kalit bilan): 8600 0000 0000 0001.

Admin istalgan vaqtda botdagi 🛠 Admin panel orqali har bir to'lov usulini yoqib/o'chirib qo'yishi mumkin.

## Telegram Mini App (ilova)

Bot bilan bir serverda va bir bazada ishlaydi: `/api` (JSON) va `/app` (ilova sahifasi) yo'llari bot jarayonining ichida.

- **Kirish.** Ilova har so'rovda `Authorization: tma <initData>` yuboradi; server imzoni bot tokeni bilan tekshiradi (`src/webapp/auth.js`), 24 soatdan eski imzo rad etiladi. Admin huquqi faqat serverda aniqlanadi.
- **Ekranlar (1-bosqich).** Bosh, Buyurtmalarim ("Chatga yuborish" bilan), Ma'lumotlarim (titul ma'lumotlari, bot bilan umumiy), Yana: Narxlar, Yordam, Aloqa. Buyurtma berish hozircha bot chatida.
- **Kod.** Ilova `webapp/` papkasida (React + Vite). `Dockerfile` uni yig'adi, Express `webapp/dist` ni `/app` dan beradi. Bot va API umumiy mantiqni `src/services/` dan oladi.
- **Yoqish.** `PUBLIC_URL` berilsa, "📱 Ilova" tugmasi paydo bo'ladi. `WEBAPP_PUBLIC=true` bo'lmaguncha tugma faqat adminlarga ko'rinadi (sinov davri); `true` qilinsa hamma foydalanuvchiga.
- **BotFather (ixtiyoriy).** /mybots → bot → Bot Settings → Configure Mini App → URL: `<PUBLIC_URL>/app`. Shunda `t.me/<bot>?startapp` havolasi ishlaydi.
- **Mahalliy ishlab chiqish.** `cd webapp && npm install && npm run dev` (API `localhost:3000` ga yo'naltiriladi; initData faqat Telegram ichida bo'ladi).

## Ishonchlilik

- **Qotib qolgan buyurtmalar.** Bot qayta ishga tushganda to'langan, lekin tayyor bo'lmagan buyurtmalarni o'zi qayta tayyorlaydi. Ikki urinishdan keyin ham bo'lmasa, buyurtma "xato" bo'ladi va adminlarga "🔁 Qayta urinish" tugmasi bilan xabar boradi.
- **Bir buyurtma bir marta.** Bir buyurtma bir vaqtda ikki marta tayyorlanmaydi (masalan, inPAY ikki marta xabar bersa ham).
- **Kesh.** Tayyor fayl faqat o'sha talaba (ism, guruh, til bir xil) o'sha mavzuni qayta so'rasa qayta ishlatiladi.
- **Suhbat holati** bazada saqlanadi, deploydan keyin foydalanuvchi qadami yo'qolmaydi.
- **Zaxira nusxa.** `BACKUP_CHAT_ID` berilsa, bot bazaning nusxasini shu chatga yuboradi (sukut bo'yicha har 24 soatda, `BACKUP_EVERY_HOURS` bilan o'zgartiriladi). Botni o'sha chatga yoki kanalga qo'shing.

Testlar: `npm test`.

## Fayl tuzilishi

```
pptx-bot/
├── Dockerfile
├── .env.example
├── package.json
├── README.md
└── src/
    ├── bot.js              # asosiy bot, suhbat oqimi, admin
    ├── config.js           # muhit o'zgaruvchilari
    ├── db.js               # SQLite (users/orders/settings)
    ├── pricing.js          # narx hisoblash
    ├── server.js           # express: to'lov webhooklari + health
    ├── content/extract.js  # docx/txt/pdf dan matn ajratish
    ├── payments/
    │   ├── fulfill.js      # to'lovdan keyin generatsiya+yuborish
    │   └── inpay.js        # inPAY integratsiyasi
    │                       # (manual to'lov oqimi bot.js ichida)
    └── generator/          # taqdimot generatori (13 layout, 6 palitra)
        ├── theme.js
        ├── icons.js
        ├── layouts.js      # 13 dizayn (agenda/Reja ham)
        ├── prompt.js       # umumiy prompt + JSON parse
        ├── anthropic.js    # Anthropic (Claude) backend
        ├── openai.js       # OpenAI (GPT) backend
        ├── llm.js          # provayder tanlovi + failover
        └── build.js        # JSON → .pptx; mavzu → generatsiya
```

## Eslatmalar

- API kalitlari hech qachon kodga yozilmaydi — `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` orqali.
- AI provayderni admin panel orqali tanlash mumkin (Anthropic / OpenAI / ikkalasi).
- Suhbat oqimi holati xotirada saqlanadi; buyurtmalar/to'lovlar SQLite'da (doimiy).
- Ikonkalar birinchi ishga tushishda generatsiya qilinadi va keshlanadi.
- Kontent yuklansa, slaydlar aynan shu matn asosida tuziladi; aks holda AI mavzudan yaratadi.
