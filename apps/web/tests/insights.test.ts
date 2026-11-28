import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  cumulativeByDay, daysInMonth, elapsedDays, fixedVsVariable, hhi, linearMonthEnd, medianCents, merchantKey, monthRange, paceMonthEnd, pctChange, stdevCents,
  topMerchants,
} from '../src/app/insights.ts';

const tx = (date: string, amount_cents: number, description = 'Mercado', is_recurring = false) => ({
  id: `${date}-${amount_cents}-${description}`, date, amount_cents, description, is_recurring,
  anomaly_score: null, is_anomaly: false, category: { id: 'c', slug: 'c', name: 'C' },
  category_source: 'rule' as const, category_confidence: null, predicted_category_id: 'c',
});

test('dias e intervalo do mês sem Date, incluindo bissexto', () => {
  assert.equal(daysInMonth('2026-02'), 28);
  assert.equal(daysInMonth('2028-02'), 29);
  assert.equal(daysInMonth('2100-02'), 28);
  assert.equal(daysInMonth('2026-11'), 30);
  assert.deepEqual(monthRange('2026-12'), { from: '2026-12-01', to: '2026-12-31' });
});

test('dias vividos: mês corrente até hoje, passado inteiro, futuro zero', () => {
  assert.equal(elapsedDays('2026-11', '2026-11-26'), 26);
  assert.equal(elapsedDays('2026-10', '2026-11-26'), 31);
  assert.equal(elapsedDays('2026-12', '2026-11-26'), 0);
});

test('variação percentual inteira e sem base quando o anterior é zero', () => {
  assert.equal(pctChange(120, 100), 20);
  assert.equal(pctChange(-150, -100), -50);
  assert.equal(pctChange(10, 0), null);
});

test('mediana, desvio e projeção linear ficam em centavos inteiros', () => {
  assert.equal(medianCents([300, 100, 200]), 200);
  assert.equal(medianCents([100, 201]), 151);
  assert.ok(Number.isInteger(stdevCents([100, 250, 999])));
  assert.equal(linearMonthEnd(10_000, 10, 30), 30_000);
  assert.equal(linearMonthEnd(10_001, 7, 30), 42_861);
});

test('HHI vai de distribuído (baixo) a concentrado (10.000)', () => {
  assert.equal(hhi([-500]), 10_000);
  assert.equal(hhi([-100, -100, -100, -100]), 2_500);
  assert.equal(hhi([]), 0);
});

test('acumulado diário só soma saídas do mês e corta no dia pedido', () => {
  const items = [tx('2026-11-01', -1000), tx('2026-11-03', -500), tx('2026-11-03', 9000), tx('2026-10-31', -700)];
  assert.deepEqual(cumulativeByDay(items, '2026-11', 4), [1000, 1000, 1500, 1500]);
});

test('estabelecimentos agrupam variações da mesma descrição', () => {
  assert.equal(merchantKey('UBER *TRIP 8812'), merchantKey('Uber trip 2231'));
  const groups = topMerchants([tx('2026-11-01', -1000, 'UBER *TRIP 1'), tx('2026-11-02', -500, 'Uber *TRIP 2'), tx('2026-11-02', -300, 'Padaria')]);
  assert.equal(groups[0].count, 2);
  assert.equal(groups[0].total, 1500);
});

test('fixas x variáveis usam o selo de recorrência da API', () => {
  assert.deepEqual(fixedVsVariable([tx('2026-11-01', -1000, 'Aluguel', true), tx('2026-11-02', -300), tx('2026-11-03', 5000)]), { fixed: 1000, variable: 300 });
});

test('fechamento no ritmo atual não multiplica contas fixas', () => {
  const items = [tx('2026-11-05', -115000, 'Aluguel', true), tx('2026-11-10', -10000)];
  // 10 dias vividos de 30: fixo fica 1.150,00 e o variável de 100,00 vira 300,00.
  assert.equal(paceMonthEnd(items, 10, 30), 145000);
});
