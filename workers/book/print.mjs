import {existsSync} from 'node:fs';
// The page templates live in the web app (src/modules/class-book/print) and are copied next to this file when the container is built.
const root = existsSync(new URL('./print/book-html.mjs', import.meta.url)) ? './print/' : '../../src/modules/class-book/print/';
export const {planPages, pageWorks, coverWorks, workCount} = await import(root + 'layout.mjs');
export const {pagesHtml, coverHtml, BLEED, RENDERERS} = await import(root + 'book-html.mjs');
export const {fontFiles} = await import(root + 'fonts.mjs');
