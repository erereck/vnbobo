/**
 * `p:txBody` → `TextBody` ESTRUTURADO (parágrafos → trechos; nunca HTML).
 *
 * Resolve a herança completa de estilos de parágrafo/trecho por nível (0..8) — ordem e
 * justificativa em `inherit.ts`:
 *   presentation `defaultTextStyle` → mestre (`p:txStyles`: other para shapes comuns,
 *   title/body para espaços reservados) → listas do placeholder (mestre, layout) →
 *   `p:style/fontRef` do shape → `a:lstStyle` do shape → `a:pPr`/`a:rPr` (e `a:endParaRPr`).
 * Fontes de tema (`+mn-lt`) resolvidas para o nome real; cores via `resolveColor`;
 * `a:br` vira `\n`; `a:fld` vira texto com `field`; links de trecho via
 * `actions/actions.ts` (e com a aparência do PowerPoint: cor `hlink` do tema + sublinhado —
 * `applyLinkLook` em `style.ts`). Registra uso de fontes em `ctx.fonts` e marca `role: 'data'`
 * em texto-dado invisível (≤ 2 pt e/ou alpha 0). `defTabSz`/`a:tabLst` → `tabSize`/`tabs`;
 * `bodyPr/scene3d` → `TextBody.scene3d` (`sp3d` do texto → `origin.raw` + `text.3d`);
 * fontes de SÍMBOLOS (`a:sym` Wingdings/Webdings/Symbol, área privada U+F020–F0FF) →
 * Unicode equivalente quando houver mapeamento, senão marcar para `raster`, sempre com
 * `text.symbolFont`.
 *
 * Módulos internos (sem export no barril; o IMPORTER-CORE importa direto):
 *   `inherit.ts` (cadeia; `textInheritanceFor`), `style.ts` (RunStyle), `symbols.ts`
 *   (tabelas Wingdings/Symbol), `convert.ts` (`convertTextBodyDetailed`: corpo + `origin.raw`/
 *   `lost`/candidato a `raster`).
 *
 * Dono: agente IMPORTER-TEXT.
 */
import type { TextBody } from '@vnbobo/format';
import type { ShapeContext } from '../context.ts';
import type { XElement } from '../pkg/xml.ts';
import { convertTextBodyDetailed, plainTextOf } from './convert.ts';

/** Fontes de herança, da mais genérica para a mais específica. */
export interface TextInheritance {
  /**
   * Listas de estilo HERDADAS (`p:defaultTextStyle`, `p:otherStyle`/`p:titleStyle`/`p:bodyStyle`,
   * listas dos placeholders do mestre/layout), em ordem de precedência crescente. NÃO inclui
   * a `a:lstStyle` do próprio corpo (lida do `txBody`, e aplicada DEPOIS do `fontRef`); se vier
   * na lista, é ignorada ali. Vazia = calculada a partir do shape (`textInheritanceFor`).
   */
  lstStyles: readonly XElement[];
  /** `p:style/a:fontRef` do shape (fonte de tema + cor). Ausente = lido do `p:style` do shape. */
  fontRef?: XElement;
  /** O shape é caixa de texto (`txBox="1"`)? Informativo: a cadeia não muda (sem placeholders). */
  isTextBox: boolean;
}

/**
 * Converte um corpo de texto. Retorna `undefined` só se não houver parágrafos: um corpo vazio
 * (só `a:endParaRPr`) é mantido com o estilo efetivo, porque o VBA escreve em caixas vazias
 * (`setText`) e o texto novo deve sair como no PowerPoint (ex.: branco do `fontRef`).
 */
export function convertTextBody(txBody: XElement, sctx: ShapeContext, inherit: TextInheritance): TextBody | undefined {
  return convertTextBodyDetailed(txBody, sctx, inherit)?.body;
}

/** Texto plano de um `p:txBody` (para regras de macro e `$text(Nome)`). */
export function plainText(txBody: XElement | undefined): string {
  return plainTextOf(txBody);
}
