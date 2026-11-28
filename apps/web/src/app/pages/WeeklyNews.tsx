import { useState } from 'react';
import type { FC } from 'react';
import {
  Activity, CloudRain, CreditCard, ExternalLink, Fuel, House, Landmark, LineChart, Loader2, Newspaper, ShoppingBasket, Sparkles, Sprout,
  TrendingUp, Wallet, Zap,
} from 'lucide-react';
import { ApiError, api, describeError } from '../api/client';
import { AI_MESSAGES, askHref, explain } from '../api/ai';
import type { ExplainResponse } from '../api/ai';
import type { BudgetReportOut, NewsItemOut, NewsThemeOut, RadarOut, SummaryOut, WeeklyNewsOut } from '../../lib/api/schema';
import { ROUTES } from '../router';
import { Answer } from '../AiAnswer';
import { BUDGET_STATUS_LABEL, usedPercent } from '../Budget';
import { compareDecimal, formatCents, formatDecimal, formatInstant, intlLocale } from '../money';
import { Async, Empty } from '../ui';
import { useApi } from '../useApi';
import { useProfile } from '../useProfile';
import { byPriority } from '../profiles';
import { currentLang, t as tr } from '../i18n';
import { Formula, StatGrid, TechDetails } from '../Insights';
import { share } from '../insights';
import './news.css';

/*
 * Relatório semanal de notícias do Alternative Alpha (proposta da ADR-0013). A ligação
 * notícia → tema → categoria vem de uma regra versionada na API (news_theme_v3): é um
 * "pode mexer em", nunca causa ou previsão. Os valores do orçamento são os mesmos cálculos
 * Finance das outras telas, em centavos; esta tela não faz conta de dinheiro.
 */

const THEME_ICON: Record<string, typeof Fuel> = {
  acoes: LineChart,
  agro: Sprout,
  combustiveis: Fuel,
  contas: Zap,
  alimentos: ShoppingBasket,
  moradia: House,
  credito: CreditCard,
  renda: Wallet,
  juros: Landmark,
  inflacao: TrendingUp,
};

// Pergunta escrita em português; a tela envia a versão do idioma escolhido (tr).
const SUMMARY_QUESTION =
  'Resuma as notícias desta semana e diga quais podem pesar no meu orçamento, citando a fonte e a data de cada uma.';

/** Data curta no horário de Brasília, ex.: "20/11" ("11/20" em inglês). */
function shortDay(iso: string): string {
  return new Intl.DateTimeFormat(intlLocale(), { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit' }).format(new Date(iso));
}

type CategoryStatus = { slug: string; name: string; income: boolean; spent: number; limit?: number; status?: 'ok' | 'warning' | 'over' };

/** Junta orçamento (com limite) e resumo do mês (sem limite) por slug de categoria. */
function categoryIndex(budgets?: BudgetReportOut, summary?: SummaryOut): Map<string, CategoryStatus> {
  const index = new Map<string, CategoryStatus>();
  for (const c of summary?.categories ?? []) {
    // Resumo traz saídas negativas; o chip mostra o valor em módulo.
    const income = c.category.kind === 'income';
    index.set(c.category.slug, { slug: c.category.slug, name: c.category.name, income, spent: Math.abs(c.total_cents) });
  }
  for (const b of budgets?.items ?? []) {
    index.set(b.category.slug, { slug: b.category.slug, name: b.category.name, income: false, spent: b.spent_cents, limit: b.limit_cents, status: b.status });
  }
  return index;
}

const CategoryChip: FC<{ c: CategoryStatus }> = ({ c }) => (
  <li className={`nx-chip${c.status ? ` nx-chip--${c.status}` : ''}`}>
    <b>{tr(c.name)}</b>
    {c.limit !== undefined && c.status ? (
      <span>
        {tr('{spent} de {limit}', { spent: formatCents(c.spent), limit: formatCents(c.limit) })} · {usedPercent(c.spent, c.limit)}% <em>{BUDGET_STATUS_LABEL[c.status]}</em>
      </span>
    ) : (
      <span>{c.income ? tr('{value} recebidos no mês', { value: formatCents(c.spent) }) : tr('{value} no mês, sem limite definido', { value: formatCents(c.spent) })}</span>
    )}
  </li>
);

/*
 * "O que os dados dizem": o dado observado do radar Alpha ao lado da manchete. Para ações,
 * a variação do dia dos tickers citados; para os outros temas, os sinais por regra do radar
 * e, sem sinal, o último valor de cada série. Nenhuma conta nem previsão é feita aqui.
 */
type Reading = { key: string; label: string; value?: string; tone?: 'up' | 'down' | 'flat' };

function radarReadings(t: NewsThemeOut, radar?: RadarOut): Reading[] {
  if (!radar || !t.radar_theme) return [];
  if (t.radar_theme === 'acoes') {
    const tickers = [...new Set(t.items.flatMap((n) => n.tickers))];
    return tickers.flatMap((ticker) => {
      const i = radar.indicators.find((ind) => ind.key === `brapi:${ticker}:change_pct`);
      if (!i) return [];
      const v = i.latest.value;
      const tone = compareDecimal(v, '0') > 0 ? 'up' : compareDecimal(v, '0') < 0 ? 'down' : 'flat';
      return [{ key: i.key, label: tr('{ticker} no dia', { ticker }), value: `${formatDecimal(v)}%`, tone }];
    });
  }
  const signals = radar.signals.filter((sg) => sg.theme === t.radar_theme).slice(0, 2);
  if (signals.length) return signals.map((sg) => ({ key: sg.key, label: tr(sg.title) }));
  return radar.indicators
    .filter((i) => i.theme === t.radar_theme)
    .slice(0, 2)
    .map((i) => ({ key: i.key, label: tr(i.title), value: `${formatDecimal(i.latest.value)} ${tr(i.unit_label)}` }));
}

const RadarContext: FC<{ readings: Reading[]; theme: string }> = ({ readings, theme }) => (
  <div className="nx-radar">
    <span className="nx-label">
      {theme === 'clima' ? <CloudRain size={12} aria-hidden="true" /> : <Activity size={12} aria-hidden="true" />}
      {tr('O que os dados dizem')}
    </span>
    <ul>
      {readings.map((r) => (
        <li key={r.key}>
          <span>{r.label}</span>
          {r.value && <b className={r.tone ? `nx-tone--${r.tone}` : undefined}>{r.value}</b>}
        </li>
      ))}
    </ul>
    <a className="nx-radar__link" href={ROUTES.alpha}>{tr('Ver no radar econômico')}</a>
  </div>
);

/**
 * Foto da manchete principal, servida pela própria fonte (a API só aceita https do domínio
 * dela). Carrega sob demanda, sem enviar de onde veio o clique; sem foto, ou se ela falhar,
 * entra um visual do tema feito só com CSS, sem arquivo extra para baixar.
 */
const NewsMedia: FC<{ n: NewsItemOut; themeKey: string; Icon: typeof Fuel }> = ({ n, themeKey, Icon }) => {
  const [failed, setFailed] = useState(false);
  const photo = n.image_url && !failed ? n.image_url : null;
  return (
    <a className={`nx-media nx-media--${themeKey}`} href={n.url} target="_blank" rel="noreferrer" tabIndex={-1} aria-hidden="true">
      {photo ? (
        <>
          <img src={photo} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" width={640} height={360} onError={() => setFailed(true)} />
          <small className="nx-media__credit">{tr('Foto: {credit}', { credit: n.image_credit ?? n.source.name })}</small>
        </>
      ) : (
        <span className="nx-media__art"><Icon size={40} strokeWidth={1.4} /></span>
      )}
    </a>
  );
};

const Headline: FC<{ n: NewsItemOut; theme: string; themeKey: string; Icon: typeof Fuel; lead?: boolean }> = ({ n, theme, themeKey, Icon, lead }) => (
  <li className={`nx-headline${lead ? ' nx-headline--lead' : ''}`}>
    {lead && <NewsMedia n={n} themeKey={themeKey} Icon={Icon} />}
    {n.tickers.length > 0 && (
      <span className="nx-tickers">{n.tickers.map((tk) => <i key={tk}>{tk}</i>)}</span>
    )}
    <a className="nx-headline__title" href={n.url} target="_blank" rel="noreferrer">
      {n.title}<ExternalLink size={12} aria-hidden="true" />
    </a>
    {n.summary && <p>{n.summary}</p>}
    <div className="nx-headline__meta">
      <span>{n.source.name}</span>
      <span aria-hidden="true">·</span>
      <time dateTime={n.published_at}>{tr('publicado em {date}', { date: formatInstant(n.published_at) })}</time>
    </div>
    <div className="nx-headline__actions">
      <a className="nx-source-btn" href={n.url} target="_blank" rel="noreferrer" aria-label={tr('Ler na fonte: {title} (abre em nova aba)', { title: n.title })}>
        {tr('Ler na fonte')}<ExternalLink size={12} aria-hidden="true" />
      </a>
      <a className="cx-why" href={askHref(tr('A notícia "{title}" ({source}) pode afetar meu orçamento em {theme}?', { title: n.title, source: n.source.name, theme: tr(theme).toLowerCase() }))}>
        <Sparkles size={11} aria-hidden="true" />{tr('Por quê?')}
      </a>
    </div>
  </li>
);

const ThemeCard: FC<{ t: NewsThemeOut; categories: Map<string, CategoryStatus>; radar?: RadarOut }> = ({ t, categories, radar }) => {
  const Icon = THEME_ICON[t.key] ?? Newspaper;
  const readings = radarReadings(t, radar);
  const linked = t.category_slugs.map((slug) => categories.get(slug)).filter((c): c is CategoryStatus => Boolean(c));
  return (
    <article className={`nx-theme nx-theme--${t.key}`} aria-label={tr(t.title)}>
      <header className="nx-theme__head">
        <span className="nx-theme__icon" aria-hidden="true"><Icon size={18} /></span>
        <div>
          <h3>{tr(t.title)}</h3>
          <small>{t.items.length === 1 ? tr('1 manchete') : tr('{n} manchetes', { n: t.items.length })}</small>
        </div>
      </header>
      <p className="nx-theme__why"><b>{tr('Por que olhar:')}</b> {tr(t.why)}</p>
      {linked.length > 0 && (
        <div className="nx-theme__budget">
          <span className="nx-label">{tr('No seu orçamento deste mês')}</span>
          <ul className="nx-chips">{linked.map((c) => <CategoryChip key={c.slug} c={c} />)}</ul>
        </div>
      )}
      {readings.length > 0 && t.radar_theme && <RadarContext readings={readings} theme={t.radar_theme} />}
      <ul className="nx-headlines">
        {t.items.map((n, i) => <Headline key={n.signal_key} n={n} theme={t.title} themeKey={t.key} Icon={Icon} lead={i === 0} />)}
      </ul>
    </article>
  );
};

type Digest = { status: 'idle' } | { status: 'loading' } | { status: 'done'; response: ExplainResponse } | { status: 'error'; message: string };

/** Resumo da semana pela Valyra AI direto na tela, com as evidências citadas. */
const AiDigest: FC<{ accountId?: string }> = ({ accountId }) => {
  const [state, setState] = useState<Digest>({ status: 'idle' });
  async function run() {
    if (!accountId) return;
    setState({ status: 'loading' });
    try {
      setState({ status: 'done', response: await explain(accountId, tr(SUMMARY_QUESTION)) });
    } catch (err) {
      const known = err instanceof ApiError ? AI_MESSAGES[err.code] : undefined;
      setState({ status: 'error', message: known ? tr(known) : describeError(err) });
    }
  }
  return (
    <section className="nx-digest" aria-label={tr('Resumo da semana pela Valyra AI')}>
      <header>
        <span className="nx-digest__orb" aria-hidden="true"><Sparkles size={18} /></span>
        <div>
          <h3>{tr('Resumo da semana pela Valyra AI')}</h3>
          <p className="app-muted">{tr('Lê as manchetes e o seu orçamento como evidências e explica o que pode pesar. Cada citação aparece com fonte e data.')}</p>
        </div>
        {state.status !== 'done' && (
          <button type="button" className="button button--primary" onClick={run} disabled={!accountId || state.status === 'loading'}>
            {state.status === 'loading' ? <><Loader2 size={15} className="nx-spin" aria-hidden="true" />{tr('Lendo a semana…')}</> : <><Sparkles size={15} aria-hidden="true" />{tr('Gerar resumo')}</>}
          </button>
        )}
      </header>
      {state.status === 'error' && <p className="nx-digest__error" role="alert">{state.message}</p>}
      {state.status === 'done' && <Answer r={state.response} />}
    </section>
  );
};

/** Distribuição das manchetes da semana: por tema, por fonte e por dia. Só contagem, sem valor. */
const WeekNumbers: FC<{ r: WeeklyNewsOut }> = ({ r }) => {
  const items = r.themes.flatMap((t) => t.items);
  const unique = new Map(items.map((n) => [n.signal_key, n]));
  const count = (key: (n: NewsItemOut) => string) => {
    const m = new Map<string, number>();
    for (const n of unique.values()) m.set(key(n), (m.get(key(n)) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  };
  const bySource = count((n) => n.source.name);
  // dd/mm em português e mm/dd em inglês: a chave de ordenação vira sempre mês e dia.
  const dayKey = (d: string) => (currentLang() === 'en' ? d.split('/') : d.split('/').reverse()).join('');
  const byDay = count((n) => shortDay(n.published_at)).sort((a, b) => dayKey(a[0]).localeCompare(dayKey(b[0])));
  const byTheme = r.themes.map((th) => [tr(th.title), th.items.length] as const).sort((a, b) => b[1] - a[1]);
  const coverage = r.total_items ? Math.round(((r.total_items - r.unmatched_items) * 100) / r.total_items) : 0;
  const lag = [...unique.values()].map((n) => (Date.parse(n.ingested_at) - Date.parse(n.published_at)) / 3_600_000).filter((h) => h >= 0).sort((a, b) => a - b);
  const medianLag = lag.length ? lag[Math.floor(lag.length / 2)] : null;
  const bars = (rows: readonly (readonly [string, number])[], total: number) => (
    <ul className="ix-minibars">
      {rows.map(([label, n]) => (
        <li key={label}>
          <span>{label}</span>
          <span className="ix-minibars__track" aria-hidden="true"><i style={{ width: `${Math.max(share(n, total), 2)}%` }} /></span>
          <b>{n}</b>
          <small>{share(n, total)}%</small>
        </li>
      ))}
    </ul>
  );
  return (
    <TechDetails title={tr('Números da semana e regra de ligação')}>
      <StatGrid label={tr('Números da semana')} items={[
        { label: tr('Cobertura'), value: `${coverage}%`, hint: tr('das manchetes lidas tocam o orçamento') },
        { label: tr('Manchetes ligadas'), value: unique.size, hint: tr('de {n} lidas', { n: r.total_items }) },
        { label: tr('Fontes'), value: bySource.length, hint: tr('públicas, com licença') },
        { label: tr('Atraso mediano'), value: medianLag === null ? '—' : medianLag < 1 ? tr('menos de 1 h') : `${Math.round(medianLag)} h`, hint: tr('entre publicação e coleta') },
      ]} />
      <div className="app-grid app-grid--even ix-week">
        <div className="ix-mini"><h3>{tr('Por tema')}</h3>{bars(byTheme, items.length)}</div>
        <div className="ix-mini"><h3>{tr('Por fonte')}</h3>{bars(bySource, unique.size)}</div>
        <div className="ix-mini"><h3>{tr('Por dia de publicação')}</h3>{bars(byDay, unique.size)}</div>
      </div>
      <dl className="ix-formulas">
        <Formula term={tr('Ligação notícia → tema')} expr={tr('palavras-chave fixas da regra {rule}', { rule: r.rule })}>{tr('Uma manchete pode cair em mais de um tema; por isso a soma por tema pode passar do total.')}</Formula>
        <Formula term={tr('Tema → categoria')} expr={tr('lista fixa de categorias que o tema pode mexer')}>{tr('Indica “pode afetar”, nunca causa nem previsão.')}</Formula>
        <Formula term={tr('Janela')} expr={tr('de {from} a {to}, só o que já estava publicado no corte', { from: shortDay(r.week_start), to: shortDay(r.as_of) })} />
      </dl>
    </TechDetails>
  );
};

const Report: FC<{ r: WeeklyNewsOut; categories: Map<string, CategoryStatus>; radar?: RadarOut; accountId?: string }> = ({ r, categories, radar, accountId }) => {
  const linked = r.total_items - r.unmatched_items;
  // Os temas que mais importam ao perfil sobem; o conteúdo de cada tema não muda.
  const { profile } = useProfile();
  const themes = byPriority(r.themes, (t) => t.key, profile.newsThemes);
  return (
    <>
      <section className="nx-hero">
        <div className="nx-hero__copy">
          <span className="nx-eyebrow"><Newspaper size={14} aria-hidden="true" />{tr('Relatório da semana')}<i>{tr('bônus')}</i></span>
          <h2>{tr('Sua semana em notícias')}</h2>
          <p className="app-muted">
            {tr('De {start} a {end}: as manchetes de fontes públicas que tocam o seu orçamento, cada uma com a fonte e a data. É contexto para decidir com calma, não recomendação de investimento.', { start: shortDay(r.week_start), end: shortDay(r.as_of) })}
            {currentLang() === 'en' && <> {tr('As manchetes aparecem como a fonte publicou, em português.')}</>}
          </p>
          <a className="button button--ghost nx-hero__cta" href={askHref(tr(SUMMARY_QUESTION))}>
            <Sparkles size={15} aria-hidden="true" />{tr('Conversar sobre a semana')}
          </a>
        </div>
        <dl className="nx-stats">
          <div><dt>{tr('Manchetes lidas')}</dt><dd>{r.total_items}</dd></div>
          <div><dt>{tr('Ligadas ao orçamento')}</dt><dd>{linked}</dd></div>
          <div><dt>{tr('Temas')}</dt><dd>{r.themes.length}</dd></div>
        </dl>
      </section>

      {r.themes.length === 0 ? (
        <Empty>
          {r.total_items === 0
            ? tr('Ainda não há manchetes coletadas nesta semana. A coleta roda três vezes ao dia.')
            : tr('Nenhuma manchete da semana tocou os temas do seu orçamento.')}
        </Empty>
      ) : (
        <>
          <AiDigest accountId={accountId} />
          <div className="nx-grid">{themes.map((t) => <ThemeCard key={t.key} t={t} categories={categories} radar={radar} />)}</div>
          <WeekNumbers r={r} />
        </>
      )}

      <footer className="nx-foot">
        <p>
          <b>{tr('Como a Valyra liga notícia e orçamento:')}</b> {tr('palavras-chave fixas e versionadas (regra')} <code>{r.rule}</code>{tr(') levam cada manchete a um tema, e o tema aponta as categorias que ele pode mexer. A Valyra AI só explica essas ligações e cita as manchetes; ela não cria números nem diz que uma notícia causou um gasto.')}
        </p>
        {r.sources.length > 0 && (
          <ul className="nx-sources">
            {r.sources.map((s) => (
              <li key={s.slug}>
                <a className="app-link" href={s.url} target="_blank" rel="noreferrer">{s.name}<ExternalLink size={11} aria-hidden="true" /></a>
                <small>{tr(s.license)}</small>
              </li>
            ))}
          </ul>
        )}
        <p className="app-muted">
          {r.last_ingested_at ? tr('Última coleta: {date}.', { date: formatInstant(r.last_ingested_at) }) : tr('Sem coletas até agora.')}
          {r.unmatched_items > 0 && <> {tr('{n} manchete(s) da semana não tocam o orçamento e ficaram fora.', { n: r.unmatched_items })}</>}
        </p>
      </footer>
    </>
  );
};

export const WeeklyNews: FC = () => {
  const report = useApi((s) => api.getWeeklyNews(undefined, s), []);
  const budgets = useApi((s) => api.getBudgets({}, s), []);
  const summary = useApi((s) => api.getSummary({}, s), []);
  const radar = useApi((s) => api.getAlphaRadar(undefined, s), []);
  const accounts = useApi((s) => api.listAccounts(s), []);
  // Orçamento e radar são complementos: se falharem, o relatório aparece sem chips nem dados.
  const categories = categoryIndex(budgets.state.data, summary.state.data);

  return (
    <div className="app-stack app-stack--loose nx">
      <Async state={report.state} onRetry={report.reload}>
        {(r) => <Report r={r} categories={categories} radar={radar.state.data} accountId={accounts.state.data?.items[0]?.id} />}
      </Async>
    </div>
  );
};
