# Plataforma Gobstones: API + web compilada en una sola imagen.
# docker build -t plataforma . && docker run -p 3000:3000 --env-file .env plataforma
FROM node:26-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
COPY packages/lang-core/package.json packages/lang-core/
COPY packages/content/package.json packages/content/
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build && npm prune --omit=dev --no-audit --no-fund

FROM node:26-slim
ENV NODE_ENV=production PORT=3000 HOST=0.0.0.0 DATA_DIR=/data CONTENT_DIR=/app/content
WORKDIR /app
COPY --from=build /app /app
# runs as the image's unprivileged user; /data holds PGlite (if there is no DATABASE_URL) and the mail outbox
RUN mkdir -p /data && chown -R node:node /data /app/content
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/api/salud').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node_modules/.bin/tsx", "apps/server/src/main.ts"]
