FROM node:24-bookworm-slim AS base
WORKDIR /app
LABEL org.opencontainers.image.title="Mabel Core" \
      org.opencontainers.image.licenses="PolyForm-Noncommercial-1.0.0"
COPY package.json LICENSE THIRD_PARTY_NOTICES.md COMMERCIAL.md TRADEMARKS.md ./
COPY src ./src
COPY web ./web
RUN mkdir /data && chown node:node /data
ENV CORE_HOST=0.0.0.0 CORE_PORT=8137 CORE_DATA_DIR=/data
USER node
EXPOSE 8137

FROM base AS test
COPY test ./test
COPY demo ./demo
CMD ["node", "--test", "test/*.test.js"]

FROM base AS runtime
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD ["node", "-e", "fetch('http://127.0.0.1:8137/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node", "src/main.js"]
