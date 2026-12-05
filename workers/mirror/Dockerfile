FROM node:22-slim
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund
COPY *.mjs ./
RUN rm -f *.test.mjs .count.mjs
ENV NODE_ENV=production
CMD ["node", "server.mjs"]
