# The party server and the built game, for a small private host. See HOSTING.md.
FROM node:24-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY src ./src
COPY server/*.mjs ./server/
COPY --from=build /app/dist ./dist
USER node
EXPOSE 8080
CMD ["node", "--import", "tsx", "server/party.mjs"]
