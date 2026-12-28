import {ApiError, id, requiredSubmissionType} from './policy';
import {exhibitionTheme} from './exhibition-policy';
import type {ExhibitionTheme} from '../exhibition-types';

export type HomeworkSync = {exhibitionId: string | null; boardId: string | null};
export const EXHIBITION_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];

export type SyncTargets = {exhibition: boolean; board: boolean; room?: string; theme?: ExhibitionTheme};

/**
 * Which rooms a homework room feeds. Both default to off; text homework never feeds an exhibition.
 * `room` picks the exhibition: an existing room's id, or 'new' for a fresh one in the 전시관 named by `theme`.
 * Without it a new homework opens a new room, and an edited one keeps the room it has.
 */
export function homeworkSyncTargets(raw: unknown, submissionType: string): SyncTargets {
  if (raw === undefined || raw === null) return {exhibition: false, board: false};
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new ApiError(400, '자동 연동 설정을 확인해 주세요.', 'SYNC_INPUT');
  const value = raw as Record<string, unknown>;
  for (const key of ['exhibition', 'board']) if (key in value && typeof value[key] !== 'boolean') throw new ApiError(400, '자동 연동 설정을 확인해 주세요.', 'SYNC_INPUT');
  if ((value.exhibition === true || value.board === true) && submissionType === 'reading') throw new ApiError(400, '독서기록 숙제는 전시실·게시판에 연동되지 않아요. 가족 공개는 독서기록장에서 따로 정해요.', 'SYNC_READING');
  if (value.exhibition === true && submissionType === 'text') throw new ApiError(400, '텍스트 숙제는 전시실에 연동되지 않아요.', 'SYNC_TEXT_EXHIBITION');
  if (value.exhibition === true && submissionType === 'audio') throw new ApiError(400, '녹음 숙제는 전시실에 연동되지 않아요. 게시판 연동을 써 주세요.', 'SYNC_AUDIO_EXHIBITION');
  const on = value.exhibition === true;
  return {
    exhibition: on, board: value.board === true,
    ...(on && value.room !== undefined ? {room: id(value.room, '전시실')} : {}),
    ...(on && value.theme !== undefined ? {theme: exhibitionTheme(value.theme)} : {}),
  };
}

/**
 * A homework room may switch how students hand in only while nobody has handed anything in; files already sent would no longer fit.
 * Returns the new type, or null when the request keeps the current one.
 */
export function submissionTypeChange(current: unknown, requested: unknown, hasSubmissions: boolean) {
  if (requested === undefined || requested === null || requested === current) return null;
  const next = requiredSubmissionType(requested);
  if (hasSubmissions) throw new ApiError(409, '이미 제출한 학생이 있어 제출 방식을 바꿀 수 없어요. 새 숙제방을 열어 주세요.', 'SUBMISSION_TYPE_LOCKED');
  return next;
}

/**
 * Applies edited options. A room switched off stays in place and is remembered, so switching it on again reuses it;
 * `create` names the rooms that do not exist yet and `added` says some room just came on.
 * Choosing another exhibition leaves the earlier one, with its works, in place: `left` is that room and `link` the chosen one.
 */
export function editedHomeworkSync(current: Partial<HomeworkSync> | null | undefined, paused: Partial<HomeworkSync> | null | undefined, targets: SyncTargets) {
  const exhibitionId = current?.exhibitionId ?? null, boardId = current?.boardId ?? null, oldExhibition = paused?.exhibitionId ?? null, oldBoard = paused?.boardId ?? null;
  const held = exhibitionId ?? oldExhibition, room = targets.exhibition ? targets.room : undefined, next = !targets.exhibition || room === 'new' ? null : room ?? held;
  return {
    sync: {exhibitionId: next, boardId: targets.board ? boardId ?? oldBoard : null},
    paused: {exhibitionId: targets.exhibition ? null : held, boardId: targets.board ? null : boardId ?? oldBoard},
    create: {exhibition: targets.exhibition && !next, board: targets.board && !boardId && !oldBoard},
    added: (targets.exhibition && (!next || next !== exhibitionId)) || (targets.board && !boardId),
    link: next && next !== held ? next : null,
    left: targets.exhibition && held && next !== held ? held : null,
  };
}

/** The submission files an exhibition can show: photos first, then a processed video. */
type SyncUpload = {path?: string; contentType?: string; thumbnailPath?: string; tidying?: boolean; photoAt?: string; tidy?: {recipe: unknown; off?: true; original: {path: string; thumbnailPath?: string | null}}};
export type SyncMedia = {kind: 'image' | 'video'; upload: SyncUpload & {path: string}};
export function syncableUploads(uploads: SyncUpload[]): SyncMedia[] {
  return uploads.flatMap((upload): SyncMedia[] => {
    const type = String(upload.contentType || '');
    if (!upload.path) return [];
    if (EXHIBITION_IMAGE_TYPES.includes(type)) return [{kind: 'image', upload: {...upload, path: upload.path}}];
    // Only the processed MP4 has a poster frame; raw uploads still being converted are skipped.
    if (type.startsWith('video/') && upload.thumbnailPath) return [{kind: 'video', upload: {...upload, path: upload.path}}];
    return [];
  });
}

/**
 * A room holds one artwork per student and homework. Before a teacher sends homework into a room, says whether this
 * homework is there already. The student's other works are never touched.
 */
export type ExhibitOutcome = 'created' | 'updated' | 'existing' | 'nofile';
export function exhibitOutcome(works: {uploadId?: unknown; source?: {submissionId?: unknown} | null}[], submissionId: string, uploadId: string): ExhibitOutcome {
  const own = works.filter(work => work.source?.submissionId === submissionId);
  if (!own.length) return 'created';
  return own.some(work => work.uploadId === uploadId) ? 'existing' : 'updated';
}
/** The answers one request sends, each pinned to the attempt the teacher saw. Small, because every picture is redrawn. */
export const EXHIBIT_BATCH = 5;
export function exhibitSelection(raw: unknown): {id: string; version: string}[] {
  if (!Array.isArray(raw) || !raw.length || raw.length > EXHIBIT_BATCH) throw new ApiError(400, '전시실로 보낼 숙제를 다시 선택해 주세요.', 'EXHIBIT_INPUT');
  const rows = raw.map(item => ({id: id(item?.id), version: id(item?.version)}));
  if (new Set(rows.map(row => row.id)).size !== rows.length) throw new ApiError(400, '같은 숙제를 두 번 선택했어요.', 'EXHIBIT_INPUT');
  return rows;
}

/** Which pictures an attempt shows: changes when a photo is tidied or put back after it was handed in. */
export const photosOf = (uploads: SyncUpload[] | undefined) => (uploads ?? []).map(upload => upload.photoAt).filter(Boolean).join(',');
/** A failed sync is retried, but not forever: three tries per submission attempt and its pictures. */
export function syncDue(state: {attemptId?: string; status?: string; tries?: number; photos?: string} | undefined, attemptId: string, photos = '') {
  if (!state || state.attemptId !== attemptId || (state.photos ?? '') !== photos) return true;
  if (state.status === 'synced') return false;
  return (state.tries ?? 0) < 3;
}
