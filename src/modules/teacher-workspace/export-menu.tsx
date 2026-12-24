'use client';
import {useState} from 'react';
import {Download, LoaderCircle, X} from 'lucide-react';
import {zipParts} from '@/lib/zip-store';
import {call, message} from './api';

/** Download the workspace as CSV files or one ZIP with attachments. */
export function ExportMenu({onClose}: {onClose: () => void}) {
  const [busy, setBusy] = useState(''), [error, setError] = useState(''), [sensitive, setSensitive] = useState(false);
  const suffix = sensitive ? '&includeSensitive=1' : '';
  async function zip() {
    setBusy('zip'); setError('');
    try {
      const manifest = await call<{zipName: string; tables: Record<string, string>; attachments: {name: string; url: string; size: number}[]}>(`export?format=zip${suffix}`);
      const encoder = new TextEncoder(), entries = Object.entries(manifest.tables).map(([name, text]) => ({name, data: encoder.encode(text)}));
      for (const file of manifest.attachments) {
        const response = await fetch(file.url);
        if (!response.ok) throw new Error('파일을 받지 못했어요. 다시 시도해 주세요.');
        entries.push({name: file.name, data: new Uint8Array(await response.arrayBuffer())});
      }
      const href = URL.createObjectURL(new Blob(zipParts(entries) as BlobPart[], {type: 'application/zip'})), link = document.createElement('a');
      link.href = href; link.download = manifest.zipName; document.body.append(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(href), 60_000);
    } catch (e) {setError(message(e));} finally {setBusy('');}
  }
  return <div className="wsp-dialog" role="dialog" aria-modal="true" aria-label="내보내기"><div className="wsp-dialog-card">
    <div className="wsp-row"><h3>내보내기</h3><button type="button" className="icon-button" onClick={onClose} aria-label="닫기"><X size={18}/></button></div>
    <p className="wsp-muted">내보낸 기록은 감사 기록에 남아요.</p>
    <label className="wsp-check"><input type="checkbox" checked={sensitive} onChange={e => setSensitive(e.target.checked)}/>민감 항목 포함(출결 사유와 메모도)</label>
    <div className="wsp-export">
      <a className="button soft" href={`/api/workspace/export?format=csv&type=calendar${suffix}`}><Download size={15}/>일정 CSV</a>
      <a className="button soft" href={`/api/workspace/export?format=csv&type=lessons${suffix}`}><Download size={15}/>수업 일지 CSV</a>
      <a className="button soft" href={`/api/workspace/export?format=csv&type=days${suffix}`}><Download size={15}/>교실 하루 CSV</a>
      <a className="button soft" href={`/api/workspace/export?format=csv&type=items${suffix}`}><Download size={15}/>업무 항목 CSV</a>
      <button type="button" className="button primary" disabled={!!busy} onClick={() => void zip()}>{busy ? <LoaderCircle className="spin" size={15}/> : <Download size={15}/>}전체 ZIP (파일 포함)</button>
    </div>
    {error && <p className="wsp-error" role="alert">{error}</p>}
  </div></div>;
}
