import { useState } from 'react';
import type { FC, ReactNode } from 'react';
import { ChevronDown, FlaskConical } from 'lucide-react';
import type { TransactionOut } from '../lib/api/schema';
import { formatCents, formatMonth, formatShortDate } from './money';
import { meanCents, medianCents, stdevCents } from './insights';
import { t } from './i18n';
import { Amount, TransactionFlags } from './TransactionRow';
import './insights.css';

/*
 * Peças da "camada técnica" das telas: a leitura simples fica em cima e os números,
 * estatísticas e a metodologia ficam a um clique. Valores em centavos chegam prontos
 * (da API ou de insights.ts); ponto flutuante aqui só converte valor em pixel.
 */

export type Tone = 'good' | 'bad' | 'neutral' | 'warn';

/**
 * Variação contra uma base, com seta e cor pelo significado: em gasto, subir é ruim
 * (`upIsGood=false`); em entrada e resultado, subir é bom.
 */
export const Delta: FC<{ pct: number | null; upIsGood?: boolean; label?: string }> = ({ pct, upIsGood = false, label = t('vs mês anterior') }) => {
  if (pct === null) return <span className="ix-delta ix-delta--neutral">{t('sem base')} · {label}</span>;
  const tone: Tone = pct === 0 ? 'neutral' : (pct > 0) === upIsGood ? 'good' : 'bad';
  const arrow = pct > 0 ? '▲' : pct < 0 ? '▼' : '■';
  return <span className={`ix-delta ix-delta--${tone}`} title={label}>{arrow} {Math.abs(pct)}% <small>{label}</small></span>;
};

export type Stat = { label: string; value: ReactNode; hint?: ReactNode; tone?: Tone };

/** Faixa de indicadores compactos, um por célula. */
export const StatGrid: FC<{ items: Stat[]; label: string; cols?: 3 | 4 | 6 }> = ({ items, label, cols = 4 }) => (
  <dl className={`ix-stats ix-stats--${cols}`} aria-label={label}>
    {items.map((s) => (
      <div key={s.label} className={`ix-stat${s.tone ? ` ix-stat--${s.tone}` : ''}`}>
        <dt>{s.label}</dt>
        <dd>{s.value}</dd>
        {s.hint && <span>{s.hint}</span>}
      </div>
    ))}
  </dl>
);

/** Bloco expansível com números, fórmulas e limitações: a parte técnica de cada tela. */
export const TechDetails: FC<{ title?: string; children: ReactNode; open?: boolean }> = ({ title = t('Metodologia e números'), children, open }) => (
  <details className="ix-tech" open={open}>
    <summary>
      <FlaskConical size={14} aria-hidden="true" />
      <span>{t('Camada técnica')}</span>
      <b>{title}</b>
      <ChevronDown size={16} className="ix-tech__chev" aria-hidden="true" />
    </summary>
    <div className="ix-tech__body">{children}</div>
  </details>
);

/** Linha de definição técnica: termo, fórmula e leitura. */
export const Formula: FC<{ term: string; expr: string; children?: ReactNode }> = ({ term, expr, children }) => (
  <div className="ix-formula">
    <dt>{term}</dt>
    <dd><code>{expr}</code>{children && <span>{children}</span>}</dd>
  </div>
);

/** Barra empilhada de partes (ex.: fixo x variável), com legenda e valores. */
export const SplitBar: FC<{ parts: { label: string; value: number; tone: string }[]; format?: (v: number) => string }> = ({ parts, format = formatCents }) => {
  const total = parts.reduce((a, p) => a + Math.abs(p.value), 0);
  return (
    <div className="ix-split">
      <div className="ix-split__bar" aria-hidden="true">
        {parts.map((p) => <span key={p.label} className={`ix-split__seg ix-split__seg--${p.tone}`} style={{ flexGrow: total ? Math.abs(p.value) : 1 }} />)}
      </div>
      <ul className="ix-split__legend">
        {parts.map((p) => (
          <li key={p.label}>
            <i className={`ix-dot ix-dot--${p.tone}`} aria-hidden="true" />
            <span>{p.label}</span>
            <b>{format(p.value)}</b>
            <small>{total ? Math.round((Math.abs(p.value) * 100) / total) : 0}%</small>
          </li>
        ))}
      </ul>
    </div>
  );
};

/**
 * Duas curvas acumuladas no mesmo eixo de dias (mês atual x mês anterior). Mostra se o
 * gasto está correndo mais rápido ou mais devagar do que no mesmo ponto do mês passado.
 */
export const PaceChart: FC<{ current: number[]; previous: number[]; days: number; currentLabel: string; previousLabel: string }> = ({ current, previous, days, currentLabel, previousLabel }) => {
  const W = 640;
  const H = 210;
  const pad = { t: 14, r: 14, b: 26, l: 14 };
  const max = Math.max(1, ...current, ...previous);
  const x = (d: number) => pad.l + ((W - pad.l - pad.r) * d) / Math.max(days - 1, 1);
  const y = (v: number) => pad.t + (H - pad.t - pad.b) * (1 - v / max);
  const line = (vals: number[]) => vals.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const area = (vals: number[]) => (vals.length ? `${line(vals)} L${x(vals.length - 1).toFixed(1)},${y(0)} L${x(0)},${y(0)} Z` : '');
  const lastIdx = current.length - 1;
  const ticks = [1, Math.ceil(days / 2), days];
  return (
    <figure className="ix-pace">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t('Gasto acumulado: {current} soma {sum} até o dia {day}; {previous} somava {prevSum} no mesmo dia e fechou em {prevTotal}.', { current: currentLabel, sum: formatCents(current[lastIdx] ?? 0), day: current.length, previous: previousLabel, prevSum: formatCents(previous[lastIdx] ?? 0), prevTotal: formatCents(previous[previous.length - 1] ?? 0) })}>
        <defs>
          <linearGradient id="ix-pace-fill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="var(--cx-cyan)" stopOpacity="0.32" />
            <stop offset="100%" stopColor="var(--cx-cyan)" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0.25, 0.5, 0.75].map((f) => <line key={f} className="ix-grid" x1={pad.l} x2={W - pad.r} y1={y(max * f)} y2={y(max * f)} />)}
        <line className="ix-axis" x1={pad.l} x2={W - pad.r} y1={y(0)} y2={y(0)} />
        {previous.length > 1 && <path d={line(previous)} className="ix-pace__prev" />}
        {current.length > 1 && <path d={area(current)} fill="url(#ix-pace-fill)" />}
        {current.length > 1 && <path d={line(current)} className="ix-pace__curr" />}
        {lastIdx >= 0 && <circle cx={x(lastIdx)} cy={y(current[lastIdx])} r={4.5} className="ix-pace__dot" />}
        {ticks.map((d) => <text key={d} x={x(d - 1)} y={H - 6} textAnchor={d === 1 ? 'start' : d === days ? 'end' : 'middle'} className="ix-tick">{t('dia {d}', { d })}</text>)}
      </svg>
      <figcaption className="ix-legend">
        <span className="ix-legend__item ix-legend__item--curr">{currentLabel}</span>
        <span className="ix-legend__item ix-legend__item--prev">{previousLabel}</span>
      </figcaption>
    </figure>
  );
};

/** Entradas e saídas por mês (barras) com o resultado de cada mês (marcador). */
export const MonthBars: FC<{ rows: { month: string; income: number; expenses: number; net: number }[]; current?: string }> = ({ rows, current }) => {
  const W = 640;
  const H = 220;
  const pad = { t: 18, r: 10, b: 30, l: 10 };
  const max = Math.max(1, ...rows.flatMap((r) => [r.income, Math.abs(r.expenses)]));
  const slot = (W - pad.l - pad.r) / Math.max(rows.length, 1);
  const bw = Math.min(26, slot * 0.28);
  const y = (v: number) => pad.t + (H - pad.t - pad.b) * (1 - v / max);
  return (
    <figure className="ix-months">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={rows.map((r) => t('{month}: entradas {income}, saídas {expenses}, resultado {net}', { month: formatMonth(r.month), income: formatCents(r.income), expenses: formatCents(Math.abs(r.expenses)), net: formatCents(r.net) })).join('; ')}>
        <line className="ix-axis" x1={pad.l} x2={W - pad.r} y1={y(0)} y2={y(0)} />
        {rows.map((r, i) => {
          const cx = pad.l + slot * (i + 0.5);
          const out = Math.abs(r.expenses);
          return (
            <g key={r.month} className={r.month === current ? 'ix-months__g ix-months__g--current' : 'ix-months__g'}>
              <rect className="ix-months__in" x={cx - bw - 2} y={y(r.income)} width={bw} height={Math.max(1, y(0) - y(r.income))} rx={5} />
              <rect className="ix-months__out" x={cx + 2} y={y(out)} width={bw} height={Math.max(1, y(0) - y(out))} rx={5} />
              <text x={cx} y={H - 9} textAnchor="middle" className="ix-tick">{formatMonth(r.month).slice(0, 3)}</text>
              <text x={cx} y={Math.min(y(r.income), y(out)) - 6} textAnchor="middle" className={`ix-months__net ${r.net < 0 ? 'ix-neg' : 'ix-pos'}`}>{r.net > 0 ? '+' : ''}{formatCents(r.net)}</text>
            </g>
          );
        })}
      </svg>
      <figcaption className="ix-legend">
        <span className="ix-legend__item ix-legend__item--in">{t('Entradas')}</span>
        <span className="ix-legend__item ix-legend__item--out">{t('Saídas')}</span>
        <span className="ix-legend__note">{t('Valor acima das barras: resultado do mês')}</span>
      </figcaption>
    </figure>
  );
};

/**
 * Cascata da projeção: do saldo de hoje ao saldo final, somando entradas recorrentes e
 * subtraindo saídas recorrentes e o gasto variável estimado. Cada degrau é um total da API.
 */
export const Waterfall: FC<{ steps: { label: string; value: number; kind: 'total' | 'delta' }[] }> = ({ steps }) => {
  let running = 0;
  const bars = steps.map((s) => {
    const from = s.kind === 'total' ? 0 : running;
    const to = s.kind === 'total' ? s.value : running + s.value;
    running = to;
    return { ...s, from, to };
  });
  const lo = Math.min(0, ...bars.flatMap((b) => [b.from, b.to]));
  const hi = Math.max(1, ...bars.flatMap((b) => [b.from, b.to]));
  const pct = (v: number) => ((v - lo) * 100) / (hi - lo);
  return (
    <ul className="ix-fall">
      {bars.map((b) => {
        const left = Math.min(pct(b.from), pct(b.to));
        const width = Math.max(0.6, Math.abs(pct(b.to) - pct(b.from)));
        const tone = b.kind === 'total' ? (b.to < 0 ? 'neg' : 'total') : b.value >= 0 ? 'up' : 'down';
        return (
          <li key={b.label}>
            <span className="ix-fall__label">{b.label}</span>
            <span className="ix-fall__track" aria-hidden="true">
              {lo < 0 && <i className="ix-fall__zero" style={{ left: `${pct(0)}%` }} />}
              <span className={`ix-fall__bar ix-fall__bar--${tone}`} style={{ left: `${left}%`, width: `${width}%` }} />
            </span>
            <b className={`ix-fall__value ix-fall__value--${tone}`}>{b.kind === 'delta' && b.value > 0 ? '+' : ''}{formatCents(b.value)}</b>
          </li>
        );
      })}
    </ul>
  );
};

/** Linha que abre um detalhe abaixo dela (lista de lançamentos de uma categoria, por exemplo). */
export function useExpanded() {
  const [open, setOpen] = useState<string | null>(null);
  return { open, toggle: (key: string) => setOpen((o) => (o === key ? null : key)) };
}

/** Lançamentos de uma categoria no mês, do maior para o menor. */
export const CategoryTxList: FC<{ items: TransactionOut[] }> = ({ items }) => {
  if (!items.length) return <p className="app-muted ix-sub">{t('Sem lançamentos carregados para esta categoria.')}</p>;
  const values = items.map((tx) => Math.abs(tx.amount_cents));
  return (
    <div className="ix-drill">
      <ul className="ix-drill__list">
        {[...items].sort((a, b) => Math.abs(b.amount_cents) - Math.abs(a.amount_cents)).map((tx) => (
          <li key={tx.id}>
            <time dateTime={tx.date}>{formatShortDate(tx.date)}</time>
            <span className="ix-drill__desc">{tx.description}<TransactionFlags t={tx} /></span>
            <Amount cents={tx.amount_cents} />
          </li>
        ))}
      </ul>
      <p className="ix-drill__stats">
        {t('Média {mean} · mediana {median} · desvio padrão {sd}', { mean: formatCents(meanCents(values)), median: formatCents(medianCents(values)), sd: formatCents(stdevCents(values)) })}
      </p>
    </div>
  );
};

