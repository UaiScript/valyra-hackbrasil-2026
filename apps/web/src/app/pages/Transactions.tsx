import { Fragment, useMemo, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { FC } from 'react';
import { api, describeError } from '../api/client';
import type { CategoryOut, FinanceListTransactionsQuery, TransactionOut } from '../../lib/api/schema';
import { formatCents, formatIsoDate, formatScore } from '../money';
import { Amount, SOURCE_LABEL, TransactionFlags } from '../TransactionRow';
import { Async, Card, Empty, NoticeBar } from '../ui';
import type { Notice } from '../ui';
import { useApi } from '../useApi';
import { Formula, StatGrid, TechDetails, useExpanded } from '../Insights';
import { meanCents, medianCents, outflows, share, stdevCents, sum, topMerchants } from '../insights';
import { fetchAllTransactions } from '../insightsData';
import type { TxSet } from '../insightsData';

/** Estatística do filtro inteiro (não só da página): entradas, saídas e distribuição. */
const FilterStats: FC<{ set: TxSet }> = ({ set }) => {
  const outs = outflows(set.items);
  const ins = set.items.filter((t) => t.amount_cents > 0).map((t) => t.amount_cents);
  const totalOut = sum(outs);
  const totalIn = sum(ins);
  const recurring = set.items.filter((t) => t.is_recurring).length;
  const anomalies = set.items.filter((t) => t.is_anomaly).length;
  const byCat = new Map<string, { name: string; total: number }>();
  for (const t of set.items) {
    if (t.amount_cents >= 0) continue;
    const c = byCat.get(t.category.id) ?? { name: t.category.name, total: 0 };
    c.total += -t.amount_cents;
    byCat.set(t.category.id, c);
  }
  const cats = [...byCat.values()].sort((a, b) => b.total - a.total).slice(0, 5);
  const merchants = topMerchants(set.items, 5);
  const dates = set.items.map((t) => t.date).sort();
  return (
    <>
      <StatGrid label="Números do filtro" cols={6} items={[
        { label: 'Lançamentos', value: set.total, hint: dates.length ? `${formatIsoDate(dates[0])} a ${formatIsoDate(dates[dates.length - 1])}` : 'nenhum' },
        { label: 'Entradas', value: formatCents(totalIn), hint: `${ins.length} lançamentos`, tone: 'good' },
        { label: 'Saídas', value: formatCents(-totalOut), hint: `${outs.length} lançamentos` },
        { label: 'Líquido', value: formatCents(totalIn - totalOut), tone: totalIn - totalOut < 0 ? 'bad' : 'good', hint: 'entradas − saídas' },
        { label: 'Ticket médio', value: formatCents(meanCents(outs)), hint: `mediana ${formatCents(medianCents(outs))} · desvio ${formatCents(stdevCents(outs))}` },
        { label: 'Selos', value: `${recurring} · ${anomalies}`, hint: 'recorrentes · atípicos' },
      ]} />
      {cats.length > 0 && (
        <div className="app-grid app-grid--even">
          <div className="ix-mini">
            <h3>Saídas por categoria</h3>
            <ul className="ix-minibars">
              {cats.map((c) => (
                <li key={c.name}>
                  <span>{c.name}</span>
                  <span className="ix-minibars__track" aria-hidden="true"><i style={{ width: `${Math.max(share(c.total, totalOut), 1)}%` }} /></span>
                  <b>{formatCents(c.total)}</b>
                  <small>{share(c.total, totalOut)}%</small>
                </li>
              ))}
            </ul>
          </div>
          <div className="ix-mini">
            <h3>Estabelecimentos com mais saída</h3>
            <ul className="ix-merchants">
              {merchants.map((m) => (
                <li key={m.key}>
                  <span className="ix-merchants__name">{m.label}</span>
                  <small>{m.count}× · média {formatCents(Math.round(m.total / m.count))}</small>
                  <b>{formatCents(-m.total)}</b>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
      {set.truncated && <p className="ix-note">Estatística sobre os primeiros {set.items.length} de {set.total} lançamentos do filtro.</p>}
    </>
  );
};

/** Detalhe técnico de uma transação: como a categoria foi decidida e os indicadores da API. */
const TxDetail: FC<{ t: TransactionOut; categories: CategoryOut[] }> = ({ t, categories }) => {
  const predicted = categories.find((c) => c.id === t.predicted_category_id);
  return (
    <dl className="ix-txdetail">
      <div><dt>Categoria atual</dt><dd>{t.category.name}</dd></div>
      <div><dt>Quem decidiu</dt><dd>{SOURCE_LABEL[t.category_source]}{t.category_source === 'user' ? ' (correção manual)' : ''}</dd></div>
      <div><dt>Sugestão automática</dt><dd>{predicted?.name ?? '—'}{t.category_confidence ? ` · confiança ${formatScore(t.category_confidence)}` : ''}</dd></div>
      <div><dt>Recorrente</dt><dd>{t.is_recurring ? 'Sim, entra na projeção como conta fixa' : 'Não'}</dd></div>
      <div><dt>Indicador de atípico</dt><dd>{t.anomaly_score ? `${formatScore(t.anomaly_score)}${t.is_anomaly ? ' (acima do corte 0,80)' : ''}` : 'sem cálculo (categoria com menos de 5 saídas ou entrada)'}</dd></div>
      <div><dt>Identificador</dt><dd><code>{t.id.slice(0, 8)}</code></dd></div>
    </dl>
  );
};

const PAGE_SIZE = 25;

// A API recusa categoria de despesa em entrada e vice-versa (CATEGORY_KIND_MISMATCH);
// o seletor já oferece só as categorias compatíveis com o sinal do valor.
const kindFor = (t: TransactionOut): CategoryOut['kind'] => (t.amount_cents < 0 ? 'expense' : 'income');

const CategorySelect: FC<{ t: TransactionOut; categories: CategoryOut[]; onChange: (categoryId: string) => Promise<void> }> = ({ t, categories, onChange }) => {
  const [saving, setSaving] = useState(false);
  const options = categories.filter((c) => c.kind === kindFor(t));
  return (
    <select
      aria-label={`Categoria de ${t.description}`}
      value={t.category.id}
      disabled={saving}
      onChange={async (e) => {
        setSaving(true);
        try { await onChange(e.target.value); } finally { setSaving(false); }
      }}
    >
      {options.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
    </select>
  );
};

export const Transactions: FC = () => {
  const [filters, setFilters] = useState<FinanceListTransactionsQuery>({});
  const [offset, setOffset] = useState(0);
  const [notice, setNotice] = useState<Notice>(null);

  const accounts = useApi((s) => api.listAccounts(s), []);
  const categories = useApi((s) => api.listCategories(s), []);
  const query = useMemo(() => ({ ...filters, limit: PAGE_SIZE, offset }), [filters, offset]);
  const txs = useApi((s) => api.listTransactions(query, s), [query]);
  // O resumo usa o filtro inteiro, sem paginação; a tabela continua paginada.
  const stats = useApi((s) => fetchAllTransactions(filters, s), [filters]);
  const { open, toggle: toggleRow } = useExpanded();

  const categoryList = categories.state.data?.items ?? [];
  const setFilter = (key: keyof FinanceListTransactionsQuery, value: string) => {
    setOffset(0);
    setFilters((f) => ({ ...f, [key]: value || undefined }));
  };
  // Os filtros booleanos só são enviados quando ligados: ausente = sem filtro.
  const toggle = (key: 'is_recurring' | 'is_anomaly') => {
    setOffset(0);
    setFilters((f) => ({ ...f, [key]: f[key] ? undefined : true }));
  };

  async function correct(t: TransactionOut, categoryId: string) {
    try {
      const updated = await api.updateTransactionCategory(t.id, categoryId);
      const page = txs.state.data;
      if (page) txs.setState({ status: 'success', data: { ...page, items: page.items.map((x) => (x.id === updated.id ? updated : x)) } });
      setNotice({ kind: 'success', text: `“${t.description}” agora está em ${updated.category.name}.` });
    } catch (err) {
      setNotice({ kind: 'error', text: describeError(err) });
    }
  }

  return (
    <div className="app-stack">
      <NoticeBar notice={notice} onClose={() => setNotice(null)} />
      <Card title="Filtros">
        <div className="app-filters">
          <label>Conta
            <select value={filters.account_id ?? ''} onChange={(e) => setFilter('account_id', e.target.value)}>
              <option value="">Todas</option>
              {accounts.state.data?.items.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </label>
          <label>Categoria
            <select value={filters.category_id ?? ''} onChange={(e) => setFilter('category_id', e.target.value)}>
              <option value="">Todas</option>
              {categoryList.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.kind === 'expense' ? 'saída' : 'entrada'})</option>)}
            </select>
          </label>
          <label>De<input type="date" value={filters.date_from ?? ''} onChange={(e) => setFilter('date_from', e.target.value)} /></label>
          <label>Até<input type="date" value={filters.date_to ?? ''} onChange={(e) => setFilter('date_to', e.target.value)} /></label>
          <div className="vx-chips" role="group" aria-label="Mostrar só">
            <button type="button" className="vx-chip" aria-pressed={!!filters.is_recurring} onClick={() => toggle('is_recurring')}>Só recorrentes</button>
            <button type="button" className="vx-chip" aria-pressed={!!filters.is_anomaly} onClick={() => toggle('is_anomaly')}>Só atípicos</button>
          </div>
          <button type="button" className="button button--ghost button--sm" onClick={() => { setFilters({}); setOffset(0); }}>Limpar</button>
        </div>
      </Card>

      <Card title="Resumo do filtro">
        <Async state={stats.state} onRetry={stats.reload}>
          {(set) => set.total === 0 ? <Empty>Nenhuma transação com esses filtros.</Empty> : <FilterStats set={set} />}
        </Async>
      </Card>

      <Card title="Transações">
        <Async state={txs.state} onRetry={txs.reload}>
          {(page) => page.items.length === 0 ? <Empty>Nenhuma transação com esses filtros.</Empty> : (
            <>
              <div className="app-table-wrap">
                <table className="app-table">
                  <thead><tr><th>Data</th><th>Descrição</th><th>Categoria</th><th>Origem</th><th className="app-num">Valor</th><th aria-label="Detalhes" /></tr></thead>
                  <tbody>
                    {page.items.map((t) => (
                      <Fragment key={t.id}>
                      <tr className={open === t.id ? 'ix-row--open' : undefined}>
                        <td>{formatIsoDate(t.date)}</td>
                        <td><span className="vx-desc">{t.description}<TransactionFlags t={t} /></span></td>
                        <td>{categoryList.length ? <CategorySelect t={t} categories={categoryList} onChange={(id) => correct(t, id)} /> : t.category.name}</td>
                        <td><span className={`app-badge app-badge--${t.category_source}`}>{SOURCE_LABEL[t.category_source]}</span></td>
                        <td className="app-num"><Amount cents={t.amount_cents} /></td>
                        <td>
                          <button type="button" className="vx-icon-btn ix-rowbtn" aria-expanded={open === t.id} aria-label={`Detalhes de ${t.description}`} onClick={() => toggleRow(t.id)}>
                            <ChevronDown size={15} aria-hidden="true" />
                          </button>
                        </td>
                      </tr>
                      {open === t.id && <tr className="ix-row--detail"><td colSpan={6}><TxDetail t={t} categories={categoryList} /></td></tr>}
                      </Fragment>
                    ))}
                  </tbody>
                </table>
              </div>
              <nav className="app-pager" aria-label="Paginação">
                <span className="app-muted">{page.offset + 1}–{page.offset + page.items.length} de {page.total}</span>
                <button type="button" className="button button--outline button--sm" disabled={page.offset === 0 || txs.state.status === 'loading'} onClick={() => setOffset(Math.max(0, page.offset - PAGE_SIZE))}>Anterior</button>
                <button type="button" className="button button--outline button--sm" disabled={page.offset + page.items.length >= page.total || txs.state.status === 'loading'} onClick={() => setOffset(page.offset + PAGE_SIZE)}>Próxima</button>
              </nav>
            </>
          )}
        </Async>
      </Card>
      <TechDetails title="Como as transações são classificadas">
        <dl className="ix-formulas">
          <Formula term="Origem da categoria" expr="Regra · Modelo · Você">Regra é a classificação por palavra-chave; Modelo é uma sugestão automática com confiança de 0 a 1; Você é a correção manual, que sempre vence e fica registrada.</Formula>
          <Formula term="Recorrente" expr="≥ 3 ocorrências, intervalo de 25 a 35 dias, valor dentro de ±10% da mediana">Essas entram na projeção de caixa como contas fixas.</Formula>
          <Formula term="Atípico" expr="indicador robusto (mediana e MAD da categoria) ≥ 0,80">Indicador heurístico, não probabilidade nem causa.</Formula>
          <Formula term="Ticket médio, mediana e desvio padrão" expr="sobre as saídas do filtro inteiro">Desvio alto = gastos de tamanhos muito diferentes na seleção.</Formula>
        </dl>
      </TechDetails>
    </div>
  );
};
