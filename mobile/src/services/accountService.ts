import { getApiCredentials } from './apiCredentials';
import { getTrainWatchApiBaseUrl } from './watchService';

/** Delete the current verified Firebase identity and its TrainWatch data. */
export async function deleteMyData(): Promise<void> {
  const baseUrl = getTrainWatchApiBaseUrl();
  if (!baseUrl) throw new Error('TrainWatch is unavailable. Please try again later.');
  const response = await fetch(`${baseUrl}/api/v1/users/me`, {
    method: 'DELETE',
    headers: await getApiCredentials(),
  });
  if (response.status !== 204) {
    throw new Error('We could not finish deleting your data. Please try again or contact support.');
  }
}
