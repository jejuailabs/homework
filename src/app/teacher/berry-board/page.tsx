import {redirect} from 'next/navigation';

/** The board now opens from Tools itself; old links land there. */
export default function BerryBoardPage() {redirect('/teacher/tools');}
