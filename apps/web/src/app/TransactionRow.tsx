import type { FC } from 'react';
import { Repeat, Sparkles, TrendingUp } from 'lucide-react';
import { askHref } from './api/ai';
import type { TransactionOut } from '../lib/api/schema';
import { formatCents, formatIsoDate, formatScore } from './money';
import { t as translate } from './i18n';

// Getters: o rótulo é lido na renderização, já no idioma do seletor PT/EN.
export const SOURCE_LABEL: Record<TransactionOut['category_source'], string> = {
  get rule() { return translate('Regra'); },
  get model() { return translate('Modelo'); },
  get user() { return translate('Você'); },
};

export const Amount: FC<{ cents: number }> = ({ cents }) => (
  <span className={`app-amount ${cents < 0 ? 'app-amount--out' : 'app-amount--in'}`}>{formatCents(cents)}</span>
);

/**
 * Selos calculados pelo backend (ADR-0010). O score de atípico é um indicador
 * heurístico (corte 0,80), não probabilidade nem causa: o texto evita sugerir motivo.
 */
export const TransactionFlags: FC<{ t: TransactionOut }> = ({ t }) => (
  <>
    {t.is_recurring && (
      <span className="vx-flag vx-flag--recurring" title={translate('Repete todo mês com valor parecido')}>
        <Repeat size={12} aria-hidden="true" />{translate('Recorrente')}
      </span>
    )}
    {t.is_anomaly && (
      <span className="vx-flag vx-flag--anomaly" title={translate('Acima do padrão da categoria; o selo aparece a partir do indicador {cut}.', { cut: formatScore('0.80') })}>
        <TrendingUp size={12} aria-hidden="true" />{translate('Atípico')}{t.anomaly_score && <span className="vx-flag__score">{formatScore(t.anomaly_score)}</span>}
      </span>
    )}
    {t.is_anomaly && (
      // Pergunta pronta para a IA explicar o selo com as evidências da conta.
      <a className="cx-why" href={askHref(translate('Por que a transação "{description}" de {value} em {date} foi marcada como atípica?', { description: t.description, value: formatCents(t.amount_cents), date: formatIsoDate(t.date) }))}>
        <Sparkles size={11} aria-hidden="true" />{translate('Por quê?')}
      </a>
    )}
  </>
);

export const TransactionSummary: FC<{ t: TransactionOut }> = ({ t }) => (
  <li className="app-tx">
    <div>
      <span className="app-tx__title"><strong>{t.description}</strong><TransactionFlags t={t} /></span>
      <span className="app-muted">{formatIsoDate(t.date)} · {translate(t.category.name)}</span>
    </div>
    <Amount cents={t.amount_cents} />
  </li>
);
