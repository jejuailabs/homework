/**
 * 개인정보처리방침·이용약관에 들어가는 운영자 정보. 빈 칸은 화면에 "운영자 확인 후 기재"로 보인다.
 * 값은 운영자가 직접 확인해 넣는다(추측해서 채우지 않는다).
 */
export const OPERATOR = {
  /** 상호(개인정보처리자) */
  name: '',
  /** 대표자 */
  representative: '',
  /** 사업자등록번호 */
  businessNumber: '',
  /** 주소 */
  address: '',
  /** 개인정보 보호책임자 성명·직위 */
  privacyOfficer: '',
  /** 개인정보 문의 이메일 */
  privacyEmail: '',
};

/** 시행일. 공개하는 날로 바꾼다. */
export const POLICY_EFFECTIVE = '2026-12-05';

export const missing = (value: string) => value.trim() || '운영자 확인 후 기재';
