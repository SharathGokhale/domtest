# For container hosts (Koyeb, Google Cloud Run, Fly.io, an Oracle Cloud VM, ...).
FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY core ./core
COPY server ./server
COPY web ./web
ENV PORT=3000 DATA_SOURCE=auto
EXPOSE 3000
CMD ["node", "server/index.js"]
