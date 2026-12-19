FROM node:24-alpine
WORKDIR /srv
COPY package*.json ./
RUN npm ci --omit=dev --no-fund --no-audit
COPY server ./server
COPY dist/release/web ./dist/release/web
RUN mkdir -p /var/lib/penggeju && chown node:node /var/lib/penggeju && chmod 700 /var/lib/penggeju
ENV PORT=8787 PG_DATA_DIR=/var/lib/penggeju
USER node
EXPOSE 8787
CMD ["node", "server/index.js", "--release"]
