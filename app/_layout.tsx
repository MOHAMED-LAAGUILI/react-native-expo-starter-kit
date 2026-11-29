import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
} from '@expo-google-fonts/inter';
import { PortalHost } from '@rn-primitives/portal';
import * as Font from 'expo-font';
import { NavigationBar } from 'expo-navigation-bar';
import { ErrorBoundary as ExpoErrorBoundary, Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { useEffect, useState } from 'react';
import { useColorScheme, View } from 'react-native';

import { ToastContainer } from 'react-native-toast-message-ts';

import { Loading } from '@/components/common/loading';
import { AppProviders } from '@/components/layout/app-providers';
import { NavigationBarBackdrop } from '@/components/layout/navigation-bar-backdrop';
import { Text } from '@/components/ui';
import { setupI18n } from '@/i18n';
import {
  useAuthStore,
  useOnboardingStore,
  useThemeStore,
} from '@/store';
import { isAndroid } from '@/utils/platform';

import '../src/style/global.css';

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [isReady, setIsReady] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  const themeMode = useThemeStore(s => s.mode);
  const systemScheme = useColorScheme();

  useEffect(() => {
    Promise.all([
      Font.loadAsync({
        Inter_400Regular,
        Inter_500Medium,
        Inter_600SemiBold,
        Inter_700Bold,
      }),
      setupI18n(),
      useAuthStore.getState().hydrate(),
      useThemeStore.getState().hydrate(),
      useOnboardingStore.getState().hydrate(),
    ])
      .catch((e) => {
        console.error('Startup Error:', e);
        setError(e as Error);
      })
      .finally(() => {
        setIsReady(true);
      });
  }, []);

  useEffect(() => {
    if (isReady) {
      void SplashScreen.hideAsync().catch(() => { });
    }
  }, [isReady]);

  useEffect(() => {
    const isDark = themeMode === 'system' ? systemScheme === 'dark' : themeMode === 'dark';
    const bg = isDark ? '#000000' : '#ffffff';

    SystemUI.setBackgroundColorAsync(bg).catch(() => { });

    if (isAndroid) {
      NavigationBar.setStyle(isDark ? 'light' : 'dark');
    }
  }, [themeMode, systemScheme]);

  // Native keeps the splash screen up until `isReady`, so this only shows on
  // web, which has no splash: a spinner instead of an empty page.
  if (!isReady) {
    return <Loading />;
  }

  if (error) {
    return (
      <AppProviders>
        <View className="bg-background flex-1 items-center justify-center p-8">
          <Text variant="h3" className="text-destructive">Startup Error</Text>
          <Text variant="body" className="text-muted-foreground mt-2 text-center">
            {error.message}
          </Text>
        </View>
      </AppProviders>
    );
  }

  return (
    <AppProviders>
      <StatusBar animated style="auto" />
      <Stack screenOptions={{ headerShown: false }} />
      <NavigationBarBackdrop />
      <ToastContainer />
      <PortalHost />
    </AppProviders>
  );
}

(RootLayout as any).ErrorBoundary = ExpoErrorBoundary;
