'use client';
import {useMemo, useState, type FormEvent} from 'react';
import {Clipboard, FileUp, LoaderCircle, Send, Wand2} from 'lucide-react';
import {MATERIAL_GRADES, MATERIAL_PREVIEWS, checkMaterialDraft, materialPrompt, parseMaterialBody, sizeLabel, splitPromptReply} from './materials';
import {FEATURES, sectionById, type FeatureId} from './taxonomy';

type Slot = {key: string; name: string; size: number};
const newDraft = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(36).padStart(2, '0')).join('').slice(0, 20);

async function post<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(`/api/admin/blog/${path}`, {method: 'POST', cache: 'no-store', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(data.error || '처리하지 못했어요.'), {problems: data.problems as string[] | undefined});
  return data as T;
}

/**
 * 자료 올리기: one form for the file, its images and the SEO article. Files go from the browser
 * straight to R2; [게시] then checks everything and publishes the 자료실 post.
 */
export default function MaterialForm({onDone}: {onDone: (message: string) => void}) {
  const categories = sectionById('materials')!.categories;
  const [draft, setDraft] = useState(newDraft);
  const [f, setF] = useState({title: '', slug: '', category: '', oneLiner: '', description: '', summary: '', keywords: '', subjects: '', pages: '', body: ''});
  const [grades, setGrades] = useState<string[]>([]), [features, setFeatures] = useState<FeatureId[]>([]);
  const [file, setFile] = useState<Slot | null>(null), [thumb, setThumb] = useState<Slot | null>(null), [previews, setPreviews] = useState<Slot[]>([]);
  const [busy, setBusy] = useState(''), [error, setError] = useState(''), [copied, setCopied] = useState(false);
  const set = (k: keyof typeof f) => (e: {target: {value: string}}) => setF(v => ({...v, [k]: e.target.value}));

  const problems = useMemo(() => {
    const keywords = f.keywords.split(/[,，]/).map(s => s.trim()).filter(Boolean);
    return checkMaterialDraft({title: f.title.trim(), description: f.description.trim(), summary: f.summary.trim(), keywords, body: parseMaterialBody(f.body)});
  }, [f]);

  async function upload(role: string, picked: File): Promise<Slot> {
    const {uploadUrl, key, contentType} = await post<{uploadUrl: string; key: string; contentType: string}>('materials/upload', {draft, role, name: picked.name, size: picked.size, type: picked.type});
    const put = await fetch(uploadUrl, {method: 'PUT', headers: {'Content-Type': contentType}, body: picked});
    if (!put.ok) throw new Error('파일을 올리지 못했어요. 학교망에서 막혔다면 다른 네트워크에서 시도해 주세요.');
    return {key, name: picked.name, size: picked.size};
  }

  async function pick(role: 'file' | 'thumb' | 'previews', list: FileList | null) {
    if (!list?.length) return;
    setBusy(role); setError('');
    try {
      if (role === 'file') setFile(await upload('file', list[0]));
      else if (role === 'thumb') setThumb(await upload('thumb', list[0]));
      else {
        const picked = Array.from(list).slice(0, MATERIAL_PREVIEWS), done: Slot[] = [];
        for (const [i, p] of picked.entries()) done.push(await upload(`p${i + 1}`, p));
        setPreviews(done);
      }
    } catch (e) {setError((e as Error).message);} finally {setBusy('');}
  }

  function fillFromReply() {
    const {fields, body} = splitPromptReply(f.body);
    setF(v => ({...v, ...Object.fromEntries(Object.entries(fields).filter(([, x]) => x)), body}));
  }

  async function copyPrompt() {
    await navigator.clipboard.writeText(materialPrompt(f.title.trim()));
    setCopied(true); setTimeout(() => setCopied(false), 2500);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy('save'); setError('');
    try {
      const r = await post<{path: string}>('materials', {
        draft, ...f, grades, features, pages: Number(f.pages) || undefined,
        fileKey: file?.key, fileName: file?.name, thumbKey: thumb?.key, previewKeys: previews.map(p => p.key),
      });
      onDone(`자료를 올렸어요: ${r.path}`);
      setDraft(newDraft()); setFile(null); setThumb(null); setPreviews([]); setGrades([]); setFeatures([]);
      setF({title: '', slug: '', category: '', oneLiner: '', description: '', summary: '', keywords: '', subjects: '', pages: '', body: ''});
    } catch (e) {
      const list = (e as {problems?: string[]}).problems;
      setError((e as Error).message + (list?.length ? ` — ${list.join(' / ')}` : ''));
    } finally {setBusy('');}
  }

  const toggle = <T,>(value: T, all: T[], update: (v: T[]) => void, max = 99) => update(all.includes(value) ? all.filter(x => x !== value) : all.length < max ? [...all, value] : all);

  return (
    <form className="blog-material-form" onSubmit={submit}>
      <p className="blog-admin-hint">
        ① 자료 파일과 표지·미리보기 이미지를 고르고 ② [AI 요청문 복사]를 ChatGPT·Claude에 붙여 넣은 뒤, 받은 답을 본문 칸에 붙여 넣고 [AI 답으로 칸 채우기]를 누르세요. ③ 아래 점검이 모두 통과하면 [게시]합니다.
      </p>
      <div className="blog-material-files">
        <label className="button"><FileUp size={15}/>{busy === 'file' ? '올리는 중…' : file ? `자료: ${file.name} (${sizeLabel(file.size)})` : '자료 파일 고르기'}
          <input type="file" hidden accept=".pdf,.hwpx,.hwp,.pptx,.docx,.xlsx,.zip,.png,.jpg,.jpeg" onChange={e => pick('file', e.target.files)}/></label>
        <label className="button"><FileUp size={15}/>{busy === 'thumb' ? '올리는 중…' : thumb ? `표지: ${thumb.name}` : '표지(썸네일) 이미지'}
          <input type="file" hidden accept="image/webp,image/png,image/jpeg" onChange={e => pick('thumb', e.target.files)}/></label>
        <label className="button"><FileUp size={15}/>{busy === 'previews' ? '올리는 중…' : previews.length ? `미리보기 ${previews.length}장` : `미리보기 이미지 (최대 ${MATERIAL_PREVIEWS}장)`}
          <input type="file" hidden multiple accept="image/webp,image/png,image/jpeg" onChange={e => pick('previews', e.target.files)}/></label>
      </div>
      <div className="blog-material-grid">
        <input value={f.title} onChange={set('title')} required maxLength={60} placeholder="제목 (핵심 검색어 포함, 8~60자)"/>
        <input value={f.slug} onChange={set('slug')} required maxLength={80} pattern="[a-z0-9]+(-[a-z0-9]+)*" placeholder="주소 (예: class-rules-worksheet)"/>
        <select value={f.category} onChange={set('category')} required>
          <option value="" disabled>분류 고르기</option>
          {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <input value={f.pages} onChange={set('pages')} inputMode="numeric" placeholder="쪽수 (선택)"/>
        <input className="wide" value={f.oneLiner} onChange={set('oneLiner')} required maxLength={120} placeholder="한 줄 설명 (카드에 보임, 40자 안팎)"/>
        <input className="wide" value={f.description} onChange={set('description')} required maxLength={160} placeholder="검색 설명 (50~160자, 검색 결과에 보임)"/>
        <input className="wide" value={f.summary} onChange={set('summary')} required maxLength={300} placeholder="핵심 요약 (질문에 바로 답하는 1~2문장, AI 답변이 인용)"/>
        <input className="wide" value={f.keywords} onChange={set('keywords')} required placeholder="검색어 (쉼표로, 첫 번째가 핵심 검색어)"/>
        <input className="wide" value={f.subjects} onChange={set('subjects')} placeholder="과목·영역 (쉼표로, 예: 국어, 창체)"/>
      </div>
      <div className="blog-material-chips" aria-label="대상 학년">
        <small>대상 학년</small>
        {MATERIAL_GRADES.map(g => <button type="button" key={g} className={grades.includes(g) ? 'on' : ''} onClick={() => toggle(g, grades, setGrades)}>{g}</button>)}
      </div>
      <div className="blog-material-chips" aria-label="함께 쓰는 도구">
        <small>함께 쓰는 도구 (최대 3개, 상호 링크)</small>
        {(Object.keys(FEATURES) as FeatureId[]).map(id => <button type="button" key={id} className={features.includes(id) ? 'on' : ''} onClick={() => toggle(id, features, setFeatures, 3)}>{FEATURES[id].name}</button>)}
      </div>
      <div className="blog-material-body">
        <div className="blog-material-tools">
          <button type="button" className="button" onClick={copyPrompt}><Clipboard size={15}/>{copied ? '복사했어요' : 'AI 요청문 복사'}</button>
          <button type="button" className="button" onClick={fillFromReply}><Wand2 size={15}/>AI 답으로 칸 채우기</button>
        </div>
        <textarea value={f.body} onChange={set('body')} required rows={16} placeholder={'## 소제목\n문단…\n- 단계\n팁: 한 문장\n\nQ: 질문\nA: 답'}/>
      </div>
      {problems.length > 0
        ? <ul className="blog-problems">{problems.map(p => <li key={p}>{p}</li>)}</ul>
        : <p className="inline-note">검색 점검을 모두 통과했어요.</p>}
      {error && <p role="alert" className="error-message">{error}</p>}
      <button className="button primary" disabled={!!busy || !file || problems.length > 0}>{busy === 'save' ? <LoaderCircle className="spin" size={15}/> : <Send size={15}/>}게시</button>
    </form>
  );
}
