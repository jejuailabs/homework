'use client';
import {useEffect, useId, useRef, useState} from 'react';
import {useLocale} from 'next-intl';
import {ExternalLink, X, Youtube} from 'lucide-react';
import {ASSIGNMENT_YOUTUBE_LIMIT, homeworkVideoIds, linkParts, youtubeEmbedUrl, youtubeId, youtubeWatchUrl} from '@/lib/youtube-links';
import '@/styles/assignment-materials.css';

export function LinkedText({text = ''}: {text?: string}) {
  return <>{linkParts(text).map((part, index) => part.href ? <a key={index} className="linked-text" href={part.href} target="_blank" rel="noopener noreferrer">{part.text}</a> : part.text)}</>;
}
function Player({videoId, title}: {videoId: string; title: string}) {
  return <iframe className="assignment-video-frame" src={youtubeEmbedUrl(videoId)} title={title} loading="lazy" allow="encrypted-media; picture-in-picture; fullscreen" allowFullScreen referrerPolicy="strict-origin-when-cross-origin"/>;
}
export function AssignmentVideos({youtubeIds, description}: {youtubeIds?: string[]; description?: string}) {
  const en = useLocale() === 'en', videos = homeworkVideoIds(youtubeIds, description);
  if (!videos.length) return null;
  const title = en ? 'Reference videos' : '참고 영상';
  return <section className="assignment-materials" aria-label={title}><h3><Youtube size={18}/>{title}</h3><div className="assignment-video-list">{videos.map((videoId, index) => <div key={videoId}>
    <Player videoId={videoId} title={`${title} ${index + 1}`}/>
    <a href={youtubeWatchUrl(videoId)} target="_blank" rel="noopener noreferrer"><ExternalLink size={13}/>{en ? 'Not playing? Watch on YouTube' : '재생이 안 되면 유튜브에서 보기'}</a>
  </div>)}</div></section>;
}
/** Adds a video the moment a full YouTube address is pasted. Leftover text that is not one stops the form from saving. */
export function AssignmentVideoEditor({value, onChange}: {value: string[]; onChange: (videoIds: string[]) => void}) {
  const en = useLocale() === 'en', field = useId(), input = useRef<HTMLInputElement>(null), [text, setText] = useState('');
  const full = value.length >= ASSIGNMENT_YOUTUBE_LIMIT;
  const problem = !text.trim() ? '' : en ? 'Paste the address of one YouTube video.' : '유튜브 영상 주소를 붙여 넣어 주세요.';
  useEffect(() => {input.current?.setCustomValidity(problem);}, [problem]);
  function type(next: string) {
    const videoId = youtubeId(next);
    if (!videoId) {setText(next); return;}
    if (!value.includes(videoId)) onChange([...value, videoId]);
    setText('');
  }
  return <section className="assignment-material-editor"><h3><Youtube size={18}/>{en ? 'Reference videos (YouTube)' : '참고 영상 (유튜브)'}</h3><p id={`${field}-hint`}>{en ? `Paste a YouTube link and students can play it right in the homework. Up to ${ASSIGNMENT_YOUTUBE_LIMIT}.` : `유튜브 주소를 붙여 넣으면 학생 숙제 화면에서 바로 재생돼요. 최대 ${ASSIGNMENT_YOUTUBE_LIMIT}개`}</p>
    {!full && <input ref={input} className="assignment-video-input" type="text" inputMode="url" autoComplete="off" maxLength={2000} value={text} placeholder="https://youtu.be/…" aria-label={en ? 'YouTube link' : '유튜브 주소'} aria-describedby={`${field}-hint`} aria-invalid={!!problem} onChange={event => type(event.target.value)} onKeyDown={event => {if (event.key === 'Enter') event.preventDefault();}}/>}
    {problem && <p role="alert">{problem}</p>}
    {value.map((videoId, index) => <div className="assignment-video-row" key={videoId}><Player videoId={videoId} title={`${en ? 'Reference video' : '참고 영상'} ${index + 1}`}/><button type="button" aria-label={en ? `Remove video ${index + 1}` : `영상 ${index + 1} 빼기`} onClick={() => onChange(value.filter(item => item !== videoId))}><X size={17}/></button></div>)}
  </section>;
}
