FROM node:22-slim

WORKDIR /app

RUN corepack enable && corepack prepare pnpm@10.34.3 --activate

COPY package.json pnpm-lock.yaml* ./
RUN pnpm install --frozen-lockfile || pnpm install --no-frozen-lockfile

COPY . .
RUN pnpm build

ENV NODE_ENV=production
ENV PORT=8443
ENV ARC_TRACK_DATA_DIR=/app/data

VOLUME ["/app/data"]
EXPOSE 8443

CMD ["node", "--experimental-strip-types", "server/index.ts"]
