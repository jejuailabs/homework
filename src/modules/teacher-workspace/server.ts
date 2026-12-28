import 'server-only';
import {applyDays, bellsInput, bellsOrDefault, daySlots, mergeDay, schoolDay} from './timetable-view';
import {randomBytes} from 'node:crypto';
import {NextResponse} from 'next/server';
import {FieldValue, Timestamp} from 'firebase-admin/firestore';
import {auth, bucket, db} from '@/lib/server/admin';
import {assertOrigin, getContext} from '@/lib/server/auth';
import {ApiError} from '@/lib/server/policy';
import {stableReadUrl} from '@/lib/server/signed-urls';
import {assertTeacherStorage} from '@/lib/server/teacher-storage';
import {cancelUploadTransfer, createUploadTransfer} from '@/lib/server/upload-transfer';
import {FILE_CACHE_CONTROL} from '@/lib/storage-cache';
import {NotebookError} from '@/modules/teacher-notebook/policy';
import {exportRows, type DayStudent} from '@/modules/class-day/policy';
import {allDays} from '@/modules/class-day/store';
import {logWorkspaceEvent} from './event-log';
import {MAX_REPEAT_DAYS, MAX_SKIPS, NO_END, REPEAT_SCOPES, moveRule, nextOccurrence, occurrenceId, occurrences, occursOn, repeatInput, repeatText, shiftTimes, splitOccurrence, type RepeatScope} from './repeat';
import {addDays, daysBetween} from './shared';
import {
  DEFAULT_RETENTION_DAYS, MAX_FOLDERS, MAX_LESSON_ENTRIES, WorkspaceError, assertFolderPlacement, calendarInput, calendarWindow, dayPatchInput, eventDates, folderInput,
  importPreview, isoDate, itemInput, itemMatches, ledger, lessonEntries, mergeLessonEntries, overlaps, parseLessonLine, parseTimetableText, rangeInput,
  safeFileName, safeId, seoulDate, sortEvents, sourcePending, timetableSlots, toCsv, weekDates, weekKey, withRepeat, workspaceAllowed, workspaceFileInput,
  type CalendarInput, type ItemInput, type LessonEntryInput,
} from './policy';
import {openItemBody, sealItemBody} from './vault';
import {
  CALENDAR_KINDS, CALENDAR_KIND_LABELS, FOLDER_KINDS, ITEM_TYPE_LABELS,
  type CalendarEvent, type CalendarKind, type FolderKind, type LessonDay, type LessonEntry, type RepeatRule, type Timetable, type TimetableDay, type TimetableSlot, type WorkFolder, type WorkItem, type WorkItemSummary, type WorkspaceSource,
} from './types';

type Input = Record<string, unknown>;
const PATH_ID = /^[A-Za-z0-9_-]{1,40}$/, FOREVER = 253402300799000, ZIP_MAX_BYTES = 1.5 * 1024 ** 3;
const json = (value: unknown, status = 200, headers: Record<string, string> = {}) => NextResponse.json(value, {status, headers: {'Cache-Control': 'private, no-store', ...headers}});
const now = () => new Date().toISOString();
const space = (uid: string) => db().doc(`teacherWorkspaces/${uid}`);
const calendar = (uid: string) => space(uid).collection('calendar');
const timetables = (uid: string) => space(uid).collection('timetable');
const timetableDays = (uid: string) => space(uid).collection('timetableDays');
const lessons = (uid: string) => space(uid).collection('lessons');
const folders = (uid: string) => space(uid).collection('folders');
const items = (uid: string) => space(uid).collection('items');
const files = () => db().collection('workspaceFiles');
const shortId = () => randomBytes(9).toString('base64url');
const pathId = (value: string | undefined, label: string) => {
  if (!value || !PATH_ID.test(value)) throw new WorkspaceError(`${label}을(를) 찾을 수 없어요.`, 404, 'NOT_FOUND');
  return value;
};
const notFound = (label: string) => new WorkspaceError(`${label}을(를) 찾을 수 없어요.`, 404, 'NOT_FOUND');

async function input(request: Request, maxBytes = 40_000): Promise<Input> {
  const raw = await request.text();
  if (Buffer.byteLength(raw) > maxBytes) throw new WorkspaceError('입력 내용이 너무 커요.', 413);
  try {const data = JSON.parse(raw); if (data && typeof data === 'object' && !Array.isArray(data)) return data;} catch {}
  throw new WorkspaceError('입력 내용을 확인해 주세요.');
}
export const workspaceDisabled = () => process.env.TEACHER_WORKSPACE_DISABLED === 'true';
/** The one gate for the workspace menu and everything under it (notebook, student records). */
export const workspaceOpenFor = (ctx: {uid: string; email?: string | null; role: string; viewedBy?: string}) =>
  workspaceAllowed(ctx, {killSwitch: process.env.TEACHER_WORKSPACE_DISABLED, mode: process.env.TEACHER_WORKSPACE_MODE, allow: process.env.TEACHER_WORKSPACE_ALLOW});
const emails = new Map<string, {at: number; email: string | null}>();
/**
 * The same gate for callers that only know the uid (Berry chat, the Berry panel's app sign-in): the allow list may hold
 * an email, so the account's email is looked up (cached 10 minutes). Without this, Berry would open the notebook and the
 * curriculum to every teacher once their own switches are set to "all".
 */
export async function workspaceOpenForUid(uid: string, role: string) {
  if (workspaceOpenFor({uid, role})) return true;
  if (role === 'student' || process.env.TEACHER_WORKSPACE_DISABLED === 'true') return false;
  let cached = emails.get(uid);
  if (!cached || Date.now() - cached.at > 600_000) {
    const email = await auth().getUser(uid).then(user => user.email ?? null).catch(() => null);
    cached = {at: Date.now(), email};
    emails.set(uid, cached);
  }
  return !!cached.email && workspaceOpenFor({uid, role, email: cached.email});
}
async function teacher(request: Request) {
  const ctx = await getContext(request);
  if (!workspaceOpenFor(ctx)) throw new WorkspaceError('업무 공간을 사용할 수 없어요.', 403, 'WORKSPACE_DISABLED');
  return ctx;
}
const created = new Set<string>();
/** The space document holds the storage ledger and retention; it is created on the first write. */
async function touch(uid: string) {
  if (created.has(uid)) return;
  await space(uid).create({createdAt: now(), storageBytes: 0, reservedBytes: 0, retentionDays: DEFAULT_RETENTION_DAYS}).catch(error => {if ((error as {code?: number}).code !== 6) throw error;});
  created.add(uid);
}
/** For modules that keep their own records under the workspace (교실 하루). */
export const prepareWorkspace = touch;
async function audit(uid: string, action: string, details: Input = {}) {
  await space(uid).collection('audit').add({action, details, at: now()});
}
/** Ownership is checked on every call: a class or student id from the client is never trusted. */
export async function assertOwnClass(uid: string, classId: string | null | undefined) {
  if (!classId) return;
  const doc = await db().doc(`classes/${classId}`).get();
  if (!doc.exists || doc.data()?.ownerUid !== uid) throw new WorkspaceError('우리 반만 연결할 수 있어요.', 403, 'FORBIDDEN');
}
async function assertOwnStudents(uid: string, refs: {classId: string; studentId: string}[]) {
  if (!refs.length) return;
  for (const classId of new Set(refs.map(ref => ref.classId))) await assertOwnClass(uid, classId);
  const students = await db().getAll(...refs.map(ref => db().doc(`classes/${ref.classId}/students/${ref.studentId}`)));
  if (students.some(doc => !doc.exists)) throw new WorkspaceError('명단에 없는 학생이 있어요. 다시 선택해 주세요.');
}

// ---- Calendar ----
function publicEvent(doc: FirebaseFirestore.DocumentSnapshot): CalendarEvent {
  const data = doc.data()!, allDay = !!data.allDay;
  return {id: doc.id, title: String(data.title ?? ''), start: data.start, end: data.end, allDay, kind: CALENDAR_KINDS.includes(data.kind) ? data.kind : 'school', classId: data.classId ?? null, source: data.source ?? 'form', pending: !!data.pending, ...eventDates(data.start, data.end, allDay), ...(data.repeat ? {repeat: data.repeat, firstDate: seoulDate(data.start)} : {})};
}
const seriesOf = (data: FirebaseFirestore.DocumentData) => ({repeat: data.repeat as RepeatRule, startDate: seoulDate(data.start), skip: (data.skip ?? []) as string[]});
/** One day of a repeating event, as an event of its own. */
function occurrence(event: CalendarEvent, date: string): CalendarEvent {
  const times = shiftTimes(event, daysBetween(event.startDate, date));
  return {...event, ...times, id: occurrenceId(event.id, date), ...eventDates(times.start, times.end, event.allDay)};
}
/** A single event, or the named day of a repeating one. Shared with Berry, which gets its ids from listCalendar. */
export async function getCalendarEvent(uid: string, value: string): Promise<CalendarEvent> {
  const {id, date} = splitOccurrence(value), doc = await calendar(uid).doc(pathId(id, '일정')).get();
  if (!doc.exists || (date && !(doc.data()!.repeat && occursOn(seriesOf(doc.data()!), date)))) throw notFound('일정');
  return date ? occurrence(publicEvent(doc), date) : publicEvent(doc);
}
/** Assignment due dates in the window, shown as read-only deadlines. Hidden assignments stay out. */
async function assignmentDeadlines(uid: string, fromMs: number, toMs: number): Promise<CalendarEvent[]> {
  const snap = await db().collection('assignments').where('ownerUid', '==', uid).select('title', 'classId', 'dueAt', 'visibility').get();
  return snap.docs.flatMap(doc => {
    const data = doc.data(), due = typeof data.dueAt === 'string' ? Date.parse(data.dueAt) : NaN;
    if (data.visibility === 'hidden' || !Number.isFinite(due) || due < fromMs || due >= toMs) return [];
    const at = new Date(due).toISOString(), date = seoulDate(due);
    return [{id: `assignment:${doc.id}`, title: String(data.title ?? ''), start: at, end: at, allDay: false, kind: 'deadline' as const, classId: data.classId ?? null, source: 'activity' as const, pending: false, startDate: date, endDate: date, readOnly: true, assignmentId: doc.id}];
  });
}
export async function listCalendar(uid: string, from: unknown, to: unknown, options: {deadlines?: boolean; maxDays?: number} = {}) {
  const range = rangeInput(from, to, options.maxDays ?? 120), window = calendarWindow(range.from, range.to);
  const [snap, repeating] = await Promise.all([
    calendar(uid).where('start', '>=', window.queryStart).where('start', '<', window.queryEnd).limit(3000).get(),
    // Every series still running at the start of the window; one that began long ago is not in the query above.
    calendar(uid).where('repeatUntil', '>=', addDays(range.from, -MAX_REPEAT_DAYS)).limit(500).get(),
  ]);
  const spread = repeating.docs.flatMap(doc => {const event = publicEvent(doc); return occurrences(seriesOf(doc.data()), addDays(range.from, -MAX_REPEAT_DAYS), range.to).map(date => occurrence(event, date));});
  const events = [...snap.docs.filter(doc => !doc.data().repeat).map(publicEvent), ...spread].filter(event => overlaps(event.start, event.end, window.fromMs, window.toMs));
  const deadlines = options.deadlines === false ? [] : await assignmentDeadlines(uid, window.fromMs, window.toMs);
  return {...range, events: sortEvents([...events, ...deadlines])};
}
export async function createCalendarEvent(uid: string, value: CalendarInput, source: WorkspaceSource) {
  await assertOwnClass(uid, value.classId);
  await touch(uid);
  const ref = calendar(uid).doc(), at = now(), batch = db().batch();
  batch.create(ref, {...value, source, pending: sourcePending(source), sensitivity: 'normal', createdAt: at, updatedAt: at});
  logWorkspaceEvent(uid, 'calendar.created', {collection: 'calendar', id: ref.id}, {writer: batch});
  await batch.commit();
  return publicEvent(await ref.get());
}
async function updateCalendarEvent(uid: string, eventId: string, data: Input) {
  const {id, date} = splitOccurrence(eventId), ref = calendar(uid).doc(pathId(id, '일정')), scope = scopeInput(data.scope, date);
  // A screen or Berry that does not know about the class or the rule leaves them as they are; null clears them.
  const plain = calendarInput({...data, repeat: null}), newDate = seoulDate(plain.start);
  if ('classId' in data) await assertOwnClass(uid, plain.classId);
  const changedId = await db().runTransaction(async tx => {
    const doc = await tx.get(ref), stored = doc.data(), at = now();
    if (!stored || (date && !(stored.repeat && occursOn(seriesOf(stored), date)))) throw notFound('일정');
    const value = {...plain, classId: 'classId' in data ? plain.classId : stored.classId ?? null}, log = () => logWorkspaceEvent(uid, 'calendar.updated', {collection: 'calendar', id}, {writer: tx});
    const single = {repeat: FieldValue.delete(), repeatUntil: FieldValue.delete(), skip: FieldValue.delete()};
    const startNew = (event: CalendarInput) => {const made = calendar(uid).doc(); tx.create(made, {...event, source: stored.source ?? 'form', pending: false, sensitivity: stored.sensitivity ?? 'normal', createdAt: at, updatedAt: at}); return made.id;};
    if (!stored.repeat) {tx.update(ref, {...single, ...withRepeat(value, repeatInput(data.repeat, newDate)), updatedAt: at}); log(); return id;}
    const series = seriesOf(stored), day = date ?? series.startDate, moved = daysBetween(day, newDate);
    if (scope === 'this') {
      const left = {...series, skip: addSkip(series.skip, day)};
      if (nextOccurrence(left, series.startDate)) tx.update(ref, {skip: left.skip, updatedAt: at}); else tx.delete(ref);
      log();
      return startNew(value);
    }
    const rule = 'repeat' in data ? repeatInput(data.repeat, newDate) : moveRule(series.repeat, day, newDate), skip = series.skip.map(item => addDays(item, moved));
    if (scope === 'after' && day !== series.startDate) {
      const until = addDays(day, -1);
      tx.update(ref, {repeat: {...series.repeat, until}, repeatUntil: until, updatedAt: at}); log();
      return startNew({...withRepeat(value, rule), ...(rule ? {skip: skip.filter(item => item > newDate)} : {})});
    }
    // The whole series: it still begins when it did, moved by as many days as this one was.
    const next = rule ? withRepeat({...value, ...shiftTimes(value, daysBetween(day, series.startDate))}, rule) : value;
    tx.update(ref, {...single, ...next, ...(rule ? {skip} : {}), updatedAt: at}); log();
    return id;
  });
  return {event: publicEvent(await calendar(uid).doc(changedId).get())};
}
function scopeInput(value: unknown, date: string | null): RepeatScope {
  if (!date) return 'all';
  if (value === undefined || value === null) return 'this';
  if (!REPEAT_SCOPES.includes(value as RepeatScope)) throw new WorkspaceError('바꿀 범위를 확인해 주세요.');
  return value as RepeatScope;
}
function addSkip(skip: string[], date: string) {
  if (skip.length >= MAX_SKIPS) throw new WorkspaceError('따로 바꾼 날이 너무 많아요. 이 날부터 모두 바꾸기로 새로 시작해 주세요.');
  return [...skip, date].sort();
}
async function removeCalendarEvent(uid: string, eventId: string, scopeValue: unknown) {
  const {id, date} = splitOccurrence(eventId), ref = calendar(uid).doc(pathId(id, '일정')), scope = scopeInput(scopeValue ?? undefined, date);
  await db().runTransaction(async tx => {
    const stored = (await tx.get(ref)).data();
    if (!stored || (date && !(stored.repeat && occursOn(seriesOf(stored), date)))) throw notFound('일정');
    const series = date && scope !== 'all' ? seriesOf(stored) : null;
    if (series) {
      const left = scope === 'this' ? {...series, skip: addSkip(series.skip, date!)} : {...series, repeat: {...series.repeat, until: addDays(date!, -1)}};
      // Nothing left to show: the event goes away instead of staying behind unseen.
      if (nextOccurrence(left, series.startDate)) tx.update(ref, {repeat: left.repeat, repeatUntil: left.repeat.until ?? NO_END, skip: left.skip, updatedAt: now()}); else tx.delete(ref);
    } else tx.delete(ref);
    logWorkspaceEvent(uid, 'calendar.deleted', {collection: 'calendar', id}, {writer: tx});
  });
  return {ok: true};
}
/** Clears the "Berry suggestion" mark once the teacher accepts a chat-made record. */
async function confirm(uid: string, ref: FirebaseFirestore.DocumentReference, label: string, type: 'calendar.confirmed' | 'item.confirmed', collection: string) {
  const doc = await ref.get();
  if (!doc.exists) throw notFound(label);
  const batch = db().batch();
  batch.update(ref, {pending: false, confirmedAt: now()});
  logWorkspaceEvent(uid, type, {collection, id: ref.id}, {writer: batch, sensitive: doc.data()?.sensitivity === 'sensitive'});
  await batch.commit();
  return {ok: true};
}
/** Step one returns the parsed preview and its hash; step two repeats the request with `confirm: <hash>` and saves exactly that content. */
async function importCalendar(uid: string, data: Input) {
  const kind = data.kind === undefined ? 'school' : data.kind;
  if (!CALENDAR_KINDS.includes(kind as CalendarKind)) throw new WorkspaceError('일정 종류를 확인해 주세요.');
  const preview = importPreview(data.format, data.text, kind as CalendarKind);
  if (data.confirm !== preview.hash) return {preview: true, hash: preview.hash, count: preview.events.length, events: preview.events.map(({importId, ...event}) => ({id: importId, ...event, ...eventDates(event.start, event.end, event.allDay)})), errors: preview.errors, warnings: preview.warnings};
  if (!preview.events.length) throw new WorkspaceError('가져올 일정이 없어요.');
  await touch(uid);
  const refs = preview.events.map(event => calendar(uid).doc(event.importId)), existing = new Map((await db().getAll(...refs)).map(doc => [doc.id, doc.data()]));
  const at = now();
  for (let start = 0; start < preview.events.length; start += 400) {
    const batch = db().batch(), chunk = preview.events.slice(start, start + 400);
    for (const {importId, ...event} of chunk) batch.set(calendar(uid).doc(importId), {...event, ...(event.repeat ? {skip: [...new Set([...event.skip ?? [], ...existing.get(importId)?.skip ?? []])].sort().slice(0, MAX_SKIPS)} : {}), source: 'import', pending: false, sensitivity: 'normal', createdAt: existing.get(importId)?.createdAt ?? at, updatedAt: at});
    logWorkspaceEvent(uid, 'calendar.imported', {collection: 'calendar', id: chunk[0].importId}, {writer: batch, count: chunk.length});
    await batch.commit();
  }
  const updated = preview.events.filter(event => existing.get(event.importId)).length;
  return {imported: preview.events.length, created: preview.events.length - updated, updated, errors: preview.errors, warnings: preview.warnings};
}

// ---- Timetable ----
type WeekTable = {regular: TimetableSlot[]; source: WorkspaceSource | null; inheritedFrom: string | null; updatedAt: string | null};
async function weekTable(uid: string, key: string): Promise<WeekTable> {
  const doc = await timetables(uid).doc(key).get();
  if (doc.exists) {const data = doc.data()!; return {regular: data.slots ?? [], source: data.source ?? 'form', inheritedFrom: null, updatedAt: data.updatedAt ?? null};}
  // Most weeks repeat: fall back to the latest earlier week.
  const previous = (await timetables(uid).where('weekKey', '<', key).orderBy('weekKey', 'desc').limit(1).get()).docs[0];
  return {regular: previous?.data().slots ?? [], source: previous ? previous.data().source ?? 'form' : null, inheritedFrom: previous?.id ?? null, updatedAt: null};
}
/** The week as taught. One-day changes live in their own collection by date, so they never reach the weekly table or a later week. */
export async function getTimetable(uid: string, value: unknown): Promise<Timetable> {
  const key = weekKey(value), [table, changed] = await Promise.all([weekTable(uid, key), timetableDays(uid).where('weekKey', '==', key).get()]);
  const days: TimetableDay[] = changed.docs.map(doc => ({date: doc.id, cells: doc.data().cells ?? []})).sort((a, b) => a.date.localeCompare(b.date));
  return {weekKey: key, ...table, slots: applyDays(table.regular, days), days};
}
/** The Monday-to-Friday date a one-day change is for. It must sit in the week named in the path. */
function changedDate(key: string, value: unknown) {
  const date = isoDate(value);
  if (!weekDates(key).includes(date)) throw new WorkspaceError('날짜와 주차가 맞지 않아요.');
  if (!schoolDay(date)) throw new WorkspaceError('월요일부터 금요일까지 바꿀 수 있어요.');
  return date;
}
async function saveTimetableDay(uid: string, week: unknown, dateValue: unknown, data: Input) {
  const key = weekKey(week), date = changedDate(key, dateValue), patch = dayPatchInput(data);
  for (const classId of new Set(patch.cells.flatMap(cell => cell.classId ? [cell.classId] : []))) await assertOwnClass(uid, classId);
  const regular = daySlots((await weekTable(uid, key)).regular, schoolDay(date)), ref = timetableDays(uid).doc(date);
  await touch(uid);
  await db().runTransaction(async tx => {
    const cells = mergeDay((await tx.get(ref)).data()?.cells ?? [], patch, regular);
    if (cells.length) tx.set(ref, {date, weekKey: key, cells, updatedAt: now()}); else tx.delete(ref);
    logWorkspaceEvent(uid, 'timetable.saved', {collection: 'timetableDays', id: date}, {writer: tx});
  });
  return getTimetable(uid, key);
}
async function clearTimetableDay(uid: string, week: unknown, dateValue: unknown) {
  const key = weekKey(week), date = changedDate(key, dateValue), batch = db().batch();
  batch.delete(timetableDays(uid).doc(date));
  logWorkspaceEvent(uid, 'timetable.saved', {collection: 'timetableDays', id: date}, {writer: batch});
  await batch.commit();
  return getTimetable(uid, key);
}
async function saveTimetable(uid: string, value: unknown, data: Input) {
  const key = weekKey(value), slots = typeof data.text === 'string' ? parseTimetableText(data.text) : timetableSlots(data.slots);
  if (data.preview === true) return {weekKey: key, slots};
  for (const classId of new Set(slots.flatMap(slot => slot.classId ? [slot.classId] : []))) await assertOwnClass(uid, classId);
  await touch(uid);
  const batch = db().batch();
  batch.set(timetables(uid).doc(key), {weekKey: key, slots, source: 'form', updatedAt: now()});
  logWorkspaceEvent(uid, 'timetable.saved', {collection: 'timetable', id: key}, {writer: batch});
  await batch.commit();
  return getTimetable(uid, key);
}

/** Period times for the timetable screen (지금·다음 교시). One set per teacher; the defaults apply until saved. */
async function getBells(uid: string) {const saved = (await space(uid).get()).data()?.bells; return {bells: bellsOrDefault(saved), custom: Array.isArray(saved)};}
async function saveBells(uid: string, data: Input) {
  const bells = bellsInput(data.bells);
  await touch(uid);
  await space(uid).set({bells}, {merge: true});
  return {bells, custom: true};
}

// ---- Lesson log ----
const lessonDay = (doc: FirebaseFirestore.DocumentSnapshot): LessonDay => ({date: doc.id, entries: (doc.data()?.entries ?? []) as LessonEntry[], updatedAt: doc.data()?.updatedAt ?? ''});
export async function listLessons(uid: string, from: unknown, to: unknown) {
  const range = rangeInput(from, to);
  const snap = await lessons(uid).where('date', '>=', range.from).where('date', '<=', range.to).limit(500).get();
  return {...range, days: snap.docs.map(lessonDay).sort((a, b) => b.date.localeCompare(a.date))};
}
async function saveLessons(uid: string, value: unknown, data: Input) {
  const date = isoDate(value);
  await touch(uid);
  const ref = lessons(uid).doc(date);
  await db().runTransaction(async tx => {
    const previous = ((await tx.get(ref)).data()?.entries ?? []) as LessonEntry[];
    // One line typed into the log is appended; a full list replaces the day.
    const next: LessonEntryInput[] = typeof data.line === 'string' ? [...previous, parseLessonLine(data.line)] : lessonEntries(data.entries);
    if (next.length > MAX_LESSON_ENTRIES) throw new WorkspaceError(`하루 일지는 ${MAX_LESSON_ENTRIES}줄까지 쓸 수 있어요.`);
    const entries = mergeLessonEntries(previous, next, shortId);
    if (entries.length) tx.set(ref, {date, entries, source: 'form', updatedAt: now()});
    else tx.delete(ref);
    logWorkspaceEvent(uid, 'lesson.saved', {collection: 'lessons', id: date}, {writer: tx});
  });
  return lessonDay(await ref.get());
}
/**
 * One lesson's note from 교실 하루. Only that line moves, and only if it still reads as it did on the teacher's screen;
 * otherwise the stored note comes back as `conflict`. Clearing the note of a line without a unit removes the line.
 */
export async function saveLessonNote(uid: string, dateValue: unknown, data: Input): Promise<{entries: LessonEntry[]} | {conflict: string}> {
  const date = isoDate(dateValue), {id, ...value} = lessonEntries([data])[0], before = typeof data.before === 'string' ? data.before.trim() : '';
  await touch(uid);
  const ref = lessons(uid).doc(date);
  return db().runTransaction(async tx => {
    const entries = ((await tx.get(ref)).data()?.entries ?? []) as LessonEntry[];
    const old = id ? entries.find(entry => entry.id === id) : value.period ? entries.find(entry => entry.period === value.period) : undefined;
    if ((old?.note ?? '') !== before && (old?.note ?? '') !== value.note) return {conflict: old?.note ?? ''};
    let next = entries;
    if (old) next = value.note || old.unit ? entries.map(entry => entry === old ? {...entry, note: value.note} : entry) : entries.filter(entry => entry !== old);
    else if (value.note) next = [...entries, {...value, id: shortId(), source: 'form' as const, pending: false}].sort((a, b) => (a.period ?? 99) - (b.period ?? 99));
    if (next === entries) return {entries};
    if (next.length > MAX_LESSON_ENTRIES) throw new WorkspaceError(`하루 일지는 ${MAX_LESSON_ENTRIES}줄까지 쓸 수 있어요.`);
    if (next.length) tx.set(ref, {date, entries: next, source: 'form', updatedAt: now()}); else tx.delete(ref);
    logWorkspaceEvent(uid, 'lesson.saved', {collection: 'lessons', id: date}, {writer: tx});
    return {entries: next};
  });
}
export async function appendLessonEntry(uid: string, date: string, entry: LessonEntryInput, source: WorkspaceSource) {
  await touch(uid);
  const ref = lessons(uid).doc(date), id = shortId();
  await db().runTransaction(async tx => {
    const previous = ((await tx.get(ref)).data()?.entries ?? []) as LessonEntry[];
    if (previous.length >= MAX_LESSON_ENTRIES) throw new WorkspaceError(`하루 일지는 ${MAX_LESSON_ENTRIES}줄까지 쓸 수 있어요.`);
    const {id: _ignored, ...value} = entry;
    tx.set(ref, {date, entries: [...previous, {...value, id, source, pending: sourcePending(source)}], source, updatedAt: now()});
    logWorkspaceEvent(uid, 'lesson.saved', {collection: 'lessons', id: date}, {writer: tx});
  });
  return {date, entryId: id};
}
async function confirmLessons(uid: string, value: unknown) {
  const date = isoDate(value), ref = lessons(uid).doc(date);
  await db().runTransaction(async tx => {
    const doc = await tx.get(ref);
    if (!doc.exists) throw notFound('수업 일지');
    tx.update(ref, {entries: ((doc.data()!.entries ?? []) as LessonEntry[]).map(entry => ({...entry, pending: false})), updatedAt: now()});
    logWorkspaceEvent(uid, 'lesson.confirmed', {collection: 'lessons', id: date}, {writer: tx});
  });
  return lessonDay(await ref.get());
}

// ---- Folders ----
const publicFolder = (doc: FirebaseFirestore.QueryDocumentSnapshot | FirebaseFirestore.DocumentSnapshot): WorkFolder => {
  const data = doc.data()!;
  return {id: doc.id, name: String(data.name ?? ''), kind: FOLDER_KINDS.includes(data.kind) ? data.kind : 'etc', parentId: data.parentId ?? null, createdAt: data.createdAt ?? ''};
};
export async function listFolders(uid: string) {
  const [folderSnap, itemSnap] = await Promise.all([folders(uid).limit(MAX_FOLDERS).get(), items(uid).select('folderId').get()]);
  const counts: Record<string, number> = {};
  for (const doc of itemSnap.docs) {const id = String(doc.data().folderId ?? ''); counts[id] = (counts[id] ?? 0) + 1;}
  return {folders: folderSnap.docs.map(publicFolder).sort((a, b) => a.name.localeCompare(b.name, 'ko')), counts};
}
async function createFolder(uid: string, data: Input) {
  const value = folderInput(data), existing = (await folders(uid).limit(MAX_FOLDERS + 1).get()).docs.map(publicFolder);
  if (existing.length >= MAX_FOLDERS) throw new WorkspaceError(`폴더는 ${MAX_FOLDERS}개까지 만들 수 있어요.`);
  assertFolderPlacement(existing, null, value.parentId);
  await touch(uid);
  const ref = folders(uid).doc(), at = now(), batch = db().batch();
  batch.create(ref, {...value, createdAt: at, updatedAt: at});
  logWorkspaceEvent(uid, 'folder.created', {collection: 'folders', id: ref.id}, {writer: batch});
  await batch.commit();
  return {folder: publicFolder(await ref.get())};
}
async function updateFolder(uid: string, folderId: string, data: Input) {
  const ref = folders(uid).doc(folderId), doc = await ref.get();
  if (!doc.exists) throw notFound('폴더');
  const current = publicFolder(doc), value = folderInput({name: data.name ?? current.name, kind: data.kind ?? current.kind, parentId: data.parentId === undefined ? current.parentId : data.parentId});
  assertFolderPlacement((await folders(uid).limit(MAX_FOLDERS).get()).docs.map(publicFolder), folderId, value.parentId);
  const batch = db().batch();
  batch.update(ref, {...value, updatedAt: now()});
  logWorkspaceEvent(uid, 'folder.updated', {collection: 'folders', id: folderId}, {writer: batch});
  await batch.commit();
  return {folder: publicFolder(await ref.get())};
}
async function deleteFolder(uid: string, folderId: string) {
  const ref = folders(uid).doc(folderId);
  if (!(await ref.get()).exists) throw notFound('폴더');
  const [children, contents] = await Promise.all([folders(uid).where('parentId', '==', folderId).limit(1).get(), items(uid).where('folderId', '==', folderId).limit(1).get()]);
  if (!children.empty || !contents.empty) throw new WorkspaceError('폴더 안의 항목과 하위 폴더를 먼저 옮기거나 지워 주세요.', 409, 'FOLDER_NOT_EMPTY');
  const batch = db().batch();
  batch.delete(ref);
  logWorkspaceEvent(uid, 'folder.deleted', {collection: 'folders', id: folderId}, {writer: batch});
  await batch.commit();
  return {ok: true};
}

// ---- Items ----
const SUMMARY_FIELDS = ['folderId', 'type', 'title', 'dueAt', 'tags', 'classId', 'sensitivity', 'source', 'pending', 'file', 'updatedAt'] as const;
function itemSummary(doc: FirebaseFirestore.DocumentSnapshot): WorkItemSummary {
  const data = doc.data()!;
  return {id: doc.id, folderId: String(data.folderId ?? ''), type: data.type ?? 'note', title: String(data.title ?? ''), dueAt: data.dueAt ?? null, tags: data.tags ?? [], classId: data.classId ?? null, sensitivity: data.sensitivity === 'sensitive' ? 'sensitive' : 'normal', source: data.source ?? 'form', pending: !!data.pending, hasFile: !!data.file, updatedAt: data.updatedAt ?? ''};
}
function publicItem(uid: string, doc: FirebaseFirestore.DocumentSnapshot): WorkItem {
  const data = doc.data()!;
  return {...itemSummary(doc), body: data.body ? openItemBody(data.body, uid, doc.id) ?? '(이 내용을 열지 못했어요.)' : '', url: data.url ?? null, checklist: data.checklist ?? [], students: data.students ?? [], file: data.file ?? null, createdAt: data.createdAt ?? ''};
}
export async function listItems(uid: string, filter: {folderId?: string | null; q?: string; dueBefore?: string | null; folderKind?: FolderKind | null; limit?: number}) {
  const base = filter.folderId ? items(uid).where('folderId', '==', filter.folderId) : items(uid);
  const [snap, folderList] = await Promise.all([base.select(...SUMMARY_FIELDS).limit(5000).get(), filter.folderKind ? folders(uid).limit(MAX_FOLDERS).get() : null]);
  const folderKinds = new Map(folderList?.docs.map(doc => [doc.id, publicFolder(doc).kind]) ?? []);
  const list = snap.docs.map(itemSummary).filter(item => itemMatches(item, {q: filter.q, dueBefore: filter.dueBefore, folderKind: filter.folderKind, folderKinds}));
  return list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, filter.limit ?? 500);
}
export async function getItem(uid: string, itemId: string) {
  const doc = await items(uid).doc(itemId).get();
  if (!doc.exists) throw notFound('항목');
  return publicItem(uid, doc);
}
async function assertItemRefs(uid: string, value: ItemInput) {
  if (!(await folders(uid).doc(value.folderId).get()).exists) throw notFound('폴더');
  await assertOwnClass(uid, value.classId);
  await assertOwnStudents(uid, value.students);
}
const storedItem = (uid: string, itemId: string, value: ItemInput) => ({
  folderId: value.folderId, type: value.type, title: value.title, body: value.body ? sealItemBody(value.body, uid, itemId) : null, bodyLength: value.body.length,
  url: value.url, checklist: value.checklist, dueAt: value.dueAt, tags: value.tags, classId: value.classId, students: value.students, sensitivity: value.sensitivity, updatedAt: now(),
});
export async function createWorkItem(uid: string, value: ItemInput, source: WorkspaceSource) {
  await assertItemRefs(uid, value);
  await touch(uid);
  const ref = items(uid).doc(), batch = db().batch();
  batch.create(ref, {...storedItem(uid, ref.id, value), source, pending: sourcePending(source), file: null, filePath: null, createdAt: now()});
  logWorkspaceEvent(uid, 'item.created', {collection: 'items', id: ref.id}, {writer: batch, sensitive: value.sensitivity === 'sensitive'});
  await batch.commit();
  return publicItem(uid, await ref.get());
}
async function updateWorkItem(uid: string, itemId: string, data: Input) {
  const value = itemInput(data), ref = items(uid).doc(itemId);
  if (!(await ref.get()).exists) throw notFound('항목');
  await assertItemRefs(uid, value);
  const batch = db().batch();
  batch.update(ref, storedItem(uid, itemId, value));
  logWorkspaceEvent(uid, 'item.updated', {collection: 'items', id: itemId}, {writer: batch, sensitive: value.sensitivity === 'sensitive'});
  await batch.commit();
  return {item: publicItem(uid, await ref.get())};
}
async function deleteWorkItem(uid: string, itemId: string) {
  const ref = items(uid).doc(itemId), doc = await ref.get();
  if (!doc.exists) throw notFound('항목');
  const fileId = doc.data()!.file?.fileId as string | undefined;
  const batch = db().batch();
  batch.delete(ref);
  logWorkspaceEvent(uid, 'item.deleted', {collection: 'items', id: itemId}, {writer: batch, sensitive: doc.data()!.sensitivity === 'sensitive'});
  await batch.commit();
  if (fileId) await removeStoredFile(uid, fileId);
  return {ok: true};
}

// ---- Item files: reserve → upload straight to Storage → finalize. Pending reservations expire after an hour. ----
type StoredFile = {ownerUid: string; itemId: string; path: string; fileName: string; contentType: string; size: number; status: string; uploadUrl?: string; expiresAt: Timestamp; createdAt: string};
const fileRef = (fileId: string) => files().doc(fileId);
async function deleteObject(path: string) {
  const file = bucket().file(path);
  try {const [metadata] = await file.getMetadata(); await file.delete({ifGenerationMatch: metadata.generation});}
  catch (error) {if ((error as {code?: number}).code !== 404) throw error;}
}
/** Cancels an unfinished upload and returns its reserved bytes. Finished files are left alone. */
async function removeStaged(uid: string, fileId: string, expiredOnly = false) {
  const ref = fileRef(fileId);
  const value = await db().runTransaction(async tx => {
    const doc = await tx.get(ref), data = doc.data() as StoredFile | undefined;
    if (!data) return null;
    if (data.ownerUid !== uid) throw notFound('파일');
    if (data.status !== 'pending' || (expiredOnly && data.expiresAt.toMillis() > Date.now())) return null;
    tx.update(ref, {status: 'cleanup'});
    return data;
  });
  if (!value) return;
  await cancelUploadTransfer(value.uploadUrl);
  await deleteObject(value.path);
  await db().runTransaction(async tx => {
    const [doc, ledgerDoc] = await Promise.all([tx.get(ref), tx.get(space(uid))]);
    if (!doc.exists) return;
    const current = ledger(ledgerDoc.data());
    tx.set(space(uid), {reservedBytes: Math.max(0, current.reservedBytes - value.size)}, {merge: true});
    tx.delete(ref);
  });
}
/** Deletes a finished file and gives its bytes back to the teacher's allowance. */
async function removeStoredFile(uid: string, fileId: string) {
  const ref = fileRef(fileId), doc = await ref.get(), data = doc.data() as StoredFile | undefined;
  if (!data || data.ownerUid !== uid) return;
  await ref.update({status: 'cleanup'});
  await deleteObject(data.path);
  await db().runTransaction(async tx => {
    const current = ledger((await tx.get(space(uid))).data());
    tx.set(space(uid), {storageBytes: Math.max(0, current.storageBytes - data.size)}, {merge: true});
    tx.delete(ref);
  });
}
async function cleanupExpired(uid: string) {
  const candidates = await files().where('ownerUid', '==', uid).where('expiresAt', '<=', Timestamp.now()).limit(20).get();
  for (const doc of candidates.docs) await removeStaged(uid, doc.id, true);
}
export async function cleanupExpiredWorkspaceFiles() {
  const candidates = await files().where('expiresAt', '<=', Timestamp.now()).limit(100).get();
  let cleaned = 0;
  for (const doc of candidates.docs) {
    try {await removeStaged(String(doc.data().ownerUid), doc.id, true); cleaned++;} catch {console.error('Workspace file cleanup deferred');}
  }
  return {cleaned, hasMore: candidates.size === 100};
}
async function reserveFile(uid: string, itemId: string, data: Input, origin: string) {
  if (!(await items(uid).doc(itemId).get()).exists) throw notFound('항목');
  const value = workspaceFileInput(data);
  await cleanupExpired(uid);
  await touch(uid);
  await assertTeacherStorage(uid, value.size);
  const ref = files().doc(), path = `workspace/${uid}/${itemId}/${ref.id}`;
  await db().runTransaction(async tx => {
    const current = ledger((await tx.get(space(uid))).data());
    tx.set(space(uid), {reservedBytes: current.reservedBytes + value.size}, {merge: true});
    tx.create(ref, {ownerUid: uid, itemId, path, ...value, status: 'pending', createdAt: now(), expiresAt: Timestamp.fromMillis(Date.now() + 3_600_000)});
  });
  try {
    const transfer = await createUploadTransfer(path, value.contentType, value.size, origin);
    await ref.update({uploadUrl: transfer.uploadUrl});
    return {fileId: ref.id, ...transfer};
  } catch (error) {await removeStaged(uid, ref.id); throw error;}
}
async function finalizeFile(uid: string, itemId: string, fileId: string) {
  const ref = fileRef(fileId), data = (await ref.get()).data() as StoredFile | undefined;
  if (!data || data.ownerUid !== uid || data.itemId !== itemId) throw notFound('파일');
  if (data.status === 'ready') return {item: await getItem(uid, itemId)};
  if (data.status !== 'pending' || data.expiresAt.toMillis() <= Date.now()) throw new WorkspaceError('파일을 다시 올려 주세요.', 409, 'FILE_EXPIRED');
  const object = bucket().file(data.path);
  const [metadata] = await object.getMetadata().catch(() => {throw new WorkspaceError('아직 전송 중이에요.', 409, 'UPLOAD_INCOMPLETE');});
  if (Number(metadata.size) !== data.size || metadata.contentType !== data.contentType) throw new WorkspaceError('파일 정보가 달라요.', 400, 'UPLOAD_MISMATCH');
  await object.setMetadata({cacheControl: FILE_CACHE_CONTROL, metadata: {firebaseStorageDownloadTokens: null}});
  const itemRef = items(uid).doc(itemId);
  const previous = await db().runTransaction(async tx => {
    const [fresh, item, ledgerDoc] = await Promise.all([tx.get(ref), tx.get(itemRef), tx.get(space(uid))]);
    if (fresh.data()?.status !== 'pending') throw new WorkspaceError('파일 상태가 바뀌었어요. 다시 올려 주세요.', 409);
    if (!item.exists) throw notFound('항목');
    const current = ledger(ledgerDoc.data());
    tx.set(space(uid), {reservedBytes: Math.max(0, current.reservedBytes - data.size), storageBytes: current.storageBytes + data.size}, {merge: true});
    tx.update(ref, {status: 'ready', expiresAt: Timestamp.fromMillis(FOREVER), uploadUrl: null});
    tx.update(itemRef, {file: {fileId, fileName: data.fileName, contentType: data.contentType, size: data.size}, filePath: data.path, updatedAt: now()});
    logWorkspaceEvent(uid, 'item.file', {collection: 'items', id: itemId}, {writer: tx, sensitive: item.data()!.sensitivity === 'sensitive'});
    return item.data()!.file?.fileId as string | undefined;
  });
  // A replaced file is removed after the new one is in place.
  if (previous && previous !== fileId) await removeStoredFile(uid, previous);
  return {item: await getItem(uid, itemId)};
}
async function fileLink(uid: string, itemId: string) {
  const item = (await items(uid).doc(itemId).get()).data();
  if (!item?.file || !item.filePath) throw notFound('파일');
  const name = encodeURIComponent(safeFileName(String(item.file.fileName)));
  return {url: await stableReadUrl(item.filePath, {responseDisposition: `attachment; filename*=UTF-8''${name}`}), fileName: item.file.fileName};
}

// ---- Export: CSV per table, or a manifest the browser turns into a ZIP (files are fetched straight from Storage) ----
async function exportTables(uid: string, includeSensitive: boolean) {
  const [eventSnap, lessonSnap, folderList, itemSnap] = await Promise.all([calendar(uid).orderBy('start').limit(5000).get(), lessons(uid).orderBy('date').limit(3000).get(), listFolders(uid), items(uid).limit(5000).get()]);
  const folderNames = new Map(folderList.folders.map(folder => [folder.id, folder.name]));
  const calendarCsv = toCsv([['제목', '시작', '끝', '하루 종일', '종류', '반복', '출처', '베리 제안'], ...eventSnap.docs.map(publicEvent).map(event => [event.title, event.allDay ? event.startDate : event.start, event.allDay ? event.endDate : event.end, event.allDay ? '예' : '', CALENDAR_KIND_LABELS[event.kind], event.repeat ? repeatText(event.repeat, event.startDate) : '', event.source, event.pending ? '예' : ''])]);
  const lessonCsv = toCsv([['날짜', '교시', '과목', '단원', '메모', '베리 제안'], ...lessonSnap.docs.flatMap(doc => lessonDay(doc).entries.map(entry => [doc.id, entry.period ? String(entry.period) : '', entry.subject, entry.unit ?? '', entry.note, entry.pending ? '예' : '']))]);
  // Excluded sensitive bodies are never decrypted.
  const kept = itemSnap.docs.filter(doc => includeSensitive || doc.data().sensitivity !== 'sensitive').map(doc => publicItem(uid, doc));
  const itemCsv = toCsv([['폴더', '종류', '제목', '기한', '태그', '민감', '내용', '링크', '체크리스트', '파일'], ...kept.map(item => [folderNames.get(item.folderId) ?? '', ITEM_TYPE_LABELS[item.type], item.title, item.dueAt ?? '', item.tags.join(', '), item.sensitivity === 'sensitive' ? '예' : '', item.body, item.url ?? '', item.checklist.map(row => `${row.done ? '[x]' : '[ ]'} ${row.text}`).join('\n'), item.file?.fileName ?? ''])]);
  return {calendarCsv, lessonCsv, itemCsv, kept, folderNames};
}
/** 교실 하루 as a table. Reasons, notes and memos can be about health or family, so they follow the 민감 항목 choice. */
async function exportClassDays(uid: string, includeSensitive: boolean) {
  const kept = await allDays(uid), classIds = [...new Set(kept.map(day => day.classId))];
  const classes = new Map(await Promise.all(classIds.map(async classId => {
    const [cls, roster] = await Promise.all([db().doc(`classes/${classId}`).get(), db().collection(`classes/${classId}/students`).select('number', 'name').get()]);
    const students = new Map<string, DayStudent>(cls.data()?.ownerUid === uid ? roster.docs.map(doc => [doc.id, {id: doc.id, number: Number(doc.data().number) || 0, name: String(doc.data().name ?? '')}]) : []);
    return [classId, {name: cls.data()?.ownerUid === uid ? String(cls.data()!.name ?? '') : '', students}] as const;
  })));
  return toCsv(exportRows(kept.map(day => ({...day, className: classes.get(day.classId)!.name, students: classes.get(day.classId)!.students})), includeSensitive));
}
async function exportWorkspace(uid: string, params: URLSearchParams) {
  const format = params.get('format'), includeSensitive = params.get('includeSensitive') === '1';
  if (format !== 'csv' && format !== 'zip') throw new WorkspaceError('내보내기 형식을 확인해 주세요.');
  const [tables, dayCsv] = await Promise.all([exportTables(uid, includeSensitive), exportClassDays(uid, includeSensitive)]), stamp = seoulDate(Date.now());
  await audit(uid, 'workspace.export', {format, includeSensitive, items: tables.kept.length});
  await logWorkspaceEvent(uid, 'workspace.exported', {collection: 'teacherWorkspaces', id: uid});
  if (format === 'csv') {
    const type = params.get('type') ?? 'items', csv = type === 'calendar' ? tables.calendarCsv : type === 'lessons' ? tables.lessonCsv : type === 'items' ? tables.itemCsv : type === 'days' ? dayCsv : null;
    if (csv === null) throw new WorkspaceError('내보낼 표를 확인해 주세요.');
    const name = {calendar: '일정', lessons: '수업일지', items: '업무항목', days: '교실하루'}[type as 'calendar' | 'lessons' | 'items' | 'days'];
    return new NextResponse(csv, {headers: {'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(`${name}-${stamp}.csv`)}`, 'Cache-Control': 'private, no-store'}});
  }
  const withFiles = tables.kept.filter(item => item.file);
  const total = withFiles.reduce((sum, item) => sum + (item.file?.size ?? 0), 0);
  if (total > ZIP_MAX_BYTES) throw new WorkspaceError('파일이 1.5GB를 넘어요. 폴더별로 나눠 내려받아 주세요.', 413, 'EXPORT_TOO_LARGE');
  const paths = new Map((await db().getAll(...withFiles.map(item => fileRef(item.file!.fileId)))).map(doc => [doc.id, doc.data()?.path as string | undefined]));
  const attachments = await Promise.all(withFiles.flatMap(item => {
    const path = paths.get(item.file!.fileId);
    return path ? [stableReadUrl(path).then(url => ({name: `파일/${safeFileName(tables.folderNames.get(item.folderId) ?? '폴더')}/${safeFileName(item.title)}-${safeFileName(item.file!.fileName)}`, url, size: item.file!.size}))] : [];
  }));
  return json({zipName: `업무공간-${stamp}.zip`, tables: {'일정.csv': tables.calendarCsv, '수업일지.csv': tables.lessonCsv, '교실하루.csv': dayCsv, '업무항목.csv': tables.itemCsv}, attachments});
}

export async function handleWorkspace(request: Request, segments: string[]) {
  try {
    const method = request.method, [head, id, action, sub] = segments;
    if (method !== 'GET') assertOrigin(request);
    if (head === 'status' && segments.length === 1 && method === 'GET') {
      const ctx = await getContext(request);
      return json({available: workspaceOpenFor(ctx)});
    }
    const {uid} = await teacher(request), params = new URL(request.url).searchParams;
    if (head === 'calendar') {
      if (segments.length === 1 && method === 'GET') return json(await listCalendar(uid, params.get('from'), params.get('to')));
      if (segments.length === 1 && method === 'POST') return json({event: await createCalendarEvent(uid, calendarInput(await input(request)), 'form')}, 201);
      if (segments.length === 2 && id === 'import' && method === 'POST') return json(await importCalendar(uid, await input(request, 2_500_000)));
      if (segments.length === 2 && method === 'POST') return json(await updateCalendarEvent(uid, id, await input(request)));
      if (segments.length === 2 && method === 'DELETE') return json(await removeCalendarEvent(uid, id, params.get('scope')));
      const eventId = pathId(splitOccurrence(id).id, '일정');
      if (segments.length === 3 && action === 'confirm' && method === 'POST') return json(await confirm(uid, calendar(uid).doc(eventId), '일정', 'calendar.confirmed', 'calendar'));
    }
    if (head === 'bells' && segments.length === 1) {
      if (method === 'GET') return json(await getBells(uid));
      if (method === 'POST') return json(await saveBells(uid, await input(request)));
    }
    if (head === 'timetable' && segments.length === 2) {
      if (method === 'GET') return json(await getTimetable(uid, id));
      if (method === 'POST') return json(await saveTimetable(uid, id, await input(request)));
    }
    if (head === 'timetable' && segments.length === 4 && action === 'days') {
      if (method === 'POST') return json(await saveTimetableDay(uid, id, sub, await input(request)));
      if (method === 'DELETE') return json(await clearTimetableDay(uid, id, sub));
    }
    if (head === 'lessons') {
      if (segments.length === 1 && method === 'GET') return json(await listLessons(uid, params.get('from'), params.get('to')));
      if (segments.length === 2 && method === 'POST') return json(await saveLessons(uid, id, await input(request)));
      if (segments.length === 3 && action === 'confirm' && method === 'POST') return json(await confirmLessons(uid, id));
    }
    if (head === 'folders') {
      if (segments.length === 1 && method === 'GET') return json(await listFolders(uid));
      if (segments.length === 1 && method === 'POST') return json(await createFolder(uid, await input(request)), 201);
      const folderId = pathId(id, '폴더');
      if (segments.length === 2 && method === 'POST') return json(await updateFolder(uid, folderId, await input(request)));
      if (segments.length === 2 && method === 'DELETE') return json(await deleteFolder(uid, folderId));
    }
    if (head === 'items') {
      if (segments.length === 1 && method === 'GET') {
        const folderId = params.get('folderId') ? safeId(params.get('folderId'), '폴더') : null, dueBefore = params.get('dueBefore') ? isoDate(params.get('dueBefore'), '기한') : null;
        const kind = params.get('folderKind');
        if (kind && !FOLDER_KINDS.includes(kind as FolderKind)) throw new WorkspaceError('폴더 종류를 확인해 주세요.');
        return json({items: await listItems(uid, {folderId, q: (params.get('q') ?? '').slice(0, 100), dueBefore, folderKind: kind as FolderKind | null})});
      }
      if (segments.length === 1 && method === 'POST') return json({item: await createWorkItem(uid, itemInput(await input(request)), 'form')}, 201);
      const itemId = pathId(id, '항목');
      if (segments.length === 2 && method === 'GET') return json({item: await getItem(uid, itemId)});
      if (segments.length === 2 && method === 'POST') return json(await updateWorkItem(uid, itemId, await input(request)));
      if (segments.length === 2 && method === 'DELETE') return json(await deleteWorkItem(uid, itemId));
      if (segments.length === 3 && action === 'confirm' && method === 'POST') return json(await confirm(uid, items(uid).doc(itemId), '항목', 'item.confirmed', 'items'));
      if (action === 'file') {
        if (segments.length === 3 && method === 'GET') return json(await fileLink(uid, itemId));
        if (segments.length === 3 && method === 'POST') return json(await reserveFile(uid, itemId, await input(request), new URL(request.url).origin), 201);
        const fileId = pathId(sub, '파일');
        if (segments.length === 4 && method === 'POST') return json(await finalizeFile(uid, itemId, fileId));
        if (segments.length === 4 && method === 'DELETE') {await removeStaged(uid, fileId); return json({ok: true});}
      }
    }
    if (head === 'export' && segments.length === 1 && method === 'GET') return await exportWorkspace(uid, params);
    return json({error: '찾을 수 없어요.', code: 'NOT_FOUND'}, 404);
  } catch (error) {
    if (error instanceof ApiError || error instanceof WorkspaceError || error instanceof NotebookError) return json({error: error.message, code: error.code}, error.status);
    console.error('Teacher workspace failed', (error as {code?: string}).code || 'INTERNAL');
    return json({error: '처리하지 못했어요. 잠시 후 다시 시도해 주세요.', code: 'INTERNAL_ERROR'}, 500);
  }
}
