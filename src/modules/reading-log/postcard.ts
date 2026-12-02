'use client';
import type {PostcardStyle} from './types';

export const POSTCARD_THEMES: Record<PostcardStyle, {label: string; bg: [string, string]; ink: string; accent: string}> = {
  sunny: {label: '햇살', bg: ['#fff4d6', '#ffd9a8'], ink: '#5a3b12', accent: '#f08a24'},
  forest: {label: '숲', bg: ['#e6f4e4', '#b9dfc0'], ink: '#24452c', accent: '#3f8f56'},
  sea: {label: '바다', bg: ['#e3f1ff', '#b4d6f5'], ink: '#1d3c5c', accent: '#2f7bc4'},
  night: {label: '밤하늘', bg: ['#2b2f5a', '#151832'], ink: '#f4f1ff', accent: '#ffd36b'},
};

function wrap(ctx: CanvasRenderingContext2D, text: string, width: number) {
  const lines: string[] = [];
  for (const paragraph of text.split('\n')) {
    let line = '';
    for (const char of paragraph) {
      if (ctx.measureText(line + char).width > width && line) {lines.push(line); line = char.trimStart();}
      else line += char;
    }
    lines.push(line);
  }
  return lines;
}

/** Draws a 1200×800 quote postcard and returns it as a PNG blob. Nothing is uploaded. */
export async function drawPostcard(quote: {text: string; page: number | null}, bookTitle: string, style: PostcardStyle): Promise<Blob> {
  const theme = POSTCARD_THEMES[style], canvas = document.createElement('canvas');
  canvas.width = 1200; canvas.height = 800;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('엽서를 만들지 못했어요.');
  const gradient = ctx.createLinearGradient(0, 0, 1200, 800);
  gradient.addColorStop(0, theme.bg[0]); gradient.addColorStop(1, theme.bg[1]);
  ctx.fillStyle = gradient; ctx.fillRect(0, 0, 1200, 800);
  ctx.strokeStyle = theme.accent; ctx.lineWidth = 6; ctx.setLineDash([18, 12]);
  ctx.strokeRect(40, 40, 1120, 720); ctx.setLineDash([]);
  ctx.fillStyle = theme.accent; ctx.font = 'bold 120px Georgia, serif'; ctx.fillText('“', 90, 190);
  ctx.fillStyle = theme.ink;
  let size = 56, lines: string[] = [];
  for (; size >= 30; size -= 4) {
    ctx.font = `600 ${size}px "Pretendard", "Noto Sans KR", sans-serif`;
    lines = wrap(ctx, quote.text, 960);
    if (lines.length * size * 1.5 <= 420) break;
  }
  const top = 400 - (lines.length * size * 1.5) / 2 + size * 0.4;
  lines.slice(0, 12).forEach((line, index) => ctx.fillText(line, 120, top + index * size * 1.5));
  ctx.font = '500 30px "Pretendard", "Noto Sans KR", sans-serif'; ctx.fillStyle = theme.accent;
  const source = `『${bookTitle}』${quote.page ? ` · ${quote.page}쪽` : ''}`;
  ctx.fillText(source.length > 40 ? `${source.slice(0, 39)}…` : source, 120, 700);
  ctx.textAlign = 'right'; ctx.font = '500 26px "Pretendard", "Noto Sans KR", sans-serif'; ctx.fillText('나의 독서 책장', 1100, 700);
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('엽서를 만들지 못했어요.')), 'image/png'));
}
