# Keep this base in sync with .node-version.
FROM node:24.22.3-bookworm-slim
WORKDIR /app
RUN apt-get update \
    && apt-get install -y --no-install-recommends tini util-linux \
    && rm -rf /var/lib/apt/lists/* \
    && install -d -m 755 /app/apps/api/src /app/packages/contracts
COPY --chmod=644 .node-version package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY --chmod=644 apps/api/package.json apps/api/
RUN test "$(node -p 'process.versions.node')" = "$(cat .node-version)" \
    && npm install --global "$(node -p 'require("./package.json").packageManager')" \
    && pnpm --filter tinybos --filter @tinybos/api install --frozen-lockfile \
    && npm cache clean --force
COPY --chmod=644 apps/api/src/*.ts apps/api/src/
COPY --chmod=644 packages/contracts/*.ts packages/contracts/package.json packages/contracts/
COPY --chmod=755 deploy/fly/start.sh /usr/local/bin/tinybos-start
# Runtime uses the frozen image dependencies and never runs an install.
ENV HOME=/home/node HOST=0.0.0.0 PORT=8787 AIRCRAFT_PROVIDER=off WEATHER_PROVIDER=off
ENV pnpm_config_verify_deps_before_run=false
EXPOSE 8787
HEALTHCHECK --interval=15s --timeout=5s --start-period=15s CMD node -e 'fetch("http://127.0.0.1:" + process.env.PORT + "/api/v1/health", { signal: AbortSignal.timeout(3500) }).then(r => { if (!r.ok) process.exitCode = 1; }).catch(() => { process.exitCode = 1; })'
ENTRYPOINT ["/usr/bin/tini", "-sg", "--", "/usr/local/bin/tinybos-start"]
CMD ["pnpm", "api"]
