import { listTransactions } from './transactions';
import { supabase } from '../supabaseClient';

jest.mock('../supabaseClient', () => ({ supabase: { from: jest.fn() } }));

it('keeps asking until every transaction has arrived', async () => {
  const all = Array.from({ length: 2300 }, (_, i) => ({ id: String(i) }));
  const query: Record<string, unknown> = {};
  for (const m of ['select', 'is', 'order']) query[m] = () => query;
  query.range = async (from: number, to: number) => ({ data: all.slice(from, to + 1), error: null });
  (supabase.from as jest.Mock).mockReturnValue(query);
  expect((await listTransactions()).map((t) => t.id)).toEqual(all.map((t) => t.id));
  expect(supabase.from).toHaveBeenCalledTimes(3);
});
