import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { registerDeviceToken } from './deviceService';
import { authService } from './authService';

/**
 * Configure default notification behavior when app is in foreground
 */
try {
  if (typeof Notifications?.setNotificationHandler === 'function') {
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowAlert: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
        shouldShowBanner: true,
        shouldShowList: true,
      }),
    });
  }
} catch {
  // Silent fallback in environments without notification handlers (e.g. Expo Go / web)
}

export const NOTIFICATION_CHANNEL_ID = 'trainwatch-alerts';

export interface NotificationRegistrationResult {
  granted: boolean;
  token: string | null;
  error?: string;
}

export interface AlertNotificationTarget {
  responseId: string;
  watchId: string;
}

/**
 * Extract the target alert watch ID from a tapped push notification payload.
 */
export function extractAlertNotificationTarget(
  response: Notifications.NotificationResponse | null | undefined
): AlertNotificationTarget | null {
  if (!response?.notification?.request) return null;
  const { identifier, content } = response.notification.request;
  const data = (content?.data || {}) as Record<string, unknown>;
  const watchId = typeof data.watch_id === 'string' ? data.watch_id.trim() : '';
  const type = typeof data.type === 'string' ? data.type : '';
  const screen = typeof data.screen === 'string' ? data.screen : '';

  if (watchId && (type === 'alert_triggered' || screen === '/alerts' || Boolean(watchId))) {
    return {
      responseId: String(identifier || watchId),
      watchId,
    };
  }
  return null;
}

/**
 * Initialize Android notification channels
 */
export async function initializeNotificationChannel(): Promise<void> {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(NOTIFICATION_CHANNEL_ID, {
      name: 'Seat Availability Alerts',
      description: 'Alerts when tracked train seats become available or match your criteria',
      importance: AndroidImportance.MAX,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: '#1E3A8A',
      enableVibrate: true,
      enableLights: true,
    });
  }
}

/**
 * Check if notifications are currently permitted
 */
export async function checkNotificationPermission(): Promise<boolean> {
  try {
    const { status } = await Notifications.getPermissionsAsync();
    return status === 'granted';
  } catch {
    return false;
  }
}

/**
 * Request notification permissions and register device FCM token with TrainWatch backend
 */
export async function requestNotificationPermissionsAndRegisterDevice(): Promise<NotificationRegistrationResult> {
  try {
    await initializeNotificationChannel();

    const { status: existingStatus } = await Notifications.getPermissionsAsync();
    let finalStatus = existingStatus;

    if (existingStatus !== 'granted') {
      const { status } = await Notifications.requestPermissionsAsync();
      finalStatus = status;
    }

    if (finalStatus !== 'granted') {
      return {
        granted: false,
        token: null,
        error: 'Notification permission was denied. You will not receive background alerts.',
      };
    }

    let pushToken: string | null = null;

    // The backend sends through FCM, which requires an Android native token.
    try {
      const devicePush = await Notifications.getDevicePushTokenAsync();
      if (
        Platform.OS === 'android' &&
        devicePush?.type === 'android' &&
        typeof devicePush.data === 'string'
      ) {
        pushToken = devicePush.data;
      }
    } catch {
      // No native Android FCM token is available in this environment.
    }

    if (pushToken && pushToken.trim()) {
      await authService.setFcmToken(pushToken);
      const registered = await registerDeviceToken(
        pushToken,
        Platform.OS === 'ios' ? 'ios' : 'android'
      );
      return {
        granted: true,
        token: pushToken,
        error: registered ? undefined : 'Token retrieved but failed to sync with backend',
      };
    }

    return {
      granted: true,
      token: null,
      error: 'Permission granted, but push token could not be obtained on this device environment',
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown notification registration error';
    return {
      granted: false,
      token: null,
      error: message,
    };
  }
}
