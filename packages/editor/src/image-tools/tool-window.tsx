/**
 * Janela das FERRAMENTAS DE IMAGEM (M1 — docs/PLANO_F7.md, docs/F7_DESENHO.md §14): **Remover Plano de Fundo** e
 * **Cor Transparente** com tolerância. Abre pela seção "Ferramentas de Imagem" do painel Formatar › Imagem
 * (`format-section.tsx`), pelo botão da faixa e pelo menu da imagem (`ui-commands.ts`, `menu-items.ts`) — TODOS atrás
 * de ganchos pedidos (CONTRACT, seção M1), como a A1: enquanto a F5 fecha, nada da M1 é recolhido pelo app.
 *
 * Remover Plano de Fundo, como no PowerPoint: a SUGESTÃO aparece sozinha (o que sai fica em xadrez — ou em rosa);
 * **Marcar Áreas para Manter / para Remover** (traços com o mouse ou o dedo; o mais novo vence; Ctrl+Z tira a
 * última marca), **Tolerância** (Automática pelo ruído do fundo, ou a escolhida), **Descartar Todas as Alterações**
 * e **Manter Alterações** (vira uma imagem nova — PNG com transparência — numa entrada de desfazer).
 * Cor Transparente: clicar na cor da imagem; tolerância; "Só a área ligada ao ponto clicado".
 *
 * Todo o trabalho de pixel roda no Worker (`client.ts`): a página só desenha a prévia que volta pronta. Num projeto
 * "em migração" o aviso aparece ANTES de aplicar (o Salvar vai pedir Concluir migração). Modal enquanto aberta.
 *
 * "Manter Alterações" só com o resultado À VISTA (fase `ready`): durante "Procurando o plano de fundo…" fica
 * desabilitado, e o aplicar ainda espera o cálculo em andamento e o que esperava na fila — o PNG gravado é sempre o
 * da ÚLTIMA marca. As "Definir Cor Transparente" exatas do objeto vão ao motor no `open` (`opsToBake`): a prévia
 * mostra o que o slide mostra e o PNG as leva.
 * No celular (800 × 360): alvos de toque ≥ 44 px; em tela baixa a prévia ocupa a altura que sobra.
 */
import {
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  makeStyles,
  mergeClasses,
  MessageBar,
  MessageBarBody,
  Slider,
  Spinner,
  Switch,
  ToggleButton,
  tokens,
} from '@fluentui/react-components';
import { ArrowUndoRegular } from '@fluentui/react-icons/svg/arrow-undo';
import { EraserRegular } from '@fluentui/react-icons/svg/eraser';
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import type { OverlayDef } from '../app/extensions.tsx';
import { useEditor, useEditorEnv } from '../app/env.tsx';
import { opsToBake, otherUses, type TransparentClrChange } from '../doc/commands/image-tools.ts';
import type { EditorStore } from '../doc/store.ts';
import { ioView } from '../io/view.ts';
import { applyDerived, sourceOf } from './apply.ts';
import { imageToolsClient, loadImageBlob, type ImageToolsClient } from './client.ts';
import { defaultBrushRadius, type MarkKind, type Stroke } from './marks.ts';
import { BIG_IMAGE_PX, type FromImageWorker } from './protocol.ts';
import {
  GATE_TEXT,
  IMAGE_TOOLS_MODAL,
  imageToolsView,
  MIGRATING_WARNING,
  openImageTool,
  selectedImage,
  toggleBrush,
  toolGate,
  type ImageToolsView,
} from './state.ts';

/** Altura de tela (px) abaixo da qual a prévia ocupa o que sobra em vez de 56 % da altura. */
const SHORT_SCREEN_PX = 640;

/** Remover Plano de Fundo: abaixo disto (fração) a sugestão quase não tirou nada — a janela diz o que fazer. */
const NOTHING_REMOVED = 0.01;
const NOTHING_REMOVED_HINT =
  ' — quase nada saiu: pinte o fundo com Marcar Áreas para Remover (ou aumente a tolerância).';

const useStyles = makeStyles({
  surface: {
    width: '1040px',
    maxWidth: 'calc(100vw - 32px)',
    // tela baixa: menos margem em cima e embaixo (a prévia ganha a altura)
    [`@media (max-height: ${SHORT_SCREEN_PX}px)`]: { paddingTop: '12px', paddingBottom: '12px' },
  },
  // tela baixa: a janela ocupa a altura toda (altura DEFINIDA: a prévia cresce até o que sobra)
  body: {
    [`@media (max-height: ${SHORT_SCREEN_PX}px)`]: { height: 'calc(100dvh - 24px)', maxHeight: 'calc(100dvh - 24px)' },
  },
  shortHide: { [`@media (max-height: ${SHORT_SCREEN_PX}px)`]: { display: 'none' } },
  content: { display: 'flex', flexDirection: 'column', gap: '8px' },
  bar: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px', flexShrink: 0 },
  stage: {
    position: 'relative',
    height: 'min(56vh, 560px)',
    minHeight: '200px',
    flexShrink: 0,
    // tela baixa (celular deitado, 800 × 360): a prévia ocupa a altura que SOBRA — as barras e o estado ficam à vista
    [`@media (max-height: ${SHORT_SCREEN_PX}px)`]: {
      height: 'auto',
      flexGrow: 1,
      flexShrink: 1,
      flexBasis: '0',
      minHeight: '96px',
    },
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: tokens.colorNeutralBackground3,
    border: `1px solid ${tokens.colorNeutralStroke2}`,
    borderRadius: tokens.borderRadiusMedium,
    overflow: 'hidden',
  },
  canvas: {
    touchAction: 'none',
    // xadrez no transparente (o que sai)
    backgroundImage:
      'linear-gradient(45deg, #c8c8c8 25%, transparent 25%), linear-gradient(-45deg, #c8c8c8 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #c8c8c8 75%), linear-gradient(-45deg, transparent 75%, #c8c8c8 75%)',
    backgroundSize: '16px 16px',
    backgroundPosition: '0 0, 0 8px, 8px -8px, -8px 0',
    backgroundColor: '#ffffff',
  },
  status: { fontSize: tokens.fontSizeBase200, color: tokens.colorNeutralForeground3, minHeight: '20px', flexShrink: 0 },
  slider: { width: '180px' },
  swatch: {
    width: '22px',
    height: '22px',
    borderRadius: '4px',
    border: `1px solid ${tokens.colorNeutralStroke1}`,
    flexShrink: 0,
  },
  coarse: { '@media (pointer: coarse)': { minHeight: '44px', minWidth: '44px' } },
  // o `input` invisível do Fluent (o alvo de toque de verdade) ocupa o controle inteiro no celular
  coarseInput: { '@media (pointer: coarse)': { width: '100%', height: '100%' } },
});

/** Últimas medidas (o cenário no Edge lê: tempo no Worker, prévia, gravação). */
export const lastToolRun: { open?: number; compute?: Record<string, number>; apply?: Record<string, number> } = {};

type Phase = 'loading' | 'ready' | 'busy' | 'applying' | 'error';

interface Params {
  tolerance: number | 'auto';
  strokes: readonly Stroke[];
  color: readonly [number, number, number] | null;
  seed: { x: number; y: number } | null;
  contiguous: boolean;
  transparentTolerance: number;
}

const percent = (v: number): string => `${Math.round(v * 100).toLocaleString('pt-BR')} %`;
const seconds = (ms: number): string => `${(ms / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} s`;

function ToolWindow({ view }: { view: ImageToolsView }) {
  const env = useEditorEnv();
  const styles = useStyles();
  const doc = useEditor((s) => s.doc);
  const io = useEditor((s) => ioView(s));
  const client: ImageToolsClient = useMemo(() => imageToolsClient(), []);
  const session = useMemo(() => client.newSession(), [client]);
  const target = useMemo(() => selectedImage(doc, { slide: view.slide, objects: [view.object] }), [doc, view]);
  const gate = toolGate(target, io);
  const removing = view.mode === 'removeBackground';
  const [phase, setPhase] = useState<Phase>('loading');
  const [error, setError] = useState<string | null>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [bitmap, setBitmap] = useState<ImageBitmap | null>(null);
  const [info, setInfo] = useState<{ removed: number; tolerance: number; ms: number } | null>(null);
  const [params, setParams] = useState<Params>({
    tolerance: 'auto',
    strokes: [],
    color: null,
    seed: null,
    contiguous: false,
    transparentTolerance: 10,
  });
  const brush: MarkKind | null = view.brush ?? null;
  const [magenta, setMagenta] = useState(false);
  const [everywhere, setEverywhere] = useState(false);
  /** Conta-gotas esperando o motor (a cor nova ainda não chegou). */
  const [picking, setPicking] = useState(false);
  /** Os parâmetros de AGORA (o aplicar confere se a prévia à vista é deles) e os da prévia à vista. */
  const paramsNow = useRef<Params | null>(null);
  paramsNow.current = params;
  const shown = useRef<Params | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const drawing = useRef<Stroke | null>(null);
  const live = useRef(true);
  /** As "Definir Cor Transparente" que o motor assa (a janela é modal: as cores do objeto não mudam com ela aberta). */
  const baked = useRef<readonly TransparentClrChange[]>([]);
  const uses = useMemo(
    () => (doc && target ? otherUses(doc, target.slide, target.object) : { images: 0, slides: 0 }),
    // só ao abrir: a contagem não muda com a janela aberta (modal)
    [],
  );

  useEffect(() => env.store.getState().openModal(IMAGE_TOOLS_MODAL), [env]);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      void client.request({ type: 'close', session });
    };
  }, [client, session]);

  const close = useCallback((): void => openImageTool(env.store, null), [env.store]);

  // tamanho da prévia: a área da janela em pixels de tela
  const previewSize = useCallback((): { maxW: number; maxH: number } => {
    const r = stageRef.current?.getBoundingClientRect();
    const dpr = Math.min(2, typeof devicePixelRatio === 'number' ? devicePixelRatio : 1);
    return {
      maxW: Math.max(64, Math.round((r?.width ?? 960) * dpr)),
      maxH: Math.max(64, Math.round((r?.height ?? 540) * dpr)),
    };
  }, []);

  // --- abrir: os bytes da ORIGINAL vão ao Worker --------------------------------------------------------------
  useEffect(() => {
    if (gate !== 'ok' || !target || !doc || !env.assets) return;
    const src = sourceOf(target, doc.project.assets);
    const url = env.assets.mediaUrl(src.asset);
    baked.current = opsToBake(doc, target.slide, target.object);
    const bake = baked.current.length
      ? { bake: { ops: baked.current, ...(src.entry?.mime ? { mime: src.entry.mime } : {}) } }
      : {};
    const t0 = performance.now();
    void (async () => {
      try {
        const blob = await loadImageBlob(url);
        const reply = await client.request({ type: 'open', session, blob, preview: previewSize(), ...bake });
        if (!live.current) return;
        if (reply.type === 'error') throw new Error(reply.message);
        if (reply.type !== 'opened') throw new Error('resposta inesperada');
        lastToolRun.open = performance.now() - t0;
        setSize({ w: reply.w, h: reply.h });
        setPhase('ready');
      } catch (e) {
        if (!live.current) return;
        setError(e instanceof Error ? e.message : String(e));
        setPhase('error');
      }
    })();
    // abre UMA vez por janela
  }, []);

  // --- calcular: um pedido por vez; o mais novo espera o atual e substitui os que esperavam ------------------------
  const running = useRef(false);
  const wanted = useRef<Params | null>(null);
  /** O laço de cálculo em andamento (o aplicar espera por ele). */
  const loop = useRef<Promise<void>>(Promise.resolve());
  /** O cálculo parou com erro (o aplicar não grava um resultado velho). */
  const failed = useRef(false);
  const compute = useCallback(
    (p: Params): Promise<void> => {
      wanted.current = p;
      if (running.current) return loop.current;
      running.current = true;
      loop.current = (async (): Promise<void> => {
        try {
          while (wanted.current && live.current) {
            const q = wanted.current;
            wanted.current = null;
            // "Gravando…" não volta para "Procurando…" (o aplicar espera este laço)
            setPhase((ph) => (ph === 'applying' ? ph : 'busy'));
            const t0 = performance.now();
            let reply: FromImageWorker;
            if (removing) {
              reply = await client.request({
                type: 'removeBg',
                session,
                params: { tolerance: q.tolerance, strokes: q.strokes },
                preview: previewSize(),
              });
            } else if (q.color) {
              reply = await client.request({
                type: 'transparent',
                session,
                params: {
                  color: q.color,
                  tolerance: q.transparentTolerance,
                  contiguous: q.contiguous ? q.seed : null,
                },
                preview: previewSize(),
              });
            } else {
              // Cor Transparente sem cor escolhida: a prévia é a imagem como está
              reply = await client.request({ type: 'original', session, preview: previewSize() });
            }
            if (!live.current) return;
            if (reply.type === 'error') {
              failed.current = true;
              wanted.current = null;
              setError(reply.message);
              setPhase('error');
              return;
            }
            if (reply.type !== 'preview') continue;
            const ms = performance.now() - t0;
            lastToolRun.compute = { ...reply.ms, page: ms };
            setBitmap((old) => {
              old?.close();
              return reply.bitmap;
            });
            setInfo({ removed: reply.removed, tolerance: reply.tolerance, ms });
            shown.current = q;
          }
        } finally {
          running.current = false;
          if (live.current) setPhase((ph) => (ph === 'busy' ? 'ready' : ph));
        }
      })();
      return loop.current;
    },
    [client, previewSize, removing, session],
  );

  useEffect(() => {
    if (size) void compute(params);
  }, [size, params, compute]);

  // --- desenhar a prévia + as marcas -----------------------------------------------------------------------
  const layout = useMemo(() => {
    const r = stageRef.current?.getBoundingClientRect();
    if (!size || !r) return null;
    const k = Math.min((r.width - 8) / size.w, (r.height - 8) / size.h);
    return { cw: Math.max(1, Math.floor(size.w * k)), ch: Math.max(1, Math.floor(size.h * k)), k };
    // a área só muda com o tamanho da imagem (janela modal, sem redimensionar)
  }, [size]);

  const redraw = useCallback((): void => {
    const c = canvasRef.current;
    if (!c || !layout) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, c.width, c.height);
    if (magenta) {
      ctx.fillStyle = '#d6007e';
      ctx.fillRect(0, 0, c.width, c.height);
    }
    if (bitmap) ctx.drawImage(bitmap, 0, 0, c.width, c.height);
    const scale = c.width / (size?.w ?? 1);
    const all = drawing.current ? [...params.strokes, drawing.current] : params.strokes;
    for (const s of all) {
      ctx.strokeStyle = s.kind === 'keep' ? 'rgba(0, 150, 60, 0.85)' : 'rgba(220, 30, 40, 0.85)';
      ctx.fillStyle = ctx.strokeStyle;
      ctx.lineWidth = Math.max(2, s.radius * 2 * scale);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      s.points.forEach((pt, i) =>
        i ? ctx.lineTo(pt.x * scale, pt.y * scale) : ctx.moveTo(pt.x * scale, pt.y * scale),
      );
      if (s.points.length === 1) {
        const pt = s.points[0] as { x: number; y: number };
        ctx.arc(pt.x * scale, pt.y * scale, Math.max(1, s.radius * scale), 0, Math.PI * 2);
        ctx.fill();
      } else ctx.stroke();
    }
  }, [bitmap, layout, magenta, params.strokes, size]);

  useEffect(() => redraw(), [redraw]);

  const toImage = (e: ReactPointerEvent<HTMLCanvasElement>): { x: number; y: number } | null => {
    const c = canvasRef.current;
    if (!c || !size) return null;
    const r = c.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(size.w, ((e.clientX - r.left) / r.width) * size.w)),
      y: Math.max(0, Math.min(size.h, ((e.clientY - r.top) / r.height) * size.h)),
    };
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLCanvasElement>): void => {
    if (!size || phase === 'loading' || phase === 'applying') return;
    const pt = toImage(e);
    if (!pt) return;
    if (!removing) {
      setPicking(true);
      void client.request({ type: 'pick', session, x: Math.floor(pt.x), y: Math.floor(pt.y) }).then((r) => {
        if (!live.current) return;
        if (r.type === 'picked') setParams((p) => ({ ...p, color: r.color, seed: pt }));
        setPicking(false);
      });
      return;
    }
    if (!brush) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    drawing.current = { kind: brush, points: [pt], radius: defaultBrushRadius(size.w, size.h) };
    redraw();
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLCanvasElement>): void => {
    const s = drawing.current;
    if (!s) return;
    const pt = toImage(e);
    const last = s.points[s.points.length - 1];
    if (!pt || !last || Math.hypot(pt.x - last.x, pt.y - last.y) < s.radius / 2) return;
    drawing.current = { ...s, points: [...s.points, pt] };
    redraw();
  };
  const onPointerUp = (): void => {
    const s = drawing.current;
    drawing.current = null;
    if (s) setParams((p) => ({ ...p, strokes: [...p.strokes, s] }));
  };

  const undoMark = (): void => setParams((p) => ({ ...p, strokes: p.strokes.slice(0, -1) }));

  const apply = async (): Promise<void> => {
    if (!target || !ready) return;
    setPhase('applying');
    // o 'encode' grava o ÚLTIMO resultado: a marca/cor de agora que ainda não foi calculada entra na fila, e o
    // aplicar espera o cálculo em andamento e o que esperava na fila
    const now = paramsNow.current;
    if (now && shown.current !== now) void compute(now);
    while (running.current || wanted.current) await loop.current;
    if (!live.current || failed.current) return;
    const r = await applyDerived(env, client, session, target, view.mode, { everywhere, baked: baked.current });
    if (!live.current) return;
    if (r.ms) lastToolRun.apply = { ...r.ms };
    if (r.status === 'applied') {
      const migrating = ioView(env.store.getState()).migrating;
      env.store
        .getState()
        .notify(
          'info',
          `${removing ? 'Plano de fundo removido' : 'Cor transparente aplicada'}: a imagem virou uma imagem nova (PNG com transparência). Ctrl+Z desfaz.${migrating ? ' Para gravar, o Salvar vai pedir para Concluir a migração.' : ''}`,
        );
      close();
    } else if (r.status === 'unchanged') {
      env.store.getState().notify('info', r.message ?? 'Nada mudou.');
      close();
    } else {
      setError(r.message ?? 'Não foi possível aplicar.');
      setPhase('error');
    }
  };

  // --- texto de estado ---------------------------------------------------------------------------------------
  let status = '';
  if (gate !== 'ok') status = GATE_TEXT[gate];
  else if (phase === 'loading') status = 'Abrindo a imagem…';
  else if (phase === 'busy') status = removing ? 'Procurando o plano de fundo…' : 'Calculando…';
  else if (phase === 'applying') status = 'Gravando a imagem nova…';
  else if (info && removing)
    status = `${percent(info.removed)} da imagem sai (em xadrez${magenta ? ' — aqui em rosa' : ''}) · tolerância ${info.tolerance}${params.tolerance === 'auto' ? ' (automática)' : ''} · ${seconds(info.ms)}${info.removed < NOTHING_REMOVED ? NOTHING_REMOVED_HINT : ''}`;
  else if (info && !removing)
    status = params.color
      ? `${percent(info.removed)} da imagem fica transparente · ${seconds(info.ms)}`
      : 'Clique na cor da imagem que deve ficar transparente.';

  // só com o resultado À VISTA: durante "Procurando…" a marca mais nova ainda não chegou ao motor
  // Cor Transparente: só com uma cor escolhida que ACHOU pixels (senão gravaria uma imagem nova igual à de antes)
  const ready =
    gate === 'ok' && phase === 'ready' && !picking && (removing || (params.color !== null && (info?.removed ?? 0) > 0));
  const locked = phase === 'applying';
  const big = size !== null && size.w * size.h > BIG_IMAGE_PX;
  const title = removing ? 'Remover Plano de Fundo' : 'Cor Transparente';

  return (
    <Dialog open modalType="modal" onOpenChange={(_, d) => (d.open || phase === 'applying' ? undefined : close())}>
      <DialogSurface
        className={styles.surface}
        aria-label={title}
        data-image-tool={view.mode}
        data-image-tool-state={gate === 'ok' ? phase : gate}
        onKeyDown={(e) => {
          if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && params.strokes.length) {
            e.preventDefault();
            e.stopPropagation();
            undoMark();
          }
        }}
      >
        <DialogBody className={styles.body}>
          {/* tela baixa: sem o título (o nome continua no aria-label da janela) — a prévia ganha a altura */}
          <DialogTitle className={styles.shortHide}>{title}</DialogTitle>
          <DialogContent className={styles.content}>
            {io.migrating ? (
              <MessageBar intent="warning" data-image-tool-migrating>
                <MessageBarBody>{MIGRATING_WARNING}</MessageBarBody>
              </MessageBar>
            ) : null}
            {big && size ? (
              <MessageBar intent="info" data-image-tool-big>
                <MessageBarBody>
                  {`Imagem grande (${Math.round((size.w * size.h) / 1e6).toLocaleString('pt-BR')} megapixels): cada passo pode levar vários segundos.`}
                </MessageBarBody>
              </MessageBar>
            ) : null}
            {removing ? (
              <div className={styles.bar} role="toolbar" aria-label="Marcas">
                <ToggleButton
                  className={styles.coarse}
                  disabled={locked}
                  checked={brush === 'keep'}
                  data-command="picture.markKeep"
                  onClick={() => toggleBrush(env.store, 'keep')}
                  title="Pinte (arraste) por cima do que deve FICAR"
                >
                  Marcar Áreas para Manter
                </ToggleButton>
                <ToggleButton
                  className={styles.coarse}
                  disabled={locked}
                  checked={brush === 'remove'}
                  data-command="picture.markRemove"
                  onClick={() => toggleBrush(env.store, 'remove')}
                  title="Pinte (arraste) por cima do que deve SAIR"
                >
                  Marcar Áreas para Remover
                </ToggleButton>
                <Button
                  className={styles.coarse}
                  icon={<ArrowUndoRegular />}
                  disabled={locked || !params.strokes.length}
                  onClick={undoMark}
                  aria-label="Excluir Marca"
                  title="Tira a última marca (Ctrl+Z)"
                >
                  {/* tela baixa: só o ícone (a barra cabe numa linha) */}
                  <span className={styles.shortHide}>Excluir Marca</span>
                </Button>
                <Button
                  className={styles.coarse}
                  icon={<EraserRegular />}
                  disabled={locked || (!params.strokes.length && params.tolerance === 'auto')}
                  onClick={() => setParams((p) => ({ ...p, strokes: [], tolerance: 'auto' }))}
                  aria-label="Descartar Todas as Alterações"
                  title="Tira todas as marcas e volta à tolerância automática"
                >
                  <span className={styles.shortHide}>Descartar Todas as Alterações</span>
                </Button>
              </div>
            ) : (
              <div className={styles.bar}>
                <span>Clique na cor que deve ficar transparente.</span>
                {params.color ? (
                  <span
                    className={styles.swatch}
                    data-image-tool-color={params.color.join(',')}
                    style={{ backgroundColor: `rgb(${params.color.join(',')})` }}
                    title={`Cor escolhida: ${params.color.join(', ')}`}
                  />
                ) : null}
                <Checkbox
                  className={styles.coarse}
                  input={{ className: styles.coarseInput }}
                  disabled={locked}
                  checked={params.contiguous}
                  label="Só a área ligada ao ponto clicado"
                  onChange={(_, d) => setParams((p) => ({ ...p, contiguous: !!d.checked }))}
                />
              </div>
            )}
            <div className={styles.stage} ref={stageRef}>
              {layout ? (
                <canvas
                  ref={canvasRef}
                  className={styles.canvas}
                  width={layout.cw}
                  height={layout.ch}
                  style={{ cursor: removing ? (brush ? 'crosshair' : 'default') : 'crosshair' }}
                  aria-label={removing ? 'Prévia: o que sai aparece em xadrez' : 'Prévia: clique na cor a tirar'}
                  data-image-tool-canvas
                  onPointerDown={onPointerDown}
                  onPointerMove={onPointerMove}
                  onPointerUp={onPointerUp}
                  onPointerCancel={onPointerUp}
                />
              ) : gate === 'ok' ? (
                <Spinner size="small" label="Abrindo a imagem…" />
              ) : (
                <span>{GATE_TEXT[gate]}</span>
              )}
            </div>
            <div className={styles.bar}>
              {removing ? (
                <>
                  <Checkbox
                    className={styles.coarse}
                    input={{ className: styles.coarseInput }}
                    disabled={locked}
                    checked={params.tolerance === 'auto'}
                    label="Tolerância automática"
                    onChange={(_, d) =>
                      setParams((p) => ({ ...p, tolerance: d.checked ? 'auto' : (info?.tolerance ?? 12) }))
                    }
                  />
                  <Slider
                    className={mergeClasses(styles.slider, styles.coarse)}
                    input={{ className: styles.coarseInput }}
                    aria-label="Tolerância de cor"
                    min={2}
                    max={40}
                    value={params.tolerance === 'auto' ? (info?.tolerance ?? 6) : params.tolerance}
                    disabled={locked || params.tolerance === 'auto'}
                    onChange={(_, d) => setParams((p) => ({ ...p, tolerance: d.value }))}
                  />
                </>
              ) : (
                <>
                  <span>Tolerância</span>
                  <Slider
                    className={mergeClasses(styles.slider, styles.coarse)}
                    input={{ className: styles.coarseInput }}
                    aria-label="Tolerância de cor"
                    min={0}
                    max={60}
                    disabled={locked}
                    value={params.transparentTolerance}
                    onChange={(_, d) => setParams((p) => ({ ...p, transparentTolerance: d.value }))}
                  />
                </>
              )}
              <Switch
                className={styles.coarse}
                input={{ className: styles.coarseInput }}
                checked={magenta}
                label="Mostrar o que sai em rosa"
                onChange={(_, d) => setMagenta(d.checked)}
              />
              {uses.images > 0 ? (
                <Checkbox
                  className={styles.coarse}
                  input={{ className: styles.coarseInput }}
                  disabled={locked}
                  checked={everywhere}
                  label={`Aplicar também às outras ${uses.images} imagens iguais do projeto (em ${uses.slides} slides)`}
                  onChange={(_, d) => setEverywhere(!!d.checked)}
                />
              ) : null}
            </div>
            <div className={styles.status} role="status" aria-live="polite" data-image-tool-status>
              {status}
            </div>
            {error ? (
              <MessageBar intent="error">
                <MessageBarBody>{error}</MessageBarBody>
              </MessageBar>
            ) : null}
          </DialogContent>
          <DialogActions>
            <Button
              appearance="primary"
              className={styles.coarse}
              disabled={!ready}
              data-testid="image-tool-apply"
              onClick={() => void apply()}
            >
              Manter Alterações
            </Button>
            <Button
              className={styles.coarse}
              disabled={phase === 'applying'}
              data-testid="image-tool-discard"
              onClick={close}
            >
              Descartar
            </Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}

/** Pendura o cliente do Worker no gancho de teste do app (`__vnboboEditor.imageTools`) — o cenário no Edge mede. */
function exposeTestHooks(store: EditorStore): void {
  const w = globalThis as { __vnboboEditor?: Record<string, unknown> };
  const hook = w.__vnboboEditor;
  if (!hook || hook['store'] !== store || hook['imageTools']) return;
  hook['imageTools'] = { client: () => imageToolsClient(), lastToolRun };
}

function ImageToolOverlay() {
  const env = useEditorEnv();
  useEffect(() => exposeTestHooks(env.store), [env.store]);
  const view = useEditor((s) => imageToolsView(s.view));
  return view ? <ToolWindow key={`${view.mode}:${view.slide}/${view.object}`} view={view} /> : null;
}

/**
 * A sobreposição da janela. **Ainda não recolhida** (o app só lê `src/**\/*.overlay.tsx`): o GANCHO pedido ao arquiteto
 * do editor (CONTRACT, seção M1) é um arquivo novo de UMA linha — `src/image-tools/image-tools.overlay.tsx`:
 *
 *     export { IMAGE_TOOLS_OVERLAYS as OVERLAYS } from './tool-window.tsx';
 */
export const IMAGE_TOOLS_OVERLAYS: readonly OverlayDef[] = [
  { id: IMAGE_TOOLS_MODAL, order: 44, component: ImageToolOverlay },
];
