import 'server-only';
import {db} from '@/lib/server/admin';
import {academicRange, holidayDays, needsRefresh, neisDays, schoolDays, SchoolError, type HolidayRow, type NeisRow, type SchoolRef} from './school';
import type {DayNote} from './engine';

/**
 * 학교 학사일정 받기(공개 자료). 학교 하나·학년도 하나를 `schoolCalendars/{교육청}_{학교}_{학년도}`에 한 번 받아 두고
 * 모든 선생님이 같이 쓴다. 매일 다시 받지 않는다(needsRefresh: 처음, 3월·8월 학기 초, 선생님의 [다시 받기]).
 * 키: NEIS_API_KEY(open.neis.go.kr), KASI_API_KEY(data.go.kr 특일 정보). 공휴일 키가 없으면 나이스 공휴일만 쓴다.
 */
const NEIS = 'https://open.neis.go.kr/hub';
const KASI = 'https://apis.data.go.kr/B090041/openapi/service/SpcdeInfoService/getRestDeInfo';
const calendarRef = (school: SchoolRef, year: number) => db().doc(`schoolCalendars/${school.atpt}_${school.code}_${year}`);
const neisKey = () => process.env.NEIS_API_KEY?.trim() || '';
/** 공공데이터포털은 키를 "인코딩"·"디코딩" 두 모양으로 준다. 어느 쪽을 넣어도 URLSearchParams가 한 번만 인코딩하게 푼다. */
const kasiKey = () => {const key = process.env.KASI_API_KEY?.trim() || ''; try {return /%[0-9A-F]{2}/i.test(key) ? decodeURIComponent(key) : key;} catch {return key;}};

async function getJson(url: string) {
  const response = await fetch(url, {signal: AbortSignal.timeout(8000), cache: 'no-store'});
  if (!response.ok) throw new SchoolError('학사일정을 받아 오지 못했어요. 잠시 뒤 다시 시도해 주세요.', 502);
  return response.json() as Promise<unknown>;
}
/** 나이스 응답의 행. 자료가 없으면(INFO-200) 빈 목록. */
function neisRows(data: unknown, service: string): Record<string, string>[] {
  const block = (data as Record<string, unknown>)?.[service];
  if (!Array.isArray(block)) {
    const code = ((data as {RESULT?: {CODE?: string}})?.RESULT?.CODE) ?? '';
    if (code === 'INFO-200') return [];
    throw new SchoolError('나이스 학사일정을 읽지 못했어요.', 502);
  }
  return (block[1] as {row?: Record<string, string>[]})?.row ?? [];
}

export const schoolLookupReady = () => !!neisKey();

/** 학교 이름으로 찾기(초·중·고). 최대 20곳. */
export async function findSchools(query: string): Promise<SchoolRef[]> {
  const name = query.trim().slice(0, 30);
  if (name.length < 2) throw new SchoolError('학교 이름을 두 글자 이상 넣어 주세요.');
  if (!neisKey()) throw new SchoolError('학교 찾기가 아직 준비되지 않았어요(나이스 키 필요).', 503);
  const params = new URLSearchParams({KEY: neisKey(), Type: 'json', pIndex: '1', pSize: '20', SCHUL_NM: name});
  return neisRows(await getJson(`${NEIS}/schoolInfo?${params}`), 'schoolInfo').map(row => ({
    atpt: row.ATPT_OFCDC_SC_CODE, code: row.SD_SCHUL_CODE, name: row.SCHUL_NM, kind: row.SCHUL_KND_SC_NM, address: String(row.ORG_RDNMA ?? '').slice(0, 60),
  })).filter(school => school.atpt && school.code && school.name);
}

async function fetchNeis(school: SchoolRef, year: number): Promise<NeisRow[]> {
  const {from, to} = academicRange(year), rows: NeisRow[] = [];
  for (let page = 1; page <= 5; page++) {
    const params = new URLSearchParams({KEY: neisKey(), Type: 'json', pIndex: String(page), pSize: '500', ATPT_OFCDC_SC_CODE: school.atpt, SD_SCHUL_CODE: school.code, AA_FROM_YMD: from, AA_TO_YMD: to});
    const batch = neisRows(await getJson(`${NEIS}/SchoolSchedule?${params}`), 'SchoolSchedule');
    rows.push(...batch.map(row => ({
      AA_YMD: row.AA_YMD, EVENT_NM: row.EVENT_NM, SBTR_DD_SC_NM: row.SBTR_DD_SC_NM, ONE_GRADE_EVENT_YN: row.ONE_GRADE_EVENT_YN, TW_GRADE_EVENT_YN: row.TW_GRADE_EVENT_YN,
      THREE_GRADE_EVENT_YN: row.THREE_GRADE_EVENT_YN, FR_GRADE_EVENT_YN: row.FR_GRADE_EVENT_YN, FIV_GRADE_EVENT_YN: row.FIV_GRADE_EVENT_YN, SIX_GRADE_EVENT_YN: row.SIX_GRADE_EVENT_YN,
    })));
    if (batch.length < 500) break;
  }
  return rows;
}

/** 공휴일 1년치(3월~다음 해 2월). 키가 없거나 실패하면 null: 나이스 공휴일로 대신한다. */
async function fetchHolidays(year: number): Promise<HolidayRow[] | null> {
  if (!kasiKey()) return null;
  try {
    const rows: HolidayRow[] = [];
    for (const [solYear, months] of [[year, [3, 4, 5, 6, 7, 8, 9, 10, 11, 12]], [year + 1, [1, 2]]] as const) {
      for (const month of months) {
        const params = new URLSearchParams({serviceKey: kasiKey(), solYear: String(solYear), solMonth: String(month).padStart(2, '0'), _type: 'json', numOfRows: '50'});
        const data = await getJson(`${KASI}?${params}`) as {response?: {body?: {items?: {item?: HolidayRow | HolidayRow[]} | ''}}};
        const item = (data.response?.body?.items || {}) as {item?: HolidayRow | HolidayRow[]};
        rows.push(...(Array.isArray(item.item) ? item.item : item.item ? [item.item] : []));
      }
    }
    return rows;
  } catch {return null;}
}

type Stored = {school: SchoolRef; year: number; neis: NeisRow[]; holidays: HolidayRow[] | null; fetchedAt: string};

/** 학교 학사일정(이 학년 기준). 받아 둔 것이 있으면 그대로, 받을 때가 됐을 때만 다시 받는다. */
export async function schoolCalendar(school: SchoolRef, year: number, grade: number, force = false): Promise<{days: DayNote[]; fetchedAt: string; holidaysFrom: 'kasi' | 'neis'; refreshed: boolean}> {
  const ref = calendarRef(school, year), snap = await ref.get();
  let value = snap.exists ? snap.data() as Stored : null, refreshed = false;
  if (needsRefresh(value?.fetchedAt, new Date(), force)) {
    if (!neisKey()) {
      if (!value) throw new SchoolError('학사일정 받기가 아직 준비되지 않았어요(나이스 키 필요).', 503);
    } else {
      const [neis, holidays] = await Promise.all([fetchNeis(school, year), fetchHolidays(year)]);
      value = {school, year, neis, holidays: holidays ?? value?.holidays ?? null, fetchedAt: new Date().toISOString()};
      await ref.set(value);
      refreshed = true;
    }
  }
  const neis = neisDays(value!.neis, grade), holidays = value!.holidays ? holidayDays(value!.holidays) : [];
  return {days: schoolDays(neis, holidays), fetchedAt: value!.fetchedAt, holidaysFrom: value!.holidays ? 'kasi' : 'neis', refreshed};
}
