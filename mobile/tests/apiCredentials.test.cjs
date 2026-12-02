const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const vm = require('node:vm');

function loadCredentials({ existingUser = false, appToken = 'attested-app' } = {}) {
  const source = fs.readFileSync(path.join(__dirname, '../src/services/apiCredentials.ts'), 'utf8');
  const output = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const user = { getIdToken: async () => 'firebase-id-token' };
  const auth = {
    currentUser: existingUser ? user : null,
    authStateReady: async () => {},
  };
  let signIns = 0;
  const exports = {};
  const modules = {
    'firebase/auth': {
      signInAnonymously: async () => {
        signIns++;
        auth.currentUser = user;
      },
    },
    './firebaseClient': { getFirebaseAuth: () => auth },
    './appCheckToken': { getAppCheckToken: async () => appToken },
  };
  vm.runInNewContext(output, {
    exports,
    require: (name) => modules[name] ?? require(name),
    Error,
    Promise,
  });
  return { exports, signIns: () => signIns };
}

test('anonymous sign-in and App Check produce distinct request credentials', async () => {
  const fixture = loadCredentials();
  const headers = await fixture.exports.getApiCredentials();
  assert.equal(headers.Authorization, 'Bearer firebase-id-token');
  assert.equal(headers['X-Firebase-AppCheck'], 'attested-app');
  assert.equal(fixture.signIns(), 1);
  await fixture.exports.getApiCredentials();
  assert.equal(fixture.signIns(), 1);
});

test('missing App Check token fails closed', async () => {
  const fixture = loadCredentials({ existingUser: true, appToken: '' });
  await assert.rejects(fixture.exports.getApiCredentials(), /verification failed/);
  assert.equal(fixture.signIns(), 0);
});
