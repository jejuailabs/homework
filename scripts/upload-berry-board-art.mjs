import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {resolve, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import sharp from 'sharp';

// Cuts the generated Berry Board sheets into tool tiles and backdrops and uploads them to Firebase Storage.
// Files are immutable: for new art, raise the version in PREFIX here and in src/modules/tool-board/art.ts.
//   node scripts/upload-berry-board-art.mjs --source <folder with A1-A5.jpg, B1-B6.jpg> [--out <folder>] [--env <.env.local>] [--upload]
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PREFIX = 'tools/berry-board/v1', TILE = 320;
const SHEETS = {
  A1: ['timer', 'stopwatch', 'clock', 'dday', 'sounds', 'noise', 'draw', 'wheel', 'dice'],
  A2: ['coin', 'race', 'seats', 'scoreboard', 'bracket', 'manipulatives', 'matching', 'vote', 'canvas'],
  A3: ['memo', 'dictionary', 'board', 'sketchbook', 'notes', 'handwriting', 'speech-studio', 'qr', 'video'],
  A4: ['thermometer', 'ceremony', 'air', 'checklist', 'roles', 'neighborhood', 'report', 'ai-resource', 'ai-adapt'],
  A5: ['ai-feedback', 'ai-notice', 'ai-conference', 'ai-notes'],
};
const SCENES = {B1: 'canola', B2: 'sea', B3: 'orchard', B4: 'night', B5: 'snow', B6: 'field'};

const args = process.argv.slice(2);
const option = name => {const index = args.indexOf(name); return index >= 0 ? args[index + 1] : undefined;};
const source = option('--source'), out = option('--out'), envPath = option('--env');
if (!source) throw new Error('Pass --source <folder>.');

const files = [];
for (const [sheet, tools] of Object.entries(SHEETS)) {
  const file = resolve(source, `${sheet}.jpg`), {width} = await sharp(file).metadata(), cols = Math.sqrt(tools.length), step = width / cols;
  for (const [i, tool] of tools.entries()) {
    // A small inset keeps the neighbouring tile's colour out of the edge.
    const bytes = await sharp(file).extract({left: Math.round((i % cols) * step) + 5, top: Math.round(Math.floor(i / cols) * step) + 5, width: Math.floor(step) - 10, height: Math.floor(step) - 10}).resize(TILE, TILE).webp({quality: 86}).toBuffer();
    files.push({remote: `${PREFIX}/tool/${tool}.webp`, bytes});
  }
}
for (const [sheet, scene] of Object.entries(SCENES)) {
  const file = resolve(source, `${sheet}.jpg`);
  files.push({remote: `${PREFIX}/scene/${scene}.webp`, bytes: await sharp(file).resize(1920, 1080).webp({quality: 84}).toBuffer()});
  files.push({remote: `${PREFIX}/scene/${scene}-small.webp`, bytes: await sharp(file).resize(320, 180).webp({quality: 80}).toBuffer()});
}
if (out) for (const file of files) {const path = resolve(out, file.remote); await mkdir(dirname(path), {recursive: true}); await writeFile(path, file.bytes);}
const kb = list => (list.reduce((sum, file) => sum + file.bytes.length, 0) / 1024).toFixed(0);
console.log(`${files.length} files, tools ${kb(files.filter(f => f.remote.includes('/tool/')))} KB, scenes ${kb(files.filter(f => f.remote.includes('/scene/')))} KB`);
if (!args.includes('--upload')) process.exit(0);

if (envPath) process.loadEnvFile(envPath);
const admin = await import('firebase-admin/app'), storage = await import('firebase-admin/storage');
const code = await readFile(resolve(root, 'src/modules/my-space/berry.ts'), 'utf8'), [, bucketName, token] = code.match(/BERRY_STORAGE = \{bucket: '([^']+)'.*token: '([^']+)'/) ?? [];
if (!token || !process.env.FIREBASE_SERVICE_ACCOUNT_JSON) throw new Error('The berry storage line or FIREBASE_SERVICE_ACCOUNT_JSON is missing.');
const bucket = storage.getStorage(admin.initializeApp({credential: admin.cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON)), storageBucket: bucketName})).bucket(bucketName);
for (const file of files) {
  const [exists] = await bucket.file(file.remote).exists();
  if (exists) {console.log('kept', file.remote); continue;}
  await bucket.file(file.remote).save(file.bytes, {resumable: false, metadata: {contentType: 'image/webp', cacheControl: 'public,max-age=31536000,immutable', metadata: {firebaseStorageDownloadTokens: token}}});
}
console.log('Uploaded.');
