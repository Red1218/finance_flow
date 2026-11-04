import { useEffect } from 'react';
import { Platform } from 'react-native';
import { checkSmsPermission, subscribeToLiveSms, drainQueuedSms, type RawSmsEvent } from './native/smsListener';
import { parseSmsTransaction } from '../domain/smsDetection';
import { addDetection } from './repositories/pendingDetections';
import { isSmsDetectionEnabled } from './smsDetectionEnabled';

async function handleRawSms(event: RawSmsEvent): Promise<void> {
  const parsed = parseSmsTransaction(event.sender, event.body, new Date(event.timestamp));
  if (parsed) await addDetection(parsed);
}

// The native receiver queues every bank SMS before it emits it live, so a
// live SMS is handled by draining the queue. Handling only the live event left
// it queued, and it came back on the next start after being saved or dismissed.
async function drainAndDetect(): Promise<void> {
  for (const event of await drainQueuedSms()) await handleRawSms(event);
}

export function useSmsDetectionBootstrap(): void {
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    let cancelled = false;
    let unsubscribe: (() => void) | undefined;

    (async () => {
      // Two independent gates: the OS permission grant, and the app's own
      // Settings toggle (read locally, so it works signed out too).
      const granted = await checkSmsPermission();
      if (!granted || cancelled) return;
      if (!(await isSmsDetectionEnabled()) || cancelled) return;

      // Subscribe first, and keep the drain in its own try/catch: a corrupted
      // native queue must not also cost us live messages for the rest of the
      // session.
      unsubscribe = subscribeToLiveSms(() => {
        drainAndDetect().catch((e) => console.warn('SMS detection: handling live message failed', e));
      });
      if (cancelled) return;

      try {
        await drainAndDetect();
      } catch (e) {
        console.warn('SMS detection: draining the queued messages failed', e);
      }
    })().catch((e) => console.warn('SMS detection: bootstrap failed', e));

    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, []);
}
