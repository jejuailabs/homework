// Lettering of the museum, drawn large so it stays sharp when the visitor walks up to it.
const FAMILY = '"Noto Serif KR"', FALLBACK = '"Nanum Myeongjo","AppleMyungjo","Batang",serif';
const STYLESHEET = 'https://fonts.googleapis.com/css2?family=Noto+Serif+KR:wght@600;900&display=swap';

/** Fetches the serif (only the pieces the words need); the scene never waits longer than `patience` for it. */
export async function loadLetterFont(text, patience = 2500) {
  if (!document.querySelector(`link[href="${STYLESHEET}"]`)) {
    const link = document.createElement('link'); link.rel = 'stylesheet'; link.href = STYLESHEET;
    const ready = new Promise(done => { link.onload = link.onerror = done; });
    document.head.append(link);
    await Promise.race([ready, new Promise(done => setTimeout(done, patience))]);
  }
  await Promise.race([Promise.all([600, 900].map(weight => document.fonts.load(`${weight} 80px ${FAMILY}`, text))), new Promise(done => setTimeout(done, patience))]).catch(() => {});
}

/** One or two balanced lines, broken at a space when there is one. */
export function splitTitle(text, limit = 10) {
  const words = text.trim().split(/\s+/);
  if (text.trim().length <= limit || words.length < 2) return [text.trim()];
  let best = null;
  for (let i = 1; i < words.length; i++) {
    const lines = [words.slice(0, i).join(' '), words.slice(i).join(' ')], longest = Math.max(lines[0].length, lines[1].length);
    if (!best || longest < best.longest) best = {lines, longest};
  }
  return best.lines;
}

/**
 * Draws lines of words on a transparent sheet.
 * `wall`: bronze letters fixed on the plaster, lit from the eave above. `sign`: warm lit letters against the sky.
 * @param {{text: string, size: number, weight?: number, spacing?: number, gap?: number}[]} lines sizes in canvas pixels
 */
export function letterMaterial(T, lines, ratio, kind, anisotropy = 8) {
  const canvas = document.createElement('canvas'); canvas.width = 2048; canvas.height = Math.round(2048 / ratio);
  const pen = canvas.getContext('2d'); pen.textAlign = 'center'; pen.textBaseline = 'middle';
  const set = line => { pen.font = `${line.weight || 900} ${line.size}px ${FAMILY},${FALLBACK}`; if ('letterSpacing' in pen) pen.letterSpacing = `${line.spacing || 0}px`; };
  const rows = lines.map(line => {
    const row = {...line}; set(row);
    const width = pen.measureText(row.text).width, room = canvas.width * .92;
    if (width > room) { row.size *= room / width; row.spacing = (row.spacing || 0) * room / width; }
    return row;
  });
  const total = rows.reduce((sum, row, i) => sum + row.size * 1.18 + (i ? row.gap || 0 : 0), 0), shrink = Math.min(1, canvas.height * .94 / total);
  let y = (canvas.height - total * shrink) / 2;
  rows.forEach((row, i) => {
    row.size *= shrink; row.spacing = (row.spacing || 0) * shrink; y += i ? (row.gap || 0) * shrink : 0;
    const middle = y + row.size * .59, unit = row.size / 100; y += row.size * 1.18; set(row);
    const write = (dx, dy, style, shadow) => {
      pen.shadowColor = shadow?.color || 'transparent'; pen.shadowBlur = shadow?.blur || 0; pen.shadowOffsetY = shadow?.drop || 0;
      pen.fillStyle = style; pen.fillText(row.text, canvas.width / 2 + dx + (row.spacing || 0) / 2, middle + dy);
    };
    if (kind === 'sign') {
      write(0, 0, '#ffe9c4', {color: 'rgba(255,176,84,.95)', blur: 34 * unit}); write(0, 0, '#ffe9c4', {color: 'rgba(20,28,60,.55)', blur: 7 * unit, drop: 2 * unit}); write(0, 0, '#fff6e4');
    } else {
      write(0, 0, '#2c2016', {color: 'rgba(52,32,14,.62)', blur: 9 * unit, drop: 8 * unit});
      write(0, -1.5 * unit, '#c99a5c'); write(0, 0, '#2e2218');
    }
  });
  const map = new T.CanvasTexture(canvas); map.colorSpace = T.SRGBColorSpace; map.anisotropy = anisotropy;
  return new T.MeshBasicMaterial({map, transparent: true, depthWrite: false, toneMapped: false});
}
