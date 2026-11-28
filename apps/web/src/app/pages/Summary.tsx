import { useMemo, useState } from 'react';
import type { FC } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, Inbox, Sparkles } from 'lucide-react';
import { api } from '../api/client';
import { askHref } from '../api/ai';
import type { CategoryTotalOut, SummaryOut, TransactionOut } from '../../lib/api/schema';
import { BudgetList } from '../Budget';
import { formatCents, formatIsoDate, formatMonth, shiftMonth } from '../money';
import { ROUTES } from '../router';
import { Amount, TransactionFlags } from '../TransactionRow';
import { Async, Card, Empty } from '../ui';
import { useApi } from '../useApi';
import { CategoryTxList, Delta, Formula, MonthBars, PaceChart, SplitBar, StatGrid, TechDetails, useExpanded } from '../Insights';
import {
  cumulativeByDay, daysInMonth, elapsedDays, fixedVsVariable, hhi, hhiLabel, meanCents, medianCents, outflows, pctChange, share,
  topMerchants,
} from '../insights';
import { useMonthHistory, useMonthTransactions } from '../insightsData';
import type { TxSet } from '../insightsData';

/** Barras simples por categoria; a Central e outras telas reaproveitam. */
export const CategoryBars: FC<{ items: CategoryTotalOut[]; total: number; tone: 'out' | 'in' }> = ({ items, total, tone }) => (
  <ul className={`vx-bars vx-bars--${tone}`}>
    {items.map((c) => {
      const pct = share(c.total_cents, total);
      return (
        <li key={c.category.id}>
          <div className="vx-bars__row">
            <span className="vx-bars__name">{c.category.name}</span>
            <span className="vx-bars__count">{c.count === 1 ? '1 lançamento' : `${c.count} lançamentos`}</span>
            <strong className="vx-bars__value">{formatCents(c.total_cents)}</strong>
          </div>
          <div className="vx-bars__track" aria-hidden="true"><span style={{ width: `${Math.max(pct, 1)}%` }} /></div>
          <span className="vx-bars__pct">{pct}% do total</span>
        </li>
      );
    })}
  </ul>
);

export const MonthTotals: FC<{ s: SummaryOut; prev?: SummaryOut }> = ({ s, prev }) => {
  // Taxa de poupança: quanto da entrada sobrou no mês. Sem entrada, não há base.
  const savings = s.income_cents > 0 ? Math.round((s.net_cents * 100) / s.income_cents) : null;
  return (
    <dl className="vx-totals">
      <div>
        <dt>Entradas</dt>
        <dd className={s.income_cents > 0 ? 'vx-totals__in' : undefined}>{formatCents(s.income_cents)}</dd>
        {prev && <Delta pct={pctChange(s.income_cents, prev.income_cents)} upIsGood />}
      </div>
      <div>
        <dt>Saídas</dt>
        <dd>{formatCents(s.expenses_cents)}</dd>
        {prev && <Delta pct={pctChange(Math.abs(s.expenses_cents), Math.abs(prev.expenses_cents))} />}
      </div>
      <div className="vx-totals__net">
        <dt>Resultado do mês</dt>
        <dd className={s.net_cents < 0 ? 'vx-totals__neg' : s.net_cents > 0 ? 'vx-totals__in' : undefined}>{formatCents(s.net_cents)}</dd>
        {savings !== null && <span className="vx-totals__hint">{savings >= 0 ? `Sobrou ${savings}% do que entrou` : `Gastou ${-savings}% além do que entrou`}</span>}
      </div>
    </dl>
  );
};

/**
 * Tabela de categorias: valor, participação, quantidade, ticket médio e variação contra o
 * mês anterior. Clicar abre os lançamentos que formam o total.
 */
const CategoryBreakdown: FC<{ items: CategoryTotalOut[]; total: number; tone: 'out' | 'in'; prev?: SummaryOut; txs?: TransactionOut[] }> = ({ items, total, tone, prev, txs }) => {
  const { open, toggle } = useExpanded();
  const prevMap = new Map((prev?.categories ?? []).map((c) => [c.category.id, c.total_cents]));
  return (
    <ul className={`ix-cats ix-cats--${tone}`}>
      {items.map((c) => {
        const pct = share(c.total_cents, total);
        const before = prevMap.get(c.category.id);
        const isOpen = open === c.category.id;
        const avg = Math.round(Math.abs(c.total_cents) / Math.max(c.count, 1));
        return (
          <li key={c.category.id} className={isOpen ? 'ix-cat ix-cat--open' : 'ix-cat'}>
            <button type="button" className="ix-cat__head" aria-expanded={isOpen} onClick={() => toggle(c.category.id)}>
              <span className="ix-cat__name">{c.category.name}</span>
              <span className="ix-cat__meta">{c.count === 1 ? '1 lançamento' : `${c.count} lançamentos`} · ticket médio {formatCents(avg)}</span>
              <strong className="ix-cat__value">{formatCents(c.total_cents)}</strong>
              <ChevronDown size={16} className="ix-cat__chev" aria-hidden="true" />
            </button>
            <div className="ix-cat__bar" aria-hidden="true"><span style={{ width: `${Math.max(pct, 1)}%` }} /></div>
            <div className="ix-cat__foot">
              <span>{pct}% do total</span>
              {prev && (before === undefined
                ? <span className="ix-delta ix-delta--neutral">nova no mês</span>
                : <Delta pct={pctChange(Math.abs(c.total_cents), Math.abs(before))} upIsGood={tone === 'in'} label={`vs ${formatCents(Math.abs(before))}`} />)}
            </div>
            {isOpen && <CategoryTxList items={(txs ?? []).filter((t) => t.category.id === c.category.id)} />}
          </li>
        );
      })}
    </ul>
  );
};

/** Lista das maiores saídas do mês, com os selos da API. */
const TopExpenses: FC<{ items: TransactionOut[] }> = ({ items }) => {
  const top = items.filter((t) => t.amount_cents < 0).sort((a, b) => a.amount_cents - b.amount_cents).slice(0, 8);
  if (!top.length) return <Empty>Nenhuma saída no mês.</Empty>;
  return (
    <ol className="ix-rank">
      {top.map((t, i) => (
        <li key={t.id}>
          <span className="ix-rank__pos">{i + 1}</span>
          <span className="ix-rank__body">
            <span className="ix-rank__title">{t.description}<TransactionFlags t={t} /></span>
            <small>{formatIsoDate(t.date)} · {t.category.name}</small>
          </span>
          <Amount cents={t.amount_cents} />
        </li>
      ))}
    </ol>
  );
};

const MonthBudgets: FC<{ month: string }> = ({ month }) => {
  const budgets = useApi((sig) => api.getBudgets({ month }, sig), [month]);
  const items = budgets.state.data?.items ?? [];
  return (
    <Card title="Orçamento do mês" action={<a className="app-link" href={ROUTES.budgets}>Gerenciar</a>}>
      {items.length ? <BudgetList items={items} /> : <Empty>Sem limites definidos. <a className="app-link" href={ROUTES.budgets}>Definir tetos</a>.</Empty>}
    </Card>
  );
};

/** Leitura técnica do mês: indicadores calculados sobre os lançamentos realizados. */
const MonthStats: FC<{ s: SummaryOut; txs?: TxSet }> = ({ s, txs }) => {
  const items = txs?.items ?? [];
  const outs = outflows(items);
  const elapsed = Math.max(elapsedDays(s.month, s.today), 1);
  const perDay = Math.round(Math.abs(s.expenses_cents) / elapsed);
  const biggest = items.filter((t) => t.amount_cents < 0).sort((a, b) => a.amount_cents - b.amount_cents)[0];
  const expenseParts = s.categories.filter((c) => c.category.kind === 'expense').map((c) => c.total_cents);
  const conc = hhi(expenseParts);
  const top3 = [...expenseParts].sort((a, b) => a - b).slice(0, 3);
  return (
    <StatGrid label="Indicadores do mês" cols={6} items={[
      { label: 'Lançamentos', value: txs ? items.length : '—', hint: `${outs.length} saídas · ${items.length - outs.length} entradas` },
      { label: 'Gasto médio por dia', value: formatCents(perDay), hint: `${elapsed} ${elapsed === 1 ? 'dia' : 'dias'} considerados` },
      { label: 'Ticket médio', value: txs ? formatCents(meanCents(outs)) : '—', hint: txs ? `mediana ${formatCents(medianCents(outs))}` : 'por saída' },
      { label: 'Maior saída', value: biggest ? formatCents(-biggest.amount_cents) : '—', hint: biggest ? biggest.description : 'sem saídas', tone: 'warn' },
      { label: 'Top 3 categorias', value: `${share(top3.reduce((a, b) => a + b, 0), s.expenses_cents)}%`, hint: 'das saídas do mês' },
      { label: 'Concentração', value: conc.toLocaleString('pt-BR'), hint: `índice HHI · ${hhiLabel(conc)}` },
    ]} />
  );
};

const MonthBody: FC<{ s: SummaryOut; accountId: string }> = ({ s, accountId }) => {
  const prevMonth = shiftMonth(s.month, -1);
  const prev = useApi((sig) => api.getSummary({ month: prevMonth, account_id: accountId || undefined }, sig), [prevMonth, accountId]);
  const txs = useMonthTransactions(s.month, accountId);
  const prevTxs = useMonthTransactions(prevMonth, accountId);
  const history = useMonthHistory(s.month, 5, accountId);
  const p = prev.state.data && prev.state.data.categories.length ? prev.state.data : undefined;
  const items = txs.state.data?.items;

  const expenses = s.categories.filter((c) => c.category.kind === 'expense').sort((a, b) => a.total_cents - b.total_cents);
  const income = s.categories.filter((c) => c.category.kind === 'income').sort((a, b) => b.total_cents - a.total_cents);
  const split = useMemo(() => fixedVsVariable(items ?? []), [items]);
  const merchants = useMemo(() => topMerchants(items ?? [], 6), [items]);
  const isCurrent = s.today.slice(0, 7) === s.month;
  const elapsed = elapsedDays(s.month, s.today);
  const current = useMemo(() => cumulativeByDay(items ?? [], s.month, elapsed), [items, s.month, elapsed]);
  const previous = useMemo(() => cumulativeByDay(prevTxs.state.data?.items ?? [], prevMonth), [prevTxs.state.data, prevMonth]);
  const sameDayPrev = previous[Math.min(elapsed, previous.length) - 1] ?? 0;
  const nowSpent = current[current.length - 1] ?? 0;
  const paceDelta = pctChange(nowSpent, sameDayPrev);
  const rows = [...(history.state.data ?? []), s].map((h) => ({ month: h.month, income: h.income_cents, expenses: h.expenses_cents, net: h.net_cents }));
  const avgNet = rows.length > 1 ? Math.round(rows.slice(0, -1).reduce((a, r) => a + r.net, 0) / (rows.length - 1)) : null;

  return (
    <>
      <MonthStats s={s} txs={txs.state.data} />

      <div className="app-grid app-grid--wide-left">
        <Card title="Para onde foi o dinheiro" action={<span className="app-muted ix-hint">Toque numa categoria para ver os lançamentos</span>}>
          {expenses.length ? <CategoryBreakdown items={expenses} total={s.expenses_cents} tone="out" prev={p} txs={items} /> : <Empty>Nenhuma saída no mês.</Empty>}
        </Card>
        <div className="app-stack app-stack--loose">
          <Card title="Maiores despesas do mês">
            {items ? <TopExpenses items={items} /> : <p className="app-muted">Carregando lançamentos…</p>}
          </Card>
          <Card title="Fixas x variáveis">
            <p className="app-muted ix-sub">Fixas são as contas que a Valyra reconheceu como recorrentes (repetem todo mês com valor parecido).</p>
            {items ? <SplitBar parts={[{ label: 'Fixas (recorrentes)', value: split.fixed, tone: 'royal' }, { label: 'Variáveis', value: split.variable, tone: 'cyan' }]} /> : <p className="app-muted">Carregando…</p>}
          </Card>
        </div>
      </div>

      <div className="app-grid app-grid--even">
        <Card title={isCurrent ? 'Ritmo de gasto: este mês x anterior' : 'Gasto acumulado no mês'}>
          {items && prevTxs.state.data ? (
            <>
              <p className="ix-lead">
                {isCurrent && sameDayPrev > 0 && paceDelta !== null
                  ? <>Até o dia {elapsed}, você gastou <b>{formatCents(nowSpent)}</b>, {paceDelta === 0 ? 'o mesmo que' : paceDelta > 0 ? <b className="ix-neg">{paceDelta}% a mais que</b> : <b className="ix-pos">{-paceDelta}% a menos que</b>} no mesmo ponto de {formatMonth(prevMonth)}.</>
                  : <>Total de saídas no mês: <b>{formatCents(nowSpent)}</b>{previous.length ? <>; {formatMonth(prevMonth)} fechou em {formatCents(previous[previous.length - 1])}.</> : '.'}</>}
              </p>
              <PaceChart current={current} previous={previous} days={daysInMonth(s.month)} currentLabel={formatMonth(s.month)} previousLabel={formatMonth(prevMonth)} />
            </>
          ) : <p className="app-muted">Carregando lançamentos…</p>}
        </Card>
        <Card title="Histórico mensal">
          {rows.length > 1 ? (
            <>
              <p className="ix-lead">
                {avgNet !== null && <>Resultado médio dos meses anteriores: <b className={avgNet < 0 ? 'ix-neg' : 'ix-pos'}>{formatCents(avgNet)}</b>. </>}
                {formatMonth(s.month)}: <b className={s.net_cents < 0 ? 'ix-neg' : 'ix-pos'}>{formatCents(s.net_cents)}</b>{isCurrent ? ' até hoje' : ''}.
              </p>
              <MonthBars rows={rows} current={s.month} />
            </>
          ) : <p className="app-muted">{history.state.status === 'loading' ? 'Carregando histórico…' : 'Ainda não há meses anteriores para comparar.'}</p>}
        </Card>
      </div>

      <div className="app-grid app-grid--wide-left">
        <div className="app-stack app-stack--loose">
          <Card title="De onde veio">
            {income.length ? <CategoryBreakdown items={income} total={s.income_cents} tone="in" prev={p} txs={items} /> : <Empty>Nenhuma entrada no mês.</Empty>}
          </Card>
          <Card title="Onde o dinheiro mais saiu" action={<span className="app-muted ix-hint">por estabelecimento</span>}>
            {merchants.length ? (
              <ul className="ix-merchants">
                {merchants.map((m) => (
                  <li key={m.key}>
                    <span className="ix-merchants__name">{m.label}</span>
                    <small>{m.count}× · média {formatCents(Math.round(m.total / m.count))}</small>
                    <b>{formatCents(-m.total)}</b>
                  </li>
                ))}
              </ul>
            ) : <p className="app-muted">{items ? 'Nenhuma saída no mês.' : 'Carregando…'}</p>}
          </Card>
        </div>
        <MonthBudgets month={s.month} />
      </div>

      <TechDetails title="Como estes números são calculados">
        <dl className="ix-formulas">
          <Formula term="Resultado do mês" expr="entradas − saídas realizadas no mês">Só o que já aconteceu; nada aqui é previsão.</Formula>
          <Formula term="Taxa de poupança" expr="resultado ÷ entradas × 100">Quanto da renda sobrou. Abaixo de zero, o mês gastou mais do que entrou.</Formula>
          <Formula term="Gasto médio por dia" expr="saídas ÷ dias vividos do mês">No mês corrente conta até hoje; em meses passados, o mês inteiro.</Formula>
          <Formula term="Ticket médio e mediana" expr="média e valor do meio das saídas">A mediana resiste a uma compra grande isolada; se ela for bem menor que a média, poucas compras puxam o total.</Formula>
          <Formula term="Variação" expr="(mês − mês anterior) ÷ |mês anterior| × 100">Em gastos, ▲ é ruim; em entradas, ▲ é bom. “Sem base” quando o mês anterior não teve valor.</Formula>
          <Formula term="Concentração (HHI)" expr="Σ (participação % de cada categoria)²">De 0 a 10.000: abaixo de 1.500 o gasto é distribuído; acima de 2.500, concentrado em poucas categorias.</Formula>
          <Formula term="Ritmo" expr="gasto acumulado até o dia N x mesmo dia N do mês anterior">Compara o mesmo ponto do calendário, não o mês inteiro.</Formula>
          <Formula term="Fixas x variáveis" expr="recorrência detectada pela API (≥ 3 meses, intervalo de 25 a 35 dias)">A mesma regra da projeção de caixa (ADR-0010).</Formula>
        </dl>
        <p className="ix-note">
          Fonte: resumo mensal e lista de transações da API, em centavos inteiros. {txs.state.data?.truncated && `Estatísticas sobre os primeiros ${txs.state.data.items.length} de ${txs.state.data.total} lançamentos. `}
          <a className="cx-why" href={askHref(`Explique meu resumo de ${formatMonth(s.month)}: o que mais pesou e como ficou contra o mês anterior?`)}><Sparkles size={11} aria-hidden="true" />Pedir explicação à Valyra AI</a>
        </p>
      </TechDetails>
    </>
  );
};

export const Summary: FC = () => {
  const accounts = useApi((s) => api.listAccounts(s), []);
  const [accountId, setAccountId] = useState('');
  const [month, setMonth] = useState<string | undefined>(undefined);
  const summary = useApi((s) => api.getSummary({ account_id: accountId || undefined, month }, s), [accountId, month]);
  const shown = summary.state.data;
  const current = shown?.month;
  const prevMonth = current ? shiftMonth(current, -1) : undefined;
  const prev = useApi((sig) => (prevMonth ? api.getSummary({ month: prevMonth, account_id: accountId || undefined }, sig) : new Promise<never>(() => {})), [prevMonth, accountId]);
  const todayMonth = shown?.today.slice(0, 7);
  // Meses futuros não têm movimentação realizada; o botão para no mês de hoje.
  const canNext = current !== undefined && todayMonth !== undefined && current < todayMonth;
  const p = prev.state.data && prev.state.data.categories.length ? prev.state.data : undefined;

  return (
    <div className="app-stack app-stack--loose">
      <div className="vx-toolbar">
        <div className="vx-month" aria-live="polite">
          <button type="button" className="vx-icon-btn" aria-label="Mês anterior" disabled={!current} onClick={() => current && setMonth(shiftMonth(current, -1))}><ChevronLeft size={18} /></button>
          <h2 className="vx-month__name">{current ? formatMonth(current) : 'Carregando…'}</h2>
          <button type="button" className="vx-icon-btn" aria-label="Próximo mês" disabled={!canNext} onClick={() => current && setMonth(shiftMonth(current, 1))}><ChevronRight size={18} /></button>
        </div>
        <label className="vx-select">Conta
          <select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            <option value="">Todas as contas</option>
            {accounts.state.data?.items.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </label>
      </div>

      <Async state={summary.state} onRetry={summary.reload}>
        {(s) => (
          <>
            <div className="vx-hero">
              <div className="vx-hero__lead">
                <span className="vx-hero__label">Saldo realizado hoje, {formatIsoDate(s.today)}</span>
                {s.realized_balance_cents === null
                  ? <strong className="vx-figure vx-figure--muted">Indisponível</strong>
                  : <strong className="vx-figure">{formatCents(s.realized_balance_cents)}</strong>}
                <span className="app-muted">
                  {s.realized_balance_cents === null
                    ? 'O saldo de referência de alguma conta é posterior a hoje.'
                    : 'Saldo de referência mais o que entrou e saiu depois dele, até hoje.'}
                </span>
              </div>
              <MonthTotals s={s} prev={p} />
            </div>

            {s.categories.length === 0 ? (
              <div className="vx-empty">
                <Inbox size={28} aria-hidden="true" />
                <h2>Sem movimentações em {formatMonth(s.month)}</h2>
                <p>Os lançamentos aparecem aqui conforme são importados.</p>
                <div className="vx-empty__actions">
                  <button type="button" className="button button--primary button--sm" onClick={() => setMonth(shiftMonth(s.month, -1))}>Ver {formatMonth(shiftMonth(s.month, -1))}</button>
                  <a className="button button--ghost button--sm" href={ROUTES.import}>Importar CSV</a>
                </div>
              </div>
            ) : <MonthBody key={`${s.month}-${accountId}`} s={s} accountId={accountId} />}
          </>
        )}
      </Async>
    </div>
  );
};
