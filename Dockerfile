FROM node:22-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY . .
ENV HOST=0.0.0.0 PORT=3000 DATA_FILE=/app/data/studyroom.sqlite
EXPOSE 3000
CMD ["node", "server/main.js"]
