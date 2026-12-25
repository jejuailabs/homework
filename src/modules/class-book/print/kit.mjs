import {workCount} from './layout.mjs';

/** Shared parts of the book designs. A design gives its look (css) and the few pieces that differ; make() fills in the rest. */
export const E = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[c]);
export const pad = (n, size = 2) => String(n).padStart(size, '0');
export const dots = date => String(date || '').replaceAll('-', '.');
export const fig = (work, image) => `<div class="fig"><img src="${E(image(work))}" alt=""></div>`;
export const photo = (work, image) => `<img class="fill" src="${E(image(work))}" alt="">`;
export const meta = work => E([work.maker, dots(work.date), work.room].filter(Boolean).join(' · '));
export const one = book => book.kind === 'student' ? book.sections[0].name : '';
export const spineText = book => `${E(book.title)}　${E(one(book) || book.className)}　${E(book.year)}`;
export const authors = book => book.sections.filter(s => !s.shared);
export const subject = book => one(book) ? `${one(book)}의 작품집` : `${book.className} 작품 모음`;
export const count = workCount;
/** Title size by length, in pt, so a long title stays on two lines. */
export const size = (text, big, middle, small) => `font-size:${text.length <= 10 ? big : text.length <= 18 ? middle : small}pt`;
export const COLORS = ['#e0663f', '#2f7fc1', '#3f9a68', '#8c5bb5', '#d98f0e', '#d9457a'], PASTELS = ['#f6b5a4', '#f9d48b', '#a9dcc0', '#a8cdee', '#d3bdee', '#f5b8cf'];
export const tone = (section, list = COLORS) => list[Math.max(0, (section.number || 1) - 1) % list.length];

/** Drawing over the whole sheet in millimetres of the trimmed page; it runs past the edge for trimming and the binding shift. Lines and dots are strokes because CSS patterns print as coarse pictures. */
export const sheet = (inner, style = '') => `<svg class="bg" style="${style}" viewBox="-6 -3 222 303">${inner}</svg>`;
export function rules({first, step, color, width = .2, columns = 0, x0 = -6, x1 = 216, y1 = 300}) {
  let d = '';
  for (let y = first; y <= y1; y += step) d += `M${x0} ${y.toFixed(2)}H${x1}`;
  if (columns) for (let x = x0; x <= x1; x += columns) d += `M${x.toFixed(2)} -3V${y1}`;
  return `<path d="${d}" stroke="${color}" stroke-width="${width}" fill="none"/>`;
}
/** Halftone dots inside an ellipse or the whole rectangle. */
export function halftone({x, y, w, h, step = 2.6, dot = 1.2, color, inside = () => true}) {
  let d = '';
  for (let b = y + step / 2; b < y + h; b += step) for (let a = x + step / 2; a < x + w; a += step) if (inside(a, b)) d += `M${a.toFixed(1)} ${b.toFixed(1)}h0`;
  return `<path d="${d}" stroke="${color}" stroke-width="${dot}" stroke-linecap="round"/>`;
}

export const kitCss = `
.bg{position:absolute;left:-6mm;top:-3mm;width:222mm;height:303mm}
.wide{position:absolute;left:-6mm;right:-6mm}
.fill{display:block;width:100%;height:100%;object-fit:cover}
.line{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.box{flex:1;min-height:0;min-width:0;display:flex}.box>.fig{flex:1}
.cell{display:flex;flex-direction:column;min-height:0;min-width:0}
.cell .t{-webkit-line-clamp:1}.cell .m{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.cell .s{-webkit-line-clamp:3}
.n2 .s{-webkit-line-clamp:4}.n1 .s{-webkit-line-clamp:8}
.tag{font-weight:inherit;margin-right:1.6mm}
.grid{position:absolute;display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);grid-template-rows:minmax(0,1fr) minmax(0,1fr)}
.grid.n1{grid-template-columns:minmax(0,1fr);grid-template-rows:minmax(0,1fr)}.grid.n2{grid-template-columns:minmax(0,1fr)}.grid.n3>.cell:first-child{grid-column:1/-1}
.list{position:absolute;display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);grid-template-rows:repeat(13,auto);grid-auto-flow:column}
.list.few{grid-template-columns:minmax(0,1fr)}
.row{display:flex;align-items:center;min-width:0}.row span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.row i,.row em{font-style:normal}.row u{text-decoration:none;margin-left:auto;flex:none;white-space:nowrap}
.names div{min-width:0}.names span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}
.mid{left:22mm;right:22mm;top:100mm;text-align:center}.mid p{margin-top:9mm;line-height:2}
.mh{left:30mm;right:30mm;top:42mm}.mb{left:30mm;right:30mm;top:68mm;font-size:11.5pt;line-height:2.15}.mb.next{top:42mm}
.sign{display:block;margin-top:9mm;text-align:right}
.spine p{position:absolute;left:50%;top:26mm;transform-origin:0 0;transform:rotate(90deg) translateY(-50%);white-space:nowrap;font-size:10pt;line-height:1}
`;

const heading = (book, page) => page.type === 'closing' ? '맺음말' : one(book) ? `${one(book)}에게` : '여는 글';
export function make(design) {
  const back = design.behind ?? (() => ''), foot = design.foot;
  const caption = (work, label) => `<div class="t clamp">${E(work.title)}</div><div class="m">${label ? `<b class="tag">${label}</b>` : ''}${meta(work)}</div>${work.text ? `<div class="s clamp">${E(work.text)}</div>` : ''}`;
  const cell = design.cell ?? (({work, image, label}) => `<div class="cell"><div class="box">${fig(work, image)}</div><div class="cap">${caption(work, label)}</div></div>`);
  const cells = (book, page, works, image, labels = []) => {
    const inner = works.map((work, i) => cell({work, image, label: labels[i], i, n: works.length, number: (page.start ?? 0) + i + 1, page, book, caption: caption(work, labels[i]), spot: design.spots?.[labels.length ? 'compare' : works.length][i]})).join('');
    return design.spots ? `<div class="n${works.length}">${inner}</div>` : `<div class="grid n${works.length}">${inner}</div>`;
  };
  const message = (book, page) => `${back(book, page)}${page.first ? `<h2 class="abs mh">${E(heading(book, page))}</h2>` : ''}<div class="abs mb pre${page.first ? '' : ' next'}">${E(page.text)}${page.last && book.teacher ? `<span class="sign">${E(book.teacher)}</span>` : ''}</div>${foot(book, page)}`;
  return {
    fonts: design.fonts, css: kitCss + design.css,
    cover: design.cover,
    back: design.back ?? (book => `<div class="abs mark">${E(book.className)} · ${E(book.year)}</div>`),
    spine: design.spine ?? (book => `<p>${spineText(book)}</p>`),
    title: (book, page) => `${back(book, page)}<div class="abs mid"><h1 style="${size(book.title, 30, 26, 22)}">${E(book.title)}</h1><p>${E(subject(book))}<br>${E(book.period)}</p></div>`,
    letter: message, closing: message,
    contents: (book, page) => `${back(book, page)}${page.first ? `<h2 class="abs ch">${design.contentsTitle ?? '차례'}</h2>` : ''}<div class="list${page.rows.length <= 13 ? ' few' : ''}">${page.rows.map(({section, page: no}) => `<a class="row" data-goto="${no}" style="--c:${tone(section, design.tones)}"><i>${section.number ? (design.no ?? pad)(section.number) : '·'}</i><span>${E(section.name)}</span><em>${section.works.length}점</em><u>${no}</u></a>`).join('')}</div>${foot(book, page)}`,
    opener: (book, page, image) => `${back(book, page)}${design.opener(book, page, image)}${foot(book, page)}`,
    works: (book, page, image) => `${back(book, page)}${design.head(book, page)}${cells(book, page, page.works, image)}${foot(book, page)}`,
    compare: (book, page, image) => `${back(book, page)}<h2 class="abs cmp">처음과 지금</h2>${cells(book, page, [page.first, page.last], image, ['처음', '지금'])}${foot(book, page)}`,
    end: (book, page) => `${back(book, page)}<h2 class="abs eh">${one(book) ? '이 책을 만든 사람' : design.endTitle ?? '함께한 작가들'}</h2><div class="abs names${authors(book).length > 30 ? ' many' : ''}">${authors(book).map((s, i) => `<div style="--c:${tone(s, design.tones)}"><i>${s.number ? (design.no ?? pad)(s.number) : i + 1}</i><span>${E(s.name)}</span></div>`).join('')}</div>${design.endMore?.(book) ?? ''}<div class="abs col">${E(book.title)} · ${E(book.className)} · ${E(book.year)}<br>${book.teacher ? `엮은이 ${E(book.teacher)} · ` : ''}모두의 교실</div>`,
  };
}
