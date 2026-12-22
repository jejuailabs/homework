/** 09 리소: two bright inks, halftone dots and hard shadows. */
import {E, authors, count, fig, halftone, make, meta, one, pad, sheet, size, subject} from './kit.mjs';
const PINK = '#ff5aa8', YELLOW = '#ffe14d', BLUE = '#2b5fd9';
const round = (cx, cy, r) => (x, y) => (x - cx) ** 2 + (y - cy) ** 2 < r * r;
const corner = (cx, cy, r, color) => halftone({x: Math.max(-6, cx - r), y: Math.max(-3, cy - r), w: Math.min(216, cx + r) - Math.max(-6, cx - r), h: Math.min(300, cy + r) - Math.max(-3, cy - r), color, inside: round(cx, cy, r)});
export const riso = make({
  fonts: ['dohyeon', 'plex'], tones: ['#e8388c'],
  css: `
body{font-family:var(--plex);color:${BLUE}}
.page,.side{background:#fbf8f1}
.fo{position:absolute;bottom:10mm;left:14mm;right:14mm;display:flex;justify-content:space-between;font-family:var(--dohyeon);font-size:11pt}.fo span{background:#fbf8f1;padding:.6mm 2mm;margin:0 -2mm}.fo span:first-child{color:#e8388c}
.cover h1{left:14mm;right:52mm;top:20mm;font-family:var(--dohyeon);font-weight:400;line-height:1.08;text-shadow:1.2mm 1mm 0 ${PINK};-webkit-line-clamp:3;padding:0 2mm 2mm 0}
.cover .sub{left:14mm;right:52mm;top:80mm;font-family:var(--dohyeon);font-size:17pt;color:#e8388c}
.cover .vol{right:14mm;top:22mm;width:32mm;height:32mm;border-radius:50%;background:${YELLOW};display:flex;align-items:center;justify-content:center;flex-direction:column;font-family:var(--dohyeon);font-size:18pt;line-height:1.2;transform:rotate(10deg)}.vol small{font-size:9.6pt}
.pic{background:#fff;border:.8mm solid ${BLUE};display:flex}.pic .fig{flex:1}
.cover .pic{left:32mm;right:24mm;top:98mm;height:152mm;box-shadow:4mm 4mm 0 ${PINK};padding:5mm}
.cover .foot{left:14mm;right:14mm;bottom:13mm;display:flex;justify-content:space-between;font-family:var(--dohyeon);font-size:13pt}.cover .foot span{background:#fbf8f1;padding:1mm 2.4mm;margin:0 -2.4mm}
.back .mark{left:14mm;bottom:14mm;font-family:var(--dohyeon);font-size:14pt;background:#fbf8f1;padding:1mm 2.4mm}.spine p{font-family:var(--dohyeon);font-size:12pt}
.mid{left:14mm;right:14mm;text-align:left}.mid h1,.mh,.ch,.cmp,.eh{font-family:var(--dohyeon);font-weight:400;text-shadow:1mm 1mm 0 ${PINK}}.mid h1{font-size:44pt!important;line-height:1.15}.mid p{font-family:var(--dohyeon);font-size:15pt;color:#e8388c}
.mh{left:14mm;top:20mm;font-size:42pt}.mb{color:#23408f}
.letter .mb,.closing .mb{left:18mm;right:18mm;padding:10mm 12mm;background:#fbf8f1;border:.8mm solid ${BLUE};box-shadow:3mm 3mm 0 ${YELLOW}}.mb.next{top:26mm}
.ch{left:14mm;top:16mm;font-size:42pt}.list{left:14mm;right:14mm;top:44mm;column-gap:10mm}.row{gap:3mm;padding:1.9mm 0;border-bottom:.4mm dashed ${BLUE};font-family:var(--dohyeon);font-size:16pt}.row i{font-size:20pt;color:var(--c);width:12mm;flex:none}.row em{font-family:var(--plex);font-size:8.6pt;flex:none}.row u{font-size:14pt}
.opener .num{left:14mm;top:8mm;font-family:var(--dohyeon);font-size:150pt;line-height:1;color:${PINK}}.opener .num2{left:17mm;top:11mm;font-family:var(--dohyeon);font-size:150pt;line-height:1;color:transparent;-webkit-text-stroke:.6mm ${BLUE}}
.opener .name{left:14mm;right:14mm;top:66mm;font-family:var(--dohyeon);font-size:44pt;line-height:1.25;text-shadow:1.1mm 1.1mm 0 ${YELLOW}}
.opener .pic{left:22mm;right:22mm;top:94mm;height:140mm;box-shadow:-4mm 4mm 0 ${PINK};padding:4mm;transform:rotate(1.2deg)}
.opener .q{left:14mm;right:14mm;top:244mm;font-family:var(--dohyeon);font-size:16pt;color:#e8388c}.opener .q p{font-family:var(--plex);font-size:9.4pt;line-height:1.65;color:${BLUE};-webkit-line-clamp:3;margin-top:1mm}
.opener .tags{right:14mm;top:26mm;display:flex}.opener .tags span{background:${BLUE};color:#fbf8f1;font-family:var(--dohyeon);font-size:15pt;padding:1.6mm 4.4mm}
.head{left:14mm;right:14mm;top:12mm;font-family:var(--dohyeon);font-size:18pt}
.grid{left:16mm;right:18mm;top:27mm;bottom:23mm;gap:8mm 10mm}.cell .pic{flex:1;min-height:0;padding:3mm;box-shadow:3mm 3mm 0 ${PINK}}.cell:nth-child(2) .pic,.cell:nth-child(3) .pic{box-shadow:3mm 3mm 0 ${YELLOW}}
.cell .t{font-family:var(--dohyeon);font-size:14.5pt;margin-top:4.4mm}.cell .m{font-size:7.6pt;color:#d42d7d;font-weight:700}.cell .s{font-size:8.4pt;line-height:1.55;margin-top:1mm}.n1 .s{font-size:10pt}
.cmp{left:14mm;top:12mm;font-size:32pt}.compare .grid{top:36mm}
.end{background:${BLUE};color:#fbf8f1}.eh{left:14mm;right:14mm;top:18mm;font-size:46pt;line-height:1.15}
.names{left:14mm;right:14mm;top:78mm;display:flex;flex-wrap:wrap;gap:3mm}.names div{background:#fbf8f1;color:${BLUE};font-family:var(--dohyeon);font-size:15pt;padding:1.6mm 4mm}.names i{display:none}.names div:nth-child(3n){background:${PINK};color:#1b2f6d}.names div:nth-child(4n){background:${YELLOW};color:${BLUE}}
.end .col{left:14mm;bottom:16mm;font-size:9pt;line-height:1.8;background:${BLUE};padding:1mm 2mm 1mm 0}
`,
  behind: (book, page) => page.type === 'works' || page.type === 'compare' ? '' : sheet(page.type === 'opener' ? corner(200, 290, 110, YELLOW) : corner(200, 290, 90, PINK)),
  cell: ({work, image, caption}) => `<div class="cell"><div class="pic">${fig(work, image)}</div>${caption}</div>`,
  head: (book, page) => `<div class="abs head line">${E(page.section.name)}</div>`,
  foot: (book, page) => page.type === 'end' ? '' : `<div class="fo"><span>${E(book.title)}</span><span>${pad(page.no)}</span></div>`,
  cover: (book, [work], image) => `${sheet(corner(0, 290, 120, PINK) + corner(205, 0, 96, YELLOW))}<h1 class="abs clamp" style="${size(book.title, 56, 42, 30)}">${E(book.title)}</h1><div class="abs sub line">${E(subject(book))}</div><div class="abs vol">${E(book.year)}<small>${one(book) ? '한 해' : `${authors(book).length}명`}</small></div><div class="abs pic">${fig(work, image)}</div><div class="abs foot"><span>작품 ${count(book)}점</span><span>${E(book.teacher || book.className)}</span></div>`,
  back: book => `${sheet(corner(105, 150, 70, YELLOW) + corner(120, 165, 50, PINK))}<div class="abs mark">${E(book.className)} · ${E(book.year)}</div>`,
  opener: (book, page, image) => {const no = page.section.number ? pad(page.section.number) : ''; return `<div class="abs num">${no}</div><div class="abs num2">${no}</div><div class="abs tags"><span>작품 ${page.section.works.length}점</span></div><div class="abs name line">${E(page.section.name)}</div><div class="abs pic">${fig(page.work, image)}</div><div class="abs q"><div class="line">${E(page.work.title)}</div><p class="clamp">${page.work.text ? E(page.work.text) : meta(page.work)}</p></div>`;},
  endTitle: '모두<br>고마워요!',
});
