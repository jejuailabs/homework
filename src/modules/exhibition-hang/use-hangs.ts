'use client';
import {useCallback, useRef, useState} from 'react';
import {NAMES_STEP, withNames, type HangPlan, type HangPlanItem, type HangRoom, type HangState} from './policy';

/**
 * The batches of photos on their way to a wall. They live in the panel, not in the cards, so switching tabs or starting
 * a new conversation never loses the teacher's corrections or stops the hanging halfway.
 */
export type HangPhoto = {id: string; name: string; preview?: string};
export type HangStage = 'room' | 'loading' | 'check' | 'saving' | 'hanging' | 'paused' | 'finished' | 'cancelled';
export type HangFlow = {
  key: string; photos: HangPhoto[]; stage: HangStage; error: string;
  room?: HangRoom; plan?: HangPlan; items: HangPlanItem[]; already: number;
  /** Names on the pictures are being read. */
  naming: 'idle' | 'busy' | 'done' | 'failed'; sameDay: string | null;
  state?: HangState; inboxId?: string;
};

/** The browser's own words for a lost connection are English; no `status` still marks it as worth another try. */
export const OFFLINE = '인터넷 연결이 끊겼어요. 연결을 확인한 뒤 다시 시도해 주세요.';
async function api<T>(path: string, body?: object): Promise<T> {
  const response = await fetch(`/api/exhibition-hangs${path}`, {method: body ? 'POST' : 'GET', cache: 'no-store', ...(body ? {headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)} : {})}).catch(() => {throw new Error(OFFLINE);});
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(data.error || '처리하지 못했어요.'), {status: response.status});
  return data as T;
}
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const newKey = () => `web_${typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('')}`;
const message = (error: unknown) => (error as Error).message || '처리하지 못했어요.';

/** `decide` closes the approval that came with Berry's own card. */
export function useHangs(decide: (inboxId: string, decision: 'approve' | 'reject') => void) {
  const [flows, setFlows] = useState<Record<string, HangFlow>>({}), current = useRef<Record<string, HangFlow>>({});
  const [unfinished, setUnfinished] = useState<HangState[]>([]);
  const closing = useRef(decide); closing.current = decide;
  const patch = useCallback((key: string, change: (flow: HangFlow) => Partial<HangFlow>) => {
    const flow = current.current[key];
    if (!flow) return;
    current.current = {...current.current, [key]: {...flow, ...change(flow)}};
    setFlows(current.current);
  }, []);

  /** A few photos per request until the wall is full or something stands in the way. A dropped line is tried again. */
  const drive = useCallback(async (key: string, first: Promise<HangState>) => {
    let lost = 0, ask = () => first;
    for (;;) {
      try {
        const state = await ask();
        lost = 0;
        patch(key, () => ({state, stage: state.blocked ? 'paused' : state.left ? 'hanging' : 'finished', error: state.blocked ?? ''}));
        if (state.blocked || !state.left) return;
      } catch (error) {
        const status = (error as {status?: number}).status;
        if (lost >= 3 || (status && status < 500 && status !== 429)) {patch(key, () => ({stage: 'paused', error: message(error)})); return;}
        await wait([2000, 5000, 10_000][lost++]);
      }
      ask = () => api<HangState>(`/${key}/step`, {});
    }
  }, [patch]);

  const readNames = useCallback(async (key: string) => {
    const flow = current.current[key], room = flow?.room, plan = flow?.plan;
    if (!room || !plan?.ai) return;
    const ids = flow.items.filter(item => !item.studentId && !item.artistName).map(item => item.attachmentId);
    if (!ids.length) return;
    patch(key, () => ({naming: 'busy'}));
    // The teacher may already have picked another room or saved: then these names are no longer wanted.
    const wanted = () => {const now = current.current[key]; return now?.stage === 'check' && now.room === room;};
    for (let index = 0; index < ids.length; index += NAMES_STEP) {
      try {
        const {names} = await api<{names: Record<string, string>}>('/names', {room, attachment_ids: ids.slice(index, index + NAMES_STEP)});
        if (!wanted()) return;
        patch(key, now => ({items: withNames(now.items, names, plan.students)}));
      } catch {if (wanted()) patch(key, () => ({naming: 'failed'})); return;}
    }
    patch(key, () => ({naming: 'done'}));
  }, [patch]);

  const pickRoom = useCallback(async (key: string, room: HangRoom) => {
    const flow = current.current[key];
    if (!flow) return;
    patch(key, () => ({stage: 'loading', room, error: '', naming: 'idle'}));
    try {
      const plan = await api<HangPlan>('/plan', {room, attachment_ids: flow.photos.map(photo => photo.id)}), items = plan.items.filter(item => !item.hung);
      if (current.current[key]?.room !== room) return;
      if (!items.length) {patch(key, () => ({stage: 'room', error: '이 사진은 모두 그 전시실에 이미 걸려 있어요.'})); return;}
      patch(key, () => ({stage: 'check', plan, items, already: plan.items.length - items.length, sameDay: null}));
      void readNames(key);
    } catch (error) {patch(key, () => ({stage: 'room', error: message(error)}));}
  }, [patch, readNames]);

  /** Opens a batch at "어느 전시실로?", or straight at the filled card when Berry already knows the room. */
  const open = useCallback((photos: HangPhoto[], known?: {key: string; room: HangRoom; inboxId: string}) => {
    const key = known?.key ?? newKey();
    if (!current.current[key]) {
      current.current = {...current.current, [key]: {key, photos, stage: 'room', error: '', items: [], already: 0, naming: 'idle', sameDay: null, ...(known ? {inboxId: known.inboxId} : {})}};
      setFlows(current.current);
      if (known) void pickRoom(key, known.room);
    }
    return key;
  }, [pickRoom]);

  const save = useCallback((key: string) => {
    const flow = current.current[key];
    if (!flow?.room || flow.stage !== 'check' || !flow.items.length) return;
    patch(key, () => ({stage: 'saving', error: ''}));
    const items = flow.items.map(({name: _name, hung: _hung, ...item}) => ({...item, artworkDate: flow.sameDay ?? item.artworkDate}));
    const started = api<HangState>('', {key, room: flow.room, items});
    void started.then(() => {
      if (flow.inboxId) closing.current(flow.inboxId, 'approve');
      void drive(key, started);
      // Nothing was recorded: the card stays open with the reason, and the same key makes another press safe.
    }, error => patch(key, () => ({stage: 'check', error: message(error)})));
  }, [drive, patch]);

  const again = useCallback((key: string) => {patch(key, () => ({stage: 'hanging', error: ''})); void drive(key, api<HangState>(`/${key}/retry`, {}));}, [drive, patch]);
  const cancel = useCallback((key: string) => {
    const flow = current.current[key];
    if (flow?.inboxId) closing.current(flow.inboxId, 'reject');
    patch(key, () => ({stage: 'cancelled', error: ''}));
  }, [patch]);

  const loadUnfinished = useCallback(() => {api<{hangs: HangState[]}>('').then(data => setUnfinished(data.hangs.filter(state => !current.current[state.key]))).catch(() => {});}, []);
  const resume = useCallback((state: HangState) => {
    setUnfinished(old => old.filter(row => row.key !== state.key));
    current.current = {...current.current, [state.key]: {key: state.key, photos: [], stage: 'hanging', error: '', items: [], already: 0, naming: 'idle', sameDay: null, state}};
    setFlows(current.current);
    void drive(state.key, api<HangState>(`/${state.key}/retry`, {}));
    return state.key;
  }, [drive]);
  const drop = useCallback((key: string) => {setUnfinished(old => old.filter(row => row.key !== key)); void api(`/${key}/drop`, {}).catch(() => {});}, []);

  return {
    flows, unfinished, open, pickRoom, save, again, cancel, loadUnfinished, resume, drop,
    edit: useCallback((key: string, change: (items: HangPlanItem[]) => HangPlanItem[]) => patch(key, flow => ({items: change(flow.items)})), [patch]),
    setDay: useCallback((key: string, sameDay: string | null) => patch(key, () => ({sameDay})), [patch]),
    otherRoom: useCallback((key: string) => patch(key, () => ({stage: 'room', error: ''})), [patch]),
  };
}
export type Hangs = ReturnType<typeof useHangs>;
