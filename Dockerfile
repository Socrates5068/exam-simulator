# Stage 1: build the React frontend
FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY index.html vite.config.ts tsconfig.json ./
COPY src ./src
RUN npm run build

# Stage 2: runtime. Data goes to SQLite (built into Node) unless DATABASE_URL points to Postgres.
FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=3000 BANK_DIR=/app/question-bank DATA_DIR=/app/data
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts
COPY server ./server
COPY scripts ./scripts
COPY question-bank ./question-bank
COPY --from=build /app/dist ./dist
EXPOSE 3000
CMD ["node", "--disable-warning=ExperimentalWarning", "server/index.js"]
