// @vitest-environment node
/**
 * F8.05 — as folhas do player: (1) 0 cor fixa fora das variáveis do `:root` nas folhas da F8.05 (`style.css`,
 * `quickmenu.css`); (2) o `:root` declara cada variável de `theme/vars.ts` com o valor padrão da tabela (a aparência
 * de sempre); (3) toda `var(--vnbobo-…)` usada nas folhas existe; (4) toda cor fixa que sobrou em folha de OUTRA
 * tarefa tem a regra `.nvp-themed` que a troca pela variável (o contorno até o dono trocar — pedido no CONTRACT).
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { THEME_VARS } from '../src/theme/vars.ts';

const SRC = resolve(import.meta.dirname, '..', 'src');
const COLOR_RE =
  /#[0-9a-fA-F]{3,8}\b|\b(?:rgb|rgba|hsl|hsla|hwb|lab|lch|oklab|oklch)\(|(?<![-\w])(?:white|black)(?![-\w])/g;
const OWN = ['style.css', 'quickmenu.css'];

const read = (f: string): string => readFileSync(join(SRC, f), 'utf8');
const stripComments = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));

function cssFiles(dir = SRC): string[] {
  const out: string[] = [];
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) out.push(...cssFiles(p));
    else if (n.endsWith('.css')) out.push(relative(SRC, p).replace(/\\/g, '/'));
  }
  return out.sort();
}

/** O bloco `:root { … }` (o 1º) e o resto da folha. */
function splitRoot(css: string): { root: string; rest: string } {
  const start = css.indexOf(':root {');
  const end = css.indexOf('\n}', start);
  return { root: css.slice(start, end + 2), rest: css.slice(0, start) + css.slice(end + 2) };
}

/** Linhas com cor fixa (sem comentários): `arquivo:linha: texto`. */
function fixedColors(file: string, css: string): string[] {
  return stripComments(css)
    .split('\n')
    .map((l, i) => ({ l, i }))
    .filter(({ l }) => (l.match(COLOR_RE) ?? []).length > 0)
    .map(({ l, i }) => `${file}:${i + 1}: ${l.trim()}`);
}

describe('F8.05 — variáveis do tema nas folhas do player', () => {
  it('style.css e quickmenu.css: 0 cor fixa fora das declarações de variável do :root', () => {
    const { rest } = splitRoot(read('style.css'));
    // as 2 únicas: valores que testes de OUTRO dono (`player.test.ts`, `w7.test.ts`) ainda pedem literais — Pedido 5
    // do CONTRACT (F8.05); com tema, a regra `.nvp-themed` do fim troca cada uma pela variável
    const pinned = fixedColors('style.css', rest).map((l) => l.replace(/^style\.css:\d+: /, ''));
    expect(pinned).toEqual(['background: rgba(0, 0, 0, 0.94);', 'background: rgba(0, 0, 0, 0.5);']);
    const style = stripComments(read('style.css'));
    expect(style).toMatch(
      /\.nvp-themed\.nvp-root\.nvp-paused \.nvp-slots-screen,[^{]*\{\s*background: var\(--vnbobo-screen-paused\)/,
    );
    expect(style).toMatch(
      /\.nvp-themed\.nvp-root \.nv-slide\.nv-overlay::before \{\s*background: var\(--vnbobo-veil\)/,
    );
    expect(fixedColors('quickmenu.css', read('quickmenu.css'))).toEqual([]);
  });

  it('o :root declara cada variável da tabela com o valor padrão (a aparência de sempre), na mesma ordem', () => {
    const { root } = splitRoot(read('style.css'));
    const decl = [...stripComments(root).matchAll(/^\s*(--vnbobo-[a-z0-9-]+):\s*([^;]+);/gm)].map((m) => [
      m[1],
      m[2]?.trim(),
    ]);
    const table = THEME_VARS.map((v) => [v.name, v.fallback]);
    expect(decl).toEqual([['--vnbobo-letterbox', '#000'], ...table, ['--vnbobo-touch-min', '44px']]);
    // nomes únicos
    expect(new Set(THEME_VARS.map((v) => v.name)).size).toBe(THEME_VARS.length);
  });

  it('toda var(--vnbobo-…) usada nas folhas do player existe no :root', () => {
    const declared = new Set(['--vnbobo-letterbox', '--vnbobo-touch-min', ...THEME_VARS.map((v) => v.name)]);
    const used = new Set<string>();
    for (const f of cssFiles())
      for (const m of read(f).matchAll(/var\((--vnbobo-[a-z0-9-]+)/g)) used.add(m[1] as string);
    expect([...used].filter((u) => !declared.has(u))).toEqual([]);
    // e cada variável da tabela é usada (nenhuma morta) em alguma folha do player (plantão 2a: o `--vnbobo-danger` é
    // usado só em `saves/saves.css` depois que a F8.06 trocou a cor fixa pela variável)
    const style = cssFiles()
      .map((f) => read(f))
      .join('\n');
    expect(THEME_VARS.filter((v) => !style.includes(`var(${v.name})`)).map((v) => v.name)).toEqual([]);
  });

  it('cor fixa em folha de outra tarefa: cada uma tem a regra .nvp-themed que a troca (contorno registrado)', () => {
    const style = stripComments(read('style.css'));
    const others = cssFiles().filter((f) => !OWN.includes(f));
    const left: { file: string; selector: string; prop: string }[] = [];
    for (const f of others) {
      const css = stripComments(read(f));
      for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        const selector = (m[1] as string).trim();
        for (const d of (m[2] as string).split(';')) {
          if (!(d.match(COLOR_RE) ?? []).length) continue;
          left.push({ file: f, selector, prop: (d.split(':')[0] as string).trim() });
        }
      }
    }
    // o que sobra hoje (o pedido aos donos); quando um dono trocar pela variável, a linha sai daqui
    expect(left.map((l) => `${l.file} ${l.selector} ${l.prop}`)).toEqual([]);
    for (const l of left) {
      const re = new RegExp(`\\.nvp-themed ${l.selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{[^}]*${l.prop}`);
      expect(style, `${l.file} ${l.selector}`).toMatch(re);
    }
  });
});
