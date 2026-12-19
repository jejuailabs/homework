import Link from 'next/link';
import {berrySprite} from '@/modules/my-space/berry';
import './entry.css';

/** The way in from the Tools page. */
export default function BerryBoardEntry() {
  return <Link href="/teacher/berry-board" className="tbe">
    <img src={berrySprite('berry-blue', 'berry-set-canola')} alt=""/><img src={berrySprite('berry-rasp', 'berry-set-canola')} alt=""/>
    <span><strong>베리 보드</strong><small>제리·주리가 사는 큰 칠판에 도구를 마음대로 꺼내 놓아요</small></span><b>보드 열기</b>
  </Link>;
}
