# syntax=docker/dockerfile:1

# ---- deps: instala dependências e gera os clients do Prisma (postinstall) ----
# Também é o alvo do compose.dev.yml (código montado por volume).
FROM node:22-bookworm-slim AS deps
WORKDIR /app

# Toolchain para módulos nativos sem prebuild (ex.: bufferutil, via telegram).
# Fica só neste estágio — não vai para a imagem final.
# hadolint ignore=DL3008
RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 make g++ \
  && rm -rf /var/lib/apt/lists/*

# `prisma generate` lê os configs, que exigem uma DATABASE_URL — não conecta.
ENV DATABASE_URL="postgresql://build:build@localhost:5432/build"

COPY package.json package-lock.json prisma.config.ts prisma.tenant.config.ts ./
COPY prisma ./prisma
RUN npm ci && npm cache clean --force

# ---- runtime ----
FROM node:22-bookworm-slim AS runtime
WORKDIR /app

ENV NODE_ENV=production \
    PORT=6767

# node_modules inclui o CLI do Prisma, usado pelo serviço de migração.
COPY --from=deps --chown=node:node /app/node_modules ./node_modules
COPY --from=deps --chown=node:node /app/src/generated ./src/generated
COPY --chown=node:node . .

USER node

EXPOSE 6767

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||6767)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]

CMD ["node", "Server.js"]
