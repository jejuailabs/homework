export type UploadTransfer = {uploadId: string; path: string; uploadUrl: string; uploadHeaders: Record<string, string>; alreadyUploaded?: boolean; thumbnail?: {uploadUrl: string; uploadHeaders: Record<string, string>; alreadyUploaded?: boolean}};
export const UPLOAD_STALL_MS = 60_000;
export class UploadTransferError extends Error {constructor(public code: string) {super(code);}}

/** Network retries resume the same server reservation, never a new quota charge. */
export const isR2UploadUrl = (url: string) => {try {return new URL(url).hostname.endsWith('.r2.cloudflarestorage.com');} catch {return false;}};

/**
 * If the browser cannot reach R2 (a school network blocking it), the server checks the R2 address it signed and hands
 * out a Firebase address for the same file. `null` = the file already reached R2.
 */
export async function r2Fallback(url: string, size: number, contentType: string, signal?: AbortSignal): Promise<string | null> {
  const response = await fetch('/api/uploads/r2-fallback', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({url, size, contentType}), signal});
  if (!response.ok) throw new UploadTransferError('UPLOAD_NETWORK');
  const data = await response.json() as {uploadUrl?: string; done?: boolean};
  return data.done ? null : data.uploadUrl!;
}

/** One plain PUT (R2 or a signed Firebase address) that moves to Firebase when R2 is unreachable. */
export async function putFile(url: string, headers: Record<string, string>, body: Blob, signal?: AbortSignal): Promise<Response> {
  const send = (target: string) => fetch(target, {method: 'PUT', headers, body, signal});
  if (!isR2UploadUrl(url)) return send(url);
  for (let attempt = 0; attempt < 2; attempt++) {
    try {return await send(url);} catch (error) {if (signal?.aborted) throw error;}
  }
  const fallback = await r2Fallback(url, body.size, headers['Content-Type'] ?? headers['content-type'] ?? '', signal);
  return fallback === null ? new Response(null, {status: 200}) : send(fallback);
}

/** Filled in while a file is sent, so a failure log can say where it was going and whether the R2 detour was tried. */
export type TransferTrace = {store?: 'r2' | 'firebase' | 'r2-fallback'; fallback?: 'used' | 'failed'};

export async function sendUpload(transfer: UploadTransfer, file: File, onProgress: (fraction: number) => void, signal?: AbortSignal, trace: TransferTrace = {}) {
  if (transfer.alreadyUploaded) {onProgress(1); return;}
  trace.store = isR2UploadUrl(transfer.uploadUrl) ? 'r2' : 'firebase';
  if (isR2UploadUrl(transfer.uploadUrl)) {
    // R2 takes the whole file in one signed PUT (no resumable session): retry it, then fall back to Firebase.
    for (let attempt = 0; attempt < 2; attempt++) {
      try {await putOnce(transfer.uploadUrl, transfer.uploadHeaders, file, onProgress, signal); onProgress(1); return;}
      catch (error) {if (signal?.aborted || !['UPLOAD_NETWORK', 'UPLOAD_TIMEOUT'].includes((error as UploadTransferError).code)) throw error;}
    }
    trace.store = 'r2-fallback';
    const fallback = await r2Fallback(transfer.uploadUrl, file.size, transfer.uploadHeaders['Content-Type'] ?? file.type, signal).catch(error => {trace.fallback = 'failed'; throw error;});
    trace.fallback = 'used';
    if (fallback === null) {onProgress(1); return;}
    transfer = {...transfer, uploadUrl: fallback};
  }
  let offset = 0;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await new Promise<void>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        const abort = () => xhr.abort();
        // A slow phone network may need several minutes for a 3-minute video, so only
        // a stalled transfer (no bytes accepted for a while) counts as a timeout.
        let stalled = false, idle: ReturnType<typeof setTimeout> | undefined;
        const watch = () => {clearTimeout(idle); idle = setTimeout(() => {stalled = true; xhr.abort();}, UPLOAD_STALL_MS);};
        const finish = (error?: UploadTransferError) => {clearTimeout(idle); signal?.removeEventListener('abort', abort); error ? reject(error) : resolve();};
        xhr.open('PUT', transfer.uploadUrl);
        for (const [key, value] of Object.entries(transfer.uploadHeaders)) xhr.setRequestHeader(key, value);
        xhr.setRequestHeader('Content-Range', `bytes ${offset}-${file.size - 1}/${file.size}`);
        xhr.upload.onprogress = event => {watch(); if (event.lengthComputable) onProgress((offset + event.loaded) / file.size);};
        xhr.onload = () => finish(xhr.status >= 200 && xhr.status < 300 ? undefined : new UploadTransferError(`UPLOAD_HTTP_${xhr.status}`));
        xhr.onerror = () => finish(new UploadTransferError('UPLOAD_NETWORK'));
        xhr.ontimeout = () => finish(new UploadTransferError('UPLOAD_TIMEOUT'));
        xhr.onabort = () => finish(new UploadTransferError(stalled ? 'UPLOAD_TIMEOUT' : 'UPLOAD_CANCELLED'));
        signal?.addEventListener('abort', abort, {once: true});
        if (signal?.aborted) {finish(new UploadTransferError('UPLOAD_CANCELLED')); return;}
        watch(); xhr.send(file.slice(offset));
      });
      onProgress(1); return;
    } catch (error) {
      if (attempt === 2 || signal?.aborted || !['UPLOAD_NETWORK', 'UPLOAD_TIMEOUT'].includes((error as UploadTransferError).code)) throw error;
      const response = await fetch(transfer.uploadUrl, {method: 'PUT', headers: {'Content-Range': `bytes */${file.size}`}, signal});
      if (response.ok) {onProgress(1); return;}
      if (response.status !== 308) throw error;
      const range = response.headers.get('Range'); offset = range ? Number(range.split('-').at(-1)) + 1 : 0;
    }
  }
}
function putOnce(url: string, headers: Record<string, string>, file: Blob, onProgress: (fraction: number) => void, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest(), abort = () => xhr.abort();
    let stalled = false, idle: ReturnType<typeof setTimeout> | undefined;
    const watch = () => {clearTimeout(idle); idle = setTimeout(() => {stalled = true; xhr.abort();}, UPLOAD_STALL_MS);};
    const finish = (error?: UploadTransferError) => {clearTimeout(idle); signal?.removeEventListener('abort', abort); error ? reject(error) : resolve();};
    xhr.open('PUT', url);
    for (const [key, value] of Object.entries(headers)) xhr.setRequestHeader(key, value);
    xhr.upload.onprogress = event => {watch(); if (event.lengthComputable) onProgress(event.loaded / file.size);};
    xhr.onload = () => finish(xhr.status >= 200 && xhr.status < 300 ? undefined : new UploadTransferError(`UPLOAD_HTTP_${xhr.status}`));
    xhr.onerror = () => finish(new UploadTransferError('UPLOAD_NETWORK'));
    xhr.ontimeout = () => finish(new UploadTransferError('UPLOAD_TIMEOUT'));
    xhr.onabort = () => finish(new UploadTransferError(stalled ? 'UPLOAD_TIMEOUT' : 'UPLOAD_CANCELLED'));
    signal?.addEventListener('abort', abort, {once: true});
    if (signal?.aborted) {finish(new UploadTransferError('UPLOAD_CANCELLED')); return;}
    watch(); xhr.send(file);
  });
}
export async function discardUpload(url: string) {
  // keepalive also lets a dialog close cancel its staged upload. Failed deletion
  // remains server-visible for scheduled retry instead of silently freeing quota.
  const response = await fetch(url, {method: 'DELETE', keepalive: true});
  if (!response.ok) throw new UploadTransferError('UPLOAD_CLEANUP');
}
