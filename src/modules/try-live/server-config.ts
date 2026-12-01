import 'server-only';
import {TRY_DEMO_CLASS_DEFAULT, TRY_DEMO_UID_DEFAULT} from './config';

export const tryDemoUid = () => process.env.TRY_DEMO_TEACHER_UID?.trim() || TRY_DEMO_UID_DEFAULT;
export const tryDemoClassId = () => process.env.TRY_DEMO_CLASS_ID?.trim() || TRY_DEMO_CLASS_DEFAULT;
/**
 * The tour's rooms are shared like any teacher's room (QR viewing), so each work opens with exactly what the public
 * viewer shows: praise stickers and one-line notes save into the demo teacher's room and are wiped every night.
 * The page never sees these links; it reaches them only through /api/try/room.
 */
export const tryDemoRooms = {
  space: {id: 'try-room-space', share: 'xCzvl1yIoVgNQcCQBP4fxCE-KeUCKZkohiJfJhoemxk'},
  sea: {id: 'try-room-sea', share: 'mUIREreg2Xc0zCafCVlh3iwQ_h3ylWrTsyF5Vso-30Y'},
  forest: {id: 'try-room-forest', share: 'yawWXMuGMzrIl5zSSDZ0EqDREBaNRzCKTS5zq6ushkQ'},
} as const;
export const tryDemoRoom = (key: string) => Object.hasOwn(tryDemoRooms, key) ? tryDemoRooms[key as keyof typeof tryDemoRooms] : null;
/** TRY_LIVE_DISABLED=true turns off every AI call of the tour at once; the tour pages still open. */
export const tryLiveEnabled = () => process.env.TRY_LIVE_DISABLED !== 'true' && process.env.TRY_DEMO_DISABLED !== 'true';
