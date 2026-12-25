import {randomUUID} from 'node:crypto';
import {readFile, readdir, writeFile} from 'node:fs/promises';
import {dirname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

// Uploads the 돌담 너머 미술관 photographs and its card picture
// to Firebase Storage. Images never ship through the Vercel deploy.
//   node scripts/upload-stone-exhibition-assets.mjs --source <folder of .webp files> --env <path to .env.local> [--upload]
// Without --upload it only lists what would be sent. --kit wall sends the one-wall rooms' pictures instead,
// --kit hall the drawer main screen, its clips and the courtyard/corridor photographs.
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const NAME = /^[a-z0-9-]+\.(webp|mp4)$/;

const args = process.argv.slice(2);
const option = name => {const index = args.indexOf(name); return index >= 0 ? args[index + 1] : undefined;};
const kit = option('--kit') ?? 'stone';
if (!['stone', 'wall', 'hall'].includes(kit)) throw new Error('--kit is stone, wall or hall.');
const releasePath = resolve(root, `src/data/${kit}-exhibition-storage.json`), PREFIX = `exhibition-modes/${kit}/v1`;
const source = option('--source'), envPath = option('--env'), upload = args.includes('--upload');
if (!source) throw new Error('Pass --source <folder of .webp files>.');

const files = (await readdir(resolve(source))).sort().map(name => {
  if (!NAME.test(name)) throw new Error(`Unexpected file: ${name}`);
  return {local: resolve(source, name), remote: `${PREFIX}/${name}`};
});
for (const file of files) {
  const bytes = await readFile(file.local);
  const clip = file.local.endsWith('.mp4');
  if (clip ? bytes.subarray(4, 8).toString('latin1') !== 'ftyp' : bytes.subarray(0, 4).toString('latin1') !== 'RIFF' || bytes.subarray(8, 12).toString('latin1') !== 'WEBP') throw new Error(`Not a WebP image or MP4 clip: ${file.local}`);
  file.type = clip ? 'video/mp4' : 'image/webp';
  file.bytes = bytes;
}
const total = files.reduce((sum, file) => sum + file.bytes.length, 0);
console.log(`${files.length} files, ${(total / 1048576).toFixed(1)} MB -> ${PREFIX}`);
if (!upload) process.exit(0);

if (envPath) process.loadEnvFile(envPath);
const admin = await import('firebase-admin/app'), storage = await import('firebase-admin/storage');
const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
if (!raw) throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON is not set.');
const bucketName = process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET || process.env.FIREBASE_STORAGE_BUCKET;
if (!bucketName) throw new Error('Storage bucket is not set.');
const app = admin.initializeApp({credential: admin.cert(JSON.parse(raw)), storageBucket: bucketName}, 'stone-exhibition-upload');
const bucket = storage.getStorage(app).bucket(bucketName);
let downloadToken = randomUUID();
try {downloadToken = JSON.parse(await readFile(releasePath, 'utf8')).downloadToken || downloadToken;} catch {}
for (const file of files) {
  await bucket.file(file.remote).save(file.bytes, {resumable: false, metadata: {contentType: file.type, cacheControl: 'public,max-age=31536000,immutable', metadata: {firebaseStorageDownloadTokens: downloadToken}}});
  process.stdout.write('.');
}
await writeFile(releasePath, JSON.stringify({ready: true, bucket: bucketName, prefix: PREFIX, downloadToken}, null, 2) + '\n');
console.log(`\nUploaded. Wrote ${releasePath}`);
