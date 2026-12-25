import sharp from 'sharp';
import {clear, clearNeeded, findPaper, straighten} from './image.mjs';

const open = bytes => sharp(bytes, {limitInputPixels: 60_000_000}).rotate().flatten({background: '#ffffff'}).toColourspace('srgb');
const pixels = async (pipeline, edge) => {const {data, info} = await pipeline.resize({width: edge, height: edge, fit: 'inside', withoutEnlargement: true}).removeAlpha().raw().toBuffer({resolveWithObject: true}); return {data, width: info.width, height: info.height};};
const picture = (p, level) => {const s = sharp(p.data, {raw: {width: p.width, height: p.height, channels: 3}}); return level ? s.sharpen({sigma: level > 1 ? 1.2 : .9, m1: .4, m2: level > 1 ? 2.4 : 1.6}) : s;};
const draw = (image, recipe) => clear(straighten(image, recipe.corners, recipe.turn), recipe.clear);

/** What this photo needs, from its small copy: {corners, turn, clear, trust}. */
export async function suggest(bytes) {
  const small = await pixels(open(bytes), 480), {corners, trust} = findPaper(small);
  return {corners, turn: 0, clear: clearNeeded(straighten(small, trust === 'sure' ? corners : null)), trust};
}
export async function look(bytes, recipe, edge) {
  const p = draw(await pixels(open(bytes), edge), recipe);
  return picture(p, recipe.clear).webp({quality: 74}).toBuffer();
}
/** The finished picture and its small copy, the sizes and quality the exhibition itself uses. */
export async function finish(bytes, recipe) {
  const p = draw(await pixels(open(bytes), 2600), recipe), raw = picture(p, recipe.clear);
  const {data: display, info} = await raw.clone().resize({width: 2000, height: 2000, fit: 'inside', withoutEnlargement: true}).webp({quality: 86}).toBuffer({resolveWithObject: true});
  return {display, thumbnail: await raw.clone().resize({width: 480, height: 480, fit: 'inside', withoutEnlargement: true}).webp({quality: 78}).toBuffer(), width: info.width, height: info.height};
}
