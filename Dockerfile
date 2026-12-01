FROM node:22-bookworm-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY . .
ENV NODE_ENV=production
ENV PORT=3000
ENV DATABASE_PATH=/data/hwm.db
EXPOSE 3000
CMD ["npm","start"]
