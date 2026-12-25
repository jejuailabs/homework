/**
 * Page plan of a class book (문집) or one child's book. Pure: the teacher's preview in the browser and the print worker
 * (workers/book) both use this file, so what is previewed is what is printed.
 * Inner pages are numbered from 1; covers carry no number, so print and e-book show the same page numbers.
 */
export const CONTENTS_PER_PAGE = 25, CLASS_PER_PAGE = 4, STUDENT_PER_PAGE = 2;
const chunk = (list, size) => {const out = []; for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size)); return out;};
const newest = works => [...works].reverse().find(w => w.wide) ?? works.at(-1);

/** @returns {{type: string, no: number, [key: string]: any}[]} */
export function planPages(book) {
  const pages = [], add = page => pages.push({...page, no: pages.length + 1});
  const message = (type, value) => splitText(value).forEach((text, n, all) => add({type, text, first: n === 0, last: n === all.length - 1}));
  if (book.kind === 'student') {
    const section = book.sections[0], works = section.works;
    add({type: 'title'});
    message('letter', book.letter);
    let index = 0;
    for (const group of chunk(works, STUDENT_PER_PAGE)) {add({type: 'works', section, works: group, start: index}); index += group.length;}
    if (works.length >= 4) add({type: 'compare', section, first: works[0], last: works.at(-1)});
  } else {
    // Contents need every section's first page, so the front matter is counted before anything is placed.
    const letters = splitText(book.letter), contents = chunk(book.sections, CONTENTS_PER_PAGE);
    let page = 1 + letters.length + contents.length + 1;
    const starts = book.sections.map(s => {const start = page; page += (s.shared ? 0 : 1) + Math.ceil(s.works.length / CLASS_PER_PAGE); return start;});
    add({type: 'title'});
    message('letter', book.letter);
    contents.forEach((list, n) => add({type: 'contents', first: n === 0, rows: list.map((section, i) => ({section, page: starts[n * CONTENTS_PER_PAGE + i]}))}));
    let index = 0;
    for (const section of book.sections) {
      if (!section.shared) add({type: 'opener', section, work: newest(section.works)});
      for (const group of chunk(section.works, CLASS_PER_PAGE)) {add({type: 'works', section, works: group, start: index}); index += group.length;}
    }
  }
  message('closing', book.closing);
  add({type: 'end'});
  // A bound book has two sides to every sheet.
  if (pages.length % 2) {const last = pages.pop(); add({type: 'blank'}); add({...last});}
  return pages;
}

/** A long message continues on the next page instead of being cut. Counted in printed lines of about 34 letters. */
export function splitText(value, lines = 20, width = 34) {
  const out = [];
  let current = [], used = 0;
  const flush = () => {const text = current.join('\n').trim(); if (text) out.push(text); current = []; used = 0;};
  for (const paragraph of String(value ?? '').trim().replace(/\r/g, '').split('\n')) {
    let rest = paragraph;
    do {
      if (used >= lines) flush();
      const room = (lines - used) * width;
      let part = rest;
      if (rest.length > room) {const at = rest.lastIndexOf(' ', room); part = rest.slice(0, at > room * .6 ? at : room);}
      current.push(part); used += Math.max(1, Math.ceil(part.length / width)); rest = rest.slice(part.length).trimStart();
    } while (rest);
  }
  flush();
  return out;
}

export const workCount = book => book.sections.reduce((n, s) => n + s.works.length, 0);
/** Every picture an inner page shows, once each. */
export const pageWorks = page => [...new Map([...(page.works ?? []), page.work, page.first, page.last].filter(w => w?.id).map(w => [w.id, w])).values()];
/** Pictures on the front cover, the main one first. The magazine fills the page with it, so an upright one is preferred there. */
export function coverWorks(book) {
  const works = book.sections.flatMap(s => s.works), tall = book.template === 'magazine';
  const main = works.find(w => w.id === book.coverId) ?? works.find(w => !!w.wide !== tall) ?? works[0];
  const others = book.sections.length > 1 ? book.sections.map(s => s.works[0]) : works;
  return [main, ...others.filter(w => w !== main)].slice(0, book.template === 'scrapbook' ? 3 : 1);
}
