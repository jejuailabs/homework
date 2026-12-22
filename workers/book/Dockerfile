FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends chromium ca-certificates curl && rm -rf /var/lib/apt/lists/*
WORKDIR /app
# Open fonts (OFL) at a fixed version, checked by content.
RUN mkdir fonts && base=https://raw.githubusercontent.com/google/fonts/ba5b6e57f9ba58c967fbe54dafb5eaa12fcc77c9/ofl \
 && curl -fsSL -o fonts/NotoSerifKR.ttf "$base/notoserifkr/NotoSerifKR%5Bwght%5D.ttf" \
 && for w in Light Regular Bold; do curl -fsSL -o fonts/IBMPlexSansKR-$w.ttf "$base/ibmplexsanskr/IBMPlexSansKR-$w.ttf"; done \
 && printf '%s\n' \
 '11f8d5de6f1b79195efba3828aaa2ec95c1178f5ae976fb23c8d53250a9938f3  fonts/NotoSerifKR.ttf' \
 'a44ebb467261e0bb02f5d5ce375ca5d675a70f8047fd8d4e8dc56add4be50c7b  fonts/IBMPlexSansKR-Light.ttf' \
 '53750379270312368cf7641901f43a98dd892e3d9d5798cf25cdc245c85c71c0  fonts/IBMPlexSansKR-Regular.ttf' \
 '9d82a8be5330f6d7b53121262867b402baca672eb69b852928f06d185d357f7d  fonts/IBMPlexSansKR-Bold.ttf' | sha256sum -c -
COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY *.mjs ./
# Copied from src/modules/class-book/print by scripts/deploy-book-worker.ps1.
COPY print ./print
ENV NODE_ENV=production
USER node
RUN node smoke.mjs
CMD ["node","server.mjs"]
