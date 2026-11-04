import { renderHook, waitFor } from '@testing-library/react-native';
import { useLiveQuery } from './useLiveQuery';
import { getConnection, markOnline, readCache, writeCache } from '../data/offline';

// Runs the focus effect once on mount, as a focused screen would.
jest.mock('@react-navigation/native', () => ({
  useFocusEffect: (effect: () => void) => require('react').useEffect(effect, [effect]),
}));

// What supabase-js returns when the fetch itself fails.
const offline = { message: 'TypeError: Network request failed' };

beforeEach(() => markOnline());

it('shows the saved copy when the fetch fails for lack of a connection', async () => {
  writeCache('budgets', [{ id: 'b1' }]);
  const { result } = renderHook(() => useLiveQuery(() => Promise.reject(offline), [], 'budgets'));
  await waitFor(() => expect(result.current.data).toEqual([{ id: 'b1' }]));
  expect(result.current.error).toBeNull();
  expect(getConnection().offline).toBe(true);
});

it('shows the error, not a saved copy, when Supabase refuses the request', async () => {
  writeCache('accounts', [{ id: 'a1' }]);
  const { result } = renderHook(() => useLiveQuery(() => Promise.reject(new Error('permission denied')), [], 'accounts'));
  await waitFor(() => expect(result.current.error).toBe('permission denied'));
  expect(result.current.data).toBeNull();
});

it('saves a good result so it can be shown offline later', async () => {
  const { result } = renderHook(() => useLiveQuery(() => Promise.resolve([{ id: 'c1' }]), [], 'categories'));
  await waitFor(() => expect(result.current.data).toEqual([{ id: 'c1' }]));
  await waitFor(async () => expect(await readCache('categories')).toEqual([{ id: 'c1' }]));
  const { result: later } = renderHook(() => useLiveQuery(() => Promise.reject(offline), [], 'categories'));
  await waitFor(() => expect(later.current.data).toEqual([{ id: 'c1' }]));
});
