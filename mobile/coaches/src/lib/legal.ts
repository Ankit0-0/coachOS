import * as WebBrowser from 'expo-web-browser';
import { Platform } from 'react-native';

import { WEBSITE_URL } from '@/constants/links';

/** The legal pages; coachfolio.in when the build doesn't name the site. */
const SITE = WEBSITE_URL ?? 'https://coachfolio.in';

/** Both stores require these to be reachable from inside the app. */
export const PRIVACY_URL = `${SITE}/privacy/`;
export const TERMS_URL = `${SITE}/terms/`;

/** In-app browser on a phone; a new tab on web. */
export function openLegalPage(url: string): void {
  if (Platform.OS === 'web') {
    window.open(url, '_blank', 'noopener');
    return;
  }
  void WebBrowser.openBrowserAsync(url);
}
