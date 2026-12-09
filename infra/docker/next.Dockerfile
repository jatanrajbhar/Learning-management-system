# SITE, LEARN and ADMIN images (Next.js standalone server). Build from the repository root:
#   docker build -f infra/docker/next.Dockerfile --build-arg APP=learn \
#     --build-arg NEXT_PUBLIC_API_URL=https://api.webwrightacademy.com ... -t codeforge-learn .
# NEXT_PUBLIC_* values and the API address are fixed at build time; see README "Deployment".

ARG NODE_IMAGE=node:24-alpine

FROM ${NODE_IMAGE} AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true NEXT_TELEMETRY_DISABLED=1
RUN corepack enable
WORKDIR /repo

# ---------------------------------------------------------------------------
FROM base AS build
# Copy and install first, before any build argument: this layer is then identical for all four
# images (and the API's), so the dependencies are installed and stored only once.
COPY . .
RUN pnpm install --frozen-lockfile
ARG APP
# Where the app's server reaches the API inside the Docker network (the /api rewrite).
ARG API_INTERNAL_URL=http://api:4000
ARG NEXT_PUBLIC_API_URL
ARG NEXT_PUBLIC_SITE_URL
ARG NEXT_PUBLIC_LEARN_URL
ARG NEXT_PUBLIC_TURNSTILE_SITE_KEY=
ARG NEXT_PUBLIC_UMAMI_SCRIPT_URL=
ARG NEXT_PUBLIC_UMAMI_WEBSITE_ID=
ARG NEXT_PUBLIC_SOCIAL_LINKEDIN=
ARG NEXT_PUBLIC_SOCIAL_YOUTUBE=
ARG LIVEKIT_PUBLIC_URL=
ENV API_INTERNAL_URL=$API_INTERNAL_URL \
    NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL \
    NEXT_PUBLIC_SITE_URL=$NEXT_PUBLIC_SITE_URL \
    NEXT_PUBLIC_LEARN_URL=$NEXT_PUBLIC_LEARN_URL \
    NEXT_PUBLIC_TURNSTILE_SITE_KEY=$NEXT_PUBLIC_TURNSTILE_SITE_KEY \
    NEXT_PUBLIC_UMAMI_SCRIPT_URL=$NEXT_PUBLIC_UMAMI_SCRIPT_URL \
    NEXT_PUBLIC_UMAMI_WEBSITE_ID=$NEXT_PUBLIC_UMAMI_WEBSITE_ID \
    NEXT_PUBLIC_SOCIAL_LINKEDIN=$NEXT_PUBLIC_SOCIAL_LINKEDIN \
    NEXT_PUBLIC_SOCIAL_YOUTUBE=$NEXT_PUBLIC_SOCIAL_YOUTUBE \
    LIVEKIT_PUBLIC_URL=$LIVEKIT_PUBLIC_URL \
    NEXT_OUTPUT=standalone \
    NODE_ENV=production
RUN test -n "$APP" || (echo "Pass --build-arg APP=site|learn|admin" && exit 1)
RUN pnpm turbo run build --filter=@codeforge/${APP}

# ---------------------------------------------------------------------------
FROM ${NODE_IMAGE} AS runtime
ARG APP
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
WORKDIR /app
# The standalone folder mirrors the monorepo: apps/<app>/server.js plus the packages it needs.
COPY --from=build --chown=node:node /repo/apps/${APP}/.next/standalone ./
COPY --from=build --chown=node:node /repo/apps/${APP}/.next/static ./apps/${APP}/.next/static
WORKDIR /app/apps/${APP}
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=3s --retries=5 \
  CMD wget -qO /dev/null http://127.0.0.1:3000/robots.txt || wget -qO /dev/null http://127.0.0.1:3000/login || exit 1
CMD ["node", "server.js"]
