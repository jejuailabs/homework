// Draws a tiny made-up book in every design while the container is built: a missing font, browser or library stops the build instead of a teacher's book.
import {mkdtemp, readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import sharp from 'sharp';
import {PDFDocument} from 'pdf-lib';
import {RENDERERS, planPages} from './print.mjs';
import {fontFaces, finishCover, joinParts, launch, renderCover, renderPart} from './render.mjs';
const folder = await mkdtemp(join(tmpdir(), 'smoke-')), fonts = fontFaces(process.env.FONT_FOLDER || '/app/fonts');
const works = Array.from({length: 6}, (_, i) => ({id: 'w' + i, title: '우리 동네 집', date: '2026-04-01', room: '봄', text: '빨간 지붕 집을 그렸어요.', maker: '', wide: i % 2 === 0}));
const base = {kind: 'class', title: '시험 문집', className: '1반', year: '2026', period: '2026', teacher: '선생님', letter: '여는 글', closing: '맺음말', sections: [{name: '가나다', number: 1, works}]};
const formats = ['print', 'ebook'], browser = await launch(process.env.CHROME_PATH || '/usr/bin/chromium');
try {
  for (const template of Object.keys(RENDERERS)) {
  const book = {...base, template}, pages = planPages(book);
  const made = await renderPart({browser, book, pages, part: 0, folder, formats, fonts, load: () => sharp({create: {width: 900, height: 700, channels: 3, background: '#c65'}}).jpeg().toBuffer()});
  const cover = await renderCover({browser, book, pages: pages.length, folder, pictures: made.pictures, fonts});
  await finishCover(cover.file, book);
  for (const format of formats) await joinParts([() => readFile(made.files[format])], join(folder, format + '.pdf'), {format, book, total: pages.length, links: made.links});
  const size = (await PDFDocument.load(await readFile(join(folder, 'print.pdf')))).getPage(0).getSize();
  if (Math.abs(size.width - 612.3) > 1.5 || Math.abs(size.height - 858.9) > 1.5) throw Error(`page size ${size.width}x${size.height}`);
  console.log('smoke ok', template, pages.length, 'pages');
  }
} finally {await browser.close();}
