const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

function loadService(fetchImpl) {
  const source = fs.readFileSync(path.join(__dirname, '../src/services/scheduleService.ts'), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  vm.runInNewContext(outputText, { exports, fetch: fetchImpl, Date, Map, Number, String, Error });
  return exports;
}

function schedule(days = [1, 2, 1, 2]) {
  return { success: true, data: {
    train_no: '12662', train_name: 'Example Express',
    schedule: days.map((day, index) => ({
      station_code: ['SCT', 'TPJ', 'MLMR', 'MS'][index],
      station_name: ['Sengottai', 'Tiruchirappalli', 'Melmaruvathur', 'Chennai Egmore'][index],
      arrival_time: ['18:50', '00:10', '03:43', '05:55'][index],
      departure_time: ['18:50', '00:15', '03:45', '05:55'][index],
      day, distance_from_origin_km: index * 100,
    })),
  } };
}

test('normalizes a real-world backward day label without changing station order', () => {
  const { normalizeSchedule } = loadService();
  const result = normalizeSchedule(schedule(), '12662');
  assert.deepEqual(Array.from(result.stops, (stop) => stop.day), [1, 2, 2, 2]);
  assert.equal(result.stops[2].dayInferred, true);
  assert.equal(result.stops[2].stationCode, 'MLMR');
  assert.equal(result.stops[0].arrivalTime, null);
  assert.equal(result.stops[3].departureTime, null);
});

test('rejects a mismatched train, invalid time, and incomplete schedule', () => {
  const { normalizeSchedule } = loadService();
  assert.throws(() => normalizeSchedule(schedule(), '12301'), /match/);
  const invalidTime = schedule();
  invalidTime.data.schedule[1].arrival_time = '24:75';
  assert.throws(() => normalizeSchedule(invalidTime, '12662'), /incomplete/);
  assert.throws(() => normalizeSchedule({ success: true, data: { train_no: '12662', schedule: [] } }, '12662'), /complete/);
});

test('fetches schedule from CDN, caches it, and handles missing trains', async () => {
  let requests = 0;
  const { fetchTrainSchedule } = loadService(async (url) => {
    requests++;
    assert.equal(url, 'https://trains.jashh.me/api/v1/trains/12662/schedule');
    return { ok: true, json: async () => schedule([1, 2, 2, 2]) };
  });
  await fetchTrainSchedule('12662');
  await fetchTrainSchedule('12662');
  assert.equal(requests, 1);
  const missing = loadService(async () => ({ ok: false, status: 404 }));
  await assert.rejects(missing.fetchTrainSchedule('06030'), /No schedule/);
});
