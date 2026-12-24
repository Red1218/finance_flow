import AsyncStorage from '@react-native-async-storage/async-storage';
import { removeDatedCopies } from './offline';

it('removes only the piled-up dated copies, not the all-time, month or named ones', async () => {
  const keep = [
    'financeflow.cache.transactions::',
    'financeflow.cache.transactions:2026-09-30T18:30:00.000Z:2026-10-31T18:30:00.000Z',
    'financeflow.cache.transactions:history',
    'financeflow.outbox',
  ];
  const old = 'financeflow.cache.transactions:2026-07-26T16:12:09.123Z:';
  await AsyncStorage.multiSet([...keep, old].map((k) => [k, '[]']));
  await removeDatedCopies();
  expect([...(await AsyncStorage.getAllKeys())].sort()).toEqual([...keep].sort());
});
