# Stage 1: build the Angular app, and bundle the server into one file
FROM node:26-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33 AS build
WORKDIR /app

COPY package*.json ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY web/package.json web/
RUN npm ci && npm cache clean --force

COPY . .
RUN npm run build

# Stage 2: Node without any packages. The container runs with a read-only rootfs;
# the server only writes to /data.
FROM node:26-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33
ENV NODE_ENV=production
WORKDIR /app

COPY --from=build /app/web/dist web/dist
COPY --from=build /app/server/dist server/dist
COPY --from=build /app/server/migrations server/migrations

# A new volume mounted here gets this owner
RUN mkdir /data && chown node:node /data
USER node

EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s CMD wget -q --spider http://127.0.0.1:8080/api/health || exit 1
CMD ["node", "server/dist/main.js"]
