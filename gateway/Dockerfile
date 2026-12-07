# Build from the repository root: docker build -f gateway/Dockerfile .
ARG BUN_VERSION=1.4.5
FROM oven/bun:${BUN_VERSION}-debian
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/* \
  && install -d -m 0700 -o bun -g bun /data
WORKDIR /app
COPY package.json bun.lock ./
COPY client/package.json client/
COPY gateway/package.json gateway/
RUN bun install --frozen-lockfile --production --linker hoisted --filter @napplet-print-portal/gateway \
  && bun pm cache rm
COPY gateway/src gateway/src
COPY client/src client/src
COPY napplet/src/*.ts napplet/src/
COPY website/src/theme.css website/src/theme-dark.css website/src/
RUN chmod a+r package.json gateway/package.json client/package.json \
  && chmod -R a+rX gateway/src client/src napplet/src website/src
ENV NODE_ENV=production
USER bun
VOLUME /data
ENTRYPOINT ["bun", "/app/gateway/src/cli.ts", "--data-dir", "/data"]
