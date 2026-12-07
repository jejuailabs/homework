import 'server-only';
import {NextResponse} from 'next/server';
import {completedAiText} from '@/lib/server/ai-policy';
import {generate} from './generate';
import {StudioInputError, requestInput} from './policy';

/**
 * 로그인 없는 로컬 시험 화면 전용(next dev). 계량·저장 없이 모델을 바로 부른다.
 * 운영 빌드에서는 언제나 404다.
 */
export async function handlePyeongeoPreview(request: Request) {
  if (process.env.NODE_ENV !== 'development' || !process.env.OPENAI_API_KEY) return NextResponse.json({error: '찾을 수 없어요.'}, {status: 404});
  try {
    const value = requestInput(await request.json());
    const model = process.env.ATTACH_AI_MODEL?.trim() || process.env.OPENAI_MODEL?.trim() || 'gpt-6-luna';
    const result = await generate(value, async (instructions, material, options) => {
      const response = await fetch('https://api.openai.com/v1/responses', {
        method: 'POST', cache: 'no-store', signal: AbortSignal.timeout(110_000),
        headers: {'Content-Type': 'application/json', Authorization: `Bearer ${process.env.OPENAI_API_KEY}`},
        body: JSON.stringify({model, store: false, reasoning: {effort: 'none'}, max_output_tokens: options.maxTokens, instructions, text: {format: {type: 'json_schema', name: options.format.name, strict: true, schema: options.format.schema}}, input: [{role: 'user', content: [{type: 'input_text', text: material}]}]}),
      });
      if (!response.ok) throw new Error(`openai ${response.status}: ${(await response.text()).slice(0, 300)}`);
      return completedAiText(await response.json());
    });
    return NextResponse.json({...result, model});
  } catch (error) {
    if (error instanceof StudioInputError) return NextResponse.json({error: error.message}, {status: 400});
    console.error('[pyeongeo-preview]', error);
    return NextResponse.json({error: error instanceof Error ? error.message : '실패'}, {status: 500});
  }
}
