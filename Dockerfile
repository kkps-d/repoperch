# syntax=docker/dockerfile:1
FROM node:24-bookworm-slim AS dependencies
WORKDIR /app
RUN npm install -g pnpm@12.31.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/contracts/package.json packages/contracts/
COPY packages/discovery/package.json packages/discovery/
COPY packages/server/package.json packages/server/

FROM dependencies AS production
RUN pnpm install --frozen-lockfile --prod

FROM dependencies AS build-tools
RUN pnpm install --frozen-lockfile
FROM build-tools AS frontend
COPY . .
RUN pnpm exec vite build

# Disposable integration fixture. No host filesystem mounts or real credentials.
FROM build-tools AS agent-build
COPY packages/ ./packages/
COPY scripts/ ./scripts/
COPY deploy/ ./deploy/
RUN node scripts/package-agent.ts && cp release/repoperch-agent-linux-$(node -p process.arch) /app/agent

FROM debian:trixie-slim AS agent-test
COPY --from=agent-build /app/agent /usr/local/bin/agent
RUN apt-get update && apt-get install -y --no-install-recommends git && git --no-lazy-fetch --version \
    && git init -b main /sample && echo initial >/sample/hello.txt \
    && git -C /sample add hello.txt && git -C /sample -c user.name=Fixture -c user.email=fixture@example.invalid commit -m initial \
    && echo changed >/sample/hello.txt && chown -R 1000:1000 /sample
USER 1000:1000
ENV REPOPERCH_AGENT_DATA=/tmp/state
CMD ["sleep", "infinity"]

FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
    && rm -rf /var/lib/apt/lists/* && install -d -m 700 -o node -g node /data
WORKDIR /app
COPY --from=production /app/node_modules ./node_modules
COPY --from=frontend /app/dist ./dist
COPY packages/contracts/ ./packages/contracts/
COPY packages/gateway/ ./packages/gateway/
COPY package.json .
ENV NODE_ENV=production REPOPERCH_DATA=/data REPOPERCH_BIND=0.0.0.0
USER node
EXPOSE 4317 4318
HEALTHCHECK --interval=20s --timeout=5s --start-period=15s --retries=3 \
    CMD ["node", "packages/gateway/healthcheck.ts"]
ENTRYPOINT ["node", "packages/gateway/cli.ts"]
CMD ["start"]
