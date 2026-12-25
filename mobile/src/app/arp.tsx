import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator, Alert, Modal, Pressable, ScrollView, StyleSheet, Text,
  TextInput, View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArrowLeft, Bell, ChevronDown, Trash2, X } from 'lucide-react-native';
import { DatePickerModal, formatDateForDisplay, formatDateToApi, parseApiDate } from '../components/DatePickerModal';
import { arpService, type ArpInput, type ArpPreview, type ArpReminder,
  type TrainDetails, type TrainStop, type TrainSuggestion } from '../services/arpService';
import { requestNotificationPermissionsAndRegisterDevice } from '../services/notificationService';
import { colors } from '../theme/tokens';

type StationField = 'source' | 'destination';
const DEFAULT_JOURNEY_DATE = formatDateToApi(new Date(Date.now() + 62 * 86400000));

export default function ArpScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [search, setSearch] = useState('');
  const [suggestions, setSuggestions] = useState<TrainSuggestion[]>([]);
  const [details, setDetails] = useState<TrainDetails | null>(null);
  const [source, setSource] = useState<TrainStop | null>(null);
  const [destination, setDestination] = useState<TrainStop | null>(null);
  const [travelClass, setTravelClass] = useState('');
  const [journeyDate, setJourneyDate] = useState(DEFAULT_JOURNEY_DATE);
  const [dateVisible, setDateVisible] = useState(false);
  const [stationField, setStationField] = useState<StationField | null>(null);
  const [preview, setPreview] = useState<ArpPreview | null>(null);
  const [reminders, setReminders] = useState<ArpReminder[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const loadReminders = async () => {
    try { setReminders(await arpService.list()); }
    catch { setError('Could not load reminders. Check your connection and retry.'); }
  };
  useEffect(() => {
    arpService.list().then(setReminders)
      .catch(() => setError('Could not load reminders. Check your connection and retry.'));
  }, []);
  useEffect(() => {
    if (details || search.trim().length < 2) return;
    let live = true;
    const timer = setTimeout(() => {
      arpService.suggest(search).then(items => { if (live) setSuggestions(items); })
        .catch(() => { if (live) setSuggestions([]); });
    }, 300);
    return () => { live = false; clearTimeout(timer); };
  }, [search, details]);

  const chooseTrain = async (item: TrainSuggestion) => {
    setBusy(true); setError(''); setSuggestions([]);
    try {
      const next = await arpService.details(item.number);
      setDetails(next); setSearch(`${next.train_number} · ${next.train_name}`);
      setSource(null); setDestination(null); setTravelClass(next.classes[0] || ''); setPreview(null);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not load train route.'); }
    finally { setBusy(false); }
  };
  const input = (): ArpInput | null => {
    if (!details || !source || !destination || !travelClass) return null;
    return { train_number: details.train_number, source: source.code,
      destination: destination.code, journey_date: formatDateToApi(parseApiDate(journeyDate))
        .split('-').reverse().join('-'), travel_class: travelClass };
  };
  const showPreview = async () => {
    const payload = input();
    if (!payload) { setError('Select a train, boarding stop, destination, and class.'); return; }
    setBusy(true); setError('');
    try { setPreview(await arpService.preview(payload)); }
    catch (cause) { setPreview(null); setError(cause instanceof Error ? cause.message : 'Could not check this journey.'); }
    finally { setBusy(false); }
  };
  const save = async () => {
    const payload = input(); if (!payload) return;
    setBusy(true); setError('');
    try {
      const permission = await requestNotificationPermissionsAndRegisterDevice();
      if (!permission.granted || permission.error) {
        setError('Allow notifications and connect to the internet before saving a reminder.'); return;
      }
      await arpService.create(payload);
      await loadReminders(); setPreview(null);
      Alert.alert('Reminder saved', 'We will notify you around the expected opening. Check IRCTC before booking.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not save the reminder.'); }
    finally { setBusy(false); }
  };
  const remove = (id: string) => Alert.alert('Remove reminder?', 'You will no longer receive this opening alert.', [
    { text: 'Keep', style: 'cancel' },
    { text: 'Remove', style: 'destructive', onPress: () => {
      arpService.remove(id).then(loadReminders).catch(() => setError('Could not remove the reminder.'));
    } },
  ]);

  return <View style={[styles.root, { paddingTop: insets.top }]}>
    <View style={styles.header}>
      <Pressable onPress={() => router.back()} accessibilityRole="button" accessibilityLabel="Go back" style={styles.back}>
        <ArrowLeft size={22} color={colors.textInverse} />
      </Pressable>
      <Text style={styles.headerTitle}>Booking opening alerts</Text>
    </View>
    <ScrollView contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + 28 }]} keyboardShouldPersistTaps="handled">
      <Text style={styles.intro}>Choose a train and journey. We’ll remind you when standard advance booking is expected to open.</Text>
      <Text style={styles.label}>Train name or number</Text>
      <TextInput value={search} onChangeText={value => { setSearch(value); setDetails(null); setPreview(null); setSuggestions([]); }}
        placeholder="Search train" style={styles.input} autoCorrect={false} accessibilityLabel="Train name or number" />
      {suggestions.map(item => <Pressable key={item.number} onPress={() => void chooseTrain(item)} style={styles.suggestion}>
        <Text style={styles.suggestionText}>{item.number} · {item.name}</Text>
      </Pressable>)}
      {details && <View style={styles.card}>
        <Text style={styles.trainTitle}>{details.train_name}</Text>
        <Text style={styles.muted}>{details.train_number} · {details.train_type || 'Type unknown'}</Text>
        {!details.supported && <Text style={styles.warning}>The standard 60-day opening rule is not verified for this train.</Text>}
        <Text style={styles.label}>Boarding stop</Text>
        <Pressable style={styles.select} onPress={() => setStationField('source')} accessibilityRole="button">
          <Text style={styles.selectText}>{source ? `${source.code} · ${source.name} (Day ${source.day})` : 'Choose boarding stop'}</Text><ChevronDown size={18} color={colors.textSecondary} />
        </Pressable>
        <Text style={styles.label}>Destination</Text>
        <Pressable style={styles.select} onPress={() => {
          if (source) setStationField('destination');
          else setError('Choose your boarding stop first.');
        }} accessibilityRole="button">
          <Text style={styles.selectText}>{destination ? `${destination.code} · ${destination.name} (Day ${destination.day})` : 'Choose destination'}</Text><ChevronDown size={18} color={colors.textSecondary} />
        </Pressable>
        <Text style={styles.label}>Travel class</Text>
        <View style={styles.classRow}>{details.classes.map(item => <Pressable key={item}
          onPress={() => { setTravelClass(item); setPreview(null); }}
          style={[styles.classChip, travelClass === item && styles.classChipSelected]}>
          <Text style={[styles.classText, travelClass === item && styles.classTextSelected]}>{item}</Text>
        </Pressable>)}</View>
        <Text style={styles.label}>Boarding date</Text>
        <Pressable style={styles.select} onPress={() => setDateVisible(true)} accessibilityRole="button">
          <Text style={styles.selectText}>{formatDateForDisplay(parseApiDate(journeyDate))}</Text><ChevronDown size={18} color={colors.textSecondary} />
        </Pressable>
        <Pressable style={[styles.button, busy && styles.disabled]} onPress={() => void showPreview()} disabled={busy || !details.supported}>
          <Text style={styles.buttonText}>Check opening date</Text>
        </Pressable>
      </View>}
      {busy && <ActivityIndicator color={colors.primary} style={styles.spinner} />}
      {!!error && <Text style={styles.error} accessibilityRole="alert">{error}</Text>}
      {preview && <View style={styles.card}>
        <Text style={styles.trainTitle}>Expected booking opening</Text>
        <Text style={styles.openDate}>{new Date(preview.expected_open_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })} IST</Text>
        <Text style={styles.muted}>{preview.message}</Text>
        <Text style={styles.muted}>Availability check: {preview.verification === 'already_open' ? 'Booking already visible' : preview.verification === 'unverified' ? 'Could not verify' : preview.verification === 'opening_passed_unconfirmed' ? 'Expected opening passed; booking not confirmed' : 'Not yet observed'}</Text>
        {preview.verification === 'not_observed' && <Pressable style={[styles.button, busy && styles.disabled]} onPress={() => void save()} disabled={busy}>
          <Text style={styles.buttonText}>Save reminder</Text>
        </Pressable>}
      </View>}
      <View style={styles.sectionHeading}><Bell size={20} color={colors.primary} /><Text style={styles.sectionTitle}>My opening alerts</Text></View>
      {reminders.length === 0 ? <Text style={styles.muted}>No booking opening reminders saved.</Text> : reminders.map(item =>
        <View key={item.id} style={styles.reminder}>
          <View style={styles.reminderInfo}><Text style={styles.trainTitle}>{item.trainName}</Text>
            <Text style={styles.muted}>{item.query.source} → {item.query.destination} · {item.query.travel_class} · {item.query.journey_date}</Text>
            <Text style={styles.muted}>Expected: {new Date(item.expectedOpenAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })} IST</Text>
            <Text style={styles.muted}>{item.status === 'completed' ? 'Booking status observed' : item.status === 'expired' ? 'Monitoring ended' : 'Monitoring'}</Text></View>
          <Pressable onPress={() => remove(item.id)} accessibilityRole="button" accessibilityLabel={`Remove ${item.trainName} reminder`} style={styles.delete}><Trash2 size={19} color={colors.error} /></Pressable>
        </View>)}
      <Text style={styles.footnote}>Booking times and seat status can change. A notification cannot guarantee a seat or delivery at an exact minute. Book only through IRCTC.</Text>
    </ScrollView>
    <DatePickerModal visible={dateVisible} selectedApiDate={journeyDate} onClose={() => setDateVisible(false)} onSelect={item => { setJourneyDate(item.apiFormat); setPreview(null); setDateVisible(false); }} />
    <Modal visible={stationField !== null} transparent animationType="slide" onRequestClose={() => setStationField(null)}>
      <View style={[styles.modal, { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 12 }]}>
        <View style={styles.modalHeading}><Text style={styles.sectionTitle}>Choose {stationField === 'source' ? 'boarding stop' : 'destination'}</Text><Pressable onPress={() => setStationField(null)} accessibilityRole="button" accessibilityLabel="Close stops"><X size={23} color={colors.textPrimary} /></Pressable></View>
        <ScrollView>{details?.stops.filter((_, index) => stationField === 'source' || !source || index > details.stops.indexOf(source)).map((stop, index) => <Pressable key={`${stop.code}-${index}`} style={styles.stop} onPress={() => {
          if (stationField === 'source') { setSource(stop); setDestination(null); }
          else setDestination(stop);
          setPreview(null); setStationField(null);
        }}><Text style={styles.suggestionText}>{stop.code} · {stop.name}</Text><Text style={styles.muted}>Day {stop.day}</Text></Pressable>)}</ScrollView>
      </View>
    </Modal>
  </View>;
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  header: { minHeight: 64, backgroundColor: colors.primaryDark, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16 },
  back: { width: 44, height: 44, justifyContent: 'center' },
  headerTitle: { color: colors.textInverse, fontSize: 21, fontWeight: '700' },
  body: { padding: 18, gap: 12 },
  intro: { color: colors.textSecondary, fontSize: 15, lineHeight: 23, marginBottom: 4 },
  label: { color: colors.textPrimary, fontSize: 14, fontWeight: '700', marginTop: 8 },
  input: { minHeight: 50, borderWidth: 1, borderColor: colors.borderStrong, borderRadius: 12, paddingHorizontal: 14, color: colors.textPrimary, backgroundColor: '#fff', fontSize: 16 },
  suggestion: { padding: 14, borderWidth: 1, borderColor: colors.borderSubtle, backgroundColor: '#fff', borderRadius: 10 },
  suggestionText: { color: colors.textPrimary, fontSize: 15, fontWeight: '600' },
  card: { backgroundColor: '#fff', borderRadius: 16, borderWidth: 1, borderColor: colors.borderSubtle, padding: 16, gap: 10, marginTop: 8 },
  trainTitle: { color: colors.textPrimary, fontSize: 17, fontWeight: '700' },
  muted: { color: colors.textSecondary, fontSize: 13, lineHeight: 19 },
  warning: { color: '#9A3412', backgroundColor: '#FFF7ED', padding: 10, borderRadius: 8, fontSize: 13 },
  select: { minHeight: 48, borderWidth: 1, borderColor: colors.borderStrong, borderRadius: 10, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  selectText: { color: colors.textPrimary, fontSize: 14, flexShrink: 1 },
  classRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  classChip: { borderWidth: 1, borderColor: colors.borderStrong, borderRadius: 20, paddingHorizontal: 14, paddingVertical: 9 },
  classChipSelected: { backgroundColor: colors.primary, borderColor: colors.primary },
  classText: { color: colors.textPrimary, fontWeight: '600' },
  classTextSelected: { color: '#fff' },
  button: { backgroundColor: colors.primary, minHeight: 50, borderRadius: 12, justifyContent: 'center', alignItems: 'center', marginTop: 8 },
  disabled: { opacity: 0.5 }, buttonText: { color: '#fff', fontWeight: '700', fontSize: 15 },
  spinner: { marginVertical: 10 }, error: { color: colors.error, fontSize: 14, lineHeight: 20 },
  openDate: { color: colors.primaryDark, fontSize: 19, fontWeight: '700' },
  sectionHeading: { flexDirection: 'row', gap: 8, alignItems: 'center', marginTop: 18 },
  sectionTitle: { color: colors.textPrimary, fontSize: 19, fontWeight: '700' },
  reminder: { backgroundColor: '#fff', borderRadius: 12, padding: 14, flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: colors.borderSubtle },
  reminderInfo: { flex: 1, gap: 4 }, delete: { width: 44, height: 44, justifyContent: 'center', alignItems: 'center' },
  footnote: { color: colors.textSecondary, fontSize: 12, lineHeight: 18, marginTop: 12 },
  modal: { flex: 1, backgroundColor: '#fff', paddingHorizontal: 18 },
  modalHeading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingBottom: 14, borderBottomWidth: 1, borderColor: colors.borderSubtle },
  stop: { paddingVertical: 14, borderBottomWidth: 1, borderColor: colors.borderSubtle },
});
