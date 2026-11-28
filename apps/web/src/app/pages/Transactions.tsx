import { useMemo, useState } from 'react';
import type { FC } from 'react';
import { api, describeError } from '../api/client';
import type { CategoryOut, FinanceListTransactionsQuery, TransactionOut } from '../../lib/api/schema';
import { formatIsoDate } from '../money';
import { Amount, SOURCE_LABEL, TransactionFlags } from '../TransactionRow';
import { Async, Card, Empty, NoticeBar } from '../ui';
import type { Notice } from '../ui';
import { useApi } from '../useApi';
import { t as tr } from '../i18n';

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

      <Card title={tr('Transações')}>
        <Async state={txs.state} onRetry={txs.reload}>
          {(page) => page.items.length === 0 ? <Empty>{tr('Nenhuma transação com esses filtros.')}</Empty> : (
            <>
              <div className="app-table-wrap">
                <table className="app-table">
                  <thead><tr><th>{tr('Data')}</th><th>{tr('Descrição')}</th><th>{tr('Categoria')}</th><th>{tr('Origem')}</th><th className="app-num">{tr('Valor')}</th></tr></thead>
                  <tbody>
                    {page.items.map((t) => (
                      <tr key={t.id}>
                        <td>{formatIsoDate(t.date)}</td>
                        <td><span className="vx-desc">{t.description}<TransactionFlags t={t} /></span></td>
                        <td>{categoryList.length ? <CategorySelect t={t} categories={categoryList} onChange={(id) => correct(t, id)} /> : tr(t.category.name)}</td>
                        <td><span className={`app-badge app-badge--${t.category_source}`}>{SOURCE_LABEL[t.category_source]}</span></td>
                        <td className="app-num"><Amount cents={t.amount_cents} /></td>
                      </tr>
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
    </div>
  );
};
