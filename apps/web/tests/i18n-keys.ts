// Coleta as frases embrulhadas em t()/tr()/translate()/plural() do app, para o teste de
// cobertura do inglês. Só literais entre aspas simples entram; textos que chegam de dados
// (perfis, API) são conferidos pelos testes que os listam.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return /\.(tsx?|ts)$/.test(name) && !name.startsWith('i18n') ? [path] : [];
  });
}

/** Argumentos de nível superior da chamada que começa em `open` (índice do parêntese). */
function callArgs(src: string, open: number): string[] {
  const args: string[] = [];
  let depth = 0;
  let quote: string | null = null;
  let start = open + 1;
  for (let i = open; i < src.length; i++) {
    const c = src[i];
    if (quote) {
      if (c === '\\') i++;
      else if (c === quote) quote = null;
      continue;
    }
    if (c === "'" || c === '"' || c === '`') quote = c;
    else if (c === '(' || c === '{' || c === '[') depth++;
    else if (c === ')' || c === '}' || c === ']') {
      depth--;
      if (depth === 0) { args.push(src.slice(start, i)); return args; }
    } else if (c === ',' && depth === 1) { args.push(src.slice(start, i)); start = i + 1; }
  }
  return args;
}

// Literais de comparação (x === 'up' ? …) são condição, não frase: ficam de fora.
const literals = (code: string) => [...code.matchAll(/'((?:[^'\\]|\\.)*)'/g)]
  .filter((m) => !/[=!]==\s*$/.test(code.slice(0, m.index)) && !/^\s*\?/.test(code.slice(m.index! + m[0].length)))
  .map((m) => m[1].replace(/\\'/g, "'"));

export function wrappedKeys(root: string): Map<string, string> {
  const keys = new Map<string, string>();
  for (const path of files(root)) {
    const src = readFileSync(path, 'utf8');
    for (const m of src.matchAll(/(?<![\w.])(t|tr|translate|plural)\(/g)) {
      const args = callArgs(src, m.index! + m[0].length - 1);
      const texts = m[1] === 'plural' ? [args[1] ?? '', args[2] ?? ''] : [args[0] ?? ''];
      // Só o texto da frase: em t(cond ? 'a' : 'b') entram as duas; variáveis ficam de fora.
      for (const text of texts) for (const key of literals(text.split(/,\s*\{/)[0])) keys.set(key, path);
    }
  }
  return keys;
}
