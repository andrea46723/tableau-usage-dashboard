FROM node:20-slim

WORKDIR /app

COPY package*.json ./
RUN npm ci --omit=dev

COPY . .

# Cloud Run injects PORT; default to 3000 for local Docker runs
ENV PORT=3000
EXPOSE 3000

CMD ["node", "server/index.js"]
