import {fontVars, webFonts} from './fonts.mjs';
import {coverWorks, planPages} from './layout.mjs';
import {gallery} from './gallery.mjs';
import {scrapbook} from './scrapbook.mjs';
import {magazine} from './magazine.mjs';
import {jeju} from './jeju.mjs';
import {minimal} from './minimal.mjs';
import {classic} from './classic.mjs';
import {picturebook} from './picturebook.mjs';
import {newspaper} from './newspaper.mjs';
import {riso} from './riso.mjs';
import {notebook} from './notebook.mjs';

/** The ten designs, one file each. */
export const RENDERERS = {gallery, scrapbook, magazine, jeju, minimal, classic, picturebook, newspaper, riso, notebook};

/** Print: A4 plus 3mm to be trimmed on every side, content moved 3mm away from the binding. E-book: plain A4. */
export const BLEED = 3, GUTTER = 3;
const base = format => `${fontVars}
@page{size:${format === 'print' ? '216mm 303mm' : '210mm 297mm'};margin:0}
*{box-sizing:border-box;margin:0;padding:0}
body{-webkit-print-color-adjust:exact;print-color-adjust:exact;text-rendering:geometricPrecision;font-kerning:normal;word-break:keep-all;overflow-wrap:anywhere}
.page{width:${format === 'print' ? 216 : 210}mm;height:${format === 'print' ? 303 : 297}mm;position:relative;overflow:hidden;break-after:page;background:#fff}
.page:last-child{break-after:auto}
.trim{position:absolute;left:${format === 'print' ? BLEED : 0}mm;top:${format === 'print' ? BLEED : 0}mm;width:210mm;height:297mm}
${format === 'print' ? `.odd>.trim{left:${BLEED + GUTTER}mm}.even>.trim{left:${BLEED - GUTTER}mm}` : ''}
.abs{position:absolute}
a{color:inherit;text-decoration:none}
.fig{display:flex;align-items:center;justify-content:center;overflow:hidden;min-height:0;min-width:0}
.fig img{display:block;max-width:100%;max-height:100%;object-fit:contain}
.clamp{display:-webkit-box;-webkit-box-orient:vertical;overflow:hidden}
.pre{white-space:pre-wrap}
`;

/**
 * One HTML document holding the given pages.
 * @param {any} book @param {any[]} pages @param {{format: 'print'|'ebook', image: (work: any) => string, fonts: string, cover?: boolean}} o
 */
export function pagesHtml(book, pages, o) {
  const design = RENDERERS[book.template];
  if (!design) throw Error('BOOK_TEMPLATE');
  const wrap = (inner, no, cls) => `<section class="page ${cls}${no ? no % 2 ? ' odd' : ' even' : ''}"${no ? ` data-no="${no}"` : ''}><div class="trim">${inner}</div></section>`;
  const body = [
    ...(o.cover ? [wrap(design.cover(book, coverWorks(book), o.image), 0, 'cover')] : []),
    ...pages.map(page => page.type === 'blank' ? wrap('', page.no, 'blank') : wrap(design[page.type](book, page, o.image), page.no, page.type)),
  ].join('');
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><style>${o.fonts}${base(o.format)}${design.css}</style></head><body>${body}</body></html>`;
}

/** Back cover, spine and front cover on one sheet, with 3mm to trim on every side. */
export function coverHtml(book, {spine, image, fonts}) {
  const design = RENDERERS[book.template], width = 210 * 2 + spine + BLEED * 2;
  return {width, height: 297 + BLEED * 2, html: `<!doctype html><html lang="ko"><head><meta charset="utf-8"><style>${fonts}${base('ebook')}${design.css}
@page{size:${width}mm 303mm;margin:0}
.sheet{position:relative;width:${width}mm;height:303mm;overflow:hidden}
.sheet>.side{position:absolute;top:0;height:303mm;overflow:hidden}.sheet>.side>.trim{top:3mm}
.sheet>.back{left:0;width:213mm}.sheet>.back>.trim{left:3mm}
.sheet>.spine{left:213mm;width:${spine}mm}
.sheet>.front{left:${213 + spine}mm;width:213mm}.sheet>.front>.trim{left:0}
</style></head><body><div class="sheet cover"><div class="side back cover"><div class="trim">${design.back(book)}</div></div><div class="side spine cover">${spine >= 5 ? design.spine(book, spine) : ''}</div><div class="side front cover"><div class="trim">${design.cover(book, coverWorks(book), image)}</div></div></div></body></html>`};
}

export const previewPages = (book, limit = 9) => {
  const all = planPages(book).filter(p => p.type !== 'blank');
  return all.length <= limit + 2 ? all : [...all.slice(0, limit), ...all.slice(-2)];
};
/** Cover, first pages and last pages. The screen replaces __ZOOM__ with its own scale. */
export const previewHtml = (book, image) => pagesHtml(book, previewPages(book), {format: 'ebook', image, fonts: webFonts(RENDERERS[book.template].fonts), cover: true})
  .replace('</style>', '@media screen{html{background:#e7e4de}body{zoom:__ZOOM__;padding:6mm 0}.page{margin:0 auto 7mm;box-shadow:0 1mm 5mm rgba(0,0,0,.16)}}</style>');
