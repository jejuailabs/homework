'use client';
import {FileText, Image as ImageIcon} from 'lucide-react';
import {KIND_LABELS, type NoticeFile, type NoticeItem} from './policy';
import './styles.css';

export async function noticeApi<T>(path: string, method: 'GET' | 'POST' | 'PATCH' | 'DELETE' = 'GET', data?: object, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`/api/class-notice/${path}`, {method, cache: 'no-store', signal, headers: {'Content-Type': 'application/json'}, ...(data ? {body: JSON.stringify(data)} : {})});
  const value = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(value.error || '처리하지 못했어요. 잠시 뒤 다시 시도해 주세요.');
  return value as T;
}
export const message = (error: unknown) => error instanceof Error ? error.message : '처리하지 못했어요.';

const size = (bytes: number) => bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)}MB` : `${Math.max(1, Math.round(bytes / 1024))}KB`;
/** 번호 항목과 붙인 파일. 선생님·학생·학부모 화면이 같은 모양을 쓴다. */
export function NoticeContent({items, files, fileHref}: {items: Pick<NoticeItem, 'kind' | 'text'>[]; files: NoticeFile[]; fileHref: (fileId: string) => string}) {
  return <>
    <ol className="cn-items">{items.map((item, index) => <li key={index}>{item.kind !== 'note' && <span className={`cn-kind is-${item.kind}`}>{KIND_LABELS[item.kind]}</span>}<span>{item.text}</span></li>)}</ol>
    {!!files.length && <ul className="cn-files" aria-label="붙인 파일">{files.map(file => <li key={file.id}><a href={fileHref(file.id)} target="_blank" rel="noopener noreferrer">
      {file.kind === 'image' ? <img src={fileHref(file.id)} alt="" loading="lazy"/> : <FileText size={20} aria-hidden="true"/>}
      <span>{file.name}</span><small>{file.kind === 'image' ? <ImageIcon size={12} aria-hidden="true"/> : null}{size(file.size)}</small>
    </a></li>)}</ul>}
  </>;
}
