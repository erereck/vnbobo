/**
 * Janela **Compactar falas…** (V07 — docs/PLANO_F5.md; Jogo › Compactar falas…, menu da seção e das miniaturas):
 * a compactação OPCIONAL de um projeto importado, por SEÇÃO ou pelo CAPÍTULO inteiro.
 *
 * 1. Só em projeto `owned` (`state.ts`): num importado "em migração" a janela explica e oferece **Concluir
 *    migração**; só leitura e projeto ainda carregando também são explicados.
 * 2. Procura as falas (a detecção da V07a, pura) e mostra ANTES de mudar qualquer coisa: quantas falas viram falas
 *    vinculadas, antes → depois por seção, os LAYOUTS de jogo e os PERSONAGENS que serão criados (com o nome
 *    editável dos layouts e das variantes de cor — "Ana (2)"), os que JÁ EXISTEM e as falas reaproveitam (compactar
 *    seção a seção não cria outro layout para a mesma caixa), o que fica como está e por quê.
 * 3. **Compactar**: seção a seção, cada slide é conferido com o ORIGINAL antes de gravar (o mesmo palco e, com
 *    estados de jogo sorteados, a mesma visibilidade, texto, pose e imagem de cada objeto); o que não passar fica
 *    como está e entra no relatório. UMA entrada de desfazer por seção (`compact.section`).
 * 4. O relatório: por seção, antes/depois e os motivos de cada slide deixado de fora; **Desfazer a compactação**
 *    (as entradas desta vez, enquanto forem as últimas).
 *
 * Durante e depois de compactar o foco fica DENTRO da janela (na região viva do progresso e do resultado): o Esc
 * fecha e o leitor de tela anuncia o resultado.
 *
 * Modal enquanto aberta (`openModal`): o documento não muda por outro caminho no meio.
 */
import {
  Badge,
  Button,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  Field,
  Input,
  makeStyles,
  MessageBar,
  MessageBarBody,
  ProgressBar,
  Radio,
  RadioGroup,
  Spinner,
  tokens,
} from '@fluentui/react-components';
import type { CharacterId, LayoutId, SlideId } from '@vnbobo/format';
import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { uiConcludeMigration } from '../app/backstage/actions.ts';
import type { OverlayDef } from '../app/extensions.tsx';
import { useEditor, useEditorEnv } from '../app/env.tsx';
import { findSection, placeOf, type EditorDoc } from '../doc/model.ts';
import { viewSlide } from '../doc/slide-view.ts';
import type { EditorStore } from '../doc/store.ts';
import { ioView } from '../io/view.ts';
import { SlideThumb } from '../thumbnails/SlideThumb.tsx';
import { renamableCharacter, renameProposal, summarizePlans, type PlansSummary } from './apply.ts';
import { detectCompaction, type CompactionProposal, type CompactSectionRef } from './detect.ts';
import { lastRun, runCompaction, undoCompaction, type SectionOutcome } from './run.ts';
import { COMPACT_MODAL, compactGate, compactView, MIGRATING_TEXT, openCompact, type CompactView } from './state.ts';

const useStyles = makeStyles({
  surface: { width: '720px', maxWidth: 'calc(100vw - 32px)' },
  content: {
    display: 'flex',
    flexDirection: 'column',
    gap: '10px',
    maxHeight: 'calc(100vh - 220px)',
    overflowY: 'auto',
    '& > *': { flexShrink: 0 },
  },
  hint: { fontSize: tokens.fontSizeBase200, color: tokens.colorNeutralForeground3 },
  h: { fontWeight: tokens.fontWeightSemibold, marginTop: '4px' },
  table: { borderCollapse: 'collapse', width: '100%', fontSize: tokens.fontSizeBase200 },
  cell: { padding: '2px 6px', borderBottom: `1px solid ${tokens.colorNeutralStroke2}`, textAlign: 'left' },
  num: { padding: '2px 6px', borderBottom: `1px solid ${tokens.colorNeutralStroke2}`, textAlign: 'right' },
  row: { display: 'flex', alignItems: 'center', gap: '10px' },
  thumb: {
    position: 'relative',
    overflow: 'hidden',
    flexShrink: 0,
    border: `1px solid ${tokens.colorNeutralStroke2}`,
    borderRadius: tokens.borderRadiusSmall,
  },
  swatch: {
    width: '14px',
    height: '14px',
    borderRadius: '3px',
    flexShrink: 0,
    border: `1px solid ${tokens.colorNeutralStroke1}`,
  },
  list: { margin: 0, paddingLeft: '18px', fontSize: tokens.fontSizeBase200 },
  coarse: { '@media (pointer: coarse)': { minHeight: '44px' } },
});

const THUMB_W = 128;
/** Quantos itens das listas longas (os de fora, os personagens) a janela mostra antes de "e mais N". */
const LIST_MAX = 40;

// ---------------------------------------------------------------------------
// Textos
// ---------------------------------------------------------------------------

const plural = (n: number, one: string, many: string): string =>
  `${n === 1 ? '1' : n.toLocaleString('pt-BR')} ${n === 1 ? one : many}`;

/** Tamanho legível (pt-BR): "312 KB", "2,4 MB". */
export function bytesText(n: number): string {
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024)).toLocaleString('pt-BR')} KB`;
  return `${(n / (1024 * 1024)).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} MB`;
}

const ratioText = (before: number, after: number): string =>
  after > 0 ? `${(before / after).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}×` : '—';

const slideNo = (doc: EditorDoc, id: SlideId): string => `slide ${placeOf(doc.project, id)?.number ?? id}`;

/** A frase da barra de mensagens depois de compactar. */
export function resultText(sum: PlansSummary): string {
  if (!sum.slides) return 'Nada foi compactado: a conferência deixou tudo como estava.';
  const out = sum.excluded ? ` ${plural(sum.excluded, 'slide ficou', 'slides ficaram')} como estava(m).` : '';
  return `Falas compactadas: ${plural(sum.slides, 'slide', 'slides')} em ${plural(sum.sections, 'seção', 'seções')}, ${bytesText(sum.bytes.before)} → ${bytesText(sum.bytes.after)}.${out} Ctrl+Z desfaz uma seção por vez.`;
}

// ---------------------------------------------------------------------------
// Janela
// ---------------------------------------------------------------------------

interface Detected {
  readonly doc: EditorDoc;
  readonly key: string;
  readonly refs: readonly CompactSectionRef[];
  readonly full: CompactionProposal | null;
  readonly error: string | null;
  readonly ms: number;
}

type Phase =
  | { readonly kind: 'review' }
  | { readonly kind: 'running'; readonly done: number; readonly total: number; readonly title: string }
  | {
      readonly kind: 'done';
      readonly outcomes: readonly SectionOutcome[];
      readonly ms: number;
      readonly undone: number;
    };

function refsOf(doc: EditorDoc, view: CompactView): CompactSectionRef[] {
  if (view.scope === 'section') return findSection(doc.project, view.chapter, view.section) ? [view] : [];
  const ch = doc.project.chapters.find((c) => c.id === view.chapter);
  return (ch?.sections ?? []).map((s) => ({ chapter: ch?.id as string, section: s.id }));
}

function CompactDialog({ view }: { view: CompactView }) {
  const env = useEditorEnv();
  const styles = useStyles();
  const doc = useEditor((s) => s.doc);
  const io = useEditor((s) => ioView(s));
  const loading = useEditor((s) => s.loading);
  const gate = compactGate(doc, io);
  const [detected, setDetected] = useState<Detected | null>(null);
  const [phase, setPhase] = useState<Phase>({ kind: 'review' });
  const [layoutNames, setLayoutNames] = useState<Record<LayoutId, string>>({});
  const [charNames, setCharNames] = useState<Record<CharacterId, string>>({});
  const abort = useRef({ aborted: false });
  // o foco fica DENTRO da janela durante e depois de compactar (os botões somem durante): o Esc continua
  // fechando e o leitor de tela lê o progresso e o resultado (região viva)
  const statusRef = useRef<HTMLDivElement | null>(null);
  // (o Desfazer a compactação também some depois de usado: o foco volta à região, que diz "Compactação desfeita")
  const undoneNow = phase.kind === 'done' ? phase.undone : 0;
  useEffect(() => {
    if (phase.kind === 'running' || phase.kind === 'done') statusRef.current?.focus();
  }, [phase.kind, undoneNow]);
  useEffect(() => env.store.getState().openModal(COMPACT_MODAL), [env]);
  useEffect(() => {
    // o StrictMode do desenvolvimento desmonta e monta de novo: a janela viva não começa "abortada"
    const flag = abort.current;
    flag.aborted = false;
    return () => void (flag.aborted = true);
  }, []);
  const close = (): void => openCompact(env.store, null);
  const key = `${view.scope}:${view.chapter}/${view.section}`;

  // procurar (de novo) quando a janela abre, o alcance muda ou o documento mudou (fora de uma execução)
  useEffect(() => {
    if (gate !== 'ok' || !doc || phase.kind !== 'review') return;
    if (detected && detected.doc === doc && detected.key === key) return;
    let live = true;
    setDetected(null);
    const timer = setTimeout(() => {
      if (!live) return;
      const refs = refsOf(doc, view);
      const t0 = performance.now();
      let full: CompactionProposal | null = null;
      let error: string | null = null;
      try {
        full = refs.length ? detectCompaction(doc, { sections: refs }) : null;
      } catch (e) {
        error = (e as Error).message;
      }
      const ms = performance.now() - t0;
      lastRun.detectMs = ms;
      if (live) setDetected({ doc, key, refs, full, error, ms });
    }, 30);
    return () => {
      live = false;
      clearTimeout(timer);
    };
    // `detected` fica fora de propósito: só o documento, o alcance e a fase disparam a busca
  }, [gate, doc, key, phase.kind]);

  const run = async (): Promise<void> => {
    if (!detected?.full || !doc) return;
    let full = detected.full;
    try {
      full = renameProposal(detected.full, { layouts: layoutNames, characters: charNames });
    } catch (e) {
      env.store.getState().notify('warning', (e as Error).message);
      return;
    }
    // todas as seções do alcance: as sem fala a compactar ainda podem ganhar o papel de fala nas caixas
    const refs = detected.refs;
    const titleOf = (r: CompactSectionRef): string =>
      findSection(doc.project, r.chapter, r.section)?.title ?? r.section;
    setPhase({ kind: 'running', done: 0, total: refs.length, title: refs[0] ? titleOf(refs[0]) : '' });
    const t0 = performance.now();
    const outcomes = await runCompaction(env.store, full, refs, {
      now: () => performance.now(),
      signal: abort.current,
      onProgress: (done, total, ref) => setPhase({ kind: 'running', done, total, title: titleOf(ref) }),
    });
    const ms = performance.now() - t0;
    lastRun.info = { outcomes, detectMs: detected.ms, runMs: ms };
    if (abort.current.aborted) return;
    const sum = summarizePlans(outcomes.map((o) => o.plan));
    env.store.getState().notify(sum.excluded ? 'warning' : 'info', resultText(sum));
    setPhase({ kind: 'done', outcomes, ms, undone: 0 });
  };

  let body: ReactNode;
  let actions: ReactNode = (
    <Button className={styles.coarse} onClick={close}>
      Fechar
    </Button>
  );
  if (gate === 'noDoc') body = <span>Abra um projeto para compactar as falas.</span>;
  else if (gate === 'readOnly')
    body = <span>{`O projeto está aberto só para leitura (${io.readOnly ?? ''}): nada seria gravado.`}</span>;
  else if (gate === 'migrating') {
    body = (
      <>
        <MessageBar intent="info">
          <MessageBarBody>{MIGRATING_TEXT}</MessageBarBody>
        </MessageBar>
        <span className={styles.hint}>
          Depois de concluir a migração esta janela continua daqui: as falas são procuradas e nada muda antes de você
          confirmar.
        </span>
      </>
    );
    actions = (
      <>
        <Button
          appearance="primary"
          className={styles.coarse}
          data-testid="compact-conclude"
          onClick={() => {
            // a pergunta do Concluir migração é OUTRA janela modal: esta sai e volta depois (respondida ou
            // cancelada). Duas modais do Fluent abertas juntas deixavam ESTA com `aria-hidden` depois que a
            // pergunta fechava (os controles sumiam para o leitor de tela — achado no Edge)
            close();
            void uiConcludeMigration(env).finally(() => openCompact(env.store, view));
          }}
        >
          Concluir migração…
        </Button>
        <Button className={styles.coarse} onClick={close}>
          Cancelar
        </Button>
      </>
    );
  } else if (gate === 'loading') {
    body = (
      <span data-compact-state="loading">
        {loading
          ? `Espere o projeto terminar de carregar (${loading.done} de ${loading.total} seções)…`
          : 'Espere o projeto terminar de carregar…'}
      </span>
    );
  } else if (phase.kind === 'running') {
    body = (
      <div data-compact-state="running" ref={statusRef} tabIndex={-1} role="status" aria-live="polite">
        <span>{`Conferindo com o original e gravando — seção ${Math.min(phase.done + 1, phase.total)} de ${phase.total} (${phase.title})…`}</span>
        <ProgressBar value={phase.total ? phase.done / phase.total : 0} max={1} thickness="medium" />
      </div>
    );
    actions = null;
  } else if (phase.kind === 'done' && doc) {
    body = <DoneView doc={doc} outcomes={phase.outcomes} ms={phase.ms} undone={phase.undone} statusRef={statusRef} />;
    const applied = phase.outcomes.filter((o) => o.status === 'applied').length;
    actions = (
      <>
        {applied && !phase.undone ? (
          <Button
            className={styles.coarse}
            data-testid="compact-undo"
            onClick={() => {
              // −1 = nada a desfazer (houve outra edição depois: ela fica)
              const n = undoCompaction(env.store, phase.outcomes);
              setPhase({ ...phase, undone: n > 0 ? n : -1 });
            }}
          >
            Desfazer a compactação
          </Button>
        ) : null}
        <Button appearance="primary" className={styles.coarse} data-testid="compact-close" onClick={close}>
          Fechar
        </Button>
      </>
    );
  } else if (doc) {
    const chapter = doc.project.chapters.find((c) => c.id === view.chapter);
    const section = findSection(doc.project, view.chapter, view.section);
    const chapterSlides = (chapter?.sections ?? []).reduce((n, s) => n + s.slides.length, 0);
    body = (
      <>
        <RadioGroup
          value={view.scope}
          onChange={(_, d) => openCompact(env.store, { ...view, scope: d.value as CompactView['scope'] })}
          aria-label="O que compactar"
        >
          <Radio
            value="section"
            className={styles.coarse}
            label={`Esta seção: ${section?.title ?? view.section} (${plural(section?.slides.length ?? 0, 'slide', 'slides')})`}
          />
          <Radio
            value="chapter"
            className={styles.coarse}
            label={`O capítulo inteiro: ${chapter?.title ?? view.chapter} (${plural(chapter?.sections.length ?? 0, 'seção', 'seções')}, ${plural(chapterSlides, 'slide', 'slides')})`}
          />
        </RadioGroup>
        {view.scope === 'section' && (chapter?.sections.length ?? 0) > 1 ? (
          <span className={styles.hint} data-compact-scope-hint>
            O capítulo inteiro de uma vez escolhe a caixa mais comum entre todas as seções (menos layouts, arquivos um
            pouco menores). Seção por seção, as falas reaproveitam os layouts de jogo e os personagens que já existem.
          </span>
        ) : null}
        {detected && detected.doc === doc && detected.key === key ? (
          <Review
            detected={detected}
            layoutNames={layoutNames}
            setLayoutNames={setLayoutNames}
            charNames={charNames}
            setCharNames={setCharNames}
          />
        ) : (
          <div className={styles.row} data-compact-state="searching">
            <Spinner size="tiny" />
            <span>Procurando falas…</span>
          </div>
        )}
      </>
    );
    const ready = !!detected?.full?.slides.length && detected.doc === doc && detected.key === key;
    actions = (
      <>
        <Button
          appearance="primary"
          className={styles.coarse}
          disabled={!ready}
          data-testid="compact-run"
          onClick={() => void run()}
        >
          Compactar
        </Button>
        <Button className={styles.coarse} onClick={close}>
          Cancelar
        </Button>
      </>
    );
  }
  return (
    <Dialog open modalType="modal" onOpenChange={(_, d) => (d.open || phase.kind === 'running' ? undefined : close())}>
      <DialogSurface className={styles.surface} aria-label="Compactar falas" data-compact-window={gate}>
        <DialogBody>
          <DialogTitle>Compactar falas</DialogTitle>
          <DialogContent className={styles.content}>{body}</DialogContent>
          {actions ? <DialogActions>{actions}</DialogActions> : null}
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// O que vai mudar (antes de confirmar)
// ---------------------------------------------------------------------------

function Review({
  detected,
  layoutNames,
  setLayoutNames,
  charNames,
  setCharNames,
}: {
  detected: Detected;
  layoutNames: Record<LayoutId, string>;
  setLayoutNames: (v: Record<LayoutId, string>) => void;
  charNames: Record<CharacterId, string>;
  setCharNames: (v: Record<CharacterId, string>) => void;
}) {
  const styles = useStyles();
  const { doc, full, error } = detected;
  if (error)
    return (
      <MessageBar intent="error">
        <MessageBarBody>{error}</MessageBarBody>
      </MessageBar>
    );
  if (!full) return <span>Esta seção não existe mais.</span>;
  const speech = full.sections.reduce((n, r) => n + r.speech, 0);
  const compacted = full.sections.reduce((n, r) => n + r.compacted, 0);
  const dependents = full.sections.reduce((n, r) => n + r.dependents, 0);
  const steps = full.sections.reduce((n, r) => n + r.steps, 0);
  const objectMode = full.sections.reduce((n, r) => n + r.objectMode, 0);
  const before = full.sections.reduce((n, r) => n + r.bytes.before, 0);
  const after = full.sections.reduce((n, r) => n + r.bytes.after, 0);
  const leftOut = full.sections.flatMap((r) => r.leftOut);
  const lost = full.sections.reduce((n, r) => n + r.lost.name + r.lost.origin + r.lost.alt, 0);
  const protectedN = full.sections.reduce((n, r) => n + r.protected, 0);
  const newChars = full.characters.filter((c) => !c.existing);
  const existing = full.characters.filter((c) => c.existing);
  const fresh = full.layouts.filter((l) => !l.existing);
  const reused = full.layouts.filter((l) => l.existing);
  const mains = newChars.filter((c) => c.variantOf === undefined);
  const variants = newChars.filter((c) => c.variantOf !== undefined);
  const nameOf = (id: CharacterId): string =>
    full.characters.find((c) => c.character.id === id)?.character.name ??
    doc.project.characters.find((c) => c.id === id)?.name ??
    id;
  if (!full.slides.length)
    return (
      <div data-compact-state="empty">
        <span>
          {speech
            ? `Nenhuma das ${plural(speech, 'fala', 'falas')} daqui pode ser compactada sem mudar o jogo.`
            : 'Nenhuma fala para compactar aqui.'}
        </span>
        <LeftOutList doc={doc} items={leftOut.map((x) => ({ slide: x.slide, why: x.detail }))} />
      </div>
    );
  return (
    <div data-compact-state="review" data-compact-proposed={full.slides.length} style={{ display: 'contents' }}>
      <span data-compact-summary>
        {`${plural(compacted, 'fala vira', 'falas viram')} fala${compacted === 1 ? '' : 's'} com layout de jogo ou vinculada${compacted === 1 ? '' : 's'}, de ${plural(speech, 'fala', 'falas')} (${plural(dependents, 'herda', 'herdam')} o palco da 1ª fala da sequência`}
        {steps ? `; mais ${plural(steps, 'passo sem fala', 'passos sem fala')}` : ''}
        {`). ${detected.refs.length === 1 ? 'A seção fica' : 'As seções ficam'} ${ratioText(before, after)} menor${detected.refs.length === 1 ? '' : 'es'} (${bytesText(before)} → ${bytesText(after)}).`}
      </span>
      {objectMode ? (
        <span className={styles.hint}>
          {`Em ${plural(objectMode, 'fala', 'falas')} a caixa continua um objeto do slide (a formatação da fala não cabe no layout) — o palco ainda é herdado.`}
        </span>
      ) : null}
      {detected.refs.length > 1 ? (
        <table className={styles.table} data-compact-sections>
          <thead>
            <tr>
              <th className={styles.cell}>Seção</th>
              <th className={styles.num}>Falas</th>
              <th className={styles.num}>Falas compactadas</th>
              <th className={styles.num}>Passos sem fala</th>
              <th className={styles.num}>Antes → depois</th>
            </tr>
          </thead>
          <tbody>
            {full.sections.map((r) => (
              <tr key={`${r.chapter}/${r.section}`}>
                <td className={styles.cell}>{findSection(doc.project, r.chapter, r.section)?.title ?? r.section}</td>
                <td className={styles.num}>{r.speech}</td>
                <td className={styles.num}>{r.compacted}</td>
                <td className={styles.num}>{r.steps}</td>
                <td className={styles.num}>{`${bytesText(r.bytes.before)} → ${bytesText(r.bytes.after)}`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      {reused.length ? (
        <>
          <span className={styles.h}>{`Layouts de jogo que já existem e passam a ser usados (${reused.length})`}</span>
          <ul className={styles.list} data-compact-layouts-existing={reused.length}>
            {reused.map((l) => (
              <li key={l.layout.id} data-compact-layout-existing={l.layout.id}>
                {`${l.layout.name} — ${plural(l.slides, 'fala', 'falas')} desta vez (a mesma caixa: nenhum layout novo para ela)`}
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {fresh.length ? (
        <>
          <span className={styles.h}>{`Layouts de jogo a criar (${fresh.length})`}</span>
          {fresh.map((l) => {
            const model = viewSlide(doc, l.model);
            return (
              <div key={l.layout.id} className={styles.row} data-compact-layout={l.layout.id}>
                {model ? (
                  <div
                    className={styles.thumb}
                    style={{ width: THUMB_W, height: (THUMB_W * doc.project.stage.h) / doc.project.stage.w }}
                  >
                    <SlideThumb slide={model} stage={doc.project.stage} fonts={doc.project.fonts} width={THUMB_W} />
                  </div>
                ) : null}
                <Field
                  label={`Nome — a caixa do ${slideNo(doc, l.model)}, em ${plural(l.slides, 'fala', 'falas')}`}
                  style={{ flexGrow: 1 }}
                >
                  <Input
                    className={styles.coarse}
                    value={layoutNames[l.layout.id] ?? l.layout.name}
                    onChange={(_, d) => setLayoutNames({ ...layoutNames, [l.layout.id]: d.value })}
                  />
                </Field>
              </div>
            );
          })}
        </>
      ) : null}
      {full.layouts.length ? (
        <span className={styles.hint}>
          Depois, mudar a caixa no Slide Mestre muda todas as falas que usam o layout de uma vez.
        </span>
      ) : null}
      {newChars.length ? (
        <>
          <span className={styles.h}>{`Personagens a criar (${newChars.length})`}</span>
          <ul className={styles.list} data-compact-characters={newChars.length}>
            {mains.slice(0, LIST_MAX).map((c) => (
              <li key={c.character.id}>
                <span className={styles.row}>
                  <span
                    className={styles.swatch}
                    style={{ backgroundColor: (c.character.color ?? '#808080').slice(0, 7) }}
                  />
                  {`${c.character.name} — ${plural(c.lines, 'fala', 'falas')}${c.character.icon ? ', com retrato' : ''}`}
                </span>
              </li>
            ))}
            {mains.length > LIST_MAX ? <li>{`e mais ${mains.length - LIST_MAX}…`}</li> : null}
          </ul>
          {variants.length ? (
            <>
              <span className={styles.hint}>
                {`${plural(variants.length, 'etiqueta tem', 'etiquetas têm')} o nome de outro personagem com outra cor: ${variants.length === 1 ? 'vira uma variante' : 'viram variantes'} (a cor da etiqueta é a das falas). Dê outro nome se quiser — as falas continuam mostrando o nome da etiqueta.`}
              </span>
              {variants.slice(0, LIST_MAX).map((c) => (
                <div key={c.character.id} className={styles.row} data-compact-variant={c.character.id}>
                  <span
                    className={styles.swatch}
                    style={{ backgroundColor: (c.character.color ?? '#808080').slice(0, 7) }}
                  />
                  <Field
                    label={`Outra cor de ${nameOf(c.variantOf as CharacterId)} — ${plural(c.lines, 'fala', 'falas')}`}
                    style={{ flexGrow: 1 }}
                  >
                    <Input
                      className={styles.coarse}
                      disabled={!renamableCharacter(full, c.character.id)}
                      value={charNames[c.character.id] ?? c.character.name}
                      onChange={(_, d) => setCharNames({ ...charNames, [c.character.id]: d.value })}
                    />
                  </Field>
                </div>
              ))}
              {variants.length > LIST_MAX ? (
                <span className={styles.hint}>{`e mais ${variants.length - LIST_MAX}…`}</span>
              ) : null}
            </>
          ) : null}
        </>
      ) : null}
      {existing.length ? (
        <span className={styles.hint}>
          {`Personagens que já existem e passam a falar: ${existing
            .slice(0, 12)
            .map((c) => (c.before ? `${c.character.name} (ganha o retrato)` : c.character.name))
            .join(', ')}${existing.length > 12 ? '…' : ''}.`}
        </span>
      ) : null}
      {leftOut.length ? (
        <>
          <span className={styles.h}>{`Ficam como estão (${leftOut.length})`}</span>
          <LeftOutList doc={doc} items={leftOut.map((x) => ({ slide: x.slide, why: x.detail }))} />
        </>
      ) : null}
      <span className={styles.hint}>
        {`Antes de gravar, cada slide é conferido com o original: o mesmo palco e, com estados de jogo sorteados, a mesma visibilidade, texto e posição de cada objeto — o que não passar fica como está. Objetos que o jogo esconde, move ou lê nunca são juntados${protectedN ? ` (${plural(protectedN, 'objeto continua', 'objetos continuam')} no slide por isso)` : ''}. Uma entrada de desfazer por seção.`}
      </span>
      {lost ? (
        <span className={styles.hint}>
          Os objetos que passam a ser herdados ficam com o nome (no Painel de Seleção) e a origem da importação da 1ª
          fala da sequência; o que aparece no jogo não muda.
        </span>
      ) : null}
    </div>
  );
}

function LeftOutList({ doc, items }: { doc: EditorDoc; items: readonly { slide: SlideId; why: string }[] }) {
  const styles = useStyles();
  if (!items.length) return null;
  return (
    <ul className={styles.list} data-compact-leftout={items.length}>
      {items.slice(0, LIST_MAX).map((x) => (
        <li key={x.slide}>{`${slideNo(doc, x.slide)}: ${x.why}`}</li>
      ))}
      {items.length > LIST_MAX ? <li>{`e mais ${items.length - LIST_MAX}…`}</li> : null}
    </ul>
  );
}

// ---------------------------------------------------------------------------
// Relatório
// ---------------------------------------------------------------------------

function DoneView({
  doc,
  outcomes,
  ms,
  undone,
  statusRef,
}: {
  doc: EditorDoc;
  outcomes: readonly SectionOutcome[];
  ms: number;
  undone: number;
  statusRef: RefObject<HTMLDivElement | null>;
}) {
  const styles = useStyles();
  const sum = useMemo(() => summarizePlans(outcomes.map((o) => o.plan)), [outcomes]);
  const title = (r: CompactSectionRef): string => findSection(doc.project, r.chapter, r.section)?.title ?? r.section;
  return (
    <div
      data-compact-state="done"
      data-compact-applied={sum.slides}
      data-compact-excluded={sum.excluded}
      style={{ display: 'contents' }}
    >
      <div ref={statusRef} tabIndex={-1} role="status" aria-live="polite" data-compact-result-region>
        {undone ? (
          <MessageBar intent="info">
            <MessageBarBody>
              {undone > 0
                ? `Compactação desfeita (${plural(undone, 'seção', 'seções')}).`
                : 'Nada a desfazer: houve outra edição depois.'}
            </MessageBarBody>
          </MessageBar>
        ) : null}
        <span data-compact-result>{resultText(sum)}</span>
      </div>
      <span className={styles.hint}>
        {`${plural(sum.linked, 'fala vinculada', 'falas vinculadas')}, ${plural(sum.layouts, 'layout de jogo novo', 'layouts de jogo novos')}, ${plural(sum.characters, 'personagem novo', 'personagens novos')}${sum.roles ? `, ${plural(sum.roles, 'caixa marcada', 'caixas marcadas')} como fala` : ''}; conferido e gravado em ${(ms / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} s.`}
      </span>
      <table className={styles.table} data-compact-report>
        <thead>
          <tr>
            <th className={styles.cell}>Seção</th>
            <th className={styles.num}>Slides compactados</th>
            <th className={styles.num}>De fora</th>
            <th className={styles.num}>Antes → depois</th>
          </tr>
        </thead>
        <tbody>
          {outcomes.map((o) => (
            <tr key={`${o.ref.chapter}/${o.ref.section}`} data-compact-outcome={o.status}>
              <td className={styles.cell}>
                {title(o.ref)}{' '}
                {o.status === 'error' || o.status === 'refused' ? (
                  <Badge appearance="tint" color="warning">
                    {o.status === 'error' ? 'não conferida' : 'recusada'}
                  </Badge>
                ) : null}
              </td>
              <td className={styles.num}>{o.status === 'applied' ? o.plan.part.slides.length : 0}</td>
              <td className={styles.num}>{o.plan.excluded.length}</td>
              <td
                className={styles.num}
              >{`${bytesText(o.plan.bytes.before)} → ${bytesText(o.status === 'applied' ? o.plan.bytes.after : o.plan.bytes.before)}`}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {outcomes.some((o) => o.plan.error) ? (
        <ul className={styles.list}>
          {outcomes
            .filter((o) => o.plan.error)
            .map((o) => (
              <li key={`${o.ref.chapter}/${o.ref.section}`}>{`${title(o.ref)}: ${o.plan.error}`}</li>
            ))}
        </ul>
      ) : null}
      {sum.excluded ? (
        <>
          <span className={styles.h}>Ficaram como estavam (a conferência com o original acusou diferença)</span>
          <LeftOutList
            doc={doc}
            items={outcomes.flatMap((o) => o.plan.excluded.map((x) => ({ slide: x.slide, why: x.why })))}
          />
        </>
      ) : null}
    </div>
  );
}

/** Pendura os ganchos de diagnóstico (`test-hooks.ts`) quando o gancho de teste do app existe (e2e no Edge). */
function exposeTestHooks(store: EditorStore): void {
  const w = globalThis as { __vnboboEditor?: Record<string, unknown> };
  const hook = w.__vnboboEditor;
  if (!hook || hook['store'] !== store || hook['compact']) return;
  void import('./test-hooks.ts').then((m) => {
    if (!hook['compact']) hook['compact'] = m.compactTestHooks(store);
  });
}

function CompactOverlay() {
  const env = useEditorEnv();
  useEffect(() => exposeTestHooks(env.store), [env.store]);
  const view = useEditor((s) => compactView(s.view));
  return view ? <CompactDialog key={`${view.chapter}/${view.section}`} view={view} /> : null;
}

export const OVERLAYS: readonly OverlayDef[] = [{ id: COMPACT_MODAL, order: 43, component: CompactOverlay }];
