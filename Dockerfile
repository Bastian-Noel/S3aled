# One image: the site and its API. No native module, so one build serves every processor.
FROM --platform=$BUILDPLATFORM node:22-alpine AS build
WORKDIR /app
RUN corepack enable
COPY . .
RUN pnpm install --frozen-lockfile && pnpm build && pnpm bundle

FROM node:22-alpine
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8080 PUBLIC_URL=http://localhost:8080 WEB_ROOT=/app/web DATA_DIR=/data
WORKDIR /app
COPY --from=build /app/release /app
# Database, secrets, backups, and the files kept on the server's disk.
RUN mkdir /data && chown node:node /data
VOLUME /data
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD wget -qO /dev/null http://127.0.0.1:8080/health || exit 1
CMD ["node", "server.mjs"]
