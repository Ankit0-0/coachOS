import { Image } from 'expo-image';
import { useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Platform, Pressable, StyleSheet, View } from 'react-native';

import { DetailHeader } from '@/components/detail-header';
import { ScreenScaffold } from '@/components/screen-scaffold';
import { ThemedText } from '@/components/themed-text';
import { Card } from '@/components/ui/card';
import { Radii, ScreenPadding, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { ApiError, coachClientApi, type ClientPhoto, type ClientPhotoKind } from '@/lib/api';
import { describeError } from '@/lib/api-errors';
import { longDateLabel, shortDateLabel } from '@/lib/dates';
import { useOpenPhotoViewer } from '@/lib/photo-viewer';
import { SegmentedControl, screenListPadding, signedImageSource, type ViewerPhoto } from '@coachos/theme';

const FILTERS: { value: ClientPhotoKind; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'physique', label: 'Physique' },
  { value: 'meal', label: 'Meals' },
];

const EMPTY: Record<ClientPhotoKind, string> = {
  all: 'No photos yet. Physique updates and meal photos your client adds show up here.',
  physique: 'No physique photos yet.',
  meal: 'No meal photos yet.',
};

const PAGE_SIZE = 30;
const MIN_COLUMNS = 3;
/** On a wide screen, more columns rather than bigger tiles. */
const TILE_TARGET = 120;
const COLUMN_GAP = Spacing.two;

type Gallery = { photos: ClientPhoto[]; nextCursor: string | null };

function loadErrorMessage(error: unknown): string {
  if (error instanceof ApiError && error.status === 403) return 'This client isn’t on your roster any more.';
  return describeError(error);
}

function toViewerPhoto(photo: ClientPhoto): ViewerPhoto {
  const day = shortDateLabel(photo.date);
  return {
    id: photo.id,
    url: photo.url,
    title: photo.title,
    subtitle: longDateLabel(photo.date),
    accessibilityLabel: photo.kind === 'physique' ? `Physique update from ${day}, ${photo.title}` : `${photo.title}, ${day}`,
  };
}

/** Three across on a phone, more on a wide screen. */
function columnsFor(width: number): number {
  return Math.max(MIN_COLUMNS, Math.floor((width + COLUMN_GAP) / (TILE_TARGET + COLUMN_GAP)));
}

/** Every photo the client has sent, newest first, a page at a time. Read-only. */
export function ClientPhotosScreen() {
  const theme = useTheme();
  const openViewer = useOpenPhotoViewer();
  const params = useLocalSearchParams<{ clientId: string; name?: string; filter?: string }>();
  const clientId = params.clientId;
  const [filter, setFilter] = useState<ClientPhotoKind>(
    params.filter === 'physique' || params.filter === 'meal' ? params.filter : 'all',
  );
  const [gallery, setGallery] = useState<({ filter: ClientPhotoKind } & Gallery) | null>(null);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [width, setWidth] = useState(0);
  // Switching filter can outrun a page: only the latest request may land.
  const latestRequest = useRef(0);

  /** The first page for `kind`, replacing what's shown. */
  const loadFirst = useCallback(
    (kind: ClientPhotoKind) => {
      const request = ++latestRequest.current;
      return coachClientApi
        .listPhotos(clientId, { kind, limit: PAGE_SIZE })
        .then((page) => {
          if (request !== latestRequest.current) return;
          setGallery({ filter: kind, ...page });
          setError(null);
        })
        .catch((caught: unknown) => {
          if (request === latestRequest.current) setError(loadErrorMessage(caught));
        });
    },
    [clientId],
  );

  // Once per filter: coming back from the viewer keeps the loaded pages.
  useEffect(() => {
    void loadFirst(filter);
  }, [filter, loadFirst]);

  const shown = gallery?.filter === filter ? gallery : null;

  const loadMore = async () => {
    if (!shown?.nextCursor || isLoadingMore || error) return;
    const request = latestRequest.current;
    const before = shown.nextCursor;
    setIsLoadingMore(true);
    try {
      const page = await coachClientApi.listPhotos(clientId, { kind: filter, before, limit: PAGE_SIZE });
      if (request === latestRequest.current) {
        setGallery((current) =>
          current ? { filter: current.filter, photos: [...current.photos, ...page.photos], nextCursor: page.nextCursor } : current,
        );
      }
    } catch (caught) {
      if (request === latestRequest.current) setError(loadErrorMessage(caught));
    }
    setIsLoadingMore(false);
  };

  const refresh = async () => {
    setIsRefreshing(true);
    await loadFirst(filter);
    setIsRefreshing(false);
  };

  const selectFilter = (next: ClientPhotoKind) => {
    setError(null);
    setFilter(next);
  };

  const photos = shown?.photos ?? [];
  const contentWidth = Math.max(0, width - ScreenPadding * 2);
  const columns = columnsFor(contentWidth);
  const tile = Math.floor((contentWidth - COLUMN_GAP * (columns - 1)) / columns);

  const header = (
    <View style={styles.header}>
      <DetailHeader title="Photos" subtitle={params.name ?? ''} />
      <SegmentedControl options={FILTERS} value={filter} onChange={selectFilter} accessibilityLabel="Which photos" />
      {error ? (
        <ThemedText type="small" themeColor="danger">
          {error}
        </ThemedText>
      ) : null}
    </View>
  );

  let empty = null;
  if (!shown && !error) {
    empty = <ActivityIndicator color={theme.textSecondary} />;
  } else if (shown) {
    empty = (
      <Card>
        <ThemedText type="small" themeColor="textSecondary">
          {EMPTY[filter]}
        </ThemedText>
      </Card>
    );
  }

  return (
    <ScreenScaffold includeBottomTabInset wide scroll={false}>
      <View style={styles.fill} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
        {width > 0 ? (
          <FlatList
            // numColumns can't change on a mounted list.
            key={columns}
            data={photos}
            keyExtractor={(photo) => photo.id}
            numColumns={columns}
            columnWrapperStyle={styles.row}
            contentContainerStyle={[screenListPadding(true, 0), styles.list]}
            showsVerticalScrollIndicator={false}
            ListHeaderComponent={header}
            ListEmptyComponent={empty}
            ListFooterComponent={isLoadingMore ? <ActivityIndicator color={theme.textSecondary} /> : null}
            onEndReached={() => void loadMore()}
            onEndReachedThreshold={0.5}
            initialNumToRender={18}
            removeClippedSubviews={Platform.OS === 'android'}
            refreshing={isRefreshing}
            onRefresh={() => void refresh()}
            renderItem={({ item, index }) => (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={toViewerPhoto(item).accessibilityLabel}
                onPress={() => openViewer(photos.map(toViewerPhoto), index)}
                style={({ pressed }) => [styles.tile, { width: tile }, pressed && styles.pressed]}>
                <Image
                  source={signedImageSource(item.url)}
                  cachePolicy="disk"
                  contentFit="cover"
                  recyclingKey={item.id}
                  style={[styles.thumb, { width: tile, height: tile, backgroundColor: theme.surfaceInset, borderColor: theme.border }]}
                />
                <ThemedText type="smallBold" numberOfLines={1}>
                  {item.title}
                </ThemedText>
                <ThemedText type="meta">{shortDateLabel(item.date)}</ThemedText>
              </Pressable>
            )}
          />
        ) : null}
      </View>
    </ScreenScaffold>
  );
}

const styles = StyleSheet.create({
  fill: {
    flex: 1,
  },
  header: {
    gap: Spacing.threeHalf,
    paddingBottom: Spacing.threeHalf,
  },
  list: {
    rowGap: Spacing.three,
  },
  row: {
    columnGap: COLUMN_GAP,
  },
  tile: {
    gap: Spacing.half,
  },
  thumb: {
    borderRadius: Radii.sm,
    borderWidth: 1,
  },
  pressed: {
    opacity: 0.7,
  },
});
