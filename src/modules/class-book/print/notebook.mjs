/** 10 공책: a school notebook with ruled pages, clips and pen writing. */
import {E, authors, count, fig, halftone, make, meta, one, rules, sheet, size} from './kit.mjs';
const clip = (x, y, r) => `<svg viewBox="0 0 20 50" class="abs" style="left:${x}mm;top:${y}mm;width:6mm;height:15mm;transform:rotate(${r}deg)"><path d="M6 46V8a4 4 0 0 1 8 0V40a2.6 2.6 0 0 1 -5.2 0V12" fill="none" stroke="#8d949c" stroke-width="1.8" stroke-linecap="round"/></svg>`;
const holes = [20, 71, 122, 173, 224, 275].map(y => `<circle cx="10.5" cy="${y}" r="2.6" fill="#d3d0c5"/><path d="M8.1 ${y - .9}a2.6 2.6 0 0 1 4.8 0" fill="none" stroke="#aaa69a" stroke-width=".5"/>`).join('');
const paper = sheet(rules({first: 26.9, step: 9, color: '#bcd3e8'}) + '<path d="M24.2 -3V300" stroke="#f0a7a1" stroke-width=".4"/>' + holes);
const kraft = sheet(halftone({x: -6, y: 40.4, w: 222, h: 260, step: 2.4, dot: .7, color: '#d3b684'}));
const slip = (inner, [x, y, w, h, r]) => `<div class="slip" style="left:${x}mm;top:${y}mm;width:${w}mm;height:${h}mm;transform:rotate(${r}deg)">${inner}</div>${clip(x + w / 2 - 3, y - 7, r * 3)}`;
export const notebook = make({
  fonts: ['pen', 'hahmlet', 'gaegu'],
  css: `
body{font-family:var(--hahmlet);color:#2d3340}
.page{background:#fdfdf8}.cover{background:linear-gradient(#2f6f5e 40mm,#c9a873 40mm)}
.fo{position:absolute;bottom:9mm;right:16mm;font-family:var(--pen);font-size:17pt;color:#2a3f8f}
.who{position:absolute;right:16mm;top:12mm;font-size:8.6pt}.who b{display:inline-block;border-bottom:.3mm solid #2d3340;min-width:16mm;text-align:center;font-family:var(--pen);font-weight:400;font-size:16pt;line-height:1.1;color:#2a3f8f;margin-left:1.6mm}
.slip{position:absolute;display:flex;flex-direction:column;background:#fff;padding:3mm 3mm 2.6mm;box-shadow:0 .6mm 1.8mm rgba(0,0,0,.18)}.slip>.fig{flex:1;background:#f6f5ee}
.slip .t{font-family:var(--pen);font-size:19pt;line-height:1.15;color:#2a3f8f;margin-top:2mm;-webkit-line-clamp:1}.slip .m{font-size:7.6pt;color:#5f6775;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.slip .s{font-family:var(--pen);font-size:14.5pt;line-height:1.12;color:#2a3f8f;margin-top:.6mm;-webkit-line-clamp:2}.n2 .slip .s{-webkit-line-clamp:3}.n1 .slip .s{-webkit-line-clamp:7;font-size:17pt}
.cover .brand{left:16mm;top:11mm;font-family:var(--gaegu);font-weight:700;font-size:16pt;color:#f5efe0;letter-spacing:.1em}
.cover .big{left:16mm;width:92mm;top:46mm;font-family:var(--gaegu);font-weight:700;font-size:36pt;line-height:1.25;color:#3a2f22}
.cover .slip{color:#3a2f22}
.cover .label{left:24mm;right:24mm;top:164mm;background:#fbf7ec;border:.5mm solid #3a2f22;border-radius:3mm;padding:4mm 8mm 7mm}.label div{display:flex;align-items:baseline;border-bottom:.3mm solid #8c7b63;padding:5.4mm 0 1.6mm;font-size:12pt}.label b{width:26mm;flex:none;font-weight:600}.label span{font-family:var(--pen);color:#2a3f8f;line-height:1;font-size:27pt}
.cover .foot{left:16mm;right:16mm;bottom:12mm;display:flex;justify-content:space-between;font-family:var(--gaegu);font-weight:700;font-size:13pt;color:#3a2f22}
.back .mark{left:16mm;bottom:12mm;font-family:var(--gaegu);font-weight:700;font-size:13pt;color:#3a2f22}.spine p{font-family:var(--gaegu);font-weight:700;top:46mm;color:#3a2f22}
.mid{left:34mm}.mid h1,.mh,.ch,.cmp,.eh{font-family:var(--gaegu);font-weight:700}.mid p{font-family:var(--pen);font-size:20pt;line-height:1.6;color:#2a3f8f}
.mh{left:30mm;top:27.4mm;font-size:20pt;line-height:8.5mm}.mb{left:30mm;right:16mm;top:44.4mm;font-family:var(--pen);font-size:18pt;line-height:9mm;color:#2a3f8f}.mb.next{top:26.4mm}
.ch{left:30mm;top:27.4mm;font-size:20pt;line-height:8.5mm}.list{left:30mm;right:18mm;top:44.9mm;grid-template-rows:repeat(13,18mm);column-gap:14mm}.list.few{right:50mm}
.row{height:18mm;align-items:flex-end;padding-bottom:1.2mm;font-family:var(--pen);font-size:22pt;line-height:1;color:#2a3f8f}.row i{width:12mm;flex:none}.row em{font-size:15pt;color:#5f6775;margin-left:3mm;flex:none}.row u:after{content:'쪽'}
.opener .name{left:30mm;right:18mm;top:27mm;font-family:var(--gaegu);font-weight:700;font-size:30pt;line-height:1.2}.opener .name small{font-size:15pt;color:#5f6775;margin-left:3mm}
.head{display:none}
.cmp{left:30mm;top:16mm;font-size:24pt}.tag{color:#d23c32}
.eh{left:30mm;top:27.4mm;font-size:20pt;line-height:8.5mm}.names{left:30mm;right:18mm;top:44.9mm;display:grid;grid-template-columns:repeat(4,minmax(0,1fr))}.names div{height:9mm;display:flex;align-items:flex-end;padding-bottom:1mm;font-family:var(--pen);font-size:20pt;line-height:1;color:#2a3f8f}.names i{font-style:normal;font-size:15pt;width:8mm;color:#5f6775}
.end .col{left:30mm;bottom:28mm;font-family:var(--pen);font-size:18pt;line-height:9mm;color:#d23c32}
`,
  no: String,
  behind: (book, page) => paper + (page.section ? `<div class="who">이름<b>${E(page.section.name)}</b></div>` : ''),
  spots: {1: [[38, 34, 150, 222, -1]], 2: [[34, 32, 128, 114, -1.2], [66, 158, 128, 114, 1.2]], 3: [[46, 32, 130, 114, -1], [32, 158, 78, 114, 1], [118, 157, 77, 115, -1]], 4: [[32, 32, 78, 116, -1.2], [118, 35, 77, 113, 1.4], [32, 159, 78, 113, 1], [118, 157, 77, 115, -1]], compare: [[34, 40, 128, 110, -1.2], [66, 162, 128, 110, 1.2]]},
  cell: ({work, image, spot, caption}) => slip(fig(work, image) + caption, spot),
  head: () => '',
  foot: (book, page) => `<div class="fo">${page.no}</div>`,
  cover: (book, [work], image) => `${kraft}<div class="abs brand">${one(book) ? '나의 종합장' : '우리 반 종합장'}</div><div class="abs big">${E(book.year)}<br>${one(book) ? '내 작품' : '우리 반'}<br>공책</div>${slip(fig(work, image), [96, 48, 94, 104, 3])}<div class="abs label"><div><b>제목</b><span class="line" style="${size(book.title, 27, 25, 19)}">${E(book.title)}</span></div><div><b>학급</b><span class="line">${E(book.className)}</span></div>${one(book) || book.teacher ? `<div><b>${one(book) ? '이름' : '선생님'}</b><span class="line">${E(one(book) || book.teacher)}</span></div>` : ''}</div><div class="abs foot"><span>${one(book) ? '' : `우리 반 ${authors(book).length}명 · `}작품 ${count(book)}점</span><span>${E(book.period)}</span></div>`,
  back: book => `${kraft}<div class="abs mark">${E(book.className)} · ${E(book.year)}</div>`,
  opener: (book, page, image) => `<div class="abs name line">${E(page.section.name)}<small>작품 ${page.section.works.length}점</small></div>${slip(`${fig(page.work, image)}<div class="t clamp">${E(page.work.title)}</div><div class="m">${meta(page.work)}</div>${page.work.text ? `<div class="s clamp">${E(page.work.text)}</div>` : ''}`, [36, 58, 152, 200, -1])}`,
  contentsTitle: '차례', endTitle: '우리 반 친구들',
});
