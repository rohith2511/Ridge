FROM node:22-alpine

WORKDIR /app

# Install dependencies (including tsx and vite for build & server runtime)
COPY package.json package-lock.json* ./
RUN npm ci

# Copy application source
COPY . .

# Build frontend bundle into dist/
RUN npm run build

ENV NODE_ENV=production
EXPOSE 3000

CMD ["npx", "tsx", "server.ts"]
