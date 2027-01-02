/**
 * 베리 보드: a classroom screen where any tool can be dropped anywhere at any size.
 * Pure rules only: the saved shape, its limits and the starting pages.
 * Positions use a stage that is always 1600 units wide, so a board made on a laptop keeps its look on the classroom display.
 */
export const STAGE = 1600;
export const LIMITS = {pages: 8, widgets: 14, minW: 200, minH: 150, maxH: 1600} as const;
export const SCENES = ['canola', 'sea', 'orchard', 'night', 'snow', 'field', 'chalk', 'cream'] as const;
export type SceneId = typeof SCENES[number];
export type Widget = {id: string; tool: string; x: number; y: number; w: number; h: number; z: number};
export type Buddy = {id: 'berry-blue' | 'berry-rasp'; x: number; y: number; outfit: string; show: boolean};
export type Page = {id: string; name: string; scene: SceneId; widgets: Widget[]; buddies: Buddy[]};
export type Board = {v: 1; active: string; locked: boolean; pages: Page[]};

/** `base` is the width the tool is laid out at; the widget then zooms it to its own size, so bigger widgets mean bigger text. */
export type Size = {base: number; w: number; h: number};
const small: Size = {base: 440, w: 360, h: 380}, standard: Size = {base: 620, w: 520, h: 480}, wide: Size = {base: 860, w: 720, h: 520}, large: Size = {base: 1180, w: 1040, h: 620};
const sizes: Record<string, Size> = {
  clock: {base: 720, w: 460, h: 280}, stopwatch: {base: 600, w: 400, h: 300}, timer: {base: 520, w: 460, h: 460}, dday: {base: 440, w: 360, h: 300}, memo: {base: 440, w: 360, h: 320}, noise: small, dice: {base: 440, w: 360, h: 320}, coin: {base: 440, w: 360, h: 320}, qr: {base: 440, w: 360, h: 420},
  wheel: {base: 460, w: 420, h: 520}, draw: {base: 660, w: 540, h: 420}, scoreboard: {base: 760, w: 640, h: 440}, sounds: {base: 560, w: 460, h: 440}, thermometer: {base: 620, w: 500, h: 480}, checklist: {base: 480, w: 400, h: 440},
  video: {base: 760, w: 680, h: 520}, race: {base: 640, w: 560, h: 460}, vote: wide, seats: wide, roles: wide, bracket: wide, manipulatives: wide, ceremony: wide,
  canvas: large, board: large, sketchbook: large, notes: large, matching: large, neighborhood: large, report: large, dictionary: large, handwriting: large, 'speech-studio': large, 'guess-face': large,
};
export const widgetSize = (tool: string): Size => sizes[tool] ?? (tool.startsWith('ai-') ? large : standard);

let seq = 0;
export const newId = (prefix = 'w') => `${prefix}${Date.now().toString(36)}${(seq++).toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
const clamp = (value: number, min: number, max: number) => Math.min(Math.max(min, max), Math.max(min, value));
/** Keeps a widget reachable: never wider than the stage and never pushed past an edge. */
export function place(widget: Widget, stageHeight: number = LIMITS.maxH): Widget {
  const w = clamp(Math.round(widget.w), LIMITS.minW, STAGE), h = clamp(Math.round(widget.h), LIMITS.minH, LIMITS.maxH);
  return {...widget, w, h, x: clamp(Math.round(widget.x), 0, STAGE - w), y: clamp(Math.round(widget.y), 0, Math.max(0, stageHeight - 70))};
}
/** A new widget goes where it covers the least of what is already out. */
export function freeSpot(widgets: Widget[], w: number, h: number, stageHeight: number): {x: number; y: number} {
  const bottom = Math.max(90, stageHeight - h - 110);
  let best = {x: 60, y: 90}, least = Infinity;
  for (let y = 90; y <= bottom; y += 40) for (let x = 40; x <= STAGE - w - 40; x += 40) {
    let covered = 0;
    for (const o of widgets) covered += Math.max(0, Math.min(x + w, o.x + o.w) - Math.max(x, o.x)) * Math.max(0, Math.min(y + h, o.y + o.h) - Math.max(y, o.y));
    if (covered < least) {least = covered; best = {x, y};}
    if (!covered) return best;
  }
  return best;
}
export const topZ = (widgets: Widget[]) => widgets.reduce((max, item) => Math.max(max, item.z), 0);

const widget = (tool: string, x: number, y: number, z: number): Widget => {const {w, h} = widgetSize(tool); return {id: newId(), tool, x, y, w, h, z};};
const buddies = (blue: string, rasp: string): Buddy[] => [{id: 'berry-blue', x: 1250, y: 590, outfit: blue, show: true}, {id: 'berry-rasp', x: 1410, y: 610, outfit: rasp, show: true}];
export function newPage(name: string, scene: SceneId = 'canola'): Page {return {id: newId('p'), name, scene, widgets: [], buddies: buddies('bare', 'bare')};}
export function defaultBoard(): Board {
  const pages: Page[] = [
    {...newPage('아침', 'canola'), widgets: [widget('clock', 60, 100, 1), widget('memo', 560, 100, 2), widget('checklist', 960, 100, 3)], buddies: buddies('canola', 'canola')},
    {...newPage('수업', 'orchard'), widgets: [widget('timer', 60, 100, 1), widget('draw', 560, 100, 2)], buddies: buddies('hallabong', 'hallabong')},
    {...newPage('놀이', 'sea'), widgets: [widget('wheel', 60, 100, 1), widget('scoreboard', 520, 100, 2)], buddies: buddies('haenyeo', 'haenyeo')},
  ];
  return {v: 1, active: pages[0].id, locked: false, pages};
}

/**
 * Ready-made sets: the tools a teacher wants out together at one moment of the day. The classroom-app showcase shows them
 * and the board opens them, so what is seen there is what comes out here.
 */
export type ToolSet = {id: string; name: string; scene: SceneId; tools: string[]};
export const TOOL_SETS: ToolSet[] = [
  {id: 'group', name: '모둠 활동', scene: 'canola', tools: ['timer', 'seats', 'scoreboard', 'noise', 'wheel']},
  {id: 'morning', name: '아침 맞이', scene: 'field', tools: ['clock', 'memo', 'checklist', 'thermometer', 'air']},
  {id: 'present', name: '발표 시간', scene: 'orchard', tools: ['draw', 'timer', 'sounds', 'memo']},
  {id: 'game', name: '게임 한 판', scene: 'sea', tools: ['dice', 'scoreboard', 'stopwatch', 'sounds', 'race']},
];
/** Tools a teacher keeps out on the screen during class. Bigger work tools open as apps instead. */
export const BOARD_TOOLS = ['timer', 'draw', 'wheel', 'scoreboard', 'seats', 'noise', 'memo', 'dice', 'clock', 'stopwatch', 'sounds', 'race', 'checklist', 'thermometer', 'coin', 'dday', 'bracket', 'roles', 'qr', 'video', 'air', 'ceremony', 'board', 'manipulatives'] as const;
export const SET_LIMIT = 8;

/** Lays tools out side by side so that none covers another, whatever the shape of the screen. */
export function arrange(tools: readonly string[], stageHeight: number, edge = {top: 92, bottom: 118, side: 40, gap: 26}): {boxes: {tool: string; x: number; y: number; w: number; h: number}[]; spare: boolean} {
  const count = tools.length; if (!count) return {boxes: [], spare: true};
  const roomW = STAGE - edge.side * 2, roomH = Math.max(LIMITS.minH, stageHeight - edge.top - edge.bottom);
  let cols = 1, best = Infinity;
  for (let c = 1; c <= Math.min(4, count); c++) {
    const rows = Math.ceil(count / c), ratio = ((roomW - edge.gap * (c - 1)) / c) / ((roomH - edge.gap * (rows - 1)) / rows), miss = ratio > 0 ? Math.abs(Math.log(ratio / 1.2)) : Infinity;
    if (miss < best) {best = miss; cols = c;}
  }
  const rows = Math.ceil(count / cols), w = Math.min(760, (roomW - edge.gap * (cols - 1)) / cols), h = Math.min(620, Math.max(LIMITS.minH, (roomH - edge.gap * (rows - 1)) / rows));
  return {boxes: tools.map((tool, i) => ({tool, x: Math.round(edge.side + (i % cols) * (w + edge.gap)), y: Math.round(edge.top + Math.floor(i / cols) * (h + edge.gap)), w: Math.round(w), h: Math.round(h)})), spare: cols * rows > count};
}
/** What a showcase link asks for: `/teacher/tools?open=timer,draw&name=모둠 활동&scene=canola`. Anything odd is dropped. */
export function readSet(params: {get(name: string): string | null}, allowed: readonly string[]): {name: string; scene: SceneId; tools: string[]} | null {
  const tools = [...new Set((params.get('open') ?? '').split(',').map(value => value.trim()))].filter(tool => allowed.includes(tool)).slice(0, SET_LIMIT);
  if (!tools.length) return null;
  const scene = params.get('scene') as SceneId;
  return {tools, name: (params.get('name') ?? '').trim().slice(0, 12) || '꺼낸 도구', scene: SCENES.includes(scene) ? scene : 'canola'};
}
export const setLink = (set: {name: string; scene: SceneId; tools: readonly string[]}) => `/teacher/tools?${new URLSearchParams({open: set.tools.join(','), name: set.name, scene: set.scene})}`;
/**
 * Opens a set on the teacher's board without touching anything already there: the page of that name gets what it lacks,
 * otherwise a new page appears. With all pages taken, the tools come out on the page in use. Returns what happened.
 */
export function openSet(board: Board, set: {name: string; scene: SceneId; tools: readonly string[]}, stageHeight: number): {board: Board; how: 'new' | 'same' | 'added' | 'full'} {
  const put = (page: Page, tools: readonly string[]): Page => {
    const room = tools.slice(0, Math.max(0, LIMITS.widgets - page.widgets.length)), widgets = [...page.widgets];
    for (const tool of room) {
      const size = widgetSize(tool), h = Math.min(size.h, Math.max(LIMITS.minH, stageHeight - 200));
      widgets.push(place({id: newId(), tool, w: size.w, h, z: topZ(widgets) + 1, ...freeSpot(widgets, size.w, h, stageHeight)}, stageHeight));
    }
    return {...page, widgets};
  };
  const named = board.pages.find(page => page.name === set.name);
  if (named?.widgets.length || board.pages.length >= LIMITS.pages) {
    const page = named ?? board.pages.find(item => item.id === board.active) ?? board.pages[0], missing = set.tools.filter(tool => !page.widgets.some(item => item.tool === tool));
    if (!missing.length) return {board: {...board, active: page.id}, how: 'same'};
    const next = put(page, missing);
    return {board: {...board, active: page.id, pages: board.pages.map(item => item.id === page.id ? next : item)}, how: next.widgets.length === page.widgets.length ? 'full' : 'added'};
  }
  const {boxes, spare} = arrange(set.tools, stageHeight), fresh = named ?? newPage(set.name, set.scene);
  const page: Page = {...fresh, widgets: boxes.map((box, i) => place({id: newId(), ...box, z: i + 1}, stageHeight)), buddies: fresh.buddies.map(buddy => ({...buddy, show: spare}))};
  return {board: {...board, active: page.id, pages: named ? board.pages.map(item => item.id === page.id ? page : item) : [...board.pages, page]}, how: 'new'};
}

const ID = /^[A-Za-z0-9_-]{1,60}$/, OUTFIT = /^[a-z]{1,20}$/;
const num = (value: unknown, fallback: number) => typeof value === 'number' && Number.isFinite(value) ? value : fallback;
const record = (value: unknown): Record<string, unknown> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
/** Everything read back, from the server or this browser, passes here. Unknown tools are dropped; a broken save becomes null. */
export function parseBoard(raw: unknown, toolIds: readonly string[]): Board | null {
  const input = record(raw);
  if (input.v !== 1 || !Array.isArray(input.pages)) return null;
  const seen = new Set<string>(), unique = (value: unknown, prefix: string) => {const id = typeof value === 'string' && ID.test(value) && !seen.has(value) ? value : newId(prefix); seen.add(id); return id;};
  const pages = input.pages.slice(0, LIMITS.pages).map((value, index): Page => {
    const page = record(value), list = Array.isArray(page.buddies) ? page.buddies.map(record) : [];
    return {
      id: unique(page.id, 'p'), name: (typeof page.name === 'string' ? page.name.trim().slice(0, 12) : '') || `보드 ${index + 1}`, scene: SCENES.includes(page.scene as SceneId) ? page.scene as SceneId : 'canola',
      widgets: (Array.isArray(page.widgets) ? page.widgets.map(record) : []).filter(item => toolIds.includes(item.tool as string)).slice(0, LIMITS.widgets).map((item, z) => {
        const size = widgetSize(item.tool as string);
        return place({id: unique(item.id, 'w'), tool: item.tool as string, x: num(item.x, 60), y: num(item.y, 100), w: num(item.w, size.w), h: num(item.h, size.h), z: clamp(Math.round(num(item.z, z + 1)), 0, 100_000)});
      }),
      buddies: buddies('bare', 'bare').map(base => {const saved = list.find(item => item.id === base.id); return saved ? {...base, x: clamp(Math.round(num(saved.x, base.x)), 0, STAGE - 100), y: clamp(Math.round(num(saved.y, base.y)), 0, LIMITS.maxH), outfit: typeof saved.outfit === 'string' && OUTFIT.test(saved.outfit) ? saved.outfit : 'bare', show: saved.show !== false} : base;}),
    };
  });
  if (!pages.length) return null;
  return {v: 1, active: pages.some(page => page.id === input.active) ? input.active as string : pages[0].id, locked: input.locked === true, pages};
}
