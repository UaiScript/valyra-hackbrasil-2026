import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EN, EN_PATTERNS } from '../src/app/i18n.en.ts';
import { fromPattern, localizeFragment } from '../src/app/i18n.text.ts';
import { NEUTRAL_PROFILE, PROFILES } from '../src/app/profiles.ts';
import { wrappedKeys } from './i18n-keys.ts';

const translate = (pt: string) => EN[pt] ?? fromPattern(pt, EN, EN_PATTERNS) ?? pt;
const vars = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

// Banca americana: nenhuma frase embrulhada em t() pode cair no português por esquecimento.
test('toda frase embrulhada em t() tem inglês', () => {
  const missing = [...wrappedKeys(new URL('../src/app', import.meta.url).pathname)].filter(([key]) => !(key in EN));
  assert.deepEqual(missing.map(([key, file]) => `${file}: ${key}`), []);
});

test('tradução mantém as mesmas variáveis da frase em português', () => {
  for (const [pt, en] of Object.entries(EN)) assert.deepEqual(vars(en), vars(pt), pt);
});

test('textos dos perfis da demo têm inglês', () => {
  for (const p of [...PROFILES, NEUTRAL_PROFILE]) {
    const texts = [p.name, p.persona, p.need, p.plan, ...p.questions, ...p.shortcuts.flatMap((s) => [s.title, s.hint, ...('question' in s ? [s.question] : [])])];
    for (const text of texts) assert.ok(text in EN, `${p.id}: ${text}`);
  }
});

test('números, datas e meses de textos da API seguem o padrão americano', () => {
  assert.equal(localizeFragment('15,00 % ao ano'), '15.00 % ao ano');
  assert.equal(localizeFragment('R$ 1.234,56'), 'R$ 1,234.56');
  assert.equal(localizeFragment('em 09/11/2026'), 'em 11/09/2026');
  assert.equal(localizeFragment('outubro de 2026'), 'October 2026');
  // Datas ISO e inteiros sem separador ficam como estão.
  assert.equal(localizeFragment('2026-11-28 · 30 dias'), '2026-11-28 · 30 dias');
});

test('sinais do radar montados pela API saem em inglês', () => {
  assert.equal(translate('Selic meta subiu de 14,25 % ao ano para 15 % ao ano'), 'Selic target rose from 14.25 % per year to 15 % per year');
  assert.equal(
    translate('Selic meta em 15 % ao ano, sem mudança entre 01/08/2026 e 27/11/2026'),
    'Selic target at 15 % per year, unchanged between 08/01/2026 and 11/27/2026',
  );
  assert.equal(translate('IPCA de outubro de 2026 abaixo do mês anterior'), 'IPCA for October 2026 below the previous month');
  assert.equal(translate('0,09 % no mês contra 0,48 % no mês em setembro de 2026.'), '0.09 % per month versus 0.48 % per month in September 2026.');
  assert.equal(translate('Chuva em Sorriso (MT) 42,5% abaixo da média de 10 anos'), 'Rainfall in Sorriso (MT) 42.5% below the 10-year average');
  assert.match(translate('Acumulado de 30 dias até 20/11/2026 em região de soja e milho. Hipótese a acompanhar: clima fora do padrão em polos produtores costuma ser observado junto a pressões nos preços de alimentos.'), /^30-day total through 11\/20\/2026 in a region of soybeans and corn\./);
  assert.equal(translate('PETR4: variação do dia'), 'PETR4: daily change');
  assert.equal(translate('% vs. média de 10 anos'), '% vs. 10-year average');
});

test('rótulos das evidências da IA saem em inglês', () => {
  assert.equal(translate('Total do mês até hoje em Mercado'), 'Month-to-date total in Groceries');
  assert.equal(translate('Movimentação importada · Moradia · recorrente'), 'Imported transaction · Housing · recurring');
  assert.equal(translate('Manchete sobre juros e selic, de Agência Brasil (EBC) — Economia'), 'Headline about interest rates and Selic, from Agência Brasil (EBC) — Economia');
  assert.equal(translate('Selic meta, em % ao ano'), 'Selic target, in % per year');
});

test('texto sem tradução continua em português, nunca vazio', () => {
  assert.equal(translate('Supermercado Pão de Açúcar'), 'Supermercado Pão de Açúcar');
});

test('frases das previsões montadas pela API saem em inglês, com a dica da regra', () => {
  assert.equal(
    translate('No cenário central o IPCA em 12 meses fica em 4,3%, entre 3,9% e 4,8% em 8 de cada 10 cenários. Chance de passar do teto da meta: 35%. Para o seu orçamento: mantenha os tetos atuais e acompanhe o mercado.'),
    'In the central scenario, 12-month IPCA ends at 4.3%, between 3.9% and 4.8% in 8 in 10 scenarios. Chance of exceeding the target ceiling: 35%. For your budget: keep your current caps and watch groceries.',
  );
  assert.equal(translate('variação nos últimos 21 pregões'), 'change over the last 21 trading sessions');
});
