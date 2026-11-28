/**
 * "Ver como celular (paisagem)" (E12; docs/EDITOR.md §9): o aviso "texto menor que 12 px no
 * celular". O palco é desenhado em pt com 1 pt = 1 px CSS e escalado inteiro para caber na tela;
 * num Android em paisagem (~800 × 360 px CSS) um palco de 960 × 540 pt fica a 0,667 — um texto de
 * 14 pt vira 9,3 px. A conta é a mesma do `fitStage` do formato; o tamanho do trecho é o EFETIVO
 * (`size` × `fontScale` de "Reduzir o texto quando houver excesso"). Texto-dado (`role: 'data'`),
 * forma desenhada como imagem (`raster`) e trechos só com espaço não contam.
 *
 * PURO. O verificador ganha a regra para o projeto inteiro (pedido 10 do editor ao dono do
 * `@vnbobo/verify`); aqui é só o slide que a prévia mostra.
 */
import { fitStage, forEachObject, type Project, type Slide } from '@vnbobo/format';
import { lowContrastControls } from '../actions/contrast.ts';
import { PHONE_FRAME } from './view.ts';

/** Menor tamanho legível no celular (px CSS). */
export const MIN_PHONE_TEXT_PX = 12;

export interface SmallText {
  /** Objetos com algum trecho abaixo do limite. */
  objects: { id: string; name: string; px: number }[];
  /** O menor tamanho (px CSS) do slide. */
  minPx: number;
}

/** Escala do palco numa tela de `w × h` px CSS. */
export function phoneScale(project: Pick<Project, 'stage'>, frame: { w: number; h: number } = PHONE_FRAME): number {
  return fitStage(frame.w, frame.h, project.stage).scale;
}

/** Textos do slide que ficam menores que `MIN_PHONE_TEXT_PX` no celular (`null` = nenhum). */
export function smallTextOn(
  slide: Slide,
  project: Pick<Project, 'stage'>,
  frame: { w: number; h: number } = PHONE_FRAME,
): SmallText | null {
  const scale = phoneScale(project, frame);
  const objects: SmallText['objects'] = [];
  let minPx = Infinity;
  forEachObject(slide.objects, (o) => {
    if (o.kind !== 'shape' || !o.text || o.raster || o.text.role === 'data') return;
    const factor = o.text.autofit === 'normal' ? (o.text.fontScale ?? 1) : 1;
    let objMin = Infinity;
    for (const p of o.text.paragraphs)
      for (const r of p.runs) {
        if (!r.text.trim()) continue;
        objMin = Math.min(objMin, r.size * factor * scale);
      }
    if (objMin < MIN_PHONE_TEXT_PX) objects.push({ id: o.id, name: o.name, px: Math.round(objMin * 10) / 10 });
    if (objMin < minPx) minPx = objMin;
  });
  if (!objects.length) return null;
  return { objects, minPx: Math.round(minPx * 10) / 10 };
}

/** Frase da barra da prévia ("2 textos ficam com menos de 12 px no celular (menor: 8,7 px — Caixa)"). */
export function smallTextMessage(s: SmallText): string {
  const n = s.objects.length;
  const smallest = [...s.objects].sort((a, b) => a.px - b.px)[0];
  const px = (v: number): string => v.toLocaleString('pt-BR', { maximumFractionDigits: 1 });
  return `${n === 1 ? '1 texto fica' : `${n} textos ficam`} com menos de ${MIN_PHONE_TEXT_PX} px no celular (menor: ${px(
    s.minPx,
  )} px${smallest?.name ? ` — ${smallest.name}` : ''}).`;
}

/**
 * Rótulos de Variável / Campos de Texto do slide com POUCO CONTRASTE com o fundo (E14: o placar preto no Fim escuro
 * passava por "legível" — a regra acima só olha o tamanho). `null` = nenhum.
 */
export function lowContrastMessage(slide: Slide): string | null {
  const low = lowContrastControls(slide);
  if (!low.length) return null;
  const worst = [...low].sort((a, b) => a.ratio - b.ratio)[0]!;
  const ratio = worst.ratio.toLocaleString('pt-BR', { maximumFractionDigits: 1 });
  return `${low.length === 1 ? '1 rótulo tem' : `${low.length} rótulos têm`} pouco contraste com o fundo (${ratio}:1 — ${worst.name}): mude a cor em Página Inicial › Cor da Fonte.`;
}
