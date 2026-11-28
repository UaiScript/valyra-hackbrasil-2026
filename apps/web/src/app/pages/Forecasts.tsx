import { useId, useState } from 'react';
import type { FC } from 'react';
import {
  Calculator, CircleAlert, CircleCheck, CircleDot, Database, FlaskConical, History, Info, Sparkles, Target, TrendingUp,
} from 'lucide-react';
import { api } from '../api/client';
import { askHref } from '../api/ai';
import type { ForecastOut, ForecastsOut, InputSeriesOut, RadarOut } from '../../lib/api/schema';
import { fanGeometry } from '../fanChart';
import { compareDecimal, formatDecimal, formatIsoDate, formatInstant, formatMonth, intlLocale, roundDecimal } from '../money';
import { localToIso } from './Alpha';
import { Async } from '../ui';
import { useApi } from '../useApi';
import { useProfile } from '../useProfile';
import { t } from '../i18n';
import './forecasts.css';

/*
 * Previsões da Valyra (ADR-0016). A calculadora e o narrador: a API calcula tudo em código
 * (modelo, 1.000 cenários, chance, teste com o passado) e esta tela só mostra. A "visão da
 * Valyra" vem de uma regra fixa sobre esses números e fica separada dos dados, para a pessoa
 * tirar as próprias conclusões. A Valyra AI, se chamada, só explica o resultado pronto.
 */

type Stance = ForecastOut['view']['stance'];
// Getters: o rótulo é lido na renderização, já no idioma do seletor PT/EN.
const STANCE: Record<Stance, { label: string; Icon: typeof CircleAlert }> = {
  atencao: { get label() { return t('Atenção'); }, Icon: CircleAlert },
  neutra: { get label() { return t('Neutra'); }, Icon: CircleDot },
  favoravel: { get label() { return t('Favorável'); }, Icon: CircleCheck },
};

const PROFILE_IDS = new Set(['orcamento-apertado', 'comecando-a-investir', 'investidor']);

function signed(value: string, places = 1): string {
  const text = roundDecimal(value, places);
  return text.startsWith('-') || /^0([.,]0+)?$/.test(text) ? text : `+${text}`;
}

function places(f: ForecastOut): number {
  return f.key === 'selic_6m' ? 2 : 1;
}

function headlineText(f: ForecastOut, v: string): string {
  return f.key === 'acoes_1m' || f.key === 'dolar_1m' || f.key === 'agro_6m' ? `${signed(v)}%` : `${roundDecimal(v, places(f))}%`;
}

function dayLabel(f: ForecastOut, iso: string): string {
  return f.method === 'holt_damped' ? formatMonth(iso.slice(0, 7)) : formatIsoDate(iso);
}

/* ---------- Gráfico em leque ---------- */

const FanChart: FC<{ f: ForecastOut }> = ({ f }) => {
  const g = fanGeometry(f, 640, 230);
  const titleId = useId();
  const first = f.history[0];
  const last = f.fan[f.fan.length - 1];
  return (
    <figure className="fx-chart">
      <svg viewBox={`0 0 ${g.width} ${g.height}`} role="img" aria-labelledby={titleId} preserveAspectRatio="none">
        <title id={titleId}>
          {t('{title}: histórico até {from} e leque de cenários até {to}, em {unit}.', { title: t(f.title), from: dayLabel(f, f.history[f.history.length - 1]?.day ?? ''), to: last ? dayLabel(f, last.day) : '', unit: t(f.chart_unit) })}
        </title>
        {g.ticks.map((tick) => (
          <g key={tick.label} className="fx-chart__grid">
            <line x1={40} x2={g.width - 12} y1={tick.y} y2={tick.y} />
            <text x={34} y={tick.y + 3.5} textAnchor="end">{tick.label}</text>
          </g>
        ))}
        <rect className="fx-chart__future" x={g.nowX} y={8} width={g.width - 12 - g.nowX} height={g.height - 26} rx={8} />
        <path className="fx-chart__band95" d={g.band95} />
        <path className="fx-chart__band80" d={g.band80} />
        <path className="fx-chart__history" d={g.history} />
        <path className="fx-chart__median" d={g.median} />
        <line className="fx-chart__now" x1={g.nowX} x2={g.nowX} y1={8} y2={g.height - 18} />
        <text className="fx-chart__label" x={g.nowX - 6} y={20} textAnchor="end">{t('hoje')}</text>
        <text className="fx-chart__label" x={g.nowX + 6} y={20}>{t('cenários')}</text>
      </svg>
      <figcaption>
        <span>{first ? dayLabel(f, first.day) : ''}</span>
        <span className="fx-chart__unit">{t(f.chart_unit)}</span>
        <span>{last ? dayLabel(f, last.day) : ''}</span>
      </figcaption>
    </figure>
  );
};

/* ---------- Dados e estatística ---------- */

const Stats: FC<{ f: ForecastOut }> = ({ f }) => {
  const p = places(f);
  const h = f.headline;
  return (
    <dl className="fx-stats">
      <div className="fx-stat fx-stat--main">
        <dt>{t('Cenário central')} · {t(f.horizon_label)}</dt>
        <dd>{headlineText(f, h.p50)}</dd>
        <span>{t(f.unit_label)}</span>
      </div>
      <div className="fx-stat">
        <dt>{t('Faixa provável (80%)')}</dt>
        <dd>{t('{from} a {to}', { from: headlineText(f, h.p10), to: headlineText(f, h.p90) })}</dd>
        <span>{t('8 de cada 10 cenários · 95%: {from} a {to}', { from: headlineText(f, h.p2_5), to: headlineText(f, h.p97_5) })}</span>
      </div>
      {f.chance && (
        <div className="fx-stat fx-stat--chance">
          <dt>{t('Chance de {event}', { event: t(f.chance.event_label) })}</dt>
          <dd>{f.chance.pct}%</dd>
          <span className="fx-meter" aria-hidden="true"><i style={{ width: `${Math.min(100, Number(f.chance.pct))}%` }} /></span>
        </div>
      )}
      <div className="fx-stat">
        <dt>{t('Hoje')}</dt>
        <dd>{f.key === 'acoes_1m' || f.key === 'dolar_1m' || f.key === 'agro_6m' ? `${signed(f.current)}%` : `${roundDecimal(f.current, p)}%`}</dd>
        <span>{t(f.current_label)}</span>
      </div>
    </dl>
  );
};

const BacktestNote: FC<{ f: ForecastOut }> = ({ f }) => {
  const b = f.backtest;
  if (!b) return null;
  const share = Math.round((b.hits / b.trials) * 100);
  return (
    <div className="fx-backtest">
      <FlaskConical size={15} aria-hidden="true" />
      <p>
        <b>{t('Teste com o passado:')}</b> {t('refazendo a previsão {n} vezes em datas antigas ({horizon}), a faixa de 80% acertou', { n: b.trials, horizon: t(b.horizon_label) })}{' '}
        <b>{t('{hits} de {trials}', { hits: b.hits, trials: b.trials })}</b> ({share}%).
        {b.model_mae && b.naive_mae && (
          <> {t('Erro médio do cenário central: {model} contra {naive} de só repetir o último valor.', { model: roundDecimal(b.model_mae, 2), naive: roundDecimal(b.naive_mae, 2) })}</>
        )}
      </p>
    </div>
  );
};

const OriginBadge: FC<{ origin: ForecastOut['data_origin'] }> = ({ origin }) =>
  origin === 'coleta'
    ? <span className="fx-origin fx-origin--real"><Database size={12} aria-hidden="true" />{t('Dados públicos coletados')}</span>
    : <span className="fx-origin fx-origin--reserve"><Info size={12} aria-hidden="true" />{origin === 'misto' ? t('Parte em dados de reserva') : t('Dados de reserva sintéticos')}</span>;

const InputRow: FC<{ i: InputSeriesOut }> = ({ i }) => (
  <li>
    <b>{t(i.title)}</b>
    <span>
      {t('{n} pontos, de {from} a {to}', { n: i.observations, from: formatIsoDate(i.first_day), to: formatIsoDate(i.last_day) })} ·{' '}
      {i.origin === 'coleta' ? <a href={i.source.url} target="_blank" rel="noreferrer">{i.source.name}</a> : t(i.source.name)}
    </span>
    {i.origin === 'coleta' && (
      <small>
        {i.last_published_at && <>{t('Publicado até {date}', { date: formatInstant(i.last_published_at) })}</>}
        {i.last_ingested_at && <> · {t('coletado em {date}', { date: formatInstant(i.last_ingested_at) })}</>}
        {i.published_at_estimated && <> · {t('parte com publicação estimada')}</>}
      </small>
    )}
  </li>
);

const PARAM_LABEL: Record<string, string> = {
  alpha: 'α (peso do nível)', beta: 'β (peso da tendência)', phi: 'φ (amortecimento)', sigma: 'σ (erro típico de 1 passo)',
  daily_vol_pct: 'volatilidade diária (%)',
};

const Method: FC<{ f: ForecastOut }> = ({ f }) => (
  <details className="fx-method">
    <summary><Calculator size={14} aria-hidden="true" />{t('Método, dados de entrada e limites')}</summary>
    <div className="fx-method__body">
      <p><b>{t(f.method_label)}.</b> {t('{n} cenários simulados com os erros do próprio passado (versão {version}).', { n: f.paths.toLocaleString(intlLocale()), version: f.method_version })}</p>
      {Object.keys(f.params).length > 0 && (
        <ul className="fx-params">
          {Object.entries(f.params).map(([k, v]) => {
            const base = k.replace(/^(cdi|ipca)_/, '');
            const prefix = k.startsWith('cdi_') ? 'CDI · ' : k.startsWith('ipca_') ? 'IPCA · ' : '';
            return <li key={k}><span>{prefix}{PARAM_LABEL[base] ? t(PARAM_LABEL[base]) : base}</span><b>{roundDecimal(String(v), 3)}</b></li>;
          })}
        </ul>
      )}
      <p className="fx-label">{t('Dados de entrada')}</p>
      <ul className="fx-inputs">{f.inputs.map((i) => <InputRow key={i.key} i={i} />)}</ul>
      <p className="fx-label">{t('Limites desta leitura')}</p>
      <ul className="fx-limits">{f.limitations.map((l) => <li key={l}>{t(l)}</li>)}</ul>
    </div>
  </details>
);

const Tickers: FC<{ f: ForecastOut }> = ({ f }) =>
  f.tickers.length ? (
    <div className="fx-tickers">
      <p className="fx-label">{t('Por ação, em 21 pregões')}</p>
      <table>
        <thead><tr><th scope="col">{t('Ação')}</th><th scope="col">{t('Faixa de 80%')}</th><th scope="col">{t('Chance de alta')}</th><th scope="col">{t('Oscilação diária')}</th></tr></thead>
        <tbody>
          {f.tickers.map((tk) => (
            <tr key={tk.ticker}>
              <th scope="row">{tk.ticker}</th>
              <td>{t('{from} a {to}', { from: `${signed(tk.band.p10)}%`, to: `${signed(tk.band.p90)}%` })}</td>
              <td>{tk.chance_up_pct}%</td>
              <td>{roundDecimal(tk.daily_vol_pct, 1)}%</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  ) : null;

/* ---------- Visão da Valyra ---------- */

const ValyraView: FC<{ f: ForecastOut }> = ({ f }) => {
  const { label, Icon } = STANCE[f.view.stance];
  const question = t('Explique a previsão "{title}" da Valyra: o que os números dizem e o que devo observar?', { title: t(f.title) });
  return (
    <aside className={`fx-view fx-view--${f.view.stance}`} aria-label={t('Visão da Valyra')}>
      <span className="fx-view__eyebrow"><Sparkles size={13} aria-hidden="true" />{t('Visão da Valyra')}</span>
      <span className="fx-view__stance"><Icon size={14} aria-hidden="true" />{label}</span>
      <h4>{t(f.view.headline)}</h4>
      <p>{t(f.view.text)}</p>
      <a className="fx-view__ask" href={askHref(question)}>
        <Sparkles size={14} aria-hidden="true" />{t('Explicar com a Valyra AI')}
      </a>
      <small>{t('Regra fixa ({rule}) sobre os números ao lado. Opinião da Valyra, não recomendação: a decisão é sua.', { rule: f.view.rule })}</small>
    </aside>
  );
};

/* ---------- Composição ---------- */

const ForecastCard: FC<{ f: ForecastOut; index: number }> = ({ f, index }) => (
  <article className="fx-card" id={`previsao-${f.key}`} aria-labelledby={`fx-title-${f.key}`}>
    <header className="fx-card__head">
      <span className="fx-card__index">{String(index + 1).padStart(2, '0')}</span>
      <div>
        <p className="fx-card__question">{t(f.question)}</p>
        <h3 id={`fx-title-${f.key}`}>{t(f.title)}</h3>
      </div>
      <OriginBadge origin={f.data_origin} />
    </header>
    <div className="fx-card__body">
      <section className="fx-data" aria-label={t('Dados e estatística')}>
        <p className="fx-label"><TrendingUp size={13} aria-hidden="true" />{t('Os dados e a estatística')}</p>
        <FanChart f={f} />
        <ul className="fx-legend" aria-hidden="true">
          <li><i className="fx-legend__history" />{t('Observado')}</li>
          <li><i className="fx-legend__median" />{t('Cenário central')}</li>
          <li><i className="fx-legend__band80" />{t('80% dos cenários')}</li>
          <li><i className="fx-legend__band95" />95%</li>
        </ul>
        <Stats f={f} />
        <Tickers f={f} />
        <BacktestNote f={f} />
        <Method f={f} />
      </section>
      <ValyraView f={f} />
    </div>
  </article>
);

const Summary: FC<{ data: ForecastsOut }> = ({ data }) => (
  <nav className="fx-summary" aria-label={t('Resumo das previsões')}>
    {data.items.map((f) => {
      const { Icon } = STANCE[f.view.stance];
      return (
        <a key={f.key} href={`#previsao-${f.key}`} className={`fx-tile fx-tile--${f.view.stance}`}
          onClick={(e) => { e.preventDefault(); document.getElementById(`previsao-${f.key}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}>
          <span className="fx-tile__title">{t(f.title)}</span>
          {/* No passeio aleatório o centro é o próprio "hoje": a faixa é o que informa. */}
          <strong>{f.method === 'random_walk' ? t('{from} a {to}', { from: headlineText(f, f.headline.p10), to: headlineText(f, f.headline.p90) }) : headlineText(f, f.headline.p50)}</strong>
          <span className="fx-tile__meta">
            {f.chance
              ? t('{pct}% de chance de {event}', { pct: f.chance.pct, event: t(f.chance.event_label) })
              : t('faixa de 80%: {from} a {to}', { from: headlineText(f, f.headline.p10), to: headlineText(f, f.headline.p90) })}
          </span>
          <span className="fx-tile__view"><Icon size={13} aria-hidden="true" />{t(f.view.headline)}</span>
        </a>
      );
    })}
  </nav>
);

const SOY_WEIGHT_LABEL: Record<string, string> = {
  intercept: 'intercepto',
  market_persistence: 'inércia de 5 pregões',
  daily_shock: 'choque do último pregão',
  climate: 'anomalia de chuva (Sorriso-MT)',
};

const SoyForecastCard: FC<{ radar: RadarOut }> = ({ radar }) => {
  const m = radar.soy_volatility;
  const ready = m?.status === 'ready';
  const days = m?.horizon_days ?? 5;
  const stockPts = m?.stock_points ?? 0;
  const climatePts = m?.climate_points ?? 0;
  const trainWin = m?.train_windows ?? 0;
  const evalWin = m?.eval_windows ?? 0;
  const weights = m?.weights ?? {};
  const limits = m?.limitations?.length ? m.limitations : ['Oscilação não é probabilidade de alta/queda nem recomendação.'];
  const stance: Stance = ready && m.regime === 'elevada' ? 'atencao' : 'neutra';
  const { label: stanceLabel, Icon: StanceIcon } = STANCE[stance];
  const beatBaseline = ready ? compareDecimal(m.mae_m1_pp!, m.mae_m0_pp!) < 0 : false;
  const viewHeadline = !ready
    ? t('Estudo multivariado aguardando histórico')
    : m.regime === 'elevada'
      ? t('Oscilação elevada na cadeia da soja')
      : t('Oscilação normal na cadeia da soja');
  const viewText = !ready
    ? t('Diferente das previsões acima — que olham apenas o passado da própria série — este estudo cruza a anomalia de chuva em Sorriso (MT) com a oscilação de SLCE3 na B3. Assim que a carga histórica estiver visível no corte, os pesos e o erro walk-forward aparecem aqui.')
    : beatBaseline
      ? t('Para os próximos {days} pregões, o modelo com clima projeta {m1}% de oscilação contra {m0}% do modelo só de mercado. No teste walk-forward, adicionar a anomalia hídrica de Sorriso (MT) reduziu o erro médio ({mae1} pp contra {mae0} pp). Mede amplitude de risco, não direção de alta ou queda.', {
        days, m1: roundDecimal(m.m1_forecast_pct!, 2), m0: roundDecimal(m.m0_forecast_pct!, 2),
        mae1: formatDecimal(m.mae_m1_pp!), mae0: formatDecimal(m.mae_m0_pp!),
      })
      : t('Para os próximos {days} pregões, o modelo com clima projeta {m1}% de oscilação contra {m0}% do modelo só de mercado. Nesta janela curta, o clima não superou o baseline puro de mercado no erro walk-forward ({mae1} pp contra {mae0} pp). Mede amplitude de risco, não direção de alta ou queda.', {
        days, m1: roundDecimal(m.m1_forecast_pct!, 2), m0: roundDecimal(m.m0_forecast_pct!, 2),
        mae1: formatDecimal(m.mae_m1_pp!), mae0: formatDecimal(m.mae_m0_pp!),
      });
  const question = t('Explique o estudo de oscilação da cadeia da soja com o clima de Sorriso: compare o modelo com clima e o modelo de mercado e seus erros walk-forward, sem prever direção do preço.');
  const factors = ready ? ([
    ['Base', m.intercept_pct],
    ['Inércia do mercado', m.market_persistence_pct],
    ['Choque diário', m.daily_shock_pct],
    ['Anomalia hídrica · Sorriso-MT', m.climate_component_pct],
    ['Ajuste de truncamento/arredondamento', m.truncation_adjustment_pct],
  ] as const) : [];
  const maxFactor = ready
    ? Math.max(1, ...[m.intercept_pct, m.market_persistence_pct, m.daily_shock_pct, m.climate_component_pct].map((v) => Math.abs(Number(v ?? '0'))))
    : 1;
  const rule = m?.rule ?? 'soy_volatility_ridge_v1';

  return (
    <article className="fx-study" id="previsao-soja-clima" aria-labelledby="fx-title-soja-clima">
      <header className="fx-card__head">
        <span className="fx-card__index">AA</span>
        <div>
          <p className="fx-card__question">{t('Dados alternativos × B3 · Estudo multivariado')} · {t('Quanto o clima em Mato Grosso pesa na oscilação da cadeia da soja?')}</p>
          <h3 id="fx-title-soja-clima">{t('Oscilação estimada · Cadeia da soja (SLCE3 × Clima em Sorriso-MT)')}</h3>
        </div>
        {ready
          ? <span className="fx-origin fx-origin--real"><Database size={12} aria-hidden="true" />{t('Dados públicos coletados')}</span>
          : <span className="fx-origin fx-origin--reserve"><Info size={12} aria-hidden="true" />{t('Aguardando carga histórica')}</span>}
      </header>
      <div className="fx-card__body">
        <section className="fx-data" aria-label={t('Dados e estatística')}>
          <p className="fx-label"><TrendingUp size={13} aria-hidden="true" />{t('Os dados e a estatística')}</p>
          {!ready ? (
            <div role="status" className="app-stack">
              <p>{t(m?.reason ?? 'Aguardando carga histórica de SLCE3 e clima de Sorriso-MT.')}</p>
              <p className="app-muted">{t('São necessários histórico de mercado, clima alinhado e janelas completas de treino e avaliação.')}</p>
              {m && <p className="app-muted">{t('Pregões: {stock} · Clima: {climate} · Treino: {train} · Avaliação: {eval}', { stock: stockPts, climate: climatePts, train: trainWin, eval: evalWin })}</p>}
            </div>
          ) : (
            <>
              <dl className="fx-stats">
                <div className="fx-stat fx-stat--main">
                  <dt>{t('Modelo com clima (M1)')} · {t('em {days} pregões', { days })}</dt>
                  <dd>{roundDecimal(m.m1_forecast_pct!, 2)}%</dd>
                  <span>{t('oscilação realizada acumulada')}</span>
                </div>
                <div className="fx-stat">
                  <dt>{t('Só mercado (M0)')}</dt>
                  <dd>{roundDecimal(m.m0_forecast_pct!, 2)}%</dd>
                  <span>{t('baseline sem clima')}</span>
                </div>
                <div className="fx-stat">
                  <dt>{t('Regime estimado')}</dt>
                  <dd>{t(m.regime!)}</dd>
                  <span>{t('referência {date}', { date: formatIsoDate(m.last_observation_date!) })}</span>
                </div>
                <div className="fx-stat">
                  <dt>{t('Parcela do clima no M1')}</dt>
                  <dd>{formatDecimal(m.climate_component_pct ?? '0')}%</dd>
                  <span>{t('anomalia hídrica em Sorriso (MT)')}</span>
                </div>
              </dl>
              <p className="fx-label">{t('Contribuição de cada fator no M1')}</p>
              <div className="soy-study__factors">
                {factors.map(([label, value]) => (
                  <div key={label}>
                    <span>{t(label)}</span><strong>{formatDecimal(value ?? '0')}%</strong>
                    <div className="soy-study__track"><span style={{ width: `${Math.min(100, (Math.abs(Number(value ?? '0')) / maxFactor) * 100)}%` }} /></div>
                  </div>
                ))}
              </div>
              <div className="fx-backtest">
                <FlaskConical size={15} aria-hidden="true" />
                <p>
                  <b>{t('Teste com o passado:')}</b>{' '}
                  {t('em {eval} janelas walk-forward com purge de {days} pregões (treino inicial: {train} janelas), o erro médio (MAE) do M1 com clima foi {m1} pp contra {m0} pp do M0 só de mercado.', {
                    eval: evalWin, days, train: trainWin,
                    m1: formatDecimal(m.mae_m1_pp!), m0: formatDecimal(m.mae_m0_pp!),
                  })}
                </p>
              </div>
            </>
          )}
          <details className="fx-method">
            <summary><Calculator size={14} aria-hidden="true" />{t('Método, dados de entrada e limites')}</summary>
            <div className="fx-method__body">
              <p>{t('Método Ridge com penalização determinística ({rule}), comparando mercado puro (M0) contra mercado + anomalia de chuva de 30 dias em Sorriso-MT (M1), sem vazamento temporal.', { rule })}</p>
              {ready && Object.keys(weights).length > 0 && (
                <ul className="fx-params">
                  {Object.entries(weights).map(([k, v]) => (
                    <li key={k}><span>{SOY_WEIGHT_LABEL[k] ? t(SOY_WEIGHT_LABEL[k]) : k}</span><b>{formatDecimal(String(v))}</b></li>
                  ))}
                </ul>
              )}
              {m && (stockPts > 0 || climatePts > 0) && (
                <>
                  <p className="fx-label">{t('Dados de entrada')}</p>
                  <ul className="fx-inputs">
                    {m.last_observation_date && <li><span>{t('SLCE3 (variação diária · brapi.dev): {n} pregões até {to}', { n: stockPts, to: formatIsoDate(m.last_observation_date) })}</span></li>}
                    <li><span>{t('Sorriso-MT (anomalia de chuva 30d · Open-Meteo): {n} leituras', { n: climatePts })}</span></li>
                  </ul>
                </>
              )}
              <p className="fx-label">{t('Limites desta leitura')}</p>
              <ul className="fx-limits">{limits.map((l) => <li key={l}>{t(l)}</li>)}</ul>
            </div>
          </details>
        </section>
        <aside className={`fx-view fx-view--${stance}`} aria-label={t('Visão da Valyra')}>
          <span className="fx-view__eyebrow"><Sparkles size={13} aria-hidden="true" />{t('Visão da Valyra')}</span>
          <span className="fx-view__stance"><StanceIcon size={14} aria-hidden="true" />{stanceLabel}</span>
          <h4>{viewHeadline}</h4>
          <p>{viewText}</p>
          <a className="fx-view__ask" href={askHref(question)}>
            <Sparkles size={14} aria-hidden="true" />{t('Explicar com a Valyra AI')}
          </a>
          <small>{t('Regra fixa ({rule}) sobre os números ao lado. Opinião da Valyra, não recomendação: a decisão é sua.', { rule })}</small>
        </aside>
      </div>
    </article>
  );
};

const Board: FC<{ data: ForecastsOut; radar?: RadarOut }> = ({ data, radar }) => {
  const reserve = data.items.some((f) => f.data_origin !== 'coleta');
  return (
    <>
      <Summary data={data} />
      {reserve && (
        <p className="fx-reserve-note" role="note">
          <Info size={15} aria-hidden="true" />
          {t('Algumas previsões usam séries de reserva sintéticas porque a coleta ainda não tem histórico suficiente. Elas mostram o método funcionando, não o mercado real, e nunca vão para a Valyra AI como evidência.')}
        </p>
      )}
      <div className="fx-list">
        {data.items.map((f, i) => <ForecastCard key={f.key} f={f} index={i} />)}
        {radar && <SoyForecastCard radar={radar} />}
      </div>
      <footer className="fx-notes">
        <p className="fx-label"><Target size={13} aria-hidden="true" />{t('Como ler')}</p>
        <ul>{data.notes.map((n) => <li key={n}>{t(n)}</li>)}</ul>
        <small className="app-muted">{t('Calculado em {computed} com o que estava publicado até {asOf}.', { computed: formatInstant(data.computed_at), asOf: formatInstant(data.as_of) })}</small>
      </footer>
    </>
  );
};

export const Forecasts: FC = () => {
  const { profile } = useProfile();
  const profileId = PROFILE_IDS.has(profile.id) ? (profile.id as NonNullable<ForecastsOut['profile']>) : undefined;
  const [local, setLocal] = useState('');
  const asOf = localToIso(local);
  const forecasts = useApi((sig) => api.getForecasts(profileId, asOf, sig), [profileId, asOf]);
  const radar = useApi((sig) => api.getAlphaRadar(asOf, sig), [asOf]);

  return (
    <div className="app-stack app-stack--loose">
      <section className="fx-intro">
        <div>
          <span className="fx-intro__eyebrow"><Calculator size={14} aria-hidden="true" />{t('Previsões da Valyra')}</span>
          <h2>{profileId ? t('O que pode vir pela frente para o perfil {profile}', { profile: t(profile.name).toLowerCase() }) : t('O que pode vir pela frente')}</h2>
          <p className="app-muted">
            {t('Cada previsão é calculada em código a partir de dados públicos: um modelo estatístico simula 1.000 cenários e mostra o cenário central, a faixa provável e a chance de cada evento, com um teste contra o passado. Ao lado, separada dos dados, fica a visão da Valyra. Você vê os dois e decide.')}
          </p>
        </div>
        <label className="ax-replay">
          <span><History size={14} aria-hidden="true" />{t('Ver como estava em')}</span>
          <input type="datetime-local" value={local} onChange={(e) => setLocal(e.target.value)} aria-describedby="fx-replay-hint" />
          <small id="fx-replay-hint" className="app-muted">{t('Horário de Brasília. O modelo só usa o que já tinha sido publicado.')}</small>
          {local && <button type="button" className="button button--ghost button--sm" onClick={() => setLocal('')}>{t('Voltar para agora')}</button>}
        </label>
      </section>

      <Async state={forecasts.state} onRetry={forecasts.reload}>
        {(data) => <Board data={data} radar={radar.state.status === 'success' ? radar.state.data : undefined} />}
      </Async>
    </div>
  );
};
