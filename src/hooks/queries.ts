import { useCallback, useMemo } from 'react';
import { useLiveQuery } from './useLiveQuery';
import { listAccounts } from '../data/repositories/accounts';
import { listBills } from '../data/repositories/bills';
import { listActiveBudgets } from '../data/repositories/budgets';
import { listCategories } from '../data/repositories/categories';
import { getPreferences } from '../data/repositories/preferences';
import { getQueuedTransactions, getTransactions, type TransactionFilter } from '../application/transactions';
import type { CategoryKind } from '../data/types';

// The last argument to useLiveQuery is the key the result is saved under for
// offline use.

export function useAccounts() {
  return useLiveQuery(() => listAccounts(), [], 'accounts');
}

export function useBudgets() {
  return useLiveQuery(() => listActiveBudgets(), [], 'budgets');
}

export function useCategories(kind?: CategoryKind) {
  return useLiveQuery(() => listCategories(kind), [kind], `categories:${kind ?? 'all'}`);
}

export function usePreferences() {
  return useLiveQuery(() => getPreferences(), [], 'preferences');
}

// Supabase rows plus anything saved offline that hasn't uploaded yet, so
// totals include it straight away. Searches aren't saved for offline.
// A range that moves every day needs a fixed `saveAs` name, or each day (or
// each visit) leaves another copy on the phone until its storage is full.
export function useTransactions(params: TransactionFilter = {}, saveAs = `${params.from ?? ''}:${params.to ?? ''}`) {
  const server = useLiveQuery(
    () => getTransactions(params),
    [params.from, params.to, params.search],
    params.search ? undefined : `transactions:${saveAs}`
  );
  const queued = useLiveQuery(() => getQueuedTransactions(params), [params.from, params.to, params.search]);
  const data = useMemo(() => {
    if (!server.data) return null;
    const ids = new Set(server.data.map((t) => t.id));
    const waiting = (queued.data ?? []).filter((t) => !ids.has(t.id));
    if (waiting.length === 0) return server.data;
    return [...waiting, ...server.data].sort((a, b) => Date.parse(b.occurred_at) - Date.parse(a.occurred_at));
  }, [server.data, queued.data]);
  const { refetch: refetchServer } = server;
  const { refetch: refetchQueued } = queued;
  const refetch = useCallback(() => {
    refetchServer();
    refetchQueued();
  }, [refetchServer, refetchQueued]);
  return { ...server, data, refetch };
}

// Expenses from the last 30 days — what a "Paid back for" picker offers.
export function useRecentExpenses() {
  const from = useMemo(() => new Date(Date.now() - 30 * 86400000).toISOString(), []);
  const recent = useTransactions({ from }, 'recent');
  return useMemo(() => (recent.data ?? []).filter((t) => t.type === 'EXPENSE' && !t.pending), [recent.data]);
}

export function useBills() {
  return useLiveQuery(() => listBills(), [], 'bills');
}
