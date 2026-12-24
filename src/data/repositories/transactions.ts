import { currentUserId, supabase } from '../supabaseClient';
import type { Transaction, TransactionType } from '../types';
import { ArchivedAccountError, PersistenceError, UnauthorizedError } from '../../application/transactions/errors';
import { InvalidAmountError, SameAccountTransferError, TransferPairCorruptError, isValidTransferPair } from '../../domain/transactionRules';

export interface TransferPair {
  out: Transaction;
  in: Transaction;
}

export interface NewTransaction {
  // Optional: set by the app so a retried upload can't create a duplicate.
  id?: string;
  accountId: string;
  categoryId: string | null;
  type: Extract<TransactionType, 'EXPENSE' | 'INCOME'>;
  amount: number;
  description?: string | null;
  occurredAt?: string;
  paidBackFor?: string | null;
}

export interface NewTransferPair {
  fromAccountId: string;
  toAccountId: string;
  amount: number;
  description?: string | null;
  occurredAt?: string;
}

// from/to optional: Accounts' net-worth calculation lists every transaction
// with no date range at all.
export interface TransactionFilter {
  from?: string; // ISO inclusive
  to?: string; // ISO exclusive
  search?: string;
}

// Deliberately has no accountId/type fields — Expense/Income account and
// transaction type are frozen immutable after creation (Core Transaction
// Loop design). There is no signature through which a caller could attempt
// to set them.
export interface TransactionPatch {
  amount?: number;
  categoryId?: string | null;
  description?: string | null;
  occurredAt?: string;
  paidBackFor?: string | null;
}

export interface UpdateTransferPairInput {
  transferGroupId: string;
  amount: number;
  description?: string | null;
  occurredAt: string;
  fromAccountId: string;
  toAccountId: string;
}

// Supabase returns at most 1000 rows per request and doesn't say when it cut
// some off, which would quietly make balances wrong.
const PAGE = 1000;

export async function listTransactions(filter: TransactionFilter = {}): Promise<Transaction[]> {
  const rows: Transaction[] = [];
  for (;;) {
    let query = supabase.from('transactions').select('*').is('archived_at', null);
    if (filter.from) query = query.gte('occurred_at', filter.from);
    if (filter.to) query = query.lt('occurred_at', filter.to);
    if (filter.search) query = query.ilike('description', `%${filter.search}%`);
    // The id settles ties, so no row is skipped or repeated between pages.
    const { data, error } = await query
      .order('occurred_at', { ascending: false })
      .order('id')
      .range(rows.length, rows.length + PAGE - 1);
    if (error) throw error;
    rows.push(...(data as Transaction[]));
    if (data.length < PAGE) return rows;
  }
}

export async function getTransaction(id: string): Promise<Transaction | null> {
  const { data, error } = await supabase.from('transactions').select('*').eq('id', id).maybeSingle();
  if (error) throw error;
  return data as Transaction | null;
}

export async function createTransaction(input: NewTransaction): Promise<Transaction> {
  const user_id = await currentUserId();
  const { data, error } = await supabase
    .from('transactions')
    .insert({
      ...(input.id ? { id: input.id } : {}),
      user_id,
      account_id: input.accountId,
      category_id: input.categoryId,
      type: input.type,
      amount: input.amount,
      currency_code: 'INR',
      description: input.description ?? null,
      occurred_at: input.occurredAt ?? new Date().toISOString(),
      paid_back_for: input.paidBackFor ?? null,
    })
    .select('*')
    .single();
  if (error) throw error;
  return data as Transaction;
}

// Supabase forwards JSON body keys to Postgres column names literally, so
// the camelCase patch must be mapped to snake_case — passing it straight
// through fails with PGRST204 ("Could not find the 'occurredAt' column...").
// Only fields present on the patch are sent, so an omitted field stays
// omitted rather than being sent as `undefined`.
export async function updateTransaction(id: string, patch: TransactionPatch): Promise<Transaction> {
  const payload: Partial<Pick<Transaction, 'category_id' | 'amount' | 'description' | 'occurred_at' | 'paid_back_for'>> = {};
  if (patch.amount !== undefined) payload.amount = patch.amount;
  if (patch.categoryId !== undefined) payload.category_id = patch.categoryId;
  if (patch.description !== undefined) payload.description = patch.description;
  if (patch.occurredAt !== undefined) payload.occurred_at = patch.occurredAt;
  if (patch.paidBackFor !== undefined) payload.paid_back_for = patch.paidBackFor;
  const { data, error } = await supabase.from('transactions').update(payload).eq('id', id).select('*').single();
  if (error) throw error;
  return data as Transaction;
}

export async function archiveTransaction(id: string): Promise<void> {
  const { error } = await supabase
    .from('transactions')
    .update({ archived_at: new Date().toISOString() })
    .eq('id', id);
  if (error) throw error;
}

function translateTransferRpcError(error: { message: string }): never {
  const msg = error.message;
  if (msg.includes('archived or not found')) throw new ArchivedAccountError();
  if (msg.includes('transfer pair is incomplete or already archived')) throw new TransferPairCorruptError();
  if (msg.includes('source and destination accounts must differ')) throw new SameAccountTransferError();
  if (msg.includes('amount must be greater than zero')) throw new InvalidAmountError();
  if (msg.includes('not authenticated')) throw new UnauthorizedError();
  throw new PersistenceError(msg, error);
}

export async function createTransferPair(input: NewTransferPair): Promise<TransferPair> {
  const { data, error } = await supabase.rpc('create_transfer', {
    p_from_account_id: input.fromAccountId,
    p_to_account_id: input.toAccountId,
    p_amount: input.amount,
    p_description: input.description ?? null,
    p_occurred_at: input.occurredAt ?? new Date().toISOString(),
  });
  if (error) translateTransferRpcError(error);
  const row = (data as any[])?.[0];
  if (!row) throw new PersistenceError('create_transfer returned no row');
  return { out: row.out_transaction as Transaction, in: row.in_transaction as Transaction };
}

export async function updateTransferPair(input: UpdateTransferPairInput): Promise<TransferPair> {
  const { data, error } = await supabase.rpc('update_transfer', {
    p_transfer_group_id: input.transferGroupId,
    p_amount: input.amount,
    p_description: input.description ?? null,
    p_occurred_at: input.occurredAt,
    p_from_account_id: input.fromAccountId,
    p_to_account_id: input.toAccountId,
  });
  if (error) translateTransferRpcError(error);
  const row = (data as any[])?.[0];
  if (!row) throw new TransferPairCorruptError();
  return { out: row.out_transaction as Transaction, in: row.in_transaction as Transaction };
}

export async function archiveTransferPair(transferGroupId: string): Promise<void> {
  const { error } = await supabase.rpc('archive_transfer', { p_transfer_group_id: transferGroupId });
  if (error) translateTransferRpcError(error);
}

// null = no transfer visible to the caller (nonexistent, or belongs to
// another user — RLS makes these indistinguishable, by design). Throws
// TransferPairCorruptError if the id IS visible but fails the pair
// invariant. Reuses the same isValidTransferPair predicate the unit tests
// exercise, so the corruption check here and the one proven correct in
// tests are the same code.
export async function getTransferPair(transferGroupId: string): Promise<TransferPair | null> {
  const { data, error } = await supabase
    .from('transactions')
    .select('*')
    .eq('transfer_group_id', transferGroupId)
    .is('archived_at', null);
  if (error) throw new PersistenceError(error.message, error);

  const rows = (data ?? []) as Transaction[];
  if (rows.length === 0) return null;
  if (rows.length !== 2) throw new TransferPairCorruptError();

  const [a, b] = rows;
  const toLeg = (t: Transaction) => ({
    userId: t.user_id,
    accountId: t.account_id,
    categoryId: t.category_id,
    type: t.type,
    amount: typeof t.amount === 'string' ? parseFloat(t.amount) : t.amount,
    description: t.description,
    occurredAt: t.occurred_at,
    transferGroupId: t.transfer_group_id,
    archivedAt: t.archived_at,
  });
  if (!isValidTransferPair(toLeg(a), toLeg(b))) throw new TransferPairCorruptError();

  const out = a.type === 'TRANSFER_OUT' ? a : b;
  const inLeg = a.type === 'TRANSFER_IN' ? a : b;
  return { out, in: inLeg };
}
