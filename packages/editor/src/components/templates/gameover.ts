/**
 * MODELO da tela de derrota do componente **Game over / Tentar de novo** (dono: L07 — PLANO_F6 L07: "slide de modelo"
 * em `src/components/templates/**`, fora da raiz `templates/` do editor, que o `io/templates.ts` embute como projeto).
 * Dados puros: o fundo do slide, o título e os botões — o gerador (`gameover/model.ts`) desenha a partir daqui, e as
 * CORES e TEXTOS escolhidos no formulário entram por cima.
 *
 * Medidas em pt para o palco de 960 × 540 (escaladas para outros palcos): botões de 66 pt de altura (≥ 44 px no
 * celular deitado de 800 × 360).
 */
import type { Color } from '@vnbobo/format';

export interface GameOverTemplate {
  /** Fundo do slide novo. */
  readonly background: Color;
  readonly title: { readonly text: string; readonly size: number; readonly color: Color; readonly h: number };
  readonly retry: { readonly text: string; readonly fill: Color; readonly color: Color };
  readonly menu: { readonly text: string; readonly fill: Color; readonly color: Color };
  /** Largura dos botões e espaço entre as partes (pt). */
  readonly buttonW: number;
  readonly buttonH: number;
  readonly gap: number;
}

export const GAMEOVER_TEMPLATE: GameOverTemplate = Object.freeze({
  background: '#1E1E1E',
  title: Object.freeze({ text: 'Fim de jogo', size: 54, color: '#FFFFFF', h: 90 }),
  retry: Object.freeze({ text: 'Tentar de novo', fill: '#4472C4', color: '#FFFFFF' }),
  menu: Object.freeze({ text: 'Menu', fill: '#595959', color: '#FFFFFF' }),
  buttonW: 300,
  buttonH: 66,
  gap: 16,
});
