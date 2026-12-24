import { currentUserId, supabase } from '../supabaseClient';
import type { Budget } from '../types';

export async function listActiveBudgets(): Promise<Budget[]> {
  const { data, error } = await supabase
    .from('budgets')
    .select('*')
    .is('archived_at', null)
    .order('category_id', { ascending: true, nullsFirst: true });
  if (error) throw error;
  return data as Budget[];
}

export interface SetBudgetInput {
  category_id: string | null;
  amount: number;
  currency_code: string;
  start_date: string;
  end_date: string;
}

// Changes the active budget for this category (or the overall one when
// category_id is null) in place, or adds the first. One write either way, so a
// dropped connection can't remove the old limit without saving the new one.
export async function setBudget(input: SetBudgetInput): Promise<Budget> {
  const update = supabase.from('budgets').update({ amount: input.amount }).is('archived_at', null);
  const { data: updated, error: updateError } = await (
    input.category_id === null ? update.is('category_id', null) : update.eq('category_id', input.category_id)
  ).select('*');
  if (updateError) throw updateError;
  if (updated.length > 0) return updated[0] as Budget;

  const user_id = await currentUserId();
  const { data, error } = await supabase
    .from('budgets')
    .insert({
      user_id,
      category_id: input.category_id,
      amount: input.amount,
      currency_code: input.currency_code,
      period_kind: 'MONTHLY',
      start_date: input.start_date,
      end_date: input.end_date,
    })
    .select('*')
    .single();
  if (error) throw error;
  return data as Budget;
}
