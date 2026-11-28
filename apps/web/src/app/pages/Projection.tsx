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
import { Formula, StatGrid, TechDetails, Waterfall } from '../Insights';

const HORIZONS = [30, 60, 90] as const;

const Figures: FC<{ p: ProjectionOut }> = ({ p }) => {
  const end = p.items[p.items.length - 1];
  return (
    <div className="vx-hero vx-hero--projection">
      <div className="vx-hero__lead">
        <span className="vx-hero__label">Saldo previsto em {formatShortDate(end.date)}</span>
        <strong className={`vx-figure${end.balance_cents < 0 ? ' vx-figure--negative' : ''}`}>{formatCents(end.balance_cents)}</strong>
        <span className="app-muted">Partindo de {formatCents(p.start_balance_cents)}, o saldo realizado de hoje ({formatIsoDate(p.today)}).</span>
      </div>
      <dl className="vx-facts">
        <div className={p.min_balance_cents < 0 ? 'vx-facts__item--danger' : undefined}>
          <dt>Menor saldo no período</dt>
          <dd>{formatCents(p.min_balance_cents)}</dd>
          <span>em {formatIsoDate(p.min_balance_date)}</span>
        </div>
        <div>
          <dt>Gasto variável estimado</dt>
          <dd>{formatCents(p.variable_daily_cents)}</dd>
          <span>por dia</span>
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
      <Card title="De onde vem a variação">
        <p className="ix-lead">
          Em {p.days} dias o saldo {net >= 0 ? 'sobe' : 'cai'} <b className={net < 0 ? 'ix-neg' : 'ix-pos'}>{formatCents(Math.abs(net))}</b>:
          as contas fixas respondem por {formatCents(b.recIn + b.recOut)} e o gasto do dia a dia por {formatCents(b.variable)}.
        </p>
        <Waterfall steps={[
          { label: 'Saldo de hoje', value: p.start_balance_cents, kind: 'total' },
          { label: 'Entradas recorrentes', value: b.recIn, kind: 'delta' },
          { label: 'Contas recorrentes', value: b.recOut, kind: 'delta' },
          { label: 'Gasto variável', value: b.variable, kind: 'delta' },
          { label: `Saldo em ${formatShortDate(b.end === p.start_balance_cents && !p.items.length ? p.today : p.items[p.items.length - 1].date)}`, value: b.end, kind: 'total' },
        ]} />
      </Card>
      <Card title="Indicadores do horizonte">
        <StatGrid label="Indicadores da projeção" cols={3} items={[
          { label: 'Variação líquida por dia', value: formatCents(Math.round(net / Math.max(p.days, 1))), hint: 'média do horizonte', tone: net < 0 ? 'bad' : 'good' },
          { label: 'Dias abaixo de zero', value: b.negative.length, hint: b.negative[0] ? `o primeiro em ${formatShortDate(b.negative[0].date)}` : 'nenhum no horizonte', tone: b.negative.length ? 'bad' : 'good' },
          { label: 'Folga mínima', value: formatCents(p.min_balance_cents), hint: `em ${formatShortDate(p.min_balance_date)}`, tone: p.min_balance_cents < 0 ? 'bad' : 'neutral' },
          { label: 'Peso do variável', value: `${b.recOut + b.variable === 0 ? 0 : Math.round((b.variable * 100) / (b.recOut + b.variable))}%`, hint: 'das saídas previstas' },
          { label: 'Maior conta prevista', value: b.biggest && b.biggest.amount_cents < 0 ? formatCents(b.biggest.amount_cents) : '—', hint: b.biggest && b.biggest.amount_cents < 0 ? `${b.biggest.description} · ${formatShortDate(b.biggest.date)}` : 'sem contas no horizonte' },
          { label: 'Recorrências no horizonte', value: p.items.reduce((a, d) => a + d.recurrences.length, 0), hint: 'eventos com data prevista' },
        ]} />
      </Card>
    </div>
  );
};

/** Tabela dia a dia da projeção, com os componentes de cada dia. */
const DailyTable: FC<{ p: ProjectionOut }> = ({ p }) => (
  <div className="app-table-wrap ix-daily">
    <table className="app-table">
      <thead><tr><th>Dia</th><th className="app-num">Recorrente</th><th className="app-num">Variável</th><th className="app-num">Saldo previsto</th><th>Eventos</th></tr></thead>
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
  if (rows.length === 0) return <Empty>Nenhuma recorrência prevista neste horizonte.</Empty>;
  return (
    <ul className="vx-timeline">
      {rows.map((r, i) => (
        <li key={`${r.date}-${i}`}>
          <time dateTime={r.date}>{formatShortDate(r.date)}</time>
          <span className="vx-timeline__desc"><Repeat size={14} aria-hidden="true" /><span className="vx-timeline__text">{r.description}</span></span>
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
          Quanto deve sobrar na conta{accountName ? <> <strong>{accountName}</strong></> : null} nos próximos dias, somando as contas recorrentes e o ritmo de gastos dos últimos 90 dias.
        </p>
        <div className="vx-toolbar__controls">
          {list.length > 1 && (
            <label className="vx-select">Conta
              <select value={selected} onChange={(e) => setAccountId(e.target.value)}>
                {list.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </label>
          )}
          <div className="vx-segmented" role="radiogroup" aria-label="Horizonte da projeção">
            {HORIZONS.map((h) => (
              <button key={h} type="button" role="radio" aria-checked={days === h} onClick={() => setDays(h)}>{h} dias</button>
            ))}
          </div>
        </div>
      </div>

      {accounts.state.status === 'error' ? <ErrorState error={accounts.state.error} onRetry={accounts.reload} />
        : accounts.state.status === 'success' && list.length === 0 ? <Empty>Nenhuma conta cadastrada. Rode o seed da API.</Empty> : (
        <Async state={projection.state} onRetry={projection.reload}>
          {(p) => (
            <>
              <Figures p={p} />
              <section className="vx-panel" aria-labelledby="proj-chart-title">
                <header className="vx-panel__header">
                  <h2 id="proj-chart-title">Saldo dia a dia</h2>
                  <span className="vx-legend">
                    <span className="vx-legend__item vx-legend__item--line">Saldo previsto</span>
                    <span className="vx-legend__item vx-legend__item--event">Recorrência</span>
                  </span>
                </header>
                <ProjectionChart projection={p} />
              </section>
              <Breakdown p={p} />
              <div className="app-grid app-grid--even">
                <Card title="Recorrências previstas" action={<CalendarClock size={18} className="app-muted" aria-hidden="true" />}>
                  <Upcoming p={p} />
                </Card>
                {/* Texto espelha as regras da ADR-0010; ao mudar um limiar lá, atualize aqui. */}
                <Card title="Como a projeção é feita">
                  <ul className="vx-method">
                    <li>Começa no saldo realizado de hoje, a partir do saldo de referência da conta.</li>
                    <li>Cada conta recorrente (pelo menos 3 meses, intervalo de 25 a 35 dias, valor estável) é prevista pelo intervalo e pelo valor medianos.</li>
                    <li>Os demais gastos entram como uma média diária das saídas não recorrentes dos últimos 90 dias, arredondada para cima.</li>
                    <li>Entradas avulsas ficam de fora. São valores previstos, não realizados.</li>
                  </ul>
                </Card>
              </div>
              <TechDetails title="Tabela dia a dia e fórmulas">
                <dl className="ix-formulas">
                  <Formula term="Saldo previsto do dia" expr="saldo do dia anterior + recorrências do dia + gasto variável diário" />
                  <Formula term="Gasto variável diário" expr={`⌈ saídas não recorrentes dos últimos 90 dias ÷ 90 ⌉ = ${formatCents(p.variable_daily_cents)}`}>Arredondado para cima: a projeção erra para o lado prudente.</Formula>
                  <Formula term="Recorrência" expr="≥ 3 ocorrências, intervalo mediano de 25 a 35 dias, valor estável">Data e valor previstos pela mediana dos intervalos e dos valores.</Formula>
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
