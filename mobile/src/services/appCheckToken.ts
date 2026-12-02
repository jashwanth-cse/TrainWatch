/** Web App Check provider, used only when a reCAPTCHA site key is configured. */

import { getToken, initializeAppCheck, ReCaptchaV3Provider, type AppCheck } from 'firebase/app-check';
import { getFirebaseApp } from './firebaseApp';

let appCheck: AppCheck | null = null;

export async function getAppCheckToken(): Promise<string> {
  const siteKey = process.env.EXPO_PUBLIC_APPCHECK_RECAPTCHA_SITE_KEY;
  if (!siteKey) throw new Error('Web app verification is not configured.');
  appCheck ??= initializeAppCheck(getFirebaseApp(), {
    provider: new ReCaptchaV3Provider(siteKey),
    isTokenAutoRefreshEnabled: true,
  });
  return (await getToken(appCheck)).token;
}
