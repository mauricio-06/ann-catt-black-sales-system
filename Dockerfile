# ── ANN CATT BLACK · imagen de producción ──────────────────────────
FROM node:20-bookworm-slim

# Dependencias de compilación para better-sqlite3 (módulo nativo).
# Si hay binario precompilado, npm lo usará; estas libs son el respaldo.
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 make g++ ca-certificates \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Instala dependencias con el lockfile (build reproducible, solo prod)
COPY package*.json ./
RUN npm ci --omit=dev

# Copia el resto del código
COPY . .

# La base SQLite vive en el volumen persistente montado en /data
ENV NODE_ENV=production
ENV DB_DIR=/data
ENV PORT=3000

EXPOSE 3000
CMD ["node", "server/index.js"]
