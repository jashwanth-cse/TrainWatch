import React, { useState } from 'react';
import { Alert, Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArrowLeft, ExternalLink } from 'lucide-react-native';
import { colors } from '../theme/tokens';
import { deleteMyData } from '../services/accountService';
import { useAuth } from '../services/AuthContext';

export type InformationKind = 'privacy' | 'data-use' | 'delete-data' | 'help';
const POLICY = 'https://trainwatch.jashh.me/privacy-policy/';
const TERMS = 'https://trainwatch.jashh.me/terms-of-service/';
const DELETE = 'https://trainwatch.jashh.me/delete-data/';
const CONTACT = 'mailto:26jashwanth@gmail.com';

function LinkButton({ label, url }: { label: string; url: string }) {
  return <Pressable style={styles.link} accessibilityRole="link" accessibilityLabel={label} onPress={() => { void Linking.openURL(url).catch(() => Alert.alert('Link unavailable', 'Please try again later.')); }}>
    <Text style={styles.linkText}>{label}</Text><ExternalLink size={17} color={colors.primary} />
  </Pressable>;
}

export const InformationScreen: React.FC<{ kind: InformationKind }> = ({ kind }) => {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { resetDeviceSession, user } = useAuth();
  const [deleting, setDeleting] = useState(false);
  const titles: Record<InformationKind, string> = {
    privacy: 'Privacy policy', 'data-use': 'How your data is used', 'delete-data': 'Delete my data', help: 'Help',
  };
  const deleteAccount = () => Alert.alert(
    'Delete your TrainWatch data?',
    'This permanently removes this anonymous account, its saved alerts and registered devices. You cannot restore these alerts. TrainWatch will start a new anonymous session afterward.',
    [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete my data', style: 'destructive', onPress: async () => {
        setDeleting(true);
        try {
          await deleteMyData();
          try {
            await resetDeviceSession();
            router.replace('/home');
          } catch {
            // The server deletion succeeded; a new anonymous session can start on next launch.
          }
          Alert.alert('Data deleted', 'Your previous TrainWatch session and saved alerts have been removed. Reopen the app if a new session does not start.');
        } catch {
          Alert.alert('Deletion not completed', 'Please try again when online. If this continues, contact us using the link below.');
        } finally { setDeleting(false); }
      } },
    ]
  );

  return <View style={[styles.page, { paddingTop: Math.max(insets.top, 16) }]}>
    <View style={styles.header}><Pressable onPress={() => router.back()} style={styles.back} accessibilityRole="button" accessibilityLabel="Go back"><ArrowLeft size={22} color={colors.textPrimary} /></Pressable><Text style={styles.title}>{titles[kind]}</Text></View>
    <ScrollView contentContainerStyle={[styles.content, { paddingBottom: Math.max(insets.bottom, 16) + 20 }]}>
      {kind === 'privacy' && <>
        <Text style={styles.body}>TrainWatch uses an anonymous app identity to keep your alerts linked to this installation. It processes your journey searches, alert settings, notification token and app activity to provide the service.</Text>
        <Text style={styles.body}>The complete current policy is published on our website. It explains the services involved, retention, and your choices.</Text>
        <LinkButton label="Read the full privacy policy" url={POLICY} />
        <LinkButton label="Read the terms of service" url={TERMS} />
      </>}
      {kind === 'data-use' && <>
        <Text style={styles.heading}>Train searches and schedules</Text>
        <Text style={styles.body}>TrainWatch sends station search terms, journey details, and train-name search terms to independent railway-data services through its backend to return suggestions, availability, fares, and schedules. Schedule data may be cached. Your Firebase account ID and push token are not intentionally sent to those services. TrainWatch is independent and is not affiliated with Indian Railways or IRCTC.</Text>
        <Text style={styles.heading}>Alerts</Text>
        <Text style={styles.body}>Your selected train, journey date, class, quota and alert condition are stored with your anonymous Firebase account. Booking opening reminders also store their expected opening time and status. Firebase Cloud Messaging delivers alerts to your registered device. Notification permission and internet access are required.</Text>
        <Text style={styles.heading}>Analytics and security</Text>
        <Text style={styles.body}>Microsoft Clarity processes screen activity and selected events to help us improve the app. Firebase Authentication and App Check help protect your account and API requests. TrainWatch does not sell tickets or collect payment details.</Text>
        <Text style={styles.body}>Availability and scheduled times can change. Always check the official booking flow before paying.</Text>
        <LinkButton label="Read the full privacy policy" url={POLICY} />
      </>}
      {kind === 'delete-data' && <>
        <Text style={styles.body}>Deleting removes the anonymous account used on this device, its saved seat alerts, booking opening reminders, registered push devices and pending alert messages. It cannot be undone.</Text>
        <Text style={styles.body}>If you have already cleared app data or lost your phone, contact us. Include any details you still have that can help identify the old account. Never email an authentication token.</Text>
        {user?.uid ? <Text style={styles.reference} selectable>Account reference: {user.uid}</Text> : null}
        <Text style={styles.body}>Some analytics and diagnostic records have separate retention periods. Contact privacy support if your request includes those records.</Text>
        <Pressable style={[styles.deleteButton, deleting && styles.disabled]} onPress={deleteAccount} disabled={deleting} accessibilityRole="button" accessibilityLabel="Delete my TrainWatch account and data"><Text style={styles.deleteText}>{deleting ? 'Deleting…' : 'Delete this account and its data'}</Text></Pressable>
        <LinkButton label="Other ways to request deletion" url={DELETE} />
        <LinkButton label="Contact privacy support" url={CONTACT} />
      </>}
      {kind === 'help' && <>
        <Text style={styles.body}>Need help with a train search, schedule, or seat alert? Tell us the train number, journey date and what happened. Do not send passwords or authentication tokens.</Text>
        <LinkButton label="Email TrainWatch support" url={CONTACT} />
        <LinkButton label="Privacy policy" url={POLICY} />
      </>}
    </ScrollView>
  </View>;
};

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, minHeight: 58, borderBottomWidth: 1, borderColor: colors.borderSubtle },
  back: { width: 44, height: 44, justifyContent: 'center' },
  title: { color: colors.textPrimary, fontSize: 21, fontWeight: '800' },
  content: { paddingHorizontal: 23, paddingTop: 25, gap: 16 },
  heading: { fontSize: 17, fontWeight: '800', color: colors.textPrimary, marginTop: 8 },
  body: { fontSize: 15, lineHeight: 23, color: colors.textTertiary },
  reference: { fontSize: 13, lineHeight: 20, color: colors.textSecondary },
  link: { minHeight: 50, borderBottomWidth: 1, borderColor: colors.borderSubtle, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  linkText: { color: colors.primaryDark, fontSize: 15, fontWeight: '700', flex: 1 },
  deleteButton: { backgroundColor: '#B91C1C', minHeight: 52, borderRadius: 13, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, marginTop: 8 },
  deleteText: { color: '#fff', fontSize: 15, fontWeight: '700', textAlign: 'center' },
  disabled: { opacity: 0.55 },
});
