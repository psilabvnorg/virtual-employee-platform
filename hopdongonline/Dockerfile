# PLACEHOLDER — CHƯA DÙNG (hiện deploy bản lite tĩnh, xem DEPLOY.md).
# Hợp Đồng Online bản đầy đủ — image chạy trên host có ổ đĩa lưu trữ (Render / Railway / Fly.io / VPS).
# Build từ THƯ MỤC GỐC repo (cần packages/docvault-core):
#   docker build -f hopdongonline/Dockerfile -t hopdongonline .
#   docker run -p 3000:3000 -v hopdongonline-data:/data --env-file hopdongonline/.env hopdongonline
#
# Dữ liệu (SQLite app.db, tệp PDF, khoá mã hoá) nằm trong /data: phải gắn ổ đĩa bền vững vào đây.

FROM node:22-bookworm-slim AS base
WORKDIR /app
ENV PUPPETEER_SKIP_DOWNLOAD=1

# ---- cài thư viện + đóng gói docvault-core ----
FROM base AS deps
COPY package.json package-lock.json .puppeteerrc.cjs ./
# npm ci cần đủ package.json của mọi workspace khai báo trong package.json gốc (chỉ cài 2 workspace bên dưới).
COPY packages/docvault-core/package.json packages/docvault-core/
COPY hopdongonline/package.json hopdongonline/
COPY mobile/package.json mobile/
COPY backend/package.json backend/
RUN npm ci -w docvault-core -w hopdongonline --ignore-scripts --no-audit --no-fund \
 && mkdir -p hopdongonline/node_modules
COPY packages/docvault-core packages/docvault-core
RUN npm run build -w docvault-core

# ---- image chạy ----
FROM base
# Chromium hệ thống cho Puppeteer (xuất hợp đồng ra PDF) + font có đủ dấu tiếng Việt.
RUN apt-get update \
 && apt-get install -y --no-install-recommends chromium fonts-liberation fonts-noto-core fonts-dejavu-core ca-certificates \
 && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production \
    PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium \
    DATA_DIR=/data \
    PORT=3000
COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/packages/docvault-core ./packages/docvault-core
COPY --from=deps /app/hopdongonline/node_modules ./hopdongonline/node_modules
COPY package.json ./
COPY hopdongonline/package.json hopdongonline/
COPY hopdongonline/server hopdongonline/server
COPY hopdongonline/public hopdongonline/public
RUN mkdir -p /data && chown -R node:node /data
USER node
VOLUME /data
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD node -e "fetch('http://localhost:'+(process.env.PORT||3000)+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "hopdongonline/server/index.js"]
