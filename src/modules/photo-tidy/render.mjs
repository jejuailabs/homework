import sharp from 'sharp';
import {clearNeeded, clearSteps, findPaperSteps, straightenSteps} from './image.mjs';

const open = bytes => sharp(bytes, {limitInputPixels: 60_000_000}).rotate().flatten({background: '#ffffff'}).toColourspace('srgb');
const pixels = async (pipeline, edge) => {const {data, info} = await pipeline.resize({width: edge, height: edge, fit: 'inside', withoutEnlargement: true}).removeAlpha().raw().toBuffer({resolveWithObject: true}); return {data, width: info.width, height: info.height};};
const picture = (p, level) => {const s = sharp(p.data, {raw: {width: p.width, height: p.height, channels: 3}}); return level ? s.sharpen({sigma: level > 1 ? 1.2 : .9, m1: .4, m2: level > 1 ? 2.4 : 1.6}) : s;};
/** Pixel work in short turns: photos are tidied behind every upload, and one photo must not hold up other people's requests. */
const breathe = () => new Promise(resolve => setImmediate(resolve));
async function inTurns(steps) {
  await breathe();
  for (let since = performance.now();;) {
    const {done, value} = steps.next();
    if (done) return value;
    if (performance.now() - since > 15) {await breathe(); since = performance.now();}
  }
}
const draw = async (image, recipe) => inTurns(clearSteps(await inTurns(straightenSteps(image, recipe.corners, recipe.turn)), recipe.clear));
const within = edge => ({width: edge, height: edge, fit: 'inside', withoutEnlargement: true});

/** What this photo needs, from its small copy: {corners, turn, clear, trust}. */
export async function suggest(bytes) {
  const small = await pixels(open(bytes), 480), {corners, trust} = await inTurns(findPaperSteps(small));
  const sheet = await inTurns(straightenSteps(small, trust === 'sure' ? corners : null));
  await breathe();
  return {corners, turn: 0, clear: clearNeeded(sheet), trust};
}
/** What may be done without anybody looking: only a sheet that was found for certain is cut out. */
export async function suggestAlone(bytes) {
  const {corners, clear, trust} = await suggest(bytes);
  return {corners: trust === 'sure' ? corners : null, turn: 0, clear, trust};
}
export async function look(bytes, recipe, edge) {
  const p = await draw(await pixels(open(bytes), edge), recipe);
  return picture(p, recipe.clear).webp({quality: 74}).toBuffer();
}
/** The finished picture and its small copy, the sizes and quality the exhibition itself uses. */
export async function finish(bytes, recipe) {
  const p = await draw(await pixels(open(bytes), 2600), recipe), raw = picture(p, recipe.clear);
  const {data: display, info} = await raw.clone().resize(within(2000)).webp({quality: 86}).toBuffer({resolveWithObject: true});
  return {display, thumbnail: await raw.clone().resize(within(480)).webp({quality: 78}).toBuffer(), width: info.width, height: info.height};
}
/** The same for a homework file: it keeps its own file type, so its name and every place that opens it stay right. */
export async function finishFile(bytes, recipe, contentType) {
  const p = await draw(await pixels(open(bytes), 2600), recipe), raw = picture(p, recipe.clear), full = raw.clone().resize(within(2000));
  const file = await (contentType === 'image/png' ? full.png({compressionLevel: 9}) : contentType === 'image/webp' ? full.webp({quality: 88}) : full.jpeg({quality: 88, mozjpeg: true})).toBuffer();
  return {file, thumbnail: await raw.clone().resize(within(480)).jpeg({quality: 76}).toBuffer()};
}
