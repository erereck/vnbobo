/**
 * Aba **Fala** (Fala v0 — docs/EDITOR.md §12.0 item 3; dono: E15), ao lado das Anotações: o texto da
 * caixa de fala do slide como texto simples, o falante e os botões dos personagens.
 *
 * - **Enter** (e Ctrl+Enter) = Nova Fala: duplica o slide, esvazia a fala, mantém o falante — o cursor
 *   continua aqui, na fala nova (uma ação por fala). **Shift+Enter** = quebra de linha na mesma fala.
 *   **Ctrl+1..9** = Falante (o 1º…9º personagem). **Ctrl+Z/Ctrl+Y** = desfazer/refazer do EDITOR (uma
 *   pilha só, como no texto do palco).
 * - **Edição pendente** (docs/EDITOR.md §4.7): o texto digitado vai para o documento depois de ~500 ms
 *   sem digitar, ao sair do campo e em todo `flushPending` (trocar de slide, desfazer, gravar, F5…) —
 *   `setTextBody` com a coalescência `text:<id>` (a mesma do texto no palco), a formatação do que não
 *   mudou preservada (`plain.ts`), os alvos de animação por faixa remapeados e, com "Reduzir o texto
 *   quando houver excesso" (`autofit: 'normal'`, regra 5b), a escala MEDIDA no mesmo comando.
 * - **Área baixa** (< 120 px — a altura padrão das Anotações): UMA linha — a fala, Nova Fala, os
 *   personagens numa faixa que rola na horizontal e Personagens… (ícone). Os botões nunca passam da
 *   altura da aba (no toque, 44 px quando a aba deixa); nada fica numa linha escondida.
 */
import { Button, makeStyles, mergeClasses, Textarea, tokens, Tooltip } from '@fluentui/react-components';
import { PeopleEditRegular } from '@fluentui/react-icons/svg/people-edit';
import type { Character, ObjectId, ShapeObject, SlideId, TextBody } from '@vnbobo/format';
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type WheelEvent } from 'react';
import { useEditor, useEditorEnv, type EditorEnv } from '../app/env.tsx';
import { shortcutOf } from '../commands-ui/shortcuts.ts';
import { currentSpeakerOf, markSpeechRole, speechPartsOf } from '../doc/commands/speech.ts';
import { setTextBody } from '../doc/commands/text.ts';
import type { EditorStore } from '../doc/store.ts';
import { readObject, viewSlide } from '../doc/slide-view.ts';
import { createTextMeasurer, withFit } from '../text/measure.ts';
import { SELECT_ALL_KEYS } from '../text/session.ts';
import { applyPlainText, bodyPlainText, firstStyleOf } from './plain.ts';
import { SPEAKER_KEYS } from './ids.ts';
import { openCharacters, runNewLine, runSpeaker, speechExt } from './state.ts';
import { LinePane } from './LinePane.tsx';
import { speechModeOf } from '../doc/commands/speech.ts';

/** Abaixo desta altura (px) a aba põe o falante AO LADO da fala (a altura padrão das Anotações é pequena). */
export const SPEECH_COMPACT_PX = 120;

/** Largura (px) da borda que esmaece na faixa dos personagens quando há mais fora da vista. */
const FADE_PX = 32;

/** Espera sem digitar antes de despachar (ms) — a mesma das Anotações e do texto no palco. */
export const SPEECH_IDLE_MS = 500;

const NO_CHARACTERS: readonly Character[] = Object.freeze([]);

/** Último pedido de foco já atendido, por store (a aba pode montar DEPOIS do pedido). */
const focusConsumed = new WeakMap<EditorStore, number>();

const useStyles = makeStyles({
  // o rolar do foco fica DENTRO da aba (as abas Anotações/Fala continuam à vista na área baixa)
  pane: {
    height: '100%',
    display: 'flex',
    flexDirection: 'column',
    backgroundColor: '#FFFFFF',
    minHeight: 0,
    overflow: 'hidden',
  },
  // área baixa (a altura padrão das Anotações, 47 px; 25 px no celular deitado): UMA linha só —
  // [fala][Nova Fala][personagens, rolando na horizontal][Personagens…]. Nada quebra para uma 2ª linha
  // escondida (antes, com 4+ personagens, Nova Fala e Personagens… sumiam — achado da verificação).
  compact: {
    flexDirection: 'row',
    alignItems: 'stretch',
    '& textarea': {
      fontSize: tokens.fontSizeBase300,
      lineHeight: '1.3',
      paddingTop: '2px',
      paddingBottom: '2px',
    },
  },
  side: {
    display: 'flex',
    alignItems: 'center',
    gap: '4px',
    padding: '0 4px',
    flex: '0 1 auto',
    minWidth: 0,
    maxWidth: '62%',
    borderLeft: `1px solid ${tokens.colorNeutralStroke2}`,
  },
  // os personagens rolam na horizontal (a roda do mouse rola também); a borda do lado que tem mais
  // personagens ESMAECE — a pessoa vê que a faixa continua (a barra de rolagem pode nem aparecer)
  scroller: {
    display: 'flex',
    alignItems: 'center',
    gap: '4px',
    flex: '0 1 auto',
    minWidth: 0,
    height: '100%',
    overflowX: 'auto',
    overflowY: 'hidden',
    scrollbarWidth: 'thin',
  },
  moreRight: { maskImage: `linear-gradient(to right, #000 calc(100% - ${FADE_PX}px), transparent)` },
  moreLeft: { maskImage: `linear-gradient(to left, #000 calc(100% - ${FADE_PX}px), transparent)` },
  moreBoth: {
    maskImage: `linear-gradient(to right, transparent, #000 ${FADE_PX}px, #000 calc(100% - ${FADE_PX}px), transparent)`,
  },
  // no lado compacto, os botões nunca passam da altura da aba (no toque: 44 px quando a aba deixa)
  fit: {
    flexShrink: 0,
    height: '100%',
    maxHeight: '26px',
    minHeight: 0,
    whiteSpace: 'nowrap',
    '@media (pointer: coarse)': { height: '100%', maxHeight: '44px' },
  },
  iconOnly: { padding: '0 4px', '@media (pointer: coarse)': { minWidth: '44px', padding: '0 10px' } },
  bar: {
    display: 'flex',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: '4px',
    padding: '3px 6px',
    flexShrink: 0,
    borderBottom: `1px solid ${tokens.colorNeutralStroke2}`,
  },
  label: { fontSize: tokens.fontSizeBase200, color: tokens.colorNeutralForeground3, marginRight: '2px' },
  chip: {
    minWidth: 'auto',
    height: '26px',
    padding: '0 8px',
    gap: '5px',
    fontWeight: tokens.fontWeightRegular,
    // no toque, por CIMA da área de toque estendida do seletor da barra de status (V03: ela cobria esta linha)
    '@media (pointer: coarse)': { height: '44px', padding: '0 12px', position: 'relative', zIndex: 2 },
  },
  current: { fontWeight: tokens.fontWeightSemibold },
  dot: {
    width: '12px',
    height: '12px',
    borderRadius: '50%',
    border: `1px solid ${tokens.colorNeutralStroke1}`,
    flexShrink: 0,
  },
  // a cor do botão (no falante atual o fundo é a cor do tema): legível nos dois
  key: { fontSize: tokens.fontSizeBase100, color: 'inherit', opacity: 0.75 },
  spacer: { flexGrow: 1 },
  area: {
    flexGrow: 1,
    minHeight: 0,
    minWidth: 0,
    '& textarea': {
      maxHeight: 'none',
      minHeight: 0,
      height: '100%',
      fontSize: tokens.fontSizeBase400,
      lineHeight: '1.4',
    },
  },
  empty: {
    padding: '8px 12px',
    fontSize: tokens.fontSizeBase300,
    color: tokens.colorNeutralForeground3,
    display: 'flex',
    gap: '8px',
    alignItems: 'center',
    flexWrap: 'wrap',
  },
});

interface Pending {
  slide: SlideId;
  box: ObjectId;
  epoch: number;
  text: string;
}

/** Mede o autoajuste do corpo novo (`normal`: escala; `shape`: altura). Sem layout/resolvedor: nada. */
function measure(env: EditorEnv, o: ShapeObject, body: TextBody): { body: TextBody; h?: number } {
  const doc = env.store.getState().doc;
  if (body.autofit === 'none' || !env.assets || !doc || typeof document === 'undefined') return { body };
  const m = createTextMeasurer({ project: doc.project, assets: env.assets });
  try {
    const fit = m.fit(o, body);
    if (body.autofit === 'shape') return fit?.h !== undefined ? { body, h: fit.h } : { body };
    return { body: withFit(body, fit) };
  } finally {
    m.dispose();
  }
}

/** Caixa de fala do slide (a 1ª) e quantas há. */
function useSpeechTarget(): {
  slide: SlideId | null;
  box: ObjectId | null;
  boxes: number;
  /** Etiquetas do nome (o Falante vale com caixa OU etiqueta). */
  labels: number;
  body: TextBody | null;
  speaker: Character | null;
} {
  const env = useEditorEnv();
  const slide = useEditor((s) => s.selection.slide);
  // referências estáveis: o slide visto (muda só quando ELE muda) e a lista de personagens
  const view = useEditor((s) => viewSlide(s.doc, s.selection.slide));
  const characters = useEditor((s) => s.doc?.project.characters ?? NO_CHARACTERS);
  return useMemo(() => {
    const doc = env.store.getState().doc;
    if (!doc || !slide || !view) return { slide, box: null, boxes: 0, labels: 0, body: null, speaker: null };
    const parts = speechPartsOf(doc, slide);
    const box = parts.dialogue[0] ?? null;
    const o = box ? readObject(doc, slide, box) : null;
    const body = o?.kind === 'shape' && o.text ? (o.text as TextBody) : null;
    return {
      slide,
      box,
      boxes: parts.dialogue.length,
      labels: parts.speaker.length,
      body,
      speaker: currentSpeakerOf(doc, slide, parts),
    };
    // `characters` entra para recalcular o falante quando a lista muda
  }, [env, slide, view, characters]);
}

/** A aba Fala da FALA V0 (a caixa da Fala v0 — também num vinculado sem layout: `overrides.text` só nesta fala). */
function V0Pane() {
  const env = useEditorEnv();
  const styles = useStyles();
  const target = useSpeechTarget();
  const characters = useEditor((s) => s.doc?.project.characters ?? NO_CHARACTERS);
  const focusSeq = useEditor((s) => speechExt(s.view).focus ?? 0);
  const selectedShape = useEditor((s) => {
    const slide = s.selection.slide;
    if (!s.doc || !slide || s.selection.objects.length !== 1) return null;
    const o = readObject(s.doc, slide, s.selection.objects[0] as string);
    return o?.kind === 'shape' && o.text ? o.id : null;
  });
  const docText = bodyPlainText(target.body);
  const [text, setText] = useState(docText);
  const pending = useRef<Pending | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const field = useRef<HTMLTextAreaElement | null>(null);
  // cada despacho do pendente força a ressincronização: despachar e DESFAZER no mesmo gesto (Ctrl+Z
  // com digitação pendente) volta ao MESMO texto do documento e o campo ficaria com o digitado
  const [flushes, setFlushes] = useState(0);

  // texto vindo do documento (troca de slide, Nova Fala, desfazer, Substituir) — sem digitação pendente
  useEffect(() => {
    if (!pending.current) setText(docText);
  }, [docText, target.slide, target.box, flushes]);

  const hasField = target.box !== null;

  // área baixa: o falante vai para o lado da fala (sem `ResizeObserver` — testes — fica empilhado)
  const root = useRef<HTMLDivElement | null>(null);
  const [compact, setCompact] = useState(false);
  useEffect(() => {
    const el = root.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const h = entries[0]?.contentRect.height ?? 0;
      if (h > 0) setCompact(h < SPEECH_COMPACT_PX);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [hasField]);

  // pedido de foco (Nova Fala pelo Ctrl+Enter no palco/miniaturas): vale também quando a aba MONTA
  // por causa do pedido (estava na aba Anotações) ou quando a caixa aparece depois
  useEffect(() => {
    const store = env.store;
    if (!hasField || focusSeq <= (focusConsumed.get(store) ?? 0)) return;
    const el = field.current;
    if (!el) return;
    focusConsumed.set(store, focusSeq);
    el.focus();
    const end = el.value.length;
    el.setSelectionRange(end, end);
  }, [env, focusSeq, hasField]);

  useEffect(() => {
    const store = env.store;
    const flush = (): void => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      const p = pending.current;
      pending.current = null;
      if (!p) return;
      setFlushes((n) => n + 1);
      const st = store.getState();
      // outra abertura (outro projeto) no meio: o texto era do documento anterior
      if (st.epoch !== p.epoch || !st.doc?.slides[p.slide]) return;
      const o = readObject(st.doc, p.slide, p.box);
      if (o?.kind !== 'shape' || !o.text) return;
      const old = o.text as TextBody;
      const { body, remap } = applyPlainText(old, p.text, firstStyleOf(old) ?? undefined);
      if (!remap) return;
      const fit = measure(env, o as ShapeObject, body);
      st.dispatch(
        setTextBody,
        {
          slide: p.slide,
          id: p.box,
          text: fit.body,
          ...(fit.h !== undefined ? { h: fit.h } : {}),
          remap,
          label: 'Editar fala',
        },
        { coalesceKey: `text:${p.box}` },
      );
    };
    const unregister = store.getState().registerFlush(flush);
    return () => {
      flush();
      unregister();
    };
  }, [env]);

  const onChange = (value: string): void => {
    setText(value);
    if (!target.slide || !target.box) return;
    pending.current = { slide: target.slide, box: target.box, epoch: env.store.getState().epoch, text: value };
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => env.store.getState().flushPending(), SPEECH_IDLE_MS);
  };

  const onKeyDown = useCallback(
    (e: KeyboardEvent<HTMLTextAreaElement>): void => {
      const ev = e.nativeEvent;
      if (ev.isComposing || ev.keyCode === 229) return;
      const key = shortcutOf(ev);
      if (!key) return;
      if (key === 'Enter' || key === 'Ctrl+Enter') {
        e.preventDefault();
        if (!ev.repeat) runNewLine(env);
        return;
      }
      // Selecionar Tudo pelo PERFIL (português: Ctrl+T, como o PowerPoint — o campo do navegador só conhece o Ctrl+A)
      if (SELECT_ALL_KEYS[env.store.getState().view.keyboardProfile].includes(key)) {
        e.preventDefault();
        e.currentTarget.select();
        return;
      }
      const m = /^Ctrl\+([1-9])$/.exec(key);
      if (m) {
        e.preventDefault();
        runSpeaker(env, Number(m[1]) - 1);
        return;
      }
      // uma pilha de desfazer só (a do editor), como no texto do palco
      if (key === 'Ctrl+Z') {
        e.preventDefault();
        env.store.getState().undo();
        return;
      }
      if (key === 'Ctrl+Y' || key === 'Ctrl+Shift+Z') {
        e.preventDefault();
        env.store.getState().redo();
      }
    },
    [env],
  );

  // lado compacto: o personagem atual fica à vista na faixa que rola; a roda do mouse rola na horizontal
  const scroller = useRef<HTMLDivElement | null>(null);
  const speakerId = target.speaker?.id ?? null;
  const tight = compact && hasField;
  // de que lado(s) a faixa tem mais personagens fora da vista (a borda esmaece)
  const [more, setMore] = useState<'left' | 'right' | 'both' | null>(null);
  const measureMore = useCallback((): void => {
    const el = scroller.current;
    if (!el) return;
    const left = el.scrollLeft > 1;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
    setMore(left && right ? 'both' : left ? 'left' : right ? 'right' : null);
  }, []);
  useEffect(() => {
    const el = scroller.current;
    if (!el || !tight) return;
    if (speakerId) {
      const chip = el.querySelector<HTMLElement>('[aria-pressed="true"]');
      if (chip) {
        // à mão (não `scrollIntoView`, que rolaria também a janela); a folga = a borda que esmaece
        const left = chip.offsetLeft - el.offsetLeft;
        if (left - FADE_PX < el.scrollLeft) el.scrollLeft = left - FADE_PX;
        else if (left + chip.offsetWidth + FADE_PX > el.scrollLeft + el.clientWidth) {
          el.scrollLeft = left + chip.offsetWidth + FADE_PX - el.clientWidth;
        }
      }
    }
    measureMore();
  }, [tight, speakerId, characters, measureMore]);
  useEffect(() => {
    const el = scroller.current;
    if (!el || !tight || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measureMore);
    ro.observe(el);
    return () => ro.disconnect();
  }, [tight, measureMore]);
  const onWheel = useCallback((e: WheelEvent<HTMLDivElement>): void => {
    const el = e.currentTarget;
    if (el.scrollWidth > el.clientWidth && Math.abs(e.deltaY) > Math.abs(e.deltaX)) el.scrollLeft += e.deltaY;
  }, []);

  const chips = characters.slice(0, SPEAKER_KEYS).map((c, i) => {
    const current = target.speaker?.id === c.id;
    return (
      <Tooltip
        key={c.id}
        content={`${c.name} fala aqui: nome, cores da caixa e ícone (Ctrl+${i + 1}).`}
        relationship="description"
      >
        <Button
          size="small"
          appearance={current ? 'primary' : 'subtle'}
          className={mergeClasses(styles.chip, current && styles.current, tight && styles.fit)}
          aria-pressed={current}
          aria-keyshortcuts={`Control+${i + 1}`}
          data-testid={`speech-speaker-${i + 1}`}
          disabled={!target.box && !target.labels}
          // como os botões da faixa: clicar não tira o cursor da fala
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => runSpeaker(env, i)}
        >
          <span className={styles.dot} style={{ backgroundColor: c.color ?? 'transparent' }} aria-hidden />
          {c.name}
          {/* na linha compacta a tecla fica na dica (e no texto de ajuda do campo): cabem mais personagens */}
          {tight ? null : <span className={styles.key}>Ctrl+{i + 1}</span>}
        </Button>
      </Tooltip>
    );
  });
  const charactersLabel = characters.length ? 'Personagens…' : 'Criar personagens…';
  const charactersButton = tight ? (
    <Tooltip content={`${charactersLabel} Nome, cor e ícone de cada personagem.`} relationship="label">
      <Button
        size="small"
        appearance="subtle"
        icon={<PeopleEditRegular />}
        className={mergeClasses(styles.chip, styles.fit, styles.iconOnly)}
        data-testid="speech-characters"
        onClick={() => openCharacters(env.store)}
      />
    </Tooltip>
  ) : (
    <Button
      size="small"
      appearance="subtle"
      className={styles.chip}
      data-testid="speech-characters"
      onClick={() => openCharacters(env.store)}
    >
      {charactersLabel}
    </Button>
  );
  const boxesNote =
    target.boxes > 1 ? <span className={styles.label}>({target.boxes} caixas de fala: a aba edita a 1ª)</span> : null;
  const newLineButton = (
    <Tooltip
      content="Próxima fala: duplica o slide, esvazia a fala e mantém o falante (Enter)."
      relationship="description"
    >
      <Button
        size="small"
        appearance="subtle"
        className={mergeClasses(styles.chip, tight && styles.fit)}
        data-testid="speech-new-line"
        disabled={!target.box}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => runNewLine(env)}
      >
        Nova Fala
      </Button>
    </Tooltip>
  );

  // área baixa: tudo numa linha, ao lado da fala (os personagens rolam; Nova Fala e Personagens… fixos)
  const speakerSide = (
    <div className={styles.side} role="toolbar" aria-label="Falante">
      {newLineButton}
      <div
        ref={scroller}
        className={mergeClasses(
          styles.scroller,
          more === 'right' && styles.moreRight,
          more === 'left' && styles.moreLeft,
          more === 'both' && styles.moreBoth,
        )}
        data-testid="speech-speakers"
        data-more={more ?? undefined}
        onWheel={onWheel}
        onScroll={measureMore}
      >
        {chips}
        {boxesNote}
      </div>
      {charactersButton}
    </div>
  );
  const speakerBar = (
    <div className={styles.bar} role="toolbar" aria-label="Falante">
      <span className={styles.label}>Falante:</span>
      {chips}
      {charactersButton}
      {boxesNote}
      <span className={styles.spacer} />
      {newLineButton}
    </div>
  );

  if (!target.slide) return <div className={styles.pane} />;
  if (!target.box) {
    return (
      <div className={styles.pane} data-testid="speech-pane">
        {speakerBar}
        <div className={styles.empty}>
          <span>Este slide não tem caixa de fala.</span>
          {selectedShape ? (
            <Button
              size="small"
              data-testid="speech-mark-dialogue"
              onClick={() =>
                env.store.getState().dispatch(markSpeechRole, {
                  slide: target.slide as SlideId,
                  id: selectedShape,
                  role: 'dialogue',
                })
              }
            >
              Marcar a forma selecionada como Caixa de Fala
            </Button>
          ) : (
            <span>Selecione a forma da fala e use o botão direito › Marcar como Caixa de Fala.</span>
          )}
        </div>
      </div>
    );
  }
  return (
    <div
      ref={root}
      className={mergeClasses(styles.pane, compact && styles.compact)}
      data-testid="speech-pane"
      data-compact={compact ? '1' : undefined}
    >
      {tight ? null : speakerBar}
      <Textarea
        className={styles.area}
        resize="none"
        appearance="filled-lighter"
        aria-label="Fala"
        placeholder="Escreva a fala. Enter = próxima fala · Shift+Enter = quebra de linha · Ctrl+1…9 = falante"
        value={text}
        textarea={{ ref: field }}
        data-testid="speech-text"
        onChange={(_, d) => onChange(d.value)}
        onKeyDown={onKeyDown}
        onBlur={() => env.store.getState().flushPending()}
      />
      {tight ? speakerSide : null}
    </div>
  );
}

/**
 * A aba **Fala**: numa fala da F5 (a cadeia tem layout com vaga de fala — V03) o Painel de Fala que grava a
 * `line` (`LinePane.tsx`); sem layout, a Fala v0 (a caixa do slide, também num vinculado).
 */
export function SpeechPane() {
  const kind = useEditor((s) => speechModeOf(s.doc, s.selection.slide).kind);
  return kind === 'line' || kind === 'orphan' ? <LinePane /> : <V0Pane />;
}
