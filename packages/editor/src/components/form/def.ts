/**
 * O CONTRATO de um componente por formulário (dono: L07 — PLANO_F6 L07 marco 1; F6_DESENHO §D2.5 e §D6). A L08 (Barra,
 * Temporizador, Inventário, Deck/Loja) entrega os dela pelo MESMO contrato, sem editar nada da L07: um arquivo
 * `src/components/<tipo>/component.tsx` exportando `COMPONENT` (recolhido por `src/components/registry.ts`).
 *
 * Um componente = `ComponentDef<V>`:
 * - `create(ctx)` → os valores de um componente NOVO (o formulário abre com eles: a variável sugerida, o texto padrão…);
 * - `read(ctx, raiz)` → os valores RELIDOS das partes (o "read(raiz) → { params, refs, texts, colors }" do PLANO): as
 *   referências (slide de destino, variável), os TEXTOS e as CORES vêm dos DADOS gerados (ações, expressões, a própria
 *   forma) — por isso renomear a variável, mudar um destino pelo Ctrl+K ou o texto no palco aparecem no formulário;
 *   `component.params` só guarda o que não dá para ler (quantidades, disposição);
 * - `generate(ctx, valores, raizAnterior)` → a SAÍDA (`ComponentOutput`, dados puros com marcadores `#root`/`#part:…`)
 *   que o comando `components.apply` aplica (inserir, regenerar com a mescla em 3 vias, aplicar sobre um objeto);
 * - `form` → o formulário (React) que edita os valores;
 * - `problem(ctx, valores)` → o que impede o OK (vermelho antes de gravar).
 *
 * Regras (PLANO_F6 regra 2 e §D2.5): o gerador só gera dados COMUNS do formato (objetos, ações, condições, escolhas,
 * variáveis, um slide de modelo); nenhuma referência, texto ou cor em `params`; marca `component` na raiz (sem `part`)
 * e em CADA parte (`type`/`version` repetidos + `part`); alvos ≥ 44 px no 800 × 360 (66 pt — `MIN_TARGET_PT`); o
 * gerador é DETERMINÍSTICO (mesmos valores + mesma raiz anterior = mesma saída) — é isso que faz o "OK sem mexer" não
 * mudar nada.
 */
import type { ComponentType } from 'react';
import type { ObjectId, SlideId } from '@vnbobo/format';
import type { IconComponent } from '../../commands-ui/registry.ts';
import type { DocCommand } from '../../doc/command.ts';
import type { ApplyComponentArgs, ComponentOutput } from '../../doc/commands/components.ts';
import type { History } from '../../doc/history.ts';
import type { EditorDoc } from '../../doc/model.ts';
import type { ReadonlyObject } from '../../doc/slide-view.ts';

export type { ComponentOutput } from '../../doc/commands/components.ts';

/** O que o formulário e o gerador sabem do lugar do componente. */
export interface ComponentContext {
  readonly doc: EditorDoc;
  /** Slide da raiz (ou onde o componente novo entra). */
  readonly slide: SlideId;
  /** Palco do projeto (pt). */
  readonly stage: { readonly w: number; readonly h: number };
  /**
   * Objetos selecionados quando o formulário abriu (componente NOVO): o gatilho do Game over, o objeto que vira Ponto
   * de save. Vazio ao reabrir.
   */
  readonly selected: readonly ObjectId[];
  /** Reabrindo (Editar Componente…): a raiz; componente NOVO: `null`. */
  readonly root: ObjectId | null;
  /**
   * L11: a história de desfazer quando o formulário abriu — a variável sugerida é a mais RECENTE nela
   * (`actions/default-variable.ts`), não a 1ª da lista. Ausente (testes) = a mais usada / a criada por último.
   */
  readonly history?: Pick<History, 'past'>;
}

export interface ComponentFormProps<V> {
  readonly ctx: ComponentContext;
  readonly value: V;
  onChange(next: V): void;
  /** Reabrindo (Editar Componente…) — algumas escolhas só valem para um componente novo. */
  readonly editing: boolean;
}

export interface ComponentDef<V> {
  /** `component.type` gravado (`choice`, `keypad`…). */
  readonly type: string;
  /** Versão do gerador (`component.version`, inteiro ≥ 1). */
  readonly version: number;
  /** Rótulo na galeria Componentes ▾, no título da janela e na Pesquisar comandos ("Teclado de senha"). */
  readonly label: string;
  /** Uma frase (dica da galeria e da Pesquisar comandos). */
  readonly description: string;
  /** Palavras do usuário (PLANO_F6 §1.2) — sem acento e sem caixa. */
  readonly keywords: readonly string[];
  /** Ordem na galeria (menor primeiro). */
  readonly order: number;
  readonly icon?: IconComponent;
  /**
   * Pode virar componente SOBRE o objeto selecionado (o Ponto de save na "lixeira", o Game over no objeto que faz
   * perder): `create` recebe a seleção e `targetOf` diz qual objeto vira a raiz (`null` = um objeto novo). Recebe os
   * valores do formulário (o Game over com "Nova tela de derrota" cria a raiz no slide novo; com a tela nativa, a raiz
   * é o objeto). Só vale para um componente NOVO.
   */
  targetOf?(ctx: ComponentContext, value: V): ObjectId | null;
  create(ctx: ComponentContext): V;
  read(ctx: ComponentContext, root: ReadonlyObject): V;
  problem?(ctx: ComponentContext, value: V): string | null;
  generate(ctx: ComponentContext, value: V, prev: ReadonlyObject | null): ComponentOutput;
  readonly form: ComponentType<ComponentFormProps<V>>;
  /**
   * Comando que aplica a saída (padrão: `components.apply`). Pedido da L08 (21/10): os componentes de ESTADO
   * (Temporizador, Inventário, Loja/Deck) dão o `components.applyState`, que chama o `components.apply` DENTRO dele
   * (uma entrada de desfazer) e grava o que o `ComponentOutput` não cobre.
   */
  readonly command?: DocCommand<ApplyComponentArgs>;
}

/** Um componente qualquer (o registro guarda sem o tipo dos valores). */
export type AnyComponentDef = ComponentDef<unknown>;

/** Define um componente (só ajuda a inferência; o registro guarda como `AnyComponentDef`). */
export function defineComponent<V>(def: ComponentDef<V>): AnyComponentDef {
  return def as unknown as AnyComponentDef;
}

/** Módulo `src/components/<tipo>/component.tsx`. */
export interface ComponentModule {
  COMPONENT?: AnyComponentDef;
}
