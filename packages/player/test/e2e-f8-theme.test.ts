// @vitest-environment node
/**
 * F8.05 — tema do player no Microsoft Edge (build de produção do player, Android emulado 800×360, toques reais). Jogo
 * SINTÉTICO: a fixture `vn` do formato + um 2º capítulo (cópia com IDs trocados) para a tela de Capítulos existir.
 *
 * Em cada uma das 10 telas nativas (toque para jogar, título, configurações, carregar, capítulos, menu rápido,
 * histórico, pausa, salvar, código do save) o teste tira o print SEM tema, aplica o tema de exemplo como o gancho do
 * app aplica (as variáveis de `themeCssVars` + a classe `nvp-themed` no `#app`) e confere:
 * - o print muda (o tema alcança a tela);
 * - TODA cor pintada pela interface da tela (texto, fundo, bordas, contorno) vem de uma variável do tema — nenhuma cor
 *   fixa sobrou (as cores de conteúdo do jogo, postas em `style` pelo player — a cor do falante no histórico —, ficam
 *   de fora);
 * - tirar o tema volta ao print de antes, pixel a pixel.
 * E a folha do player não cita nenhuma família da Microsoft (DECISOES #7).
 */
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { Browser, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PlayerTheme } from '@vnbobo/format';
import { EXAMPLE_THEME, onAccentColor, THEME_VARS, THEMED_CLASS, themeCssVars } from '../src/theme/index.ts';
import {
  REPO_ROOT,
  androidContext,
  buildPlayerOnce,
  launchEdge,
  tapSelector,
  waitReady,
  waitSlide,
} from './support/edge.ts';
import { serveProject, type Served } from './support/serve.ts';

const VN_DIR = resolve(REPO_ROOT, 'packages/format/fixtures/vn');
const MS_FONTS =
  /comic sans|arial|calibri|segoe|trebuchet|tahoma|verdana|georgia|times new roman|cambria|consolas|impact/i;

let browser: Browser | null = null;
let served: Served | null = null;
let playerDir = '';
let dir = '';

/** O projeto sintético: a fixture `vn` + o capítulo `outra` (a mesma seção com os IDs trocados). */
function writeProject(): string {
  const d = mkdtempSync(join(tmpdir(), 'vnbobo-f805-'));
  cpSync(VN_DIR, d, { recursive: true });
  const project = JSON.parse(readFileSync(join(d, 'project.json'), 'utf8')) as {
    chapters: { id: string; title: string }[];
  };
  const sec = readFileSync(join(d, 'chapters/cena/main.json'), 'utf8');
  mkdirSync(join(d, 'chapters/outra'), { recursive: true });
  writeFileSync(
    join(d, 'chapters/outra/main.json'),
    sec.replaceAll('"cena.', '"outra.').replace(/"chapter":\s*"cena"/g, '"chapter": "outra"'),
  );
  const ch = JSON.parse(
    JSON.stringify(project.chapters[0]).replaceAll('"cena.', '"outra.').replaceAll('chapters/cena/', 'chapters/outra/'),
  ) as { id: string; title: string };
  ch.id = 'outra';
  ch.title = 'Outra';
  project.chapters.push(ch);
  writeFileSync(join(d, 'project.json'), JSON.stringify(project));
  return d;
}

beforeAll(async () => {
  browser = await launchEdge();
  if (!browser) return;
  playerDir = await buildPlayerOnce();
  dir = writeProject();
  served = await serveProject({ projectDir: dir, playerDir });
}, 300_000);

afterAll(async () => {
  await browser?.close();
  await served?.close();
  if (dir) rmSync(dir, { recursive: true, force: true });
}, 180_000);

const VARS = themeCssVars(EXAMPLE_THEME, { onAccent: onAccentColor(EXAMPLE_THEME.colors) });

/**
 * Um tema CLARO sintético (cores inventadas, todas diferentes das do tema de exemplo): com ele, um texto que ficasse
 * com a cor padrão (branco) some sobre o fundo claro — o teste exige contraste do texto PINTADO contra o fundo efetivo.
 */
const LIGHT_THEME: PlayerTheme = {
  colors: {
    bg: '#F4EFE6',
    surface: '#FFFFFF',
    surfaceRaised: '#EDE6D8',
    text: '#1B1A17',
    textMuted: '#4A453C',
    accent: '#8A3B12',
    focus: '#0B5CAD',
    danger: '#A3121B',
  },
  radius: 6,
};
const LIGHT_VARS = themeCssVars(LIGHT_THEME, { onAccent: onAccentColor(LIGHT_THEME.colors) });
const ALL_KEYS = [...new Set([...Object.keys(VARS), ...Object.keys(LIGHT_VARS)])];

/** Liga um tema como o gancho do app (`themeCssVars` + `nvp-themed` no `#app`); `null` = tira o tema. */
async function setTheme(page: Page, vars: Record<string, string> | null): Promise<void> {
  await page.evaluate(
    ({ keys, vars, cls }) => {
      const r = document.getElementById('app') as HTMLElement;
      for (const k of keys) r.style.removeProperty(k);
      if (vars) for (const [k, v] of Object.entries(vars)) r.style.setProperty(k, v);
      r.classList.toggle(cls, vars !== null);
    },
    { keys: ALL_KEYS, vars, cls: THEMED_CLASS },
  );
  await page.waitForTimeout(60);
}

/**
 * Só as variáveis de COR (o valor padrão é uma cor): raio e fontes sondados em `color` são inválidos, a sonda cairia
 * na cor herdada e a deixaria passar como "do tema".
 */
const COLOR_VAR_NAMES = THEME_VARS.filter(
  (v) => v.themed !== null && /^(#|rgba?\(|hsla?\(|transparent$)/i.test(v.fallback.trim()),
).map((v) => v.name);

const UI_ROOTS = '.nvp-screen, .nvp-quickmenu, .nvp-quickbtn, .nvp-pausebtn, .nvp-toast, .nvp-confirm';

/** As cores pintadas pela interface da tela que NÃO vêm de uma variável de cor do tema (com o tema ligado). */
async function strayColors(page: Page): Promise<string[]> {
  return page.evaluate(
    ({ names, roots }) => {
      const app = document.getElementById('app') as HTMLElement;
      const probe = document.createElement('div');
      app.appendChild(probe);
      const allowed = new Set<string>(['rgba(0, 0, 0, 0)']);
      for (const n of names) {
        probe.style.color = `var(${n})`;
        allowed.add(getComputedStyle(probe).color);
      }
      probe.remove();
      const out = new Set<string>();
      for (const root of document.querySelectorAll(roots)) {
        for (const el of [root, ...root.querySelectorAll('*')] as HTMLElement[]) {
          if (!el.getClientRects().length || el.closest('[style*="color"]')) continue;
          // caixa de marcar e deslizante: pintura NATIVA do navegador, colorida pelo `accent-color` do tema
          if (el.matches('input[type="checkbox"], input[type="range"]')) continue;
          const cs = getComputedStyle(el);
          if (cs.visibility === 'hidden') continue;
          const check = (prop: string, value: string): void => {
            if (!allowed.has(value))
              out.add(`${el.tagName.toLowerCase()}.${[...el.classList].join('.')} ${prop} ${value}`);
          };
          if (el.textContent?.trim()) check('color', cs.color);
          check('background-color', cs.backgroundColor);
          for (const side of ['Top', 'Right', 'Bottom', 'Left'] as const)
            if (parseFloat(cs.getPropertyValue(`border-${side.toLowerCase()}-width`)) > 0)
              check(`border-${side.toLowerCase()}-color`, cs.getPropertyValue(`border-${side.toLowerCase()}-color`));
          if (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0) check('outline-color', cs.outlineColor);
        }
      }
      return [...out].sort();
    },
    { names: COLOR_VAR_NAMES, roots: UI_ROOTS },
  );
}

/**
 * Cada elemento da interface com texto PRÓPRIO (nó de texto direto): a cor pintada do texto e o contraste contra o
 * fundo efetivo (o 1º ancestral com fundo quase opaco, até o `#app`; sem fundo opaco = sobre o jogo, contraste
 * `null`). Os elementos com cor de conteúdo (`style` com cor — a cor do falante) ficam de fora.
 */
async function paintedText(page: Page): Promise<{ key: string; color: string; ratio: number | null }[]> {
  return page.evaluate((roots) => {
    const parse = (c: string): number[] | null => {
      const m = /rgba?\(([^)]+)\)/.exec(c);
      if (!m) return null;
      const p = m[1]!
        .split(/[ ,/]+/)
        .filter(Boolean)
        .map(Number);
      return [p[0]!, p[1]!, p[2]!, p[3] ?? 1];
    };
    const lum = (c: number[]): number => {
      const ch = c.slice(0, 3).map((v) => {
        const x = v / 255;
        return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * ch[0]! + 0.7152 * ch[1]! + 0.0722 * ch[2]!;
    };
    const out: { key: string; color: string; ratio: number | null }[] = [];
    for (const root of document.querySelectorAll(roots)) {
      for (const el of [root, ...root.querySelectorAll('*')] as HTMLElement[]) {
        if (!el.getClientRects().length || el.closest('[style*="color"]')) continue;
        const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent?.trim());
        if (!own) continue;
        const cs = getComputedStyle(el);
        if (cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) continue;
        let ratio: number | null = null;
        for (let a: HTMLElement | null = el; a && a.id !== 'app'; a = a.parentElement) {
          const bg = parse(getComputedStyle(a).backgroundColor);
          if (bg && bg[3]! >= 0.9) {
            const [l1, l2] = [lum(parse(cs.color)!), lum(bg)].sort((x, y) => y - x);
            ratio = Math.round(((l1! + 0.05) / (l2! + 0.05)) * 100) / 100;
            break;
          }
        }
        const label = el.textContent!.trim().slice(0, 12);
        out.push({
          key: `${el.tagName.toLowerCase()}.${[...el.classList].join('.')} "${label}"`,
          color: cs.color,
          ratio,
        });
      }
    }
    return out;
  }, UI_ROOTS);
}

describe.skipIf(!process.env['PATH'])('F8.05 — tema do player no Edge (Android emulado)', () => {
  it('11 telas nativas: o tema muda cada uma, sem cor fixa restante; sem tema = o print de antes', async (t) => {
    if (!browser || !served) return t.skip();
    const ctx = await androidContext(browser);
    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(`${served.url}?seed=e2e`);
    await waitReady(page);
    const results: {
      screen: string;
      changed: boolean;
      restored: boolean;
      stray: string[];
      sameText: string[];
      lowContrast: string[];
    }[] = [];
    const check = async (screen: string): Promise<void> => {
      // F8 (fechamento): sem aviso passageiro na tela ("Jogo salvo" some sozinho em 2,5 s — sumir entre o print de antes
      // e o de depois deixava o "confirmar" diferente de vez em quando, sob carga)
      await page.waitForSelector('.nvp-toast', { state: 'detached', timeout: 5000 }).catch(() => undefined);
      // a tela PARADA: dois prints seguidos iguais (com a máquina carregada, a pausa ainda terminava de entrar)
      let before = await page.screenshot({ animations: 'disabled', caret: 'hide' });
      for (let i = 0; i < 20; i++) {
        await page.waitForTimeout(250);
        const again = await page.screenshot({ animations: 'disabled', caret: 'hide' });
        if (again.equals(before)) break;
        before = again;
      }
      await setTheme(page, VARS);
      const themed = await page.screenshot({ animations: 'disabled', caret: 'hide' });
      const stray = await strayColors(page);
      const textA = await paintedText(page);
      await setTheme(page, LIGHT_VARS);
      stray.push(...(await strayColors(page)).map((x) => `claro: ${x}`));
      const textB = await paintedText(page);
      await setTheme(page, null);
      const after = await page.screenshot({ animations: 'disabled', caret: 'hide' });
      // a cor do texto vem do tema: dois temas de cores todas diferentes = cor diferente em CADA texto
      const sameText = textA.filter((a, i) => textB[i]?.key === a.key && textB[i]?.color === a.color).map((a) => a.key);
      // no tema claro, todo texto sobre um fundo da interface é legível (o tema mede 4,5:1; aqui >= 3:1 com folga)
      const lowContrast = textB.filter((b) => b.ratio !== null && b.ratio < 3).map((b) => `${b.key} ${b.ratio}`);
      results.push({
        screen,
        changed: !themed.equals(before),
        restored: after.equals(before),
        stray,
        sameText,
        lowContrast,
      });
    };
    await check('toque');
    await tapSelector(page, '[data-nv-action="tap-to-play"]');
    await page.waitForFunction(() => window.__vnbobo?.screen?.() === 'title');
    await check('titulo');
    await tapSelector(page, '[data-nv-action="settings"]');
    await check('configuracoes');
    await tapSelector(page, '[data-nv-action="back"]');
    await tapSelector(page, '[data-nv-action="load"]');
    await check('carregar');
    await tapSelector(page, '[data-nv-action="back"]');
    await tapSelector(page, '[data-nv-action="chapters"]');
    await check('capitulos');
    await tapSelector(page, '[data-nv-action="back"]');
    await tapSelector(page, '[data-nv-action="new-game"]');
    await waitSlide(page, 'cena.s1');
    await page.waitForTimeout(800);
    const p = (await page.evaluate(() => window.__vnbobo?.toClient?.(480, 150))) as { x: number; y: number };
    await page.touchscreen.tap(p.x, p.y);
    await page.waitForTimeout(500);
    await tapSelector(page, '[data-nv-action="quick-menu"]');
    await check('menu-rapido');
    // o item do menu por clique do DOM: o tempo de um print a mais bastava para a fala seguir e fechar o menu
    await page.evaluate(() => (document.querySelector('[data-nv-action="quick-backlog"]') as HTMLElement).click());
    await page.waitForFunction(() => window.__vnbobo?.vn?.()?.backlog.open === true);
    await check('historico');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    await tapSelector(page, '[data-nv-action="pause"]');
    await check('pausa');
    await tapSelector(page, '[data-nv-action="save"]');
    await check('salvar');
    await tapSelector(page, '[data-nv-action="slot-1"]');
    await page.waitForTimeout(400);
    await tapSelector(page, '[data-nv-action="save"]');
    await tapSelector(page, '[data-nv-action="code-1"]');
    await check('codigo');
    // o diálogo de confirmação (F8.06): Apagar o slot gravado
    await tapSelector(page, '[data-nv-action="back"]');
    await tapSelector(page, '[data-nv-action="delete-1"]');
    await page.waitForSelector('.nvp-confirm');
    await check('confirmar');
    console.log(
      '[F8.05] telas:',
      JSON.stringify(
        results.map((r) => [r.screen, r.changed, r.restored, r.stray.length, r.sameText.length, r.lowContrast.length]),
      ),
    );
    expect(results).toHaveLength(11);
    expect(results.flatMap((r) => r.sameText.map((x) => `${r.screen}: ${x}`))).toEqual([]);
    expect(results.flatMap((r) => r.lowContrast.map((x) => `${r.screen}: ${x}`))).toEqual([]);
    expect(results.filter((r) => !r.changed).map((r) => r.screen)).toEqual([]);
    expect(results.filter((r) => !r.restored).map((r) => r.screen)).toEqual([]);
    expect(results.flatMap((r) => r.stray.map((s) => `${r.screen}: ${s}`))).toEqual([]);
    expect(errors).toEqual([]);
    await ctx.close();
  }, 120_000);

  it('a folha publicada do player não cita família da Microsoft nem traz arquivo de fonte', (t) => {
    if (!browser) return t.skip();
    const files = readdirSync(join(playerDir, 'assets'));
    const css = files.filter((f) => f.endsWith('.css')).map((f) => readFileSync(join(playerDir, 'assets', f), 'utf8'));
    expect(css.length).toBeGreaterThan(0);
    for (const c of css) {
      expect(c).toContain('--vnbobo-screen-bg');
      expect(c.match(MS_FONTS)).toBeNull();
    }
    expect(files.filter((f) => /\.(woff2?|ttf|otf|fntdata)$/i.test(f))).toEqual([]);
  });
});
