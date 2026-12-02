import type { ConfigContext, ExpoConfig } from 'expo/config';

export default ({ config }: ConfigContext): ExpoConfig => {
  const iosClientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;
  return {
    ...config,
    name: config.name ?? 'TrainWatch',
    slug: config.slug ?? 'trainwatch',
    android: {
      ...config.android,
      googleServicesFile: process.env.GOOGLE_SERVICES_JSON ?? config.android?.googleServicesFile,
    },
    plugins: [
      ...(config.plugins ?? []),
      '@react-native-firebase/app',
      '@react-native-firebase/app-check',
      ...(iosClientId
        ? [[
            '@react-native-google-signin/google-signin',
            { iosUrlScheme: iosClientId.split('.').reverse().join('.') },
          ] as [string, { iosUrlScheme: string }]]
        : []),
    ],
    extra: {
      ...config.extra,
      ...(process.env.EXPO_PUBLIC_CLARITY_PROJECT_ID
        ? { clarityProjectId: process.env.EXPO_PUBLIC_CLARITY_PROJECT_ID.trim() }
        : {}),
    },
  };
};
