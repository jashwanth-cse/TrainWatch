import React from 'react';
import { View, StyleSheet, Image } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { spacing } from '../theme/tokens';

interface AppHeaderProps {
  variant?: 'light' | 'dark';
  includeTopInset?: boolean;
  compact?: boolean;
}

/**
 * Top Adaptive App Header
 * Displays the app symbol with the existing TrainWatch wordmark.
 */
export const AppHeader: React.FC<AppHeaderProps> = ({ includeTopInset = false, compact = false }) => {
  const insets = useSafeAreaInsets();

  return (
    <View style={[styles.container, includeTopInset && { paddingTop: Math.max(insets.top, 8) }]}>
      <Image source={require('../../assets/android-icon-foreground.png')} style={[styles.symbol, compact && styles.symbolCompact]} resizeMode="contain" accessibilityRole="image" accessibilityLabel="TrainWatch app icon" />
      <Image source={require('../../assets/brand-wordmark.png')} style={[styles.wordmark, compact && styles.wordmarkCompact]} resizeMode="contain" accessibilityRole="image" accessibilityLabel="TrainWatch" />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xs,
  },
  symbol: { width: 58, height: 58 },
  symbolCompact: { width: 50, height: 50 },
  wordmark: { width: 135, height: 27, marginLeft: -4 },
  wordmarkCompact: { width: 120, height: 24, marginLeft: -4 },
});
