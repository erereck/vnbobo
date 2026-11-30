/**
 * Janela do editor (docs/EDITOR.md §3.1): barra de título com Acesso Rápido e Pesquisar (lista
 * suspensa), faixa de opções, miniaturas | palco + anotações | painel de tarefas, barra de status.
 * Painéis redimensionáveis (react-resizable-panels; tamanhos em px) com o LAYOUT LEMBRADO no
 * navegador (`preferences.ts`): os painéis laterais e as Anotações guardam o tamanho em px quando a
 * pessoa arrasta, e mantêm esse tamanho ao recolher a faixa (Ctrl+F1), trocar de aba, mostrar/
 * esconder painéis e reabrir a janela. A área inferior (Anotações) aceita abas de outras tarefas
 * (`extensions.tsx`). Botão direito abre os menus de contexto (`menus/ContextMenu.tsx`); Alt mostra
 * as KeyTips (`ribbon/KeyTips.tsx`).
 */
import { makeStyles, tokens } from '@fluentui/react-components';
import { memo, useLayoutEffect, useMemo, useRef } from 'react';
import { Group, Panel, Separator, usePanelRef, type PanelSize } from 'react-resizable-panels';
import { SlideCanvas } from '../canvas/SlideCanvas.tsx';
import type { UiCommandRegistry } from '../commands-ui/registry.ts';
import type { RibbonControlRegistry } from '../ribbon/controls.ts';
import { TaskPane } from '../panes/TaskPane.tsx';
import { KeyTipLayer } from '../ribbon/KeyTips.tsx';
import { CommandButton, Ribbon } from '../ribbon/Ribbon.tsx';
import { SearchBox } from '../ribbon/SearchBox.tsx';
import { QUICK_ACCESS, QUICK_ACCESS_WHEN } from '../ribbon/tabs.ts';
import { StatusBar } from '../status/StatusBar.tsx';
import { ThumbnailPane } from '../thumbnails/ThumbnailPane.tsx';
import { useEditor, useEditorEnv } from './env.tsx';
import { BottomArea, bottomPaneDefs } from './extensions.tsx';
import { ContextMenuHost, handleContextMenu } from './menus/ContextMenu.tsx';
import { loadPrefs, savePrefs, type PanelSizes } from './preferences.ts';
import { OFFICE_COLORS } from './theme.ts';

/** Tamanhos iniciais (px) quando a pessoa ainda não arrastou nada. */
export const DEFAULT_PANEL_SIZES: Required<PanelSizes> = { thumbnails: 230, notes: 80, task: 300 };

const useStyles = makeStyles({
  shell: {
    position: 'relative',
    display: 'flex',
    flexDirection: 'column',
    height: '100%',
    width: '100%',
    overflow: 'hidden',
    backgroundColor: OFFICE_COLORS.workspace,
  },
  titleBar: {
    display: 'flex',
    alignItems: 'center',
    gap: '4px',
    height: '34px',
    padding: '0 8px',
    backgroundColor: OFFICE_COLORS.titleBar,
    fontSize: tokens.fontSizeBase200,
  },
  // o Acesso Rápido não encolhe nem quebra linha ("Do Começo" saía em duas linhas cortadas a 800 px):
  // quem encolhe é o título (reticências)
  quickAccess: {
    display: 'flex',
    alignItems: 'center',
    gap: '4px',
    flexShrink: 0,
    '& button': { whiteSpace: 'nowrap' },
  },
  title: {
    flexGrow: 1,
    minWidth: 0,
    textAlign: 'center',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  main: { flexGrow: 1, minHeight: 0, display: 'flex' },
  separator: {
    width: '4px',
    backgroundColor: OFFICE_COLORS.ribbonBorder,
    '&[data-separator="hover"], &[data-separator="active"]': { backgroundColor: tokens.colorBrandBackground },
  },
  separatorH: {
    height: '4px',
    backgroundColor: OFFICE_COLORS.ribbonBorder,
    '&[data-separator="hover"], &[data-separator="active"]': { backgroundColor: tokens.colorBrandBackground },
  },
});

const TitleBar = memo(function TitleBar({
  registry,
  controls,
}: {
  registry: UiCommandRegistry;
  controls: RibbonControlRegistry;
}) {
  const styles = useStyles();
  const env = useEditorEnv();
  const title = useEditor((s) => s.doc?.project.title ?? 'VNbobo');
  const label = useEditor((s) => s.sourceLabel);
  const dirty = useEditor((s) => s.isDirty());
  // os itens condicionais (`QUICK_ACCESS_WHEN` — Reimportar do PowerPoint "em migração") só quando valem, só o ícone
  const quick = useEditor(() => QUICK_ACCESS.filter((id) => QUICK_ACCESS_WHEN[id]?.(env) ?? true).join(' '));
  return (
    <div className={styles.titleBar} data-keytip-scope="title">
      <div className={styles.quickAccess}>
        {quick.split(' ').map((id) => (
          <CommandButton
            key={id}
            registry={registry}
            id={id}
            keyTipId={`qat:${id}`}
            iconOnly={id in QUICK_ACCESS_WHEN}
          />
        ))}
      </div>
      <div className={styles.title} data-testid="window-title">
        {title}
        {dirty ? ' •' : ''} — VNbobo{shownLabel(label, title) ? ` · ${shownLabel(label, title)}` : ''}
      </div>
      <SearchBox registry={registry} controls={controls} />
    </div>
  );
});

/**
 * Lembra o tamanho (px) dos painéis que a pessoa arrastou — e DEVOLVE esse tamanho quando o
 * conjunto de painéis muda (painel de tarefas ou Anotações aparecendo/sumindo): a biblioteca
 * reaplica o layout antigo daquele conjunto em PORCENTAGEM, e as miniaturas de 230 px salvas numa
 * janela de 1.600 px voltavam com 184 px numa de 1.280 (medido no Edge, `e2e/E03-window.ts`).
 */
function usePanelMemory() {
  const saved = useRef<Required<PanelSizes>>({ ...DEFAULT_PANEL_SIZES, ...loadPrefs().panels });
  const live = useRef<PanelSizes>({});
  const refs = { thumbnails: usePanelRef(), notes: usePanelRef(), task: usePanelRef() };
  const restore = (): void => {
    for (const k of ['thumbnails', 'notes', 'task'] as const) {
      const panel = refs[k].current;
      if (!panel) continue;
      const want = saved.current[k];
      try {
        if (Math.abs(panel.getSize().inPixels - want) > 0.5) panel.resize(want);
      } catch {
        // painel saindo da tela no meio da troca: o próximo quadro acerta
      }
    }
  };
  const onResize = (key: keyof PanelSizes) => (size: PanelSize) => {
    if (size.inPixels > 0) live.current[key] = Math.round(size.inPixels);
  };
  // só o que a PESSOA arrastou vira preferência (não o ajuste da janela nem a montagem)
  const onLayoutChanged =
    (keys: readonly (keyof PanelSizes)[]) => (_: unknown, meta: { isUserInteraction: boolean }) => {
      if (!meta.isUserInteraction) return;
      const patch: PanelSizes = {};
      for (const k of keys) {
        const v = live.current[k];
        if (v) patch[k] = saved.current[k] = v;
      }
      if (Object.keys(patch).length) savePrefs({ panels: patch });
    };
  return { saved: saved.current, refs, restore, onResize, onLayoutChanged };
}

/**
 * A janela. MEMORIZADA (propriedades estáveis do App): mudar o título, o "alterado" ou o perfil de
 * teclado não a redesenha inteira — cada parte assina o que mostra (os botões, o próprio estado e o
 * perfil; os painéis, a visão).
 */
export const Shell = memo(function Shell({
  registry,
  controls,
  onFile,
}: {
  registry: UiCommandRegistry;
  controls: RibbonControlRegistry;
  onFile: () => void;
}) {
  const env = useEditorEnv();
  const styles = useStyles();
  const notesVisible = useEditor((s) => s.view.notesVisible);
  const taskPane = useEditor((s) => s.view.taskPane);
  const panels = usePanelMemory();
  const taskOpen = taskPane !== null;
  // o conjunto de painéis mudou: os lembrados voltam ao tamanho em px (agora e no quadro seguinte,
  // depois de a biblioteca registrar o painel novo)
  useLayoutEffect(() => {
    panels.restore();
    const raf = requestAnimationFrame(panels.restore);
    return () => cancelAnimationFrame(raf);
    // (`restore` só lê refs: as dependências são o conjunto de painéis)
  }, [taskOpen, notesVisible]);
  // abas da área inferior: Anotações + as contribuídas (`*.bottom.tsx` — Fala v0 do E15)
  const bottom = useMemo(() => bottomPaneDefs(), []);
  return (
    <div
      className={styles.shell}
      data-testid="editor-shell"
      onContextMenu={(e) => handleContextMenu(e, env.store, registry)}
    >
      <TitleBar registry={registry} controls={controls} />
      <Ribbon registry={registry} controls={controls} onFile={onFile} />
      <div className={styles.main}>
        <Group
          orientation="horizontal"
          id="vnbobo-main"
          onLayoutChanged={panels.onLayoutChanged(['thumbnails', 'task'])}
        >
          <Panel
            id="panel-thumbnails"
            panelRef={panels.refs.thumbnails}
            defaultSize={panels.saved.thumbnails}
            minSize={120}
            maxSize={560}
            groupResizeBehavior="preserve-pixel-size"
            onResize={panels.onResize('thumbnails')}
          >
            <ThumbnailPane />
          </Panel>
          <Separator className={styles.separator} id="separator-thumbnails" />
          <Panel id="panel-center" minSize={320}>
            <Group orientation="vertical" id="vnbobo-center" onLayoutChanged={panels.onLayoutChanged(['notes'])}>
              <Panel id="panel-canvas" minSize={120}>
                <SlideCanvas />
              </Panel>
              {notesVisible ? (
                <>
                  <Separator className={styles.separatorH} id="separator-notes" />
                  <Panel
                    id="panel-notes"
                    panelRef={panels.refs.notes}
                    defaultSize={panels.saved.notes}
                    minSize={40}
                    maxSize={480}
                    groupResizeBehavior="preserve-pixel-size"
                    onResize={panels.onResize('notes')}
                  >
                    <BottomArea defs={bottom} />
                  </Panel>
                </>
              ) : null}
            </Group>
          </Panel>
          {taskPane ? (
            <>
              <Separator className={styles.separator} id="separator-task" />
              <Panel
                id="panel-task"
                panelRef={panels.refs.task}
                defaultSize={panels.saved.task}
                minSize={200}
                maxSize={640}
                groupResizeBehavior="preserve-pixel-size"
                onResize={panels.onResize('task')}
              >
                <TaskPane />
              </Panel>
            </>
          ) : null}
        </Group>
      </div>
      <StatusBar />
      <ContextMenuHost registry={registry} />
      <KeyTipLayer registry={registry} controls={controls} />
    </div>
  );
});

/** R1-07: o rótulo da origem sem repetir o título do projeto ("Título (neste navegador)" → "neste navegador"). */
export function shownLabel(label: string | null | undefined, title: string | null | undefined): string {
  if (!label) return '';
  if (!title || !label.startsWith(title)) return label;
  return label
    .slice(title.length)
    .trim()
    .replace(/^\((.*)\)$/, '$1');
}
