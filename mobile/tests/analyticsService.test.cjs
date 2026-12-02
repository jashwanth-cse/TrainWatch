const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

function loadAnalyticsService({
  platformOs = 'android',
  clarityNative = { Clarity: {}, ClarityEmitter: {} },
  envProjectId = 'clarity_proj_123',
  appVersion = '2.6.0',
  mockSdk = null,
} = {}) {
  const filePath = path.join(__dirname, '../src/services/analyticsService.ts');
  const source = readFileSync(filePath, 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  });

  const exports = {};
  const modules = {
    'expo-constants': {
      expoConfig: {
        version: appVersion,
        extra: {},
      },
    },
    'react-native': {
      Platform: { OS: platformOs },
      NativeModules: clarityNative,
    },
    '@microsoft/react-native-clarity': mockSdk,
  };

  vm.runInNewContext(outputText, {
    exports,
    console: { warn() {}, info() {} },
    process: {
      env: envProjectId ? { EXPO_PUBLIC_CLARITY_PROJECT_ID: envProjectId } : {},
    },
    require(name) {
      if (name in modules) return modules[name];
      throw new Error(`Unexpected module required in analyticsService test: ${name}`);
    },
  });

  return exports;
}

function createFakeClaritySdk() {
  const calls = [];
  let sessionCallback = null;
  return {
    calls,
    fireSessionStarted(sessionId = 'sess_001') {
      sessionCallback?.(sessionId);
    },
    sdk: {
      initialize(projectId, config) {
        calls.push(['initialize', projectId, config]);
      },
      async setCustomUserId(uid) {
        calls.push(['setCustomUserId', uid]);
        return true;
      },
      async setCustomTag(key, value) {
        calls.push(['setCustomTag', key, value]);
        return true;
      },
      async sendCustomEvent(value) {
        calls.push(['sendCustomEvent', value]);
        return true;
      },
      async setCurrentScreenName(screenName) {
        calls.push(['setCurrentScreenName', screenName]);
        return true;
      },
      setOnSessionStartedCallback(cb) {
        calls.push(['setOnSessionStartedCallback']);
        sessionCallback = cb;
        return true;
      },
    },
  };
}

test('mapPathnameToScreenName resolves TrainWatch routes and skips blanks', () => {
  const { mapPathnameToScreenName } = loadAnalyticsService();
  assert.equal(mapPathnameToScreenName('/'), 'Landing');
  assert.equal(mapPathnameToScreenName('/index'), 'Landing');
  assert.equal(mapPathnameToScreenName('/home'), 'Home');
  assert.equal(mapPathnameToScreenName('/results'), 'TrainResults');
  assert.equal(mapPathnameToScreenName('/alerts'), 'Alerts');
  assert.equal(mapPathnameToScreenName('/smart-routes'), 'SmartRoutes');
  assert.equal(mapPathnameToScreenName('  '), null);
  assert.equal(mapPathnameToScreenName(null), null);
});

test('ClarityAnalyticsClient initializes once, sets session metadata, and replays on session start', () => {
  const fake = createFakeClaritySdk();
  const { ClarityAnalyticsClient } = loadAnalyticsService({ mockSdk: fake.sdk });
  const client = new ClarityAnalyticsClient();

  client.setUserId('uid_abc_999');
  assert.equal(client.trackScreen('/home'), true);
  assert.equal(client.trackEvent('app_opened'), true);
  assert.equal(client.isInitialized(), false);
  assert.equal(client.initialize(), true);
  assert.equal(client.isInitialized(), true);
  // Idempotent on subsequent initialize()
  assert.equal(client.initialize(), true);
  assert.equal(fake.calls.filter(([fn]) => fn === 'initialize').length, 1);

  assert.deepEqual(JSON.parse(JSON.stringify(fake.calls[0])), [
    'initialize',
    'clarity_proj_123',
    { logLevel: 'Warning' },
  ]);
  assert.equal(fake.calls.some(([fn]) => fn === 'setCustomTag'), false);
  assert.equal(fake.calls.some(([fn]) => fn === 'sendCustomEvent'), false);
  fake.fireSessionStarted();
  assert.ok(fake.calls.some(([fn, value]) => fn === 'setCurrentScreenName' && value === 'Home'));
  assert.ok(fake.calls.some(([fn, value]) => fn === 'sendCustomEvent' && value === 'app_opened'));
  assert.ok(fake.calls.some(([fn, k, v]) => fn === 'setCustomTag' && k === 'app_version' && v === '2.6.0'));
  assert.ok(fake.calls.some(([fn, k, v]) => fn === 'setCustomTag' && k === 'platform' && v === 'android'));
  assert.ok(fake.calls.some(([fn, uid]) => fn === 'setCustomUserId' && uid === 'uid_abc_999'));

  // Session restart callback re-applies userId and version tags cleanly
  const beforeReplayCount = fake.calls.length;
  fake.fireSessionStarted('sess_002');
  const replayed = fake.calls.slice(beforeReplayCount);
  assert.ok(replayed.some(([fn, k, v]) => fn === 'setCustomTag' && k === 'app_version' && v === '2.6.0'));
  assert.ok(replayed.some(([fn, uid]) => fn === 'setCustomUserId' && uid === 'uid_abc_999'));
});

test('ClarityAnalyticsClient safely no-ops when Project ID is missing, on web, or in Expo Go', () => {
  const fake = createFakeClaritySdk();

  const missingEnv = loadAnalyticsService({ envProjectId: '', mockSdk: fake.sdk });
  assert.equal(missingEnv.analyticsService.initialize(), false);

  const webRuntime = loadAnalyticsService({ platformOs: 'web', mockSdk: fake.sdk });
  assert.equal(webRuntime.analyticsService.initialize(), false);

  const expoGoRuntime = loadAnalyticsService({ clarityNative: {}, mockSdk: fake.sdk });
  assert.equal(expoGoRuntime.analyticsService.initialize(), false);
  assert.equal(expoGoRuntime.analyticsService.trackScreen('/home'), false);
  assert.equal(expoGoRuntime.analyticsService.trackEvent('train_search_submitted'), false);

  assert.equal(fake.calls.length, 0);
});

test('ClarityAnalyticsClient deduplicates screen views and sanitizes event payloads without crashing on native errors', () => {
  const fake = createFakeClaritySdk();
  const { ClarityAnalyticsClient } = loadAnalyticsService({ mockSdk: fake.sdk });
  const client = new ClarityAnalyticsClient();
  assert.equal(client.initialize('proj_override'), true);

  assert.equal(client.trackScreen('/home'), true);
  assert.equal(client.trackScreen('/home'), false);
  assert.equal(client.trackScreen('/results'), true);
  assert.equal(client.trackEvent('seat_alert_created', 'SL:GN'), true);
  assert.equal(client.trackEvent('   '), false);
  assert.equal(fake.calls.some(([fn]) => fn === 'sendCustomEvent'), false);
  fake.fireSessionStarted();

  const screenCalls = fake.calls.filter(([fn]) => fn === 'setCurrentScreenName');
  assert.deepEqual(JSON.parse(JSON.stringify(screenCalls)), [
    ['setCurrentScreenName', 'TrainResults'],
  ]);
  assert.ok(
    fake.calls.some(([fn, val]) => fn === 'sendCustomEvent' && val === 'seat_alert_created:SL:GN')
  );

  // Broken native SDK never propagates errors into UI callers
  const throwingClient = new ClarityAnalyticsClient({
    getPlatformOs: () => 'android',
    getProjectId: () => 'proj_err',
    getAppVersion: () => '2.6.0',
    sdk: {
      initialize() {
        // init succeeds
      },
      setOnSessionStartedCallback(callback) {
        callback('sess_003');
        return true;
      },
      sendCustomEvent() {
        throw new Error('native bridge failure');
      },
    },
  });
  assert.equal(throwingClient.initialize(), true);
  assert.equal(throwingClient.trackEvent('smart_split_opened'), false);
});
