/*
 * Idioma do app (PT/EN). Português é o padrão e a fonte: cada texto da interface continua
 * escrito em português no próprio componente, embrulhado em t('…'), e o inglês vem do
 * dicionário i18n.en.ts, chaveado pelo texto em português. Assim quem cria uma tela nova só
 * embrulha a frase; sem tradução cadastrada, a frase aparece em português, nunca vazia.
 *
 * A escolha é a mesma da landing (chave valyra_lang): quem trocou o idioma lá entra no app
 * no mesmo idioma. Dinheiro continua em BRL; só a escrita de números e datas segue o idioma.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { setFormatLanguage } from './money';
import { EN, EN_PATTERNS } from './i18n.en';
import { fromPattern } from './i18n.text';

export type Lang = 'pt' | 'en';
export const LANGS: readonly Lang[] = ['pt', 'en'];
const STORAGE_KEY = 'valyra_lang';
const LANG_EVENT = 'valyra:lang';

function readStoredLang(): Lang {
  try { return window.localStorage.getItem(STORAGE_KEY) === 'en' ? 'en' : 'pt'; } catch { return 'pt'; }
}

// Estado do módulo para quem formata fora do React (cliente HTTP, funções de dados);
// o provedor mantém este valor e o do contexto sempre iguais.
let current: Lang = typeof window === 'undefined' ? 'pt' : readStoredLang();
setFormatLanguage(current);

export function currentLang(): Lang {
  return current;
}

export { localizeFragment } from './i18n.text';

export type Vars = Record<string, string | number>;

/**
 * Traduz um texto escrito em português. Variáveis entram como {nome}, nos dois idiomas:
 * t('{n} novos', { n: 3 }) → "3 novos" / "3 new".
 */
export function t(pt: string, vars?: Vars): string {
  const text = current === 'en' ? EN[pt] ?? fromPattern(pt, EN, EN_PATTERNS) ?? pt : pt;
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (whole, key: string) => (key in vars ? String(vars[key]) : whole));
}

/** Escolhe entre duas formas conforme a contagem, ex.: plural(n, '{n} alerta', '{n} alertas'). */
export function plural(n: number, one: string, many: string, vars?: Vars): string {
  return t(n === 1 ? one : many, { n, ...vars });
}

/** Locale BCP 47 para Intl e para o atributo lang do documento. */
export function locale(lang: Lang = current): string {
  return lang === 'en' ? 'en-US' : 'pt-BR';
}

type I18nState = { lang: Lang; setLang: (lang: Lang) => void; t: typeof t; plural: typeof plural };
const I18nContext = createContext<I18nState | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(current);

  const setLang = useCallback((next: Lang) => {
    current = next;
    setFormatLanguage(next);
    try { window.localStorage.setItem(STORAGE_KEY, next); } catch { /* vale só nesta visita */ }
    setLangState(next);
    window.dispatchEvent(new CustomEvent(LANG_EVENT, { detail: next }));
  }, []);

  useEffect(() => {
    document.documentElement.lang = locale(lang);
  }, [lang]);

  // Outra aba trocou o idioma: segue junto, como a preferência guardada.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== STORAGE_KEY) return;
      const next: Lang = e.newValue === 'en' ? 'en' : 'pt';
      if (next !== current) setLang(next);
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [setLang]);

  // t/plural leem o estado do módulo; o objeto muda com o idioma para re-renderizar a árvore.
  const value = useMemo<I18nState>(() => ({ lang, setLang, t, plural }), [lang, setLang]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nState {
  const value = useContext(I18nContext);
  if (!value) throw new Error('useI18n precisa de <I18nProvider>');
  return value;
}
