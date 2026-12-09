# services/api images. Build from the repository root:
#   docker build -f services/api/Dockerfile -t codeforge-api .                    (the API, port 4000)
#   docker build -f services/api/Dockerfile --target migrate -t codeforge-migrate .  (one-off migrations)
# The API also runs the BullMQ workers (emails, certificates, reminders, leaderboard rebuilds).

ARG NODE_IMAGE=node:24-alpine

FROM ${NODE_IMAGE} AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true
RUN corepack enable
WORKDIR /repo

# ---------------------------------------------------------------------------
FROM base AS build
# The same first layers as infra/docker/next.Dockerfile, so dependencies are installed once.
COPY . .
RUN pnpm install --frozen-lockfile
# prisma generate reads prisma.config.ts, which requires a URL; nothing connects during the build.
# The real value comes from the environment at run time (and overrides this in `migrate`).
ENV DATABASE_URL=postgresql://build:build@localhost:5432/build
RUN pnpm turbo run build --filter=@codeforge/api...
# Self-contained production folder with only runtime dependencies.
RUN pnpm --filter @codeforge/api deploy --prod --legacy /out

# ---------------------------------------------------------------------------
# `prisma migrate deploy`: applies pending migrations and exits. Run before each API release.
FROM build AS migrate
ENV NODE_ENV=production
WORKDIR /repo/packages/db
USER node
CMD ["pnpm", "exec", "prisma", "migrate", "deploy"]

# ---------------------------------------------------------------------------
FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /out ./
USER node
EXPOSE 4000
HEALTHCHECK --interval=15s --timeout=3s --retries=5 CMD wget -qO- http://127.0.0.1:4000/health || exit 1
CMD ["node", "dist/main.js"]
