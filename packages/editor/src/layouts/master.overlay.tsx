/**
 * Exibir › **Slide Mestre** (`view.master` — V05, docs/PLANO_F5.md; EDITOR §12.3): os LAYOUTS DE JOGO do
 * projeto, como o Modo de Exibição Slide Mestre do PowerPoint — a lista dos layouts à esquerda (miniatura =
 * a fala de exemplo de cada um), o layout no palco no meio e as propriedades à direita. Mudar a caixa aqui
 * = UMA edição (uma entrada de desfazer; só o `project.json` muda) que vale para TODAS as falas que usam o
 * layout. "Prévia" mostra a fala de exemplo do comportamento do layout com a máquina de escrever e as
 * entradas TOCANDO (o que o jogador veria).
 *
 * Faixa própria da janela: Novo layout, Inserir modelo ▾ (a galeria dos 11 estilos + a Caixa padrão),
 * Duplicar, Excluir…, Desfazer/Refazer, Editar/Prévia, Reproduzir e Fechar. Teclado: Ctrl+Z/Ctrl+Y, Delete
 * (objeto), setas (mover 1 pt; Shift, 10 pt), Esc (tira a seleção; de novo, fecha). Modal enquanto aberta
 * (os atalhos do slide por trás param).
 *
 * Contorno documentado (pedido 2 no CONTRACT): o palco é o do próprio Slide Mestre (`MasterStage`), não o
 * `SlideCanvas` (preso ao slide ativo da seleção). As mensagens do store (recusas, avisos, a frase do alcance)
 * aparecem DENTRO da janela (`MasterMessage`): ela cobre a barra de status do editor.
 */
import {
  Button,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  Dropdown,
  Field,
  makeStyles,
  Menu,
  MenuItem,
  MenuList,
  MenuPopover,
  MenuTrigger,
  mergeClasses,
  MessageBar,
  MessageBarActions,
  MessageBarBody,
  Option,
  ToggleButton,
  tokens,
  Tooltip,
} from '@fluentui/react-components';
import { AddRegular } from '@fluentui/react-icons/svg/add';
import { ArrowRedoRegular } from '@fluentui/react-icons/svg/arrow-redo';
import { ArrowUndoRegular } from '@fluentui/react-icons/svg/arrow-undo';
import { CopyRegular } from '@fluentui/react-icons/svg/copy';
import { DeleteRegular } from '@fluentui/react-icons/svg/delete';
import { DismissRegular } from '@fluentui/react-icons/svg/dismiss';
import { EditRegular } from '@fluentui/react-icons/svg/edit';
import { EyeRegular } from '@fluentui/react-icons/svg/eye';
import { PlayRegular } from '@fluentui/react-icons/svg/play';
import { SlideLayoutRegular } from '@fluentui/react-icons/svg/slide-layout';
import { TextFontSizeRegular } from '@fluentui/react-icons/svg/text-font-size';
import type { LayoutDef, LayoutId, ObjectId } from '@vnbobo/format';
import { useEffect, useMemo, useState, type KeyboardEvent } from 'react';
import type { OverlayDef } from '../app/extensions.tsx';
import { useEditor, useEditorEnv } from '../app/env.tsx';
import { isTypingTarget } from '../commands-ui/shortcuts.ts';
import {
  createLayout,
  deleteLayout,
  duplicateLayout,
  newLayoutId,
  removeLayoutObjects,
  slidesShowing,
} from '../doc/commands/layouts.ts';
import { transformObjects } from '../doc/commands/objects.ts';
import type { EditorDoc } from '../doc/model.ts';
import type { EditorStore } from '../doc/store.ts';
import { layoutSlideId } from '../doc/slide-view.ts';
import { openRefitAll } from '../speech/refit-all.ts';
import { SlideThumb } from '../thumbnails/SlideThumb.tsx';
import { GALLERY_MODELS } from '../../templates/layouts.ts';
import { BEHAVIOR_LABELS } from './layouts.ribbon.tsx';
import { MasterPanel } from './MasterPanel.tsx';
import { MasterStage } from './MasterStage.tsx';
import { cachedLayoutSample } from './sample.ts';
import { closeMaster, masterView, type MasterView } from './state.ts';

const useStyles = makeStyles({
  root: {
    position: 'fixed',
    inset: '0',
    zIndex: 900,
    display: 'flex',
    flexDirection: 'column',
    backgroundColor: tokens.colorNeutralBackground2,
    fontSize: tokens.fontSizeBase200,
  },
  bar: {
    display: 'flex',
    alignItems: 'center',
    gap: '4px',
    padding: '4px 8px',
    flexWrap: 'wrap',
    backgroundColor: tokens.colorNeutralBackground1,
    borderBottom: `1px solid ${tokens.colorNeutralStroke2}`,
  },
  title: { fontSize: tokens.fontSizeBase400, fontWeight: tokens.fontWeightSemibold, margin: '0 12px 0 4px' },
  spacer: { flex: 1 },
  body: { flex: 1, display: 'flex', minHeight: 0 },
  list: {
    width: '190px',
    flexShrink: 0,
    overflowY: 'auto',
    padding: '6px',
    display: 'flex',
    flexDirection: 'column',
    gap: '6px',
    borderRight: `1px solid ${tokens.colorNeutralStroke2}`,
    backgroundColor: tokens.colorNeutralBackground1,
  },
  item: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'stretch',
    gap: '2px',
    padding: '4px',
    height: 'auto',
    minWidth: 0,
    textAlign: 'left',
    fontWeight: tokens.fontWeightRegular,
  },
  itemActive: { outline: `2px solid ${tokens.colorBrandStroke1}`, backgroundColor: tokens.colorBrandBackground2 },
  thumb: {
    position: 'relative',
    display: 'block',
    overflow: 'hidden',
    flexShrink: 0,
    border: `1px solid ${tokens.colorNeutralStroke2}`,
    backgroundColor: '#000',
  },
  itemName: {
    fontWeight: tokens.fontWeightSemibold,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  itemHint: { color: tokens.colorNeutralForeground3 },
  empty: {
    flex: 1,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '24px',
    textAlign: 'center',
  },
  galleryHint: {
    color: tokens.colorNeutralForeground3,
    fontSize: tokens.fontSizeBase100,
    whiteSpace: 'normal',
    maxWidth: '320px',
  },
  coarse: { '@media (pointer: coarse)': { minHeight: '44px', minWidth: '44px' } },
  // a galeria tem 12 modelos (~1.100 px): numa tela de notebook (1366×768, 1280×720) os de baixo ficavam fora da
  // janela, sem rolagem, e a roda rolava o documento por trás (V08). A lista rola dentro da altura que cabe
  // (`autoSize` do Fluent; este teto vale até o posicionamento medir)
  gallery: { maxHeight: 'calc(100vh - 48px)', overflowY: 'auto', overscrollBehavior: 'contain' },
  // a mensagem do store numa faixa EMBAIXO da janela (no fluxo, não por cima): a janela cobre a barra de status do
  // editor; por cima do painel ela tapava os campos de baixo (V08: depois de reestilizar 725 falas, "Mudou também
  // 737 slides…" ficava sobre o Tamanho da fonte e engolia o clique até alguém fechar a mensagem)
  message: {
    flexShrink: 0,
    padding: '4px 8px',
    borderTop: `1px solid ${tokens.colorNeutralStroke2}`,
    backgroundColor: tokens.colorNeutralBackground1,
  },
});

const THUMB_W = 172;

function MasterWindow({ view }: { view: MasterView }) {
  const env = useEditorEnv();
  const styles = useStyles();
  const doc = useEditor((s) => s.doc);
  const canUndo = useEditor((s) => s.canUndo());
  const canRedo = useEditor((s) => s.canRedo());
  useEffect(() => env.store.getState().openModal('layouts.master'), [env]);
  const layouts = doc?.project.layouts ?? [];
  const [current, setCurrent] = useState<LayoutId | null>(view.layout);
  const layout: LayoutDef | null = layouts.find((l) => l.id === current) ?? layouts[0] ?? null;
  const [selected, setSelected] = useState<readonly ObjectId[]>(view.object ? [view.object] : []);
  const [mode, setMode] = useState<'edit' | 'preview'>('edit');
  const [playToken, setPlayToken] = useState(0);
  const [deleting, setDeleting] = useState(false);
  // a seleção acompanha o documento (desfazer, excluir): só objetos que existem no layout mostrado
  const live = useMemo(() => {
    const ids = new Set<ObjectId>();
    for (const o of layout?.objects ?? []) ids.add(o.id);
    return selected.filter((id) => ids.has(id));
  }, [layout, selected]);
  const close = (): void => closeMaster(env.store);
  if (!doc) return null;
  const st = env.store.getState;

  const choose = (id: LayoutId): void => {
    setCurrent(id);
    setSelected([]);
  };

  const create = (model?: string): void => {
    const hint = model ?? 'fala';
    const id = newLayoutId(doc.project, hint);
    if (st().dispatch(createLayout, { id, ...(model ? { model } : {}) })) choose(id);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (e.defaultPrevented || isTypingTarget(e.target)) return;
    // menus, listas e janelas abertos DENTRO do Slide Mestre (portais do Fluent: o evento sobe até aqui) cuidam
    // das próprias teclas — o Esc fecha o menu, não o Slide Mestre
    const from = e.target instanceof Element ? e.target : null;
    const inner = from?.closest('[role="menu"], [role="listbox"], [role="dialog"], [role="alertdialog"]');
    if (inner && !inner.hasAttribute('data-master-window') && !inner.hasAttribute('data-master-objects')) return;
    const k = e.key;
    const ctrl = e.ctrlKey || e.metaKey;
    if (ctrl && (k === 'z' || k === 'Z') && !e.shiftKey) {
      e.preventDefault();
      st().undo();
      return;
    }
    if (ctrl && (k === 'y' || k === 'Y' || ((k === 'z' || k === 'Z') && e.shiftKey))) {
      e.preventDefault();
      st().redo();
      return;
    }
    if (k === 'Escape') {
      e.preventDefault();
      if (live.length) setSelected([]);
      else close();
      return;
    }
    // W17 (erick-07): Ctrl+A seleciona TODOS os objetos do layout (como no modo Normal e no PowerPoint) — antes o
    // navegador selecionava o texto da página e só a caixa clicada continuava selecionada
    if (ctrl && (k === 'a' || k === 'A') && !e.shiftKey && !e.altKey) {
      e.preventDefault();
      if (layout && mode === 'edit') setSelected((layout.objects ?? []).map((o) => o.id));
      return;
    }
    if (!layout || mode !== 'edit' || !live.length) return;
    // Delete e setas são dos OBJETOS só com o foco no palco ou na lista de objetos (num menu/caixa de seleção do
    // painel, as setas navegam as opções)
    const at = e.target instanceof Element ? e.target : null;
    if (!at?.closest('[data-master-stage], [data-master-object]')) return;
    if (k === 'Delete' || k === 'Backspace') {
      e.preventDefault();
      if (st().dispatch(removeLayoutObjects, { layout: layout.id, ids: live })) setSelected([]);
      return;
    }
    const step = e.shiftKey ? 10 : 1;
    const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[k];
    if (!d) return;
    e.preventDefault();
    const items = live.flatMap((id) => {
      const o = layout.objects?.find((x) => x.id === id);
      return o ? [{ id, x: o.x + (d[0] as number), y: o.y + (d[1] as number) }] : [];
    });
    st().dispatch(
      transformObjects,
      { slide: layoutSlideId(layout.id), items, label: 'Mover objeto do layout' },
      { coalesceKey: `master:nudge:${live.join(',')}` },
    );
  };

  return (
    <div
      className={styles.root}
      role="dialog"
      aria-modal="true"
      aria-label="Slide Mestre"
      onKeyDown={onKeyDown}
      data-master-window={layout?.id ?? ''}
    >
      <div className={styles.bar} role="toolbar" aria-label="Slide Mestre">
        <SlideLayoutRegular fontSize={20} />
        <span className={styles.title}>Slide Mestre</span>
        <Button size="small" className={styles.coarse} icon={<AddRegular />} onClick={() => create()} data-master-new>
          Novo layout
        </Button>
        <Menu positioning={{ autoSize: 'height' }}>
          <MenuTrigger disableButtonEnhancement>
            <Button size="small" className={styles.coarse} icon={<SlideLayoutRegular />} data-master-gallery>
              Inserir modelo ▾
            </Button>
          </MenuTrigger>
          <MenuPopover className={styles.gallery} data-master-gallery-list>
            <MenuList>
              {GALLERY_MODELS.map((m) => (
                <MenuItem
                  key={m.id}
                  className={styles.coarse}
                  onClick={() => create(m.id)}
                  data-model={m.id}
                  secondaryContent={BEHAVIOR_LABELS[m.behavior]}
                >
                  <div>
                    <div>{m.name}</div>
                    <div className={styles.galleryHint}>{m.description}</div>
                  </div>
                </MenuItem>
              ))}
            </MenuList>
          </MenuPopover>
        </Menu>
        <Button
          size="small"
          className={styles.coarse}
          icon={<CopyRegular />}
          disabled={!layout}
          onClick={() => {
            if (!layout) return;
            const id = newLayoutId(doc.project, `${layout.id}-copia`);
            if (st().dispatch(duplicateLayout, { layout: layout.id, id })) choose(id);
          }}
          data-master-duplicate
        >
          Duplicar
        </Button>
        <Button
          size="small"
          className={styles.coarse}
          icon={<DeleteRegular />}
          disabled={!layout}
          onClick={() => setDeleting(true)}
          data-master-delete-layout
        >
          Excluir…
        </Button>
        <Tooltip content="Desfazer (Ctrl+Z)" relationship="label" withArrow>
          <Button
            size="small"
            className={styles.coarse}
            icon={<ArrowUndoRegular />}
            disabled={!canUndo}
            onClick={() => st().undo()}
          />
        </Tooltip>
        <Tooltip content="Refazer (Ctrl+Y)" relationship="label" withArrow>
          <Button
            size="small"
            className={styles.coarse}
            icon={<ArrowRedoRegular />}
            disabled={!canRedo}
            onClick={() => st().redo()}
          />
        </Tooltip>
        <ToggleButton
          size="small"
          className={styles.coarse}
          icon={<EditRegular />}
          checked={mode === 'edit'}
          onClick={() => setMode('edit')}
          data-master-mode="edit"
        >
          Editar
        </ToggleButton>
        <ToggleButton
          size="small"
          className={styles.coarse}
          icon={<EyeRegular />}
          checked={mode === 'preview'}
          disabled={!layout}
          onClick={() => {
            setMode('preview');
            setPlayToken((n) => n + 1);
          }}
          data-master-mode="preview"
        >
          Prévia com fala de exemplo
        </ToggleButton>
        {mode === 'preview' ? (
          <Button
            size="small"
            className={styles.coarse}
            icon={<PlayRegular />}
            onClick={() => setPlayToken((n) => n + 1)}
            data-master-play
          >
            Reproduzir
          </Button>
        ) : null}
        {/* V08 (B.4): depois de mudar a fonte/o tamanho/a caixa, as falas guardam o ajuste do estilo de antes */}
        <Tooltip
          content="Mede de novo as falas deste layout na caixa nova e reduz só o texto das que não cabem."
          relationship="description"
          withArrow
        >
          <Button
            size="small"
            className={styles.coarse}
            icon={<TextFontSizeRegular />}
            disabled={!layout}
            onClick={() => layout && openRefitAll(env.store, layout.id)}
            data-master-refit
          >
            Reajustar o texto das falas…
          </Button>
        </Tooltip>
        <span className={styles.spacer} />
        <Button
          appearance="primary"
          size="small"
          className={styles.coarse}
          icon={<DismissRegular />}
          onClick={close}
          data-master-close
        >
          Fechar Slide Mestre
        </Button>
      </div>
      <div className={styles.body}>
        <nav className={styles.list} aria-label="Layouts de jogo">
          {layouts.map((l) => (
            <LayoutItem key={l.id} doc={doc} layout={l} active={l.id === layout?.id} onClick={() => choose(l.id)} />
          ))}
        </nav>
        {layout ? (
          <>
            <MasterStage
              doc={doc}
              layout={layout}
              mode={mode}
              selected={live}
              onSelect={setSelected}
              playToken={playToken}
            />
            <MasterPanel doc={doc} layout={layout} selected={live} onSelect={setSelected} />
          </>
        ) : (
          <div className={styles.empty}>
            Este projeto ainda não tem layouts de jogo. Crie um com Novo layout ou escolha um estilo em Inserir modelo.
          </div>
        )}
      </div>
      <MasterMessage />
      {deleting && layout ? (
        <DeleteLayoutDialog
          doc={doc}
          layout={layout}
          onClose={(done) => {
            setDeleting(false);
            if (done) setCurrent(null);
          }}
        />
      ) : null}
    </div>
  );
}

/**
 * A ÚLTIMA mensagem do store DENTRO do Slide Mestre: a janela cobre a barra de status do editor, e sem isto as
 * recusas (excluir o objeto que uma ação cita, valores inválidos, "Espere o projeto terminar de carregar…"), os
 * avisos ("N falas ficaram sem layout") e a frase do ALCANCE da V02 ("Mudou também N slides…" — PLANO_F5 regra
 * 7: o alcance dito no MESMO gesto) ficavam escondidos. Com o botão da ação quando a mensagem traz uma e o ✕;
 * o leitor de tela anuncia (`aria-live`).
 */
function MasterMessage() {
  const env = useEditorEnv();
  const styles = useStyles();
  const last = useEditor((s) => s.messages[s.messages.length - 1] ?? null);
  if (!last) return null;
  const st = env.store.getState;
  return (
    <div className={styles.message} data-master-message={last.level} aria-live="polite">
      <MessageBar intent={last.level === 'error' ? 'error' : last.level === 'warning' ? 'warning' : 'info'}>
        <MessageBarBody>{last.text}</MessageBarBody>
        <MessageBarActions
          containerAction={
            <Button
              appearance="transparent"
              size="small"
              className={styles.coarse}
              aria-label="Fechar mensagem"
              onClick={() => st().dismiss(last.id)}
            >
              ✕
            </Button>
          }
        >
          {last.action ? (
            <Button
              size="small"
              className={styles.coarse}
              data-master-message-action
              onClick={() => st().runMessageAction(last.id)}
            >
              {last.action.label}
            </Button>
          ) : null}
        </MessageBarActions>
      </MessageBar>
    </div>
  );
}

function LayoutItem({
  doc,
  layout,
  active,
  onClick,
}: {
  doc: EditorDoc;
  layout: LayoutDef;
  active: boolean;
  onClick(): void;
}) {
  const styles = useStyles();
  const sample = cachedLayoutSample(doc.project, layout);
  const users = slidesShowing(doc, layout.id).length;
  return (
    <Button
      appearance="subtle"
      className={mergeClasses(styles.item, active && styles.itemActive)}
      onClick={onClick}
      aria-pressed={active}
      data-master-layout={layout.id}
    >
      <span
        className={styles.thumb}
        style={{
          width: `${THUMB_W}px`,
          height: `${Math.round((THUMB_W * doc.project.stage.h) / doc.project.stage.w)}px`,
        }}
      >
        <SlideThumb slide={sample.slide} stage={doc.project.stage} fonts={doc.project.fonts} width={THUMB_W} />
      </span>
      <span className={styles.itemName}>{layout.name}</span>
      <span className={styles.itemHint}>
        {BEHAVIOR_LABELS[layout.behavior ?? 'adv']}
        {users ? ` · ${users === 1 ? '1 slide' : `${users} slides`}` : ''}
      </span>
    </Button>
  );
}

function DeleteLayoutDialog({
  doc,
  layout,
  onClose,
}: {
  doc: EditorDoc;
  layout: LayoutDef;
  onClose(done: boolean): void;
}) {
  const env = useEditorEnv();
  const styles = useStyles();
  const others = (doc.project.layouts ?? []).filter((l) => l.id !== layout.id);
  const [replacement, setReplacement] = useState<string>(others[0]?.id ?? '');
  const users = slidesShowing(doc, layout.id).length;
  const confirm = (): void => {
    const done = env.store.getState().dispatch(deleteLayout, { layout: layout.id, replacement: replacement || null });
    onClose(done);
  };
  return (
    <Dialog open modalType="modal" onOpenChange={(_, d) => (d.open ? undefined : onClose(false))}>
      <DialogSurface aria-label="Excluir layout">
        <DialogBody>
          <DialogTitle>{`Excluir o layout "${layout.name}"`}</DialogTitle>
          <DialogContent>
            {users ? (
              <Field label={`${users === 1 ? '1 slide usa' : `${users} slides usam`} este layout. Eles passam a usar:`}>
                <Dropdown
                  className={styles.coarse}
                  value={others.find((l) => l.id === replacement)?.name ?? 'Nenhum (a fala não aparece)'}
                  selectedOptions={[replacement]}
                  onOptionSelect={(_, d) => setReplacement(d.optionValue ?? '')}
                  data-delete-replacement
                >
                  {others.map((l) => (
                    <Option key={l.id} value={l.id} text={l.name}>
                      {l.name}
                    </Option>
                  ))}
                  <Option value="" text="Nenhum (a fala não aparece)">
                    Nenhum (a fala não aparece)
                  </Option>
                </Dropdown>
              </Field>
            ) : (
              <span>Nenhum slide usa este layout.</span>
            )}
          </DialogContent>
          <DialogActions>
            <Button
              appearance="primary"
              className={styles.coarse}
              onClick={confirm}
              data-testid="delete-layout-confirm"
            >
              Excluir
            </Button>
            <Button className={styles.coarse} onClick={() => onClose(false)}>
              Cancelar
            </Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}

/** Pendura os ganchos de diagnóstico (`test-hooks.ts`) quando o gancho de teste do app existe (e2e no Edge). */
function exposeTestHooks(store: EditorStore): void {
  const w = globalThis as { __vnboboEditor?: Record<string, unknown> };
  const hook = w.__vnboboEditor;
  if (!hook || hook['store'] !== store || hook['layouts']) return;
  void import('./test-hooks.ts').then((m) => {
    if (!hook['layouts']) hook['layouts'] = m.layoutsTestHooks(store);
  });
}

function MasterOverlay() {
  const env = useEditorEnv();
  useEffect(() => exposeTestHooks(env.store), [env.store]);
  const view = useEditor((s) => masterView(s.view));
  return view ? <MasterWindow key={`${view.layout}:${view.object}`} view={view} /> : null;
}

export const OVERLAYS: readonly OverlayDef[] = [{ id: 'layouts.master', order: 30, component: MasterOverlay }];
