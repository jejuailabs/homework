import storage from '@/data/class-apps-storage.json';

/** 앱 그림은 Firebase Storage에 있다(scripts/upload-class-apps-art.mjs). 저장소나 배포에 넣지 않는다. */
export const appPicture = (id: string) => `https://firebasestorage.googleapis.com/v0/b/${storage.bucket}/o/${encodeURIComponent(`${storage.prefix}/${id}.webp`)}?alt=media&token=${storage.downloadToken}`;
