import {BERRY_ROOT, BERRY_STORAGE, berrySprite, type BerryId} from '@/modules/my-space/berry';
import type {SceneId} from './policy';

/** Generated art, cut and uploaded by scripts/upload-berry-board-art.mjs. Never in git. */
const stored = (path: string) => `${BERRY_ROOT}${encodeURIComponent(`tools/berry-board/v1/${path}.webp`)}?alt=media&token=${BERRY_STORAGE.token}`;
export const tilePicture = (tool: string) => stored(`tool/${tool}`);
export const scenePicture = (scene: SceneId, small = false) => stored(`scene/${scene}${small ? '-small' : ''}`);

/** Which berry looks after each tool, and in which outfit. */
const keepers: Record<string, [BerryId, string]> = {
  timer: ['berry-blue', 'olle'], stopwatch: ['berry-rasp', 'kite'], clock: ['berry-blue', 'hareubang'], dday: ['berry-rasp', 'camellia'], sounds: ['berry-rasp', 'pampas'], noise: ['berry-blue', 'gotjawal'],
  draw: ['berry-rasp', 'hallabong'], wheel: ['berry-blue', 'bowtie'], dice: ['berry-rasp', 'overalls'], coin: ['berry-blue', 'haenyeo'], race: ['berry-rasp', 'horse'], seats: ['berry-blue', 'cardigan'],
  scoreboard: ['berry-rasp', 'bowtie'], bracket: ['berry-blue', 'horse'], manipulatives: ['berry-blue', 'overalls'], matching: ['berry-rasp', 'gotjawal'],
  canvas: ['berry-blue', 'beret'], sketchbook: ['berry-rasp', 'beret'], board: ['berry-blue', 'scarf'], memo: ['berry-rasp', 'hairpin'], notes: ['berry-rasp', 'cardigan'], dictionary: ['berry-blue', 'hairpin'],
  handwriting: ['berry-rasp', 'scarf'], 'speech-studio': ['berry-rasp', 'canola'], qr: ['berry-rasp', 'olle'], video: ['berry-blue', 'kite'], vote: ['berry-blue', 'canola'], thermometer: ['berry-rasp', 'haenyeo'],
  ceremony: ['berry-blue', 'camellia'], air: ['berry-blue', 'pampas'], checklist: ['berry-blue', 'hallabong'], roles: ['berry-rasp', 'hareubang'], neighborhood: ['berry-blue', 'olle'],
  'guess-face': ['berry-rasp', 'kite'],
};
/** Tools whose tile picture is not drawn yet: the tray shows their icon on the tool's colour instead. */
export const NO_TILE_PICTURE = new Set(['guess-face']);
export const toolArt = (tool: string) => {const [pet, outfit] = keepers[tool] ?? ['berry-blue', 'bare']; return berrySprite(pet, `berry-set-${outfit}`);};
export const buddyArt = (pet: BerryId, outfit: string) => berrySprite(pet, `berry-set-${outfit}`);

export const sceneNames: Record<SceneId, string> = {canola: '유채꽃 오름', sea: '바닷속', orchard: '한라봉 과수원', night: '별밤', snow: '눈 오는 한라산', field: '운동장', chalk: '칠판', cream: '깨끗한 종이'};
export const buddyLines: Record<BerryId, string[]> = {
  'berry-blue': ['차근차근 하면 돼요!', '나는 제리! 정리는 나한테 맡겨요', '눈 깜빡, 집중!', '물 한 모금 마실까요?', '천천히 해도 괜찮아요'],
  'berry-rasp': ['우와, 재미있겠다!', '나는 주리! 같이 해 봐요', '손들고 발표해 볼 사람?', '윙크 한 번, 응원 한 번!', '친구에게 고맙다고 말해 봐요'],
};
