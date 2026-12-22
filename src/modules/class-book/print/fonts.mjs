/** Open fonts (OFL) of the book designs. The screen preview loads them from Google Fonts, the worker from files under the same names. */
export const FONTS = {
  plex: {name: 'IBM Plex Sans KR', files: {300: 'IBMPlexSansKR-Light', 400: 'IBMPlexSansKR-Regular', 700: 'IBMPlexSansKR-Bold'}},
  serif: {name: 'Noto Serif KR', files: {'200 900': 'NotoSerifKR'}},
  myeongjo: {name: 'Nanum Myeongjo', files: {400: 'NanumMyeongjo-Regular', 700: 'NanumMyeongjo-Bold', 800: 'NanumMyeongjo-ExtraBold'}},
  batang: {name: 'Gowun Batang', files: {400: 'GowunBatang-Regular', 700: 'GowunBatang-Bold'}},
  dodum: {name: 'Gowun Dodum', files: {400: 'GowunDodum-Regular'}},
  jua: {name: 'Jua', files: {400: 'Jua-Regular'}},
  gaegu: {name: 'Gaegu', files: {400: 'Gaegu-Regular', 700: 'Gaegu-Bold'}},
  black: {name: 'Black Han Sans', files: {400: 'BlackHanSans-Regular'}},
  song: {name: 'Song Myung', files: {400: 'SongMyung-Regular'}},
  hahmlet: {name: 'Hahmlet', files: {'100 900': 'Hahmlet'}},
  dohyeon: {name: 'Do Hyeon', files: {400: 'DoHyeon-Regular'}},
  pen: {name: 'Nanum Pen Script', files: {400: 'NanumPenScript-Regular'}},
};
/** Every family falls back to one with all Hangul syllables and Hanja, then to emoji, so no name or sentence prints as empty boxes. */
export const fontVars = `:root{${Object.entries(FONTS).map(([key, f]) => `--${key}:'${f.name}','IBM Plex Sans KR','Noto Serif KR','Noto Color Emoji',sans-serif`).join(';')}}`;
export const fontFiles = Object.values(FONTS).flatMap(f => Object.entries(f.files).map(([weight, file]) => ({name: f.name, weight, file: file + '.ttf'})));
const axis = weights => weights.length === 1 && weights[0] === '400' ? '' : ':wght@' + weights.map(w => w.replace(' ', '..')).join(';');
export const webFonts = keys => `@import url('https://fonts.googleapis.com/css2?${[...new Set([...keys, 'plex', 'serif'])].map(k => 'family=' + FONTS[k].name.replaceAll(' ', '+') + axis(Object.keys(FONTS[k].files))).join('&')}&display=swap');`;
