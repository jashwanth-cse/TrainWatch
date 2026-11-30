import { authService } from './authService';
import { getTransportApiBaseUrl } from './trainService';
import { sanitizeError } from '../utils/errorUtils';

export type WatchConditionKind =
  | 'becomes_available'
  | 'improves'
  | 'reaches_threshold'
  | 'seats_below'
  | 'rapid_rac_increase';

export interface WatchCondition {
  kind: WatchConditionKind;
  target_status?: 'AVL' | 'RAC' | 'WL' | null;
  maximum_position?: number | null;
}

export interface CreateWatchInput {
  trainNumber: string;
  source: string;
  destination: string;
  journeyDate: string; // Accepts DD-MM-YYYY or YYYY-MM-DD
  travelClass: string;
  quota?: string;
  departureTime?: string | null;
  initialAvlCount?: number | null;
  trainName?: string | null;
  sourceName?: string | null;
  destinationName?: string | null;
  condition?: WatchCondition;
}

export interface WatchRecord {
  watch_id: string;
  owner_id: string;
  query: {
    train_number: string;
    source: string;
    destination: string;
    journey_date: string;
    travel_class: string;
    quota: string;
    departure_time?: string | null;
    train_name?: string | null;
    source_name?: string | null;
    destination_name?: string | null;
    watch_key: string;
  };
  condition: {
    kind: string;
    target_status?: string | null;
    maximum_position?: number | null;
  };
  status: 'ACTIVE' | 'PAUSED' | 'CANCELLED' | 'EXPIRED';
  is_active: boolean;
  departure_at?: string | null;
  last_avl_count?: number | null;
  expired_reason?: string | null;
  created_at: string;
  updated_at: string;
}

export function normalizeDateToIso(dateStr: string | null | undefined): string {
  if (!dateStr) return '';
  const parts = dateStr.trim().split(/[-/]/);
  if (parts.length === 3) {
    if (parts[0].length <= 2 && parts[2].length === 4) {
      return `${parts[2]}-${parts[1].padStart(2, '0')}-${parts[0].padStart(2, '0')}`;
    }
    if (parts[0].length === 4) {
      return `${parts[0]}-${parts[1].padStart(2, '0')}-${parts[2].padStart(2, '0')}`;
    }
  }
  return dateStr;
}

export function getTrainWatchApiBaseUrl(): string {
  if (process.env.EXPO_PUBLIC_TRAINWATCH_API_URL) {
    return process.env.EXPO_PUBLIC_TRAINWATCH_API_URL.replace(/\/+$/, '');
  }
  return getTransportApiBaseUrl();
}

function normalizeWatchRecord(raw: any): WatchRecord {
  const status = (raw?.status ? String(raw.status).toUpperCase() : 'ACTIVE') as WatchRecord['status'];
  return {
    ...raw,
    status,
    is_active: typeof raw?.is_active === 'boolean' ? raw.is_active : status === 'ACTIVE',
  };
}

class WatchService {
  private async getAuthHeader(): Promise<Record<string, string>> {
    const deviceId = await authService.getDeviceId();
    return {
      Authorization: `Bearer ${deviceId}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
  }

  private async safeFetch(url: string, init?: RequestInit): Promise<Response> {
    try {
      return await fetch(url, init);
    } catch (err: unknown) {
      const sanitized = sanitizeError(err);
      throw new Error(sanitized.userMessage);
    }
  }

  private sanitizeResponseError(defaultMsg: string, errorJson?: any): Error {
    let msg = defaultMsg;
    if (errorJson?.error?.message) {
      msg = errorJson.error.message;
    } else if (errorJson?.detail) {
      msg = typeof errorJson.detail === 'string' ? errorJson.detail : JSON.stringify(errorJson.detail);
    }
    const sanitized = sanitizeError(new Error(msg));
    return new Error(sanitized.userMessage);
  }

  async createWatch(input: CreateWatchInput): Promise<WatchRecord> {
    const baseUrl = getTrainWatchApiBaseUrl();
    if (!baseUrl) {
      throw new Error('Seat alert service is not configured. Please check environment configuration.');
    }
    const headers = await this.getAuthHeader();
    const isoDate = normalizeDateToIso(input.journeyDate);

    const payload: Record<string, unknown> = {
      train_number: input.trainNumber.trim(),
      source: input.source.trim().toUpperCase(),
      destination: input.destination.trim().toUpperCase(),
      journey_date: isoDate,
      travel_class: input.travelClass.trim().toUpperCase(),
      quota: (input.quota || 'GN').trim().toUpperCase(),
      condition: input.condition || { kind: 'seats_below', maximum_position: 10 },
    };
    if (input.departureTime && /^\d{1,2}:\d{2}$/.test(input.departureTime.trim())) {
      payload.departure_time = input.departureTime.trim();
    }
    if (typeof input.initialAvlCount === 'number' && Number.isFinite(input.initialAvlCount)) {
      payload.initial_avl_count = Math.max(0, Math.floor(input.initialAvlCount));
    }
    if (input.trainName && input.trainName.trim()) {
      payload.train_name = input.trainName.trim();
    }
    if (input.sourceName && input.sourceName.trim()) {
      payload.source_name = input.sourceName.trim();
    }
    if (input.destinationName && input.destinationName.trim()) {
      payload.destination_name = input.destinationName.trim();
    }

    const response = await this.safeFetch(`${baseUrl}/api/v1/watches`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      let errorJson: any = null;
      try {
        errorJson = await response.json();
      } catch {
        // ignore fallback
      }
      throw this.sanitizeResponseError(`Failed to create alert (${response.status})`, errorJson);
    }

    const data = await response.json();
    return normalizeWatchRecord(data);
  }

  async listWatches(): Promise<WatchRecord[]> {
    const baseUrl = getTrainWatchApiBaseUrl();
    if (!baseUrl) {
      throw new Error('Seat alert service is not configured. Please check environment configuration.');
    }
    const headers = await this.getAuthHeader();

    const response = await this.safeFetch(`${baseUrl}/api/v1/watches`, {
      method: 'GET',
      headers,
    });

    if (!response.ok) {
      let errorJson: any = null;
      try {
        errorJson = await response.json();
      } catch {
        // ignore fallback
      }
      throw this.sanitizeResponseError(`Failed to list alerts (${response.status})`, errorJson);
    }

    const data = await response.json();
    const list: any[] = Array.isArray(data) ? data : (data.watches || []);
    return list.map(normalizeWatchRecord);
  }

  async getWatch(watchId: string): Promise<WatchRecord> {
    const baseUrl = getTrainWatchApiBaseUrl();
    if (!baseUrl) {
      throw new Error('Seat alert service is not configured. Please check environment configuration.');
    }
    const headers = await this.getAuthHeader();

    const response = await this.safeFetch(`${baseUrl}/api/v1/watches/${watchId}`, {
      method: 'GET',
      headers,
    });

    if (!response.ok) {
      throw this.sanitizeResponseError(`Watch not found (${response.status})`);
    }

    const data = await response.json();
    return normalizeWatchRecord(data);
  }

  async updateWatchStatus(
    watchId: string,
    status: 'ACTIVE' | 'PAUSED' | 'CANCELLED' | 'EXPIRED'
  ): Promise<WatchRecord> {
    const baseUrl = getTrainWatchApiBaseUrl();
    if (!baseUrl) {
      throw new Error('Seat alert service is not configured. Please check environment configuration.');
    }
    const headers = await this.getAuthHeader();

    const response = await this.safeFetch(`${baseUrl}/api/v1/watches/${watchId}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ status: status.toLowerCase() }),
    });

    if (!response.ok) {
      let errorJson: any = null;
      try {
        errorJson = await response.json();
      } catch {
        // ignore fallback
      }
      throw this.sanitizeResponseError(`Failed to update alert (${response.status})`, errorJson);
    }

    const data = await response.json();
    return normalizeWatchRecord(data);
  }

  async updateWatchCondition(
    watchId: string,
    condition: WatchCondition
  ): Promise<WatchRecord> {
    const baseUrl = getTrainWatchApiBaseUrl();
    if (!baseUrl) {
      throw new Error('Seat alert service is not configured. Please check environment configuration.');
    }
    const headers = await this.getAuthHeader();

    const response = await this.safeFetch(`${baseUrl}/api/v1/watches/${watchId}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ condition }),
    });

    if (!response.ok) {
      let errorJson: any = null;
      try {
        errorJson = await response.json();
      } catch {
        // ignore fallback
      }
      throw this.sanitizeResponseError(`Failed to update alert condition (${response.status})`, errorJson);
    }

    const data = await response.json();
    return normalizeWatchRecord(data);
  }

  async deleteWatch(watchId: string): Promise<void> {
    const baseUrl = getTrainWatchApiBaseUrl();
    if (!baseUrl) {
      throw new Error('Seat alert service is not configured. Please check environment configuration.');
    }
    const headers = await this.getAuthHeader();

    const response = await this.safeFetch(`${baseUrl}/api/v1/watches/${watchId}`, {
      method: 'DELETE',
      headers,
    });

    if (!response.ok && response.status !== 404) {
      throw this.sanitizeResponseError(`Failed to delete alert (${response.status})`);
    }
  }
}

export const watchService = new WatchService();
