FROM node:22-slim AS build
WORKDIR /app

# better-sqlite3 needs a build toolchain to compile.
RUN apt-get update && \
    apt-get install -y --no-install-recommends python3 make g++ && \
    rm -rf /var/lib/apt/lists/*

COPY package*.json ./
RUN npm ci

COPY tsconfig.json ./
COPY src ./src
RUN npx tsc

# Drop dev deps for the runtime image.
RUN npm prune --omit=dev


FROM node:22-slim AS runtime
WORKDIR /app

ENV NODE_ENV=production \
    DATA_DIR=/data \
    PORT=8080

COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package*.json ./
COPY public ./public
COPY src/views ./dist/views
COPY src/sql ./dist/sql

VOLUME /data
EXPOSE 8080

CMD ["node", "dist/server.js"]
