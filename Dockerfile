FROM oven/bun:1-debian AS packages
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

FROM node:22-bookworm-slim
WORKDIR /app
COPY --from=packages /app/node_modules ./node_modules
COPY . .
RUN node node_modules/vite/bin/vite.js build
ENV NODE_ENV=production
USER node
EXPOSE 3000
# Without npm in between, the app itself gets the stop signal and can finish its work.
CMD ["node", "--import", "tsx", "server.ts"]
