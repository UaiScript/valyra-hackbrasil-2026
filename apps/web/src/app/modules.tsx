import type { FC } from 'react';
import { BrainCircuit, ChartNoAxesCombined, Compass } from 'lucide-react';
import { pt } from '../content/pt';
import { en } from '../content/en';
import { currentLang } from './i18n';
import type { ModuleId } from './profiles';

/*
 * Os três módulos da Valyra com nome e subtítulo lidos da própria landing (content/pt.ts e
 * content/en.ts, no idioma do seletor): o app nunca diverge do que a página pública promete.
 */
export type { ModuleId };

// Busca pelo número do módulo na landing, não pela posição: reordenar a landing não troca nomes.
function byNumber(n: string) {
  const content = currentLang() === 'en' ? en : pt;
  const item = content.capabilities.items.find((i) => i.number === n);
  if (!item) throw new Error(`Módulo ${n} ausente em content/${currentLang()}.ts`);
  return item;
}

// Getters: nome e subtítulo são lidos na renderização, já no idioma escolhido.
function moduleInfo(n: string, Icon: typeof Compass) {
  return {
    get title() { return byNumber(n).title; },
    get subtitle() { return byNumber(n).subtitle; },
    Icon,
  };
}

export const MODULES: Record<ModuleId, { title: string; subtitle: string; Icon: typeof Compass }> = {
  finance: moduleInfo('01', ChartNoAxesCombined),
  alpha: moduleInfo('02', Compass),
  ai: moduleInfo('03', BrainCircuit),
};

/** Selo do módulo: ícone, nome em destaque e subtítulo. */
export const ModuleBadge: FC<{ id: ModuleId; compact?: boolean }> = ({ id, compact }) => {
  const { title, subtitle, Icon } = MODULES[id];
  return (
    <span className={`cx-module cx-module--${id}${compact ? ' cx-module--compact' : ''}`}>
      <span className="cx-module__icon" aria-hidden="true"><Icon size={compact ? 13 : 15} /></span>
      <b>{title}</b>
      {!compact && <small>{subtitle}</small>}
    </span>
  );
};
