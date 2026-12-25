import Link from 'next/link';
import {postPath, staticPostBySlug} from '@/modules/blog/posts';
import {galleryArt} from './asset';
import BerryChat from './berry-chat';

const guidePath = (slug: string) => {
  const post = staticPostBySlug(slug);
  return post ? postPath(post) : '/blog';
};

/** The rooms under the first scene. Long text stays in the page inside <details>, so search engines still read it. */
export default function GalleryRooms({FAQ}: {FAQ: {q: string; a: string}[]}) {
  return <>
<section className="room first" id="tour" style={{background: '#f7dc93'}}>
<div className="in two">
<div className="txt"><p className="sign"><b>1전시실</b>숙제</p><h2>숙제가 끝나면<br/>작품이 됩니다</h2><p className="lead">사진 찍어 내고, 선생님 말씀을 받고, 전시실에 걸려요.</p><details className="more-d"><summary>자세히 보기</summary><div><p>과제 제목과 할 일, 마감 시간을 적고 제출 방식을 고르면 반 전체에 숙제가 나갑니다. 학생은 휴대폰으로 글·사진·영상·녹음을 올리고, 선생님은 한 명씩 넘겨 보며 바로 “선생님 말씀”을 남깁니다.</p><ul><li>제출 방식 4가지: 텍스트 작성, 이미지 업로드, 영상 업로드(최대 3분), 녹음</li><li>“참 잘했어요 · 검사 완료”와 “다시 제출 요청”, 여러 명 일괄 검사</li><li>숙제 파일을 학생 번호·이름이 붙은 ZIP으로 한 번에 받기</li></ul><Link href={guidePath('online-homework-create')}>온라인 숙제 내는 방법 보기</Link></div></details></div>
<div className="flow">
<div className="phone"><img src={galleryArt('art-sprout2')} alt="새싹을 관찰해 그린 숙제 사진" loading="lazy"/><span>제출했어요</span></div>
<div className="note"><small>선생님 말씀</small><p>뿌리까지 자세히<br/>관찰했구나!</p><span className="stamp">참 잘<br/>했어요</span></div>
<div className="hung"><img src={galleryArt('art-sprout2')} alt="전시실 액자에 걸린 새싹 그림" loading="lazy"/><span>3월, 새싹</span></div>
<img className="buddy" src={galleryArt('rasp-haenyeo')} alt="" style={{right: '38%', bottom: '-122px', width: '150px'}} loading="lazy"/>
</div>
</div><div className="floor"></div></section>

<section className="room museum">
<img className="bg" src={galleryArt('classic')} alt="" loading="lazy"/>
<div className="in two">
<div className="txt light"><p className="sign"><b>2전시실</b>작품 전시</p><h2>우리 반 이름을 건<br/>3D 전시관</h2><p className="lead">친구 작품 앞을 걸어 다녀요.<br/>가족은 QR로 가입 없이 관람해요.</p><div className="pair"><details className="more-d"><summary>자세히 보기</summary><div><p>작품 사진을 올리면 액자에 걸린 3D 전시실이 만들어집니다. 아이들은 전시관을 걸어 다니며 친구 작품을 감상하고, 선생님이 QR을 켜면 보호자도 로그인 없이 관람할 수 있습니다.</p><ul><li>사진 25장을 한 번에 올리고 작가(학생)와 연결</li><li>숙제의 사진·영상 제출물을 전시실에 자동으로 걸기</li><li>아이 목소리 도슨트, 따뜻한 방명록, 디지털 아트북 PDF</li></ul><Link href={guidePath('online-art-exhibition')}>온라인 작품 전시회 여는 법 보기</Link></div></details><details className="more-d"><summary>보호자에게는 어떻게 보여 주나요?</summary><div><p>보호자에게 따로 가입을 받지 않습니다. 선생님이 켠 전시실 QR, 참여보드 구경 링크, 카드 학습 소식 링크로 아이의 배움을 보여 주고, 링크는 언제든 끄거나 새로 만들 수 있습니다.</p><ul><li>전시실 QR 관람과 방명록</li><li>학생별 카드 학습 소식(만료일 있는 링크)</li><li>디지털 아트북 PDF, AI 가정통신문 초안</li></ul><Link href={guidePath('parent-communication')}>가정 연계 방법 보기</Link></div></details></div></div>
<div className="gold"><img src={galleryArt('g-flowers')} alt="아이가 그린 꽃밭 그림" style={{gridColumn: 'span 3'}} loading="lazy"/><img src={galleryArt('g-collage')} alt="색종이로 만든 마을 그림" style={{gridColumn: 'span 3'}} loading="lazy"/><img src={galleryArt('g-bouquet')} alt="꽃병 그림" style={{gridColumn: 'span 2'}} loading="lazy"/><img src={galleryArt('g-cat')} alt="고양이 그림" style={{gridColumn: 'span 2'}} loading="lazy"/><img src={galleryArt('g-boat')} alt="돛단배 그림" style={{gridColumn: 'span 2'}} loading="lazy"/></div>
</div>
<img className="buddy" src={galleryArt('blue-pig')} alt="" style={{left: '57%', width: '168px', bottom: '26px'}} loading="lazy"/><img className="buddy" src={galleryArt('rasp-camellia')} alt="" style={{left: '69%', width: '158px', bottom: '20px'}} loading="lazy"/>
</section>

<section className="room berryroom" id="berry">
<div className="in">
<div className="bh"><p className="sign"><b>3전시실</b>AI 비서 베리</p><h2>숙제 내기도, 검사도<br/>말 한마디면 돼요</h2><p className="lead">마이크를 누르고 말하세요. 채팅창에 글로 적어도 똑같이 해 드려요.</p></div>
<BerryChat><details className="more-d"><summary>자세히 보기</summary><div><p>베리는 선생님만 쓰는 AI 업무 비서입니다. 미제출 학생, 검사 대기, 전시 승인 대기를 말로 물으면 바로 답하고, 숙제 내기나 투표 만들기 같은 일도 대신 준비합니다.</p><ul><li>저장 전에 항상 확인 카드를 보여 주고, 선생님이 눌러야 반영</li><li>학생 이름은 “학생 07”처럼 가명으로만 다룸</li><li>Claude·ChatGPT에 연결해 그곳에서도 우리 반 업무 처리</li></ul><Link href={guidePath('berry-ai-assistant')}>AI 비서 베리 자세히 보기</Link></div></details></BerryChat>
</div><div className="floor"></div>
<img className="buddy b1" src={galleryArt('blue-hallabong')} alt="손을 흔드는 베리" loading="lazy"/><img className="buddy b2" src={galleryArt('rasp-haenyeo')} alt="" loading="lazy"/>
</section>

<section className="room" style={{background: '#f8cfd6'}}>
<div className="in">
<div className="txt wide"><p className="sign"><b>4전시실</b>수업과 놀이</p><h2>매일 오고 싶은 교실</h2></div>
<div className="four">
<article><div className="fr" style={{background: '#fff8e6'}}><i className="st" style={{background: '#ffe27a', left: '9%', top: '14%', transform: 'rotate(-4deg)'}}>비유 표현을<br/>찾았어요</i><i className="st" style={{background: '#bfe6c8', right: '9%', top: '10%', transform: 'rotate(3deg)'}}>모둠 발표<br/>최고!</i><i className="st" style={{background: '#c9d6ff', left: '28%', bottom: '9%', transform: 'rotate(2deg)'}}>실험 결과가<br/>신기했어요</i></div><h3>참여보드와 투표</h3><p>말하기 어려운 아이도 함께해요.</p><details className="more-d"><summary>자세히 보기</summary><div><p>포스트잇처럼 생각을 붙이는 참여보드, 결과가 바로 보이는 학급 투표, 모둠이 함께 그리는 함께캔버스로 발표가 어려운 아이도 수업에 들어옵니다.</p><ul><li>보드 배치 9가지: 벽, 열, 격자, 표, 자유, 타임라인, 지도 등</li><li>글·사진·영상·음성·링크·그림 올리기, 댓글과 반응</li><li>“누구나 구경” 읽기 전용 링크로 보호자와 공유</li></ul><Link href={guidePath('participation-board')}>참여보드 사용법 보기</Link></div></details></article>
<article><div className="fr" style={{background: '#e4f1e7'}}><div className="cd"><svg viewBox="0 0 80 80" width="84" height="84" aria-hidden="true"><path d="M40 25c-9-8-27-4-27 16 0 17 13 31 21 31 3 0 4-2 6-2s3 2 6 2c8 0 21-14 21-31 0-20-18-24-27-16z" fill="#dd3f45"></path><path d="M40 25c0-7 2-12 6-16" fill="none" stroke="#6b4426" strokeWidth="4" strokeLinecap="round"></path><path d="M46 17c4-8 12-9 17-7-2 7-10 11-17 7z" fill="#4c9a4f"></path></svg><b>apple</b><span>사과</span></div></div><h3>단어 카드</h3><p>놀이로 외우고, 잊을 때쯤 다시 풀어요.</p><details className="more-d"><summary>자세히 보기</summary><div><p>카드놀이로 단어·문장 카드를 만들어 반에 나눠 주면 학생은 암기·스펠·테스트와 짝 맞추기 게임으로 익힙니다. 복습하기는 수업 자료로 개념 카드와 쌍둥이 문제를 만들어 7일·14일 뒤 다시 풀게 합니다.</p><ul><li>CSV로 카드 세트 가져오기, 원어민 읽어주기 음성</li><li>짝 맞추기·단어 비·문장 퍼즐, 카드 팀전</li><li>“완전이해·알쏭달쏭·완전모름” 자기 점검 뒤 다시 풀기</li></ul><Link href={guidePath('word-cards')}>단어 카드 학습 보기</Link></div></details></article>
<article><div className="fr" style={{background: '#dfe5fb'}}><div className="tm"><b>03:00</b><span>발표 준비 시간</span></div></div><h3>수업 도구 39가지</h3><p>타이머, 뽑기, 돌림판을 바로 띄워요.</p><details className="more-d"><summary>자세히 보기</summary><div><p>타이머, 랜덤 뽑기, 돌림판, 자리·모둠, 판서, QR 코드, 국어사전, 말하기·읽기 스튜디오까지 수업 중 필요한 도구를 검색하고 여러 창으로 동시에 띄웁니다.</p><ul><li>시간·집중, 뽑기·모둠, 판서·자료, 놀이 등 6개 분류</li><li>AI 도구함: 수업자료, 가정통신문, 피드백, 상담 준비 초안</li><li>손글씨 사진을 글로 옮기는 사진 글 정리</li></ul><Link href={guidePath('classroom-tools')}>수업 도구 전체 보기</Link></div></details></article>
<article><div className="fr"><img src={galleryArt('room')} alt="노을 창이 있는 나의 방" style={{position: 'absolute', inset: '0', width: '100%', height: '100%', objectFit: 'cover'}} loading="lazy"/><img src={galleryArt('rasp-camellia')} alt="" style={{position: 'absolute', bottom: '5%', left: '36%', width: '32%'}} loading="lazy"/></div><h3>나의 작은 세상</h3><p>칭찬 포인트 ‘보말’로 방을 꾸며요.</p><details className="more-d"><summary>자세히 보기</summary><div><p>선생님이 칭찬과 함께 학급 포인트 “보말”을 주면 아이들은 작은 상점에서 캐릭터 소품을 사고 방을 꾸밉니다. 숙제를 마칠수록 동물 친구가 자라고, 비밀일기장에는 잠금이 걸린 나만의 일기를 씁니다.</p><ul><li>사유가 남는 보말 지급·회수, 하루 한도</li><li>펫 키우기, 옷 입히기, 방 테마 10종</li><li>6자리 잠금과 암호화로 보호되는 비밀일기장</li></ul><Link href={guidePath('my-little-world')}>나의 작은 세상 보기</Link></div></details></article>
</div>
</div><div className="floor"></div></section>

<section className="room" style={{background: '#fbf7ee'}}>
<div className="in">
<div className="txt wide"><h2>10분이면 우리 반이 열려요</h2></div>
<ol className="steps"><li><b>1</b><h3>Google로 시작</h3><p>가입 양식이 없어요.</p></li><li><b>2</b><h3>명단 붙여넣기</h3><p>엑셀에서 복사해도 돼요.</p></li><li><b>3</b><h3>코드 나눠 주기</h3><p>학생은 숫자 6자리면 끝.</p></li><li><b>4</b><h3>첫 숙제 내기</h3><p>제출물이 전시실로 이어져요.</p></li></ol>
<img className="buddy" src={galleryArt('blue-pig')} alt="" style={{left: '2%', width: '150px'}} loading="lazy"/><img className="buddy" src={galleryArt('rasp-camellia')} alt="" style={{right: '2%', width: '150px'}} loading="lazy"/>
</div><div className="floor"></div></section>

<section className="desk" id="guide">
<div className="in two">
<div className="txt" style={{flex: '1.35'}}><h2>안내 데스크</h2><p className="lead">궁금한 것만 눌러 보세요.</p><div style={{marginTop: '24px'}}>{FAQ.map(f => <details key={f.q} className="q"><summary>{f.q}</summary><p>{f.a}</p></details>)}
<details className="q"><summary>학생 정보를 지키는 방법 다섯 가지</summary><ul><li><b>학생 사진·영상 유출</b><br/>비공개 저장, 잠시만 유효한 주소로만 열람. 관람용 사진은 위치 정보(EXIF) 제거</li><li><b>공유 링크가 퍼지는 일</b><br/>선생님이 언제든 끄거나 새 링크로 교체. 공유 페이지는 검색에 노출되지 않음</li><li><b>AI가 학생 정보를 다루는 일</b><br/>베리는 가명만 사용, 일기·원본 파일·민감 기록 제외, 저장 전 선생님 확인</li><li><b>학생 글에 개인 연락처</b><br/>자유 글은 선생님 승인 뒤 공개, 연락처·링크는 걸러냄</li><li><b>데이터 보관 위치</b><br/>글과 기록은 서울, 새로 올리는 파일은 아시아·태평양 지역 저장소. 일기와 교무수첩은 암호화</li></ul><p><Link href={guidePath('student-privacy')}>학생 개인정보 보호 설계 자세히 보기</Link></p></details>
<details className="q"><summary>선생님, 학생, 보호자는 각각 무엇이 좋은가요?</summary><ul><li><b>선생님</b><br/>숙제 검사, 작품 정리, 공지, 기록을 한곳에서. 반복되는 확인은 베리에게 맡깁니다.</li><li><b>학생</b><br/>오늘 할 숙제를 찾아 사진 찍어 제출하고 선생님 말씀을 받습니다. 동물 친구를 키우며 하루하루 자랍니다.</li><li><b>보호자</b><br/>가입 없이, 선생님이 보낸 QR과 링크로 전시 작품과 학습 소식을 확인합니다.</li></ul></details></div></div>
<div className="guide"><h3>많이 찾는 안내</h3><Link href={guidePath('what-is-ourclass')}>모두의 교실이란?</Link><Link href={guidePath('teacher-getting-started')}>선생님 시작하기</Link><Link href={guidePath('homework-check-feedback')}>숙제 검사와 피드백</Link><Link href={guidePath('parent-qr-gallery')}>학부모 QR 관람 설정</Link><Link href={guidePath('berry-commands')}>베리에게 시킬 수 있는 일</Link><Link href={guidePath('ai-classroom-guide')}>AI 교실 시작하기</Link><Link href="/blog" className="big" style={{marginTop: '16px', color: '#ffffff', border: '0', justifyContent: 'center'}}>블로그 전체 보기</Link></div>
</div></section>

<section className="room end" id="contact" style={{background: '#2f7658'}}>
<div className="in" style={{textAlign: 'center'}}><h2 style={{color: '#ffffff'}}>다음 작품은 우리 반에서</h2><div className="cta"><a href="#main" style={{background: '#ffe08a', color: '#3f2e05'}}>우리 반 열기</a><a href="/contact?from=landing" style={{background: '#ffffff', color: '#24483a'}}>정식 사용·문의</a></div><img className="buddy" src={galleryArt('blue-hallabong')} alt="" style={{left: '6%', width: '172px'}} loading="lazy"/><img className="buddy" src={galleryArt('rasp-haenyeo')} alt="" style={{right: '6%', width: '165px'}} loading="lazy"/></div>
<div className="floor"></div></section>
<footer className="mg-foot"><nav aria-label="가이드 바로가기"><Link href="/blog">블로그</Link><Link href="/try">로그인 없이 체험</Link><Link href={guidePath('student-privacy')}>개인정보 보호</Link><Link href="/contact?from=landing">정식 사용·문의</Link><Link href="/privacy">개인정보처리방침</Link></nav><p>모두의 교실 (교실닷컴 · 교실.com · ourclass.co.kr · Our Classroom)</p></footer>
  </>;
}
