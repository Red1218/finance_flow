import { useEffect, useState } from 'react';
import * as Updates from 'expo-updates';
import { Alert, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { usePreferences } from '../../../src/hooks/queries';
import { firstLoad } from '../../../src/hooks/useLiveQuery';
import { updatePreferences } from '../../../src/data/repositories/preferences';
import { useAuth } from '../../../src/data/AuthContext';
import { showSaveError } from '../../../src/ui/showSaveError';
import { getConnection } from '../../../src/data/offline';
import { requestSmsPermission, requestReadSmsPermission } from '../../../src/data/native/smsListener';
import { importPastSms } from '../../../src/data/importPastSms';
import { listDetections } from '../../../src/data/repositories/pendingDetections';
import { setSmsDetectionEnabled } from '../../../src/data/smsDetectionEnabled';
import { requestNotificationPermission, checkNotificationPermission } from '../../../src/data/native/notificationPermission';
import { scheduleDailyReminder, cancelDailyReminder } from '../../../src/notifications/dailyReminder';
import { CURRENCIES } from '../../../src/domain/money';
import { SignInPrompt } from '../../../src/ui/SignInPrompt';
import { Input, K, Muted, Rise, Toggle } from '../../../src/ui/primitives';
import { SelectModal } from '../../../src/ui/SelectModal';
import { colors, fonts, palettes, spacing, themed, type ThemeId } from '../../../src/theme/tokens';
import { useTheme } from '../../../src/theme/ThemeContext';

export default function Settings() {
  const prefs = usePreferences();
  const { ready, error } = firstLoad(prefs);
  const { session, signOut } = useAuth();
  const [currencyOpen, setCurrencyOpen] = useState(false);
  const [reminderTimeText, setReminderTimeText] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [importMessage, setImportMessage] = useState<string | null>(null);

  // Unsent entries and detected SMS are wiped on sign-out, so say so first.
  const confirmSignOut = async () => {
    const { queued } = getConnection();
    const detected = (await listDetections()).length;
    const lost = [
      queued > 0 && `${queued} ${queued === 1 ? 'entry has' : 'entries have'} not uploaded yet and will be lost.`,
      detected > 0 && `${detected} detected ${detected === 1 ? 'transaction' : 'transactions'} you haven't reviewed will be removed.`,
    ].filter(Boolean);
    if (lost.length === 0) return signOut();
    Alert.alert('Sign out?', lost.join('\n\n'), [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: signOut },
    ]);
  };

  const runImport = async () => {
    setImporting(true);
    setImportMessage(null);
    try {
      if (!(await requestReadSmsPermission())) {
        setImportMessage('Allow reading SMS to import past messages.');
        return;
      }
      const { added, since } = await importPastSms();
      const from = since.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
      setImportMessage(added === 0 ? 'Nothing new to import.' : `Added ${added} to Detected transactions (since ${from}).`);
    } catch (e) {
      setImportMessage(e instanceof Error ? e.message : 'Could not import past messages.');
    } finally {
      setImporting(false);
    }
  };

  // False when it didn't save, so the caller doesn't change the phone's side.
  const setPref = async (patch: Parameters<typeof updatePreferences>[0]): Promise<boolean> => {
    try {
      await updatePreferences(patch);
    } catch (e) {
      showSaveError(e);
      return false;
    }
    prefs.refetch();
    return true;
  };

  const commitReminderTime = async (text: string) => {
    const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(text.trim());
    if (!m) return;
    if (await setPref({ reminder_time: text.trim() })) await scheduleDailyReminder(Number(m[1]), Number(m[2]));
  };

  const alertsEnabled = !!prefs.data?.budget_alerts_enabled;
  // budget_alerts_enabled defaults to `true` at the database level (unlike the
  // other two toggles), so users who never tapped it have it reading ON with
  // the OS permission never requested — and scheduleNotificationAsync silently
  // does nothing on Android 13+ without POST_NOTIFICATIONS. Ask once on mount;
  // if denied, turn the preference off so the toggle stops claiming to be on.
  useEffect(() => {
    if (!session || !alertsEnabled) return;
    (async () => {
      if (await checkNotificationPermission()) return;
      if (!(await requestNotificationPermission())) await setPref({ budget_alerts_enabled: false });
    })().catch((e) => console.warn('Notification permission check failed', e));
    // setPref is recreated every render and only closes over stable imports.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, alertsEnabled]);

  if (!session) {
    return (
      <View style={styles.screen}>
        <SignInPrompt message="Sign in to see your account and settings." />
      </View>
    );
  }

  const email = session.user.email;

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        <Rise style={styles.profile}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>{email ? email[0].toUpperCase() : '·'}</Text>
          </View>
          <View>
            <Text style={styles.name}>{email}</Text>
            <Muted style={{ fontSize: 12.5 }}>Account · synced to this email</Muted>
          </View>
        </Rise>

        <View style={styles.section}>
          <K style={styles.sectionLabel}>Account</K>
          <Pressable style={styles.row} onPress={confirmSignOut}>
            <Text style={styles.rowLabel}>Sign out</Text>
            <Text style={styles.rowValue}>›</Text>
          </Pressable>
        </View>

        <ThemePicker />

        {!ready ? (
          error ? <Muted>Couldn&rsquo;t load your preferences. Leave and come back to try again.</Muted> : null
        ) : (
          <>
            <View style={styles.section}>
              <K style={styles.sectionLabel}>Money</K>
              <Pressable style={styles.row} onPress={() => setCurrencyOpen(true)}>
                <Text style={styles.rowLabel}>Currency</Text>
                <Text style={styles.rowValue}>{prefs.data?.currency_code ?? '—'} ›</Text>
              </Pressable>
              <View style={styles.row}>
                <Text style={styles.rowLabel}>Week starts on</Text>
                <Text style={styles.rowValue}>{prefs.data?.week_start === 'SUNDAY' ? 'Sunday' : 'Monday'}</Text>
              </View>
            </View>

            <View style={styles.section}>
              <K style={styles.sectionLabel}>Nudges</K>
              <View style={styles.row}>
                <Text style={styles.rowLabel}>Budget alerts</Text>
                <Toggle
                  testID="budget-alerts-switch"
                  value={!!prefs.data?.budget_alerts_enabled}
                  onValueChange={async (v) => {
                    if (v) {
                      const granted = await requestNotificationPermission();
                      if (!granted) return;
                    }
                    await setPref({ budget_alerts_enabled: v });
                  }}
                />
              </View>
              <View style={styles.row}>
                <Text style={styles.rowLabel}>Daily reminder</Text>
                <Toggle
                  testID="daily-reminder-switch"
                  value={!!prefs.data?.daily_reminder_enabled}
                  onValueChange={async (v) => {
                    if (v) {
                      const granted = await requestNotificationPermission();
                      if (!granted) return;
                      const seed = prefs.data?.reminder_time ?? '20:00';
                      const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(seed);
                      const [hour, minute] = m ? [Number(m[1]), Number(m[2])] : [20, 0];
                      if (await setPref({ daily_reminder_enabled: true, reminder_time: m ? seed : '20:00' })) {
                        await scheduleDailyReminder(hour, minute);
                      }
                    } else if (await setPref({ daily_reminder_enabled: false })) {
                      await cancelDailyReminder();
                    }
                  }}
                />
              </View>
              {!!prefs.data?.daily_reminder_enabled && (
                <View style={styles.row}>
                  <Text style={styles.rowLabel}>Reminder time</Text>
                  <Input
                    value={reminderTimeText ?? prefs.data?.reminder_time ?? '20:00'}
                    onChangeText={(text) => {
                      setReminderTimeText(text);
                      // Non-async handler: catch here so a failed reschedule/save
                      // never becomes an unhandled rejection.
                      commitReminderTime(text).catch((e) => console.warn('Could not update the reminder time', e));
                    }}
                    placeholder="HH:MM"
                    maxLength={5}
                    style={{ width: 80, textAlign: 'right' }}
                  />
                </View>
              )}
            </View>

            {Platform.OS === 'android' && (
              <View style={styles.section}>
                <K style={styles.sectionLabel}>SMS Detection</K>
                <View style={styles.row}>
                  <Text style={styles.rowLabel}>Detect transactions from SMS</Text>
                  <Toggle
                    testID="sms-detection-switch"
                    value={!!prefs.data?.sms_detection_enabled}
                    onValueChange={async (v) => {
                      if (v) {
                        const granted = await requestSmsPermission();
                        if (!granted) return;
                      }
                      if (!(await setPref({ sms_detection_enabled: v }))) return;
                      // Local mirror: the bootstrap hook runs before any session
                      // exists, so this — not the Supabase preference — is what
                      // actually stops detection when the toggle goes off.
                      await setSmsDetectionEnabled(v);
                    }}
                  />
                </View>
                <Pressable style={styles.row} onPress={runImport} disabled={importing}>
                  <Text style={styles.rowLabel}>Import past bank SMS</Text>
                  <Text style={styles.rowValue}>{importing ? 'Importing…' : '›'}</Text>
                </Pressable>
                {importMessage && <Muted style={{ fontSize: 12.5 }}>{importMessage}</Muted>}
              </View>
            )}
          </>
        )}

        <View style={styles.section}>
          <K style={styles.sectionLabel}>Privacy &amp; data</K>
          <Pressable style={styles.row} onPress={() => Alert.alert('Coming soon', 'CSV/JSON export is not built yet.')}>
            <Text style={styles.rowLabel}>Export a backup</Text>
            <Text style={styles.rowValue}>CSV, JSON ›</Text>
          </Pressable>
          <Pressable
            style={styles.row}
            onPress={() => Alert.alert('Not available yet', 'Account deletion is not built yet — contact support if you need this.')}
          >
            <Text style={[styles.rowLabel, { color: colors.accent }]}>Delete everything</Text>
            <Text style={styles.rowValue}>›</Text>
          </Pressable>
        </View>

        {/* Which code is running: the one built into the APK, or an over-the-air update. */}
        <Muted style={styles.version}>
          {Updates.isEmbeddedLaunch || !Updates.createdAt
            ? 'Built-in version'
            : `Update from ${Updates.createdAt.toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}`}
        </Muted>
      </ScrollView>

      <SelectModal
        visible={currencyOpen}
        title="Currency"
        options={CURRENCIES.map((c) => ({ id: c.code, label: c.code }))}
        onSelect={(opt) => setPref({ currency_code: opt.id })}
        onClose={() => setCurrencyOpen(false)}
      />
    </View>
  );
}

// Palette choice for this phone. Picking one redraws the app in it straight away.
function ThemePicker() {
  const { theme, setTheme } = useTheme();
  return (
    <View style={styles.section} accessibilityRole="radiogroup" accessibilityLabel="Theme">
      <K style={styles.sectionLabel}>Theme</K>
      {(Object.keys(palettes) as ThemeId[]).map((id) => {
        const p = palettes[id];
        const on = id === theme;
        return (
          <Pressable
            key={id}
            onPress={() => setTheme(id)}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            style={({ pressed }) => [styles.row, styles.themeRow, on && styles.themeRowOn, pressed && { opacity: 0.7 }]}
          >
            <View style={styles.swatches}>
              {[p.bg, p.surface, p.divider, p.muted, p.text, p.accent].map((c, i) => (
                <View key={i} style={[styles.swatch, { backgroundColor: c }]} />
              ))}
            </View>
            <Text style={styles.rowLabel}>{p.name}</Text>
            <Text style={[styles.themeCheck, !on && { opacity: 0 }]}>✓</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.bg },
    content: { padding: spacing.s4, paddingBottom: 100 },
    profile: { flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: spacing.s4 },
    avatar: {
      width: 48,
      height: 48,
      backgroundColor: colors.accent,
      alignItems: 'center',
      justifyContent: 'center',
    },
    avatarText: { fontFamily: fonts.display, fontSize: 24, color: colors.bg },
    name: { fontFamily: fonts.heading, fontSize: 16, color: colors.text },
    section: { marginBottom: 28 },
    sectionLabel: { marginBottom: 8 },
    row: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      gap: 12,
      minHeight: 56,
      paddingVertical: 8,
      borderTopWidth: 1,
      borderTopColor: colors.divider,
    },
    rowLabel: { fontFamily: fonts.bold, fontSize: 16, color: colors.text, flexShrink: 1 },
    themeRow: { justifyContent: 'flex-start', paddingHorizontal: 10 },
    themeRowOn: { backgroundColor: colors.surface },
    swatches: { flexDirection: 'row' },
    swatch: { width: 16, height: 24, marginLeft: -1, borderWidth: 1, borderColor: colors.divider },
    themeCheck: { marginLeft: 'auto', fontFamily: fonts.heading, fontSize: 16, color: colors.accent },
    rowValue: { fontFamily: fonts.bold, fontSize: 14, color: colors.muted },
    version: { fontSize: 12, textAlign: 'center', marginTop: spacing.s4 },
  })
);
