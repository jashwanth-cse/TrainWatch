import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { Stack, usePathname, useRouter } from 'expo-router';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { AuthProvider, useAuth } from '../services/AuthContext';
import { analyticsService } from '../services/analyticsService';
import { SplashScreen } from '../components/SplashScreen';
import { initBackendWarmup } from '../services/backendWarmupService';
import { checkNetworkStatus } from '../services/networkService';
import {
  initializeNotificationChannel,
  checkNotificationPermission,
  requestNotificationPermissionsAndRegisterDevice,
  extractAlertNotificationTarget,
  type AlertNotificationTarget,
} from '../services/notificationService';
import {
  checkForAppUpdate,
  checkPostUpdateToast,
  dismissUpdate,
  downloadAndInstallApk,
  type AppReleaseInfo,
} from '../services/updateService';
import { UpdatePromptModal } from '../components/UpdatePromptModal';
import { UpdateToast } from '../components/UpdateToast';

const AppNavigator: React.FC = () => {
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="index" />
      <Stack.Screen name="home" />
      <Stack.Screen name="results" />
      <Stack.Screen name="alerts" />
      <Stack.Screen name="arp" />
      <Stack.Screen name="smart-routes" />
      <Stack.Screen name="privacy" />
      <Stack.Screen name="data-use" />
      <Stack.Screen name="delete-data" />
      <Stack.Screen name="help" />
    </Stack>
  );
};

const AppContent: React.FC = () => {
  const router = useRouter();
  const pathname = usePathname();
  const { isLoading, user } = useAuth();
  const [showSplash, setShowSplash] = useState(true);
  const handleAnimationComplete = useCallback(() => setShowSplash(false), []);
  const handledNotificationIdsRef = useRef<Set<string>>(new Set());
  const lastNotificationSyncRef = useRef(0);
  const notificationSyncInFlightRef = useRef(false);

  useEffect(() => {
    if (!user?.uid) return;
    // A newly created anonymous account must register this phone immediately.
    lastNotificationSyncRef.current = 0;
    let active = true;
    const syncToken = async () => {
      if (
        !active ||
        notificationSyncInFlightRef.current ||
        Date.now() - lastNotificationSyncRef.current < 10 * 60 * 1000
      ) return;
      notificationSyncInFlightRef.current = true;
      try {
        if (!(await checkNotificationPermission())) return;
        const result = await requestNotificationPermissionsAndRegisterDevice();
        if (result.token && !result.error) {
          lastNotificationSyncRef.current = Date.now();
        } else if (result.error) {
          console.warn('[Notifications] Device registration needs retry:', result.error);
        }
      } catch (error) {
        console.warn('[Notifications] Device registration needs retry:', error);
      } finally {
        notificationSyncInFlightRef.current = false;
      }
    };
    void syncToken();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void syncToken();
    });
    return () => {
      active = false;
      subscription.remove();
    };
  }, [user?.uid]);

  useEffect(() => {
    if (user?.uid) {
      analyticsService.setUserId(user.uid);
    }
  }, [user?.uid]);

  useEffect(() => {
    analyticsService.trackScreen(pathname);
  }, [pathname]);

  const openAlertFromNotification = useCallback(
    (target: AlertNotificationTarget | null) => {
      if (!target || handledNotificationIdsRef.current.has(target.responseId)) {
        return;
      }
      handledNotificationIdsRef.current.add(target.responseId);
      analyticsService.trackEvent('notification_alert_opened');
      setShowSplash(false);
      router.push({
        pathname: '/alerts',
        params: {
          highlightWatchId: target.watchId,
          highlightAt: String(Date.now()),
        },
      });
    },
    [router]
  );

  const openNotification = useCallback((response: Notifications.NotificationResponse | null | undefined) => {
    const data = response?.notification?.request?.content?.data as Record<string, unknown> | undefined;
    if (data?.type === 'arp_reminder' && data?.screen === '/arp') {
      const id = String(response?.notification?.request?.identifier || 'arp');
      if (handledNotificationIdsRef.current.has(id)) return;
      handledNotificationIdsRef.current.add(id);
      setShowSplash(false);
      router.push('/arp');
      return;
    }
    openAlertFromNotification(extractAlertNotificationTarget(response));
  }, [openAlertFromNotification, router]);

  // In-app update state
  const currentVersion = Constants.expoConfig?.version || '1.0.0';
  const [updateRelease, setUpdateRelease] = useState<AppReleaseInfo | null>(null);
  const [showUpdateModal, setShowUpdateModal] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState(0);
  const [bytesWritten, setBytesWritten] = useState(0);
  const [totalBytes, setTotalBytes] = useState(0);
  const [updateError, setUpdateError] = useState<string | null>(null);

  // Post-update confirmation toast state
  const [showToast, setShowToast] = useState(false);
  const [toastVersion, setToastVersion] = useState(currentVersion);

  useEffect(() => {
    let isMounted = true;
    if (typeof Notifications?.getLastNotificationResponseAsync === 'function') {
      Notifications.getLastNotificationResponseAsync()
        .then((response) => {
          if (isMounted) {
            openNotification(response);
          }
        })
        .catch(() => {});
    }

    const subscription =
      typeof Notifications?.addNotificationResponseReceivedListener === 'function'
        ? Notifications.addNotificationResponseReceivedListener((response) => {
            openNotification(response);
          })
        : null;

    return () => {
      isMounted = false;
      subscription?.remove?.();
    };
  }, [openNotification]);

  useEffect(() => {
    // Proactively verify internet reachability on startup via Google captive portal
    checkNetworkStatus().catch(() => {});

    // Check for post-update toast banner
    checkPostUpdateToast(currentVersion)
      .then((res) => {
        if (res.isNewVersion) {
          setToastVersion(res.currentVersion);
          setShowToast(true);
          analyticsService.trackEvent('app_update_completed', res.currentVersion);
        }
      })
      .catch(() => {});

    // Check for newer releases on GitHub
    checkForAppUpdate({ currentVersion })
      .then((res) => {
        if (res.hasUpdate && res.release && !res.isDismissed) {
          setUpdateRelease(res.release);
          setShowUpdateModal(true);
        }
      })
      .catch(() => {});
  }, [currentVersion]);

  const handleDismissUpdate = useCallback(() => {
    setShowUpdateModal(false);
    if (updateRelease) {
      dismissUpdate(updateRelease.version).catch(() => {});
    }
  }, [updateRelease]);

  const handleStartUpdate = useCallback(async () => {
    if (!updateRelease) return;
    analyticsService.trackEvent('app_update_started', updateRelease.version);
    setIsDownloading(true);
    setUpdateError(null);
    setDownloadProgress(0);
    setBytesWritten(0);
    setTotalBytes(0);

    const result = await downloadAndInstallApk(
      updateRelease.apkDownloadUrl,
      (progress, total, written) => {
        setDownloadProgress(progress);
        setTotalBytes(total);
        setBytesWritten(written);
      }
    );

    if (!result.success) {
      setIsDownloading(false);
      setUpdateError(result.error || 'Failed to install update');
    }
  }, [updateRelease]);

  return (
    <>
      <AppNavigator />
      {showSplash && (
        <SplashScreen
          readyToDismiss={!isLoading}
          onAnimationComplete={handleAnimationComplete}
        />
      )}
      <UpdatePromptModal
        visible={showUpdateModal && !showSplash}
        release={updateRelease}
        currentVersion={currentVersion}
        onDismiss={handleDismissUpdate}
        onUpdate={handleStartUpdate}
        isDownloading={isDownloading}
        downloadProgress={downloadProgress}
        bytesWritten={bytesWritten}
        totalBytes={totalBytes}
        errorMessage={updateError}
      />
      <UpdateToast
        visible={showToast && !showSplash}
        version={toastVersion}
        onDismiss={() => setShowToast(false)}
      />
    </>
  );
};

/** Provides device identity, smooth splash transition, and routes for TrainWatch. */
export default function RootLayout() {
  useEffect(() => {
    analyticsService.initialize();
    const unsubscribe = initBackendWarmup();
    initializeNotificationChannel().catch(() => {});
    return unsubscribe;
  }, []);

  return (
    <SafeAreaProvider>
      <AuthProvider>
        <AppContent />
      </AuthProvider>
    </SafeAreaProvider>
  );
}
