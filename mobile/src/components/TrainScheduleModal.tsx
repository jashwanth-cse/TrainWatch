import React, { useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Modal, Platform, Pressable, StatusBar, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Route, X } from 'lucide-react-native';
import { colors } from '../theme/tokens';
import { fetchTrainSchedule, type ScheduleStop, type TrainSchedule } from '../services/scheduleService';

interface Props {
  trainNo: string | null;
  sourceCode: string;
  destinationCode: string;
  onClose: () => void;
}

export const TrainScheduleModal: React.FC<Props> = ({ trainNo, sourceCode, destinationCode, onClose }) => {
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const [schedule, setSchedule] = useState<TrainSchedule | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!trainNo) return;
    let active = true;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    void Promise.resolve().then(async () => {
      if (!active) return;
      setLoading(true);
      setError(null);
      setSchedule(null);
      try {
        const result = await fetchTrainSchedule(trainNo, controller.signal);
        if (active) setSchedule(result);
      } catch (reason) {
        if (active) setError(
          controller.signal.aborted
            ? 'The schedule took too long to load. Please try again.'
            : reason instanceof TypeError
              ? 'No internet connection. Connect and try again.'
              : reason instanceof Error ? reason.message : 'Schedule unavailable.'
        );
      } finally {
        clearTimeout(timer);
        if (active) setLoading(false);
      }
    });
    return () => {
      active = false;
      controller.abort();
      clearTimeout(timer);
    };
  }, [trainNo, attempt]);

  const sourceIndex = schedule?.stops.findIndex((stop) => stop.stationCode.toUpperCase() === sourceCode.toUpperCase()) ?? -1;
  const destinationIndex = schedule?.stops.findIndex((stop, index) => index > sourceIndex && stop.stationCode.toUpperCase() === destinationCode.toUpperCase()) ?? -1;
  const hasJourney = sourceIndex >= 0 && destinationIndex > sourceIndex;
  const topGuard = Math.max(insets.top, Platform.OS === 'android' ? StatusBar.currentHeight ?? 0 : 0, 24) + 12;
  const sheetHeight = Math.max(240, Math.min(windowHeight * 0.82, windowHeight - topGuard - Math.max(insets.bottom, 12)));

  const renderStop = ({ item, index }: { item: ScheduleStop; index: number }) => {
    const isSource = hasJourney && index === sourceIndex;
    const isDestination = hasJourney && index === destinationIndex;
    const onJourney = hasJourney && index > sourceIndex && index < destinationIndex;
    const segmentOnJourney = hasJourney && index >= sourceIndex && index < destinationIndex;
    const role = isSource ? 'Board here' : isDestination ? 'Get off here' : '';
    return (
    <View style={[styles.stopRow, (isSource || isDestination) && styles.selectedStop]} accessibilityLabel={`${item.stationName}${role ? `, ${role}` : ''}, day ${item.day}${item.dayInferred ? ' inferred' : ''}, arrival ${item.arrivalTime ?? 'not applicable'}, departure ${item.departureTime ?? 'not applicable'}`}>
      <View style={styles.railColumn}>
        <View style={[styles.railDot, isSource && styles.sourceDot, isDestination && styles.destinationDot, onJourney && styles.journeyDot]} />
        {index < (schedule?.stops.length ?? 0) - 1 && <View style={[styles.railLine, segmentOnJourney && styles.journeyLine]} />}
      </View>
      <View style={styles.stopContent}>
        <Text style={styles.station}>{item.stationName} <Text style={styles.code}>{item.stationCode}</Text></Text>
        {role ? <Text style={[styles.role, isSource ? styles.sourceRole : styles.destinationRole]}>{role}</Text> : null}
        <Text style={styles.day}>Day {item.day}{item.dayInferred ? ' · inferred from stop order' : ''}{item.distanceKm !== null ? ` · ${item.distanceKm} km` : ''}</Text>
        <Text style={styles.times}>Arr {item.arrivalTime ?? '—'}     Dep {item.departureTime ?? '—'}</Text>
      </View>
    </View>
  );
  };

  return (
    <Modal visible={Boolean(trainNo)} transparent animationType="slide" statusBarTranslucent={false} navigationBarTranslucent={false} onRequestClose={onClose}>
      <View style={[styles.overlay, { paddingTop: topGuard }]}>
      <Pressable style={styles.scrim} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close train route" />
      <View style={[styles.page, { height: sheetHeight, paddingBottom: Math.max(insets.bottom, 12) }]}>
        <View style={styles.header}>
          <View style={styles.titleGroup}>
            <Route size={21} color={colors.primary} />
            <Text style={styles.title}>Train route</Text>
          </View>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close train route" style={styles.close}>
            <X size={23} color={colors.textPrimary} />
          </Pressable>
        </View>
        <Text style={styles.subtitle}>{schedule?.trainName || `Train ${trainNo ?? ''}`}</Text>
        {hasJourney ? <Text style={styles.journeySummary}>Your journey: {sourceCode.toUpperCase()} → {destinationCode.toUpperCase()}</Text> : null}
        <Text style={styles.note}>Scheduled stops and local station times. Day numbers start at the train’s origin, not your boarding station. Confirm timings before travel.</Text>
        {loading ? <View style={styles.state}><ActivityIndicator size="large" color={colors.primary} /><Text style={styles.stateText}>Loading route…</Text></View> :
          error ? <View style={styles.state}><Text style={styles.stateText}>{error}</Text><Pressable style={styles.retry} onPress={() => setAttempt((value) => value + 1)} accessibilityRole="button"><Text style={styles.retryText}>Try again</Text></Pressable></View> :
          schedule ? <FlatList
            data={schedule.stops}
            keyExtractor={(item, index) => `${item.stationCode}-${index}`}
            renderItem={renderStop}
            contentContainerStyle={styles.list}
            ListFooterComponent={schedule.hasInferredDays ? <Text style={styles.warning}>Some stops had inconsistent day labels from the schedule source. Inferred labels are marked above; verify them before booking.</Text> : undefined}
          /> : null}
      </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(10,30,74,0.38)' },
  scrim: { ...StyleSheet.absoluteFill },
  page: { backgroundColor: colors.background, paddingHorizontal: 20, borderTopLeftRadius: 24, borderTopRightRadius: 24, overflow: 'hidden', paddingTop: 12 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 52 },
  titleGroup: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  title: { fontSize: 24, fontWeight: '800', color: colors.textPrimary },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  subtitle: { fontSize: 16, fontWeight: '700', color: colors.brandNavy, marginTop: 8 },
  journeySummary: { color: colors.primaryDark, fontSize: 14, fontWeight: '700', marginTop: 8 },
  note: { fontSize: 13, lineHeight: 19, color: colors.textTertiary, marginTop: 8, marginBottom: 14 },
  list: { paddingTop: 8, paddingBottom: 22 },
  stopRow: { flexDirection: 'row', minHeight: 92 },
  railColumn: { width: 26, alignItems: 'center', paddingTop: 6 },
  railDot: { width: 11, height: 11, borderRadius: 6, borderWidth: 2, borderColor: colors.borderStrong, backgroundColor: '#fff' },
  sourceDot: { width: 15, height: 15, borderRadius: 8, borderWidth: 4, borderColor: colors.statusAvailable },
  destinationDot: { width: 15, height: 15, borderRadius: 8, borderWidth: 4, borderColor: colors.statusWl },
  journeyDot: { borderColor: colors.primary },
  railLine: { width: 2, flex: 1, backgroundColor: colors.borderStrong, marginTop: 4 },
  journeyLine: { width: 3, backgroundColor: colors.primary },
  selectedStop: { backgroundColor: colors.primaryLight, borderRadius: 10 },
  stopContent: { flex: 1, paddingBottom: 17, paddingLeft: 8 },
  station: { fontSize: 16, fontWeight: '700', color: colors.textPrimary },
  code: { fontSize: 13, color: colors.textSecondary },
  role: { fontSize: 12, fontWeight: '800', marginTop: 3 },
  sourceRole: { color: '#047857' },
  destinationRole: { color: '#B91C1C' },
  day: { fontSize: 12, color: colors.textTertiary, marginTop: 4 },
  times: { fontSize: 14, fontWeight: '600', color: colors.brandNavy, marginTop: 6 },
  state: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14 },
  stateText: { fontSize: 15, lineHeight: 21, color: colors.textSecondary, textAlign: 'center' },
  retry: { paddingHorizontal: 20, paddingVertical: 12, borderRadius: 12, backgroundColor: colors.primary },
  retryText: { color: '#fff', fontWeight: '700' },
  warning: { color: colors.textTertiary, fontSize: 12, lineHeight: 18, paddingVertical: 12 },
});
