import Constants from 'expo-constants';
import { NativeModules, Platform } from 'react-native';

export interface ClarityNativeSdk {
  initialize: (projectId: string, config?: { logLevel?: string }) => void;
  setCustomUserId?: (customUserId: string) => Promise<boolean>;
  setCustomTag?: (key: string, value: string) => Promise<boolean>;
  sendCustomEvent?: (value: string) => Promise<boolean>;
  setCurrentScreenName?: (screenName: string | null) => Promise<boolean>;
  setOnSessionStartedCallback?: (callback: (sessionId: string) => void) => boolean;
}

export interface AnalyticsClientOptions {
  sdk?: ClarityNativeSdk | null;
  resolveSdk?: () => ClarityNativeSdk | null;
  getPlatformOs?: () => string;
  getProjectId?: () => string;
  getAppVersion?: () => string;
}

const CLARITY_MAX_STRING_LEN = 254;
const SUPPORTED_PLATFORMS = new Set(['android', 'ios']);

const ROUTE_SCREEN_NAMES: Record<string, string> = {
  '/': 'Landing',
  '/index': 'Landing',
  '/home': 'Home',
  '/results': 'TrainResults',
  '/alerts': 'Alerts',
  '/smart-routes': 'SmartRoutes',
};

/** Map an Expo Router pathname into a readable Clarity screen name. */
export function mapPathnameToScreenName(pathname: string | null | undefined): string | null {
  if (typeof pathname !== 'string') return null;
  const trimmed = pathname.trim();
  if (!trimmed) return null;

  const normalized = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  if (normalized in ROUTE_SCREEN_NAMES) {
    return ROUTE_SCREEN_NAMES[normalized];
  }

  return normalized.slice(0, CLARITY_MAX_STRING_LEN);
}

function sanitizeClarityValue(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, CLARITY_MAX_STRING_LEN);
}

function defaultResolveClaritySdk(): ClarityNativeSdk | null {
  if (!SUPPORTED_PLATFORMS.has(Platform.OS)) {
    return null;
  }

  // @microsoft/react-native-clarity instantiates NativeEventEmitter on import
  // and crashes/errors inside Expo Go, Web, or headless JS when native modules are absent.
  if (!NativeModules?.Clarity || !NativeModules?.ClarityEmitter) {
    return null;
  }

  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('@microsoft/react-native-clarity') as Partial<ClarityNativeSdk>;
    if (typeof mod?.initialize !== 'function') {
      return null;
    }
    return mod as ClarityNativeSdk;
  } catch {
    return null;
  }
}

function defaultGetProjectId(): string {
  const envId =
    typeof process !== 'undefined' && process.env
      ? process.env.EXPO_PUBLIC_CLARITY_PROJECT_ID
      : undefined;
  if (typeof envId === 'string' && envId.trim()) {
    return envId.trim();
  }

  const extra = Constants?.expoConfig?.extra as Record<string, unknown> | undefined;
  const extraId = typeof extra?.clarityProjectId === 'string' ? extra.clarityProjectId.trim() : '';
  return extraId;
}

function defaultGetAppVersion(): string {
  const version = Constants?.expoConfig?.version;
  return typeof version === 'string' && version.trim() ? version.trim() : '1.0.0';
}

/**
 * Guarded singleton facade around `@microsoft/react-native-clarity`.
 *
 * Safely no-ops on Web, Expo Go, headless Node tests, and unconfigured builds
 * while recording screen transitions, pseudonymous session metadata, and key funnel events.
 */
export class ClarityAnalyticsClient {
  private sdk: ClarityNativeSdk | null = null;
  private readonly resolveSdk: () => ClarityNativeSdk | null;
  private readonly getPlatformOs: () => string;
  private readonly getProjectId: () => string;
  private readonly getAppVersion: () => string;

  private initialized = false;
  private sessionReady = false;
  private activeProjectId = '';
  private currentUserId: string | null = null;
  private lastScreenName: string | null = null;
  private sessionCallbackRegistered = false;
  private pendingScreenName: string | null = null;
  private pendingEvents: string[] = [];

  constructor(options: AnalyticsClientOptions = {}) {
    this.resolveSdk =
      options.resolveSdk ??
      (options.sdk !== undefined ? () => options.sdk ?? null : defaultResolveClaritySdk);
    this.getPlatformOs = options.getPlatformOs ?? (() => Platform.OS);
    this.getProjectId = options.getProjectId ?? defaultGetProjectId;
    this.getAppVersion = options.getAppVersion ?? defaultGetAppVersion;
  }

  /** Initialize Microsoft Clarity once when native bindings and Project ID are present. */
  initialize(explicitProjectId?: string): boolean {
    const projectId = sanitizeClarityValue(explicitProjectId ?? this.getProjectId());
    if (!projectId) {
      if (SUPPORTED_PLATFORMS.has(this.getPlatformOs())) {
        console.warn('[Clarity] Project ID is missing; analytics is disabled.');
      }
      return false;
    }

    if (this.initialized && this.activeProjectId === projectId) {
      return true;
    }

    if (!SUPPORTED_PLATFORMS.has(this.getPlatformOs())) {
      return false;
    }

    const nativeSdk = this.resolveSdk();
    if (!nativeSdk) {
      console.warn('[Clarity] Native SDK is unavailable; use an APK containing the Clarity module.');
      return false;
    }

    try {
      nativeSdk.initialize(projectId, { logLevel: typeof __DEV__ !== 'undefined' && __DEV__ ? 'Verbose' : 'Warning' });
      this.sdk = nativeSdk;
      this.initialized = true;
      this.activeProjectId = projectId;

      if (!this.sessionCallbackRegistered && typeof nativeSdk.setOnSessionStartedCallback === 'function') {
        this.sessionCallbackRegistered = nativeSdk.setOnSessionStartedCallback(() => {
          this.sessionReady = true;
          console.info('[Clarity] Session started.');
          this.applySessionMetadata();
          if (this.pendingScreenName) {
            this.sendScreenName(this.pendingScreenName);
            this.pendingScreenName = null;
          }
          for (const event of this.pendingEvents.splice(0)) {
            this.sendEvent(event);
          }
        });
      }
      if (!this.sessionCallbackRegistered) {
        console.warn('[Clarity] Could not register the session callback.');
      }
      return true;
    } catch (error) {
      console.warn('[Clarity] Initialization failed:', error);
      return false;
    }
  }

  /** Attach pseudonymous UID (no PII such as email or phone) to the active session. */
  setUserId(uid: string | null | undefined): boolean {
    const cleanUid = sanitizeClarityValue(uid);
    this.currentUserId = cleanUid;
    if (!cleanUid || !this.sessionReady || !this.sdk?.setCustomUserId) {
      return false;
    }

    try {
      void Promise.resolve(this.sdk.setCustomUserId(cleanUid)).catch(() => {});
      return true;
    } catch {
      return false;
    }
  }

  /** Set a non-PII custom tag for filtering sessions on the Clarity dashboard. */
  setTag(key: string, value: string): boolean {
    const cleanKey = sanitizeClarityValue(key);
    const cleanValue = sanitizeClarityValue(value);
    if (!cleanKey || !cleanValue || !this.sessionReady || !this.sdk?.setCustomTag) {
      return false;
    }

    try {
      void Promise.resolve(this.sdk.setCustomTag(cleanKey, cleanValue)).catch(() => {});
      return true;
    } catch {
      return false;
    }
  }

  /** Record Expo Router screen changes so Clarity splits heatmaps & recordings by screen. */
  trackScreen(pathname: string | null | undefined): boolean {
    const screenName = mapPathnameToScreenName(pathname);
    if (!screenName || (!this.initialized && !this.canQueueBeforeInitialization())) {
      return false;
    }

    if (screenName === this.lastScreenName) {
      return false;
    }

    this.lastScreenName = screenName;
    if (!this.sessionReady) {
      this.pendingScreenName = screenName;
      return true;
    }
    return this.sendScreenName(screenName);
  }

  private sendScreenName(screenName: string): boolean {
    try {
      void Promise.resolve(this.sdk!.setCurrentScreenName!(screenName))
        .then((accepted) => {
          if (accepted === false) console.warn('[Clarity] SDK rejected the screen name.');
        })
        .catch((error) => {
          console.warn('[Clarity] Could not set screen name:', error);
        });
      return true;
    } catch (error) {
      console.warn('[Clarity] Could not set screen name:', error);
      return false;
    }
  }

  /** Send a structured custom event name (no PII) for TrainWatch product funnels. */
  trackEvent(eventName: string, detail?: string): boolean {
    const cleanName = sanitizeClarityValue(eventName);
    if (!cleanName || (!this.initialized && !this.canQueueBeforeInitialization())) {
      return false;
    }

    const cleanDetail = sanitizeClarityValue(detail);
    const payload = cleanDetail
      ? `${cleanName}:${cleanDetail}`.slice(0, CLARITY_MAX_STRING_LEN)
      : cleanName;

    if (!this.sessionReady) {
      if (this.pendingEvents.length < 50) this.pendingEvents.push(payload);
      return true;
    }
    return this.sendEvent(payload);
  }

  private sendEvent(payload: string): boolean {
    try {
      void Promise.resolve(this.sdk!.sendCustomEvent!(payload))
        .then((accepted) => {
          if (accepted === false) console.warn('[Clarity] SDK rejected a custom event.');
        })
        .catch((error) => {
          console.warn('[Clarity] Could not send event:', error);
        });
      return true;
    } catch (error) {
      console.warn('[Clarity] Could not send event:', error);
      return false;
    }
  }

  /** Check whether Clarity initialized cleanly in the current runtime. */
  isInitialized(): boolean {
    return this.initialized;
  }

  private canQueueBeforeInitialization(): boolean {
    return SUPPORTED_PLATFORMS.has(this.getPlatformOs()) &&
      !!sanitizeClarityValue(this.getProjectId()) &&
      !!this.resolveSdk();
  }

  private applySessionMetadata(): void {
    const version = sanitizeClarityValue(this.getAppVersion());
    if (version) {
      this.setTag('app_version', version);
    }
    const platformOs = sanitizeClarityValue(this.getPlatformOs());
    if (platformOs) {
      this.setTag('platform', platformOs);
    }
    if (this.currentUserId) {
      this.setUserId(this.currentUserId);
    }
  }
}

export const analyticsService = new ClarityAnalyticsClient();
