FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends chromium fonts-noto-color-emoji ca-certificates curl && rm -rf /var/lib/apt/lists/*
WORKDIR /app
# Open fonts (OFL) at a fixed version, checked by content.
RUN mkdir fonts && base=https://raw.githubusercontent.com/google/fonts/ba5b6e57f9ba58c967fbe54dafb5eaa12fcc77c9/ofl \
 && curl -fsSL -o fonts/NotoSerifKR.ttf "$base/notoserifkr/NotoSerifKR%5Bwght%5D.ttf" \
 && for w in Light Regular Bold; do curl -fsSL -o fonts/IBMPlexSansKR-$w.ttf "$base/ibmplexsanskr/IBMPlexSansKR-$w.ttf"; done \
 && curl -fsSL -o fonts/Hahmlet.ttf "$base/hahmlet/Hahmlet%5Bwght%5D.ttf" \
 && for f in blackhansans/BlackHanSans-Regular dohyeon/DoHyeon-Regular gaegu/Gaegu-Regular gaegu/Gaegu-Bold gowunbatang/GowunBatang-Regular gowunbatang/GowunBatang-Bold gowundodum/GowunDodum-Regular jua/Jua-Regular nanummyeongjo/NanumMyeongjo-Regular nanummyeongjo/NanumMyeongjo-Bold nanummyeongjo/NanumMyeongjo-ExtraBold nanumpenscript/NanumPenScript-Regular songmyung/SongMyung-Regular; do curl -fsSL -o fonts/${f#*/}.ttf "$base/$f.ttf" || exit 1; done \
 && printf '%s\n' \
 '31960809284026681774a8e52dc19ebcad26cf69b0ad9d560f288296fbb52739  fonts/BlackHanSans-Regular.ttf' \
 '35644be7f28e0a68a447b1f7af351dcde5674b870f24f7b5f43e26d00b4ab653  fonts/DoHyeon-Regular.ttf' \
 'aa52c98336f7c62e2896fc8b12b56a75d5b476d88a2f104b0980f4f7ce0adfc3  fonts/Gaegu-Regular.ttf' \
 'cc38a4af9506a45254d1ce07c589ec473d9e5f0be319e5a77b17c214903f8c1c  fonts/Gaegu-Bold.ttf' \
 '466c593e7147412e748af4856d5ad14709b5a860bdf62b9c2546f2c5874e9849  fonts/GowunBatang-Regular.ttf' \
 'dbfcaa646e5831e7478524924f02906f550285a5050699b4e38c9950b3ec4b94  fonts/GowunBatang-Bold.ttf' \
 'a6e457933227483a11758fd0947bc74422a106d46f0bf057fdaa5af94a30067d  fonts/GowunDodum-Regular.ttf' \
 '769677aef240bfc3b9965f2b50748075bff885e6c6992fc591a3fb268279f898  fonts/Jua-Regular.ttf' \
 '7ed9e8653a8ed04285d51dc343ffea6eb3d9c73afc27383ea8929ee4ffd03205  fonts/NanumMyeongjo-Regular.ttf' \
 'bc9ed8e60d93fe6db054b8fb988481b625f2eef8cb2317ad0e9834681b8fe3f3  fonts/NanumMyeongjo-Bold.ttf' \
 '60c0077fce069ba90ae97c0a3679f6eb3712e0ca637bdd0c15b72d335ec46db7  fonts/NanumMyeongjo-ExtraBold.ttf' \
 '6f0d1ab29c7894010dc88831fb7a0a51edb79136e450344183de5b1a8b52bd43  fonts/NanumPenScript-Regular.ttf' \
 '7f90ab20250911560212cc5819c7b205f9c6644bb96b65095d89fcae096bbf58  fonts/SongMyung-Regular.ttf' \
 '892bffe530255770a7435226154a02f519055ff6bedf64254f37f21d15a59279  fonts/Hahmlet.ttf' \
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
