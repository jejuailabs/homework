/**
 * Runs a Firestore structured query (Query.toStructuredQuery(true): implicit orderBy already added) over candidate
 * documents in wire format, with Firestore semantics: a filter or orderBy on a missing field excludes the document,
 * range filters only match the same value type, cursors compare against the orderBy tuple, then offset, limit, select.
 * Also derives the cheap SQL pre-filter (a superset) so only likely matches leave the database.
 */
import {compareUtf8, compareValues, isNaNValue, typeOrder, valuesEqual, type Value} from './value-order';

export type Fields = Record<string, Value>;
export type Candidate = {name: string; fields: Fields};
type FieldRef = {fieldPath: string};
type Filter = {
  compositeFilter?: {op: string; filters: Filter[]};
  fieldFilter?: {field: FieldRef; op: string; value: Value};
  unaryFilter?: {field: FieldRef; op: string};
};
export type StructuredQuery = {
  from?: {collectionId?: string; allDescendants?: boolean}[];
  where?: Filter;
  orderBy?: {field: FieldRef; direction?: string}[];
  startAt?: {values?: Value[]; before?: boolean};
  endAt?: {values?: Value[]; before?: boolean};
  offset?: number;
  limit?: {value?: number} | number;
  select?: {fields?: FieldRef[]};
};

/** Canonical field path ("a.b", "`odd.key`.c") → segments. */
export function parsePath(path: string): string[] {
  const out: string[] = [];
  let current = '', quoted = false;
  for (let i = 0; i < path.length; i++) {
    const ch = path[i];
    if (quoted) {
      if (ch === '\\' && i + 1 < path.length) current += path[++i];
      else if (ch === '`') quoted = false;
      else current += ch;
    } else if (ch === '`') quoted = true;
    else if (ch === '.') {out.push(current); current = '';}
    else current += ch;
  }
  out.push(current);
  return out;
}

export function fieldValue(doc: Candidate, path: string): Value | undefined {
  if (path === '__name__') return {referenceValue: doc.name};
  let fields: Fields | undefined = doc.fields, value: Value | undefined;
  for (const segment of parsePath(path)) {
    value = fields?.[segment];
    if (value === undefined) return undefined;
    fields = value.mapValue?.fields;
  }
  return value;
}

function matches(doc: Candidate, filter: Filter): boolean {
  if (filter.compositeFilter) {
    const {op, filters} = filter.compositeFilter;
    return op === 'OR' ? filters.some(f => matches(doc, f)) : filters.every(f => matches(doc, f));
  }
  if (filter.unaryFilter) {
    const value = fieldValue(doc, filter.unaryFilter.field.fieldPath);
    switch (filter.unaryFilter.op) {
      case 'IS_NULL': return !!value && 'nullValue' in value;
      case 'IS_NAN': return !!value && isNaNValue(value);
      case 'IS_NOT_NULL': return !!value && !('nullValue' in value);
      case 'IS_NOT_NAN': return !!value && !isNaNValue(value);
      default: throw new Error(`Unsupported unary filter ${filter.unaryFilter.op}`);
    }
  }
  const {field, op, value: target} = filter.fieldFilter!;
  const value = fieldValue(doc, field.fieldPath);
  if (value === undefined) return false;
  const list = target.arrayValue?.values ?? [];
  switch (op) {
    case 'EQUAL': return valuesEqual(value, target);
    case 'NOT_EQUAL': return !('nullValue' in value) && !valuesEqual(value, target);
    case 'LESS_THAN': case 'LESS_THAN_OR_EQUAL': case 'GREATER_THAN': case 'GREATER_THAN_OR_EQUAL': {
      if (typeOrder(value) !== typeOrder(target) || isNaNValue(value)) return false;
      const c = compareValues(value, target);
      return op === 'LESS_THAN' ? c < 0 : op === 'LESS_THAN_OR_EQUAL' ? c <= 0 : op === 'GREATER_THAN' ? c > 0 : c >= 0;
    }
    case 'IN': return list.some(item => valuesEqual(value, item));
    case 'NOT_IN': return !('nullValue' in value) && !list.some(item => valuesEqual(value, item));
    case 'ARRAY_CONTAINS': return (value.arrayValue?.values ?? []).some(item => valuesEqual(item, target));
    case 'ARRAY_CONTAINS_ANY': return (value.arrayValue?.values ?? []).some(item => list.some(want => valuesEqual(item, want)));
    default: throw new Error(`Unsupported filter ${op}`);
  }
}

function cursorCompare(doc: Candidate, orders: {path: string; desc: boolean}[], values: Value[]) {
  for (let i = 0; i < values.length && i < orders.length; i++) {
    const c = compareValues(fieldValue(doc, orders[i].path)!, values[i]);
    if (c) return orders[i].desc ? -c : c;
  }
  return 0;
}

export function runQuery(query: StructuredQuery, candidates: Candidate[]): Candidate[] {
  const orders = (query.orderBy ?? []).map(order => ({path: order.field.fieldPath, desc: order.direction === 'DESCENDING'}));
  let docs = candidates.filter(doc => (!query.where || matches(doc, query.where)) && orders.every(order => fieldValue(doc, order.path) !== undefined));
  docs.sort((a, b) => {
    for (const order of orders) {
      const c = compareValues(fieldValue(a, order.path)!, fieldValue(b, order.path)!);
      if (c) return order.desc ? -c : c;
    }
    return 0;
  });
  if (query.startAt?.values?.length) {
    const {values, before} = query.startAt;
    docs = docs.filter(doc => {const c = cursorCompare(doc, orders, values); return c > 0 || (c === 0 && !!before);});
  }
  if (query.endAt?.values?.length) {
    const {values, before} = query.endAt;
    docs = docs.filter(doc => {const c = cursorCompare(doc, orders, values); return c < 0 || (c === 0 && !before);});
  }
  const offset = query.offset ?? 0, limit = typeof query.limit === 'number' ? query.limit : query.limit?.value;
  docs = docs.slice(offset, limit === undefined || limit === null ? undefined : offset + limit);
  if (query.select) {
    const paths = (query.select.fields ?? []).map(field => field.fieldPath).filter(path => path !== '__name__');
    docs = docs.map(doc => ({name: doc.name, fields: project(doc.fields, paths)}));
  }
  return docs;
}

function project(fields: Fields, paths: string[]): Fields {
  const out: Fields = {};
  for (const path of paths) {
    const segments = parsePath(path);
    let source: Fields | undefined = fields, target = out;
    for (let i = 0; i < segments.length; i++) {
      const value: Value | undefined = source?.[segments[i]];
      if (value === undefined) break;
      if (i === segments.length - 1) {target[segments[i]] = value; break;}
      if (!value.mapValue) break;
      const next: Value = target[segments[i]] ?? {mapValue: {fields: {}}};
      target[segments[i]] = next;
      target = next.mapValue!.fields!; source = value.mapValue.fields;
    }
  }
  return out;
}

/**
 * SQL pre-filter from the top-level AND filters: equality / array-contains on scalars become jsonb containment
 * (GIN index), document-id equality/IN become id lists, and timestamp/number/string ranges become typed comparisons.
 * Every condition is a superset of the real filter; runQuery re-checks everything.
 */
export type Prefilter = {contains: unknown[]; ids: string[] | null; ranges: {path: string[]; kind: 'ts' | 'number' | 'string'; op: '>=' | '<='; value: string | number}[]};

const scalar = (value: Value): {ok: true; json: unknown} | {ok: false} => {
  if ('stringValue' in value) return {ok: true, json: value.stringValue};
  if ('booleanValue' in value) return {ok: true, json: value.booleanValue};
  if ('nullValue' in value) return {ok: true, json: null};
  if ('integerValue' in value) {const n = Number(value.integerValue); return Number.isSafeInteger(n) ? {ok: true, json: n} : {ok: false};}
  if ('doubleValue' in value) {const n = Number(value.doubleValue); return Number.isFinite(n) ? {ok: true, json: n} : {ok: false};}
  return {ok: false};
};
const nest = (segments: string[], leaf: unknown): unknown => segments.reduceRight<unknown>((acc, key) => ({[key]: acc}), leaf);
const idOf = (ref: string) => ref.slice(ref.lastIndexOf('/') + 1);

export function prefilter(query: StructuredQuery): Prefilter {
  const out: Prefilter = {contains: [], ids: null, ranges: []};
  const top = query.where?.compositeFilter?.op === 'AND' ? query.where.compositeFilter.filters : query.where ? [query.where] : [];
  for (const filter of top) {
    const f = filter.fieldFilter;
    if (!f) continue;
    if (f.field.fieldPath === '__name__') {
      const refs = f.op === 'EQUAL' ? [f.value] : f.op === 'IN' ? f.value.arrayValue?.values ?? [] : [];
      if (refs.length && refs.every(ref => 'referenceValue' in ref)) {
        const ids = refs.map(ref => idOf(ref.referenceValue!));
        out.ids = out.ids ? out.ids.filter(id => ids.includes(id)) : ids;
      }
      continue;
    }
    const segments = parsePath(f.field.fieldPath);
    if (f.op === 'EQUAL' || f.op === 'ARRAY_CONTAINS') {
      const leaf = scalar(f.value);
      if (leaf.ok) out.contains.push(nest(segments, f.op === 'EQUAL' ? leaf.json : [leaf.json]));
      continue;
    }
    const range = f.op === 'GREATER_THAN' || f.op === 'GREATER_THAN_OR_EQUAL' ? '>=' : f.op === 'LESS_THAN' || f.op === 'LESS_THAN_OR_EQUAL' ? '<=' : null;
    if (!range) continue;
    if ('timestampValue' in f.value) {
      const {seconds = 0} = f.value.timestampValue ?? {};
      // Stored ISO strings have millisecond precision; widen by one second so the pre-filter stays a superset.
      const edge = new Date((Number(seconds) + (range === '>=' ? -1 : 1)) * 1000).toISOString();
      out.ranges.push({path: segments, kind: 'ts', op: range, value: edge});
    } else if ('stringValue' in f.value) out.ranges.push({path: segments, kind: 'string', op: range, value: f.value.stringValue!});
    else {
      const leaf = scalar(f.value);
      if (leaf.ok && typeof leaf.json === 'number') out.ranges.push({path: segments, kind: 'number', op: range, value: leaf.json});
    }
  }
  return out;
}

export const sortNames = (names: string[]) => names.sort(compareUtf8);
