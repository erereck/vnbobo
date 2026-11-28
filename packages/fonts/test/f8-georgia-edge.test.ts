// @vitest-environment node
/**
 * F8.11 no Microsoft Edge INSTALADO (`playwright-core`, `channel: 'msedge'`): um texto SINTÉTICO de 200 palavras
 * (`synthetic-text.ts`) na Georgia do SISTEMA (só pelo nome — nenhum arquivo dela é lido, copiado ou embutido) e na
 * Gelasio dos `.woff2` do `@fontsource` quebra nas MESMAS linhas numa caixa de 1.600 px a 24 px, com diferença de
 * largura ≤ 2 % (critério do PLANO_F8), nos 4 estilos. O CDP (`CSS.getPlatformFontsForNode`) prova que cada caixa foi
 * desenhada INTEIRA com a fonte pretendida (nenhuma letra na reserva), e o controle negativo (EB Garamond, a reserva
 * sem a métrica) prova que a medida distingue.
 *
 * Nas condições do PLAYER: ligaduras desligadas (`BASE_CSS`) e `font-kerning` `none` (run sem `kern`, o padrão) E
 * `normal` (run com `kern`). O texto traz `fi`/`fl` em qualquer semente; com as ligaduras padrão do navegador (que o
 * player desliga) a Gelasio fica mais estreita nesses pares — o último teste prova que a medida enxerga isso.
 *
 * Além das linhas iguais (que dependem de nenhuma linha do texto encostar no limite), a medida CRUZADA
 * (`breakMismatch`, `edge-metrics.ts`): cada linha de uma fonte, com os mesmos tokens, medida na outra. Os avanços não
 * são idênticos em TODO glifo (Ó Ö Ø no itálico, µ ¸ ‡ ‰, ¼ ½ ¾…: ver o CONTRACT), então numa caixa estreita uma linha
 * que encosta no limite pode quebrar num token vizinho — permitido só por menos de `TIE_PX` (medido: ≤ 0,2 px; os
 * controles sem a métrica passam de 60 px).
 *
 * Prazos: cada `it` que abre página tem o seu (`EDGE_TIMEOUT`, como os testes no Edge da CLI): o arquivo roda no
 * projeto `fonts` comum, junto com todos os outros projetos no portão global, e os 5 s padrão do Vitest estouravam
 * sob carga.
 *
 * Pulado sem a Georgia instalada no Windows (`%WINDIR%\Fonts\georgia*.ttf`, só conferida a EXISTÊNCIA) ou sem o Edge.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { Browser } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { compareMetrics, launchEdge, type FaceStyle } from './edge-metrics.ts';
import { syntheticText } from './synthetic-text.ts';

const FONTS_DIR = join(process.env['WINDIR'] ?? 'C:\\Windows', 'Fonts');
/** Regular, negrito, itálico e negrito itálico da Georgia do sistema. */
const HAS_GEORGIA = ['georgia.ttf', 'georgiab.ttf', 'georgiai.ttf', 'georgiaz.ttf'].every((f) =>
  existsSync(join(FONTS_DIR, f)),
);
const STYLES: FaceStyle[] = [
  { weight: 400, style: 'normal' },
  { weight: 700, style: 'normal' },
  { weight: 400, style: 'italic' },
  { weight: 700, style: 'italic' },
];
const TEXT = syntheticText(200);
/** Quanto (px) uma fonte pode deixar de aceitar uma quebra da outra (empate no limite da linha; medido ≤ 0,2). */
const TIE_PX = 1;
/** O modelo (posições da linha `nowrap`) reproduz a quebra do próprio Edge até aqui (px; medido ≤ 0,07). */
const SELF_PX = 0.5;
/** Prazo de cada `it` que abre página no Edge (ms). */
const EDGE_TIMEOUT = 120_000;

let browser: Browser | null = null;

beforeAll(async () => {
  if (HAS_GEORGIA) browser = await launchEdge();
}, 60_000);

// o `browser.close()` do Edge chega a 60–80 s com a máquina disputada (Pedido 5 da L02; visto aqui também): no
// máximo 15 s, como nos outros testes no Edge
afterAll(async () => {
  await Promise.race([browser?.close(), new Promise((r) => setTimeout(r, 15_000))]);
}, 60_000);

describe.skipIf(!HAS_GEORGIA)('F8.11 — Georgia (sistema) × Gelasio no Edge', () => {
  it('o texto sintético tem 200 palavras, todos os caracteres do critério e as sequências fi/fl', () => {
    expect(TEXT.words).toBe(200);
    expect([...'ÁÉÍÓÚÂÊÔÃÕÇÀ“”—…áéíóúâêôãõçà'].filter((c) => !TEXT.text.includes(c))).toEqual([]);
    // as ligaduras padrão da Gelasio: o texto as traz em QUALQUER semente (abertura fixa), não por sorte do sorteio
    for (const seed of [0x5eed, 1, 2, 3]) {
      const t = syntheticText(200, seed).text;
      expect(t.match(/fi/g)?.length ?? 0, `semente ${seed}`).toBeGreaterThanOrEqual(3);
      expect(t.match(/fl/g)?.length ?? 0, `semente ${seed}`).toBeGreaterThanOrEqual(1);
    }
  });

  for (const box of [
    // o critério do PLANO_F8: as MESMAS linhas
    { boxWidth: 1600, fontSize: 24, strictLines: true },
    // caixa estreita (o dobro de quebras): só empates no limite podem mudar a quebra
    { boxWidth: 800, fontSize: 24, strictLines: false },
  ]) {
    const what = box.strictLines ? 'mesmas linhas' : 'quebras aceitas uma pela outra';
    it(
      `caixa de ${box.boxWidth} px a ${box.fontSize} px: ${what}, Δ largura ≤ 2 %, 4 estilos, com e sem kerning`,
      async (ctx) => {
        if (!browser) return ctx.skip();
        for (const kerning of ['none', 'normal'] as const) {
          const r = await compareMetrics(browser, {
            systemFamily: 'Georgia',
            webFamily: 'Gelasio',
            tokens: TEXT.tokens,
            styles: STYLES,
            boxWidth: box.boxWidth,
            fontSize: box.fontSize,
            kerning,
          });
          for (const c of r) {
            const label = `${c.weight} ${c.style}, kerning ${kerning}`;
            // medido nas condições do player: ligaduras desligadas e o kerning pedido (estilo CALCULADO)
            expect([c.system.ligatures, c.web.ligatures, c.system.kerning, c.web.kerning], label).toEqual([
              'none',
              'none',
              kerning,
              kerning,
            ]);
            // a Georgia está instalada e foi a usada; a Gelasio é a web carregada; nenhuma letra caiu na reserva
            expect(c.systemDiffersFromFallback, label).toBe(true);
            expect(
              c.system.platformFonts.map((f) => [f.familyName, f.isCustomFont]),
              label,
            ).toEqual([['Georgia', false]]);
            expect(
              c.web.platformFonts.map((f) => [f.familyName, f.isCustomFont]),
              label,
            ).toEqual([['Gelasio', true]]);
            expect(c.system.lineStarts.length, label).toBeGreaterThan(box.strictLines ? 8 : 16);
            expect(c.selfMismatch, label).toBeLessThanOrEqual(SELF_PX);
            if (box.strictLines) expect(c.web.lineStarts, label).toEqual(c.system.lineStarts);
            expect(c.breakMismatch, label).toBeLessThanOrEqual(TIE_PX);
            expect(c.widthDiff, label).toBeLessThanOrEqual(0.02);
            expect(c.maxLineDiff, label).toBeLessThanOrEqual(0.02);
          }
        }
      },
      EDGE_TIMEOUT,
    );
  }

  it(
    'controle negativo: a EB Garamond (reserva, sem a métrica) NÃO passa no mesmo critério',
    async (ctx) => {
      if (!browser) return ctx.skip();
      const [c] = await compareMetrics(browser, {
        systemFamily: 'Georgia',
        webFamily: 'EB Garamond',
        tokens: TEXT.tokens,
        styles: [{ weight: 400, style: 'normal' }],
        boxWidth: 1600,
        fontSize: 24,
      });
      expect(c!.web.platformFonts.map((f) => f.familyName)).toEqual(['EB Garamond']);
      expect(c!.sameLines && c!.widthDiff <= 0.02).toBe(false);
      // a medida cruzada também distingue: muito longe de um empate no limite (medido: > 100 px)
      expect(c!.breakMismatch).toBeGreaterThan(20 * TIE_PX);
    },
    EDGE_TIMEOUT,
  );

  it(
    'as ligaduras padrão do navegador (que o player desliga) mudam a medida: o texto exercita fi/fl',
    async (ctx) => {
      if (!browser) return ctx.skip();
      const measure = async (ligatures: 'none' | 'normal') => {
        const [c] = await compareMetrics(browser!, {
          systemFamily: 'Georgia',
          webFamily: 'Gelasio',
          tokens: TEXT.tokens,
          styles: [{ weight: 400, style: 'normal' }],
          boxWidth: 1600,
          fontSize: 24,
          ligatures,
        });
        expect(c!.web.ligatures).toBe(ligatures);
        return c!;
      };
      const off = await measure('none');
      const on = await measure('normal');
      // ligadas, a Gelasio encolhe nos pares fi/fl (≥ 20 milésimos de em cada um; medido: 0,13 % do texto)
      expect(on.web.nowrapWidth).toBeLessThan(on.system.nowrapWidth);
      expect(on.widthDiff).toBeGreaterThan(0.0005);
      // desligadas (o player), a diferença some (medido: ≤ 0,012 % em 11 sementes e 8 caixas)
      expect(off.widthDiff).toBeLessThan(0.0002);
    },
    EDGE_TIMEOUT,
  );
});
