import type { FC } from 'react';
import { Languages } from 'lucide-react';
import { LANGS, useI18n } from './i18n';
import type { Lang } from './i18n';
import './lang.css';

/*
 * Seletor PT/EN do cabeçalho. Fica sempre visível (banca brasileira e americana): troca a
 * interface, as respostas da Valyra AI e a escrita de números e datas. A moeda segue em BRL.
 * O rótulo do grupo é bilíngue para quem não lê o idioma atual achar o seletor.
 */
const NAMES: Record<Lang, { short: string; full: string; locale: string }> = {
  pt: { short: 'PT', full: 'Português (Brasil)', locale: 'pt-BR' },
  en: { short: 'EN', full: 'English', locale: 'en' },
};

export const LanguageSwitch: FC = () => {
  const { lang, setLang } = useI18n();
  return (
    <div className="cx-lang" role="group" aria-label="Idioma · Language" data-lang={lang}>
      <Languages size={15} className="cx-lang__icon" aria-hidden="true" />
      <span className="cx-lang__track">
        <span className="cx-lang__thumb" aria-hidden="true" />
        {LANGS.map((l) => (
          <button
            key={l}
            type="button"
            className="cx-lang__option"
            lang={NAMES[l].locale}
            aria-pressed={lang === l}
            aria-label={NAMES[l].full}
            title={NAMES[l].full}
            onClick={() => { if (l !== lang) setLang(l); }}
          >
            {NAMES[l].short}
          </button>
        ))}
      </span>
    </div>
  );
};
