# syntax=docker/dockerfile:1
FROM node:25-alpine AS deps
WORKDIR /app
# pnpm comes from corepack, at the version package.json's "packageManager" names.
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable pnpm
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

FROM deps AS build
ENV NEXT_TELEMETRY_DISABLED=1
COPY . .
# A new id per build: open pages notice a deploy and offer to reload (components/UpdateBanner.tsx).
RUN NEXT_PUBLIC_BUILD_ID="$(date +%s)" pnpm run build

FROM node:25-alpine AS run
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
RUN addgroup -S app && adduser -S app -G app
COPY --from=build --chown=app:app /app/.next/standalone ./
COPY --from=build --chown=app:app /app/.next/static ./.next/static
COPY --from=build --chown=app:app /app/public ./public
USER app
EXPOSE 3000
CMD ["node", "server.js"]
