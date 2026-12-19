'use client';

import {useState} from 'react';
import Link from 'next/link';
import {useLocale} from 'next-intl';
import {ArrowLeft, LoaderCircle, RefreshCw} from 'lucide-react';
import {presetPeriod} from '@/lib/homework-report';
import {PeriodPicker, PupilRecord, today, useHomeworkReport, type Period} from './homework-report-parts';

export default function HomeworkReportStudent() {
  const en = useLocale() === 'en', w = (ko: string, english: string) => en ? english : ko;
  const [period, setPeriod] = useState<Period>(() => presetPeriod('month', today()));
  const {report, error, loading, retry} = useHomeworkReport(`/api/homework-report?from=${period.from}&to=${period.to}`), pupil = report?.students[0], counts = pupil?.counts;
  const headline = error ? w('기록을 불러오지 못했어요.', 'Could not load your record.') : !counts ? w('기록을 모으고 있어요.', 'Gathering your record.') : !counts.total ? w('이 기간에는 숙제가 없었어요.', 'No homework in this period.') : w(`숙제 ${counts.total}개 중 ${counts.submitted}개를 냈어요!`, `You handed in ${counts.submitted} of ${counts.total}!`);
  return <div className="ws hr">
    <Link className="hr-back" href="/student"><ArrowLeft size={17}/>{w('숙제로 돌아가기', 'Back to homework')}</Link>
    <header className="hr-hero"><div><h1>{w('나의 숙제 기록', 'My homework record')}</h1><p aria-live="polite">{headline}</p>
      <div className="hr-progress" aria-hidden="true"><i style={{width: `${counts?.rate ?? 0}%`}}/></div></div>
      <img src="/characters/rabbit-tori.webp" alt="" width={84} height={84}/></header>
    <div className="hr-filters"><PeriodPicker value={period} onChange={setPeriod} en={en} custom={false}/></div>
    {error && <div className="ws-alert" role="alert">{error === 'REQUEST_FAILED' || en ? headline : error}<button onClick={retry}><RefreshCw size={15}/> {w('다시 시도', 'Try again')}</button></div>}
    {loading && <div className="ws-inline-loading" role="status"><LoaderCircle className="ws-spin" size={22}/>{w('불러오는 중', 'Loading')}</div>}
    {report && pupil && <PupilRecord key={period.from + period.to} pupil={pupil} report={report} en={en}/>}
  </div>;
}
