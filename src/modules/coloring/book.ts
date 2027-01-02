import storage from '@/data/coloring-book-storage.json';

/** 기본 도안: 제주포토 「흑룡만리 컬러링북」 53장. 그림은 Firebase Storage에 있고 횟수에 들지 않는다. */
export type BookPage = {id: string; title: string; line: string; cells: number};
export const BOOKS: {id: string; name: string; pages: BookPage[]}[] = [
  {id: 'wall', name: '돌담', pages: [
    {id: 'batdam', title: '밭담', line: '바람이 지나가는 담', cells: 856},
    {id: 'olle', title: '올레', line: '큰길에서 마당까지, 굽은 골목', cells: 1239},
    {id: 'house', title: '축담', line: '바람을 막는 벽', cells: 1337},
    {id: 'double', title: '겹담', line: '두 줄로 쌓고 속을 잔돌로 채운 담', cells: 1314},
    {id: 'footed', title: '굽담', line: '잔돌 위에 큰 돌을 올린 담', cells: 1051},
    {id: 'jat', title: '잣길', line: '밭에서 나온 돌로 쌓은, 걸어 다니는 담', cells: 1676},
    {id: 'garden', title: '우영담', line: '부엌 곁 텃밭을 두른 담', cells: 1780},
    {id: 'orchard', title: '과수원 담', line: '귤나무를 바람에서 지키는 높은 담', cells: 1331},
    {id: 'pony', title: '잣성', line: '말을 가둔 담', cells: 750},
    {id: 'gap', title: '담의 틈', line: '바람과 벌레와 들꽃이 드나드는 자리', cells: 866},
    {id: 'sandam', title: '산담', line: '무덤을 들불과 마소에게서 지키는 담', cells: 1179},
    {id: 'castle', title: '읍성', line: '고을을 두른 성벽과 문 앞의 돌하르방', cells: 1641},
    {id: 'dragon', title: '흑룡만리', line: '검은 용이 만 리를 간다', cells: 1031},
  ]},
  {id: 'water', name: '물과 바다', pages: [
    {id: 'spring', title: '산물', line: '땅속을 흐르다 바닷가에서 솟는 물', cells: 1239},
    {id: 'cheonggul', title: '김녕 청굴물', line: '둥근 둘레 안에 못 둘을 안은 샘', cells: 831},
    {id: 'keunmul', title: '조천 큰물', line: '배처럼 길게 담을 두른 여자들의 물터', cells: 1253},
    {id: 'yongmul', title: '북촌 용물', line: '소라처럼 안으로 말린 담 속의 샘', cells: 950},
    {id: 'sawoni', title: '북촌 사원이물', line: '나란한 둥근 샘 둘, 마실 물을 긷던 곳', cells: 1423},
    {id: 'yusuam', title: '유수암천', line: '큰 바위가 지붕이 된 샘', cells: 1095},
    {id: 'pond', title: '마을 못', line: '빗물을 모아 마소가 마시던 못', cells: 1462},
    {id: 'waterstand', title: '물팡', line: '물허벅을 부려 놓던 돌', cells: 1177},
    {id: 'weir', title: '원담', line: '바다가 고기를 두고 가는 담', cells: 1024},
    {id: 'sogeum', title: '소금빌레', line: '너럭바위에서 바닷물을 말리던 밭', cells: 657},
    {id: 'ring', title: '불턱', line: '지붕 없는 방, 한가운데 불', cells: 804},
    {id: 'port', title: '포구', line: '배 한 척 지나갈 만큼만 틔운 담', cells: 1307},
    {id: 'lamp', title: '도대불', line: '돌아오는 고깃배를 기다리던 불', cells: 997},
    {id: 'shore', title: '환해장성', line: '바다를 보며 섬을 둘렀던 담', cells: 1220},
    {id: 'beacon', title: '연대', line: '연기와 불로 소식을 잇던 대', cells: 850},
  ]},
  {id: 'home', name: '살림 돌', pages: [
    {id: 'jeongnang', title: '정낭', line: '돌기둥에 긴 나무를 걸친 제주의 대문', cells: 1394},
    {id: 'maetdol', title: '맷돌', line: '마주 앉아 돌리며 노래하던 돌', cells: 1507},
    {id: 'malbanga', title: '말방아', line: '마소가 끌어 곡식을 찧던 큰 돌', cells: 1309},
    {id: 'gusi', title: '돌구시', line: '밀어도 넘어지지 않는 돌 여물통', cells: 919},
    {id: 'dottongsi', title: '돗통시', line: '돼지를 치고 거름을 얻던 돌담 칸', cells: 1352},
    {id: 'deumdol', title: '듬돌', line: '마을 젊은이들이 들어 올리던 돌', cells: 1466},
    {id: 'brazier', title: '돌화로', line: '천천히 데워지고 천천히 식는 돌', cells: 1053},
  ]},
  {id: 'face', name: '돌사람과 탑', pages: [
    {id: 'jeju', title: '돌하르방, 제주목', line: '부릅뜬 눈과 높은 벙거지', cells: 1149},
    {id: 'jeongui', title: '돌하르방, 정의현', line: '둥근 얼굴과 살짝 오른 눈초리', cells: 1780},
    {id: 'daejeong', title: '돌하르방, 대정현', line: '안경 같은 테와 순한 입', cells: 1173},
    {id: 'mireuk', title: '복신미륵', line: '옛 성의 동쪽과 서쪽에 선 큰 돌사람', cells: 981},
    {id: 'dongja', title: '동자석', line: '떠난 이의 곁을 지키던 아이', cells: 990},
    {id: 'goindol', title: '고인돌', line: '받침돌이 빙 둘러선 제주의 고인돌', cells: 688},
    {id: 'saritap', title: '존자암 세존사리탑', line: '종처럼 앉은 탑', cells: 1277},
    {id: 'ocheung', title: '불탑사 오층석탑', line: '현무암으로만 쌓은 검은 탑', cells: 1113},
    {id: 'tower', title: '방사탑', line: '허한 곳에 여럿이 세운 돌탑', cells: 933},
  ]},
  {id: 'earth', name: '땅이 만든 돌', pages: [
    {id: 'breath', title: '현무암', line: '돌이 내쉰 숨이 그대로 굳은 구멍', cells: 885},
    {id: 'bomb', title: '화산탄', line: '날아오는 동안 굳은 돌', cells: 1035},
    {id: 'hollow', title: '용암수형석', line: '나무가 있던 자리가 비어 있는 돌', cells: 1679},
    {id: 'columns', title: '주상절리', line: '용암이 식으며 스스로 갈라진 기둥', cells: 704},
    {id: 'yongduam', title: '용두암', line: '바다에서 솟은 용의 머리', cells: 573},
    {id: 'lines', title: '세 줄을 새긴 돌', line: '누가 그었는지 모르는 세 줄', cells: 1307},
    {id: 'orchid', title: '석부작, 풍란', line: '흙 없이 돌에 뿌리내린 난초', cells: 1052},
    {id: 'island', title: '석부작, 콩짜개덩굴', line: '물에 앉아 섬이 된 돌', cells: 1010},
    {id: 'tree', title: '석부작, 작은 나무', line: '바람에 누워도 돌을 놓지 않은 나무', cells: 612},
  ]},
];
export const BOOK_PAGES = BOOKS.flatMap(book => book.pages);
export const bookPage = (id: unknown) => BOOK_PAGES.find(page => page.id === id);
export type FileKind = 'line' | 'map' | 'small';
const NAMES: Record<FileKind, string> = {line: '.webp', map: '.map', small: '-s.webp'};
/** 저장소의 공개 그림 주소. */
export const bookFile = (id: string, kind: FileKind) => `https://firebasestorage.googleapis.com/v0/b/${storage.bucket}/o/${encodeURIComponent(`${storage.prefix}/${id}${NAMES[kind]}`)}?alt=media&token=${storage.downloadToken}`;
export const bookPath = (id: string, kind: FileKind) => `${storage.prefix}/${id}${NAMES[kind]}`;
