/*
 * Estatística descritiva das telas Finance: só agrega o que a API já devolveu. Dinheiro
 * continua em centavos inteiros (ADR-0009): somas e diferenças são inteiras e toda média ou
 * projeção é arredondada para o centavo antes de ir para a tela. Percentuais são inteiros,
 * só para leitura; o status oficial de orçamento, recorrência e atípico vem da API.
 */
import type { TransactionOut } from '../lib/api/schema';

/** Dias de um mês AAAA-MM, sem Date: fevereiro segue a regra do calendário gregoriano. */
export function daysInMonth(month: string): number {
  const [y, m] = month.split('-').map(Number);
  if (m === 2) return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 29 : 28;
  return [4, 6, 9, 11].includes(m) ? 30 : 31;
}

/** Primeiro e último dia do mês, prontos para os filtros date_from/date_to da API. */
export function monthRange(month: string): { from: string; to: string } {
  return { from: `${month}-01`, to: `${month}-${String(daysInMonth(month)).padStart(2, '0')}` };
}

/**
 * Dias do mês já vividos até `today`: o mês corrente conta até hoje; um mês passado, inteiro.
 * Serve de denominador para "gasto médio por dia" e para o ritmo do orçamento.
 */
export function elapsedDays(month: string, today: string): number {
  if (today.slice(0, 7) > month) return daysInMonth(month);
  if (today.slice(0, 7) < month) return 0;
  return Number(today.slice(8, 10));
}

/** Variação percentual inteira de `prev` para `curr`; null quando não há base de comparação. */
export function pctChange(curr: number, prev: number): number | null {
  if (prev === 0) return null;
  return Math.round(((curr - prev) * 100) / Math.abs(prev));
}

/** Participação inteira (0–100) de `part` em `total`, em módulo. */
export function share(part: number, total: number): number {
  return total === 0 ? 0 : Math.round((Math.abs(part) * 100) / Math.abs(total));
}

export const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

/** Média arredondada para o centavo. */
export function meanCents(values: number[]): number {
  return values.length ? Math.round(sum(values) / values.length) : 0;
}

/** Mediana arredondada para o centavo (com quantidade par, média dos dois do meio). */
export function medianCents(values: number[]): number {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : Math.round((s[mid - 1] + s[mid]) / 2);
}

/** Desvio padrão amostral arredondado para o centavo; mede o quanto os valores se espalham. */
export function stdevCents(values: number[]): number {
  if (values.length < 2) return 0;
  const m = sum(values) / values.length;
  const v = values.reduce((acc, x) => acc + (x - m) ** 2, 0) / (values.length - 1);
  return Math.round(Math.sqrt(v));
}

/**
 * Projeção linear de fechamento do mês: o gasto até hoje dividido pelos dias vividos,
 * vezes os dias do mês. É uma regra de três simples, não um modelo: ignora contas que
 * ainda vão cair em data fixa. Devolve centavos inteiros.
 */
export function linearMonthEnd(spentCents: number, elapsed: number, totalDays: number): number {
  if (elapsed <= 0) return spentCents;
  return Math.round((spentCents * totalDays) / elapsed);
}

/**
 * Fechamento do mês no ritmo atual sem extrapolar contas fixas: as saídas recorrentes (aluguel,
 * mensalidade) entram pelo valor já pago e só o gasto variável segue a regra de três.
 */
export function paceMonthEnd(items: TransactionOut[], elapsed: number, totalDays: number): number {
  const { fixed, variable } = fixedVsVariable(items);
  return fixed + linearMonthEnd(variable, elapsed, totalDays);
}

/**
 * Índice Herfindahl-Hirschman (0 a 10.000) das participações: perto de 10.000, o gasto está
 * concentrado em poucas categorias; abaixo de 1.500, bem distribuído (faixas usuais do índice).
 */
export function hhi(parts: number[]): number {
  const total = sum(parts.map(Math.abs));
  if (total === 0) return 0;
  return Math.round(parts.reduce((acc, p) => acc + ((Math.abs(p) * 100) / total) ** 2, 0));
}

export function hhiLabel(index: number): string {
  if (index >= 2500) return 'concentrado';
  if (index >= 1500) return 'moderado';
  return 'distribuído';
}

/** Saídas do conjunto em valor positivo (centavos), na ordem recebida. */
export const outflows = (items: TransactionOut[]) => items.filter((t) => t.amount_cents < 0).map((t) => -t.amount_cents);

/**
 * Gasto acumulado dia a dia (1..dias do mês) a partir das saídas: a curva que compara o
 * ritmo de um mês com o do mês anterior. `upTo` corta a curva no último dia vivido.
 */
export function cumulativeByDay(items: TransactionOut[], month: string, upTo?: number): number[] {
  const days = daysInMonth(month);
  const perDay = new Array<number>(days).fill(0);
  for (const t of items) {
    if (t.amount_cents >= 0 || !t.date.startsWith(month)) continue;
    perDay[Number(t.date.slice(8, 10)) - 1] += -t.amount_cents;
  }
  const out: number[] = [];
  let acc = 0;
  for (let d = 0; d < (upTo ?? days); d += 1) { acc += perDay[d]; out.push(acc); }
  return out;
}

/** Descrição normalizada para agrupar o mesmo estabelecimento ("UBER *TRIP 123" ≈ "Uber trip"). */
export function merchantKey(description: string): string {
  return description
    .toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[*#]/g, ' ')
    .replace(/\d+/g, '')
    .replace(/[^a-z ]+/g, ' ')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .join(' ');
}

export type MerchantGroup = { key: string; label: string; count: number; total: number };

/** Onde o dinheiro mais saiu, agrupado por estabelecimento; total em centavos positivos. */
export function topMerchants(items: TransactionOut[], limit = 5): MerchantGroup[] {
  const groups = new Map<string, MerchantGroup>();
  for (const t of items) {
    if (t.amount_cents >= 0) continue;
    const key = merchantKey(t.description) || t.description;
    const g = groups.get(key) ?? { key, label: t.description, count: 0, total: 0 };
    g.count += 1;
    g.total += -t.amount_cents;
    groups.set(key, g);
  }
  return [...groups.values()].sort((a, b) => b.total - a.total).slice(0, limit);
}

/** Separa saídas fixas (recorrentes, detectadas pela API) de variáveis, em centavos positivos. */
export function fixedVsVariable(items: TransactionOut[]): { fixed: number; variable: number } {
  let fixed = 0;
  let variable = 0;
  for (const t of items) {
    if (t.amount_cents >= 0) continue;
    if (t.is_recurring) fixed += -t.amount_cents; else variable += -t.amount_cents;
  }
  return { fixed, variable };
}
