/** 03 매거진: large type, one strong colour per child, pictures sized by their shape. */
import {E, authors, count, fig, make, meta, one, pad, photo, size, tone} from './kit.mjs';
const side = page => page.no % 2 ? 'right' : 'left';
const tab = (page, color) => page.section.number ? `<div class="tab ${side(page)}" style="top:${16 + (page.section.number - 1) % 24 * 10.6}mm;background:${color}"><span>${pad(page.section.number)}</span></div>` : '';
/** Six columns: a wide picture gets four of them beside a tall one. */
function spans(works) {
  const pair = (a, b) => a.wide === b.wide ? [3, 3] : a.wide ? [4, 2] : [2, 4];
  if (works.length < 3) return works.map(() => 6);
  return works.length === 3 ? [6, ...pair(works[1], works[2])] : [...pair(works[0], works[1]), ...pair(works[2], works[3])];
}
export const magazine = make({
  fonts: ['black', 'plex'],
  css: `
body{font-family:var(--plex);color:#121212}
.tab{position:absolute;width:16mm;height:14mm;color:#fff;font-family:var(--black);font-size:10pt;display:flex;align-items:center}
.tab.right{right:-6mm;padding-left:2.6mm}.tab.left{left:-6mm;justify-content:flex-end;padding-right:2.6mm}
.side{background:#fff}
.cover .img{left:-6mm;right:-6mm;top:44mm;bottom:-6mm;background:#eee}.front .img,.back .img{right:-3mm}.front .img{left:0}
.cover .mast{left:12mm;right:52mm;top:9mm;font-family:var(--black);line-height:1.05;letter-spacing:-.04em;height:32mm;display:flex;align-items:center}
.cover .issue{right:12mm;top:13mm;text-align:right;font-weight:700;font-size:8pt;line-height:1.8}
.cover .issue b{display:block;font-family:var(--black);font-weight:400;font-size:24pt;line-height:1.2}
.cover .lines{left:12mm;right:40mm;bottom:22mm;display:flex;flex-direction:column;align-items:flex-start;gap:1.8mm}
.cover .lines div{background:#fff;padding:1.8mm 3.4mm;font-family:var(--black);font-size:16pt;line-height:1.3;max-width:100%}.cover .lines .y{background:#ffd23f}
.back .mark{left:12mm;bottom:14mm;font-family:var(--black);font-size:14pt}.spine p{font-family:var(--black)}
.mid{left:12mm;right:12mm;top:12mm;text-align:left}.mid h1{font-family:var(--black);font-weight:400;font-size:56pt!important;line-height:1.1;letter-spacing:-.03em}.mid p{font-weight:700;font-size:10pt}
.mh,.ch,.cmp,.eh{font-family:var(--black);font-weight:400;letter-spacing:-.03em}
.mh{left:12mm;top:12mm;font-size:48pt}.mb{left:42mm;right:18mm;top:58mm;font-size:11pt}.sign{font-weight:700}
.ch{left:12mm;top:10mm;font-size:52pt}.list{left:12mm;right:12mm;top:44mm;column-gap:8mm}
.row{border-top:.5mm solid #121212;padding:2.5mm 0;font-family:var(--black);font-size:15pt}.row i{font-size:20pt;width:17mm;flex:none;color:var(--c)}.row em{font-family:var(--plex);font-size:8pt;color:#666;margin-left:3mm;flex:none}.row u{font-family:var(--plex);font-weight:700;font-size:10pt}
.opener .bgc{left:-6mm;right:-6mm;top:-6mm;bottom:-6mm}
.opener .num{left:10mm;top:4mm;font-family:var(--black);font-size:140pt;line-height:1;color:transparent;-webkit-text-stroke:.7mm #fff;letter-spacing:-.05em}
.opener .name{left:12mm;right:12mm;top:62mm;font-family:var(--black);font-size:48pt;line-height:1.2;color:#fff}
.opener .card{left:12mm;right:12mm;top:92mm;height:138mm;background:#fff;padding:5mm;display:flex}.opener .card .fig{flex:1;background:#f3f3f3}
.opener .say{left:12mm;right:52mm;top:238mm;color:#fff;font-family:var(--black);font-size:15pt;line-height:1.4}.opener .say p{font-family:var(--plex);font-size:9pt;line-height:1.65;margin-top:1.5mm;-webkit-line-clamp:4}
.opener .stat{right:12mm;top:236mm;color:#fff;text-align:right;font-weight:700;font-size:8pt}.opener .stat b{display:block;font-family:var(--black);font-weight:400;font-size:42pt;line-height:1.1}
.opener .fo,.opener .fo2{color:#fff}
.works .top{left:-6mm;right:-6mm;top:-6mm;height:15mm}
.head{left:12mm;right:12mm;top:14mm;display:flex;justify-content:space-between;gap:6mm;font-weight:700;font-size:8pt}
.grid{left:12mm;right:12mm;top:24mm;bottom:22mm;gap:7mm 6mm;grid-template-columns:repeat(6,minmax(0,1fr))!important}
.cell .fig{background:#f3f3f3}.cap{border-top:.6mm solid #121212;margin-top:2.4mm;padding-top:2mm}
.cell .t{font-family:var(--black);font-size:13pt;line-height:1.3}.cell .m{font-size:7pt;font-weight:700;color:#777;margin-top:.8mm}.cell .s{font-size:8pt;line-height:1.6;color:#333;margin-top:1.2mm}.n1 .s{font-size:9.6pt}
.cmp{left:12mm;top:10mm;font-size:36pt}.compare .grid{top:32mm}.tag{color:#e0663f}
.fo{position:absolute;bottom:10mm;right:12mm;font-family:var(--black);font-size:12pt}.fo2{position:absolute;bottom:10.6mm;left:12mm;font-size:7pt;font-weight:700;color:#777}
.end,.closing{background:#ffd23f}.eh{left:12mm;right:12mm;top:12mm;font-size:54pt;line-height:1.1}
.names{left:12mm;right:12mm;bottom:42mm;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));column-gap:6mm}.names div{border-top:.6mm solid #121212;padding:2.5mm 0;font-family:var(--black);font-size:13pt;display:flex;gap:2.4mm;align-items:baseline}.names i{font-style:normal;font-family:var(--plex);font-weight:700;font-size:7.5pt}
.end .col{left:12mm;bottom:16mm;font-weight:700;font-size:8pt;line-height:1.8}
`,
  cell: ({work, image, i, page, caption}) => `<div class="cell" style="grid-column:span ${spans(page.works ?? [page.first, page.last])[i]}!important"><div class="box">${fig(work, image)}</div><div class="cap">${caption}</div></div>`,
  head: (book, page) => {const c = tone(page.section); return `<div class="abs top" style="background:${c}"></div><div class="abs head"><span class="line">${E(page.section.name)}</span><span>${E(book.year)}</span></div>${tab(page, c)}`;},
  foot: (book, page) => `<div class="fo2">${E(book.title)}</div><div class="fo">${pad(page.no)}</div>`,
  cover: (book, [work], image) => {
    const name = one(book) || '우리반', n = authors(book).length;
    return `<div class="abs img">${photo(work, image)}</div><div class="abs mast" style="font-size:${name.length <= 3 ? 80 : name.length <= 5 ? 52 : 34}pt">${E(name)}</div><div class="abs issue"><b>${E(book.year)}</b>${E(book.className)}<br>한 해 특별호</div><div class="abs lines"><div class="y">${one(book) ? `작품 ${count(book)}점의 한 해` : `특집 · ${n}명의 한 해`}</div><div>${E(book.title)}</div><div>전시실 작품 ${count(book)}점</div></div>`;
  },
  opener: (book, page, image) => {
    const c = tone(page.section);
    return `<div class="abs bgc" style="background:${c}"></div><div class="abs num">${page.section.number ? pad(page.section.number) : ''}</div><div class="abs name line">${E(page.section.name)}</div><div class="abs card">${fig(page.work, image)}</div><div class="abs say"><div class="line">${E(page.work.title)}</div><p class="clamp">${page.work.text ? E(page.work.text) : meta(page.work)}</p></div><div class="abs stat"><b>${pad(page.section.works.length)}</b>작품</div>${tab(page, '#111')}`;
  },
  endTitle: '내년에<br>또 만나요!',
});
