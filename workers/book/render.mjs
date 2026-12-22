import {mkdir, readFile, rm, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import puppeteer from 'puppeteer-core';
import sharp from 'sharp';
import {PDFDocument, PDFName} from 'pdf-lib';
import {BLEED, coverHtml, coverWork, pagesHtml, pageWorks} from './print.mjs';

export class BookError extends Error {constructor(code, retryable = false, detail) {super(code); this.code = code; this.retryable = retryable; this.detail = detail;}}
/** Longest edge of a picture: about 370dpi in a quarter page for print, light enough to send for the e-book. */
const EDGE = {print: 1600, ebook: 1000}, QUALITY = {print: 86, ebook: 76}, MM = 72 / 25.4;

/** Inner pages are made a part at a time: small enough to fit in memory and to resume after a stop. */
export const PAGES_PER_PART = 30;
/** Default paper guess (0.11mm a sheet) until the printer's own figure is known; the teacher is told to check it. */
export const spineWidth = pages => Math.max(3, Math.round(pages / 2 * .11 * 2) / 2);

export function fontFaces(folder) {
  const url = file => pathToFileURL(join(folder, file)).href;
  return `@font-face{font-family:BookSerif;src:url('${url('NotoSerifKR.ttf')}');font-weight:200 900}` + [['Light', 300], ['Regular', 400], ['Bold', 700]].map(([name, weight]) => `@font-face{font-family:BookSans;src:url('${url(`IBMPlexSansKR-${name}.ttf`)}');font-weight:${weight}}`).join('');
}

export const launch = executablePath => puppeteer.launch({executablePath, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--allow-file-access-from-files'], protocolTimeout: 10 * 60_000});

async function pool(list, size, run) {
  let next = 0;
  await Promise.all(Array.from({length: Math.min(size, list.length)}, async () => {while (next < list.length) await run(list[next++]);}));
}

/** Downloads and shrinks the pictures of some pages. Returns the works whose picture cannot be used. */
export async function preparePictures(works, folder, formats, load) {
  const broken = [];
  await Promise.all(formats.map(f => mkdir(join(folder, f), {recursive: true})));
  await pool(works, 6, async work => {
    let bytes;
    for (let attempt = 0; !bytes; attempt++) {
      try {bytes = await load(work);}
      catch (error) {
        if (error.missing) break;
        if (attempt >= 2) throw new BookError('BOOK_PICTURE_DOWNLOAD', true);
        await new Promise(done => setTimeout(done, 700 * (attempt + 1)));
      }
    }
    try {
      if (!bytes) throw Error('missing');
      await Promise.all(formats.map(f => sharp(bytes, {limitInputPixels: 60_000_000}).rotate().flatten({background: '#ffffff'}).resize({width: EDGE[f], height: EDGE[f], fit: 'inside', withoutEnlargement: true}).jpeg({quality: QUALITY[f], mozjpeg: false}).toFile(join(folder, f, work.id + '.jpg'))));
    } catch {broken.push({id: work.id, title: work.title});}
  });
  return broken;
}

/** HTML file → PDF bytes. Also returns where contents lines sit, so the e-book can jump to pages. */
export async function printHtml(browser, html, file, size) {
  await writeFile(file + '.html', html);
  const tab = await browser.newPage();
  try {
    await tab.goto(pathToFileURL(file + '.html').href, {waitUntil: 'load', timeout: 5 * 60_000});
    const state = await tab.evaluate(async () => {
      await document.fonts.ready;
      const images = [...document.images];
      await Promise.all(images.map(image => image.decode().catch(() => {})));
      return {
        failed: images.filter(image => !image.naturalWidth).length,
        fonts: [...document.fonts].filter(font => font.status === 'error').length,
        links: [...document.querySelectorAll('[data-goto]')].map(a => {
          const page = a.closest('.page'), p = page.getBoundingClientRect(), r = a.getBoundingClientRect();
          return {from: Number(page.dataset.no), to: Number(a.dataset.goto), x: (r.left - p.left) / p.width, y: (r.top - p.top) / p.height, w: r.width / p.width, h: r.height / p.height};
        }),
      };
    });
    if (state.failed || state.fonts) throw new BookError('BOOK_PAGE_ASSET', true);
    await tab.pdf({path: file, preferCSSPageSize: true, printBackground: true, timeout: 10 * 60_000, ...size});
    return state.links;
  } finally {await tab.close(); await rm(file + '.html', {force: true});}
}

/** One part of the inner pages, in every requested format. */
export async function renderPart({browser, book, pages, part, folder, formats, fonts, load}) {
  const works = [...new Map([...pages.flatMap(pageWorks), ...(part === 0 ? [coverWork(book)] : [])].map(w => [w.id, w])).values()];
  const pictures = join(folder, 'pictures-' + part), broken = await preparePictures(works, pictures, formats, load);
  if (broken.length) throw new BookError('BOOK_PICTURE', false, broken);
  const files = {};
  let links = [];
  for (const format of formats) {
    const file = join(folder, `${format}-${part}.pdf`), image = work => pathToFileURL(join(pictures, format, work.id + '.jpg')).href;
    links = await printHtml(browser, pagesHtml(book, pages, {format, image, fonts, cover: format === 'ebook' && part === 0}), file);
    files[format] = file;
  }
  return {files, links, pictures};
}

export async function renderCover({browser, book, pages, folder, pictures, fonts}) {
  const spine = spineWidth(pages), file = join(folder, 'cover.pdf');
  const sheet = coverHtml(book, {spine, fonts, image: work => pathToFileURL(join(pictures, 'print', work.id + '.jpg')).href});
  await printHtml(browser, sheet.html, file, {width: `${sheet.width}mm`, height: `${sheet.height}mm`, preferCSSPageSize: false});
  return {file, spine};
}

const setBoxes = page => {
  const {width, height} = page.getSize(), b = BLEED * MM;
  page.setBleedBox(0, 0, width, height); page.setTrimBox(b, b, width - b * 2, height - b * 2);
};
export async function finishCover(file, book) {
  const doc = await PDFDocument.load(await readFile(file));
  if (doc.getPageCount() !== 1) throw new BookError('BOOK_PAGE_COUNT');
  setBoxes(doc.getPage(0)); doc.setTitle(book.title + ' 표지'); doc.setCreator('모두의 교실');
  await writeFile(file, await doc.save());
}

/** Joins the parts, checks the page count and adds print boxes or e-book links. */
export async function joinParts(parts, output, {format, book, total, links}) {
  const doc = await PDFDocument.create();
  for (const part of parts) {
    const source = await PDFDocument.load(await part(), {updateMetadata: false});
    for (const page of await doc.copyPages(source, source.getPageIndices())) doc.addPage(page);
  }
  const covers = format === 'ebook' ? 1 : 0;
  if (doc.getPageCount() !== total + covers) throw new BookError('BOOK_PAGE_COUNT');
  const pages = doc.getPages();
  if (format === 'print') pages.forEach(setBoxes);
  else for (const link of links) {
    const from = pages[link.from - 1 + covers], to = pages[link.to - 1 + covers], {width, height} = from.getSize();
    const rect = [link.x * width, height - (link.y + link.h) * height, (link.x + link.w) * width, height - link.y * height];
    const note = doc.context.register(doc.context.obj({Type: 'Annot', Subtype: 'Link', Rect: rect, Border: [0, 0, 0], Dest: [to.ref, PDFName.of('Fit')]}));
    from.node.addAnnot(note);
  }
  doc.setTitle(book.title, {showInWindowTitleBar: true}); doc.setAuthor(book.className); doc.setCreator('모두의 교실'); doc.setLanguage('ko');
  const bytes = await doc.save();
  await writeFile(output, bytes);
  return {pages: doc.getPageCount(), size: bytes.length};
}
