import assert from 'node:assert/strict';
import {cleanFilter, cleanReport, deviceLabel, extensionOf, isCancelCode, kstDayStart, normalizeCode} from './policy';

// A full upload report keeps every known field.
assert.deepEqual(cleanReport({flow: 'upload', stage: 'transfer', code: 'UPLOAD_HTTP_403', httpStatus: 403, store: 'r2-fallback', fallback: 'failed', assignmentId: 'abc_DEF-1',
  contentType: 'IMAGE/HEIC', extension: 'HEIC', size: 3_000_000, compress: 'unsupported', fileCount: 3, displayMode: 'standalone', role: 'student', message: '  image\n · 고쳐 내기 '}),
{flow: 'upload', stage: 'transfer', code: 'UPLOAD_HTTP_403', httpStatus: 403, store: 'r2-fallback', fallback: 'failed', assignmentId: 'abc_DEF-1',
  contentType: 'image/heic', extension: 'heic', size: 3_000_000, compress: 'unsupported', fileCount: 3, displayMode: 'standalone', role: 'student', message: 'image · 고쳐 내기'});

// Unknown or unsafe values are dropped, not stored.
assert.deepEqual(cleanReport({flow: 'upload', stage: 'reserve', code: 'PLAN_STORAGE_FULL', store: 'dropbox', assignmentId: '../x', contentType: 'image', size: -1, role: 'admin', studentId: 'forged', classId: 'forged'}),
  {flow: 'upload', stage: 'reserve', code: 'PLAN_STORAGE_FULL'});
// Login steps only for login, upload steps only for upload.
assert.equal(cleanReport({flow: 'login', stage: 'transfer', code: 'X'}), null);
assert.equal(cleanReport({flow: 'upload', stage: 'code', code: 'X'}), null);
assert.ok(cleanReport({flow: 'login', stage: 'code', code: 'invalid-code', httpStatus: 401}));
// Homework check screen: only its own steps.
assert.deepEqual(cleanReport({flow: 'teacher', stage: 'detail', code: 'INTERNAL_ERROR', httpStatus: 500, assignmentId: 'E747VSTVYYkfjKt8ijP9', role: 'teacher', message: 'class=dOonPQ9FBzI09J1NjBHi'}),
  {flow: 'teacher', stage: 'detail', code: 'INTERNAL_ERROR', httpStatus: 500, assignmentId: 'E747VSTVYYkfjKt8ijP9', role: 'teacher', message: 'class=dOonPQ9FBzI09J1NjBHi'});
assert.ok(cleanReport({flow: 'teacher', stage: 'list', code: 'Failed_to_fetch'}));
assert.equal(cleanReport({flow: 'teacher', stage: 'transfer', code: 'X'}), null);
assert.equal(cleanReport({flow: 'upload', stage: 'detail', code: 'X'}), null);
assert.equal(cleanReport({flow: 'login', stage: 'classes', code: 'X'}), null);
assert.equal(cleanReport({flow: 'login', stage: 'code', code: 'has space'}), null);
assert.equal(cleanReport(null), null);
assert.equal(cleanReport({flow: 'upload', stage: 'submit'}), null);
// Long messages are cut to one short line.
assert.equal(cleanReport({flow: 'upload', stage: 'submit', code: 'X', message: 'a'.repeat(1000)})!.message!.length, 300);

// Browser sentences become codes; empty becomes UNKNOWN.
assert.equal(normalizeCode('Failed to fetch'), 'Failed_to_fetch');
assert.equal(normalizeCode('auth/network-request-failed'), 'auth/network-request-failed');
assert.equal(normalizeCode('  '), 'UNKNOWN');
assert.equal(normalizeCode('x'.repeat(100)).length, 64);

assert.equal(extensionOf('My Photo.HEIC'), 'heic');
assert.equal(extensionOf('noext'), undefined);

assert.ok(isCancelCode('UPLOAD_CANCELLED'));
assert.ok(isCancelCode('auth/popup-closed-by-user'));
assert.ok(!isCancelCode('UPLOAD_NETWORK'));

// Devices an operator needs to tell apart.
assert.equal(deviceLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1'), '아이폰 사파리');
assert.equal(deviceLabel('Mozilla/5.0 (Linux; Android 14; SM-S918N) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/25.0 Chrome/121.0.0.0 Mobile Safari/537.36'), '안드로이드 삼성 인터넷');
assert.equal(deviceLabel('Mozilla/5.0 (Linux; Android 14; SM-S918N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36'), '안드로이드 크롬');
assert.equal(deviceLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 KAKAOTALK 10.8.0'), '아이폰 카카오톡 앱');
assert.equal(deviceLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1'), '아이폰 크롬');
assert.equal(deviceLabel('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0'), '윈도우 엣지');
assert.equal(deviceLabel('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1'), '아이패드 사파리');
assert.equal(deviceLabel(''), '알 수 없음');

// Admin filters: only known values pass.
assert.deepEqual(cleanFilter(new URLSearchParams('from=2026-12-01&to=2026-12-07&code=UPLOAD_NETWORK&store=r2&flow=upload&stage=transfer&cancelled=1')),
  {from: '2026-12-01', to: '2026-12-07', code: 'UPLOAD_NETWORK', store: 'r2', flow: 'upload', stage: 'transfer', includeCancelled: true});
assert.deepEqual(cleanFilter(new URLSearchParams('flow=teacher&stage=detail')), {flow: 'teacher', stage: 'detail'});
assert.deepEqual(cleanFilter(new URLSearchParams("from=yesterday&code=a'b&store=s3&flow=x&stage=y")), {});
assert.equal(kstDayStart('2026-12-06'), '2026-12-05T15:00:00.000Z');

console.log('failure-log policy tests passed');
