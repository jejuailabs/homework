/** How Berry names a repetition; the workspace fills in what is left out from the day the event starts on. */
export const REPEAT_SCHEMA = {
  type: 'object', description: '반복. 매주 화·목 {unit:"week",days:[2,4]}, 격주 {unit:"week",every:2}, 매달 25일 {unit:"month",day:25}, 매달 둘째 화요일 {unit:"month",nth:2,weekday:2}, 매년 {unit:"year"}. 요일은 0=일~6=토, nth -1은 마지막, day 31은 마지막 날, until은 끝나는 날(없으면 계속). 반복을 없애려면 {unit:"none"}',
  properties: {unit: {type: 'string', enum: ['week', 'month', 'year', 'none']}, every: {type: 'integer', minimum: 1, maximum: 12}, days: {type: 'array', items: {type: 'integer', minimum: 0, maximum: 6}}, day: {type: 'integer', minimum: 1, maximum: 31}, nth: {type: 'integer', enum: [1, 2, 3, 4, -1]}, weekday: {type: 'integer', minimum: 0, maximum: 6}, until: {type: 'string', description: 'YYYY-MM-DD'}},
  required: ['unit'], additionalProperties: false,
};
