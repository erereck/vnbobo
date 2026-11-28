/**
 * Estado de formatação do texto para os controles da FAIXA (Fonte/Parágrafo), assinando SÓ o que eles mostram.
 *
 * Antes cada controle assinava `s.doc`, `s.selection` e `s.view.ext` inteiros e redesenhava a CADA mudança de
 * qualquer um (a Fonte com a lista de ~50 famílias junto) — medido no Edge pelo E14 (build de produção, cópia do SUB,
 * uma forma de texto selecionada): uma mudança de `view.ext` custava 7,2 ms com a Página Inicial à vista contra 4,6 ms
 * com a aba Exibir. Agora o seletor devolve um TEXTO com o estado (habilitado + `TextFormatState`) e o controle só
 * redesenha quando o texto muda — o mesmo padrão dos botões da faixa (`buttonStateKey`).
 *
 * `paragraphs`: os controles de PARÁGRAFO valem (texto em edição ou forma com texto). Com só um Rótulo de Variável /
 * Campo de Texto selecionado, a Fonte vale e o Parágrafo não (o texto deles não tem parágrafos).
 */
import { useMemo } from 'react';
import { useEditor, type EditorEnv } from '../app/env.tsx';
import { canFormatParagraph, canFormatText, textFormatState } from './format.ts';
import type { TextFormatState } from './selection-format.ts';

export interface TextFormatView {
  state: TextFormatState | null;
  enabled: boolean;
  /** Os controles de Parágrafo valem (alinhar, marcadores, espaçamento). */
  paragraphs: boolean;
}

/** Chave estável do estado (o que os controles mostram); `''` = desabilitado. */
export function textFormatKey(env: EditorEnv): string {
  if (!canFormatText(env)) return '';
  return `${canFormatParagraph(env) ? 'p' : 'f'}${JSON.stringify(textFormatState(env))}`;
}

export function useTextFormat(env: EditorEnv): TextFormatView {
  const key = useEditor(() => textFormatKey(env));
  return useMemo(
    () =>
      key
        ? { state: JSON.parse(key.slice(1)) as TextFormatState | null, enabled: true, paragraphs: key[0] === 'p' }
        : { state: null, enabled: false, paragraphs: false },
    [key],
  );
}
