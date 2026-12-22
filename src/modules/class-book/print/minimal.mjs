/** 05 미니멀: a quiet four-column grid in black and white. */
import {E, authors, count, fig, make, one, pad, size, subject} from './kit.mjs';
const bar = (cls, cells) => `<div class="${cls}">${cells.map(c => `<span class="line">${E(c)}</span>`).join('')}</div>`;
export const minimal = make({
  fonts: ['plex'],
  css: `
body{font-family:var(--plex);color:#161616}
.side{background:#fff}
.hd,.fo{position:absolute;left:16mm;right:16mm;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:3mm;font-size:7pt;color:#6f6f6f}.hd{top:14mm}.fo{bottom:13mm}.hd span:last-child,.fo span:last-child{text-align:right}.fo span:last-child{font-weight:700;color:#161616}
.cover .img{left:16mm;top:40mm;width:118mm;height:146mm;background:#f2f2f0;padding:8mm;display:flex}.cover .img .fig{flex:1}
.cover h1{left:16mm;right:50mm;bottom:38mm;font-weight:300;letter-spacing:-.03em;line-height:1.25;-webkit-line-clamp:2}
.cover .num{right:16mm;bottom:38mm;font-weight:300;font-size:30pt;letter-spacing:-.03em;line-height:1.25}
.cover .side4{left:142mm;right:16mm;top:40mm;font-size:8pt;line-height:1.8;color:#6f6f6f}.cover .side4 b{display:block;color:#161616}.cover .side4 div{margin-bottom:5mm}
.back .mark{left:16mm;bottom:13mm;font-size:8pt}
.mid{left:16mm;right:16mm;top:120mm;text-align:left}.mid h1,.mh,.ch,.cmp,.eh{font-weight:300;letter-spacing:-.02em}.mid p{font-size:9pt;color:#6f6f6f}
.mh{left:16mm;top:40mm;font-size:22pt}.mb{left:69mm;right:16mm;top:41mm;font-size:9.8pt;line-height:2.2}.mb.next{top:41mm}.sign{text-align:left;font-weight:700}
.ch{left:16mm;top:40mm;font-size:22pt}.list{left:69mm;right:16mm;top:40mm;grid-template-columns:minmax(0,1fr)!important;grid-template-rows:none;grid-auto-flow:row}
.row{border-top:.2mm solid #e0e0e0;padding:1.9mm 0;font-size:9.4pt}.row i{width:12mm;flex:none;color:#a8a8a8}.row em{margin-left:auto;font-size:8pt;color:#6f6f6f;flex:none}.row u{margin-left:0;width:18mm;text-align:right;color:#6f6f6f;flex:none}
.opener .big{left:16mm;top:36mm;font-weight:300;font-size:110pt;line-height:.9;letter-spacing:-.06em}.opener .nm{left:16mm;width:100mm;top:84mm;font-weight:700;font-size:22pt}
.opener .q{left:16mm;width:92mm;top:98mm;font-weight:300;font-size:10pt;line-height:1.75;color:#333;-webkit-line-clamp:4}
.opener .ix{left:121mm;right:16mm;top:40mm;font-size:8pt}.opener .ix div{display:grid;grid-template-columns:9mm minmax(0,1fr) auto;gap:1mm;border-top:.2mm solid #e0e0e0;padding:1.7mm 0}.opener .ix i{font-style:normal;color:#a8a8a8}.opener .ix u{text-decoration:none;color:#6f6f6f}
.opener .img{left:16mm;right:16mm;bottom:28mm;height:136mm;background:#f2f2f0;padding:8mm;display:flex}.opener .img .fig{flex:1}
.grid{left:16mm;right:16mm;top:28mm;bottom:26mm;gap:8mm 6mm}.cell .fig{background:#f2f2f0;padding:6mm}
.cap{display:grid;grid-template-columns:10mm minmax(0,1fr);padding-top:2.4mm;font-size:8pt;row-gap:.6mm}.cap i{font-style:normal;color:#a8a8a8}.cap>*:not(i){grid-column:2}.cap .t{font-weight:700;font-size:8.6pt}.cap .m{color:#6f6f6f;font-size:7.4pt}.cap .s{color:#444;font-size:8pt;line-height:1.65}.n1 .cap .s{font-size:9.4pt}
.cmp{left:16mm;top:28mm;font-size:22pt}.compare .grid{top:46mm}.tag{font-weight:700;color:#161616}
.eh{left:16mm;width:44mm;top:40mm;font-size:20pt;line-height:1.3}.names{left:69mm;right:16mm;top:40mm;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));column-gap:4mm;font-size:9.4pt}.names div{border-top:.2mm solid #e0e0e0;padding:2.4mm 0;display:flex;gap:3mm}.names i{font-style:normal;color:#a8a8a8;width:7mm}
.end .col{left:69mm;bottom:30mm;font-size:8pt;line-height:1.8;color:#6f6f6f}
`,
  behind: (book, page) => bar('hd', [page.section?.number ? pad(page.section.number) : '', page.section?.name ?? '', page.works ? `${pad(page.start + 1)}–${pad(page.start + page.works.length)}` : '', book.year]),
  cell: ({work, image, number, label, caption}) => `<div class="cell"><div class="box">${fig(work, image)}</div><div class="cap"><i>${label ? '' : pad(number)}</i>${caption}</div></div>`,
  head: () => '',
  foot: (book, page) => bar('fo', [book.title, book.className, '', pad(page.no, 3)]),
  cover: (book, [work], image) => `${bar('hd', [book.className, '', '', book.year])}<div class="abs img">${fig(work, image)}</div><div class="abs side4"><div><b>작품</b>${count(book)}점</div><div><b>${one(book) ? '작가' : '사람'}</b>${one(book) ? E(one(book)) : `${authors(book).length}명`}</div><div><b>기간</b>${E(book.period)}</div></div><h1 class="abs clamp" style="${size(book.title, 32, 28, 23)}">${E(book.title)}</h1><div class="abs num">${E(book.year.slice(2))}</div>`,
  opener: (book, page, image) => {
    const works = page.section.works, shown = works.length > 9 ? works.slice(0, 8) : works, before = book.sections.slice(0, book.sections.indexOf(page.section)).reduce((n, s) => n + s.works.length, 0);
    return `<div class="abs big">${page.section.number ? pad(page.section.number) : ''}</div><div class="abs nm line">${E(page.section.name)}</div>${page.work.text ? `<div class="abs q clamp">${E(page.work.text)}</div>` : ''}<div class="abs ix">${shown.map((w, i) => `<div><i>${pad(before + i + 1)}</i><span class="line">${E(w.title)}</span><u>${E(w.date.slice(5).replace('-', '.'))}</u></div>`).join('')}${works.length > shown.length ? `<div><i></i><span>외 ${works.length - shown.length}점</span></div>` : ''}</div><div class="abs img">${fig(page.work, image)}</div>`;
  },
});
