import { useState } from 'react';
import type { FC } from 'react';
import { AlertTriangle, BellOff, Check, Info, Sparkles, TrendingUp } from 'lucide-react';
import { askHref } from '../api/ai';
import { api, describeError } from '../api/client';
import type { AlertOut, TransactionOut } from '../../lib/api/schema';
import { formatCents, formatIsoDate, formatScore } from '../money';
import { ROUTES } from '../router';
import { Async, Card, Empty, NoticeBar } from '../ui';
import type { Notice } from '../ui';
import { useApi } from '../useApi';
import { ALERTS_CHANGED } from '../alertsEvents';
import { Formula, StatGrid, TechDetails } from '../Insights';
import { fetchAllTransactions } from '../insightsData';

/** Avisa o menu lateral para recontar alertas novos depois de uma mudança. */
export { ALERTS_CHANGED };

// created_at é timestamp UTC; para exibir só a data usamos o calendário de São Paulo,
// o mesmo da regra de "hoje" do backend (ADR-0010).
const createdDate = (iso: string) => new Intl.DateTimeFormat('pt-BR', { dateStyle: 'medium', timeZone: 'America/Sao_Paulo' }).format(new Date(iso));

/** Dias corridos entre duas datas ISO (AAAA-MM-DD), em UTC para não sofrer com fuso. */
function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

const AlertItem: FC<{ alert: AlertOut; onRead: (a: AlertOut) => Promise<void> }> = ({ alert, onRead }) => {
  const [busy, setBusy] = useState(false);
  const e = alert.evidence;
  const Icon = alert.severity === 'warning' ? AlertTriangle : Info;
  return (
    <li className={`vx-alert vx-alert--${alert.severity}${alert.status === 'read' ? ' vx-alert--read' : ''}`}>
      <span className="vx-alert__icon" aria-hidden="true"><Icon size={20} /></span>
      <div className="vx-alert__body">
        <header>
          <h3>{alert.title}</h3>
          {alert.status === 'new' ? <span className="app-badge app-badge--new">Novo</span> : <span className="app-badge">Lido</span>}
        </header>
        <p>{alert.message}</p>
        <dl className="vx-evidence" aria-label="Números que geraram o alerta">
          <div><dt>Saldo em {formatIsoDate(e.today)}</dt><dd>{formatCents(e.start_balance_cents)}</dd></div>
          <div><dt>Menor saldo previsto</dt><dd className={e.min_balance_cents < 0 ? 'vx-totals__neg' : undefined}>{formatCents(e.min_balance_cents)}</dd></div>
          <div><dt>Data do menor saldo</dt><dd>{formatIsoDate(e.min_balance_date)}</dd></div>
          <div><dt>Horizonte</dt><dd>{e.days} dias</dd></div>
          <div><dt>Queda prevista</dt><dd className="vx-totals__neg">{formatCents(e.min_balance_cents - e.start_balance_cents)}</dd></div>
          <div><dt>Tempo até o ponto mais baixo</dt><dd>{daysBetween(e.today, e.min_balance_date)} dias</dd></div>
        </dl>
        <footer>
          <span className="app-muted">Criado em {createdDate(alert.created_at)}. Valores previstos no momento do alerta.</span>
          <span className="vx-alert__actions">
            <a className="button button--ghost button--sm" href={askHref('Por que meu saldo previsto fica abaixo de zero nos próximos 30 dias?')}><Sparkles size={14} aria-hidden="true" />Por quê?</a>
            <a className="button button--ghost button--sm" href={ROUTES.projection}>Ver projeção atual</a>
            {alert.status === 'new' && (
              <button type="button" className="button button--outline button--sm" disabled={busy} onClick={async () => { setBusy(true); try { await onRead(alert); } finally { setBusy(false); } }}>
                <Check size={14} aria-hidden="true" />{busy ? 'Marcando…' : 'Marcar como lido'}
              </button>
            )}
          </span>
        </footer>
      </div>
    </li>
  );
};

/** Barra 0–1 do indicador de atípico, com a marca do corte 0,80. */
const ScoreBar: FC<{ score: string }> = ({ score }) => {
  // Só para a largura da barra; o número exibido é o texto da API (formatScore).
  const pct = Math.min(100, Math.max(0, Number(score) * 100));
  return (
    <span className="ix-score" aria-hidden="true">
      <span style={{ width: `${pct}%` }} />
      <i style={{ left: '80%' }} />
    </span>
  );
};

/** Gastos atípicos: o outro tipo de sinal da Valyra, com o indicador e o contexto da categoria. */
const Anomalies: FC = () => {
  const anomalies = useApi((s) => fetchAllTransactions({ is_anomaly: true }, s), []);
  return (
    <Card title="Gastos atípicos" action={<a className="app-link" href={ROUTES.transactions} data-full>Ver transações</a>}>
      <p className="app-muted ix-sub">Saídas bem acima do padrão da própria categoria. O indicador vai de 0 a 1 e o selo aparece a partir de 0,80. Não diz o motivo, só que o valor fugiu do normal.</p>
      <Async state={anomalies.state} onRetry={anomalies.reload}>
        {(set) => {
          const items: TransactionOut[] = [...set.items].sort((a, b) => (b.anomaly_score ?? '').localeCompare(a.anomaly_score ?? '') || b.date.localeCompare(a.date));
          if (!items.length) return <Empty>Nenhum gasto atípico no histórico.</Empty>;
          const total = items.reduce((a, t) => a + Math.abs(t.amount_cents), 0);
          const cats = new Set(items.map((t) => t.category.id)).size;
          return (
            <>
              <StatGrid label="Resumo dos atípicos" cols={3} items={[
                { label: 'Lançamentos atípicos', value: items.length, hint: `${cats} ${cats === 1 ? 'categoria' : 'categorias'}`, tone: 'warn' },
                { label: 'Soma', value: formatCents(total), hint: 'em valor absoluto' },
                { label: 'Maior', value: formatCents(Math.max(...items.map((t) => Math.abs(t.amount_cents)))), hint: 'saída atípica' },
              ]} />
              <ul className="ix-anoms">
                {items.slice(0, 12).map((t) => (
                  <li key={t.id}>
                    <TrendingUp size={16} aria-hidden="true" className="ix-anoms__icon" />
                    <span className="ix-anoms__body">
                      <b>{t.description}</b>
                      <small>{formatIsoDate(t.date)} · {t.category.name}</small>
                    </span>
                    <span className="ix-anoms__score">
                      {t.anomaly_score && <><ScoreBar score={t.anomaly_score} /><small>indicador {formatScore(t.anomaly_score)}</small></>}
                    </span>
                    <span className="app-amount app-amount--out">{formatCents(t.amount_cents)}</span>
                    <a className="cx-why" href={askHref(`Por que a transação "${t.description}" de ${formatCents(t.amount_cents)} em ${formatIsoDate(t.date)} foi marcada como atípica?`)}><Sparkles size={11} aria-hidden="true" />Por quê?</a>
                  </li>
                ))}
              </ul>
            </>
          );
        }}
      </Async>
    </Card>
  );
};

export const Alerts: FC = () => {
  const alerts = useApi((s) => api.listAlerts(s), []);
  const [notice, setNotice] = useState<Notice>(null);

  async function markRead(alert: AlertOut) {
    try {
      const updated = await api.markAlertRead(alert.id);
      // Atualização funcional: com cliques seguidos, cada resposta parte da lista mais recente.
      alerts.setState((prev) => (prev.data ? { status: 'success', data: { ...prev.data, items: prev.data.items.map((a) => (a.id === updated.id ? updated : a)) } } : prev));
      window.dispatchEvent(new Event(ALERTS_CHANGED));
      setNotice({ kind: 'success', text: 'Alerta marcado como lido.' });
    } catch (err) {
      setNotice({ kind: 'error', text: describeError(err) });
    }
  }

  return (
    <div className="app-stack app-stack--loose">
      <NoticeBar notice={notice} onClose={() => setNotice(null)} />
      <p className="vx-lede">
        Um alerta de pressão de caixa aparece quando a projeção de 30 dias de uma conta fica abaixo de zero. Ele é calculado a cada importação de CSV, no máximo uma vez por conta a cada mês.
      </p>
      <Async state={alerts.state} onRetry={alerts.reload}>
        {(page) => page.items.length === 0 ? null : (() => {
          const fresh = page.items.filter((a) => a.status === 'new').length;
          const worst = page.items.reduce((m, a) => (a.evidence.min_balance_cents < m.evidence.min_balance_cents ? a : m));
          return (
            <StatGrid label="Resumo dos alertas" items={[
              { label: 'Alertas', value: page.items.length, hint: `${fresh} ${fresh === 1 ? 'novo' : 'novos'}` },
              { label: 'Pior saldo previsto', value: formatCents(worst.evidence.min_balance_cents), hint: `em ${formatIsoDate(worst.evidence.min_balance_date)}`, tone: worst.evidence.min_balance_cents < 0 ? 'bad' : 'neutral' },
              { label: 'Maior queda prevista', value: formatCents(Math.min(...page.items.map((a) => a.evidence.min_balance_cents - a.evidence.start_balance_cents))), hint: 'do saldo do dia ao ponto mais baixo', tone: 'bad' },
              { label: 'Severidade', value: page.items.filter((a) => a.severity === 'warning').length, hint: 'alertas de atenção' },
            ]} />
          );
        })()}
      </Async>
      <Async state={alerts.state} onRetry={alerts.reload}>
        {(page) => page.items.length === 0 ? (
          <div className="vx-empty">
            <BellOff size={28} aria-hidden="true" />
            <h2>Nenhum alerta por enquanto</h2>
            <p>A projeção de 30 dias de todas as contas está acima de zero. <a className="app-link" href={ROUTES.projection}>Ver projeção</a></p>
          </div>
        ) : (
          <ul className="vx-alerts">
            {[...page.items].sort((a, b) => (a.status === b.status ? b.created_at.localeCompare(a.created_at) : a.status === 'new' ? -1 : 1))
              .map((a) => <AlertItem key={a.id} alert={a} onRead={markRead} />)}
          </ul>
        )}
      </Async>
      <Anomalies />
      <TechDetails title="Como os sinais são calculados">
        <dl className="ix-formulas">
          <Formula term="Pressão de caixa" expr="menor saldo da projeção de 30 dias < 0">Calculado a cada importação de CSV, no máximo um alerta por conta a cada mês. Os números do alerta são os do momento em que ele foi criado.</Formula>
          <Formula term="Queda prevista" expr="menor saldo previsto − saldo do dia do alerta" />
          <Formula term="Indicador de atípico" expr="z = 0,6745 × max(0, x − mediana) ÷ MAD;  indicador = min(1, z ÷ 4,375)">x é o valor da saída; mediana e MAD (desvio absoluto mediano) vêm das saídas da mesma categoria, com pelo menos 5 lançamentos. Unilateral: só gastar a mais pontua.</Formula>
          <Formula term="Corte 0,80" expr="indicador ≥ 0,80  ⇔  z ≥ 3,5">Corte clássico de Iglewicz–Hoaglin para valores fora da curva. É um indicador heurístico, não uma probabilidade (ADR-0010).</Formula>
        </dl>
      </TechDetails>
    </div>
  );
};
