FROM node:20-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY client ./client
COPY server ./server
COPY shared ./shared
ENV PORT=3000
EXPOSE 3000
CMD ["node", "server/server.js"]
