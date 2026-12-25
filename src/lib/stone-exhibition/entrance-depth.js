// How far away every part of the entrance photograph is, measured from the photograph itself (3840 x 2160).
// The camera stands 1.6 m above the path; distances are metres straight ahead of it.
export const PHOTO = {width: 3840, height: 2160, focal: 2600, centreX: 1920, horizon: 1122, eye: 1.6};
const {focal: F, centreX: CX, horizon: HY, eye: EYE} = PHOTO;
export const FACADE = 17.1, EAVE = 11.2;
const FAR = 60, SOFFIT = 1.49;

const along = (points, x) => {
  if (x <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) {
    const [x0, y0] = points[i - 1], [x1, y1] = points[i];
    if (x <= x1) return y0 + (y1 - y0) * (x - x0) / (x1 - x0);
  }
  return points[points.length - 1][1];
};
// Upper outline of the two 돌담 walls, and the upright plane each inner face lies on (x = offset + slope * distance).
const LEFT = {top: [[0, 1320], [260, 1310], [430, 1380], [510, 1370], [660, 1340], [800, 1330], [980, 1260], [1322, 1262]], offset: 2.39, slope: .0577};
const RIGHT = {top: [[2544, 1262], [2890, 1262], [3080, 1290], [3200, 1330], [3360, 1358], [3400, 1350], [3740, 1350], [3840, 1360]], offset: 2.41, slope: .0638};
/** Everything in front is widened by a few pixels, so outlines move with their object and only plain sky stretches behind. */
const EDGE = 12;

/** Distance of the photograph's pixel (x, y); also defined a little outside the picture. */
export function entranceDepth(x, y) {
  const ground = y > HY + 4 ? F * EYE / (y - HY) : Infinity;
  let depth = Math.min(FAR, ground);
  if (y >= 750 && y < 895) {
    const inset = Math.max(0, (y - 762) / 153) * 465;
    if (x > 85 + inset - EDGE && x < 3765 - inset + EDGE) return Math.max(EAVE, Math.min(FACADE, F * SOFFIT / (HY - y)));
  }
  // Plaster and glass are one flat front: a deeper room behind the glass would bend the door frames.
  if (y >= 895 && x > 550 - EDGE && x < 3297 + EDGE) depth = Math.min(depth, FACADE);
  const side = x < 1322 ? LEFT : x > 2544 ? RIGHT : null;
  if (side && y > along(side.top, x) - EDGE) {
    const spread = Math.abs(x - CX) / F - side.slope;
    if (spread > 0) depth = Math.min(depth, side.offset / spread);
  }
  return depth;
}
/** World position of a pixel at a distance, with the camera of the photograph at (0, 1.6, 0) looking along -z. */
export const placePixel = (x, y, depth) => [(x - CX) / F * depth, EYE - (y - HY) / F * depth, -depth];
