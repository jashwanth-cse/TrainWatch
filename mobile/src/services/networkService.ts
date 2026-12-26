import { Platform, AppState, type AppStateStatus } from 'react-native';
import * as Network from 'expo-network';
import * as IntentLauncher from 'expo-intent-launcher';

export interface NetworkStatus {
  isConnected: boolean;
  isInternetReachable: boolean;
  networkType?: string;
}

const CONNECTIVITY_PROBE_URL = 'https://connectivitycheck.gstatic.com/generate_204';
const FALLBACK_PROBE_URL = 'https://www.google.com/generate_204';
const PROBE_TIMEOUT_MS = 3500;

let cachedStatus: NetworkStatus = {
  isConnected: true,
  isInternetReachable: true,
};

type NetworkListener = (status: NetworkStatus) => void;
const listeners = new Set<NetworkListener>();
let networkSubscription: { remove(): void } | null = null;
let appStateSubscription: { remove(): void } | null = null;
let isMonitoring = false;
let pendingCheck: Promise<NetworkStatus> | null = null;

/**
 * Pings Google's captive portal / reachability endpoints (generate_204)
 * to verify genuine end-to-end internet connectivity.
 */
export async function pingInternetReachability(timeoutMs = PROBE_TIMEOUT_MS): Promise<boolean> {
  const tryUrl = async (url: string): Promise<boolean> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(url, {
        method: 'HEAD',
        cache: 'no-cache',
        signal: controller.signal,
      });
      clearTimeout(timer);
      return response.status === 204 || response.status === 200;
    } catch {
      clearTimeout(timer);
      return false;
    }
  };

  const primarySuccess = await tryUrl(CONNECTIVITY_PROBE_URL);
  if (primarySuccess) return true;

  return await tryUrl(FALLBACK_PROBE_URL);
}

/**
 * Checks current network connectivity and internet reachability.
 */
function publishStatus(status: NetworkStatus): NetworkStatus {
  const changed = cachedStatus.isConnected !== status.isConnected
    || cachedStatus.isInternetReachable !== status.isInternetReachable;
  cachedStatus = status;
  if (changed) notifyListeners(status);
  return status;
}

async function statusFromNative(state: Network.NetworkState): Promise<NetworkStatus> {
  const isConnected = state.isConnected === true;
  // Android reports validated internet connectivity here. Probe only when
  // the OS cannot determine reachability, rather than on every screen refresh.
  const isInternetReachable = !isConnected ? false
    : typeof state.isInternetReachable === 'boolean'
      ? state.isInternetReachable
      : await pingInternetReachability();
  return publishStatus({
    isConnected,
    isInternetReachable,
    networkType: state.type ? String(state.type) : undefined,
  });
}

async function readNetworkStatus(): Promise<NetworkStatus> {
  try {
    const state = await Network.getNetworkStateAsync();
    return await statusFromNative(state);
  } catch {
    // If the native module is unavailable, retain a direct reachability check.
    const isReachable = await pingInternetReachability();
    return publishStatus({
      isConnected: isReachable,
      isInternetReachable: isReachable,
    });
  }
}

export function checkNetworkStatus(): Promise<NetworkStatus> {
  if (pendingCheck) return pendingCheck;
  pendingCheck = readNetworkStatus().finally(() => { pendingCheck = null; });
  return pendingCheck;
}

/**
 * Returns the latest known network status synchronously.
 */
export function getCachedNetworkStatus(): NetworkStatus {
  return { ...cachedStatus };
}

/**
 * Opens the Android system network or Wi-Fi settings so users can toggle mobile data or Wi-Fi.
 */
export async function openNetworkSettings(): Promise<void> {
  if (Platform.OS !== 'android') return;

  try {
    // Android 10+ (API 29+) Quick Internet Connectivity Bottom Sheet Panel
    await IntentLauncher.startActivityAsync('android.settings.panel.action.INTERNET_CONNECTIVITY');
  } catch {
    try {
      // Fallback to Wireless & Network Settings
      await IntentLauncher.startActivityAsync(IntentLauncher.ActivityAction.WIRELESS_SETTINGS);
    } catch {
      try {
        // Fallback to Wi-Fi Settings
        await IntentLauncher.startActivityAsync(IntentLauncher.ActivityAction.WIFI_SETTINGS);
      } catch {
        // Fallback to Main Settings
        await IntentLauncher.startActivityAsync(IntentLauncher.ActivityAction.SETTINGS);
      }
    }
  }
}

function notifyListeners(status: NetworkStatus): void {
  for (const listener of listeners) {
    try {
      listener(status);
    } catch {
      // Prevent individual listener failures from crashing dispatcher
    }
  }
}

/**
 * Subscribe to network status updates. Automatically starts foreground monitoring.
 */
export function addNetworkListener(listener: NetworkListener): () => void {
  listeners.add(listener);
  // Send current cached state immediately
  listener(cachedStatus);

  if (!isMonitoring) {
    startNetworkMonitoring();
  }

  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      stopNetworkMonitoring();
    }
  };
}

function startNetworkMonitoring(): void {
  if (isMonitoring) return;
  isMonitoring = true;

  networkSubscription = Network.addNetworkStateListener((state) => {
    void statusFromNative(state);
  });

  void checkNetworkStatus();

  // Immediate check when app comes back to foreground (e.g. after toggling Wi-Fi in settings)
  appStateSubscription = AppState.addEventListener('change', (nextState: AppStateStatus) => {
    if (nextState === 'active') {
      void checkNetworkStatus();
    }
  });

}

function stopNetworkMonitoring(): void {
  networkSubscription?.remove();
  networkSubscription = null;
  appStateSubscription?.remove();
  appStateSubscription = null;
  isMonitoring = false;
}
