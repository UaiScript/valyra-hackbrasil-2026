import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ipca12, realRate, windowStats } from '../src/app/alphaStats.ts';
import { share } from '../src/app/insights.ts';

const monthly = (values: string[]) => ({
  periodicity: 'monthly' as const,
  history: values.map((value, i) => ({ observation_date: `2026-${String(i + 1).padStart(2, '0')}-01`, value })),
});

test('IPCA de 12 meses é composto e só existe com 12 meses mensais', () => {
  const acc = ipca12(monthly(Array(12).fill('1')));
  // 1,01^12 − 1 = 12,68%, acima da soma simples de 12%.
  assert.ok(acc !== null && Math.abs(acc - 12.6825) < 0.001);
  assert.equal(ipca12(monthly(Array(11).fill('1'))), null);
  assert.equal(ipca12({ ...monthly(Array(12).fill('1')), periodicity: 'daily' }), null);
  assert.equal(ipca12(undefined), null);
});

test('juro real ex-post pela equação de Fisher', () => {
  // (1,15 ÷ 1,05) − 1 = 9,52%, menor que a diferença simples de 10 pontos.
  assert.ok(Math.abs(realRate(15, 5) - 9.5238) < 0.001);
  assert.ok(realRate(4, 5) < 0);
});

test('estatística da janela: variação, média, desvio e base zero', () => {
  const w = windowStats(['15.25', '15', '14.75']);
  assert.ok(w);
  assert.equal(w.count, 3);
  assert.ok(Math.abs(w.change + 0.5) < 1e-9);
  assert.ok(Math.abs(w.mean - 15) < 1e-9);
  assert.ok(Math.abs(w.sd - 0.25) < 1e-9);
  assert.equal(windowStats(['0', '2'])?.changePct, null);
  assert.equal(windowStats([]), null);
  assert.equal(windowStats(['5'])?.sd, 0);
});

test('participação inteira em módulo e zero sem total', () => {
  assert.equal(share(-250, -1000), 25);
  assert.equal(share(1, 3), 33);
  assert.equal(share(10, 0), 0);
});
