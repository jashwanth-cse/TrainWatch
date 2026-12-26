const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const vm = require('node:vm');

function loadService(mockFetch) {
  const source = fs.readFileSync(path.join(__dirname, '../src/services/arpService.ts'), 'utf8');
  const code = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  const modules = {
    './apiCredentials': { getApiCredentials: async () => ({
      Authorization: 'Bearer identity', 'X-Firebase-AppCheck': 'app-check',
    }) },
    './watchService': { getTrainWatchApiBaseUrl: () => 'https://api.example.test' },
    '../utils/errorUtils': { sanitizeError: () => ({ userMessage: 'Please retry.' }) },
  };
  vm.runInNewContext(code, {
    exports,
    require: name => modules[name],
    fetch: mockFetch,
    JSON,
    Error,
    encodeURIComponent,
  });
  return exports.arpService;
}

test('ARP autocomplete uses authenticated parameterized endpoint', async () => {
  let url;
  let options;
  const service = loadService(async (u, o) => {
    url = u; options = o;
    return { ok: true, status: 200, json: async () => [{ number: '12662', name: 'POTHIGAI EXP' }] };
  });
  const result = await service.suggest('pothigai exp');
  assert.equal(url, 'https://api.example.test/api/v1/arp/trains/suggest?query=pothigai%20exp');
  assert.equal(options.headers.Authorization, 'Bearer identity');
  assert.equal(options.headers['X-Firebase-AppCheck'], 'app-check');
  assert.equal(result[0].number, '12662');
});

test('ARP preview and save pass the exact journey query', async () => {
  const requests = [];
  const service = loadService(async (url, options) => {
    requests.push([url, options]);
    return { ok: true, status: 200, json: async () => ({ verification: 'not_observed' }) };
  });
  const input = { train_number: '12662', source: 'RJPM', destination: 'MS',
    journey_date: '2027-03-01', travel_class: 'SL' };
  await service.preview(input);
  await service.create(input);
  assert.equal(requests[0][0], 'https://api.example.test/api/v1/arp/preview');
  assert.equal(requests[1][0], 'https://api.example.test/api/v1/arp/reminders');
  assert.deepEqual(JSON.parse(requests[0][1].body), input);
  assert.equal(requests[1][1].method, 'POST');
});

test('ARP errors show the safe backend message and deletion accepts 204', async () => {
  const service = loadService(async (url) => url.includes('preview')
    ? { ok: false, status: 422, json: async () => ({ error: { message: 'Train not supported' } }) }
    : { ok: true, status: 204 });
  await assert.rejects(service.preview({}), /Train not supported/);
  assert.equal(await service.remove('a'.repeat(64)), undefined);
});
