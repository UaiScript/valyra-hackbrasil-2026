// Dinheiro chega da API em centavos inteiros (ADR-0009). Formatação e leitura usam
// só aritmética de strings/BigInt: nunca dividimos por 100 em ponto flutuante.
//
// O idioma (seletor PT/EN, i18n.tsx) muda só a escrita: a moeda continua BRL e o valor é o
// mesmo. Em inglês, R$ 1.234,56 vira R$ 1,234.56 e 09/11/2026 vira 11/09/2026.
// O estado fica aqui, sem import, para os testes rodarem direto no Node.

type FormatLanguage = 'pt' | 'en';
let lang: FormatLanguage = 'pt';

/** Chamado pelo provedor de idioma; nunca muda valores, só separadores e nomes de mês. */
export function setFormatLanguage(next: FormatLanguage) {
  lang = next;
}

function separators(): { thousands: string; decimal: string } {
  return lang === 'en' ? { thousands: ',', decimal: '.' } : { thousands: '.', decimal: ',' };
}

/** Formata centavos como BRL, ex.: -12990 → "-R$ 129,90" (em inglês, "-R$ 129.90"). */
export function formatCents(cents: number): string {
  if (!Number.isSafeInteger(cents)) throw new RangeError('Valor em centavos fora da faixa segura');
  const { thousands, decimal } = separators();
  const negative = cents < 0;
  const digits = String(negative ? -cents : cents).padStart(3, '0');
  const reais = digits.slice(0, -2).replace(/\B(?=(\d{3})+(?!\d))/g, thousands);
  return `${negative ? '-' : ''}R$ ${reais}${decimal}${digits.slice(-2)}`;
}

/**
 * Lê um valor digitado em reais ("1.234,56", "1234,5", "-89,90", "1500") e devolve
 * centavos inteiros, ou null se o texto não for um valor válido.
 */
export function parseReaisToCents(text: string): number | null {
  let clean = text.trim().replace(/^R\$\s*/i, '');
  // Em inglês o formulário mostra "1,234.56": trocamos os separadores e seguimos a regra única.
  if (lang === 'en') clean = clean.replace(/[.,]/g, (c) => (c === '.' ? ',' : '.'));
  const match = /^(-)?(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?$/.exec(clean);
  if (!match) return null;
  const [, sign, intPart, frac = ''] = match;
  const cents = BigInt(intPart.replace(/\./g, '')) * 100n + BigInt(frac.padEnd(2, '0') || '0');
  const value = sign ? -cents : cents;
  // BIGINT do banco vai além do inteiro seguro do JS; recusamos para não perder precisão.
  if (value > BigInt(Number.MAX_SAFE_INTEGER) || value < BigInt(Number.MIN_SAFE_INTEGER)) return null;
  return Number(value);
}

/** Centavos para o texto editável do formulário, ex.: 421050 → "4210,50" ("4210.50" em inglês). */
export function centsToInput(cents: number): string {
  const { thousands } = separators();
  return formatCents(cents).replace('R$ ', '').split(thousands).join('');
}

/** Data de negócio ISO (AAAA-MM-DD) para DD/MM/AAAA (MM/DD/AAAA em inglês), sem Date e fuso. */
export function formatIsoDate(iso: string): string {
  const [y, m, d] = iso.split('-');
  if (!(d && m && y)) return iso;
  return lang === 'en' ? `${m}/${d}/${y}` : `${d}/${m}/${y}`;
}

const MONTHS = {
  pt: ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'],
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
};
const MONTHS_SHORT = {
  pt: ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'],
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
};

/** Nome curto do mês (1–12) no idioma atual, ex.: 11 → "nov" / "Nov". */
export function shortMonthName(month: number): string {
  return MONTHS_SHORT[lang][month - 1] ?? String(month);
}

/** Mês AAAA-MM por extenso, ex.: "2026-10" → "outubro de 2026" / "October 2026". */
export function formatMonth(month: string): string {
  const [y, m] = month.split('-');
  const name = MONTHS[lang][Number(m) - 1];
  if (!(name && y)) return month;
  return lang === 'en' ? `${name} ${y}` : `${name} de ${y}`;
}

/** Soma `delta` meses a AAAA-MM com aritmética inteira, sem Date nem fuso. */
export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number);
  const index = y * 12 + (m - 1) + delta;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
}

/** Data ISO curta para eixos e marcadores, ex.: "2026-11-09" → "9 nov" / "Nov 9". */
export function formatShortDate(iso: string): string {
  const [, m, d] = iso.split('-');
  const name = MONTHS_SHORT[lang][Number(m) - 1];
  if (!(name && d)) return iso;
  return lang === 'en' ? `${name} ${Number(d)}` : `${Number(d)} ${name}`;
}

/**
 * Score de gasto atípico chega como texto decimal ("0.8125", NUMERIC no banco).
 * Mostramos duas casas com vírgula por manipulação de texto, sem converter para float.
 * É um indicador heurístico (ADR-0010), não uma probabilidade: não exibimos como %.
 */
export function formatScore(score: string): string {
  const [int = '0', frac = ''] = score.split('.');
  return `${int}${separators().decimal}${frac.padEnd(2, '0').slice(0, 2)}`;
}

/**
 * Decimal Alpha chega como texto ("0.055131", "-1.2345"). Trocamos o ponto por vírgula
 * sem converter para float, para nunca exibir um valor diferente do que a fonte publicou.
 */
export function formatDecimal(value: string): string {
  const { thousands, decimal } = separators();
  const negative = value.startsWith('-');
  const [int = '0', frac = ''] = (negative ? value.slice(1) : value).split('.');
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, thousands);
  return `${negative ? '-' : ''}${grouped}${frac ? `${decimal}${frac}` : ''}`;
}

/** Locale do Intl no idioma atual (pt-BR ou en-US). */
export function intlLocale(): string {
  return lang === 'en' ? 'en-US' : 'pt-BR';
}

/**
 * Texto decimal da API arredondado a `places` casas (meio para cima) e mostrado no idioma do seletor,
 * sem passar por float: "4.349" com 1 casa vira "4,3" (ou "4.3" em inglês); "-0.04" vira "0,0".
 */
export function roundDecimal(value: string, places: number): string {
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(value);
  if (!match) return value;
  const [, sign, int, frac = ''] = match;
  const scaled = BigInt(int + (frac + '0'.repeat(places + 1)).slice(0, places + 1));
  const rounded = scaled / 10n + (scaled % 10n >= 5n ? 1n : 0n);
  const digits = rounded.toString().padStart(places + 1, '0');
  const whole = digits.slice(0, digits.length - places);
  const dec = places ? `.${digits.slice(digits.length - places)}` : '';
  return formatDecimal(`${sign && rounded !== 0n ? '-' : ''}${whole}${dec}`);
}

/** Instante UTC da API no horário de Brasília, ex.: "27/11/2026, 14:07" / "11/27/2026, 02:07 PM". */
export function formatInstant(iso: string): string {
  return new Intl.DateTimeFormat(intlLocale(), {
    timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
  }).format(new Date(iso));
}

/** Compara dois decimais em texto ("15", "-1.2345") alinhando as casas, sem converter para float. */
export function compareDecimal(a: string, b: string): number {
  const split = (v: string) => {
    const neg = v.startsWith('-');
    const [int = '0', frac = ''] = (neg ? v.slice(1) : v).split('.');
    return { neg, int: int.replace(/^0+(?=\d)/, ''), frac };
  };
  const x = split(a);
  const y = split(b);
  const width = Math.max(x.frac.length, y.frac.length);
  const mag = (p: { int: string; frac: string }) => `${p.int}${p.frac.padEnd(width, '0')}`;
  const mx = mag(x).replace(/^0+(?=\d)/, '');
  const my = mag(y).replace(/^0+(?=\d)/, '');
  const absCmp = mx.length !== my.length ? Math.sign(mx.length - my.length) : (mx === my ? 0 : mx > my ? 1 : -1);
  const zero = (m: string) => /^0+$/.test(m);
  const sx = zero(mx) ? 0 : x.neg ? -1 : 1;
  const sy = zero(my) ? 0 : y.neg ? -1 : 1;
  if (sx !== sy) return Math.sign(sx - sy);
  return sx >= 0 ? absCmp : -absCmp;
}
