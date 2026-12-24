import * as Notifications from 'expo-notifications';
import type { Transaction } from '../data/types';
import { getPreferences } from '../data/repositories/preferences';
import { listActiveBudgets } from '../data/repositories/budgets';
import { getCategoryById } from '../data/repositories/categories';
import { getTransactions } from '../application/transactions';
import { budgetProgress } from '../domain/budget';
import { monthRange } from '../domain/dateRange';
import { toNumber } from '../domain/money';
import { attributePaidBack, spendAmount } from '../domain/transactionRules';
import { getLastAlertedThreshold, setLastAlertedThreshold } from './lastAlertedThreshold';

// Compares current spend against the highest threshold already alerted for
// this budget, rather than an "old pct vs new pct" delta — this handles a
// create, an amount edit, a category-change edit, and an archive uniformly
// (an edit that moves a transaction to a different category only ever needs
// the *new* category checked; the old one can only have gone down, which
// never fires).
export function nextAlertThreshold(currentPct: number, lastAlerted: 80 | 100 | null): 80 | 100 | null {
  if (currentPct >= 100) return lastAlerted === 100 ? null : 100;
  if (currentPct >= 80) return lastAlerted === null ? 80 : null;
  return null;
}

// Never rejects: every call site fires this off after a transaction
// create/edit/archive without awaiting it, so a notification failure can
// never read as — or delay — a save failure. Same posture as
// useSmsDetectionBootstrap.ts's internal error containment.
export async function checkBudgetAlerts(tx: Pick<Transaction, 'type' | 'category_id'>): Promise<void> {
  try {
    if (tx.type !== 'EXPENSE') return;

    const prefs = await getPreferences();
    if (!prefs?.budget_alerts_enabled) return;

    const budgets = await listActiveBudgets();
    const relevant = budgets.filter((b) => b.category_id === tx.category_id || b.category_id === null);
    if (relevant.length === 0) return;

    const now = new Date();
    const period = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const { from, to } = monthRange(now);
    const txs = attributePaidBack(await getTransactions({ from, to }));
    const totalSpend = txs.reduce((sum, t) => sum + spendAmount(t), 0);
    const categorySpend = tx.category_id
      ? txs.filter((t) => t.category_id === tx.category_id).reduce((sum, t) => sum + spendAmount(t), 0)
      : 0;

    for (const budget of relevant) {
      // Per-budget try: one budget failing to schedule must not skip its
      // siblings in the same save.
      try {
        const spend = budget.category_id === null ? totalSpend : categorySpend;
        const { pct } = budgetProgress(spend, toNumber(budget.amount));
        // The amount is part of the key so a changed limit alerts afresh.
        const alertId = `${budget.id}:${toNumber(budget.amount)}`;
        const lastAlerted = await getLastAlertedThreshold(alertId, period);
        const threshold = nextAlertThreshold(pct, lastAlerted);
        if (threshold === null) continue;

        const budgetLabel = budget.category_id
          ? `your ${(await getCategoryById(budget.category_id))?.name ?? 'this category'} budget`
          : 'your overall budget';
        await Notifications.scheduleNotificationAsync({
          content: {
            title: threshold === 100 ? 'Over budget' : 'Budget warning',
            body:
              threshold === 100
                ? `You've gone over ${budgetLabel} for this month.`
                : `You've used ${threshold}% of ${budgetLabel} this month.`,
            // Read by useNotificationTapObserver.ts to route a notification
            // tap to the Budgets tab.
            data: { url: '/(tabs)/budgets' },
          },
          // ChannelAwareTriggerInput: an immediate delivery that still lands on
          // the named channel created in data/native/notificationPermission.ts
          // (a bare `null` trigger falls back to expo-notifications' own channel).
          trigger: { channelId: 'default' },
        });
        await setLastAlertedThreshold(alertId, period, threshold);
      } catch (e) {
        console.warn('Budget alert failed for budget', budget.id, e);
      }
    }
  } catch (e) {
    console.warn('Budget alert check failed', e);
  }
}
