import {randomUUID} from 'node:crypto';
import {readFile, readdir, writeFile} from 'node:fs/promises';
import {dirname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

// Uploads pictures that never ship through the repository or the Vercel deploy to Firebase Storage.
//   node scripts/upload-class-apps-art.mjs --kit apps|coloring|wall --source <folder> --env <path to .env.local> [--upload]
// apps: the 교실 앱 card pictures (.webp). coloring: the built-in sheets (<name>.webp, <name>-s.webp, <name>.map). wall: pictures of the one-wall exhibition rooms.
// Without --upload it only lists what would be sent. The download token is kept, so addresses already handed out keep working.
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const KITS = {apps: {prefix: 'tools/class-apps/v1', data: 'class-apps-storage.json', name: /^[a-z0-9-]+\.webp$/}, coloring: {prefix: 'coloring/book/v1', data: 'coloring-book-storage.json', name: /^[a-z0-9-]+\.(webp|map)$/}, wall: {prefix: 'exhibition-modes/wall/v1', data: 'wall-exhibition-storage.json', name: /^[a-z0-9-]+\.webp$/}};
const args = process.argv.slice(2), option = name => {const index = args.indexOf(name); return index >= 0 ? args[index + 1] : undefined;};
const kit = KITS[option('--kit')], source = option('--source'), envPath = option('--env');
if (!kit || !source) throw new Error('Pass --kit apps|coloring|wall and --source <folder>.');

const files = [];
for (const name of (await readdir(resolve(source))).sort()) {
  if (!kit.name.test(name)) throw new Error(`Unexpected file: ${name}`);
  const bytes = await readFile(resolve(source, name)), webp = name.endsWith('.webp');
  if (webp ? bytes.subarray(0, 4).toString('latin1') !== 'RIFF' || bytes.subarray(8, 12).toString('latin1') !== 'WEBP' : bytes[0] !== 0x78) throw new Error(`Damaged file: ${name}`);
  files.push({name, bytes, type: webp ? 'image/webp' : 'application/octet-stream'});
}
console.log(`${files.length} files, ${(files.reduce((sum, file) => sum + file.bytes.length, 0) / 1048576).toFixed(1)} MB -> ${kit.prefix}`);
if (!args.includes('--upload')) process.exit(0);

if (envPath) process.loadEnvFile(envPath);
const admin = await import('firebase-admin/app'), storage = await import('firebase-admin/storage');
if (!process.env.FIREBASE_SERVICE_ACCOUNT_JSON) throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON is not set.');
const bucketName = process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET || process.env.FIREBASE_STORAGE_BUCKET;
if (!bucketName) throw new Error('Storage bucket is not set.');
const bucket = storage.getStorage(admin.initializeApp({credential: admin.cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON)), storageBucket: bucketName}, 'class-apps-upload')).bucket(bucketName);
const release = resolve(root, 'src/data', kit.data);
let before = {};
try {before = JSON.parse(await readFile(release, 'utf8'));} catch {}
const downloadToken = before.downloadToken || randomUUID();
const queue = [...files];
await Promise.all(Array.from({length: 6}, async () => {
  for (let file = queue.shift(); file; file = queue.shift()) {
    await bucket.file(`${kit.prefix}/${file.name}`).save(file.bytes, {resumable: false, metadata: {contentType: file.type, cacheControl: 'public,max-age=31536000,immutable', metadata: {firebaseStorageDownloadTokens: downloadToken}}});
    process.stdout.write('.');
  }
}));
await writeFile(release, JSON.stringify({...before, bucket: bucketName, prefix: kit.prefix, downloadToken}, null, 2) + '\n');
console.log(`\nUploaded. Wrote ${release}`);
