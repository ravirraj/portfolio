# syntax=docker/dockerfile:1

FROM node:24-alpine AS base
ENV NEXT_TELEMETRY_DISABLED=1
RUN corepack enable && corepack prepare pnpm@12.5.1 --activate
WORKDIR /app

FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

FROM base AS builder
ENV NODE_ENV=production
COPY --from=deps /app/node_modules ./node_modules
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml next.config.ts tsconfig.json eslint.config.mjs ./
COPY src ./src
COPY public ./public
COPY assistant ./assistant
RUN pnpm build

FROM node:24-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0 \
    PORT=3000 \
    EMBEDDING_PROVIDER=gemini

RUN addgroup --system --gid 1001 nodejs \
 && adduser --system --uid 1001 nextjs

COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
COPY --from=builder --chown=nextjs:nodejs /app/public ./public

# Explicitly include verified assistant knowledge index and hosted 768d embedding artifacts.
COPY --from=builder --chown=nextjs:nodejs /app/assistant/index/chunks.json ./assistant/index/chunks.json
COPY --from=builder --chown=nextjs:nodejs /app/assistant/index/manifest.json ./assistant/index/manifest.json
COPY --from=builder --chown=nextjs:nodejs /app/assistant/index/embeddings.gemini-embedding-001.bin ./assistant/index/embeddings.gemini-embedding-001.bin
COPY --from=builder --chown=nextjs:nodejs /app/assistant/index/embeddings-manifest.gemini-embedding-001.json ./assistant/index/embeddings-manifest.gemini-embedding-001.json

USER nextjs

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "server.js"]
