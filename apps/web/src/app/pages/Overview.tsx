import { useState } from 'react';
import type { FC, FormEvent } from 'react';
import { ArrowUpRight, BellRing, Pencil, Radar, Repeat, Sparkles, TrendingUp } from 'lucide-react';
import { api, describeError } from '../api/client';
import type { AccountOut, AccountUpdate } from '../../lib/api/schema';
import { centsToInput, formatCents, formatIsoDate, formatMonth, formatShortDate, parseReaisToCents, shiftMonth } from '../money';
import { BudgetList, BudgetMeter, usedPercent } from '../Budget';
import { CANDLE_PERIODS, CandleChart, HeroArt, Sparkline } from '../Market';
import type { CandlePeriod } from '../Market';
import { TickerBar } from '../TickerBar';
import { ProfileFocus } from '../ProfileUI';
import { ROUTES } from '../router';
import { TransactionSummary } from '../TransactionRow';
import { Async, Card, Empty, NoticeBar } from '../ui';
import type { Notice } from '../ui';
import { MODULES } from '../modules';
import { useApi } from '../useApi';
import { plural, t } from '../i18n';
import { Delta } from '../Insights';
import { elapsedDays, pctChange, share } from '../insights';

/**
 * Destaque da Central: saldo realizado em evidência, a arte com a trajetória prevista e,
 * embaixo, a faixa de indicadores. Realizado e previsto ficam sempre rotulados à parte;
 * todos os números vêm prontos da API (resumo, projeção, orçamento e alertas).
 */
const Hero: FC<{ account: AccountOut; reloadKey: number }> = ({ account, reloadKey }) => {
  const summary = useApi((s) => api.getSummary({ account_id: account.id }, s), [account.id, reloadKey]);
  const projection = useApi((s) => api.getProjection(account.id, 30, s), [account.id, reloadKey]);
  const budgets = useApi((s) => api.getBudgets({}, s), [reloadKey]);
  const alerts = useApi((s) => api.listAlerts(s), []);
  const anomalies = useApi((s) => api.listTransactions({ is_anomaly: true, limit: 1 }, s), []);
  const s = summary.state.data;
  const p = projection.state.data;
  const b = budgets.state.data;
  const fresh = alerts.state.data?.items.filter((a) => a.status === 'new').length ?? 0;
  const signals = fresh + (anomalies.state.data?.total ?? 0);
  const budgetPct = b && b.total_limit_cents > 0 ? usedPercent(b.total_spent_cents, b.total_limit_cents) : null;
  const dash = (st: { status: string }) => (st.status === 'error' ? t('Indisponível') : '—');
  return (
    <section className="cx-hero cx-span-8" aria-label={t('Saldo de hoje e indicadores')}>
      <div className="cx-hero__body">
        <span className="cx-eyebrow">{t('Saldo realizado')} · {s ? formatIsoDate(s.today) : t('hoje')}</span>
        <strong className="cx-hero__figure">{s ? (s.realized_balance_cents === null ? t('Indisponível') : formatCents(s.realized_balance_cents)) : dash(summary.state)}</strong>
        <p className="cx-hero__lede">{account.name}. {t('Saldo de referência mais tudo o que entrou e saiu até hoje.')}</p>
        <div className="cx-hero__actions">
          <a className="cx-pill cx-pill--light" href={ROUTES.ai}><Sparkles size={16} aria-hidden="true" />{t('Pergunte ao Valyra')}</a>
          <a className="cx-pill cx-pill--ghost" href={ROUTES.projection}>{t('Ver projeção')}<ArrowUpRight size={16} aria-hidden="true" /></a>
        </div>
      </div>
      <HeroArt projection={p} />
      <dl className="cx-hero__kpis">
        <a href={ROUTES.summary} className="cx-kpi cx-kpi--amber">
          <dt>{t('Resultado do mês')}</dt>
          <dd className={s && s.net_cents < 0 ? 'cx-neg' : undefined}>{s ? formatCents(s.net_cents) : dash(summary.state)}</dd>
          <span className="cx-kpi__bar" aria-hidden="true" />
        </a>
        <a href={ROUTES.projection} className="cx-kpi cx-kpi--coral">
          <dt>{t('Menor saldo · 30 dias')}</dt>
          <dd className={p && p.min_balance_cents < 0 ? 'cx-neg' : undefined}>{p ? formatCents(p.min_balance_cents) : dash(projection.state)}</dd>
          <span className="cx-kpi__hint">{p ? t('previsto para {date}', { date: formatShortDate(p.min_balance_date) }) : t('previsão')}</span>
          <span className="cx-kpi__bar" aria-hidden="true" />
        </a>
        {/* "Quanto cabe hoje": o back divide o teto restante pelos dias do mês, em centavos. */}
        <a href={ROUTES.budgets} className="cx-kpi cx-kpi--lime">
          <dt>{t('Cabe por dia')}</dt>
          <dd className={b?.daily_allowance_cents === 0 ? 'cx-neg' : undefined}>
            {b ? (b.daily_allowance_cents === null ? t('Sem tetos') : formatCents(b.daily_allowance_cents)) : dash(budgets.state)}
          </dd>
          <span className="cx-kpi__hint">
            {b && b.daily_allowance_cents !== null
              ? plural(b.days_left, '{n} dia restante · {pct}% usado', '{n} dias restantes · {pct}% usado', { pct: budgetPct ?? 0 })
              : t('defina tetos no orçamento')}
          </span>
          <span className="cx-kpi__bar" aria-hidden="true" />
        </a>
        <a href={ROUTES.alerts} className="cx-kpi cx-kpi--sky">
          <dt>{t('Sinais ativos')}</dt>
          <dd>{alerts.state.data && anomalies.state.data ? signals : '—'}</dd>
          <span className="cx-kpi__bar" aria-hidden="true" />
        </a>
      </dl>
    </section>
  );
};

/** Saldo previsto em linha fina, com a mesma série do gráfico detalhado. */
const ForecastCard: FC<{ account: AccountOut; reloadKey: number }> = ({ account, reloadKey }) => {
  const projection = useApi((s) => api.getProjection(account.id, 30, s), [account.id, reloadKey]);
  const p = projection.state.data;
  const end = p?.items[p.items.length - 1];
  return (
    <a className="cx-card cx-forecast cx-span-4" href={ROUTES.projection}>
      <span className="cx-card__title">{t('Saldo previsto · 30 dias')}</span>
      {p && end ? (
        <>
          <strong className={`cx-card__figure${end.balance_cents < 0 ? ' cx-neg' : ''}`}>{formatCents(end.balance_cents)}</strong>
          <span className="cx-card__hint">{t('em {date} · previsão', { date: formatShortDate(end.date) })}</span>
          <Sparkline values={[p.start_balance_cents, ...p.items.map((d) => d.balance_cents)]} width={320} height={92} className="cx-spark--amber" />
        </>
      ) : <span className="cx-card__hint">{projection.state.status === 'error' ? t('Projeção indisponível.') : t('Calculando…')}</span>}
    </a>
  );
};

const BudgetCard: FC<{ reloadKey: number }> = ({ reloadKey }) => {
  const budgets = useApi((s) => api.getBudgets({}, s), [reloadKey]);
  const b = budgets.state.data;
  const available = b ? b.total_limit_cents - b.total_spent_cents : 0;
  const over = b?.items.filter((i) => i.status === 'over').length ?? 0;
  return (
    <a className="cx-card cx-budget-card cx-span-4" href={ROUTES.budgets}>
      <span className="cx-card__title">{t('Orçamento do mês')}</span>
      {b && b.items.length > 0 ? (
        <>
          <strong className={`cx-card__figure cx-card__figure--lime${available < 0 ? ' cx-neg' : ''}`}>{formatCents(Math.abs(available))}</strong>
          <span className="cx-card__hint">{available < 0 ? t('acima do limite') : t('disponível')} · {t('{spent} de {limit}', { spent: formatCents(b.total_spent_cents), limit: formatCents(b.total_limit_cents) })}{over ? ` · ${plural(over, '{n} estourado', '{n} estourados')}` : ''}</span>
          <BudgetMeter spent={b.total_spent_cents} limit={b.total_limit_cents} status={over ? 'over' : usedPercent(b.total_spent_cents, b.total_limit_cents) >= 80 ? 'warning' : 'ok'} />
        </>
      ) : <span className="cx-card__hint">{b ? t('Defina tetos por categoria para acompanhar aqui.') : t('Carregando…')}</span>}
    </a>
  );
};

const PERIOD_KEY = 'valyra:candle-period';
function readPeriod(): CandlePeriod {
  try {
    const v = window.localStorage.getItem(PERIOD_KEY);
    return v === 'day' || v === 'month' ? v : 'week';
  } catch { return 'week'; }
}

const CandlesCard: FC<{ account: AccountOut; reloadKey: number }> = ({ account, reloadKey }) => {
  // Período de exibição escolhido por quem vê; cada um pede à API o horizonte que precisa.
  const [period, setPeriod] = useState<CandlePeriod>(readPeriod);
  const meta = CANDLE_PERIODS[period];
  // A resposta guarda o período que a pediu: useApi mantém o dado anterior durante a
  // recarga, e desenhar 35 dias como "mês" mostraria velas e legenda erradas por um instante.
  const projection = useApi((s) => api.getProjection(account.id, meta.days, s).then((data) => ({ period, data })), [account.id, reloadKey, period]);
  const loaded = projection.state.data;
  const shown = loaded && loaded.period === period ? loaded.data : undefined;
  function choose(next: CandlePeriod) {
    setPeriod(next);
    try { window.localStorage.setItem(PERIOD_KEY, next); } catch { /* vale só nesta visita */ }
  }
  return (
    <section className="app-card cx-panel cx-span-8">
      <header className="app-card__header cx-candles__header">
        <h2>{t(meta.title)}</h2>
        <div className="vx-segmented cx-period" role="radiogroup" aria-label={t('Período de cada vela')}>
          {(Object.keys(CANDLE_PERIODS) as CandlePeriod[]).map((k) => (
            <button key={k} type="button" role="radio" aria-checked={period === k} onClick={() => choose(k)}>{t(CANDLE_PERIODS[k].label)}</button>
          ))}
        </div>
        <a className="app-link" href={ROUTES.projection}>{t('Detalhar')}<ArrowUpRight size={14} aria-hidden="true" /></a>
      </header>
      {shown ? <CandleChart projection={shown} period={period} /> : <span className="app-muted">{projection.state.status === 'error' ? t('Projeção indisponível.') : t('Calculando projeção…')}</span>}
      {shown && <p className="cx-caption">{t(period === 'day' ? 'Cada vela é um dia previsto ({days} dias à frente): abre no saldo do período anterior e fecha no último dia. Base: saldo realizado de hoje, recorrências detectadas e média de gastos variáveis ({value}/dia).' : period === 'week' ? 'Cada vela é uma semana prevista ({days} dias à frente): abre no saldo do período anterior e fecha no último dia. Base: saldo realizado de hoje, recorrências detectadas e média de gastos variáveis ({value}/dia).' : 'Cada vela é um mês previsto ({days} dias à frente): abre no saldo do período anterior e fecha no último dia. Base: saldo realizado de hoje, recorrências detectadas e média de gastos variáveis ({value}/dia).', { days: meta.days, value: formatCents(shown.variable_daily_cents) })}</p>}
    </section>
  );
};

/** Radar: o que os cálculos sinalizaram, com atalho para pedir explicação à IA. */
const SignalRadar: FC = () => {
  const alerts = useApi((s) => api.listAlerts(s), []);
  const anomalies = useApi((s) => api.listTransactions({ is_anomaly: true, limit: 3 }, s), []);
  const recurring = useApi((s) => api.listTransactions({ is_recurring: true, limit: 1 }, s), []);
  const fresh = alerts.state.data?.items.filter((a) => a.status === 'new') ?? [];
  const atypical = anomalies.state.data;
  return (
    <section className="app-card cx-panel cx-radar cx-span-4">
      <header className="app-card__header"><h2><Radar size={14} aria-hidden="true" />{t('Radar de sinais')}</h2></header>
      <ul className="cx-signals">
        <li className={fresh.length ? 'cx-signal cx-signal--warning' : 'cx-signal'}>
          <BellRing size={16} aria-hidden="true" />
          <a href={ROUTES.alerts}><span><b>{fresh.length}</b> {fresh.length === 1 ? t('alerta novo') : t('alertas novos')}</span>{fresh[0] ? <small>{t(fresh[0].title)}</small> : <small>{t('Nenhuma pressão de caixa')}</small>}</a>
        </li>
        <li className={atypical?.total ? 'cx-signal cx-signal--warning' : 'cx-signal'}>
          <TrendingUp size={16} aria-hidden="true" />
          <a href={ROUTES.transactions}><span><b>{atypical?.total ?? '—'}</b> {atypical?.total === 1 ? t('gasto atípico') : t('gastos atípicos')}</span>{atypical?.items[0] ? <small>{atypical.items[0].description} · {formatCents(atypical.items[0].amount_cents)}</small> : <small>{t('Acima do padrão da categoria')}</small>}</a>
        </li>
        <li className="cx-signal cx-signal--info">
          <Repeat size={16} aria-hidden="true" />
          <a href={ROUTES.transactions}><span><b>{recurring.state.data?.total ?? '—'}</b> {t('lançamentos recorrentes')}</span><small>{t('Base das previsões de caixa')}</small></a>
        </li>
      </ul>
      <a className="cx-ask" href={ROUTES.ai}>
        <Sparkles size={16} aria-hidden="true" />
        <span><b>{MODULES.ai.title} · {t('Pergunte ao Valyra')}</b><small>{MODULES.ai.subtitle}: {t('explicações em linguagem simples, com evidências citadas')}</small></span>
        <ArrowUpRight size={16} aria-hidden="true" />
      </a>
    </section>
  );
};

const BudgetPanel: FC<{ reloadKey: number }> = ({ reloadKey }) => {
  const budgets = useApi((s) => api.getBudgets({}, s), [reloadKey]);
  return (
    <section className="app-card cx-panel">
      <header className="app-card__header"><h2>{t('Orçamento do mês')}</h2><a className="app-link" href={ROUTES.budgets}>{t('Gerenciar')}</a></header>
      <Async state={budgets.state} onRetry={budgets.reload}>
        {(b) => b.items.length === 0
          ? <Empty>{t('Nenhum limite definido.')} <a className="app-link" href={ROUTES.budgets}>{t('Definir tetos por categoria')}</a>.</Empty>
          : <BudgetList items={b.items} max={5} />}
      </Async>
    </section>
  );
};

/**
 * Pulso do mês na Central: onde o dinheiro está indo agora e como isso se compara ao mesmo
 * ponto do mês anterior. Os totais vêm do resumo mensal da API; aqui só há comparação.
 */
const MonthPulse: FC = () => {
  const summary = useApi((s) => api.getSummary({}, s), []);
  const s = summary.state.data;
  const prevMonth = s?.month ? shiftMonth(s.month, -1) : undefined;
  const prev = useApi((sig) => (prevMonth ? api.getSummary({ month: prevMonth }, sig) : new Promise<never>(() => {})), [prevMonth]);
  const p = prev.state.data;
  // Resposta incompleta (API acordando) não pode derrubar a Central.
  if (!s || !Array.isArray(s.categories) || !s.month) return <section className="app-card cx-panel"><header className="app-card__header"><h2>{t('Pulso do mês')}</h2></header><span className="app-muted">{summary.state.status === 'error' ? t('Resumo indisponível.') : t('Carregando…')}</span></section>;
  const expenses = s.categories.filter((c) => c.category.kind === 'expense').sort((a, b) => a.total_cents - b.total_cents);
  const prevMap = new Map((p?.categories ?? []).map((c) => [c.category.id, c.total_cents]));
  const elapsed = Math.max(elapsedDays(s.month, s.today), 1);
  const perDay = Math.round(Math.abs(s.expenses_cents) / elapsed);
  const prevPerDay = p ? Math.round(Math.abs(p.expenses_cents) / elapsedDays(p.month, s.today)) : 0;
  const savings = s.income_cents > 0 ? Math.round((s.net_cents * 100) / s.income_cents) : null;
  return (
    <section className="app-card cx-panel ix-pulse">
      <header className="app-card__header"><h2>{t('Pulso do mês')}</h2><a className="app-link" href={ROUTES.summary}>{t('Abrir resumo')}<ArrowUpRight size={14} aria-hidden="true" /></a></header>
      <dl className="ix-pulse__kpis">
        <div><dt>{t('Gasto por dia')}</dt><dd>{formatCents(perDay)}</dd>{p && <Delta pct={pctChange(perDay, prevPerDay)} label={t('vs {month}', { month: formatMonth(p.month) })} />}</div>
        <div><dt>{t('Taxa de poupança')}</dt><dd className={savings !== null && savings < 0 ? 'cx-neg' : undefined}>{savings === null ? '—' : `${savings}%`}</dd><span className="ix-pulse__hint">{t('do que entrou, sobrou')}</span></div>
      </dl>
      {expenses.length ? (
        <ul className="ix-minibars">
          {expenses.slice(0, 4).map((c) => {
            const before = prevMap.get(c.category.id);
            return (
              <li key={c.category.id}>
                <span>{t(c.category.name)}</span>
                <span className="ix-minibars__track" aria-hidden="true"><i style={{ width: `${Math.max(share(c.total_cents, s.expenses_cents), 1)}%` }} /></span>
                <b>{formatCents(Math.abs(c.total_cents))}</b>
                {before !== undefined ? <Delta pct={pctChange(Math.abs(c.total_cents), Math.abs(before))} label={t('vs mês anterior')} /> : <small>{t('nova')}</small>}
              </li>
            );
          })}
        </ul>
      ) : <Empty>{t('Sem saídas neste mês ainda.')}</Empty>}
    </section>
  );
};


// Getters: lidos na renderização, já no idioma do seletor PT/EN.
const STATUS_LABEL = {
  get processing() { return t('Processando'); },
  get completed() { return t('Concluído'); },
  get failed() { return t('Falhou'); },
};

const AccountEditor: FC<{ account: AccountOut; onSaved: (a: AccountOut) => void; onCancel: () => void }> = ({ account, onSaved, onCancel }) => {
  const [name, setName] = useState(account.name);
  const [balance, setBalance] = useState(centsToInput(account.balance_cents));
  const [asOf, setAsOf] = useState(account.balance_as_of);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const cents = parseReaisToCents(balance);
    if (cents === null) { setError(t('Use o formato {example} para o saldo.', { example: centsToInput(123456) })); return; }
    if (!name.trim()) { setError(t('Informe um nome para a conta.')); return; }
    // Só envia o que mudou: os campos do AccountUpdate são omissíveis.
    const body: AccountUpdate = {};
    if (name.trim() !== account.name) body.name = name.trim();
    if (cents !== account.balance_cents) body.balance_cents = cents;
    if (asOf !== account.balance_as_of) body.balance_as_of = asOf;
    if (Object.keys(body).length === 0) { onCancel(); return; }
    setSaving(true);
    setError(null);
    try {
      onSaved(await api.updateAccount(account.id, body));
    } catch (err) {
      setError(describeError(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="app-form" onSubmit={submit}>
      <label>{t('Nome')}<input value={name} onChange={(e) => setName(e.target.value)} required /></label>
      <label>{t('Saldo de referência (R$)')}<input value={balance} onChange={(e) => setBalance(e.target.value)} inputMode="decimal" placeholder={formatCents(123456).replace('R$ ', '')} required /></label>
      <label>{t('Saldo em')}<input type="date" value={asOf} onChange={(e) => setAsOf(e.target.value)} required /></label>
      {error && <p className="app-field-error" role="alert">{error}</p>}
      <div className="app-form__actions">
        <button type="button" className="button button--ghost button--sm" onClick={onCancel}>{t('Cancelar')}</button>
        <button type="submit" className="button button--primary button--sm" disabled={saving}>{saving ? t('Salvando…') : t('Salvar')}</button>
      </div>
    </form>
  );
};

export const Overview: FC = () => {
  const accounts = useApi((s) => api.listAccounts(s), []);
  const recent = useApi((s) => api.listTransactions({ limit: 6 }, s), []);
  const batches = useApi((s) => api.listImportBatches({ limit: 5 }, s), []);
  const [editing, setEditing] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice>(null);
  // Editar o saldo de referência muda o realizado e a projeção: recarrega o painel.
  const [heroKey, setHeroKey] = useState(0);

  const account = accounts.state.data?.items[0];

  return (
    <div className="cx-grid">
      <ProfileFocus />
      <TickerBar />
      {account ? <Hero account={account} reloadKey={heroKey} /> : <div className="cx-placeholder cx-span-8" aria-hidden="true" />}
      {account ? (
        <div className="cx-stack cx-span-4">
          <ForecastCard account={account} reloadKey={heroKey} />
          <BudgetCard reloadKey={heroKey} />
        </div>
      ) : <div className="cx-placeholder cx-span-4" aria-hidden="true" />}
      {account ? <CandlesCard account={account} reloadKey={heroKey} /> : <div className="cx-placeholder cx-placeholder--candles cx-span-8" aria-hidden="true" />}
      <SignalRadar />
      <BudgetPanel reloadKey={heroKey} />
      <MonthPulse />
      <NoticeBar notice={notice} onClose={() => setNotice(null)} />
      <Card title={t('Contas')} className="cx-order-accounts">
        <Async state={accounts.state} onRetry={accounts.reload}>
          {(page) => page.items.length === 0 ? <Empty>{t('Nenhuma conta cadastrada. Rode o seed da API.')}</Empty> : (
            <ul className="app-accounts">
              {page.items.map((account) => (
                <li key={account.id} className="app-account">
                  {editing === account.id ? (
                    <AccountEditor
                      account={account}
                      onCancel={() => setEditing(null)}
                      onSaved={(updated) => {
                        setEditing(null);
                        setHeroKey((k) => k + 1);
                        accounts.setState({ status: 'success', data: { ...page, items: page.items.map((a) => (a.id === updated.id ? updated : a)) } });
                        setNotice({ kind: 'success', text: t('Conta “{name}” atualizada.', { name: updated.name }) });
                      }}
                    />
                  ) : (
                    <>
                      <div>
                        <span className="app-muted">{account.name}</span>
                        <strong className="app-balance">{formatCents(account.balance_cents)}</strong>
                        <span className="app-muted">{t('Saldo de referência em {date}', { date: formatIsoDate(account.balance_as_of) })}</span>
                      </div>
                      <button type="button" className="button button--outline button--sm" onClick={() => setEditing(account.id)}>
                        <Pencil size={14} aria-hidden="true" />{t('Editar')}
                      </button>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Async>
      </Card>

      <Card title={t('Importações recentes')} className="cx-order-imports" action={<a className="app-link" href={ROUTES.import}>{t('Importar')}</a>}>
        <Async state={batches.state} onRetry={batches.reload}>
          {(page) => page.items.length === 0 ? <Empty>{t('Nenhuma importação feita.')}</Empty> : (
            <div className="app-table-wrap">
            <table className="app-table">
              <thead><tr><th>{t('Status')}</th><th>{t('Linhas')}</th><th>{t('Importadas')}</th><th>{t('Duplicadas')}</th><th>{t('Rejeitadas')}</th></tr></thead>
              <tbody>
                {page.items.map((b) => (
                  <tr key={b.id}>
                    <td><span className={`app-badge app-badge--${b.status}`}>{STATUS_LABEL[b.status]}</span></td>
                    <td>{b.rows_total}</td><td>{b.rows_imported}</td><td>{b.rows_duplicated}</td><td>{b.rows_rejected}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          )}
        </Async>
      </Card>
      <Card title={t('Últimas transações')} className="cx-order-recent" action={<a className="app-link" href={ROUTES.transactions}>{t('Ver todas')}</a>}>
        <Async state={recent.state} onRetry={recent.reload}>
          {(page) => page.items.length === 0
            ? <Empty>{t('Sem transações ainda.')} <a className="app-link" href={ROUTES.import}>{t('Importe um CSV')}</a>.</Empty>
            : <ul className="app-tx-list">{page.items.map((tx) => <TransactionSummary key={tx.id} t={tx} />)}</ul>}
        </Async>
      </Card>

    </div>
  );
};
