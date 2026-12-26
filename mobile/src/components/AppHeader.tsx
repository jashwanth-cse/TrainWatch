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
      <Image source={require('../../assets/header-symbol.png')} style={[styles.symbol, compact && styles.symbolCompact]} resizeMode="contain" accessibilityRole="image" accessibilityLabel="TrainWatch app icon" />
      <Image source={require('../../assets/brand-wordmark.png')} style={[styles.wordmark, compact && styles.wordmarkCompact]} resizeMode="contain" accessibilityRole="image" accessibilityLabel="TrainWatch" />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xs,
  },
  symbol: { width: 44, height: 44 },
  symbolCompact: { width: 38, height: 38 },
  wordmark: { width: 135, height: 27, marginLeft: 3 },
  wordmarkCompact: { width: 125, height: 25, marginLeft: 3 },
});
