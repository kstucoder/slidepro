# Dockerfile — Railway/Render uchun
FROM node:20-slim

# sharp va better-sqlite3 uchun build vositalari + SVG matn uchun shriftlar
# fontconfig + DejaVu shriftlar: diagrammalardagi matn □□□ bo'lib qolmasligi uchun
# LibreOffice Writer (oynasiz): tayyor mustaqil ishning haqiqiy bet sonini sanash uchun.
# fonts-liberation — Times New Roman bilan bir xil o'lchamli shrift, shuning uchun
# sanalgan bet soni talabaning Word'idagi bilan mos keladi.
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 make g++ \
    fontconfig fonts-dejavu-core fonts-dejavu-extra fonts-liberation \
    libreoffice-writer-nogui \
    && fc-cache -f \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package*.json ./
RUN npm install --omit=dev

# Telegram Mini App (React + Vite): bog'liqliklar alohida qatlamda keshlanadi
COPY webapp/package*.json ./webapp/
RUN cd webapp && npm ci --no-audit --no-fund

COPY . .

# Ilovani yig'ish: webapp/dist → server uni /app manzilidan beradi
RUN cd webapp && npm run build && rm -rf node_modules

# ikonkalarni oldindan generatsiya qilish (ixtiyoriy, birinchi ishga tushishni tezlashtiradi)
RUN node -e "require('./src/generator/build').ensureIcons(require('./src/generator/theme').getPalette('ocean')).then(()=>console.log('icons ready')).catch(()=>{})" || true

ENV NODE_ENV=production
EXPOSE 3000

CMD ["node", "src/bot.js"]
