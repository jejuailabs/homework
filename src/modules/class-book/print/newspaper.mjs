/** 08 학급신문: a broadsheet where every work is a story. */
import {E, authors, count, dots, fig, make, meta, one, pad, size} from './kit.mjs';
const paper = book => `${one(book) || book.className} 신문`;
const mast = (book, no) => `<div class="mast"><div class="nm line">${E(paper(book))}</div><div class="in">${E(book.year)}학년도 한 해 특별호<br>제${no}면</div></div>`;
const bar = book => `<div class="bar"><span>${E(book.period)}</span><span>발행 ${E(book.className)}</span><span>${book.teacher ? `편집 ${E(book.teacher)}` : ''}</span></div>`;
export const newspaper = make({
  fonts: ['song', 'hahmlet', 'plex'],
  css: `
body{font-family:var(--hahmlet);color:#1d1b18}
.page,.side{background:#f3efe6}
.mast{position:absolute;left:14mm;right:14mm;top:12mm;border-bottom:.9mm double #1d1b18;padding-bottom:2mm;display:flex;align-items:flex-end;justify-content:space-between;gap:6mm}.mast .nm{font-family:var(--song);font-size:22pt;line-height:1.2;min-width:0}.mast .in{font-family:var(--plex);font-size:7pt;line-height:1.6;text-align:right;color:#55504a;flex:none}
.bar{position:absolute;left:14mm;right:14mm;top:27mm;display:flex;justify-content:space-between;border-bottom:.25mm solid #1d1b18;padding:1.2mm 0;font-family:var(--plex);font-size:7pt}
.fo{position:absolute;left:14mm;right:14mm;bottom:10mm;border-top:.25mm solid #1d1b18;padding-top:1.4mm;display:flex;justify-content:space-between;font-family:var(--plex);font-size:7pt;color:#55504a}
.cover .mast{padding-bottom:3mm}.kick{font-family:var(--plex);font-weight:700;font-size:8.6pt;color:#b8322a}
.cover .kick{left:14mm;top:41mm}.cover h1{left:14mm;right:14mm;top:47mm;font-family:var(--song);font-weight:400;line-height:1.25;-webkit-line-clamp:1}
.cover .deck{left:14mm;right:14mm;top:68mm;font-size:11pt;line-height:1.6;color:#55504a;border-bottom:.25mm solid #1d1b18;padding-bottom:4mm}
.photo{background:#e9e3d6;padding:3mm;display:flex}.photo .fig{flex:1}.pc{font-family:var(--plex);font-size:7.4pt;color:#55504a}
.cover .photo{left:14mm;width:118mm;top:86mm;height:136mm}.cover .pc{left:14mm;width:118mm;top:224mm}
.cover .lead{left:138mm;right:14mm;top:86mm;height:136mm;border-left:.25mm solid #1d1b18;padding-left:4mm;font-size:9pt;overflow:hidden}.lead b{display:block;font-family:var(--song);font-weight:400;font-size:14pt;margin-bottom:2mm}.lead p{border-top:.2mm dotted #55504a;padding:2.1mm 0;line-height:1.4}.lead small{display:block;font-family:var(--plex);font-size:7pt;color:#55504a}
.cover .boxes{left:14mm;right:14mm;top:238mm;display:grid;grid-template-columns:repeat(3,1fr);border-top:.6mm solid #1d1b18}.boxes div{padding:3mm 3mm 0 0;font-family:var(--plex);font-size:8pt}.boxes div+div{border-left:.25mm solid #1d1b18;padding-left:4mm}.boxes b{display:block;font-family:var(--song);font-weight:400;font-size:12pt}.boxes em{font-style:normal;font-weight:700;color:#b8322a;font-size:17pt}
.back .mark{left:14mm;right:14mm;bottom:14mm;border-top:.6mm solid #1d1b18;padding-top:3mm;font-family:var(--song);font-size:13pt}.spine p{font-family:var(--song)}
.mid h1{font-family:var(--song);font-weight:400}.mid p{font-size:11pt;color:#55504a}
.mh,.ch,.cmp,.eh{left:14mm;right:14mm;top:37mm;font-family:var(--song);font-weight:400;font-size:25pt;border-bottom:.25mm solid #1d1b18;padding-bottom:3mm}
.mb{top:62mm;font-size:11pt;line-height:2.2}.mb.next{top:44mm}.sign{font-family:var(--song)}
.list{left:14mm;right:14mm;top:58mm;column-gap:10mm}.row{border-bottom:.2mm dotted #55504a;padding:3mm 0;font-family:var(--song);font-size:14pt}.row i{font-family:var(--plex);font-size:8pt;color:#55504a;width:9mm;flex:none}.row em{font-family:var(--plex);font-size:8pt;color:#55504a;margin-left:3mm;flex:none}.row u{font-family:var(--plex);font-size:9pt;color:#b8322a}.row u:after{content:'면'}
.opener .kick{left:14mm;top:37mm}.opener h2{left:14mm;right:14mm;top:43mm;font-family:var(--song);font-weight:400;font-size:28pt;line-height:1.3}.opener .photo{left:14mm;right:14mm;top:61mm;height:148mm}.opener .pc{left:14mm;right:14mm;top:211mm}
.opener .story{left:14mm;right:14mm;top:221mm;height:54mm;columns:3;column-gap:6mm;column-rule:.25mm solid #1d1b18;font-size:8.8pt;line-height:1.7;overflow:hidden}.story b{display:block;font-family:var(--song);font-weight:400;font-size:12pt;margin-bottom:1mm}.story p{break-inside:avoid}.story .d{break-inside:auto;margin-bottom:2mm;-webkit-line-clamp:none}
.grid{left:14mm;right:14mm;top:38mm;bottom:20mm;gap:5mm 7mm}.cell{border-top:.6mm solid #1d1b18;padding-top:2.2mm}.cell .fig{background:#e9e3d6;padding:2.4mm}
.cell .t{font-family:var(--song);font-size:14pt;line-height:1.35;margin-bottom:1.8mm}.cell .m{font-family:var(--plex);font-size:7.4pt;color:#55504a;margin-top:1.4mm}.cell .s{font-size:8.6pt;line-height:1.65;margin-top:.8mm}.n1 .s{font-size:10pt}
.compare .grid{top:58mm}.tag{color:#b8322a}
.names{left:14mm;right:14mm;top:60mm;border:.6mm solid #1d1b18;padding:6mm;display:grid;grid-template-columns:repeat(5,minmax(0,1fr));row-gap:3.4mm;font-size:11pt}.names div{display:flex;align-items:baseline}.names i{flex:none;font-style:normal;font-family:var(--plex);font-size:7.4pt;color:#55504a;margin-right:1.6mm}
.end .seal{right:22mm;bottom:30mm;width:44mm;height:44mm;border:.8mm solid #b8322a;border-radius:50%;color:#b8322a;display:flex;flex-direction:column;align-items:center;justify-content:center;font-family:var(--song);font-size:14pt;transform:rotate(-8deg)}.seal small{font-family:var(--plex);font-size:8pt}
.end .col{left:14mm;right:74mm;bottom:32mm;font-size:9.6pt;line-height:1.9}
`,
  behind: (book, page) => page.type === 'title' ? '' : mast(book, page.no) + bar(book),
  cell: ({work, image, label}) => `<div class="cell"><div class="t clamp">${E(work.title)}</div><div class="box">${fig(work, image)}</div><div class="m">▲ ${label ? `<b class="tag">${label}</b>` : ''}${meta(work)}</div>${work.text ? `<div class="s clamp">${E(work.text)}</div>` : ''}</div>`,
  head: () => '',
  foot: (book, page) => `<div class="fo"><span>${E(paper(book))}</span><span>${E(page.section?.name ?? '')}</span><span>${page.no}면</span></div>`,
  cover: (book, [work], image) => {
    const from = one(book) ? book.sections[0].works.map(w => [w, '']) : authors(book).map(s => [s.works.at(-1), s.name]), n = authors(book).length;
    return `${mast(book, 1)}<div class="abs kick">특별호 · 한 해 결산</div><h1 class="abs clamp" style="${size(book.title, 38, 30, book.title.length > 26 ? 16 : 21)}">${E(book.title)}</h1><div class="abs deck">${one(book) ? `${E(one(book))} 어린이가 한 해 동안 전시실에 건 작품 ${count(book)}점을 한 권에 모았다.` : `${E(book.className)} 어린이 ${n}명이 한 해 동안 전시실에 건 작품 ${count(book)}점을 한 권에 모았다.`}</div><div class="abs photo">${fig(work, image)}</div><div class="abs pc line">▲ 「${E(work.title)}」 · ${meta(work)}</div><div class="abs lead"><b>이번 호의 작품</b>${from.filter(([w]) => w && w !== work).slice(0, 9).map(([w, name]) => `<p><span class="clamp" style="-webkit-line-clamp:1">${E(w.title)}</span><small class="line">${E(name || dots(w.date))}</small></p>`).join('')}</div><div class="abs boxes"><div><b>올해의 작품</b><em>${count(book)}</em> 점</div><div><b>${one(book) ? '학급' : '함께한 어린이'}</b><em>${one(book) ? E(book.className) : n}</em>${one(book) ? '' : ' 명'}</div><div><b>기록한 기간</b>${E(book.period)}</div></div>`;
  },
  back: book => `<div class="abs mark">${E(paper(book))} · ${E(book.year)}학년도</div>`,
  opener: (book, page, image) => `<div class="abs kick">이 사람의 한 해 · ${E(page.section.name)}</div><h2 class="abs line">${E(page.work.title)}</h2><div class="abs photo">${fig(page.work, image)}</div><div class="abs pc line">▲ ${E(page.section.name)} 어린이의 「${E(page.work.title)}」 · ${meta(page.work)}</div><div class="abs story">${page.work.text ? `<div class="d"><b>작품 이야기</b>${E(page.work.text.slice(0, 330))}${page.work.text.length > 330 ? '…' : ''}</div>` : ''}<p><b>이어지는 지면</b>작품 ${page.section.works.length}점</p>${page.section.works.slice(0, 12).map((w, i) => `<p class="line">${pad(i + 1)} ${E(w.title)}</p>`).join('')}</div>`,
  contentsTitle: '이번 호 차례', endTitle: '이 신문을 만든 어린이들',
  endMore: book => `<div class="abs seal">발행 확인<small>${E(book.year)}</small></div>`,
});
