import type { ImageSource } from 'expo-image';

/**
 * An expo-image source for a signed URL from the API. Cached by the URL
 * without its query string, so a fresh signature of the same object hits
 * the cache instead of downloading the photo again.
 */
export function signedImageSource(url: string): ImageSource {
  return { uri: url, cacheKey: url.split('?')[0] };
}
