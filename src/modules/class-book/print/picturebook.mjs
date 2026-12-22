/** 07 그림책: watercolour spots and arched windows. */
import {E, PASTELS, authors, count, fig, make, meta, one, sheet, size, subject, tone} from './kit.mjs';
/** Watercolour spot: a few uneven see-through shapes on top of each other, always the same for the same place. */
function spot(x, y, w, h, color) {
  let out = '';
  for (let layer = 0; layer < 5; layer++) {
    const points = [];
    for (let k = 0; k < 14; k++) {
      const a = k / 14 * 2 * Math.PI, wobble = 1 - layer * .035 + .07 * Math.sin(k * 2.3 + layer * 1.9 + x) + .045 * Math.sin(k * 5.1 + layer * 3.7 + y);
      points.push([x + w / 2 + Math.cos(a) * w / 2 * wobble, y + h / 2 + Math.sin(a) * h / 2 * wobble]);
    }
    const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], f = p => p.map(v => v.toFixed(1)).join(' ');
    out += `<path d="M${f(mid(points[13], points[0]))}${points.map((p, k) => `Q${f(p)} ${f(mid(p, points[(k + 1) % 14]))}`).join('')}Z" fill="${color}" opacity=".2"/>`;
  }
  return out;
}
const letters = text => [...text].map((ch, i) => ch === ' ' ? ' ' : `<span style="color:${['#e0663f', '#d98f0e', '#3f9a68', '#2f7fc1', '#8c5bb5'][i % 5]}">${E(ch)}</span>`).join('');
export const picturebook = make({
  fonts: ['jua', 'dodum'], tones: PASTELS,
  css: `
body{font-family:var(--dodum);color:#4a3f4f}
.page,.side{background:#fffaf3}
.arch{background:#fff;border-radius:50% 50% 4mm 4mm/24% 24% 4mm 4mm;padding:9% 7% 4mm;box-shadow:0 .8mm 2.4mm rgba(74,63,79,.14);display:flex}.arch>.fig{flex:1}
.fo{position:absolute;bottom:10mm;left:0;right:0;text-align:center;font-family:var(--jua);font-size:12pt;color:#75687a}
.cover h1{left:14mm;right:14mm;top:20mm;text-align:center;font-family:var(--jua);font-weight:400;line-height:1.2;-webkit-line-clamp:2}.cover .sub{left:14mm;right:14mm;top:59mm;text-align:center;font-size:13pt;color:#75687a}
.cover .arch{left:36mm;right:36mm;top:74mm;height:168mm}.cover .by{left:14mm;right:14mm;bottom:20mm;text-align:center;font-family:var(--jua);font-size:14pt}.cover .by small{display:block;font-family:var(--dodum);font-size:10pt;color:#75687a;margin-top:1mm}
.back .mark{left:0;right:0;bottom:22mm;text-align:center;font-family:var(--jua);font-size:13pt}.spine p{font-family:var(--jua)}
.mid h1,.mh,.ch,.cmp,.eh{font-family:var(--jua);font-weight:400}.mid p{font-size:12pt;color:#75687a}.mh{font-size:28pt}.sign{font-family:var(--jua)}
.ch{left:22mm;top:22mm;font-size:28pt}.list{left:20mm;right:20mm;top:46mm;grid-template-columns:repeat(5,minmax(0,1fr))!important;grid-template-rows:none;grid-auto-flow:row;gap:6mm 3mm}
.row{flex-direction:column;font-family:var(--jua);font-size:12.5pt;text-align:center}.row i{width:17mm;height:17mm;border-radius:50%;background:var(--c);display:flex;align-items:center;justify-content:center;font-size:13pt;margin-bottom:1.6mm}.row span{max-width:100%}.row em{display:none}.row u{margin:0;font-family:var(--dodum);font-size:9pt;color:#75687a}.row u:after{content:'쪽'}
.opener .hi{left:14mm;right:14mm;top:20mm;text-align:center;font-family:var(--jua);font-size:32pt;line-height:1.25}.opener .hi small{display:block;font-size:13pt;color:#75687a}
.opener .arch{left:30mm;right:30mm;top:54mm;height:184mm}.opener .bubble{left:34mm;right:34mm;bottom:24mm;text-align:center;background:#fff;border-radius:9mm;padding:4mm 8mm;font-family:var(--jua);font-size:13pt;line-height:1.45;box-shadow:0 .8mm 2.4mm rgba(74,63,79,.1)}.opener .bubble p{font-family:var(--dodum);font-size:9.6pt;-webkit-line-clamp:2}
.head{left:14mm;right:14mm;top:12mm;text-align:center;font-family:var(--jua);font-size:15pt}
.grid{left:22mm;right:22mm;top:25mm;bottom:23mm;gap:7mm 10mm}.cell{text-align:center}.cell .arch{flex:1;min-height:0}
.cell .t{font-family:var(--jua);font-size:12.5pt;margin-top:2.4mm}.cell .m{font-size:8.2pt;color:#75687a;margin-top:.6mm}.cell .s{font-size:8.6pt;line-height:1.55;margin-top:1mm;padding:0 2mm}.n1 .s{font-size:10.4pt}
.n2 .arch,.n3 .cell:first-child .arch{align-self:center;width:128mm}
.cmp{left:0;right:0;top:14mm;text-align:center;font-size:26pt}.compare .grid{top:34mm}.tag{font-family:var(--jua);color:#e0663f}
.eh{left:14mm;right:14mm;top:24mm;text-align:center;font-size:27pt}.names{left:22mm;right:22mm;top:52mm;display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:5.5mm 3mm;text-align:center;font-family:var(--jua);font-size:12pt}.names i{display:block;margin:0 auto 1.6mm;width:13mm;height:13mm;border-radius:50%;background:var(--c);font-size:0}.names span{display:block}.names.many{gap:3.4mm 3mm}.names.many i{width:9mm;height:9mm;margin-bottom:1mm}
.end .col{left:0;right:0;bottom:22mm;text-align:center;font-size:10pt;line-height:1.8}
`,
  no: String,
  behind: (book, page) => {
    const c = page.section ? page.section.number || 1 : page.no, a = PASTELS[(c - 1) % 6], b = PASTELS[(c + 1) % 6];
    return sheet(page.type === 'works' || page.type === 'compare' ? spot(-20, 60, 130, 120, a) + spot(110, 170, 120, 110, b) : page.type === 'opener' ? spot(-24, 40, 140, 130, a) + spot(100, 150, 130, 124, b) : spot(120, -30, 120, 96, a) + spot(-34, 214, 130, 100, b));
  },
  cell: ({work, image, caption}) => `<div class="cell"><div class="arch">${fig(work, image)}</div>${caption}</div>`,
  head: (book, page) => `<div class="abs head line">${E(page.section.name)}${page.section.shared ? '' : '의 이야기'}</div>`,
  foot: (book, page) => page.type === 'end' ? '' : `<div class="fo">${page.no}</div>`,
  cover: (book, [work], image) => `${sheet(spot(-10, 70, 120, 110, '#a8cdee') + spot(100, 105, 120, 105, '#f9d48b') + spot(24, 180, 162, 92, '#a9dcc0'))}<h1 class="abs clamp" style="${size(book.title, 42, 34, 26)}">${letters(book.title)}</h1><div class="abs sub line">${E(subject(book))}</div><div class="abs arch">${fig(work, image)}</div><div class="abs by">${one(book) ? `${E(one(book))} 그림` : `우리 반 친구들 ${authors(book).length}명 그림`}<small>${book.teacher ? `엮은이 ${E(book.teacher)} · ` : ''}작품 ${count(book)}점 · ${E(book.year)}</small></div>`,
  back: book => `${sheet(spot(20, 90, 170, 130, '#f6b5a4') + spot(-20, 190, 130, 110, '#a8cdee'))}<div class="abs mark">${E(book.className)} · ${E(book.year)}</div>`,
  opener: (book, page, image) => `<div class="abs hi"><small>${page.section.number ? `${page.section.number}번` : ''}</small><div class="line">${E(page.section.name)}의 이야기</div></div><div class="abs arch">${fig(page.work, image)}</div><div class="abs bubble"><div class="line">${E(page.work.title)}</div><p class="clamp">${page.work.text ? E(page.work.text) : meta(page.work)}</p></div>`,
  contentsTitle: '이 책에 나오는 친구들', endTitle: '그리고 우리는 함께 자랐어요',
});
