import React, { useEffect, useMemo, useState } from 'react';
import { Animated, Image, Modal, PanResponder, Platform, Pressable, StatusBar, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Bell, ChevronRight, CircleHelp, FileText, ShieldCheck, Trash2, X } from 'lucide-react-native';
import { colors } from '../theme/tokens';

interface Props { visible: boolean; onClose: () => void }

export const AppMenu: React.FC<Props> = ({ visible, onClose }) => {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const topInset = Platform.OS === 'android' ? Math.max(insets.top, StatusBar.currentHeight ?? 0) : insets.top;
  const [slide] = useState(() => new Animated.Value(-380));
  useEffect(() => {
    if (visible) {
      slide.setValue(-380);
      Animated.timing(slide, { toValue: 0, duration: 230, useNativeDriver: true }).start();
    }
  }, [visible, slide]);
  const swipe = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_, gesture) => gesture.dx < -20 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.5,
    onPanResponderRelease: (_, gesture) => { if (gesture.dx < -55) onClose(); },
  }), [onClose]);
  const items = [
    { label: 'My alerts', icon: Bell, path: '/alerts' as const },
    { label: 'Privacy policy', icon: ShieldCheck, path: '/privacy' as const },
    { label: 'How your data is used', icon: FileText, path: '/data-use' as const },
    { label: 'Delete my data', icon: Trash2, path: '/delete-data' as const },
    { label: 'Help', icon: CircleHelp, path: '/help' as const },
  ];
  return <Modal visible={visible} transparent statusBarTranslucent animationType="none" onRequestClose={onClose}>
    <View style={[styles.overlay, { paddingTop: topInset, paddingBottom: insets.bottom }]}>
      <Pressable style={styles.scrim} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close menu" />
      <Animated.View style={[styles.panel, { transform: [{ translateX: slide }] }]} {...swipe.panHandlers}>
        <View style={styles.header}>
          <View style={styles.brand} accessibilityLabel="TrainWatch menu">
            <Image source={require('../../assets/android-icon-foreground.png')} style={styles.brandIcon} resizeMode="contain" accessibilityElementsHidden />
            <Image source={require('../../assets/brand-wordmark.png')} style={styles.brandWordmark} resizeMode="contain" accessibilityElementsHidden />
          </View>
          <Pressable onPress={onClose} style={styles.close} accessibilityRole="button" accessibilityLabel="Close menu"><X size={22} color={colors.textPrimary} /></Pressable>
        </View>
        {items.map(({ label, icon: Icon, path }) => <Pressable key={path} style={styles.item} accessibilityRole="button" accessibilityLabel={label} onPress={() => { onClose(); router.push(path); }}>
          <Icon size={19} color={colors.primary} /><Text style={styles.itemText}>{label}</Text><ChevronRight size={17} color={colors.textSecondary} />
        </Pressable>)}
      </Animated.View>
    </View>
  </Modal>;
};

const styles = StyleSheet.create({
  overlay: { flex: 1, flexDirection: 'row', justifyContent: 'flex-start' },
  scrim: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: 'rgba(9,18,36,0.45)' },
  panel: { width: '84%', maxWidth: 360, flex: 1, backgroundColor: colors.backgroundPure, paddingHorizontal: 16, paddingTop: 8, elevation: 12 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingBottom: 10, borderBottomWidth: 1, borderColor: colors.borderSubtle },
  brand: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center' },
  brandIcon: { width: 46, height: 46, marginLeft: -4, marginRight: -4 },
  brandWordmark: { flex: 1, maxWidth: 132, height: 28 },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  item: { minHeight: 54, borderBottomWidth: 1, borderColor: colors.borderSubtle, flexDirection: 'row', gap: 12, alignItems: 'center' },
  itemText: { flex: 1, fontSize: 14, fontWeight: '600', color: colors.textPrimary },
});
