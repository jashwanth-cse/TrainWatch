/** Credentials for calls to the TrainWatch API. */

import { signInAnonymously } from 'firebase/auth';
import { getFirebaseAuth } from './firebaseClient';
import { getAppCheckToken } from './appCheckToken';

let signInPromise: Promise<void> | null = null;

export async function getFirebaseUser() {
  const auth = getFirebaseAuth();
  await auth.authStateReady();
  if (!auth.currentUser) {
    signInPromise ??= signInAnonymously(auth).then(() => {}).finally(() => {
      signInPromise = null;
    });
    await signInPromise;
  }
  if (!auth.currentUser) throw new Error('Unable to start a secure session. Please retry.');
  return auth.currentUser;
}

export async function getApiCredentials(): Promise<Record<string, string>> {
  const user = await getFirebaseUser();
  const [idToken, appCheckToken] = await Promise.all([user.getIdToken(), getAppCheckToken()]);
  if (!idToken || !appCheckToken) throw new Error('App verification failed. Please retry.');
  return {
    Authorization: `Bearer ${idToken}`,
    'X-Firebase-AppCheck': appCheckToken,
  };
}
