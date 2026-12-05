/**
 * Firestore's value ordering on wire-format values (google.firestore.v1.Value), so Supabase answers sort and filter
 * exactly like Firestore: null < boolean < number < timestamp < string < bytes < reference < geopoint < array < map.
 * Strings compare by UTF-8 bytes, numbers across int/double by value (NaN first), references segment by segment.
 */
export type Value = {
  nullValue?: unknown; booleanValue?: boolean; integerValue?: string | number; doubleValue?: number;
  timestampValue?: {seconds?: string | number; nanos?: number}; stringValue?: string; bytesValue?: Uint8Array | string;
  referenceValue?: string; geoPointValue?: {latitude?: number; longitude?: number};
  arrayValue?: {values?: Value[]}; mapValue?: {fields?: Record<string, Value>};
  valueType?: string;
};

export function typeOrder(value: Value): number {
  if ('nullValue' in value) return 0;
  if ('booleanValue' in value) return 1;
  if ('integerValue' in value || 'doubleValue' in value) return 2;
  if ('timestampValue' in value) return 3;
  if ('stringValue' in value) return 4;
  if ('bytesValue' in value) return 5;
  if ('referenceValue' in value) return 6;
  if ('geoPointValue' in value) return 7;
  if ('arrayValue' in value) return 8;
  if ('mapValue' in value) return 9;
  throw new Error(`Unsupported value type: ${Object.keys(value).join(',')}`);
}

const sign = (n: number) => n < 0 ? -1 : n > 0 ? 1 : 0;
const num = (value: Value) => 'integerValue' in value ? Number(value.integerValue) : Number(value.doubleValue);
const bytes = (value: Uint8Array | string | undefined) => typeof value === 'string' ? Buffer.from(value, 'base64') : Buffer.from(value ?? []);
export const compareUtf8 = (a: string, b: string) => sign(Buffer.compare(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8')));

function compareNumbers(a: Value, b: Value) {
  const x = num(a), y = num(b);
  if (Number.isNaN(x)) return Number.isNaN(y) ? 0 : -1;
  if (Number.isNaN(y)) return 1;
  // Large integers compare exactly.
  if ('integerValue' in a && 'integerValue' in b) {const p = BigInt(a.integerValue!), q = BigInt(b.integerValue!); return p < q ? -1 : p > q ? 1 : 0;}
  return sign(x - y) || 0;
}
function compareReferences(a: string, b: string) {
  const left = a.split('/'), right = b.split('/');
  for (let i = 0; i < Math.min(left.length, right.length); i++) {const c = compareUtf8(left[i], right[i]); if (c) return c;}
  return sign(left.length - right.length);
}

export function compareValues(a: Value, b: Value): number {
  const ta = typeOrder(a), tb = typeOrder(b);
  if (ta !== tb) return sign(ta - tb);
  switch (ta) {
    case 0: return 0;
    case 1: return sign(Number(a.booleanValue) - Number(b.booleanValue));
    case 2: return compareNumbers(a, b);
    case 3: {
      const x = a.timestampValue ?? {}, y = b.timestampValue ?? {};
      return sign(Number(x.seconds ?? 0) - Number(y.seconds ?? 0)) || sign((x.nanos ?? 0) - (y.nanos ?? 0));
    }
    case 4: return compareUtf8(a.stringValue!, b.stringValue!);
    case 5: return sign(Buffer.compare(bytes(a.bytesValue), bytes(b.bytesValue)));
    case 6: return compareReferences(a.referenceValue!, b.referenceValue!);
    case 7: {
      const x = a.geoPointValue ?? {}, y = b.geoPointValue ?? {};
      return sign((x.latitude ?? 0) - (y.latitude ?? 0)) || sign((x.longitude ?? 0) - (y.longitude ?? 0));
    }
    case 8: {
      const x = a.arrayValue?.values ?? [], y = b.arrayValue?.values ?? [];
      for (let i = 0; i < Math.min(x.length, y.length); i++) {const c = compareValues(x[i], y[i]); if (c) return c;}
      return sign(x.length - y.length);
    }
    default: {
      const x = a.mapValue?.fields ?? {}, y = b.mapValue?.fields ?? {};
      const kx = Object.keys(x).sort(compareUtf8), ky = Object.keys(y).sort(compareUtf8);
      for (let i = 0; i < Math.min(kx.length, ky.length); i++) {
        const c = compareUtf8(kx[i], ky[i]) || compareValues(x[kx[i]], y[ky[i]]);
        if (c) return c;
      }
      return sign(kx.length - ky.length);
    }
  }
}

/** Equality as Firestore filters see it (1 == 1.0; NaN never equals). */
export const valuesEqual = (a: Value, b: Value) => !(typeOrder(a) === 2 && (Number.isNaN(num(a)) || Number.isNaN(num(b)))) && compareValues(a, b) === 0;
export const isNaNValue = (value: Value) => 'doubleValue' in value && Number.isNaN(Number(value.doubleValue));
