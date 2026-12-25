import React, { useEffect, useState } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';

interface SplashScreenProps {
  readyToDismiss: boolean;
  onAnimationComplete: () => void;
}

/** A short signal sequence: a single T, three lights, then the full brand. */
export const SplashScreen: React.FC<SplashScreenProps> = ({ readyToDismiss, onAnimationComplete }) => {
  const [entranceComplete, setEntranceComplete] = useState(false);
  const [containerOpacity] = useState(() => new Animated.Value(1));
  const [letterOpacity] = useState(() => new Animated.Value(0));
  const [letterScale] = useState(() => new Animated.Value(0.86));
  const [lights] = useState(() => [new Animated.Value(0), new Animated.Value(0), new Animated.Value(0)]);
  const [wordmarkOpacity] = useState(() => new Animated.Value(0));
  const [wordmarkY] = useState(() => new Animated.Value(14));
  const [taglineOpacity] = useState(() => new Animated.Value(0));

  useEffect(() => {
    const entrance = Animated.sequence([
      Animated.parallel([
        Animated.timing(letterOpacity, { toValue: 1, duration: 260, useNativeDriver: true }),
        Animated.timing(letterScale, { toValue: 1, duration: 360, useNativeDriver: true }),
      ]),
      ...lights.map((light) => Animated.timing(light, { toValue: 1, duration: 170, useNativeDriver: true })),
      Animated.parallel([
        Animated.timing(letterOpacity, { toValue: 0, duration: 220, useNativeDriver: true }),
        Animated.timing(wordmarkOpacity, { toValue: 1, duration: 420, useNativeDriver: true }),
        Animated.timing(wordmarkY, { toValue: 0, duration: 420, useNativeDriver: true }),
      ]),
      Animated.timing(taglineOpacity, { toValue: 1, duration: 280, useNativeDriver: true }),
      Animated.delay(300),
    ]);
    entrance.start(({ finished }) => {
      if (finished) setEntranceComplete(true);
    });
    return () => entrance.stop();
  }, [letterOpacity, letterScale, lights, taglineOpacity, wordmarkOpacity, wordmarkY]);

  useEffect(() => {
    if (!entranceComplete || !readyToDismiss) return;
    const exit = Animated.timing(containerOpacity, { toValue: 0, duration: 320, useNativeDriver: true });
    exit.start(({ finished }) => {
      if (finished) onAnimationComplete();
    });
    return () => exit.stop();
  }, [containerOpacity, entranceComplete, onAnimationComplete, readyToDismiss]);

  return (
    <Animated.View style={[styles.container, { opacity: containerOpacity }]}>
      <StatusBar style="dark" />
      <View style={styles.brandArea}>
        <Animated.Image source={require('../../assets/standalone-t.png')} resizeMode="contain" accessibilityLabel="TrainWatch T" style={[styles.letter, { opacity: letterOpacity, transform: [{ scale: letterScale }] }]} />
        <Animated.Image source={require('../../assets/brand-wordmark.png')} resizeMode="contain" accessibilityLabel="TrainWatch" style={[styles.wordmark, { opacity: wordmarkOpacity, transform: [{ translateY: wordmarkY }] }]} />
      </View>
      <View style={styles.lights} accessibilityLabel="TrainWatch signal lights">
        {lights.map((light, index) => <Animated.View key={index} style={[styles.light, index === 2 && styles.goLight, { opacity: light }]} />)}
      </View>
      <Animated.View style={[styles.taglineWrap, { opacity: taglineOpacity }]}>
        <Text style={styles.tagline}>Watch. Board. Shift.</Text>
      </Animated.View>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  container: { ...StyleSheet.absoluteFill, zIndex: 9999, justifyContent: 'center', alignItems: 'center', backgroundColor: '#F8FAFC', paddingHorizontal: 24 },
  brandArea: { width: '100%', maxWidth: 340, height: 145, alignItems: 'center', justifyContent: 'center' },
  letter: { position: 'absolute', width: 132, height: 132 },
  wordmark: { position: 'absolute', width: '100%', height: 142 },
  lights: { height: 20, flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 8 },
  light: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#2563EB' },
  goLight: { backgroundColor: '#10B981' },
  taglineWrap: { position: 'absolute', top: '62%', paddingHorizontal: 12 },
  tagline: { color: '#0A1E4A', fontSize: 18, fontWeight: '700', letterSpacing: 0.5, textAlign: 'center' },
});
