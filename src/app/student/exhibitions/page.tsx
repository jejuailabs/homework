import {Suspense} from 'react';
import ExhibitionWorkspace from '@/components/exhibition-workspace';
import {VideoPlayOn} from '@/components/artwork-video';

export default function StudentExhibitionsPage() {
  return <VideoPlayOn><Suspense><ExhibitionWorkspace role="student"/></Suspense></VideoPlayOn>;
}
