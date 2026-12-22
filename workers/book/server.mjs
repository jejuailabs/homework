import {createServer} from 'node:http';
import {initializeApp} from 'firebase-admin/app';
import {getFirestore} from 'firebase-admin/firestore';
import {getStorage} from 'firebase-admin/storage';
import {processBook} from './processor.mjs';
const app = initializeApp({projectId: process.env.GOOGLE_CLOUD_PROJECT, storageBucket: process.env.BOOK_STORAGE_BUCKET});
const tools = {db: getFirestore(app), bucket: getStorage(app).bucket(), chrome: process.env.CHROME_PATH || '/usr/bin/chromium', fontFolder: process.env.FONT_FOLDER || '/app/fonts'};
createServer(async (request, response) => {
  if (request.method === 'GET' && request.url === '/health') {response.writeHead(200).end('ok'); return;}
  if (request.method !== 'POST' || request.url !== '/process') {response.writeHead(404).end(); return;}
  try {
    let raw = '';
    for await (const chunk of request) {raw += chunk; if (raw.length > 1024) {response.writeHead(413).end(); return;}}
    const {jobId, version} = JSON.parse(raw);
    if (typeof jobId !== 'string' || !Number.isInteger(version) || version < 0) throw Error('BAD_INPUT');
    response.writeHead(200).end(await processBook(tools, jobId, version));
  } catch (error) {
    console.error('book task stopped', {code: error.code || 'INTERNAL'});
    response.writeHead(error.retryable ? 503 : 400).end('stopped');
  }
}).listen(Number(process.env.PORT || 8080), '0.0.0.0');
