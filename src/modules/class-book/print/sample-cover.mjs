import {pagesHtml, RENDERERS} from './book-html.mjs';
import {webFonts} from './fonts.mjs';

/** A made-up drawing, so the choosing screen shows real covers without sending any child's work. */
const drawing = (w, h) => {
  const tree = (x, r) => `<path d="M${x} ${h * .72}v-${r * 1.5}" stroke="#7a5641" stroke-width="${r * .34}"/><circle cx="${x}" cy="${h * .72 - r * 1.9}" r="${r}" fill="#4d9a57"/>${[[-.4, -.3], [.35, -.45], [.05, .3], [-.5, .35], [.55, .25]].map(([a, b]) => `<circle cx="${x + a * r}" cy="${h * .72 - r * 1.9 + b * r}" r="${r * .15}" fill="#f0912f"/>`).join('')}`;
  return 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="#a9d3ee"/><circle cx="${w * .84}" cy="${h * .16}" r="46" fill="#ffd451"/><path d="M${w * .16} ${h * .22}q20-44 62-22q44-32 74 6q44 0 34 30h-164q-24-4-6-14z" fill="#fff"/><path d="M0 ${h * .66}Q${w * .3} ${h * .58} ${w * .6} ${h * .66}T${w} ${h * .63}V${h}H0z" fill="#8cc672"/>${tree(w * .2, 74)}${tree(w * .82, 60)}<path d="M${w * .38} ${h * .74}v-150h${w * .26}v150z" fill="#f4b64a"/><path d="M${w * .34} ${h * .74 - 146}l${w * .17}-112l${w * .17} 112z" fill="#d9574b"/><path d="M${w * .48} ${h * .74}v-78h${w * .07}v78z" fill="#7a5641"/>${[.12, .3, .52, .7, .9].map((x, i) => `<circle cx="${w * x}" cy="${h * (.84 + i % 2 * .07)}" r="13" fill="${['#e0663f', '#fff', '#d9457a'][i % 3]}"/>`).join('')}</svg>`);
};
const WIDE = drawing(1000, 760), TALL = drawing(760, 1040);
export function sampleCover(template, kind, className, year, title) {
  const works = [true, false, true].map((wide, i) => ({id: String(i), title: '우리 동네 집', date: '', room: '', text: '', maker: '', wide}));
  const sections = kind === 'student' ? [{name: '김하늘', number: 1, works}] : Array.from({length: 24}, (_, i) => ({name: '', number: i + 1, works: works.slice(i % 3, i % 3 + 1)}));
  const book = {kind, template, title, className, year, period: `${year}. 3. ~ ${Number(year) + 1}. 2.`, teacher: '', letter: '', closing: '', sections};
  return pagesHtml(book, [], {format: 'ebook', image: work => work.wide ? WIDE : TALL, fonts: webFonts(RENDERERS[template].fonts), cover: true}).replace('</style>', 'html{overflow:hidden}</style>');
}
