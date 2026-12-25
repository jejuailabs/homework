/** 02 스크랩북: photo cards, paper tape and handwriting on squared paper. */
import {E, authors, count, fig, make, one, rules, sheet, size, subject, tone} from './kit.mjs';
const TAPES = ['repeating-linear-gradient(45deg,#f7c9c9 0 2mm,#fbe3e3 2mm 4mm)', 'repeating-linear-gradient(90deg,#bfe3d6 0 1.5mm,#d9efe7 1.5mm 3mm)', 'linear-gradient(#f9d77e,#f9d77e)', 'repeating-linear-gradient(-45deg,#c9d6f2 0 2mm,#e1e8f8 2mm 4mm)'];
const star = (x, y, w, r, c) => `<svg viewBox="0 0 24 24" class="abs" style="left:${x}mm;top:${y}mm;width:${w}mm;transform:rotate(${r}deg)"><path d="M12 2l2.9 6.6 7.1.6-5.4 4.7 1.6 7-6.2-3.7-6.2 3.7 1.6-7L2 9.2l7.1-.6z" fill="none" stroke="${c}" stroke-width="1.6" stroke-linejoin="round"/></svg>`;
const heart = (x, y, w, r, c) => `<svg viewBox="0 0 24 24" class="abs" style="left:${x}mm;top:${y}mm;width:${w}mm;transform:rotate(${r}deg)"><path d="M12 21s-7.5-4.6-9.5-9.3C1 7.9 3.6 4.5 7 4.5c2 0 3.6 1.1 5 3 1.4-1.9 3-3 5-3 3.4 0 6 3.4 4.5 7.2C19.5 16.4 12 21 12 21z" fill="${c}"/></svg>`;
const card = (inner, [x, y, w, h, r], tape) => `<div class="pol" style="left:${x}mm;top:${y}mm;width:${w}mm;height:${h}mm;transform:rotate(${r}deg)"><div class="tape" style="background:${TAPES[tape % 4]}"></div>${inner}</div>`;
const paper = sheet(rules({first: 3, step: 6, columns: 6, color: '#e6d8bd'}));
export const scrapbook = make({
  fonts: ['jua', 'gaegu', 'dodum'],
  css: `
body{font-family:var(--dodum);color:#3b302a}
.page,.side{background:#f3ead8}
.tape{position:absolute;width:26mm;height:8mm;top:-4mm;left:50%;margin-left:-13mm;opacity:.92}
.pol{position:absolute;background:#fff;padding:4mm 4mm 0;box-shadow:0 .4mm .8mm rgba(0,0,0,.12),0 2.4mm 5mm rgba(60,40,20,.12);display:flex;flex-direction:column}
.pol .fig{flex:1;background:#f7f3ea}
.lb{font-family:var(--gaegu);text-align:center;padding:2mm 0 3mm;line-height:1.25}
.lb .t{font-weight:700;font-size:13.5pt;-webkit-line-clamp:1}.lb .m{font-size:9.5pt;color:#7a6a5d;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.lb .s{font-size:11pt;line-height:1.35;margin-top:.8mm;-webkit-line-clamp:2}.n2 .lb .s{-webkit-line-clamp:3}.n1 .lb .s{-webkit-line-clamp:6;font-size:13pt}
.hl{text-decoration:underline;text-decoration-color:#ffd96a;text-decoration-thickness:2.6mm;text-underline-offset:-1.6mm;text-decoration-skip-ink:none}
.stamp{position:absolute;border:.6mm solid #d9574b;color:#d9574b;border-radius:50%;display:flex;flex-direction:column;align-items:center;justify-content:center;font-family:var(--jua);transform:rotate(-12deg)}
.fo{position:absolute;bottom:9mm;left:50%;margin-left:-6.5mm;width:13mm;height:13mm;border-radius:50%;background:#fff;box-shadow:0 .4mm 1mm rgba(0,0,0,.12);font-family:var(--jua);font-size:10pt;display:flex;align-items:center;justify-content:center}
.cover h1{left:16mm;right:54mm;top:18mm;font-family:var(--jua);font-weight:400;line-height:1.15;-webkit-line-clamp:2}
.cover .sub{left:17mm;right:54mm;top:58mm;font-family:var(--gaegu);font-weight:700;font-size:16pt;color:#7a6a5d}
.cover .stamp{right:20mm;top:22mm;width:30mm;height:30mm;font-size:12pt}
.cover .foot{left:18mm;right:18mm;bottom:14mm;display:flex;justify-content:space-between;font-family:var(--gaegu);font-weight:700;font-size:14pt}
.back .mark,.spine p{font-family:var(--jua)}.back .mark{left:18mm;bottom:18mm;font-size:12pt}
.mid h1,.mh,.ch,.cmp,.eh{font-family:var(--jua);font-weight:400}.mid p{font-family:var(--gaegu);font-weight:700;font-size:15pt}
.mh,.ch,.eh{font-size:30pt}
.letter .trim:before,.closing .trim:before{content:'';position:absolute;left:18mm;right:18mm;top:26mm;bottom:28mm;background:#fffdf6;box-shadow:0 .4mm 1mm rgba(0,0,0,.1)}
.mb{font-family:var(--gaegu);font-size:14.5pt;line-height:1.72}.sign{font-weight:700}
.ch{left:18mm;top:20mm}.list{left:16mm;right:16mm;top:44mm;gap:3.6mm 5mm}
.row{background:#fff;padding:2.2mm 4mm;box-shadow:0 .4mm 1mm rgba(0,0,0,.1);gap:3mm;font-family:var(--jua);font-size:13pt}
.row i{width:10mm;height:10mm;flex:0 0 10mm;border-radius:50%;background:var(--c);color:#fff;font-size:10pt;display:flex;align-items:center;justify-content:center}
.row em,.row u{font-family:var(--gaegu);font-weight:700;font-size:11pt;color:#7a6a5d}.row u:after{content:'쪽'}
.opener .name{left:18mm;right:18mm;top:20mm;font-family:var(--jua);font-size:38pt;line-height:1.2}
.opener .name small{display:block;font-family:var(--gaegu);font-weight:700;font-size:15pt;color:#7a6a5d}
.head{left:18mm;right:18mm;top:11mm;font-family:var(--jua);font-size:15pt;display:flex;align-items:center;gap:3mm}.head i{width:5mm;height:5mm;flex:none;border-radius:50%}
.cmp{left:0;right:0;top:16mm;text-align:center;font-size:26pt}.tag{color:#d9574b;font-weight:700}
.eh{left:18mm;top:20mm}.names{left:16mm;right:16mm;top:46mm;display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:4mm}
.names div{background:#fff;padding:3mm 2mm;text-align:center;font-family:var(--jua);font-size:11pt;box-shadow:0 .3mm .8mm rgba(0,0,0,.1);transform:rotate(-1.6deg)}.names div:nth-child(even){transform:rotate(1.4deg)}
.names span{display:block}.names i{display:block;font-style:normal;font-family:var(--gaegu);font-size:9pt;color:#7a6a5d}
.end .col{left:0;right:0;bottom:26mm;text-align:center;font-family:var(--gaegu);font-weight:700;font-size:13pt;line-height:1.7}
`,
  behind: () => paper,
  spots: {1: [[26, 30, 158, 226, -1]], 2: [[20, 28, 136, 118, -1.6], [54, 152, 136, 118, 1.4]], 3: [[38, 28, 134, 118, -1.2], [18, 154, 84, 116, 1], [108, 152, 84, 118, -1.2]], 4: [[18, 28, 84, 116, -1.6], [109, 31, 83, 113, 1.4], [17, 153, 85, 117, 1], [108, 151, 84, 119, -1.2]], compare: [[24, 38, 134, 114, -1.5], [52, 156, 134, 114, 1.4]]},
  cell: ({work, image, spot, i, page, caption}) => card(`${fig(work, image)}<div class="lb">${caption}</div>`, spot, i + (page.section.number || 0)),
  head: (book, page) => `<div class="abs head"><i style="background:${tone(page.section)}"></i><span class="line">${E(page.section.name)}</span></div>`,
  foot: (book, page) => `<div class="fo">${page.no}</div>`,
  cover: (book, works, image) => {
    const spots = works.length > 2 ? [[52, 168, 104, 96, -1.5], [18, 90, 92, 94, -5], [104, 84, 90, 90, 4]] : works.length > 1 ? [[24, 86, 128, 98, -3], [62, 170, 126, 94, 2.5]] : [[30, 88, 150, 172, -2]];
    return `${paper}<h1 class="abs clamp" style="${size(book.title, 42, 36, 27)}">${E(book.title)}</h1><div class="abs sub line">${E(subject(book))}</div><div class="stamp">${E(book.year)}<small>${one(book) ? '내 작품' : '우리 반'}</small></div>${works.map((w, i) => [i, card(`${fig(w, image)}<div style="height:9mm"></div>`, spots[i], i)]).sort((a, b) => b[0] - a[0]).map(x => x[1]).join('')}${star(182, 178, 9, 12, '#e0663f')}${heart(16, 196, 8, -10, '#f08b8b')}${star(22, 78, 6, -8, '#2f7fc1')}<div class="abs foot"><span>${one(book) ? E(book.className) : `우리 반 ${authors(book).length}명`} · 작품 ${count(book)}점</span><span>${E(book.teacher)}</span></div>`;
  },
  back: book => `${paper}${star(98, 130, 14, 10, '#e0663f')}<div class="abs mark">${E(book.className)} · ${E(book.year)}</div>`,
  opener: (book, page, image) => `<div class="abs name line"><small>작품 ${page.section.works.length}점</small><span class="hl">${E(page.section.name)}</span></div>${card(`${fig(page.work, image)}<div class="lb"><div class="t clamp">${E(page.work.title)}</div>${page.work.text ? `<div class="s clamp">${E(page.work.text)}</div>` : ''}</div>`, [26, 62, 158, 196, -1.6], page.section.number || 0)}${heart(178, 52, 10, 14, tone(page.section))}`,
  endTitle: '모두 모여라!',
});
