/** Read-only scheduled route data served by TrainWatch's schedule CDN. */

export interface ScheduleStop {
  stationCode: string;
  stationName: string;
  arrivalTime: string | null;
  departureTime: string | null;
  day: number;
  dayInferred: boolean;
  distanceKm: number | null;
}

export interface TrainSchedule {
  trainNo: string;
  trainName: string;
  stops: ScheduleStop[];
  hasInferredDays: boolean;
}

const CDN_BASE_URL = 'https://trains.jashh.me';
const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;
const cache = new Map<string, { at: number; value: TrainSchedule }>();
const CACHE_MS = 10 * 60 * 1000;

function parseStop(raw: any, index: number, length: number, previousDay: number): ScheduleStop {
  const stationCode = String(raw?.station_code ?? '').trim().toUpperCase();
  const stationName = String(raw?.station_name ?? '').trim();
  const arrival = String(raw?.arrival_time ?? '').trim();
  const departure = String(raw?.departure_time ?? '').trim();
  const reportedDay = Number(raw?.day);
  if (!/^[A-Z0-9]{2,6}$/.test(stationCode) || !stationName ||
      !CLOCK.test(arrival) || !CLOCK.test(departure) ||
      !Number.isInteger(reportedDay) || reportedDay < 1 || reportedDay > 10) {
    throw new Error('This train schedule contains incomplete stop information.');
  }
  // Some upstream stops report Day 1 between Day 2 stops. Preserve the stop order,
  // and label the repaired day as inferred rather than presenting it as provider data.
  const dayInferred = reportedDay < previousDay;
  const distance = Number(raw?.distance_from_origin_km);
  return {
    stationCode,
    stationName,
    arrivalTime: index === 0 ? null : arrival,
    departureTime: index === length - 1 ? null : departure,
    day: dayInferred ? previousDay : reportedDay,
    dayInferred,
    distanceKm: Number.isFinite(distance) && distance >= 0 ? distance : null,
  };
}

export function normalizeSchedule(raw: any, requestedTrainNo: string): TrainSchedule {
  const data = raw?.data;
  const stops = data?.schedule;
  if (raw?.success !== true || !Array.isArray(stops) || stops.length < 2 || stops.length > 150) {
    throw new Error('A complete schedule is unavailable for this train.');
  }
  const trainNo = String(data.train_no ?? '').trim();
  if (trainNo !== requestedTrainNo) throw new Error('The schedule does not match this train.');
  const normalized: ScheduleStop[] = [];
  for (let i = 0; i < stops.length; i++) {
    normalized.push(parseStop(stops[i], i, stops.length, normalized[i - 1]?.day ?? 1));
  }
  return {
    trainNo,
    trainName: String(data.train_name ?? '').trim(),
    stops: normalized,
    hasInferredDays: normalized.some((stop) => stop.dayInferred),
  };
}

export async function fetchTrainSchedule(trainNo: string, signal?: AbortSignal): Promise<TrainSchedule> {
  const cleanNo = trainNo.trim();
  if (!/^\d{4,5}$/.test(cleanNo)) throw new Error('Invalid train number.');
  const cached = cache.get(cleanNo);
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.value;
  const response = await fetch(`${CDN_BASE_URL}/api/v1/trains/${cleanNo}/schedule`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  });
  if (!response.ok) {
    if (response.status === 404) throw new Error('No schedule is available for this train.');
    throw new Error('Could not load the schedule. Please try again.');
  }
  const schedule = normalizeSchedule(await response.json(), cleanNo);
  if (cache.size >= 20) cache.delete(cache.keys().next().value!);
  cache.set(cleanNo, { at: Date.now(), value: schedule });
  return schedule;
}
