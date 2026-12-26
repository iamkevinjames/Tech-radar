import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useState } from 'react';
import {
  Alert, AppState, FlatList, Linking, Pressable, RefreshControl, ScrollView, Share,
  StyleSheet, Text, useColorScheme, View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { FEED_URL } from './config';
import { getPushToken } from './push';

type Item = {
  id: string; title: string; summary: string; url: string; published: string;
  source: string; category: string; kind: 'vulnerability' | 'feature'; critical: boolean;
};
type Feed = { updatedAt: string; failed: string[]; items: Item[] };

const KINDS = { all: 'All', vulnerability: 'Security', feature: 'Features' };
const CATEGORIES = { all: 'Every topic', ai: 'AI', os: 'OS and browsers', cloud: 'Cloud and DevOps', languages: 'Languages', other: 'Other' };

const open = (url: unknown) => {
  if (typeof url === 'string' && /^https?:\/\//i.test(url)) Linking.openURL(url).catch(() => {});
};

function Chips({ options, value, onChange, fg }: {
  options: Record<string, string>; value: string; onChange: (v: string) => void; fg: string;
}) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipRow}>
      {Object.entries(options).map(([key, label]) => (
        <Pressable key={key} onPress={() => onChange(key)} accessibilityRole="button"
          accessibilityState={{ selected: value === key }}
          style={[styles.chip, value === key && styles.chipOn]}>
          <Text style={{ color: value === key ? '#fff' : fg }}>{label}</Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

function Screen() {
  const dark = useColorScheme() === 'dark';
  const fg = dark ? '#f2f2f2' : '#161616';
  const muted = dark ? '#a0a0a0' : '#666';
  const [feed, setFeed] = useState<Feed | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [kind, setKind] = useState('all');
  const [category, setCategory] = useState('all');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`${FEED_URL}?t=${Date.now()}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data: Feed = await res.json();
      setFeed(data);
      setError('');
      await AsyncStorage.setItem('feed', JSON.stringify(data));
    } catch (e) {
      setError(`Could not refresh: ${e instanceof Error ? e.message : e}`);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    AsyncStorage.getItem('feed')
      .then((s) => { if (s) setFeed((current) => current ?? JSON.parse(s)); })
      .catch(() => {});
    load();
    const state = AppState.addEventListener('change', (s) => { if (s === 'active') load(); });
    return () => state.remove();
  }, [load]);

  // Opens the article when a notification is tapped, including from a closed app.
  const tapped = Notifications.useLastNotificationResponse();
  useEffect(() => {
    if (tapped) open(tapped.notification.request.content.data?.url);
  }, [tapped]);

  useEffect(() => { getPushToken().catch(() => {}); }, []);

  const shareToken = async () => {
    try {
      await Share.share({ message: await getPushToken() });
    } catch (e) {
      Alert.alert('Alerts not ready', e instanceof Error ? e.message : String(e));
    }
  };

  const items = (feed?.items ?? []).filter(
    (i) => (kind === 'all' || i.kind === kind) && (category === 'all' || i.category === category),
  );

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: dark ? '#101010' : '#fff' }]}>
      <StatusBar style="auto" />
      <View style={styles.header}>
        <Text style={[styles.heading, { color: fg }]}>Tech Radar</Text>
        <Pressable onPress={shareToken} accessibilityRole="button">
          <Text style={styles.link}>Set up alerts</Text>
        </Pressable>
      </View>
      <View><Chips options={KINDS} value={kind} onChange={setKind} fg={fg} /></View>
      <View><Chips options={CATEGORIES} value={category} onChange={setCategory} fg={fg} /></View>
      {!!error && <Text style={styles.error}>{error}</Text>}
      {!!feed?.failed.length && (
        <Text style={[styles.note, { color: muted }]}>Sources not responding: {feed.failed.join(', ')}</Text>
      )}
      <FlatList
        data={items}
        keyExtractor={(i) => i.id}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}
        ListEmptyComponent={<Text style={[styles.note, { color: muted }]}>{loading ? 'Loading…' : 'Nothing here yet.'}</Text>}
        renderItem={({ item }) => (
          <Pressable onPress={() => open(item.url)} style={styles.card} accessibilityRole="link">
            <Text style={[styles.meta, { color: item.critical ? '#d93025' : muted }]}>
              {item.critical ? 'CRITICAL · ' : ''}{item.source} · {new Date(item.published).toLocaleDateString()}
            </Text>
            <Text style={[styles.title, { color: fg }]}>{item.title}</Text>
            {!!item.summary && <Text numberOfLines={2} style={{ color: muted }}>{item.summary}</Text>}
          </Pressable>
        )}
      />
    </SafeAreaView>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <Screen />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16 },
  heading: { fontSize: 26, fontWeight: '700' },
  link: { color: '#2f6fed', fontWeight: '600' },
  chipRow: { paddingHorizontal: 12, marginBottom: 8 },
  chip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 18, borderWidth: 1, borderColor: '#8886', marginHorizontal: 4 },
  chipOn: { backgroundColor: '#2f6fed', borderColor: '#2f6fed' },
  card: { paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: '#8886', gap: 4 },
  meta: { fontSize: 12, fontWeight: '600' },
  title: { fontSize: 16, fontWeight: '600' },
  error: { color: '#d93025', paddingHorizontal: 16, paddingBottom: 4 },
  note: { paddingHorizontal: 16, paddingVertical: 8 },
});
