// First: error reporting has to be running before anything else can fail.
import { Sentry, useNavigationBreadcrumbs } from '@/lib/sentry';

import {
  FontAssets,
  PhoneColumn,
  ThemeProvider as AppearanceProvider,
  ThemedStatusBar,
  navigationColors,
  useAppearance,
  useDesktopLayout,
  useTheme,
} from '@coachos/theme';
import { useFonts } from 'expo-font';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider, usePathname, useRouter } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useMemo } from 'react';

import { ErrorFallback } from '@/components/error-fallback';
import { NotificationsBridge } from '@/components/notifications-bridge';
import { AuthProvider, useAuth } from '@/contexts/auth';
import { InboxProvider } from '@/lib/inbox';
import { gateFor, redirectFor } from '@/lib/age-gate';

SplashScreen.preventAutoHideAsync();

// Web: Google's sign-in popup lands on `/`; hand its result back before the auth redirect moves it.
WebBrowser.maybeCompleteAuthSession();

function RootLayoutNav() {
  const { user, isLoading } = useAuth();
  // Signed out, held at the 18+ check, or in the app.
  const gate = gateFor(user);
  const { scheme, ready: appearanceReady } = useAppearance();
  const theme = useTheme();
  const router = useRouter();
  const pathname = usePathname();
  const isDesktop = useDesktopLayout();
  useNavigationBreadcrumbs();

  // Every text style names one of these families directly, so rendering before
  // they resolve would flash the system font. The stored appearance gates too,
  // or a dark-mode user would see a frame of the light theme.
  const [fontsLoaded] = useFonts(FontAssets);

  const isReady = !isLoading && fontsLoaded && appearanceReady;

  const navigationTheme = useMemo(() => {
    const base = scheme === 'dark' ? DarkTheme : DefaultTheme;
    return { ...base, colors: { ...base.colors, ...navigationColors(theme) } };
  }, [scheme, theme]);

  // Keep the splash screen up until the session, fonts and appearance are ready.
  useEffect(() => {
    if (isReady) {
      SplashScreen.hideAsync();
    }
  }, [isReady]);

  // Keep the user on the right side of the auth wall and the age check. This
  // is what advances the route after sign in/up and after restore, on native
  // and web alike (on web the URL itself must change, since routing is path-based).
  useEffect(() => {
    if (!isReady) return;
    const target = redirectFor(gate, pathname);
    if (target) router.replace(target);
  }, [isReady, gate, pathname, router]);

  if (!isReady) {
    // Splash is still visible — render nothing to avoid a flash of the wrong
    // screen, or of the wrong typeface.
    return null;
  }

  return (
    <ThemeProvider value={navigationTheme}>
      <ThemedStatusBar />
      <NotificationsBridge />
      {/* In the app on a desktop browser, the sidebar layout in app-tabs.web takes the full width. */}
      <PhoneColumn enabled={!(isDesktop && gate === 'app')}>
        <Stack screenOptions={{ headerShown: false }}>
          {gate === 'app' ? (
            <Stack.Screen name="(tabs)" />
          ) : gate === 'confirm-age' ? (
            <Stack.Screen name="confirm-age" />
          ) : (
            <Stack.Screen name="auth" />
          )}
          {/* Over the tabs, with the page still showing behind its dark backdrop. */}
          <Stack.Screen name="photo-viewer" options={{ presentation: 'transparentModal', animation: 'fade' }} />
        </Stack>
      </PhoneColumn>
    </ThemeProvider>
  );
}

function RootLayout() {
  return (
    // A render error anywhere below shows a recoverable screen instead of a
    // blank one, and is reported to Sentry on the way.
    <AppearanceProvider storageKey="coachos.coach.appearance">
      <Sentry.ErrorBoundary fallback={({ resetError }) => <ErrorFallback resetError={resetError} />}>
        <AuthProvider>
          <InboxProvider>
            <RootLayoutNav />
          </InboxProvider>
        </AuthProvider>
      </Sentry.ErrorBoundary>
    </AppearanceProvider>
  );
}

// wrap() adds tap breadcrumbs ("crashed after tapping X") and ties the root to
// Sentry's native crash and session reporting.
export default Sentry.wrap(RootLayout);
