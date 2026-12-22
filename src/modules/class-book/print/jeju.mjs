/** 04 제주: oreum hills, sea and tangerine. */
import {E, authors, count, fig, make, meta, one, sheet, size, spineText, subject} from './kit.mjs';
const WAVE = d => { let out = ''; for (let x = -30; x < 260; x += 40) out += `Q${x + 10} ${d - 6} ${x + 20} ${d}T${x + 40} ${d}`; return `M-30 ${d}${out}`; };
/** The land sits on the bottom edge; k is its height in mm. */
const land = k => sheet(`<g transform="translate(0 ${300 - k}) scale(1 ${k / 120})"><path d="M-6 74Q30 40 60 58Q80 30 110 22Q140 30 160 50Q185 38 216 58V126H-6Z" fill="#8fb07a"/><path d="M-10 80Q25 52 55 74Q90 56 120 72Q160 50 220 74V126H-10Z" fill="#5f8a4c"/><path d="${WAVE(92)}V126H-30Z" fill="#4fa3a5"/><path d="${WAVE(101)}V126H-30Z" fill="#2f7f86"/><path d="${WAVE(97)}" fill="none" stroke="#fffaf0" stroke-width=".6" opacity=".8"/></g>`);
export const jeju = make({
  fonts: ['batang', 'dodum'],
  css: `
body{font-family:var(--dodum);color:#263b3a}
.page{background:#f6f0e3}.cover{background:linear-gradient(#d7ecea,#f6f0e3 60%)}
.fo{position:absolute;bottom:8mm;left:0;right:0;text-align:center;font-family:var(--batang);font-weight:700;font-size:11pt;color:#fff}
.cover .sun{right:24mm;top:24mm;width:40mm;height:40mm;border-radius:50%;background:radial-gradient(circle at 35% 35%,#f7a64f,#ee8a2a 70%)}
.cover h1{left:20mm;right:70mm;top:24mm;font-family:var(--batang);font-weight:700;line-height:1.35;-webkit-line-clamp:3}
.cover .sub{left:20mm;top:78mm;right:20mm;font-size:12pt;color:#4e6660}
.cover .frame{left:38mm;right:38mm;top:92mm;height:134mm;background:#fffcf5;border-radius:6mm;padding:5mm;box-shadow:0 2mm 6mm rgba(38,59,58,.18);display:flex}.cover .frame .fig{flex:1;border-radius:3mm;background:#f1ebdd}
.cover .foot{left:20mm;right:20mm;bottom:7mm;display:flex;justify-content:space-between;color:#fffaf0;font-family:var(--batang);font-weight:700;font-size:11pt}
.back .mark{left:20mm;bottom:7mm;color:#fffaf0;font-family:var(--batang);font-weight:700;font-size:11pt}.spine p{font-family:var(--batang);font-weight:700}
.mid h1,.mh,.ch,.cmp,.eh{font-family:var(--batang);font-weight:700}.mid p{color:#6c7a72;font-size:11pt}
.mh{font-size:26pt}.mb{font-family:var(--batang)}.sign{color:#2f7f86}
.ch{left:24mm;top:26mm;font-size:26pt}.list{left:24mm;right:24mm;top:46mm;column-gap:12mm}
.row{gap:4mm;padding:2mm 0;border-bottom:.3mm dotted #c9bea8;font-family:var(--batang);font-size:12.5pt}.row i{width:8.4mm;height:8.4mm;flex:none;border-radius:50%;border:.4mm solid #2f7f86;color:#2f7f86;font-family:var(--dodum);font-size:8.5pt;display:flex;align-items:center;justify-content:center}.row em,.row u{font-family:var(--dodum);font-size:9pt;color:#6c7a72;flex:none}.row u:after{content:'쪽'}
.opener .who{left:24mm;right:24mm;top:22mm;display:flex;align-items:center;gap:5mm}.opener .n{width:24mm;height:24mm;flex:none;border-radius:50%;background:#fffcf5;border:.5mm solid #ee8a2a;display:flex;align-items:center;justify-content:center;font-family:var(--batang);font-weight:700;font-size:20pt;color:#ee8a2a}
.opener h2{font-family:var(--batang);font-weight:700;font-size:28pt;min-width:0}.opener small{display:block;font-family:var(--dodum);font-weight:400;font-size:10pt;color:#6c7a72}
.opener .hero{left:24mm;right:24mm;top:56mm;height:146mm;background:#fffcf5;border-radius:6mm;padding:6mm;display:flex;box-shadow:0 .8mm 3mm rgba(0,0,0,.07)}.opener .hero .fig{flex:1}
.opener .q{left:24mm;right:24mm;top:210mm;font-family:var(--batang);font-size:12pt;line-height:1.7;-webkit-line-clamp:4}.opener .q b{color:#c96b12}
.head{left:22mm;right:22mm;top:14mm;display:flex;align-items:baseline;gap:5mm;font-family:var(--batang);font-weight:700;font-size:13pt}.head small{margin-left:auto;font-family:var(--dodum);font-weight:400;font-size:9pt;color:#6c7a72;white-space:nowrap}
.grid{left:20mm;right:20mm;top:25mm;bottom:36mm;gap:6mm}
.cell{background:#fffcf5;border-radius:5mm;padding:4mm;box-shadow:0 .6mm 2mm rgba(0,0,0,.06)}.cell .fig{border-radius:2.5mm;background:#f1ebdd}
.cell .t{font-family:var(--batang);font-weight:700;font-size:11pt;margin-top:2.6mm}.cell .m{font-size:7.8pt;color:#6c7a72;margin-top:.6mm}.cell .s{font-size:8.2pt;line-height:1.6;margin-top:1.2mm}.n1 .s{font-size:10pt}
.cmp{left:0;right:0;top:16mm;text-align:center;font-size:24pt}.compare .grid{top:36mm}.tag{color:#ee8a2a}
.end{background:#2f7f86;color:#fffaf0}.eh{left:20mm;right:20mm;top:28mm;font-size:28pt;line-height:1.35}
.names{left:20mm;right:20mm;top:72mm;display:flex;flex-wrap:wrap;gap:4.5mm}.names div{min-width:30mm;height:20mm;padding:0 3mm;background:#3b3a38;border-radius:48% 52% 44% 56%/55% 45% 55% 45%;display:flex;align-items:center;justify-content:center;font-family:var(--batang);font-size:11pt}.names.many{gap:3mm}.names.many div{height:16mm}.names i{display:none}
.end .col{left:20mm;bottom:18mm;font-size:9pt;line-height:1.8}
`,
  no: String,
  behind: (book, page) => page.type === 'end' ? '' : land(page.type === 'works' || page.type === 'compare' ? 32 : 44),
  head: (book, page) => `<div class="abs head"><span class="line">${E(page.section.name)}</span><small>${E(book.title)}</small></div>`,
  foot: (book, page) => `<div class="fo">${page.no}</div>`,
  cover: (book, [work], image) => `<div class="abs sun"></div>${land(110)}<h1 class="abs clamp" style="${size(book.title, 34, 30, 25)}">${E(book.title)}</h1><div class="abs sub line">${E(subject(book))} · ${E(book.year)}</div><div class="abs frame">${fig(work, image)}</div><div class="abs foot"><span>${one(book) ? E(book.className) : `우리 반 ${authors(book).length}명`} · 작품 ${count(book)}점</span><span>${E(book.teacher)}</span></div>`,
  back: book => `${land(110)}<div class="abs mark">${E(book.className)} · ${E(book.year)}</div>`,
  // The spine carries the hills and the sea across from the back cover to the front.
  spine: book => `<svg viewBox="0 0 10 120" preserveAspectRatio="none" style="position:absolute;left:0;bottom:0;width:100%;height:110mm;overflow:visible"><path d="M0 54L10 69V130H0Z" fill="#8fb07a"/><path d="M0 70L10 73V130H0Z" fill="#5f8a4c"/><path d="M0 92L10 95V130H0Z" fill="#4fa3a5"/><path d="M0 101L10 104V130H0Z" fill="#2f7f86"/></svg><p>${spineText(book)}</p>`,
  opener: (book, page, image) => `<div class="abs who">${page.section.number ? `<div class="n">${page.section.number}</div>` : ''}<h2 class="line">${E(page.section.name)}<small>작품 ${page.section.works.length}점</small></h2></div><div class="abs hero">${fig(page.work, image)}</div><div class="abs q clamp"><b>${E(page.work.title)}</b> ${page.work.text ? `— ${E(page.work.text)}` : `· ${meta(page.work)}`}</div>`,
  endTitle: '바람 속에서<br>함께 자랐어요',
});
