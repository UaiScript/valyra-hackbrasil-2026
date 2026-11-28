/*
 * Estatística descritiva do radar Alpha, derivada no navegador sobre os pontos que a API já
 * devolveu com o corte as_of aplicado (ADR-0012). Taxas não são dinheiro: usam number e
 * aparecem arredondadas e rotuladas como cálculo da Valyra; o valor oficial é o texto da fonte.
 */
import type { IndicatorOut } from '../lib/api/schema';

export function windowStats(values: string[]) {
  const n = values.map(Number);
  if (!n.length) return null;
  const first = n[0];
  const last = n[n.length - 1];
  const mean = n.reduce((a, b) => a + b, 0) / n.length;
  const sd = n.length > 1 ? Math.sqrt(n.reduce((a, b) => a + (b - mean) ** 2, 0) / (n.length - 1)) : 0;
  return { first, last, change: last - first, changePct: first !== 0 ? ((last - first) * 100) / Math.abs(first) : null, mean, sd, min: Math.min(...n), max: Math.max(...n), count: n.length };
}

/** IPCA acumulado dos últimos 12 meses, composto: Π(1 + mês/100) − 1. Null sem 12 meses. */
export function ipca12(ipca?: Pick<IndicatorOut, 'periodicity' | 'history'>): number | null {
  if (!ipca || ipca.periodicity !== 'monthly' || ipca.history.length < 12) return null;
  const acc = ipca.history.slice(-12).reduce((a, h) => a * (1 + Number(h.value) / 100), 1);
  return (acc - 1) * 100;
}

/** Juro real ex-post pela equação de Fisher: (1 + Selic) ÷ (1 + IPCA 12m) − 1, em % ao ano. */
export function realRate(selic: number, inflation12: number): number {
  return ((1 + selic / 100) / (1 + inflation12 / 100) - 1) * 100;
}

