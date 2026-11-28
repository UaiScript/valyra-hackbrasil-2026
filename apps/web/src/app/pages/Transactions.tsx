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
import { plural, t as tr } from '../i18n';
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
      <StatGrid label={tr('Números do filtro')} cols={6} items={[
        { label: tr('Lançamentos'), value: set.total, hint: dates.length ? tr('{from} a {to}', { from: formatIsoDate(dates[0]), to: formatIsoDate(dates[dates.length - 1]) }) : tr('nenhum') },
        { label: tr('Entradas'), value: formatCents(totalIn), hint: plural(ins.length, '{n} lançamento', '{n} lançamentos'), tone: 'good' },
        { label: tr('Saídas'), value: formatCents(-totalOut), hint: plural(outs.length, '{n} lançamento', '{n} lançamentos') },
        { label: tr('Líquido'), value: formatCents(totalIn - totalOut), tone: totalIn - totalOut < 0 ? 'bad' : 'good', hint: tr('entradas − saídas') },
        { label: tr('Ticket médio'), value: formatCents(meanCents(outs)), hint: tr('mediana {median} · desvio {sd}', { median: formatCents(medianCents(outs)), sd: formatCents(stdevCents(outs)) }) },
        { label: tr('Selos'), value: `${recurring} · ${anomalies}`, hint: tr('recorrentes · atípicos') },
      ]} />
      {cats.length > 0 && (
        <div className="app-grid app-grid--even">
          <div className="ix-mini">
            <h3>{tr('Saídas por categoria')}</h3>
            <ul className="ix-minibars">
              {cats.map((c) => (
                <li key={c.name}>
                  <span>{tr(c.name)}</span>
                  <span className="ix-minibars__track" aria-hidden="true"><i style={{ width: `${Math.max(share(c.total, totalOut), 1)}%` }} /></span>
                  <b>{formatCents(c.total)}</b>
                  <small>{share(c.total, totalOut)}%</small>
                </li>
              ))}
            </ul>
          </div>
          <div className="ix-mini">
            <h3>{tr('Estabelecimentos com mais saída')}</h3>
            <ul className="ix-merchants">
              {merchants.map((m) => (
                <li key={m.key}>
                  <span className="ix-merchants__name">{m.label}</span>
                  <small>{m.count}× · {tr('média {value}', { value: formatCents(Math.round(m.total / m.count)) })}</small>
                  <b>{formatCents(-m.total)}</b>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
      {set.truncated && <p className="ix-note">{tr('Estatística sobre os primeiros {n} de {total} lançamentos do filtro.', { n: set.items.length, total: set.total })}</p>}
    </>
  );
};

/** Detalhe técnico de uma transação: como a categoria foi decidida e os indicadores da API. */
const TxDetail: FC<{ t: TransactionOut; categories: CategoryOut[] }> = ({ t, categories }) => {
  const predicted = categories.find((c) => c.id === t.predicted_category_id);
  return (
    <dl className="ix-txdetail">
      <div><dt>{tr('Categoria atual')}</dt><dd>{tr(t.category.name)}</dd></div>
      <div><dt>{tr('Quem decidiu')}</dt><dd>{SOURCE_LABEL[t.category_source]}{t.category_source === 'user' ? ` ${tr('(correção manual)')}` : ''}</dd></div>
      <div><dt>{tr('Sugestão automática')}</dt><dd>{predicted ? tr(predicted.name) : '—'}{t.category_confidence ? ` · ${tr('confiança {score}', { score: formatScore(t.category_confidence) })}` : ''}</dd></div>
      <div><dt>{tr('Recorrente')}</dt><dd>{t.is_recurring ? tr('Sim, entra na projeção como conta fixa') : tr('Não')}</dd></div>
      <div><dt>{tr('Indicador de atípico')}</dt><dd>{t.anomaly_score ? `${formatScore(t.anomaly_score)}${t.is_anomaly ? ` ${tr('(acima do corte 0,80)')}` : ''}` : tr('sem cálculo (categoria com menos de 5 saídas ou entrada)')}</dd></div>
      <div><dt>{tr('Identificador')}</dt><dd><code>{t.id.slice(0, 8)}</code></dd></div>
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
      aria-label={tr('Categoria de {description}', { description: t.description })}
      value={t.category.id}
      disabled={saving}
      onChange={async (e) => {
        setSaving(true);
        try { await onChange(e.target.value); } finally { setSaving(false); }
      }}
    >
      {options.map((c) => <option key={c.id} value={c.id}>{tr(c.name)}</option>)}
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
      setNotice({ kind: 'success', text: tr('“{description}” agora está em {category}.', { description: t.description, category: tr(updated.category.name) }) });
    } catch (err) {
      setNotice({ kind: 'error', text: describeError(err) });
    }
  }

  return (
    <div className="app-stack">
      <NoticeBar notice={notice} onClose={() => setNotice(null)} />
      <Card title={tr('Filtros')}>
        <div className="app-filters">
          <label>{tr('Conta')}
            <select value={filters.account_id ?? ''} onChange={(e) => setFilter('account_id', e.target.value)}>
              <option value="">{tr('Todas')}</option>
              {accounts.state.data?.items.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </label>
          <label>{tr('Categoria')}
            <select value={filters.category_id ?? ''} onChange={(e) => setFilter('category_id', e.target.value)}>
              <option value="">{tr('Todas')}</option>
              {categoryList.map((c) => <option key={c.id} value={c.id}>{tr(c.name)} ({c.kind === 'expense' ? tr('saída') : tr('entrada')})</option>)}
            </select>
          </label>
          <label>{tr('De')}<input type="date" value={filters.date_from ?? ''} onChange={(e) => setFilter('date_from', e.target.value)} /></label>
          <label>{tr('Até')}<input type="date" value={filters.date_to ?? ''} onChange={(e) => setFilter('date_to', e.target.value)} /></label>
          <div className="vx-chips" role="group" aria-label={tr('Mostrar só')}>
            <button type="button" className="vx-chip" aria-pressed={!!filters.is_recurring} onClick={() => toggle('is_recurring')}>{tr('Só recorrentes')}</button>
            <button type="button" className="vx-chip" aria-pressed={!!filters.is_anomaly} onClick={() => toggle('is_anomaly')}>{tr('Só atípicos')}</button>
          </div>
          <button type="button" className="button button--ghost button--sm" onClick={() => { setFilters({}); setOffset(0); }}>{tr('Limpar')}</button>
        </div>
      </Card>

      <Card title={tr('Resumo do filtro')}>
        <Async state={stats.state} onRetry={stats.reload}>
          {(set) => set.total === 0 ? <Empty>{tr('Nenhuma transação com esses filtros.')}</Empty> : <FilterStats set={set} />}
        </Async>
      </Card>

      <Card title={tr('Transações')}>
        <Async state={txs.state} onRetry={txs.reload}>
          {(page) => page.items.length === 0 ? <Empty>{tr('Nenhuma transação com esses filtros.')}</Empty> : (
            <>
              <div className="app-table-wrap">
                <table className="app-table">
                  <thead><tr><th>{tr('Data')}</th><th>{tr('Descrição')}</th><th>{tr('Categoria')}</th><th>{tr('Origem')}</th><th className="app-num">{tr('Valor')}</th><th aria-label={tr('Detalhes')} /></tr></thead>
                  <tbody>
                    {page.items.map((t) => (
                      <Fragment key={t.id}>
                      <tr className={open === t.id ? 'ix-row--open' : undefined}>
                        <td>{formatIsoDate(t.date)}</td>
                        <td><span className="vx-desc">{t.description}<TransactionFlags t={t} /></span></td>
                        <td>{categoryList.length ? <CategorySelect t={t} categories={categoryList} onChange={(id) => correct(t, id)} /> : tr(t.category.name)}</td>
                        <td><span className={`app-badge app-badge--${t.category_source}`}>{SOURCE_LABEL[t.category_source]}</span></td>
                        <td className="app-num"><Amount cents={t.amount_cents} /></td>
                        <td>
                          <button type="button" className="vx-icon-btn ix-rowbtn" aria-expanded={open === t.id} aria-label={tr('Detalhes de {title}', { title: t.description })} onClick={() => toggleRow(t.id)}>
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
              <nav className="app-pager" aria-label={tr('Paginação')}>
                <span className="app-muted">{tr('{from}–{to} de {total}', { from: page.offset + 1, to: page.offset + page.items.length, total: page.total })}</span>
                <button type="button" className="button button--outline button--sm" disabled={page.offset === 0 || txs.state.status === 'loading'} onClick={() => setOffset(Math.max(0, page.offset - PAGE_SIZE))}>{tr('Anterior')}</button>
                <button type="button" className="button button--outline button--sm" disabled={page.offset + page.items.length >= page.total || txs.state.status === 'loading'} onClick={() => setOffset(page.offset + PAGE_SIZE)}>{tr('Próxima')}</button>
              </nav>
            </>
          )}
        </Async>
      </Card>
      <TechDetails title={tr('Como as transações são classificadas')}>
        <dl className="ix-formulas">
          <Formula term={tr('Origem da categoria')} expr={tr('Regra · Modelo · Você')}>{tr('Regra é a classificação por palavra-chave; Modelo é uma sugestão automática com confiança de 0 a 1; Você é a correção manual, que sempre vence e fica registrada.')}</Formula>
          <Formula term={tr('Recorrente')} expr={tr('≥ 3 ocorrências, intervalo de 25 a 35 dias, valor dentro de ±10% da mediana')}>{tr('Essas entram na projeção de caixa como contas fixas.')}</Formula>
          <Formula term={tr('Atípico')} expr={tr('indicador robusto (mediana e MAD da categoria) ≥ 0,80')}>{tr('Indicador heurístico, não probabilidade nem causa.')}</Formula>
          <Formula term={tr('Ticket médio, mediana e desvio padrão')} expr={tr('sobre as saídas do filtro inteiro')}>{tr('Desvio alto = gastos de tamanhos muito diferentes na seleção.')}</Formula>
        </dl>
      </TechDetails>
    </div>
  );
};
