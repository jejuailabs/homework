import {Suspense} from 'react';
import ExhibitionWorkspace from '@/components/exhibition-workspace';
import {VideoPlayOn} from '@/components/artwork-video';

export default function TeacherExhibitionsPage() {
  return <VideoPlayOn><Suspense><ExhibitionWorkspace role="teacher"/></Suspense></VideoPlayOn>;
}
