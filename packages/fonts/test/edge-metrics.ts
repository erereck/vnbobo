/**
 * F8.11 — medida de métrica no Microsoft Edge INSTALADO (`playwright-core`, `channel: 'msedge'`; nunca baixa
 * navegador). Compara uma família do SISTEMA (só usada pelo nome, `local`: nenhum arquivo dela é lido, copiado ou
 * embutido — CLAUDE.md #4) com uma face web livre carregada dos `.woff2` do `@fontsource` (latin + latin-ext, com o
 * `unicode-range` de cada arquivo, como o build publica).
 *
 * Por estilo (normal/itálico × peso): uma caixa de `boxWidth` px a `fontSize` px com cada token num `<span>` (a quebra
 * de linha é a mesma do texto corrido: o `<span>` não cria oportunidade de quebra) → índice do 1º token de cada
 * linha e largura de cada linha; e o texto inteiro numa linha só (`nowrap`) → largura total e a posição de cada token
 * (`Range` no único nó de texto). A fonte que o Edge REALMENTE usou em cada caixa vem do CDP
 * (`CSS.getPlatformFontsForNode`): prova que nenhuma letra caiu na reserva.
 *
 * Medida CRUZADA (não depende da sorte do texto): cada linha de uma fonte é medida, com os MESMOS tokens, na outra
 * (posições da linha `nowrap`). Duas fontes com a mesma métrica aceitam as quebras uma da outra; quando um glifo
 * difere um pouco (ex.: Ó no itálico da Gelasio, 13,7 milésimos de em), as quebras só mudam onde uma linha encosta no
 * limite — e `breakMismatch` diz por quantos px. A mesma conta de cada fonte contra ela mesma (`selfMismatch`, ~0)
 * prova que o modelo reproduz a quebra do Edge.
 *
 * As caixas usam o que o PLAYER usa: `font-variant-ligatures: none` (`BASE_CSS` de `render/src/css.ts`) e o
 * `font-kerning` do run (`render/src/text.ts`: `none` sem `kern`, o padrão; `normal` com `kern` e o tamanho
 * ≥ ele) — por isso `kerning` não tem padrão `auto` aqui e o teste mede os dois. As ligaduras importam: a Gelasio tem as
 * ligaduras padrão fi/fl/ff/ffi/ffl (de 21 a 60 milésimos de em mais estreitas que o par da Georgia no regular, até
 * 102 no negrito), e com elas ligadas um texto com essas sequências quebra em outro lugar — medida que o jogador
 * nunca vê. O estilo CALCULADO volta em `BoxMeasure.ligatures`/`kerning` (prova de que a propriedade pegou: `style` é
 * um dicionário de strings, um nome errado seria ignorado em silêncio).
 */
import { readFileSync } from 'node:fs';
import type { Browser, CDPSession, Page } from 'playwright-core';
import { locateFontFiles } from '../src/node.ts';

export async function launchEdge(): Promise<Browser | null> {
  try {
    const { chromium } = await import('playwright-core');
    return await chromium.launch({ channel: 'msedge', headless: true });
  } catch {
    return null;
  }
}

export interface FaceStyle {
  weight: number;
  style: 'normal' | 'italic';
}

export interface PlatformFont {
  familyName: string;
  isCustomFont: boolean;
  glyphCount: number;
}

export interface BoxMeasure {
  /** Índice (em `tokens`) do primeiro token de cada linha. */
  lineStarts: number[];
  /** Largura de cada linha (px, do começo do 1º token ao fim do último). */
  lineWidths: number[];
  /** Largura do texto inteiro numa linha só (px). */
  nowrapWidth: number;
  /** Começo de cada token na linha `nowrap` (px desde o começo dela; `Range` no único nó de texto). */
  tokenLefts: number[];
  /** Fim de cada token na linha `nowrap` (px desde o começo dela). */
  tokenRights: number[];
  /** Fontes que o Edge usou (CDP) na caixa `nowrap` (o texto inteiro como um nó de texto só). */
  platformFonts: PlatformFont[];
  /** `font-variant-ligatures` CALCULADO das duas caixas (`none` como no player, se as duas concordarem). */
  ligatures: string;
  /** `font-kerning` CALCULADO das duas caixas (o pedido em `MetricsOptions.kerning`, se as duas concordarem). */
  kerning: string;
}

export interface StyleComparison extends FaceStyle {
  system: BoxMeasure;
  web: BoxMeasure;
  sameLines: boolean;
  /** |Δ largura total| / largura da fonte do sistema. */
  widthDiff: number;
  /**
   * Maior |Δ largura| / largura de uma linha da fonte do sistema, a MESMA sequência de tokens medida nas duas (linha
   * `nowrap`): vale mesmo se as quebras diferirem.
   */
  maxLineDiff: number;
  /**
   * Quanto (px) falta para cada fonte aceitar as quebras da outra: o maior excesso de uma linha da outra fonte medida
   * nesta (passa da caixa por X px) ou de folga com o token que foi para a linha de baixo (caberia sobrando X px). 0 =
   * cada uma aceita todas as quebras da outra (mesmas linhas); pequeno = só diferem onde uma linha encosta no limite.
   */
  breakMismatch: number;
  /** A mesma conta de cada fonte contra ela mesma (px; ~0): prova de que o modelo reproduz a quebra do Edge. */
  selfMismatch: number;
  /** A família do sistema desenha diferente da genérica de reserva (prova de que ela está instalada e foi usada). */
  systemDiffersFromFallback: boolean;
}

export interface MetricsOptions {
  systemFamily: string;
  webFamily: string;
  tokens: readonly string[];
  styles: readonly FaceStyle[];
  boxWidth: number;
  fontSize: number;
  /** `font-kerning` das caixas: `none` (padrão: o player sem `kern`) ou `normal` (o player com `kern`). */
  kerning?: 'none' | 'normal';
  /** `font-variant-ligatures` das caixas (padrão `none`, como o player: `BASE_CSS`; `normal` = o padrão do navegador). */
  ligatures?: 'none' | 'normal';
}

/**
 * Tipos mínimos do navegador usados nas funções que rodam NA PÁGINA (`page.evaluate`): o tsconfig do pacote não tem
 * o DOM (como na CLI). Cada função pega o seu `globalThis` tipado por dentro (ela é serializada para a página).
 */
interface PageEl {
  id: string;
  textContent: string | null;
  style: Record<string, string>;
  append(...nodes: (PageEl | string)[]): void;
  querySelectorAll(selector: string): Iterable<PageEl>;
  getBoundingClientRect(): { top: number; left: number; right: number; width: number };
  firstChild: unknown;
}
interface PageRange {
  setStart(node: unknown, offset: number): void;
  setEnd(node: unknown, offset: number): void;
  getBoundingClientRect(): { left: number; right: number };
}
interface PageGlobals {
  document: {
    createElement(tag: string): PageEl;
    createRange(): PageRange;
    body: PageEl;
    fonts: { add(face: unknown): void };
  };
  FontFace: new (family: string, data: Uint8Array, d: Record<string, string>) => { load(): Promise<unknown> };
  getComputedStyle(el: PageEl): { fontVariantLigatures: string; fontKerning: string };
}

/** Carrega na página as faces da família web livre (todas as de `styles`) a partir dos `.woff2` instalados. */
async function loadWebFaces(page: Page, family: string, styles: readonly FaceStyle[]): Promise<void> {
  const faces = styles.flatMap((s) =>
    locateFontFiles({ family, weight: s.weight, style: s.style }).map((f) => ({
      weight: String(f.weight),
      style: f.style,
      unicodeRange: f.unicodeRange ?? 'U+0-10FFFF',
      b64: readFileSync(f.path).toString('base64'),
    })),
  );
  await page.evaluate(
    async ({ family, faces }) => {
      const { document, FontFace } = globalThis as unknown as PageGlobals;
      for (const f of faces) {
        const bytes = Uint8Array.from(atob(f.b64), (c) => c.charCodeAt(0));
        const face = new FontFace(family, bytes, { weight: f.weight, style: f.style, unicodeRange: f.unicodeRange });
        await face.load();
        document.fonts.add(face);
      }
    },
    { family, faces },
  );
}

async function platformFonts(cdp: CDPSession, selector: string): Promise<PlatformFont[]> {
  const { root } = await cdp.send('DOM.getDocument', { depth: 0 });
  const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector });
  const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId });
  return fonts.map((f) => ({ familyName: f.familyName, isCustomFont: f.isCustomFont, glyphCount: f.glyphCount }));
}

interface RawBox {
  lineStarts: number[];
  lineWidths: number[];
  nowrapWidth: number;
  tokenLefts: number[];
  tokenRights: number[];
  ligatures: string;
  kerning: string;
}

/** Monta as caixas de uma família/estilo e mede (no navegador). */
async function measureBox(page: Page, id: string, family: string, s: FaceStyle, o: MetricsOptions): Promise<RawBox> {
  return page.evaluate(
    ({ id, family, s, tokens, boxWidth, fontSize, kerning, ligatures }) => {
      const { document, getComputedStyle } = globalThis as unknown as PageGlobals;
      const css = (el: PageEl): void => {
        el.style.fontFamily = family;
        el.style.fontSize = `${fontSize}px`;
        el.style.fontWeight = String(s.weight);
        el.style.fontStyle = s.style;
        el.style.fontKerning = kerning;
        el.style.fontVariantLigatures = ligatures;
        el.style.lineHeight = '1.25';
        el.style.letterSpacing = '0';
        el.style.wordSpacing = '0';
      };
      const box = document.createElement('div');
      box.id = `box-${id}`;
      css(box);
      box.style.width = `${boxWidth}px`;
      box.style.whiteSpace = 'normal';
      box.style.overflowWrap = 'normal';
      box.style.wordBreak = 'normal';
      box.style.hyphens = 'none';
      tokens.forEach((t, i) => {
        if (i > 0) box.append(' ');
        const sp = document.createElement('span');
        sp.textContent = t;
        box.append(sp);
      });
      const line = document.createElement('div');
      line.id = `line-${id}`;
      css(line);
      line.style.whiteSpace = 'nowrap';
      line.style.display = 'inline-block';
      line.textContent = tokens.join(' ');
      document.body.append(box, document.createElement('br'), line);
      const spans = [...box.querySelectorAll('span')];
      const lineStarts: number[] = [];
      const lineWidths: number[] = [];
      let top = 0;
      let left = 0;
      let right = 0;
      spans.forEach((sp, i) => {
        const r = sp.getBoundingClientRect();
        if (i === 0 || Math.abs(r.top - top) > fontSize / 2) {
          if (lineStarts.length) lineWidths.push(right - left);
          lineStarts.push(i);
          top = r.top;
          left = r.left;
        }
        right = r.right;
      });
      if (lineStarts.length) lineWidths.push(right - left);
      // posição de cada token no texto inteiro numa linha só (o mesmo nó de texto que o CDP confere)
      const origin = line.getBoundingClientRect().left;
      const range = document.createRange();
      const tokenLefts: number[] = [];
      const tokenRights: number[] = [];
      let at = 0;
      for (const t of tokens) {
        range.setStart(line.firstChild, at);
        range.setEnd(line.firstChild, at + t.length);
        const r = range.getBoundingClientRect();
        tokenLefts.push(r.left - origin);
        tokenRights.push(r.right - origin);
        at += t.length + 1;
      }
      const both = (v: string[]): string => (v[0] === v[1] ? (v[0] ?? '') : v.join(' / '));
      const computed = [box, line].map((el) => getComputedStyle(el));
      return {
        lineStarts,
        lineWidths,
        nowrapWidth: line.getBoundingClientRect().width,
        tokenLefts,
        tokenRights,
        ligatures: both(computed.map((c) => c.fontVariantLigatures)),
        kerning: both(computed.map((c) => c.fontKerning)),
      };
    },
    {
      id,
      family,
      s,
      tokens: [...o.tokens],
      boxWidth: o.boxWidth,
      fontSize: o.fontSize,
      kerning: o.kerning ?? 'none',
      ligatures: o.ligatures ?? 'none',
    },
  );
}

/** `[primeiro, último]` token de cada linha. */
function lineRanges(lineStarts: readonly number[], n: number): [number, number][] {
  return lineStarts.map((a, k) => [a, (lineStarts[k + 1] ?? n) - 1]);
}

/** Largura (px) dos tokens `a..b` (com os espaços entre eles) na linha `nowrap` de uma medida. */
function span(m: Pick<RawBox, 'tokenLefts' | 'tokenRights'>, a: number, b: number): number {
  return (m.tokenRights[b] ?? 0) - (m.tokenLefts[a] ?? 0);
}

/**
 * Quanto (px) as quebras `lineStarts` deixam de valer com as larguras da medida `m`: o maior excesso de uma linha
 * sobre a caixa e a maior sobra da linha + o token que foi para baixo (0 = todas as quebras valem em `m`).
 */
function breakExcess(lineStarts: readonly number[], m: RawBox, boxWidth: number, n: number): number {
  let worst = 0;
  for (const [a, b] of lineRanges(lineStarts, n)) {
    worst = Math.max(worst, span(m, a, b) - boxWidth);
    if (b + 1 < n) worst = Math.max(worst, boxWidth - span(m, a, b + 1));
  }
  return worst;
}

/** Mede e compara a família do sistema com a web livre, estilo a estilo. */
export async function compareMetrics(browser: Browser, o: MetricsOptions): Promise<StyleComparison[]> {
  const page = await browser.newPage({ viewport: { width: o.boxWidth + 100, height: 900 } });
  try {
    await page.setContent(
      '<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0"></body></html>',
    );
    await loadWebFaces(page, o.webFamily, o.styles);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('DOM.enable');
    await cdp.send('CSS.enable');
    const out: StyleComparison[] = [];
    for (const [k, s] of o.styles.entries()) {
      const sysId = `sys-${k}`;
      const webId = `web-${k}`;
      const fbId = `fb-${k}`;
      const sys = await measureBox(page, sysId, `"${o.systemFamily}"`, s, o);
      const web = await measureBox(page, webId, `"${o.webFamily}"`, s, o);
      const fb = await measureBox(page, fbId, '"vnbobo-fonte-inexistente", serif', s, o);
      const system: BoxMeasure = { ...sys, platformFonts: await platformFonts(cdp, `#line-${sysId}`) };
      const webM: BoxMeasure = { ...web, platformFonts: await platformFonts(cdp, `#line-${webId}`) };
      const sameLines =
        sys.lineStarts.length === web.lineStarts.length && sys.lineStarts.every((v, i) => v === web.lineStarts[i]);
      const lineDiffs = lineRanges(sys.lineStarts, o.tokens.length).map(([a, b]) => {
        const w = span(sys, a, b);
        return Math.abs(span(web, a, b) - w) / w;
      });
      out.push({
        ...s,
        system,
        web: webM,
        sameLines,
        widthDiff: Math.abs(sys.nowrapWidth - web.nowrapWidth) / sys.nowrapWidth,
        maxLineDiff: Math.max(...lineDiffs),
        breakMismatch: Math.max(
          breakExcess(sys.lineStarts, web, o.boxWidth, o.tokens.length),
          breakExcess(web.lineStarts, sys, o.boxWidth, o.tokens.length),
        ),
        selfMismatch: Math.max(
          breakExcess(sys.lineStarts, sys, o.boxWidth, o.tokens.length),
          breakExcess(web.lineStarts, web, o.boxWidth, o.tokens.length),
        ),
        systemDiffersFromFallback: Math.abs(sys.nowrapWidth - fb.nowrapWidth) > 1,
      });
    }
    await cdp.detach();
    return out;
  } finally {
    await page.close();
  }
}
