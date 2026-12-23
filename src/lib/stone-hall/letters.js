const SERIF = '"Nanum Myeongjo","Noto Serif KR","AppleMyungjo","Batang",serif';
/** Raised letters with the shadow they throw (the month laid in the corridor floor). */
export function raisedLetters(T, text, ratio, {weight = 800, color = '#3f3428'} = {}) {
  const canvas = document.createElement('canvas'); canvas.width = 1280; canvas.height = Math.round(1280 / ratio);
  const p = canvas.getContext('2d'); p.textAlign = 'center'; p.textBaseline = 'middle';
  let size = canvas.height * .66; do { p.font = `${weight} ${size}px ${SERIF}`; size *= .95; } while (p.measureText(text).width > canvas.width * .94);
  const at = (dx, dy, style, blur) => { p.filter = blur ? `blur(${blur}px)` : 'none'; p.fillStyle = style; p.fillText(text, canvas.width / 2 + dx, canvas.height / 2 + dy); };
  at(9, 11, 'rgba(58,42,24,.42)', 5); at(3, 4, 'rgba(58,42,24,.55)', 1); at(-1.5, -1.5, '#a48a62'); at(0, 0, color);
  const map = new T.CanvasTexture(canvas); map.colorSpace = T.SRGBColorSpace; map.anisotropy = 8;
  return new T.MeshBasicMaterial({map, transparent: true, depthWrite: false, toneMapped: false});
}
