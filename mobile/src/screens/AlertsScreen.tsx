import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  FlatList,
  RefreshControl,
  ActivityIndicator,
  Alert,
  Modal,
  TextInput,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { colors, radius, spacing } from '../theme/tokens';
import {
  watchService,
  WatchRecord,
  WatchCondition,
} from '../services/watchService';
import { fetchLiveAvailability } from '../services/trainService';
import { getStationName } from '../services/stationService';
import { analyticsService } from '../services/analyticsService';
import { NoInternetView } from '../components/NoInternetView';
import { checkNetworkStatus } from '../services/networkService';
import {
  ArrowLeft,
  Bell,
  BellOff,
  RefreshCw,
  Trash2,
  Pause,
  Play,
  CalendarDays,
  TrainFront,
  ArrowRight,
  Edit2,
  X,
} from 'lucide-react-native';

export const AlertsScreen: React.FC = () => {
  const router = useRouter();
  const params = useLocalSearchParams<{ highlightWatchId?: string; highlightAt?: string }>();
  const insets = useSafeAreaInsets();
  const flatListRef = useRef<FlatList<WatchRecord>>(null);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [watches, setWatches] = useState<WatchRecord[]>([]);
  const [loadError, setLoadError] = useState<'offline' | 'unavailable' | null>(null);
  const requestId = useRef(0);
  const [highlightedWatchId, setHighlightedWatchId] = useState<string | null>(
    params.highlightWatchId ? String(params.highlightWatchId) : null
  );

  // Live status checks per watch_id
  const [checkingLiveIds, setCheckingLiveIds] = useState<Record<string, boolean>>({});
  const [liveResults, setLiveResults] = useState<Record<string, string>>({});

  // Edit condition modal state (AVL threshold only)
  const [editingWatch, setEditingWatch] = useState<WatchRecord | null>(null);
  const [editThreshold, setEditThreshold] = useState<string>('10');
  const [updatingCondition, setUpdatingCondition] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  const loadAlerts = useCallback(async (isRefresh = false) => {
    const currentRequest = ++requestId.current;
    if (isRefresh) {
      setRefreshing(true);
    }
    try {
      const data = await watchService.listWatches();
      if (currentRequest !== requestId.current) return;
      setWatches(data);
      setLoadError(null);
    } catch {
      const network = await checkNetworkStatus();
      if (currentRequest === requestId.current) {
        setLoadError(network.isInternetReachable ? 'unavailable' : 'offline');
      }
    } finally {
      if (currentRequest === requestId.current) {
        setRefreshing(false);
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    queueMicrotask(() => {
      if (mounted) void loadAlerts();
    });
    return () => {
      mounted = false;
      requestId.current += 1;
    };
  }, [loadAlerts]);

  useEffect(() => {
    const targetId = params.highlightWatchId ? String(params.highlightWatchId).trim() : '';
    if (!targetId) return;
    let isMounted = true;
    queueMicrotask(() => {
      if (isMounted) setHighlightedWatchId(targetId);
    });
    const timer = setTimeout(() => {
      setHighlightedWatchId((current) => (current === targetId ? null : current));
    }, 8000);
    return () => {
      isMounted = false;
      clearTimeout(timer);
    };
  }, [params.highlightWatchId, params.highlightAt]);

  useEffect(() => {
    if (loading || !highlightedWatchId || watches.length === 0) return;
    const idx = watches.findIndex((w) => w.watch_id === highlightedWatchId);
    if (idx < 0) return;
    const scrollTimer = setTimeout(() => {
      flatListRef.current?.scrollToIndex({
        index: idx,
        animated: true,
        viewPosition: 0.2,
      });
    }, 150);
    return () => clearTimeout(scrollTimer);
  }, [loading, highlightedWatchId, watches]);

  const handleToggleStatus = async (watch: WatchRecord) => {
    const newStatus = watch.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE';
    try {
      const updated = await watchService.updateWatchStatus(watch.watch_id, newStatus);
      analyticsService.trackEvent(
        newStatus === 'PAUSED' ? 'seat_alert_paused' : 'seat_alert_resumed'
      );
      setWatches((prev) =>
        prev.map((w) => (w.watch_id === watch.watch_id ? updated : w))
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to update alert status';
      Alert.alert('Update Failed', msg);
    }
  };

  const handleDelete = (watch: WatchRecord) => {
    Alert.alert(
      'Delete Alert',
      `Stop tracking seat on train ${watch.query.train_number} (${watch.query.travel_class})?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              await watchService.deleteWatch(watch.watch_id);
              analyticsService.trackEvent('seat_alert_deleted');
              setWatches((prev) => prev.filter((w) => w.watch_id !== watch.watch_id));
            } catch (err: unknown) {
              const msg = err instanceof Error ? err.message : 'Unable to delete alert';
              Alert.alert('Delete Failed', msg);
            }
          },
        },
      ]
    );
  };

  const handleCheckLive = async (watch: WatchRecord) => {
    setCheckingLiveIds((prev) => ({ ...prev, [watch.watch_id]: true }));
    try {
      const res = await fetchLiveAvailability({
        trainNo: watch.query.train_number,
        source: watch.query.source,
        destination: watch.query.destination,
        travelClass: watch.query.travel_class,
        date: watch.query.journey_date,
        quota: watch.query.quota || 'GN',
      });
      if (res.success && res.data.availability) {
        setLiveResults((prev) => ({
          ...prev,
          [watch.watch_id]: res.data.availability,
        }));
      } else {
        setLiveResults((prev) => ({
          ...prev,
          [watch.watch_id]: 'Unavailable',
        }));
      }
    } catch {
      setLiveResults((prev) => ({
        ...prev,
        [watch.watch_id]: 'Failed to fetch',
      }));
    } finally {
      setCheckingLiveIds((prev) => ({ ...prev, [watch.watch_id]: false }));
    }
  };

  const openEditModal = (watch: WatchRecord) => {
    setEditingWatch(watch);
    setEditThreshold(String(watch.condition.maximum_position || 10));
    setEditError(null);
  };

  const closeEditModal = () => {
    setEditingWatch(null);
    setEditError(null);
  };

  const handleSaveCondition = async () => {
    if (!editingWatch) return;
    setEditError(null);

    const num = parseInt(editThreshold, 10);
    if (isNaN(num) || num <= 0) {
      setEditError('Enter a threshold number greater than 0');
      return;
    }
    const condition: WatchCondition = {
      kind: 'seats_below',
      maximum_position: num,
    };

    setUpdatingCondition(true);
    try {
      const updated = await watchService.updateWatchCondition(
        editingWatch.watch_id,
        condition
      );
      setWatches((prev) =>
        prev.map((w) => (w.watch_id === editingWatch.watch_id ? updated : w))
      );
      closeEditModal();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to update alert condition';
      setEditError(msg);
    } finally {
      setUpdatingCondition(false);
    }
  };

  const formatConditionDescription = (condition: WatchRecord['condition']) => {
    if (condition.kind === 'seats_below') {
      return `Alert when AVL < ${condition.maximum_position || 10} (early reminder ~5 seats prior), plus updates as seats drop`;
    }
    return 'Legacy alert (AVL seat alerts only)';
  };

  const getExpiredMessage = (watch: WatchRecord): string => {
    if (watch.expired_reason === 'train_departed') {
      return 'Train has departed. Alert automatically disabled — you can remove it.';
    }
    if (watch.expired_reason === 'avl_only_policy') {
      return 'Legacy RAC/WL alert dissolved under AVL-only monitoring — you can remove it.';
    }
    return 'This alert is no longer active — you can remove it.';
  };

  const renderItem = ({ item }: { item: WatchRecord }) => {
    const isExpired =
      item.status === 'EXPIRED' ||
      item.status === 'CANCELLED' ||
      (item.is_active === false && item.status !== 'PAUSED');
    const isActive = !isExpired && item.status === 'ACTIVE';
    const isPaused = !isExpired && item.status === 'PAUSED';
    const isChecking = checkingLiveIds[item.watch_id] || false;
    const liveStatus = liveResults[item.watch_id];
    const badgeLabel = isExpired
      ? item.expired_reason === 'train_departed'
        ? 'DEPARTED'
        : 'EXPIRED'
      : item.status;

    const isHighlighted = item.watch_id === highlightedWatchId;

    return (
      <View
        style={[
          styles.alertCard,
          isExpired && styles.alertCardExpired,
          isHighlighted && styles.alertCardHighlighted,
        ]}
      >
        {/* Highlighted From Notification Pill */}
        {isHighlighted ? (
          <View style={styles.highlightedBanner}>
            <Bell size={12} color="#FFFFFF" strokeWidth={2.5} style={{ marginRight: 5 }} />
            <Text style={styles.highlightedBannerText}>Alert Triggered</Text>
          </View>
        ) : null}

        {/* Card Header Row */}
        <View style={styles.cardHeader}>
          <View style={[styles.trainPill, isExpired && styles.trainPillExpired]}>
            <TrainFront
              size={14}
              color={isExpired ? colors.textMuted : colors.primary}
              strokeWidth={2.4}
              style={{ marginRight: 5 }}
            />
            <Text
              style={[styles.trainPillText, isExpired && styles.textMutedExpired]}
              numberOfLines={1}
            >
              {item.query.train_number}
              {item.query.train_name ? ` • ${item.query.train_name}` : ''}
            </Text>
          </View>
          <View
            style={[
              styles.statusBadge,
              isActive && styles.statusBadgeActive,
              isPaused && styles.statusBadgePaused,
              isExpired && styles.statusBadgeExpired,
            ]}
          >
            <View
              style={[
                styles.statusDot,
                isActive && styles.statusDotActive,
                isPaused && styles.statusDotPaused,
              ]}
            />
            <Text
              style={[
                styles.statusText,
                isActive && styles.statusTextActive,
                isPaused && styles.statusTextPaused,
                isExpired && styles.textMutedExpired,
              ]}
            >
              {badgeLabel}
            </Text>
          </View>
        </View>

        {/* Route & Details */}
        <View style={styles.cardRouteRow}>
          <View style={styles.routeCol}>
            <Text style={[styles.stationText, isExpired && styles.textMutedExpired]}>
              {item.query.source}
            </Text>
            <Text style={styles.stationLabel} numberOfLines={1}>
              {item.query.source_name || getStationName(item.query.source) || 'SOURCE'}
            </Text>
          </View>
          <View style={styles.routeArrowCol}>
            <ArrowRight size={16} color={colors.textMuted} strokeWidth={2.4} />
          </View>
          <View style={[styles.routeCol, { alignItems: 'flex-end' }]}>
            <Text style={[styles.stationText, isExpired && styles.textMutedExpired]}>
              {item.query.destination}
            </Text>
            <Text style={[styles.stationLabel, { textAlign: 'right' }]} numberOfLines={1}>
              {item.query.destination_name || getStationName(item.query.destination) || 'DESTINATION'}
            </Text>
          </View>
        </View>

        {/* Class, Quota, Date Row */}
        <View style={styles.detailsRow}>
          <View style={styles.detailItem}>
            <Text style={[styles.classQuotaBadge, isExpired && styles.textMutedExpired]}>
              {item.query.travel_class} • {item.query.quota || 'GN'} Quota
            </Text>
          </View>
          <View style={styles.detailItem}>
            <CalendarDays size={13} color={colors.textSecondary} strokeWidth={2.2} style={{ marginRight: 4 }} />
            <Text style={[styles.dateText, isExpired && styles.textMutedExpired]}>
              {item.query.journey_date}
              {item.query.departure_time ? ` • ${item.query.departure_time}` : ''}
            </Text>
          </View>
        </View>

        {/* Trigger Condition / Expired Reason Box */}
        {isExpired ? (
          <View style={[styles.conditionBox, styles.conditionBoxExpired]}>
            <BellOff size={13} color={colors.textMuted} strokeWidth={2.4} style={{ marginRight: 6, marginTop: 1 }} />
            <Text style={[styles.conditionText, styles.textMutedExpired]}>
              {getExpiredMessage(item)}
            </Text>
          </View>
        ) : (
          <View style={styles.conditionBox}>
            <Bell size={13} color={colors.primary} strokeWidth={2.4} style={{ marginRight: 6, marginTop: 1 }} />
            <View style={{ flex: 1 }}>
              <Text style={styles.conditionText}>
                {formatConditionDescription(item.condition)}
              </Text>
              {typeof item.last_avl_count === 'number' ? (
                <Text style={styles.lastAvlSubtext}>
                  Last checked availability: AVL {item.last_avl_count}
                </Text>
              ) : null}
            </View>
          </View>
        )}

        {/* Live Status Result (if checked) */}
        {!isExpired && liveStatus ? (
          <View style={styles.liveResultBox}>
            <Text style={styles.liveResultLabel}>Live Status:</Text>
            <Text style={styles.liveResultValue}>{liveStatus}</Text>
          </View>
        ) : null}

        {/* Action Buttons Row */}
        {isExpired ? (
          <View style={styles.actionsRow}>
            <TouchableOpacity
              style={[styles.actionBtn, styles.removeExpiredBtn]}
              onPress={() => handleDelete(item)}
              activeOpacity={0.75}
            >
              <Trash2 size={13} color={colors.error} strokeWidth={2.2} style={{ marginRight: 5 }} />
              <Text style={[styles.actionBtnText, { color: colors.error }]}>Remove Expired Alert</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View style={styles.actionsRow}>
            {/* Check Live */}
            <TouchableOpacity
              style={styles.actionBtn}
              onPress={() => handleCheckLive(item)}
              disabled={isChecking}
              activeOpacity={0.75}
            >
              {isChecking ? (
                <ActivityIndicator size="small" color={colors.primary} />
              ) : (
                <>
                  <RefreshCw size={13} color={colors.primary} strokeWidth={2.4} style={{ marginRight: 4 }} />
                  <Text style={styles.actionBtnText}>Check Live</Text>
                </>
              )}
            </TouchableOpacity>

            {/* Pause / Resume */}
            <TouchableOpacity
              style={styles.actionBtn}
              onPress={() => handleToggleStatus(item)}
              activeOpacity={0.75}
            >
              {isActive ? (
                <>
                  <Pause size={13} color={colors.statusRac} strokeWidth={2.4} style={{ marginRight: 4 }} />
                  <Text style={[styles.actionBtnText, { color: colors.statusRac }]}>Pause</Text>
                </>
              ) : (
                <>
                  <Play size={13} color={colors.statusAvailable} strokeWidth={2.4} style={{ marginRight: 4 }} />
                  <Text style={[styles.actionBtnText, { color: colors.statusAvailable }]}>Resume</Text>
                </>
              )}
            </TouchableOpacity>

            {/* Edit Condition */}
            <TouchableOpacity
              style={styles.actionBtn}
              onPress={() => openEditModal(item)}
              activeOpacity={0.75}
            >
              <Edit2 size={13} color={colors.textSecondary} strokeWidth={2.2} style={{ marginRight: 4 }} />
              <Text style={styles.actionBtnText}>Edit</Text>
            </TouchableOpacity>

            {/* Delete */}
            <TouchableOpacity
              style={[styles.actionBtn, styles.deleteBtn]}
              onPress={() => handleDelete(item)}
              activeOpacity={0.75}
            >
              <Trash2 size={13} color={colors.error} strokeWidth={2.2} />
            </TouchableOpacity>
          </View>
        )}
      </View>
    );
  };

  return (
    <View style={styles.container}>
      <StatusBar style="light" />

      {/* Top Gradient Header */}
      <LinearGradient
        colors={colors.headerGradient}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[styles.headerBanner, { paddingTop: Math.max(insets.top, 12) }]}
      >
        <View style={styles.topNavRow}>
          <TouchableOpacity
            style={styles.backBtn}
            onPress={() => router.back()}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            <ArrowLeft size={20} color="#FFFFFF" strokeWidth={2.4} />
          </TouchableOpacity>

          <View style={styles.headerTitleCol}>
            <Text style={styles.headerTitle}>My Seat Alerts</Text>
            <Text style={styles.headerSubtitle}>
              {watches.filter((w) => w.status === 'ACTIVE').length} Active Monitoring
              {watches.some((w) => w.status === 'EXPIRED' || w.status === 'CANCELLED')
                ? ` • ${watches.filter((w) => w.status === 'EXPIRED' || w.status === 'CANCELLED').length} Dissolved`
                : ''}
            </Text>
          </View>

          <TouchableOpacity
            style={styles.refreshHeaderBtn}
            onPress={() => loadAlerts(true)}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel="Refresh Alerts"
          >
            <RefreshCw size={17} color="#FFFFFF" strokeWidth={2.4} />
          </TouchableOpacity>
        </View>
      </LinearGradient>

      {/* Body Content */}
      {loading ? (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={styles.loadingText}>Loading your seat alerts...</Text>
        </View>
      ) : loadError && watches.length === 0 ? (
        <View style={styles.emptyContainer}>
          {loadError === 'offline' ? (
            <NoInternetView
              onRetry={() => void loadAlerts(true)}
              isRetrying={refreshing}
              description="Connect to mobile data or Wi-Fi to load your seat alerts. Your alerts have not been removed."
            />
          ) : (
            <>
              <Text style={styles.emptyTitle}>Unable to load alerts</Text>
              <Text style={styles.emptySubtitle}>Your alerts may still be active. Please try again.</Text>
              <TouchableOpacity style={styles.searchTrainsBtn} onPress={() => void loadAlerts(true)} accessibilityRole="button" accessibilityLabel="Retry loading alerts">
                <Text style={styles.searchTrainsBtnText}>Retry</Text>
              </TouchableOpacity>
            </>
          )}
        </View>
      ) : watches.length === 0 ? (
        <View style={styles.emptyContainer}>
          <View style={styles.emptyIconCircle}>
            <BellOff size={36} color={colors.textMuted} strokeWidth={2} />
          </View>
          <Text style={styles.emptyTitle}>No alerts configured</Text>
          <Text style={styles.emptySubtitle}>
            Search for trains and tap &quot;Track This Seat&quot; when confirmed (AVL) berths are available to get alerted before they fill up.
          </Text>
          <TouchableOpacity
            style={styles.searchTrainsBtn}
            onPress={() => router.push('/home')}
            activeOpacity={0.88}
          >
            <Text style={styles.searchTrainsBtnText}>Search Trains</Text>
            <ArrowRight size={16} color="#FFFFFF" strokeWidth={2.4} style={{ marginLeft: 6 }} />
          </TouchableOpacity>
        </View>
      ) : (
        <FlatList
          ref={flatListRef}
          data={watches}
          extraData={highlightedWatchId}
          keyExtractor={(item) => item.watch_id}
          renderItem={renderItem}
          ListHeaderComponent={loadError ? (
            <View style={styles.emptyContainer}>
              <Text style={styles.emptySubtitle}>
                {loadError === 'offline'
                  ? 'Offline. Showing your last loaded alerts; status may be out of date.'
                  : 'Could not refresh alerts. Showing your last loaded alerts; status may be out of date.'}
              </Text>
            </View>
          ) : undefined}
          onScrollToIndexFailed={(info) => {
            setTimeout(() => {
              flatListRef.current?.scrollToOffset({
                offset: Math.max(0, info.averageItemLength * info.index),
                animated: true,
              });
            }, 120);
          }}
          contentContainerStyle={[
            styles.listContent,
            { paddingBottom: Math.max(insets.bottom, 24) },
          ]}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => loadAlerts(true)}
              tintColor={colors.primary}
            />
          }
        />
      )}

      {/* Edit Condition Modal */}
      {editingWatch && (
        <Modal
          visible={Boolean(editingWatch)}
          animationType="fade"
          transparent
          onRequestClose={closeEditModal}
        >
          <View style={styles.modalOverlay}>
            <TouchableOpacity style={styles.backdrop} activeOpacity={1} onPress={closeEditModal} />
            <View style={styles.editDialog}>
              <View style={styles.editDialogHeader}>
                <View>
                  <Text style={styles.editDialogTitle}>Edit Alert Condition</Text>
                  <Text style={styles.editDialogSubtitle}>
                    {editingWatch.query.train_number} • {editingWatch.query.travel_class}
                  </Text>
                </View>
                <TouchableOpacity
                  onPress={closeEditModal}
                  style={styles.closeBtn}
                  activeOpacity={0.7}
                >
                  <X size={18} color={colors.textSecondary} strokeWidth={2.4} />
                </TouchableOpacity>
              </View>

              {editError ? <Text style={styles.modalErrorText}>{editError}</Text> : null}

              {/* Condition Options (AVL threshold only) */}
              <View style={styles.modalOptionsContainer}>
                <View style={[styles.modalOptionCard, styles.modalOptionCardSelected]}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.modalOptionTitle}>Available Seats Below Threshold</Text>
                    <Text style={styles.modalOptionSub}>
                      Notify when AVL drops below limit and whenever seats decrease further.
                    </Text>
                    <View style={styles.modalInputRow}>
                      <View style={styles.modalLockBadge}>
                        <Text style={styles.modalLockText}>AVL &lt;</Text>
                      </View>
                      <TextInput
                        style={styles.modalNumericInput}
                        value={editThreshold}
                        onChangeText={(v) => setEditThreshold(v.replace(/[^0-9]/g, ''))}
                        keyboardType="number-pad"
                        maxLength={4}
                      />
                      <Text style={styles.modalSeatsText}>seats</Text>
                    </View>
                  </View>
                </View>
              </View>

              {/* Action Buttons */}
              <View style={styles.modalActionButtons}>
                <TouchableOpacity
                  style={styles.cancelBtn}
                  onPress={closeEditModal}
                  activeOpacity={0.7}
                >
                  <Text style={styles.cancelBtnText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.saveBtn}
                  onPress={handleSaveCondition}
                  disabled={updatingCondition}
                  activeOpacity={0.85}
                >
                  {updatingCondition ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <Text style={styles.saveBtnText}>Save Condition</Text>
                  )}
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  headerBanner: {
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.md,
    borderBottomLeftRadius: radius.xl,
    borderBottomRightRadius: radius.xl,
  },
  topNavRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitleCol: {
    flex: 1,
    marginLeft: spacing.sm,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: -0.3,
  },
  headerSubtitle: {
    fontSize: 12,
    fontWeight: '600',
    color: 'rgba(255, 255, 255, 0.85)',
    marginTop: 1,
  },
  refreshHeaderBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
  },
  loadingText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.textSecondary,
    marginTop: spacing.md,
  },
  emptyContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
  },
  emptyIconCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: colors.surfaceSubtle,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.textPrimary,
    marginBottom: spacing.xs,
  },
  emptySubtitle: {
    fontSize: 13,
    fontWeight: '500',
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 18,
    marginBottom: spacing.lg,
  },
  searchTrainsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.primary,
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: radius.md,
  },
  searchTrainsBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  listContent: {
    padding: spacing.md,
  },
  alertCard: {
    backgroundColor: colors.cardBackground,
    borderRadius: radius.lg,
    padding: spacing.md,
    marginBottom: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  alertCardExpired: {
    backgroundColor: colors.surfaceSubtle,
    borderColor: colors.borderSubtle,
    opacity: 0.78,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.sm,
  },
  trainPill: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 1,
    marginRight: 8,
    backgroundColor: colors.primaryLight,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.sm,
  },
  trainPillExpired: {
    backgroundColor: '#E2E8F0',
  },
  trainPillText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.primary,
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.full,
    backgroundColor: colors.surfaceSubtle,
  },
  statusBadgeActive: {
    backgroundColor: colors.statusAvailableBg,
  },
  statusBadgePaused: {
    backgroundColor: colors.statusRacBg,
  },
  statusBadgeExpired: {
    backgroundColor: '#E2E8F0',
  },
  textMutedExpired: {
    color: colors.textMuted,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.textMuted,
    marginRight: 5,
  },
  statusDotActive: {
    backgroundColor: colors.statusAvailable,
  },
  statusDotPaused: {
    backgroundColor: colors.statusRac,
  },
  statusText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textSecondary,
    textTransform: 'uppercase',
  },
  statusTextActive: {
    color: colors.statusAvailable,
  },
  statusTextPaused: {
    color: colors.statusRac,
  },
  cardRouteRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginVertical: 4,
  },
  routeCol: {
    flex: 1,
  },
  stationText: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  stationLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.textMuted,
    marginTop: 1,
  },
  routeArrowCol: {
    paddingHorizontal: 12,
  },
  detailsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: spacing.xs,
    paddingTop: spacing.xs,
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
  },
  detailItem: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  classQuotaBadge: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  dateText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  conditionBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: colors.surfaceSubtle,
    padding: spacing.sm,
    borderRadius: radius.md,
    marginTop: spacing.sm,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  conditionBoxExpired: {
    backgroundColor: '#F1F5F9',
  },
  conditionText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textPrimary,
    flex: 1,
    lineHeight: 16,
  },
  alertCardHighlighted: {
    borderColor: colors.primary,
    borderWidth: 2,
    backgroundColor: '#EFF6FF',
    shadowColor: colors.primary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.18,
    shadowRadius: 8,
    elevation: 4,
  },
  highlightedBanner: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.primary,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.full,
    marginBottom: 8,
  },
  highlightedBannerText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#FFFFFF',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  lastAvlSubtext: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.primary,
    marginTop: 3,
  },
  liveResultBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.primaryLight,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.sm,
    marginTop: spacing.xs,
  },
  liveResultLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.primary,
    marginRight: 5,
  },
  liveResultValue: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.primary,
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: spacing.md,
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
  },
  actionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceSubtle,
    paddingVertical: 7,
    paddingHorizontal: 6,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  actionBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.primary,
  },
  deleteBtn: {
    flex: 0.4,
    borderColor: colors.error + '40',
    backgroundColor: colors.errorBg,
  },
  removeExpiredBtn: {
    flex: 1,
    borderColor: colors.error + '40',
    backgroundColor: colors.errorBg,
  },
  modalOverlay: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    padding: spacing.lg,
  },
  backdrop: {
    ...StyleSheet.absoluteFill,
  },
  editDialog: {
    width: '100%',
    backgroundColor: colors.cardBackground,
    borderRadius: radius.xl,
    padding: spacing.lg,
  },
  editDialogHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: spacing.md,
  },
  editDialogTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  editDialogSubtitle: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textSecondary,
    marginTop: 2,
  },
  closeBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: colors.surfaceSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalErrorText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.error,
    marginBottom: spacing.sm,
  },
  modalOptionsContainer: {
    gap: 8,
    marginBottom: spacing.md,
  },
  modalOptionCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: colors.surfaceSubtle,
    borderRadius: radius.md,
    padding: spacing.sm + 2,
    borderWidth: 1.5,
    borderColor: colors.borderSubtle,
  },
  modalOptionCardSelected: {
    borderColor: colors.primary,
    backgroundColor: colors.primaryLight,
  },
  radioCircle: {
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 1.8,
    borderColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 8,
    marginTop: 2,
  },
  radioDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.primary,
  },
  modalOptionTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  modalOptionSub: {
    fontSize: 11,
    fontWeight: '500',
    color: colors.textSecondary,
    marginTop: 2,
  },
  modalInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.cardBackground,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    marginTop: 6,
    overflow: 'hidden',
  },
  modalLockBadge: {
    backgroundColor: colors.primaryLight,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRightWidth: 1,
    borderRightColor: colors.borderSubtle,
  },
  modalLockText: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.primary,
  },
  modalNumericInput: {
    flex: 1,
    fontSize: 14,
    fontWeight: '700',
    color: colors.textPrimary,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  modalSeatsText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textMuted,
    paddingRight: 8,
  },
  modalActionButtons: {
    flexDirection: 'row',
    gap: 10,
    marginTop: spacing.xs,
  },
  cancelBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceSubtle,
    paddingVertical: 10,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  cancelBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  saveBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primary,
    paddingVertical: 10,
    borderRadius: radius.md,
  },
  saveBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF',
  },
});
