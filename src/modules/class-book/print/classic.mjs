/** 06 클래식: a navy and gold yearbook with double frames. */
import {E, authors, count, fig, make, meta, one, size, subject} from './kit.mjs';
const leaves = (() => {
  let out = '';
  for (const side of [-1, 1]) for (let k = 0; k < 10; k++) {
    const deg = side < 0 ? 100 + k * 14 : 80 - k * 14, t = deg * Math.PI / 180, x = (60 + Math.cos(t) * 49).toFixed(1), y = (60 + Math.sin(t) * 49).toFixed(1);
    out += `<ellipse cx="${x}" cy="${y}" rx="2.4" ry="6" transform="rotate(${deg + side * 28} ${x} ${y})" fill="#c2a265" stroke="none"/>`;
  }
  return out + '<path d="M53 108Q60 104 67 108" stroke="#c2a265" stroke-width="1.4" fill="none"/>';
})();
const crest = (big, small) => `<svg viewBox="0 0 120 120" style="width:62mm"><g fill="none" stroke="#c2a265" stroke-width="1.1"><circle cx="60" cy="60" r="40"/><circle cx="60" cy="60" r="36" stroke-width=".5"/>${leaves}</g><text x="60" y="58" text-anchor="middle" style="font-family:var(--myeongjo);font-weight:800;font-size:${big.length > 5 ? 9 : big.length > 3 ? 12 : 16}px" fill="#c2a265">${E(big)}</text><text x="60" y="74" text-anchor="middle" style="font-family:var(--serif);font-size:8px;letter-spacing:2px" fill="#c2a265">${E(small)}</text></svg>`;
const orn = c => `<div class="abs c orn"><svg viewBox="0 0 80 8" style="width:30mm"><g stroke="${c}" stroke-width=".7" fill="none"><path d="M0 4H32M48 4H80"/><path d="M40 0L44 4L40 8L36 4Z" fill="${c}"/><circle cx="33.5" cy="4" r="1.2"/><circle cx="46.5" cy="4" r="1.2"/></g></svg></div>`;
/** The emblem holds a short name; a long class name leaves it to the year. */
const badge = book => {
  const grade = book.className.match(/(\d+)\s*학년\s*(\d+)\s*반/), name = one(book) || (grade ? `${grade[1]} - ${grade[2]}` : book.className);
  return name.length <= 7 ? [name, book.year] : [book.year, '작품집'];
};
const frame = '<div class="frame"></div>';
export const classic = make({
  fonts: ['myeongjo', 'serif'],
  css: `
body{font-family:var(--serif);color:#2a2620}
.page{background:#fbf7ee}.cover,.end{background:#1d2944;color:#c2a265}
.frame{position:absolute;left:10mm;right:10mm;top:10mm;bottom:10mm;border:.5mm solid #b08d4f}.frame:after{content:'';position:absolute;inset:1.4mm;border:.2mm solid #b08d4f}
.cover .frame,.cover .frame:after,.end .frame,.end .frame:after{border-color:#c2a265}
.c{text-align:center;left:18mm;right:18mm}.orn{line-height:0}
.fo{position:absolute;bottom:15mm;left:0;right:0;text-align:center;font-family:var(--myeongjo);font-weight:700;font-size:9.5pt;color:#94733a}
.cover .crest{top:48mm;line-height:0}.cover h1{top:134mm;font-family:var(--myeongjo);font-weight:800;line-height:1.35;letter-spacing:.03em;-webkit-line-clamp:2}.cover .orn{top:172mm}.cover .t2{top:184mm;font-family:var(--myeongjo);font-size:14pt;letter-spacing:.1em}.cover .t3{bottom:26mm;font-size:9pt;letter-spacing:.12em;line-height:2}
.back .mark{left:0;right:0;bottom:26mm;text-align:center;font-family:var(--myeongjo);font-size:11pt}.spine p{font-family:var(--myeongjo);font-weight:700}
.mid h1{font-family:var(--myeongjo);font-weight:800;color:#1d2944}.mid p{font-family:var(--myeongjo);font-size:12pt;color:#6e665a}
.mh,.ch,.cmp,.eh{font-family:var(--myeongjo);font-weight:800;color:#1d2944;text-align:center;left:18mm;right:18mm}
.mh{font-size:23pt}.mb{font-family:var(--myeongjo);font-size:12pt;line-height:2.05}
.ch{top:28mm;font-size:23pt}.contents .orn{top:44mm}.list{left:28mm;right:28mm;top:56mm;column-gap:14mm}.contents .list.few{left:48mm;right:48mm}
.row{padding:2.7mm 0;font-family:var(--myeongjo);font-size:12pt;border-bottom:.3mm dotted #b08d4f}.row i{width:10mm;flex:none;font-size:9.5pt;color:#94733a}.row em{font-size:9pt;color:#6e665a;margin-left:3mm;flex:none}
.opener .oval{left:42mm;right:42mm;top:26mm;height:158mm;border-radius:50%;border:.6mm solid #b08d4f;padding:4mm}.opener .oval.flat{left:22mm;right:22mm;top:54mm;height:122mm}.opener .oval div{width:100%;height:100%;border-radius:50%;overflow:hidden;background:#efe7d5}
.opener h2{top:194mm;font-family:var(--myeongjo);font-weight:800;font-size:28pt;letter-spacing:.12em;color:#1d2944}.opener .orn{top:214mm}.opener .q{top:223mm;font-family:var(--myeongjo);font-size:12pt;line-height:1.8;color:#6e665a}.opener .q p{-webkit-line-clamp:3}
.head{top:18mm;font-family:var(--myeongjo);font-weight:700;font-size:11pt;letter-spacing:.2em;color:#94733a}
.grid{left:22mm;right:22mm;top:28mm;bottom:26mm;gap:7mm 9mm}.cell{text-align:center}
.mat{flex:1;min-height:0;background:#fff;border:.3mm solid #b08d4f;padding:2mm;display:flex}.mat>div{flex:1;min-width:0;border:.15mm solid #e3d6bb;padding:3mm;display:flex}.mat .fig{flex:1}
.cell .t{font-family:var(--myeongjo);font-weight:700;font-size:11pt;margin-top:2.6mm;color:#1d2944}.cell .m{font-size:7.6pt;color:#6e665a;margin-top:.8mm}.cell .s{font-family:var(--myeongjo);font-size:8.6pt;line-height:1.6;color:#4f483d;margin-top:1mm}.n1 .s{font-size:10.4pt}
.cmp{top:22mm;font-size:21pt}.compare .grid{top:40mm}.tag{font-weight:700;color:#94733a}
.eh{top:32mm;font-size:23pt;color:#c2a265}.end .orn{top:49mm}.names{left:28mm;right:28mm;top:62mm;display:grid;grid-template-columns:repeat(5,minmax(0,1fr));row-gap:6mm;text-align:center;font-family:var(--myeongjo);font-size:12pt;color:#efe3c8}.names span{display:block}.names i{display:block;font-style:normal;font-family:var(--serif);font-size:7.4pt;color:#c2a265;margin-bottom:.8mm}
.end .col{left:18mm;right:18mm;bottom:26mm;text-align:center;font-size:8.6pt;line-height:2}
`,
  behind: (book, page) => frame + (page.type === 'contents' && page.first ? orn('#b08d4f') : ''),
  cell: ({work, image, caption}) => `<div class="cell"><div class="mat"><div>${fig(work, image)}</div></div>${caption}</div>`,
  head: (book, page) => `<div class="abs c head line">${E(page.section.name)}</div>`,
  foot: (book, page) => page.type === 'end' ? orn('#c2a265') : `<div class="fo">${page.no}</div>`,
  endMore: () => orn('#c2a265'),
  cover: book => `${frame}<div class="abs c crest">${crest(...badge(book))}</div><h1 class="abs c clamp" style="${size(book.title, 36, 30, 24)}">${E(book.title)}</h1>${orn('#c2a265')}<div class="abs c t2 line">${E(subject(book))}</div><div class="abs c t3">${E(book.period)}<br>${one(book) ? E(book.className) : `${authors(book).length}명`} · 작품 ${count(book)}점</div>`,
  back: book => `${frame}<div class="abs mark">${E(book.className)} · ${E(book.year)}</div>`,
  opener: (book, page, image) => `<div class="abs oval${page.work.wide ? ' flat' : ''}"><div><img class="fill" src="${E(image(page.work))}" alt=""></div></div><h2 class="abs c line">${E(page.section.name)}</h2>${orn('#b08d4f')}<div class="abs c q"><div class="line">${E(page.work.title)}</div><p class="clamp">${page.work.text ? E(page.work.text) : meta(page.work)}</p></div>`,
  endTitle: '함께한 얼굴들',
});
