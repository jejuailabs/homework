'use client';
import dynamic from 'next/dynamic';
import {LoaderCircle} from 'lucide-react';
import type {ToolDefinition} from '@/lib/tool-catalog';
import type {ClassroomRosterEntry} from './classroom-shared';
import ToolAssistant from './tool-assistant';
const loading = () => <LoaderCircle className="spin"/>;
const SharedCanvasTool=dynamic(()=>import('./shared-canvas'),{loading});
const ClassPollTool=dynamic(()=>import('./class-poll'),{loading});
const ClassroomTools = dynamic(() => import('./classroom-tools'), {loading});
const MatchingMaker = dynamic(() => import('./matching-maker'), {loading});
const NeighborhoodTool = dynamic(() => import('./neighborhood-tool'), {loading});
const ClassReport = dynamic(() => import('./class-report'), {loading});
const AiToolbox = dynamic(() => import('./ai-toolbox'), {loading});
const HandwritingTool=dynamic(()=>import('./handwriting-tool'),{loading});
const KoreanDictionaryTool=dynamic(()=>import('./korean-dictionary-tool'),{loading});
const SpeechStudio=dynamic(()=>import('@/modules/speech-studio/studio'),{loading,ssr:false});
const Sketchbook=dynamic(()=>import('@/modules/sketchbook/sketchbook'),{loading,ssr:false});
const GuessFace=dynamic(()=>import('@/modules/guess-face/game'),{loading,ssr:false});
export default function ToolRunner({tool, locale, classId, uid, roster, instance = 'primary'}: {tool: ToolDefinition; locale: 'ko'|'en'; classId: string; uid: string; roster: ClassroomRosterEntry[]; instance?: string}) {
  const primary=instance==='primary'||instance==='1';
  const scope = primary ? `${uid}:${classId}` : `${uid}:${classId}:${instance}`;
  // Photos stay in this tab only, so the game keeps nothing per class or account.
  if (tool.kind === 'guess-face') return <div className="tools-running"><GuessFace/></div>;
  if (tool.kind === 'dictionary') return <div className="tools-running"><KoreanDictionaryTool locale={locale} storageScope={uid}/></div>;
  return <div className="tools-running">{tool.kind === 'speech'?<SpeechStudio classId={classId} roster={roster} storageScope={scope}/>:tool.kind === 'sketchbook'?<Sketchbook locale={locale} storageScope={scope}/>:tool.kind === 'handwriting'?<HandwritingTool locale={locale} classId={classId}/>:tool.kind === 'canvas' ? <SharedCanvasTool classId={classId} roster={roster}/> : tool.kind === 'poll' ? <ClassPollTool classId={classId}/> : tool.kind === 'ai' ? <AiToolbox classId={classId} initialTool={tool.id.slice(3) as 'resource'|'adapt'|'feedback'|'notice'|'conference'|'notes'}/> : tool.kind === 'matching' ? <MatchingMaker locale={locale} storageScope={primary?uid:`${uid}:${instance}`}/> : tool.kind === 'neighborhood' ? <NeighborhoodTool locale={locale} classId={classId} storageScope={scope}/> : tool.kind === 'report' ? <ClassReport locale={locale} classId={classId}/> : <><ClassroomTools toolId={tool.id} roster={roster} locale={locale} storageScope={scope}/>{tool.ai && <ToolAssistant name={tool[locale]} locale={locale} classId={classId}/>}</>}</div>;
}
