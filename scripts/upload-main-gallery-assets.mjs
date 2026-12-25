import {randomUUID} from 'node:crypto';
import {readFile, readdir, writeFile} from 'node:fs/promises';
import {dirname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

// Uploads the home page gallery art (finished .webp files, sent as they are) to Firebase Storage.
// Images never ship through git or the Vercel deploy. Files are cached for a year: change art => new PREFIX.
//   node scripts/upload-main-gallery-assets.mjs --source <folder> --env <path to .env.local> [--upload]
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const releasePath = resolve(root, 'src/data/main-gallery-storage.json');
const PREFIX = 'branding/main-gallery/v1';

const args = process.argv.slice(2);
const option = name => {const index = args.indexOf(name); return index >= 0 ? args[index + 1] : undefined;};
const source = option('--source'), envPath = option('--env'), upload = args.includes('--upload');
if (!source) throw new Error('Pass --source <folder>.');

const names = (await readdir(source)).filter(name => /^[a-z0-9-]+\.webp$/.test(name));
const files = await Promise.all(names.map(async name => ({remote: `${PREFIX}/${name}`, bytes: await readFile(resolve(source, name))})));
console.log(`${files.length} files, ${(files.reduce((s, f) => s + f.bytes.length, 0) / 1024).toFixed(0)} KB -> ${PREFIX}`);
if (!upload) process.exit(0);

if (envPath) process.loadEnvFile(envPath);
const admin = await import('firebase-admin/app'), storage = await import('firebase-admin/storage');
const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
if (!raw) throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON is not set.');
const bucketName = process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET || process.env.FIREBASE_STORAGE_BUCKET;
if (!bucketName) throw new Error('Storage bucket is not set.');
const app = admin.initializeApp({credential: admin.cert(JSON.parse(raw)), storageBucket: bucketName}, 'main-gallery-upload');
const bucket = storage.getStorage(app).bucket(bucketName);
let downloadToken = randomUUID();
try {downloadToken = JSON.parse(await readFile(releasePath, 'utf8')).downloadToken || downloadToken;} catch {}
await Promise.all(files.map(file => bucket.file(file.remote).save(file.bytes, {resumable: false, metadata: {contentType: 'image/webp', cacheControl: 'public,max-age=31536000,immutable', metadata: {firebaseStorageDownloadTokens: downloadToken}}})));
await writeFile(releasePath, JSON.stringify({bucket: bucketName, prefix: PREFIX, downloadToken}, null, 2) + '\n');
console.log('Uploaded. Wrote src/data/main-gallery-storage.json');
