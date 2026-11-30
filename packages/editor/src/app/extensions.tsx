/**
 * Pontos de extensão da JANELA (dono: E03; docs/EDITOR.md §4.4), no mesmo molde dos comandos,
 * controles e menus — cada tarefa entrega num arquivo SEU, recolhido por `import.meta.glob`, sem
 * editar App.tsx/Shell.tsx:
 *
 * - **Sobreposições** (`src/<área>/<nome>.overlay.tsx` exportando `OVERLAYS`): janelas e camadas
 *   por cima da janela inteira — Localizar/Substituir (E04), Configurações de Ação e Link (E11),
 *   Salvar como/Fechar (E02), prévia F5 e QR (E12). O componente decide quando aparece (lê o
 *   store) e, enquanto é MODAL, chama `store.openModal(id)` (o "fechar" volta no cleanup): os
 *   atalhos do documento param de valer sozinhos (`shortcuts.ts`).
 * - **Abas da área inferior** (`src/<área>/<nome>.bottom.tsx` exportando `BOTTOM_PANES`): ao
 *   lado das Anotações — o Painel de Fala v0 (E15) e, na F5, o Painel de Fala.
 * - **Itens da barra de status** (`src/<área>/<nome>.status.tsx` exportando `STATUS_ITEMS` — F5,
 *   W9): pedaços SEMPRE à vista na barra — o seletor de alcance da V02 ("Aplicar a: Só nesta fala ▾",
 *   PLANO_F5 regra 7). `start` = logo depois dos avisos (à esquerda); `end` = antes de "Anotações".
 *   O componente lê o store pelos ganchos (`useEditor`) e decide o que mostrar; alvo ≥ 44 px com toque.
 */
import { makeStyles, Tab, TabList, tokens, useTooltipVisibility } from '@fluentui/react-components';
import { useLayoutEffect, useRef, type ComponentType } from 'react';
import { NotesPane } from '../panes/NotesPane.tsx';
import { collectContributions, withoutServerOnly } from './collect.ts';
import { useEditor, useEditorEnv } from './env.tsx';

export interface OverlayDef {
  /** ID estável (`find.dialog`, `preview.player`). */
  readonly id: string;
  /** Ordem de empilhamento (maior por cima). */
  readonly order: number;
  readonly component: ComponentType;
  /** W20: só com o servidor do VNbobo (o modo site descarta — `collect.ts`). */
  readonly needsServer?: boolean;
}

export interface BottomPaneDef {
  /** ID estável (`notes`, `speech`). */
  readonly id: string;
  /** Rótulo da aba ("Anotações", "Fala"). */
  readonly title: string;
  /** Ordem da aba (Anotações = 0). */
  readonly order: number;
  readonly component: ComponentType;
}

/**
 * Seções de Arquivo › **Opções** de outras tarefas (`src/<área>/<nome>.options.tsx` exportando
 * `OPTION_SECTIONS`) — ex. "Salvar" (salvamento automático) do E02. A janela (E03,
 * `preferences.overlay.tsx`) mostra Geral, Personalizar Faixa de Opções e Teclado e, depois, estas.
 * A seção guarda o que o usuário mudou e registra em `onCommit` o que fazer no OK (Cancelar
 * descarta). A seção só existe com a janela aberta: monta a cada abertura e o registro vale até ela
 * fechar.
 */
export interface OptionSectionProps {
  /**
   * Registra o que fazer no OK (Cancelar/Esc não chamam). Estável; devolve o cancelamento — o jeito
   * certo é `useEffect(() => onCommit(fn), [fn])` (registro num efeito ou de layout, com a função
   * estável ou lendo o rascunho por `ref`). A mesma função registrada de novo não duplica.
   */
  onCommit(fn: () => void): () => void;
}

export interface OptionSectionDef {
  readonly id: string;
  /** Título da seção ("Salvar"). */
  readonly title: string;
  readonly order: number;
  readonly component: ComponentType<OptionSectionProps>;
  /** W20: só com o servidor do VNbobo. */
  readonly needsServer?: boolean;
}

/** Um pedaço da barra de status (F5). */
export interface StatusItemDef {
  /** ID estável (`link.scope`). */
  readonly id: string;
  readonly order: number;
  /** `start`: depois dos avisos; `end`: antes de "Anotações". */
  readonly side: 'start' | 'end';
  readonly component: ComponentType;
  /** W20: só com o servidor do VNbobo. */
  readonly needsServer?: boolean;
}

/** Módulo `src/<área>/<nome>.status.tsx`. */
export interface StatusItemsModule {
  readonly STATUS_ITEMS: readonly StatusItemDef[];
}

/** Itens da barra de status das tarefas (na ordem; ID repetido = erro). */
export function statusItemDefs(): StatusItemDef[] {
  return collectContributions<StatusItemDef>(
    import.meta.glob('../**/*.status.tsx', { eager: true }),
    'STATUS_ITEMS',
    'Barra de status',
  );
}

/** Seções de Opções das tarefas, na ordem. */
export function optionSectionDefs(): OptionSectionDef[] {
  const modules = import.meta.glob<{ OPTION_SECTIONS: readonly OptionSectionDef[] }>('../**/*.options.tsx', {
    eager: true,
  });
  return withoutServerOnly(
    Object.keys(modules)
      .sort()
      .flatMap((k) => modules[k]?.OPTION_SECTIONS ?? []),
  ).sort((a, b) => a.order - b.order);
}

/** Sobreposições de todas as tarefas, na ordem de empilhamento. */
export function overlayDefs(): OverlayDef[] {
  const modules = import.meta.glob<{ OVERLAYS: readonly OverlayDef[] }>('../**/*.overlay.tsx', { eager: true });
  return withoutServerOnly(
    Object.keys(modules)
      .sort()
      .flatMap((k) => modules[k]?.OVERLAYS ?? []),
  ).sort((a, b) => a.order - b.order);
}

/** Abas da área inferior: as Anotações + as das tarefas. */
export function bottomPaneDefs(): BottomPaneDef[] {
  const modules = import.meta.glob<{ BOTTOM_PANES: readonly BottomPaneDef[] }>('../**/*.bottom.tsx', { eager: true });
  const fromTasks = Object.keys(modules)
    .sort()
    .flatMap((k) => modules[k]?.BOTTOM_PANES ?? []);
  return [{ id: 'notes', title: 'Anotações', order: 0, component: NotesPane }, ...fromTasks].sort(
    (a, b) => a.order - b.order,
  );
}

/**
 * Uma janela MODAL abriu (`view.modals` cresceu): fecha a dica (Tooltip do Fluent) que estiver aberta na faixa. A
 * dica aberta escuta o Esc na CAPTURA do documento e faz `preventDefault` — e as janelas do Fluent ignoram um Esc
 * já tratado: o 1º Esc de QUALQUER janela aberta pelo teclado com o mouse parado sobre um botão só fechava a dica
 * (pendência da onda A, pedido 5 do E11 — correção geral no lugar do `closeOnEscape` de cada janela).
 */
export function TooltipGuard() {
  const tooltips = useTooltipVisibility();
  const modals = useEditor((s) => s.view.modals.length);
  const before = useRef(modals);
  useLayoutEffect(() => {
    if (modals > before.current) tooltips.visibleTooltip?.hide();
    before.current = modals;
  }, [modals, tooltips]);
  return null;
}

/** Monta todas as sobreposições (cada uma decide se aparece). */
export function Overlays({ defs }: { defs: readonly OverlayDef[] }) {
  return (
    <>
      <TooltipGuard />
      {defs.map((d) => (
        <d.component key={d.id} />
      ))}
    </>
  );
}

const useStyles = makeStyles({
  area: { height: '100%', display: 'flex', flexDirection: 'column', backgroundColor: '#FFFFFF' },
  tabs: { borderBottom: `1px solid ${tokens.colorNeutralStroke2}`, minHeight: '28px' },
  body: { flexGrow: 1, minHeight: 0 },
});

/** Visão: aba ativa da área inferior (`view.ext.bottom`). */
export const BOTTOM_EXT = 'bottom';

/** Área inferior do palco: só as Anotações (como hoje) ou abas, quando uma tarefa contribui. */
export function BottomArea({ defs }: { defs: readonly BottomPaneDef[] }) {
  const env = useEditorEnv();
  const styles = useStyles();
  const active = useEditor((s) => s.view.ext[BOTTOM_EXT]);
  const current = defs.find((d) => d.id === active) ?? defs[0];
  if (!current) return null;
  const Body = current.component;
  if (defs.length === 1) return <Body />;
  return (
    <div className={styles.area}>
      <TabList
        className={styles.tabs}
        size="small"
        selectedValue={current.id}
        onTabSelect={(_, d) => env.store.getState().setViewExt(BOTTOM_EXT, d.value)}
        aria-label="Área abaixo do slide"
      >
        {defs.map((d) => (
          <Tab key={d.id} value={d.id}>
            {d.title}
          </Tab>
        ))}
      </TabList>
      <div className={styles.body}>
        <Body />
      </div>
    </div>
  );
}
