'use client';
import type {ReactNode} from 'react';
import {useLocale} from 'next-intl';
import {galleryArt} from './asset';

/** The first scene: slogan on the wall, the sign-in ticket (children) on the right. */
export default function GalleryHero({children}: {children: ReactNode}) {
  const en = useLocale() === 'en';
  return <div className="root">
<div className="sw">
<div className="scene" aria-hidden="true">
<img src={galleryArt('wall2')} alt="" style={{inset: '0', width: '100%', height: '100%'}}/>
<div className="fade"></div>
<div className="art a1"><img src={galleryArt('art-sprout2')} alt=""/><span>3월, 새싹</span></div>
<div className="art a2"><img src={galleryArt('art-bud2')} alt=""/><span>6월, 꽃봉오리</span></div>
<div className="art a3"><img src={galleryArt('art-bloom2')} alt=""/><span>9월, 활짝</span></div>
<div className="pal p1"><i></i><img src={galleryArt('blue-pig')} alt=""/></div>
<div className="pal p2"><i></i><img src={galleryArt('blue-hallabong')} alt=""/></div>
<div className="pal p3"><i></i><img src={galleryArt('rasp-camellia')} alt=""/></div>
<div className="pal p4"><i></i><img src={galleryArt('rasp-haenyeo')} alt=""/></div>
</div>
</div>
<a className="go" href="#tour">1전시실로 내려가기<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 4v16M5 13l7 7 7-7"></path></svg></a>
<div className="main">
<section className="copy">
{en ? <h1>Where children’s growth<br/>becomes <span className="word"><span style={{color: '#2a50b8'}}>a</span><span style={{color: '#d9591c'}}>rt</span></span></h1> : <h1>아이들의 성장이<br/><span className="word"><span style={{color: '#2a50b8'}}>작</span><span style={{color: '#d9591c'}}>품</span></span>이 되는 공간</h1>}
{en ? <p>Drawings, stories and better homework,<br/>all on our class gallery wall.</p> : <p>그림도, 글도, 어제보다 나아진 숙제도<br/>우리 반 전시관에 차곡차곡 걸려요.</p>}
</section>
{children}
</div>
</div>;
}
