import { useMemo, useState } from 'react';
import type { FC } from 'react';
import { CalendarClock, Repeat } from 'lucide-react';
import { api } from '../api/client';
import type { ProjectionOut } from '../../lib/api/schema';
import { formatCents, formatIsoDate, formatShortDate } from '../money';
import { ProjectionChart } from '../ProjectionChart';
import { Amount } from '../TransactionRow';
import { Async, Card, Empty, ErrorState } from '../ui';
import { useApi } from '../useApi';
import { t } from '../i18n';
import { Formula, StatGrid, TechDetails, Waterfall } from '../Insights';

const HORIZONS = [30, 60, 90] as const;

const Figures: FC<{ p: ProjectionOut }> = ({ p }) => {
  const end = p.items[p.items.length - 1];
  return (
    <div className="vx-hero vx-hero--projection">
      <div className="vx-hero__lead">
        <span className="vx-hero__label">{t('Saldo previsto em {date}', { date: formatShortDate(end.date) })}</span>
        <strong className={`vx-figure${end.balance_cents < 0 ? ' vx-figure--negative' : ''}`}>{formatCents(end.balance_cents)}</strong>
        <span className="app-muted">{t('Partindo de {value}, o saldo realizado de hoje ({date}).', { value: formatCents(p.start_balance_cents), date: formatIsoDate(p.today) })}</span>
      </div>
      <dl className="vx-facts">
        <div className={p.min_balance_cents < 0 ? 'vx-facts__item--danger' : undefined}>
          <dt>{t('Menor saldo no período')}</dt>
          <dd>{formatCents(p.min_balance_cents)}</dd>
          <span>{t('em {date}', { date: formatIsoDate(p.min_balance_date) })}</span>
        </div>
        <div>
          <dt>{t('Gasto variável estimado')}</dt>
          <dd>{formatCents(p.variable_daily_cents)}</dd>
          <span>{t('por dia')}</span>
        </div>
      </dl>
    </div>
  );
};

/** Decomposição da projeção: quanto cada componente soma ou tira até o fim do horizonte. */
function breakdown(p: ProjectionOut) {
  let recIn = 0;
  let recOut = 0;
  let variable = 0;
  for (const d of p.items) {
    variable += d.variable_cents;
    for (const r of d.recurrences) { if (r.amount_cents > 0) recIn += r.amount_cents; else recOut += r.amount_cents; }
  }
  const end = p.items[p.items.length - 1]?.balance_cents ?? p.start_balance_cents;
  const negative = p.items.filter((d) => d.balance_cents < 0);
  const biggest = p.items.flatMap((d) => d.recurrences.map((r) => ({ ...r, date: d.date }))).sort((a, b) => a.amount_cents - b.amount_cents)[0];
  return { recIn, recOut, variable, end, negative, biggest };
}

const Breakdown: FC<{ p: ProjectionOut }> = ({ p }) => {
  const b = breakdown(p);
  const net = b.end - p.start_balance_cents;
  return (
    <div className="app-grid app-grid--even">
      <Card title={t('De onde vem a variação')}>
        <p className="ix-lead">
          {net >= 0 ? t('Em {n} dias o saldo sobe', { n: p.days }) : t('Em {n} dias o saldo cai', { n: p.days })} <b className={net < 0 ? 'ix-neg' : 'ix-pos'}>{formatCents(Math.abs(net))}</b>:{' '}
          {t('as contas fixas respondem por {fixed} e o gasto do dia a dia por {variable}.', { fixed: formatCents(b.recIn + b.recOut), variable: formatCents(b.variable) })}
        </p>
        <Waterfall steps={[
          { label: t('Saldo de hoje'), value: p.start_balance_cents, kind: 'total' },
          { label: t('Entradas recorrentes'), value: b.recIn, kind: 'delta' },
          { label: t('Contas recorrentes'), value: b.recOut, kind: 'delta' },
          { label: t('Gasto variável'), value: b.variable, kind: 'delta' },
          { label: t('Saldo em {date}', { date: formatShortDate(b.end === p.start_balance_cents && !p.items.length ? p.today : p.items[p.items.length - 1].date) }), value: b.end, kind: 'total' },
        ]} />
      </Card>
      <Card title={t('Indicadores do horizonte')}>
        <StatGrid label={t('Indicadores da projeção')} cols={3} items={[
          { label: t('Variação líquida por dia'), value: formatCents(Math.round(net / Math.max(p.days, 1))), hint: t('média do horizonte'), tone: net < 0 ? 'bad' : 'good' },
          { label: t('Dias abaixo de zero'), value: b.negative.length, hint: b.negative[0] ? t('o primeiro em {date}', { date: formatShortDate(b.negative[0].date) }) : t('nenhum no horizonte'), tone: b.negative.length ? 'bad' : 'good' },
          { label: t('Folga mínima'), value: formatCents(p.min_balance_cents), hint: t('em {date}', { date: formatShortDate(p.min_balance_date) }), tone: p.min_balance_cents < 0 ? 'bad' : 'neutral' },
          { label: t('Peso do variável'), value: `${b.recOut + b.variable === 0 ? 0 : Math.round((b.variable * 100) / (b.recOut + b.variable))}%`, hint: t('das saídas previstas') },
          { label: t('Maior conta prevista'), value: b.biggest && b.biggest.amount_cents < 0 ? formatCents(b.biggest.amount_cents) : '—', hint: b.biggest && b.biggest.amount_cents < 0 ? `${b.biggest.description} · ${formatShortDate(b.biggest.date)}` : t('sem contas no horizonte') },
          { label: t('Recorrências no horizonte'), value: p.items.reduce((a, d) => a + d.recurrences.length, 0), hint: t('eventos com data prevista') },
        ]} />
      </Card>
    </div>
  );
};

/** Tabela dia a dia da projeção, com os componentes de cada dia. */
const DailyTable: FC<{ p: ProjectionOut }> = ({ p }) => (
  <div className="app-table-wrap ix-daily">
    <table className="app-table">
      <thead><tr><th>{t('Dia')}</th><th className="app-num">{t('Recorrente')}</th><th className="app-num">{t('Variável')}</th><th className="app-num">{t('Saldo previsto')}</th><th>{t('Eventos')}</th></tr></thead>
      <tbody>
        {p.items.map((d) => (
          <tr key={d.date} className={d.balance_cents < 0 ? 'ix-row--neg' : d.date === p.min_balance_date ? 'ix-row--min' : undefined}>
            <td>{formatIsoDate(d.date)}</td>
            <td className="app-num">{d.recurring_cents ? <Amount cents={d.recurring_cents} /> : '—'}</td>
            <td className="app-num"><Amount cents={d.variable_cents} /></td>
            <td className="app-num"><b>{formatCents(d.balance_cents)}</b></td>
            <td className="ix-daily__events">{d.recurrences.map((r) => r.description).join(', ')}</td>
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);

const Upcoming: FC<{ p: ProjectionOut }> = ({ p }) => {
  const rows = p.items.flatMap((d) => d.recurrences.map((r) => ({ ...r, date: d.date })));
  if (rows.length === 0) return <Empty>{t('Nenhuma recorrência prevista neste horizonte.')}</Empty>;
  return (
    <ul className="vx-timeline">
      {rows.map((r, i) => (
        <li key={`${r.date}-${i}`}>
          <time dateTime={r.date}>{formatShortDate(r.date)}</time>
          <span className="vx-timeline__desc"><Repeat size={14} aria-hidden="true" /><span className="vx-timeline__text">{t(r.description)}</span></span>
          <Amount cents={r.amount_cents} />
        </li>
      ))}
    </ul>
  );
};

export const Projection: FC = () => {
  const accounts = useApi((s) => api.listAccounts(s), []);
  const [accountId, setAccountId] = useState('');
  const [days, setDays] = useState<number>(30);
  const list = accounts.state.data?.items ?? [];
  const selected = accountId || list[0]?.id || '';
  const projection = useApi((s) => (selected ? api.getProjection(selected, days, s) : new Promise<never>(() => {})), [selected, days]);
  const accountName = useMemo(() => list.find((a) => a.id === selected)?.name, [list, selected]);

  return (
    <div className="app-stack app-stack--loose">
      <div className="vx-toolbar">
        <p className="vx-lede">
          {t('Quanto deve sobrar na conta')}{accountName ? <> <strong>{accountName}</strong></> : null} {t('nos próximos dias, somando as contas recorrentes e o ritmo de gastos dos últimos 90 dias.')}
        </p>
        <div className="vx-toolbar__controls">
          {list.length > 1 && (
            <label className="vx-select">{t('Conta')}
              <select value={selected} onChange={(e) => setAccountId(e.target.value)}>
                {list.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </label>
          )}
          <div className="vx-segmented" role="radiogroup" aria-label={t('Horizonte da projeção')}>
            {HORIZONS.map((h) => (
              <button key={h} type="button" role="radio" aria-checked={days === h} onClick={() => setDays(h)}>{t('{n} dias', { n: h })}</button>
            ))}
          </div>
        </div>
      </div>

      {accounts.state.status === 'error' ? <ErrorState error={accounts.state.error} onRetry={accounts.reload} />
        : accounts.state.status === 'success' && list.length === 0 ? <Empty>{t('Nenhuma conta cadastrada. Rode o seed da API.')}</Empty> : (
        <Async state={projection.state} onRetry={projection.reload}>
          {(p) => (
            <>
              <Figures p={p} />
              <section className="vx-panel" aria-labelledby="proj-chart-title">
                <header className="vx-panel__header">
                  <h2 id="proj-chart-title">{t('Saldo dia a dia')}</h2>
                  <span className="vx-legend">
                    <span className="vx-legend__item vx-legend__item--line">{t('Saldo previsto')}</span>
                    <span className="vx-legend__item vx-legend__item--event">{t('Recorrência')}</span>
                  </span>
                </header>
                <ProjectionChart projection={p} />
              </section>
              <Breakdown p={p} />
              <div className="app-grid app-grid--even">
                <Card title={t('Recorrências previstas')} action={<CalendarClock size={18} className="app-muted" aria-hidden="true" />}>
                  <Upcoming p={p} />
                </Card>
                {/* Texto espelha as regras da ADR-0010; ao mudar um limiar lá, atualize aqui. */}
                <Card title={t('Como a projeção é feita')}>
                  <ul className="vx-method">
                    <li>{t('Começa no saldo realizado de hoje, a partir do saldo de referência da conta.')}</li>
                    <li>{t('Cada conta recorrente (pelo menos 3 meses, intervalo de 25 a 35 dias, valor estável) é prevista pelo intervalo e pelo valor medianos.')}</li>
                    <li>{t('Os demais gastos entram como uma média diária das saídas não recorrentes dos últimos 90 dias, arredondada para cima.')}</li>
                    <li>{t('Entradas avulsas ficam de fora. São valores previstos, não realizados.')}</li>
                  </ul>
                </Card>
              </div>
              <TechDetails title={t('Tabela dia a dia e fórmulas')}>
                <dl className="ix-formulas">
                  <Formula term={t('Saldo previsto do dia')} expr={t('saldo do dia anterior + recorrências do dia + gasto variável diário')} />
                  <Formula term={t('Gasto variável diário')} expr={t('⌈ saídas não recorrentes dos últimos 90 dias ÷ 90 ⌉ = {value}', { value: formatCents(p.variable_daily_cents) })}>{t('Arredondado para cima: a projeção erra para o lado prudente.')}</Formula>
                  <Formula term={t('Recorrência')} expr={t('≥ 3 ocorrências, intervalo mediano de 25 a 35 dias, valor estável')}>{t('Data e valor previstos pela mediana dos intervalos e dos valores.')}</Formula>
                </dl>
                <DailyTable p={p} />
              </TechDetails>
            </>
          )}
        </Async>
      )}
    </div>
  );
};
