/** Whether an answer has something a room can hang, as the teacher's list shows it. The server checks again. */
type Upload = {contentType: string; thumbnailUrl?: string; removed?: boolean};
const PICTURES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];
export function homeworkSendable(uploads: Upload[] | undefined): 'ok' | 'none' | 'removed' {
  const media = (uploads ?? []).filter(upload => PICTURES.includes(upload.contentType) || upload.contentType.startsWith('video/'));
  if (media.some(upload => upload.removed)) return 'removed';
  // A video without a poster is still being processed.
  return media.some(upload => !upload.contentType.startsWith('video/') || upload.thumbnailUrl) ? 'ok' : 'none';
}
