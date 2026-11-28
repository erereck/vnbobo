/**
 * Sobreposições do HUD DO CAPÍTULO (dono: L08 — docs/PLANO_F6.md L08; F6_DESENHO §D5.6):
 *
 * - **faixa amarela do Editar HUD** ("Você está editando o HUD do capítulo — ele aparece por cima de todos os slides do
 *   capítulo", botão **Fechar HUD**), presa ao topo do palco enquanto o slide ativo é o HUD;
 * - a janela do projeto **"em migração"**: criar o HUD é mudança ESTRUTURAL (a próxima importação regravaria as seções
 *   e o HUD sumiria) — explica e oferece **Concluir migração…** (a pergunta de sempre do Arquivo); concluída, o HUD é
 *   criado e o palco entra no Editar HUD;
 * - o vigia do **Mover para o HUD**: quando um Contador/Barra/Rótulo de Variável ENTRA num layout de jogo (por
 *   qualquer caminho — "Criar layout a partir da seleção…", o Slide Mestre), a mensagem do MESMO gesto diz "isto só
 *   aparece nos slides com este layout" com o botão **Mover para o HUD** (a mensagem do store aparece também DENTRO do
 *   Slide Mestre — `MasterMessage` da V05);
 * - o vigia da **seção do HUD**: o Novo Slide (Ctrl+M) com o HUD no palco põe o slide na seção oculta do HUD (fora da
 *   história); a mensagem do MESMO gesto avisa e oferece **Levar para a história** (contorno — Pedido 5 à L01);
 * - a entrada **HUD do Capítulo (aparece em TODOS os slides)** no **Slide Mestre** (onde um usuário de PowerPoint
 *   procura "algo em todos os slides"): CONTORNO até o pedido ao arquiteto do editor (um ponto de extensão na faixa da
 *   janela do Slide Mestre, que é da V05) — o botão é desenhado DENTRO da faixa da janela por um portal React
 *   (`[data-master-window] [role=toolbar]`); fecha o Slide Mestre e abre o Editar HUD do capítulo do slide ativo.
 */
import {
  Button,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  makeStyles,
  MessageBar,
  MessageBarActions,
  MessageBarBody,
  tokens,
} from '@fluentui/react-components';
import type { ChapterId, LayoutDef, LayoutId, ObjectId, SceneObject, SectionId, SlideId } from '@vnbobo/format';
import { LayerRegular } from '@fluentui/react-icons/svg/layer';
import { useEffect, useLayoutEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { uiConcludeMigration } from '../app/backstage/actions.ts';
import { useEditor, useEditorEnv } from '../app/env.tsx';
import type { OverlayDef } from '../app/extensions.tsx';
import { isHudMaterial } from '../commands-ui/hud.commands.ts';
import { moveLayoutObjectsToHud } from '../doc/commands/hud.ts';
import { moveSlides } from '../doc/commands/slides.ts';
import type { EditorDoc } from '../doc/model.ts';
import type { EditorStore } from '../doc/store.ts';
import { ioView } from '../io/view.ts';
import { closeMaster, masterView } from '../layouts/state.ts';
import { activeChapter, closeChapterHud, HUD_MIGRATE_VIEW, hudMigrateView, openChapterHud } from './actions.ts';
import {
  editingHud,
  HUD_CLOSE_LABEL,
  HUD_EDIT_BANNER,
  HUD_MIGRATING_TEXT,
  HUD_MOVE_HINT,
  HUD_MASTER_LABEL,
  HUD_MASTER_TIP,
  HUD_MOVE_LABEL,
  HUD_SECTION_SLIDE_HINT,
  HUD_TO_STORY_LABEL,
} from './model.ts';

const useStyles = makeStyles({
  band: { position: 'fixed', zIndex: 15, boxShadow: tokens.shadow4 },
  coarse: { minHeight: '32px' },
});

/** Retângulo do palco (`slide-canvas`) na tela, medido de novo quando muda. */
function useCanvasRect(epoch: unknown): DOMRect | null {
  const [rect, setRect] = useState<DOMRect | null>(null);
  useLayoutEffect(() => {
    const measure = (): void => {
      const el = document.querySelector<HTMLElement>('[data-testid="slide-canvas"]');
      const r = el?.getBoundingClientRect() ?? null;
      setRect((old) =>
        old && r && old.left === r.left && old.top === r.top && old.width === r.width && old.height === r.height
          ? old
          : r,
      );
    };
    measure();
    window.addEventListener('resize', measure);
    const el = document.querySelector('[data-testid="slide-canvas"]');
    const ro = typeof ResizeObserver === 'function' && el ? new ResizeObserver(measure) : null;
    if (el) ro?.observe(el);
    return () => {
      window.removeEventListener('resize', measure);
      ro?.disconnect();
    };
  }, [epoch]);
  return rect;
}

/** A faixa amarela do Editar HUD. */
function HudEditBand() {
  const env = useEditorEnv();
  const styles = useStyles();
  const editing = useEditor((s) => editingHud(s.doc, s.selection.slide));
  const mode = useEditor((s) => s.view.mode);
  const modal = useEditor((s) => s.view.modals.length > 0);
  const preview = useEditor((s) => s.view.preview !== null);
  const rect = useCanvasRect(editing?.id ?? null);
  if (!editing || modal || preview || mode !== 'normal' || !rect) return null;
  return (
    <div
      className={styles.band}
      style={{ left: rect.left, top: rect.top, ...(rect.width ? { width: rect.width } : {}) }}
      data-testid="hud-edit-band"
    >
      <MessageBar intent="warning" layout="singleline">
        <MessageBarBody>{HUD_EDIT_BANNER}</MessageBarBody>
        <MessageBarActions>
          <Button className={styles.coarse} appearance="primary" onClick={() => closeChapterHud(env)}>
            {HUD_CLOSE_LABEL}
          </Button>
        </MessageBarActions>
      </MessageBar>
    </div>
  );
}

/** A janela "em migração" (criar o HUD pede Concluir migração antes). */
function HudMigrateDialog() {
  const env = useEditorEnv();
  const styles = useStyles();
  const view = useEditor((s) => hudMigrateView(s.view));
  useEffect(() => (view ? env.store.getState().openModal('hud.migrate') : undefined), [env, view]);
  if (!view) return null;
  const close = (): void => env.store.getState().setViewExt(HUD_MIGRATE_VIEW, null);
  return (
    <Dialog open modalType="modal" onOpenChange={(_, d) => (d.open ? undefined : close())}>
      <DialogSurface aria-describedby="hud-migrate-text">
        <DialogBody>
          <DialogTitle>HUD do Capítulo</DialogTitle>
          <DialogContent id="hud-migrate-text">
            <MessageBar intent="info">
              <MessageBarBody>{HUD_MIGRATING_TEXT}</MessageBarBody>
            </MessageBar>
          </DialogContent>
          <DialogActions>
            <Button
              appearance="primary"
              className={styles.coarse}
              data-testid="hud-conclude"
              onClick={() => {
                const chapter: ChapterId = view.chapter;
                // a pergunta do Concluir migração é OUTRA janela modal: esta sai antes (a regra do Compactar falas)
                close();
                void uiConcludeMigration(env).then(() => {
                  if (!ioView(env.store.getState()).migrating) openChapterHud(env, { chapter });
                });
              }}
            >
              Concluir migração…
            </Button>
            <Button className={styles.coarse} onClick={close}>
              Cancelar
            </Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}

/** Objetos de TOPO de cada layout que podem ir para o HUD (Contador/Barra/Rótulo de Variável, ou grupo com um). */
export function layoutHudMaterial(layouts: readonly LayoutDef[] | undefined): Map<LayoutId, Set<ObjectId>> {
  const out = new Map<LayoutId, Set<ObjectId>>();
  for (const l of layouts ?? []) {
    const ids = new Set<ObjectId>();
    for (const o of (l.objects ?? []) as readonly SceneObject[]) if (isHudMaterial(o)) ids.add(o.id);
    if (ids.size) out.set(l.id, ids);
  }
  return out;
}

/**
 * O que ENTROU num layout entre dois documentos do MESMO projeto (Contador/Barra/Rótulo novos), por layout — ou `null`.
 * Abrir outro projeto, desfazer/refazer de layouts que já tinham o objeto: nada.
 */
export function newLayoutHudMaterial(
  before: EditorDoc | null,
  after: EditorDoc | null,
): { layout: LayoutId; ids: ObjectId[] } | null {
  if (!before || !after || before.project.id !== after.project.id) return null;
  if (before.project.layouts === after.project.layouts) return null;
  const was = layoutHudMaterial(before.project.layouts);
  for (const [layout, ids] of layoutHudMaterial(after.project.layouts)) {
    const old = was.get(layout) ?? new Set<ObjectId>();
    const fresh = [...ids].filter((id) => !old.has(id));
    if (fresh.length) return { layout, ids: fresh };
  }
  return null;
}

/** Liga o vigia (no mesmo turno do gesto: a dica entra na MESMA mensagem da entrada da história). */
export function watchLayoutCounters(store: EditorStore): () => void {
  return store.subscribe((s, prev) => {
    // só uma entrada NOVA da história (desfazer/refazer não criam: não oferece de novo — a pessoa já decidiu)
    if (s.doc === prev.doc || s.history.nextId <= prev.history.nextId) return;
    const found = newLayoutHudMaterial(prev.doc, s.doc);
    if (!found) return;
    const env = { store, source: null, assets: null };
    const chapter = activeChapter(env);
    if (!chapter) return;
    // presa à ENTRADA da história (`noteEntry`): a frase do alcance que o Slide Mestre junta depois, fora do quadro
    // (V05 — "Mudou também N slides…"), vai para o fim DESTA mensagem em vez de virar outra que esconderia o botão
    const entry = s.history.past[s.history.past.length - 1];
    const action = {
      label: HUD_MOVE_LABEL,
      command: moveLayoutObjectsToHud as never,
      args: { layout: found.layout, ids: found.ids, chapter },
    };
    // DEPOIS do despacho terminar (o comando ainda vai pôr os avisos dele — `ctx.warn` — na mensagem da entrada; a
    // dica com o botão entra NA MESMA mensagem, não numa outra que ficaria escondida atrás dela)
    queueMicrotask(() => {
      const st = store.getState();
      if (!entry || !st.noteEntry(entry.id, 'info', HUD_MOVE_HINT, action)) st.notify('info', HUD_MOVE_HINT, action);
    });
  });
}

/** Para onde um slide que caiu na seção do HUD volta: o fim da última seção da história do capítulo. */
export interface HudSectionSlides {
  readonly chapter: ChapterId;
  readonly ids: SlideId[];
  readonly to: { chapter: ChapterId; section: SectionId; index: number } | null;
}

/**
 * Slides (que não são o HUD) que ENTRARAM na seção do HUD de um capítulo entre dois documentos do MESMO projeto — o
 * Novo Slide (Ctrl+M) com o HUD no palco insere "depois do ativo", dentro da seção oculta do HUD, e o jogo passaria
 * do último slide da história para ele (achado do verificador da L08). `null` = nada.
 */
export function newSlidesInHudSection(before: EditorDoc | null, after: EditorDoc | null): HudSectionSlides | null {
  if (!before || !after || before.project.id !== after.project.id) return null;
  if (before.project.chapters === after.project.chapters) return null;
  for (const c of after.project.chapters) {
    const hud = c.hud?.slide;
    const sec = hud ? c.sections.find((s) => s.slides.includes(hud)) : undefined;
    if (!hud || !sec) continue;
    const was = before.project.chapters.find((x) => x.id === c.id)?.sections.find((s) => s.id === sec.id)?.slides;
    const fresh = sec.slides.filter((id) => id !== hud && !(was ?? []).includes(id));
    if (!fresh.length) continue;
    const story = [...c.sections].reverse().find((s) => s.id !== sec.id);
    return {
      chapter: c.id,
      ids: fresh,
      to: story ? { chapter: c.id, section: story.id, index: story.slides.length } : null,
    };
  }
  return null;
}

/**
 * Liga o vigia da seção do HUD: um gesto que põe slide na seção do HUD ganha, na MESMA mensagem, o aviso e o botão
 * **Levar para a história** (`slide.move` para o fim da história). Contorno até o pedido ao arquiteto do editor (L01:
 * o Novo Slide com o HUD ativo entrar depois do último slide da história — Pedido 5).
 */
export function watchHudSectionSlides(store: EditorStore): () => void {
  return store.subscribe((s, prev) => {
    if (s.doc === prev.doc || s.history.nextId <= prev.history.nextId) return;
    const found = newSlidesInHudSection(prev.doc, s.doc);
    if (!found) return;
    const entry = s.history.past[s.history.past.length - 1];
    const action = found.to
      ? { label: HUD_TO_STORY_LABEL, command: moveSlides as never, args: { ids: found.ids, to: found.to } }
      : undefined;
    queueMicrotask(() => {
      const st = store.getState();
      if (!entry || !st.noteEntry(entry.id, 'warning', HUD_SECTION_SLIDE_HINT, action))
        st.notify('warning', HUD_SECTION_SLIDE_HINT, action);
    });
  });
}

/** A faixa da janela do Slide Mestre (aberta), achada depois de ela montar. */
function useMasterToolbar(open: boolean): HTMLElement | null {
  const [el, setEl] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (!open || typeof document === 'undefined') {
      setEl(null);
      return;
    }
    const find = (): void => {
      const bar = document.querySelector<HTMLElement>('[data-master-window] [role="toolbar"]');
      setEl((old) => (old === bar ? old : bar));
    };
    find();
    // a janela monta no mesmo quadro (outra sobreposição): confere de novo depois dele
    const raf = typeof requestAnimationFrame === 'function' ? requestAnimationFrame(find) : 0;
    const t = setTimeout(find, 50);
    return () => {
      if (raf) cancelAnimationFrame(raf);
      clearTimeout(t);
    };
  }, [open]);
  return el;
}

/** **HUD do Capítulo (aparece em TODOS os slides)** na faixa do Slide Mestre (contorno — ver o topo). */
function MasterHudEntry() {
  const env = useEditorEnv();
  const styles = useStyles();
  const open = useEditor((s) => masterView(s.view) !== null);
  const bar = useMasterToolbar(open);
  if (!open || !bar) return null;
  return createPortal(
    <Button
      size="small"
      className={styles.coarse}
      icon={<LayerRegular />}
      title={HUD_MASTER_TIP}
      data-hud-master=""
      onClick={() => {
        closeMaster(env.store);
        void openChapterHud(env);
      }}
    >
      {HUD_MASTER_LABEL}
    </Button>,
    bar,
  );
}

/** Os vigias montados com a janela (sem desenhar nada). */
function LayoutCounterWatch() {
  const env = useEditorEnv();
  useEffect(() => watchLayoutCounters(env.store), [env.store]);
  useEffect(() => watchHudSectionSlides(env.store), [env.store]);
  return null;
}

export const OVERLAYS: readonly OverlayDef[] = [
  { id: 'hud.editBand', order: 12, component: HudEditBand },
  { id: 'hud.migrate', order: 40, component: HudMigrateDialog },
  { id: 'hud.layoutWatch', order: 0, component: LayoutCounterWatch },
  { id: 'hud.masterEntry', order: 61, component: MasterHudEntry },
];
