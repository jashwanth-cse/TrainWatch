/** Native App Check provider for release-signed GitHub APKs. */

import { getApp } from '@react-native-firebase/app';
import { getToken, initializeAppCheck, type AppCheck } from '@react-native-firebase/app-check';

let appCheck: AppCheck | null = null;

export async function getAppCheckToken(): Promise<string> {
  appCheck ??= initializeAppCheck(getApp(), {
    provider: {
      providerOptions: {
        android: { provider: __DEV__ ? 'debug' : 'playIntegrity' },
        apple: { provider: __DEV__ ? 'debug' : 'appAttestWithDeviceCheckFallback' },
      },
    },
    isTokenAutoRefreshEnabled: true,
  });
  return (await getToken(appCheck)).token;
}
