/**
 * 평어생성기(일반형). 교사가 고른 성취기준·수준·키워드만으로 초안을 만든다.
 * 우리 서비스의 기록(누가기록·교무수첩 등)은 쓰지 않는다. 학생 이름은 서버·모델에 가지 않는다.
 */
export type Kind = 'subject' | 'behavior';
export type Level = 'high' | 'mid' | 'low';

export const KIND_LABELS: Record<Kind, string> = {subject: '교과 평어', behavior: '행동특성 및 종합의견'};
export const LEVEL_LABELS: Record<Kind, Record<Level, string>> = {
  subject: {high: '상', mid: '중', low: '하'},
  behavior: {high: '강점', mid: '보통', low: '성장 필요'},
};

/** [코드, 성취기준, 성취수준(B) 설명?] */
export type StandardRow = [string, string] | [string, string, string];
export type StandardsData = {source: string; note: string; bands: {band: string; subjects: {name: string; domains: {name: string; standards: StandardRow[]}[]}[]}[]};
export type TraitCategory = {id: string; label: string; traits: string[]};
export type TraitsData = {source: string; subject: TraitCategory[]; behavior: TraitCategory[]};

export type StudentInput = {
  /** 출석 번호. 모델에는 이 번호만 간다. */
  id: string;
  level: Level;
  /** 활동·특성 키워드 (칩) */
  keywords: string[];
  /** 짧은 관찰 메모 (선택) */
  note: string;
};

export type GenerateRequest = {
  kind: Kind;
  band: string;
  subject: string;
  /** 성취기준 코드. 서버가 자료에서 다시 찾는다. */
  standards: string[];
  students: StudentInput[];
  targetBytes: number;
  candidates: number;
  /** 교사가 덧붙이는 지시 (선택) */
  extra: string;
  /** 이미 쓴 문장. 비슷하게 쓰지 않게 모델에 알려 준다. */
  avoid: string[];
  /** 같은 입력으로 다시 만들 때 바꾸는 값 */
  nonce?: string;
};

export type GenerateResult = {id: string; candidates: string[]};
export type GenerateResponse = {results: GenerateResult[]; missing: string[]};

export type Severity = 'block' | 'warn';
export type Finding = {rule: string; severity: Severity; message: string};
export type Similarity = {with: string; score: number; phrases: string[]};

/** 수행평가 계획 문서에서 읽은 평가 한 건. 교사가 화면에서 고칠 수 있다. */
export type PlanItem = {
  id: string;
  subject: string;
  /** 평가 이름 (예: 설명하는 글 쓰기) */
  title: string;
  /** 관련 성취기준 문장 */
  standard: string;
  /** 평가 방법·학습지 활동 */
  method: string;
  /** 채점 기준 상·중·하 설명 */
  criteria: Record<Level, string>;
};
/** 평가 한 건의 수준별 문장 묶음 */
export type Bank = Partial<Record<Level, string[]>>;
export const BANK_SIZE = 16;
