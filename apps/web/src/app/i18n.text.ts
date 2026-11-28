/*
 * Tradução de textos que chegam prontos da API, separada do React para ser testada no Node
 * (tests/i18n.test.ts). Não importa nada: dicionário e padrões entram como parâmetro.
 */
export type Dictionary = Record<string, string>;
export type Patterns = [RegExp, string][];

const PT_MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const EN_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/**
 * Reescreve, no padrão americano, números e datas que já chegam escritos em português dentro
 * de um texto da API: "15,00" → "15.00", "1.234,5" → "1,234.5", "09/11/2026" → "11/09/2026",
 * "outubro de 2026" → "October 2026". Só troca separadores e nomes; o valor é o mesmo.
 */
export function localizeFragment(text: string): string {
  return text
    .replace(/\b(\d{2})\/(\d{2})\/(\d{4})\b/g, '$2/$1/$3')
    .replace(new RegExp(`\\b(${PT_MONTHS.join('|')}) de (\\d{4})\\b`, 'g'), (_, m: string, y: string) => `${EN_MONTHS[PT_MONTHS.indexOf(m)]} ${y}`)
    .replace(/\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+,\d+/g, (n) => n.replace(/[.,]/g, (c) => (c === '.' ? ',' : '.')));
}

/**
 * Textos que a API monta com valores dentro (sinais do radar, títulos por região). Cada
 * padrão do dicionário reconhece a frase em português; os trechos capturados passam de
 * novo pelo dicionário e por localizeFragment, então "soja e milho" e "15,00 % ao ano"
 * também saem em inglês.
 */
export function fromPattern(pt: string, dict: Dictionary, patterns: Patterns): string | undefined {
  for (const [pattern, en] of patterns) {
    const match = pattern.exec(pt);
    if (!match) continue;
    return en.replace(/\$(\d)/g, (_: string, i: string) => {
      const part = match[Number(i)] ?? '';
      return localizeFragment(dict[part] ?? lowerFirst(dict[upperFirst(part)]) ?? fromPattern(part, dict, patterns) ?? translateUnits(part, dict));
    });
  }
  return undefined;
}

// Trechos em minúscula no meio da frase ("manchete sobre juros e selic") usam a mesma chave.
const upperFirst = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const lowerFirst = (s: string | undefined) => (s === undefined ? undefined : s.charAt(0).toLowerCase() + s.slice(1));

/** "15,00 % ao ano" → "15.00 % per year": valor com a unidade traduzida pelo dicionário. */
function translateUnits(part: string, dict: Dictionary): string {
  const m = /^(-?[\d.,]+) (.+)$/.exec(part);
  if (m && dict[m[2]]) return `${m[1]} ${dict[m[2]]}`;
  return part;
}

