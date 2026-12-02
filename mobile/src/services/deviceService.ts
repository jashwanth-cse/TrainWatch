/**
 * Device registration service for push notification delivery.
 * Associates persistent device ID with current FCM push token.
 */

import { authService } from './authService';
import { getApiCredentials } from './apiCredentials';

export function getDeviceApiBaseUrl(): string {
  const url =
    process.env.EXPO_PUBLIC_TRAINWATCH_API_URL ||
    process.env.EXPO_PUBLIC_TRANSPORT_SERVICE_URL;
  return url ? url.trim().replace(/\/+$/, '') : '';
}

export interface DeviceRegistrationResponse {
  status: string;
  device_id: string;
}

export async function registerDeviceToken(
  fcmToken: string,
  platform: 'android' | 'ios' | 'web' = 'android'
): Promise<boolean> {
  if (!fcmToken || !fcmToken.trim()) return false;

  try {
    const baseUrl = getDeviceApiBaseUrl();
    if (!baseUrl) return false;
    const deviceId = await authService.getDeviceId();
    const url = `${baseUrl}/api/v1/devices/${deviceId}`;

    const res = await fetch(url, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        ...(await getApiCredentials()),
      },
      body: JSON.stringify({
        fcm_token: fcmToken.trim(),
        platform,
      }),
    });

    if (res.ok) {
      await authService.setFcmToken(fcmToken);
      return true;
    }
    console.warn('[Notifications] Device token registration failed with HTTP', res.status);
    return false;
  } catch {
    console.warn('[Notifications] Device token registration failed before the backend responded.');
    return false;
  }
}

export async function revokeDeviceToken(): Promise<boolean> {
  try {
    const baseUrl = getDeviceApiBaseUrl();
    if (!baseUrl) return false;
    const deviceId = await authService.getDeviceId();
    const url = `${baseUrl}/api/v1/devices/${deviceId}`;

    const res = await fetch(url, {
      method: 'DELETE',
      headers: {
        ...(await getApiCredentials()),
      },
    });

    return res.ok;
  } catch {
    return false;
  }
}
