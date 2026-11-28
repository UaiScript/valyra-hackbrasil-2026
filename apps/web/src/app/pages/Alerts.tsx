import { useState } from 'react';
import type { FC } from 'react';
import { AlertTriangle, BellOff, Check, Info, Sparkles } from 'lucide-react';
import { askHref } from '../api/ai';
import { api, describeError } from '../api/client';
import type { AlertOut } from '../../lib/api/schema';
import { formatCents, formatIsoDate, intlLocale } from '../money';
import { t } from '../i18n';
import { ROUTES } from '../router';
import { Async, NoticeBar } from '../ui';
import type { Notice } from '../ui';
import { useApi } from '../useApi';
import { ALERTS_CHANGED } from '../alertsEvents';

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
    </div>
  );
};
