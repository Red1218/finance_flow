import { setBudget } from './budgets';
import { supabase } from '../supabaseClient';

jest.mock('../supabaseClient', () => ({ supabase: { from: jest.fn() }, currentUserId: async () => 'u1' }));

// Chainable and awaitable at any point, like supabase-js query builders.
function query(result: { data: unknown; error: unknown }) {
  const node: Record<string, jest.Mock | unknown> = { then: (resolve: (v: typeof result) => unknown) => resolve(result) };
  for (const m of ['update', 'insert', 'is', 'eq', 'select', 'single']) node[m] = jest.fn(() => node);
  return node;
}
const input = { category_id: 'cat-1', amount: 500, currency_code: 'INR', start_date: 'a', end_date: 'b' };
const from = supabase.from as jest.Mock;

beforeEach(() => from.mockReset());

it('changes an existing budget with one write, never archiving it first', async () => {
  const update = query({ data: [{ id: 'b1', amount: 500 }], error: null });
  from.mockReturnValueOnce(update);
  await expect(setBudget(input)).resolves.toMatchObject({ id: 'b1' });
  expect(update.update).toHaveBeenCalledWith({ amount: 500 });
  expect(from).toHaveBeenCalledTimes(1);
});

it('adds a budget when there is none yet', async () => {
  const insert = query({ data: { id: 'b2' }, error: null });
  from.mockReturnValueOnce(query({ data: [], error: null })).mockReturnValueOnce(insert);
  await expect(setBudget(input)).resolves.toMatchObject({ id: 'b2' });
  expect(insert.insert).toHaveBeenCalledWith(expect.objectContaining({ user_id: 'u1', category_id: 'cat-1', amount: 500 }));
});
