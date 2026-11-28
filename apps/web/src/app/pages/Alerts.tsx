import { useState } from 'react';
import type { FC } from 'react';
import { AlertTriangle, BellOff, Check, Info, Sparkles, TrendingUp } from 'lucide-react';
import { askHref } from '../api/ai';
import { api, describeError } from '../api/client';
import type { AlertOut, TransactionOut } from '../../lib/api/schema';
import { formatCents, formatIsoDate, formatScore, intlLocale } from '../money';
import { plural, t } from '../i18n';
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
const createdDate = (iso: string) => new Intl.DateTimeFormat(intlLocale(), { dateStyle: 'medium', timeZone: 'America/Sao_Paulo' }).format(new Date(iso));

/**
 * Texto do alerta no idioma do seletor. O de pressão de caixa é refeito a partir das
 * evidências gravadas, com o mesmo modelo de frase do backend (alerts/domain.py): os
 * números são os mesmos, só a escrita muda. Outros tipos passam pelo dicionário.
 */
export function alertMessage(alert: AlertOut): string {
  const e = alert.evidence;
  if (alert.kind === 'cash_pressure' && e) {
    return t('A projeção dos próximos {days} dias indica saldo mínimo de {value} em {date}.', { days: e.days, value: formatCents(e.min_balance_cents), date: formatIsoDate(e.min_balance_date) });
  }
  return t(alert.message);
}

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
          <h3>{t(alert.title)}</h3>
          {alert.status === 'new' ? <span className="app-badge app-badge--new">{t('Novo')}</span> : <span className="app-badge">{t('Lido')}</span>}
        </header>
        <p>{alertMessage(alert)}</p>
        <dl className="vx-evidence" aria-label={t('Números que geraram o alerta')}>
          <div><dt>{t('Saldo em {date}', { date: formatIsoDate(e.today) })}</dt><dd>{formatCents(e.start_balance_cents)}</dd></div>
          <div><dt>{t('Menor saldo previsto')}</dt><dd className={e.min_balance_cents < 0 ? 'vx-totals__neg' : undefined}>{formatCents(e.min_balance_cents)}</dd></div>
          <div><dt>{t('Data do menor saldo')}</dt><dd>{formatIsoDate(e.min_balance_date)}</dd></div>
          <div><dt>{t('Horizonte')}</dt><dd>{t('{n} dias', { n: e.days })}</dd></div>
          <div><dt>{t('Queda prevista')}</dt><dd className="vx-totals__neg">{formatCents(e.min_balance_cents - e.start_balance_cents)}</dd></div>
          <div><dt>{t('Tempo até o ponto mais baixo')}</dt><dd>{t('{n} dias', { n: daysBetween(e.today, e.min_balance_date) })}</dd></div>
        </dl>
        <footer>
          <span className="app-muted">{t('Criado em {date}. Valores previstos no momento do alerta.', { date: createdDate(alert.created_at) })}</span>
          <span className="vx-alert__actions">
            <a className="button button--ghost button--sm" href={askHref(t('Por que meu saldo previsto fica abaixo de zero nos próximos 30 dias?'))}><Sparkles size={14} aria-hidden="true" />{t('Por quê?')}</a>
            <a className="button button--ghost button--sm" href={ROUTES.projection}>{t('Ver projeção atual')}</a>
            {alert.status === 'new' && (
              <button type="button" className="button button--outline button--sm" disabled={busy} onClick={async () => { setBusy(true); try { await onRead(alert); } finally { setBusy(false); } }}>
                <Check size={14} aria-hidden="true" />{busy ? t('Marcando…') : t('Marcar como lido')}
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
    <Card title={t('Gastos atípicos')} action={<a className="app-link" href={ROUTES.transactions} data-full>{t('Ver transações')}</a>}>
      <p className="app-muted ix-sub">{t('Saídas bem acima do padrão da própria categoria. O indicador vai de 0 a 1 e o selo aparece a partir de 0,80. Não diz o motivo, só que o valor fugiu do normal.')}</p>
      <Async state={anomalies.state} onRetry={anomalies.reload}>
        {(set) => {
          const items: TransactionOut[] = [...set.items].sort((a, b) => (b.anomaly_score ?? '').localeCompare(a.anomaly_score ?? '') || b.date.localeCompare(a.date));
          if (!items.length) return <Empty>{t('Nenhum gasto atípico no histórico.')}</Empty>;
          const total = items.reduce((a, tx) => a + Math.abs(tx.amount_cents), 0);
          const cats = new Set(items.map((tx) => tx.category.id)).size;
          return (
            <>
              <StatGrid label={t('Resumo dos atípicos')} cols={3} items={[
                { label: t('Lançamentos atípicos'), value: items.length, hint: plural(cats, '{n} categoria', '{n} categorias'), tone: 'warn' },
                { label: t('Soma'), value: formatCents(total), hint: t('em valor absoluto') },
                { label: t('Maior'), value: formatCents(Math.max(...items.map((tx) => Math.abs(tx.amount_cents)))), hint: t('saída atípica') },
              ]} />
              <ul className="ix-anoms">
                {items.slice(0, 12).map((tx) => (
                  <li key={tx.id}>
                    <TrendingUp size={16} aria-hidden="true" className="ix-anoms__icon" />
                    <span className="ix-anoms__body">
                      <b>{tx.description}</b>
                      <small>{formatIsoDate(tx.date)} · {t(tx.category.name)}</small>
                    </span>
                    <span className="ix-anoms__score">
                      {tx.anomaly_score && <><ScoreBar score={tx.anomaly_score} /><small>{t('indicador {score}', { score: formatScore(tx.anomaly_score) })}</small></>}
                    </span>
                    <span className="app-amount app-amount--out">{formatCents(tx.amount_cents)}</span>
                    <a className="cx-why" href={askHref(t('Por que a transação "{description}" de {value} em {date} foi marcada como atípica?', { description: tx.description, value: formatCents(tx.amount_cents), date: formatIsoDate(tx.date) }))}><Sparkles size={11} aria-hidden="true" />{t('Por quê?')}</a>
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
      setNotice({ kind: 'success', text: t('Alerta marcado como lido.') });
    } catch (err) {
      setNotice({ kind: 'error', text: describeError(err) });
    }
  }

  return (
    <div className="app-stack app-stack--loose">
      <NoticeBar notice={notice} onClose={() => setNotice(null)} />
      <p className="vx-lede">
        {t('Um alerta de pressão de caixa aparece quando a projeção de 30 dias de uma conta fica abaixo de zero. Ele é calculado a cada importação de CSV, no máximo uma vez por conta a cada mês.')}
      </p>
      <Async state={alerts.state} onRetry={alerts.reload}>
        {(page) => page.items.length === 0 ? null : (() => {
          const fresh = page.items.filter((a) => a.status === 'new').length;
          const worst = page.items.reduce((m, a) => (a.evidence.min_balance_cents < m.evidence.min_balance_cents ? a : m));
          return (
            <StatGrid label={t('Resumo dos alertas')} items={[
              { label: t('Alertas'), value: page.items.length, hint: plural(fresh, '{n} novo', '{n} novos') },
              { label: t('Pior saldo previsto'), value: formatCents(worst.evidence.min_balance_cents), hint: t('em {date}', { date: formatIsoDate(worst.evidence.min_balance_date) }), tone: worst.evidence.min_balance_cents < 0 ? 'bad' : 'neutral' },
              { label: t('Maior queda prevista'), value: formatCents(Math.min(...page.items.map((a) => a.evidence.min_balance_cents - a.evidence.start_balance_cents))), hint: t('do saldo do dia ao ponto mais baixo'), tone: 'bad' },
              { label: t('Severidade'), value: page.items.filter((a) => a.severity === 'warning').length, hint: t('alertas de atenção') },
            ]} />
          );
        })()}
      </Async>
      <Async state={alerts.state} onRetry={alerts.reload}>
        {(page) => page.items.length === 0 ? (
          <div className="vx-empty">
            <BellOff size={28} aria-hidden="true" />
            <h2>{t('Nenhum alerta por enquanto')}</h2>
            <p>{t('A projeção de 30 dias de todas as contas está acima de zero.')} <a className="app-link" href={ROUTES.projection}>{t('Ver projeção')}</a></p>
          </div>
        ) : (
          <ul className="vx-alerts">
            {[...page.items].sort((a, b) => (a.status === b.status ? b.created_at.localeCompare(a.created_at) : a.status === 'new' ? -1 : 1))
              .map((a) => <AlertItem key={a.id} alert={a} onRead={markRead} />)}
          </ul>
        )}
      </Async>
      <Anomalies />
      <TechDetails title={t('Como os sinais são calculados')}>
        <dl className="ix-formulas">
          <Formula term={t('Pressão de caixa')} expr={t('menor saldo da projeção de 30 dias < 0')}>{t('Calculado a cada importação de CSV, no máximo um alerta por conta a cada mês. Os números do alerta são os do momento em que ele foi criado.')}</Formula>
          <Formula term={t('Queda prevista')} expr={t('menor saldo previsto − saldo do dia do alerta')} />
          <Formula term={t('Indicador de atípico')} expr={t('z = 0,6745 × max(0, x − mediana) ÷ MAD;  indicador = min(1, z ÷ 4,375)')}>{t('x é o valor da saída; mediana e MAD (desvio absoluto mediano) vêm das saídas da mesma categoria, com pelo menos 5 lançamentos. Unilateral: só gastar a mais pontua.')}</Formula>
          <Formula term={t('Corte 0,80')} expr={t('indicador ≥ 0,80  ⇔  z ≥ 3,5')}>{t('Corte clássico de Iglewicz–Hoaglin para valores fora da curva. É um indicador heurístico, não uma probabilidade (ADR-0010).')}</Formula>
        </dl>
      </TechDetails>
    </div>
  );
};
