import {existsSync, mkdirSync, writeFileSync} from 'node:fs';
import {AwsClient} from 'aws4fetch';
import {cert, initializeApp} from 'firebase-admin/app';
import {getAuth} from 'firebase-admin/auth';
import {getFirestore} from 'firebase-admin/firestore';
import {getStorage} from 'firebase-admin/storage';
import {planDocs, planFiles} from './plan.mjs';

/**
 * Carries out a teacher's request to delete the whole account.
 *   node scripts/purge-teacher/run.mjs <uid>                      list only; writes output/purge/<uid>.json, changes nothing
 *   node scripts/purge-teacher/run.mjs <uid> --delete=<email> --expect=<documents>.<files>
 * Deleting needs all of: a waiting request in /admin/berry-account, the teacher's email typed out, and the counts of the
 * list that was reviewed. It cannot be undone. The Supabase copy follows by itself (the mirror deletes what Firestore deletes).
 */
if (existsSync('.env.local')) process.loadEnvFile('.env.local');
const [uid, ...flags] = process.argv.slice(2), flag = name => flags.find(item => item.startsWith(`--${name}=`))?.split('=').slice(1).join('=');
const stop = message => {console.error(message); process.exit(1);};
if (!uid || uid.startsWith('--') || !/^[\w-]{6,128}$/.test(uid)) stop('Usage: node scripts/purge-teacher/run.mjs <uid> [--delete=<email> --expect=<documents>.<files>]');

const emulated = !!process.env.FIRESTORE_EMULATOR_HOST, raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
const projectId = emulated ? process.env.GCLOUD_PROJECT : process.env.FIREBASE_PROJECT_ID ?? process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
initializeApp({...(!emulated && raw ? {credential: cert(JSON.parse(raw))} : {}), projectId, storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET});
const db = getFirestore();

const user = (await db.doc(`users/${uid}`).get()).data(), request = (await db.doc(`accountDeletionRequests/${uid}`).get()).data();
if (!user) stop('No such account.');
if (user.role !== 'teacher') stop(`Only a teacher account can be purged (this one is ${user.role}).`);

async function readAll() {
  const docs = [];
  async function walk(collection) {
    // listDocuments also returns documents that exist only as a parent of others.
    const refs = await collection.listDocuments();
    for (let i = 0; i < refs.length; i += 200) {
      const chunk = refs.slice(i, i + 200);
      for (const snap of await db.getAll(...chunk)) if (snap.exists) docs.push({path: snap.ref.path, data: snap.data()});
      for (const list of await Promise.all(chunk.map(ref => ref.listCollections()))) for (const child of list) await walk(child);
    }
  }
  for (const collection of await db.listCollections()) await walk(collection);
  return docs;
}

const r2 = process.env.R2_ACCOUNT_ID && !emulated ? new AwsClient({accessKeyId: process.env.R2_ACCESS_KEY_ID, secretAccessKey: process.env.R2_SECRET_ACCESS_KEY, service: 's3', region: 'auto'}) : null;
const r2Url = (bucket, path = '') => `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com/${bucket}/${path.split('/').map(encodeURIComponent).join('/')}`;
const unescape = text => text.replace(/&(amp|lt|gt|quot|apos);/g, (_, name) => ({amp: '&', lt: '<', gt: '>', quot: '"', apos: "'"})[name]);
async function r2Files(bucket) {
  const out = [];
  for (let token = ''; ;) {
    const response = await r2.fetch(`${r2Url(bucket)}?list-type=2${token && `&continuation-token=${encodeURIComponent(token)}`}`);
    if (!response.ok) throw new Error(`R2 list failed (${response.status})`);
    const xml = await response.text();
    for (const match of xml.matchAll(/<Key>([^<]*)<\/Key>/g)) out.push({path: unescape(match[1]), store: `r2:${bucket}`});
    token = unescape(/<NextContinuationToken>([^<]*)</.exec(xml)?.[1] ?? '');
    if (!token) return out;
  }
}
const buckets = [...new Set([process.env.R2_BUCKET, process.env.R2_ATTACHMENTS_BUCKET, process.env.R2_FILES_BUCKET].map(name => name?.trim()).filter(Boolean))];
if (!r2 && !emulated) stop('R2 settings are missing: the list would leave files behind.');
const docs = await readAll(), plan = planDocs(uid, docs);
const files = (await Promise.all([
  emulated && !process.env.FIREBASE_STORAGE_EMULATOR_HOST ? [] : getStorage().bucket().getFiles().then(([list]) => list.map(file => ({path: file.name, store: 'firebase'}))),
  ...(r2 ? buckets.map(r2Files) : []),
])).flat();
const {remove, review} = planFiles(plan, docs, files), paths = [...plan.owned.keys()], count = `${paths.length}.${remove.length}`;

const byCollection = {};
for (const path of paths) {const name = path.split('/').filter((_, i) => i % 2 === 0).join('/'); byCollection[name] = (byCollection[name] ?? 0) + 1;}
mkdirSync('output/purge', {recursive: true});
const report = `output/purge/${uid}.json`;
writeFileSync(report, JSON.stringify({uid, at: new Date().toISOString(), count, accounts: plan.accounts, byCollection, documents: Object.fromEntries(plan.owned), files: remove, review: {documents: plan.review, files: review}}, null, 1));
console.log(`Documents ${paths.length}, files ${remove.length}, sign-in accounts ${plan.accounts.length}. For a person to check: ${plan.review.length} documents, ${review.length} files.`);
console.table(byCollection);
console.log(`Full list: ${report}`);

const email = flag('delete');
if (email === undefined) {console.log(`Nothing was changed. To delete exactly this: --delete=<email> --expect=${count}`); process.exit(0);}
if (request?.status !== 'requested') stop('Stopped: this teacher has no waiting deletion request.');
if (!user.email || email !== user.email) stop('Stopped: the email does not match the account.');
if (flag('expect') !== count) stop(`Stopped: the list changed since it was reviewed (now ${count}). Look at it again.`);

// Files first: if this stops halfway, the documents that name the rest are still there and the command can be run again.
let done = 0;
for (const file of remove) {
  if (file.store === 'firebase') await getStorage().bucket().file(file.path).delete({ignoreNotFound: true});
  else {const response = await r2.fetch(r2Url(file.store.slice(3), file.path), {method: 'DELETE'}); if (!response.ok && response.status !== 404) throw new Error(`R2 delete failed (${response.status})`);}
  done++;
}
for (let i = 0; i < plan.accounts.length; i += 1000) {const result = await getAuth().deleteUsers(plan.accounts.slice(i, i + 1000)); if (result.failureCount) throw new Error(`${result.failureCount} sign-in accounts were not deleted; run again.`);}
// Reverse of how they were found: a document goes before the one it was found through, so a run that stopped halfway
// still finds the rest next time. The teacher's own account document goes last.
const last = `users/${uid}`, ordered = paths.filter(path => path !== last).reverse();
for (let i = 0; i < ordered.length; i += 400) {const batch = db.batch(); for (const path of ordered.slice(i, i + 400)) batch.delete(db.doc(path)); await batch.commit();}
const at = new Date().toISOString(), batch = db.batch();
batch.delete(db.doc(last));
batch.update(db.doc(`accountDeletionRequests/${uid}`), {status: 'done', updatedAt: at, updatedBy: 'purge-script', email: '', displayName: ''});
batch.create(db.collection('adminAudit').doc(), {actorUid: 'purge-script', action: 'account.purge', target: uid, kind: 'change', outcome: 'success', createdAt: at, details: {documents: paths.length, files: done, accounts: plan.accounts.length}});
await batch.commit();
console.log(`Deleted ${paths.length} documents, ${done} files, ${plan.accounts.length} sign-in accounts.`);
