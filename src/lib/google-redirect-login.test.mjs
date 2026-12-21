import assert from 'node:assert/strict';
import fs from 'node:fs';
import {test} from 'node:test';
import ts from 'typescript';
import {getRewrittenUrl, isRewrite, unstable_getResponseFromNextConfig} from 'next/experimental/testing/server.js';

const compile = path => ts.transpileModule(fs.readFileSync(new URL(path, import.meta.url), 'utf8'), {
  compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext},
}).outputText;
const moduleUrl = code => 'data:text/javascript;base64,' + Buffer.from(code).toString('base64');
const pendingKey = 'ourclass-google-redirect-pending';
let fixtureId = 0;

async function fixture({host = 'classroom.test', domain = 'classroom.test', result = {user: {uid: 'teacher-1'}}, startError = new Error('REDIRECT_STOPPED')} = {}) {
  const calls = [];
  const primaryApp = {name: '[DEFAULT]', options: {authDomain: 'project.firebaseapp.com', projectId: 'project', apiKey: 'test-key'}};
  const primaryAuth = {app: primaryApp, emulatorConfig: null};
  const storage = new Map();
  const apps = [primaryApp];
  const key = `__redirectLoginFixture${++fixtureId}`;
  globalThis[key] = {calls, primaryApp, primaryAuth, apps, result, startError, storage, host, domain};
  const mocks = moduleUrl(`
    const state = globalThis[${JSON.stringify(key)}];
    export const firebaseApp = state.primaryApp;
    export const auth = state.primaryAuth;
    export const testWindow = {location: {protocol: 'https:', host: state.host}, sessionStorage: {
      getItem: key => state.storage.get(key) ?? null,
      setItem: (key, value) => state.storage.set(key, value),
      removeItem: key => state.storage.delete(key),
    }};
    export const testProcess = {env: {NEXT_PUBLIC_FIREBASE_REDIRECT_AUTH_DOMAIN: state.domain}};
    export const getApps = () => state.apps;
    export const initializeApp = (options, name) => { const app = {options, name}; state.apps.push(app); return app; };
    export const browserLocalPersistence = 'local';
    export const browserSessionPersistence = 'session';
    export const browserPopupRedirectResolver = 'resolver';
    export class GoogleAuthProvider {}
    export const initializeAuth = (app, deps) => {state.calls.push(['initialize', app.name, deps.persistence]); return {app};};
    export const connectAuthEmulator = () => {throw new Error('unexpected emulator');};
    export const signOut = async target => {state.calls.push(['signOut', target.app.name]);};
    export const signInWithRedirect = async target => {state.calls.push(['redirect', target.app.name, state.storage.get(${JSON.stringify(pendingKey)})]); throw state.startError;};
    export const getRedirectResult = async target => {state.calls.push(['result', target.app.name]); return state.result;};
    export const setPersistence = async (target, mode) => {state.calls.push(['persistence', target.app.name, mode]);};
    export const updateCurrentUser = async (target, user) => {state.calls.push(['user', target.app.name, user.uid]);};
  `);
  const source = compile('./google-redirect-login.ts')
    .replace(/(['"])(firebase\/app|firebase\/auth|\.\/firebase-client)\1/g, JSON.stringify(mocks));
  const localGlobals = `import {testWindow as window, testProcess as process} from ${JSON.stringify(mocks)};\n`;
  try {
    const flow = await import(moduleUrl(localGlobals + source));
    return {flow, calls, apps, storage};
  } finally {
    delete globalThis[key];
  }
}

test('redirect login remains inactive until requested and never initializes on an unconfigured host', async () => {
  for (const options of [{domain: ''}, {host: 'preview.test'}]) {
    const {flow, calls, apps} = await fixture(options);
    assert.equal(flow.googleRedirectAvailable(), false);
    assert.equal(flow.googleRedirectPending(), false);
    await assert.rejects(flow.startGoogleRedirect(), /REDIRECT_NOT_AVAILABLE/);
    assert.equal(apps.length, 1);
    assert.deepEqual(calls, []);
  }
});

test('only the redirect app uses the trimmed custom auth domain and session persistence', async () => {
  const {flow, calls, apps, storage} = await fixture({domain: 'classroom.test\r\n'});
  assert.equal(flow.googleRedirectAvailable(), true);
  assert.equal(apps.length, 1);
  await assert.rejects(flow.startGoogleRedirect(), /REDIRECT_STOPPED/);
  assert.equal(apps[0].options.authDomain, 'project.firebaseapp.com');
  assert.deepEqual(apps[1].options, {...apps[0].options, authDomain: 'classroom.test'});
  assert.deepEqual(calls, [
    ['initialize', 'google-redirect-login', 'session'],
    ['signOut', 'google-redirect-login'],
    ['redirect', 'google-redirect-login', '1'],
  ]);
  assert.equal(storage.has(pendingKey), false);
});

test('a completed redirect updates the original auth exactly once and clears the temporary session', async () => {
  const {flow, calls, storage} = await fixture();
  storage.set(pendingKey, '1');
  assert.equal(flow.googleRedirectPending(), true);
  await Promise.all([flow.completeGoogleRedirect(), flow.completeGoogleRedirect()]);
  assert.deepEqual(calls, [
    ['initialize', 'google-redirect-login', 'session'],
    ['result', 'google-redirect-login'],
    ['persistence', '[DEFAULT]', 'local'],
    ['user', '[DEFAULT]', 'teacher-1'],
    ['signOut', 'google-redirect-login'],
  ]);
  assert.equal(storage.has(pendingKey), false);
});

test('cancelled redirect does not sign out or replace an existing account', async () => {
  const {flow, calls, storage} = await fixture({result: null});
  storage.set(pendingKey, '1');
  await assert.rejects(flow.completeGoogleRedirect(), /REDIRECT_NO_RESULT/);
  assert.deepEqual(calls, [
    ['initialize', 'google-redirect-login', 'session'],
    ['result', 'google-redirect-login'],
    ['signOut', 'google-redirect-login'],
  ]);
  assert.equal(storage.has(pendingKey), false);
});

async function routeConfig(domain) {
  const env = {NEXT_PUBLIC_FIREBASE_REDIRECT_AUTH_DOMAIN: domain, NEXT_PUBLIC_FIREBASE_PROJECT_ID: 'project'};
  return (await import(moduleUrl(`const process = {env: ${JSON.stringify(env)}};\n` + compile('../../next.config.ts')))).default;
}

test('only the configured host can proxy Firebase helpers, and only the iframe relaxes frame protection', async () => {
  const nextConfig = await routeConfig('classroom.test\r\n');
  const response = url => unstable_getResponseFromNextConfig({url, nextConfig, headers: {host: new URL(url).host}});
  const handler = await response('https://classroom.test/__/auth/handler?eventId=one');
  assert.equal(getRewrittenUrl(handler), 'https://project.firebaseapp.com/__/auth/handler?eventId=one');
  assert.equal(handler.headers.get('x-frame-options'), 'DENY');
  const iframe = await response('https://classroom.test/__/auth/iframe?apiKey=test');
  assert.equal(getRewrittenUrl(iframe), 'https://project.firebaseapp.com/__/auth/iframe?apiKey=test');
  assert.equal(iframe.headers.get('x-frame-options'), 'SAMEORIGIN');
  const init = await response('https://classroom.test/__/firebase/init.json');
  assert.equal(getRewrittenUrl(init), 'https://project.firebaseapp.com/__/firebase/init.json');
  for (const url of ['https://preview.test/__/auth/iframe', 'https://www.classroom.test/__/auth/iframe', 'https://classroom.test/', 'https://classroom.test/teacher', 'https://classroom.test/api/auth/session']) {
    const normal = await response(url);
    assert.equal(isRewrite(normal), false);
    assert.equal(normal.headers.get('x-frame-options'), 'DENY');
  }
  const disabled = await unstable_getResponseFromNextConfig({url: 'https://classroom.test/__/auth/iframe', nextConfig: await routeConfig('')});
  assert.equal(isRewrite(disabled), false);
  assert.equal(disabled.headers.get('x-frame-options'), 'DENY');
});
