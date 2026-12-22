/** 01 갤러리: a museum catalogue. Noto Serif KR + IBM Plex Sans KR. */
import {workCount} from './layout.mjs';
const E = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[c]);
const pad = (n, size = 3) => String(n).padStart(size, '0');
const dots = date => String(date || '').replaceAll('-', '.');
const css = `
:root{--paper:#f6f3ed;--ink:#1c1b19;--ink2:#5f5a53;--ink3:#8f887e;--rule:#d8d2c7;--acc:#8e3a22}
body{font-family:BookSans,sans-serif;color:var(--ink)}
.rh{position:absolute;top:12mm;left:20mm;right:20mm;display:flex;justify-content:space-between;gap:8mm;font-size:7pt;letter-spacing:.12em;color:var(--ink3);white-space:nowrap}
.rh span{overflow:hidden;text-overflow:ellipsis}
.rh:after{content:'';position:absolute;left:0;right:0;top:5mm;border-top:.15mm solid var(--rule)}
.fo{position:absolute;bottom:11mm;left:20mm;right:20mm;display:grid;grid-template-columns:1fr auto 1fr;gap:6mm;font-size:7pt;letter-spacing:.08em;color:var(--ink3);white-space:nowrap}
.fo span{overflow:hidden;text-overflow:ellipsis}.fo span:last-child{text-align:right}
.fo b{font-family:BookSerif,serif;font-weight:400;font-size:8.5pt;letter-spacing:.05em;color:var(--ink)}
.mat{background:#fff;border:.15mm solid #e4dfd5}
.cover{background:var(--paper)}
.cover .eyebrow{left:20mm;top:20mm;font-size:7pt;letter-spacing:.3em;color:var(--acc)}
.cover .year{right:20mm;top:20mm;font-size:7pt;letter-spacing:.2em;color:var(--ink3)}
.cover .mat{left:34mm;right:34mm;top:40mm;height:152mm;padding:9mm}
.cover .mat .fig{width:100%;height:100%}
.cover h1{left:20mm;right:20mm;top:204mm;font-family:BookSerif,serif;font-weight:300;font-size:32pt;letter-spacing:-.02em;line-height:1.2;-webkit-line-clamp:2}
.cover h1.long{font-size:23pt}
.cover .sub{left:20mm;right:20mm;top:236mm;font-family:BookSerif,serif;font-size:11pt;color:var(--ink2)}
.cover .meta{left:20mm;right:20mm;bottom:20mm;display:grid;grid-template-columns:1fr 1.2fr 1fr;gap:4mm;border-top:.35mm solid var(--ink);padding-top:3mm}
.cover .meta div{font-size:7pt;letter-spacing:.06em;color:var(--ink3)}
.cover .meta b{display:block;font-family:BookSerif,serif;font-weight:400;font-size:9.5pt;letter-spacing:0;color:var(--ink);margin-top:1.2mm}
.back .mark{left:20mm;right:20mm;bottom:20mm;border-top:.35mm solid var(--ink);padding-top:3mm;font-family:BookSerif,serif;font-size:9.5pt;color:var(--ink2)}
.spine p{position:absolute;left:50%;top:26mm;transform-origin:0 0;transform:rotate(90deg) translateY(-50%);white-space:nowrap;font-family:BookSerif,serif;font-size:10pt;line-height:1}
.title h1{left:20mm;right:20mm;top:96mm;text-align:center;font-family:BookSerif,serif;font-weight:300;font-size:27pt;line-height:1.35;letter-spacing:-.02em}
.title p{left:20mm;right:20mm;top:140mm;text-align:center;font-family:BookSerif,serif;font-size:11pt;line-height:2;color:var(--ink2)}
.title i{left:50%;top:80mm;width:12mm;margin-left:-6mm;border-top:.35mm solid var(--acc)}
.letter h2,.closing h2{left:30mm;top:42mm;font-family:BookSerif,serif;font-weight:300;font-size:24pt}
.letter .body,.closing .body{left:30mm;right:30mm;top:68mm;font-family:BookSerif,serif;font-size:11.5pt;line-height:2.15}
.letter .body.next,.closing .body.next{top:42mm}
.letter .sign,.closing .sign{display:block;margin-top:9mm;text-align:right;color:var(--ink2);font-size:11pt}
.closing{background:var(--paper)}
.contents h2{left:20mm;top:30mm;font-family:BookSerif,serif;font-weight:300;font-size:26pt}
.contents ol{left:20mm;right:20mm;top:52mm;list-style:none}
.contents ol.next{top:28mm}
.contents li a{display:flex;align-items:baseline;gap:4mm;padding:1.75mm 0;border-bottom:.15mm solid var(--rule)}
.contents li i{font-style:normal;font-family:BookSerif,serif;font-size:9pt;color:var(--acc);width:9mm}
.contents li span{font-family:BookSerif,serif;font-size:11.5pt}
.contents li em{font-style:normal;font-size:7.5pt;color:var(--ink3)}
.contents li u{text-decoration:none;margin-left:auto;font-family:BookSerif,serif;font-size:10pt;color:var(--ink2)}
.opener{background:var(--paper)}
.opener .mat{left:20mm;right:20mm;top:22mm;height:170mm;padding:9mm}
.opener .mat .fig{width:100%;height:100%}
.opener .plate{left:20mm;right:20mm;top:195mm;font-size:7pt;letter-spacing:.06em;color:var(--ink3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.opener .no{left:20mm;top:208mm;font-family:BookSerif,serif;font-weight:200;font-size:60pt;line-height:1;color:var(--acc)}
.opener h2{left:72mm;right:20mm;top:208mm;font-family:BookSerif,serif;font-weight:600;font-size:24pt;letter-spacing:-.01em;white-space:nowrap}
.opener .info{left:72mm;top:223mm;font-size:8pt;color:var(--ink3)}
.opener .q{left:72mm;right:20mm;top:236mm;font-family:BookSerif,serif;font-size:11pt;line-height:1.75;color:var(--ink2);-webkit-line-clamp:3}
.grid{position:absolute;left:20mm;right:20mm;top:26mm;bottom:24mm;display:grid;gap:9mm 10mm;grid-template-columns:minmax(0,1fr) minmax(0,1fr);grid-template-rows:minmax(0,1fr) minmax(0,1fr)}
.grid.n1{grid-template-columns:minmax(0,1fr);grid-template-rows:minmax(0,1fr)}
.grid.n2{grid-template-columns:minmax(0,1fr)}
.grid.n3 .cell:first-child{grid-column:1/-1}
.cell{display:flex;flex-direction:column;min-height:0;min-width:0}
.cell .box{flex:1;min-height:0;background:var(--paper);padding:5mm;display:flex}
.cell .box .fig{flex:1}
.cap{display:grid;grid-template-columns:13mm minmax(0,1fr);padding-top:3mm;row-gap:.8mm}
.cap i{font-style:normal;font-size:7pt;letter-spacing:.06em;color:var(--acc);padding-top:.9mm}
.cap .t{font-family:BookSerif,serif;font-size:10.5pt;line-height:1.4;font-weight:500;-webkit-line-clamp:1}
.cap .m{grid-column:2;font-size:7pt;color:var(--ink3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.cap .d{grid-column:2;font-family:BookSerif,serif;font-size:8.6pt;line-height:1.7;color:var(--ink2);margin-top:.6mm;-webkit-line-clamp:3}
.n1 .cap .d{-webkit-line-clamp:9;font-size:9.6pt}.n2 .cap .d{-webkit-line-clamp:5;font-size:9.2pt}
.compare h2{left:20mm;right:20mm;top:26mm;text-align:center;font-family:BookSerif,serif;font-weight:300;font-size:22pt}
.compare .lead{left:20mm;right:20mm;top:40mm;text-align:center;font-family:BookSerif,serif;font-size:10pt;color:var(--ink2)}
.compare .grid{top:54mm}
.end{background:#1c1b19;color:#ece6db}
.end h2{left:20mm;top:30mm;font-family:BookSerif,serif;font-weight:300;font-size:26pt}
.end .names{left:20mm;right:20mm;top:58mm;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));column-gap:8mm}
.end .names div{display:flex;align-items:baseline;gap:3mm;border-top:.15mm solid #47433d;padding:2.6mm 0;font-family:BookSerif,serif;font-size:11pt}
.end .names i{font-style:normal;font-family:BookSans,sans-serif;font-size:7pt;color:#a79f93;width:6mm}
.end .col{left:20mm;right:20mm;bottom:20mm;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:4mm;border-top:.15mm solid #47433d;padding-top:3mm;font-size:7pt;color:#a79f93}
.end .col b{display:block;font-family:BookSerif,serif;font-weight:400;font-size:9pt;color:#ece6db;margin-top:1.2mm}
`;
const fig = (work, image) => `<div class="fig"><img src="${E(image(work))}" alt=""></div>`;
const foot = (left, page, right) => `<div class="fo"><span>${E(left)}</span><b>${pad(page.no)}</b><span>${E(right)}</span></div>`;
const cell = (work, n, image) => `<div class="cell"><div class="box">${fig(work, image)}</div><div class="cap"><i>${pad(n)}</i><div class="t clamp">${E(work.title)}</div><div class="m">${E([work.maker, dots(work.date), work.room].filter(Boolean).join(' · '))}</div>${work.text ? `<div class="d clamp">${E(work.text)}</div>` : ''}</div></div>`;
const message = (heading, book, page) => `${page.first ? `<h2 class="abs">${heading}</h2>` : ''}<div class="abs body pre${page.first ? '' : ' next'}">${E(page.text)}${page.last && book.teacher ? `<span class="sign">${E(book.teacher)}</span>` : ''}</div>${foot(book.title, page, book.className)}`;
const subject = book => book.kind === 'student' ? `${book.sections[0].name}의 작품집` : `${book.className} 작품 모음`;

export const gallery = {
  css,
  cover: (book, work, image) => `<div class="abs eyebrow">${book.kind === 'student' ? 'MY GALLERY' : 'CLASS GALLERY'}</div><div class="abs year">${E(book.year)}</div><div class="abs mat">${fig(work, image)}</div>
<h1 class="abs clamp${book.title.length > 16 ? ' long' : ''}">${E(book.title)}</h1><div class="abs sub">${E(subject(book))}</div>
<div class="abs meta"><div>학급<b>${E(book.className)}</b></div><div>기간<b>${E(book.period)}</b></div><div>${book.kind === 'student' ? '작가' : '작가들'}<b>${book.kind === 'student' ? E(book.sections[0].name) : `${book.sections.filter(s => !s.shared).length}명`} · ${workCount(book)}점</b></div></div>`,
  back: book => `<div class="abs mark">${E(book.className)} · ${E(book.year)}</div>`,
  spine: book => `<p>${E(book.title)}　${E(book.kind === 'student' ? book.sections[0].name : book.className)}　${E(book.year)}</p>`,
  title: book => `<i class="abs"></i><h1 class="abs">${E(book.title)}</h1><p class="abs">${E(subject(book))}<br>${E(book.period)}</p>`,
  letter: (book, page) => message(book.kind === 'student' ? `${E(book.sections[0].name)}에게` : '여는 글', book, page),
  closing: (book, page) => message('맺음말', book, page),
  contents: (book, page) => `${page.first ? '<h2 class="abs">차례</h2>' : ''}<ol class="abs${page.first ? '' : ' next'}">${page.rows.map(({section, page: no}) => `<li><a data-goto="${no}"><i>${section.number ? pad(section.number, 2) : ''}</i><span>${E(section.name)}</span><em>작품 ${section.works.length}점</em><u>${pad(no)}</u></a></li>`).join('')}</ol>${foot(book.title, page, book.className)}`,
  opener: (book, page, image) => {
    const s = page.section, quote = page.work.text;
    return `<div class="abs mat">${fig(page.work, image)}</div><div class="abs plate">${E(page.work.title)} · ${dots(page.work.date)}</div><div class="abs no">${s.number ? pad(s.number, 2) : ''}</div><h2 class="abs">${E(s.name)}</h2><div class="abs info">작품 ${s.works.length}점</div>${quote ? `<div class="abs q clamp">${E(quote)}</div>` : ''}${foot(s.name, page, book.title)}`;
  },
  works: (book, page, image) => `<div class="rh"><span>${E(page.section.name)}</span><span>${E(book.title)}</span></div><div class="grid n${page.works.length}">${page.works.map((w, i) => cell(w, page.start + i + 1, image)).join('')}</div>${foot(book.className, page, book.year)}`,
  compare: (book, page, image) => `<h2 class="abs">처음과 지금</h2><div class="abs lead">한 해 동안 이만큼 자랐어요</div><div class="grid n2">${[page.first, page.last].map(w => `<div class="cell"><div class="box">${fig(w, image)}</div><div class="cap"><i>${w === page.first ? '처음' : '지금'}</i><div class="t clamp">${E(w.title)}</div><div class="m">${dots(w.date)} · ${E(w.room)}</div></div></div>`).join('')}</div>${foot(book.className, page, book.year)}`,
  end: book => `<h2 class="abs">${book.kind === 'student' ? '이 책을 만든 사람' : '함께한 작가들'}</h2><div class="abs names">${book.sections.filter(s => !s.shared).map(s => `<div><i>${s.number ? pad(s.number, 2) : ''}</i>${E(s.name)}</div>`).join('')}</div>
<div class="abs col"><div>책 이름<b>${E(book.title)}</b></div><div>엮은이<b>${E(book.teacher || book.className)}</b></div><div>만든 곳<b>모두의 교실</b></div></div>`,
};
