import { getApiCredentials } from './apiCredentials';
import { getTrainWatchApiBaseUrl } from './watchService';
import { sanitizeError } from '../utils/errorUtils';

export type TrainSuggestion = { number: string; name: string };
export type TrainStop = { code: string; name: string; day: number };
export type TrainDetails = {
  train_number: string;
  train_name: string;
  train_type: string;
  supported: boolean;
  classes: string[];
  stops: TrainStop[];
};
export type ArpInput = {
  train_number: string;
  source: string;
  destination: string;
  journey_date: string;
  travel_class: string;
};
export type ArpPreview = {
  id?: string;
  train_number: string;
  train_name: string;
  source: string;
  destination: string;
  journey_date: string;
  travel_class: string;
  expected_open_at: string;
  standard_arp: boolean;
  monitoring_started: boolean;
  verification: 'already_open' | 'not_observed' | 'unverified';
  message: string;
};
export type ArpReminder = {
  id: string;
  status: string;
  expectedOpenAt: string;
  trainName: string;
  query: ArpInput;
};

async function request<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${getTrainWatchApiBaseUrl()}/api/v1/arp${path}`, {
      method,
      headers: {
        ...(await getApiCredentials()),
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch (error) {
    throw new Error(sanitizeError(error, 'Booking alerts are temporarily unavailable. Please retry.').userMessage);
  }
  if (!response.ok) {
    let message = 'Unable to load advance reservation reminders. Please try again.';
    try {
      const error = await response.json();
      if (typeof error?.error?.message === 'string') message = error.error.message;
    } catch { /* Keep a safe message. */ }
    throw new Error(message);
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

export const arpService = {
  suggest: (query: string) => request<TrainSuggestion[]>(`/trains/suggest?query=${encodeURIComponent(query)}`),
  details: (number: string) => request<TrainDetails>(`/trains/${encodeURIComponent(number)}`),
  preview: (input: ArpInput) => request<ArpPreview>('/preview', 'POST', input),
  create: (input: ArpInput) => request<ArpPreview>('/reminders', 'POST', input),
  list: () => request<ArpReminder[]>('/reminders'),
  remove: (id: string) => request<void>(`/reminders/${encodeURIComponent(id)}`, 'DELETE'),
};
