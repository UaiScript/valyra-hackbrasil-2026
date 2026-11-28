import { api } from './api/client';
import type { FinanceListTransactionsQuery, SummaryOut, TransactionOut } from '../lib/api/schema';
import { monthRange } from './insights';
import { shiftMonth } from './money';
import { useApi } from './useApi';

// A API pagina em até 200 itens; 5 páginas (1.000 lançamentos) cobrem com folga um mês ou
// um filtro da demo. Passando disso, a tela avisa que a estatística usa uma amostra.
const PAGE = 200;
const MAX_PAGES = 5;

export type TxSet = { items: TransactionOut[]; total: number; truncated: boolean };

/** Todas as transações de um filtro, página a página, para as estatísticas da tela. */
export async function fetchAllTransactions(query: FinanceListTransactionsQuery, signal?: AbortSignal): Promise<TxSet> {
  const items: TransactionOut[] = [];
  let total = 0;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const res = await api.listTransactions({ ...query, limit: PAGE, offset: page * PAGE }, signal);
    items.push(...res.items);
    total = res.total;
    if (items.length >= res.total || res.items.length === 0) break;
  }
  return { items, total, truncated: items.length < total };
}

/** Filtro da API para um mês inteiro: date_from/date_to inclusivos. */
export function monthQuery(month: string, accountId?: string): FinanceListTransactionsQuery {
  const { from, to } = monthRange(month);
  return { date_from: from, date_to: to, account_id: accountId || undefined };
}

/** Lançamentos de um mês inteiro (opcionalmente de uma conta). */
export function useMonthTransactions(month: string | undefined, accountId?: string) {
  return useApi(
    (signal) => (month ? fetchAllTransactions(monthQuery(month, accountId), signal) : new Promise<never>(() => {})),
    [month, accountId],
  );
}

/**
 * Resumos dos `count` meses anteriores a `month`, do mais antigo ao mais recente. Meses sem
 * nenhuma movimentação no começo da série ficam de fora: o histórico começa no primeiro mês real.
 */
export function useMonthHistory(month: string | undefined, count: number, accountId?: string) {
  return useApi<SummaryOut[]>(async (signal) => {
    if (!month) return new Promise<never>(() => {});
    const months = Array.from({ length: count }, (_, i) => shiftMonth(month, i - count));
    // Um mês que falhar sai do histórico sem derrubar os outros; o cache do cliente evita repetir GETs.
    const settled = await Promise.allSettled(months.map((m) => api.getSummary({ month: m, account_id: accountId || undefined }, signal)));
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
    const all = settled.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
    const first = all.findIndex((s) => s.categories.length > 0);
    return first < 0 ? [] : all.slice(first);
  }, [month, count, accountId]);
}
