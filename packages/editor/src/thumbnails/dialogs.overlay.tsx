/**
 * JANELAS da faixa de miniaturas e do Localizar (E04), como as do PowerPoint: Renomear Slide,
 * Renomear Seção, Excluir e Redirecionar… (com o `SlidePicker`) e Substituir Fontes. Abertas por
 * `view.ext.thumbnails.dialog` (`openThumbDialog`); enquanto abertas são MODAIS
 * (`store.openModal`): os atalhos do documento param (Ctrl+D/Delete não mexem no slide por trás).
 * Confirmar = um comando do documento (um desfazer).
 */
import {
  Button,
  Checkbox,
  Combobox,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  Dropdown,
  Field,
  Input,
  makeStyles,
  Option,
  Radio,
  RadioGroup,
  tokens,
} from '@fluentui/react-components';
import { DEFAULT_SUBSTITUTIONS, findSubstitution, WEB_FONTS } from '@vnbobo/fonts';
import type { FontSubstitution, SlideId } from '@vnbobo/format';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import type { OverlayDef } from '../app/extensions.tsx';
import { useEditor, useEditorEnv } from '../app/env.tsx';
import { fontsInUse, replaceFonts } from '../doc/commands/find.ts';
import { chapterExitLabel, chapterExitOf, chapterFlowOf } from '../doc/commands/chapter-flow.ts';
import { addChapter, renameSection, setChapter } from '../doc/commands/sections.ts';
import { renameSlide, SLIDE_NAME_MAX } from '../doc/commands/thumbnails.ts';
import { findSection, placeOf, type EditorDoc } from '../doc/model.ts';
import { viewSlide } from '../doc/slide-view.ts';
import { deleteSlidesFromUi } from './delete.ts';
import { setCurrentSection } from './sections.ts';
import { originNote, slideLabel } from './names.ts';
import { SlidePicker, type PickTarget } from './SlidePicker.tsx';
import { SlideSorterOverlay } from './SlideSorter.tsx';
import { ThumbCacheJanitor } from './SlideThumb.tsx';
import { openThumbDialog, thumbsExt, type ThumbDialog } from './view.ts';

const useStyles = makeStyles({
  form: { display: 'flex', flexDirection: 'column', gap: '10px' },
  hint: { fontSize: tokens.fontSizeBase200, color: tokens.colorNeutralForeground3 },
  wide: { width: '560px', maxWidth: 'calc(100vw - 32px)' },
});

/** Enquanto montada, a janela é modal no store (atalhos do documento param). */
function useModal(id: string): void {
  const env = useEditorEnv();
  useEffect(() => env.store.getState().openModal(id), [env, id]);
}

function useClose(): () => void {
  const env = useEditorEnv();
  return () => openThumbDialog(env.store, null);
}

function Frame({
  title,
  onSubmit,
  submitLabel,
  canSubmit,
  wide,
  children,
}: {
  title: string;
  onSubmit: () => void;
  submitLabel: string;
  canSubmit: boolean;
  wide?: boolean;
  children: React.ReactNode;
}) {
  const styles = useStyles();
  const close = useClose();
  useModal(`thumbnails.dialog`);
  const submit = (e: FormEvent): void => {
    e.preventDefault();
    if (canSubmit) onSubmit();
  };
  return (
    <Dialog open modalType="modal" onOpenChange={(_, d) => (d.open ? undefined : close())}>
      <DialogSurface className={wide ? styles.wide : undefined} aria-label={title}>
        <form onSubmit={submit}>
          <DialogBody>
            <DialogTitle>{title}</DialogTitle>
            <DialogContent className={styles.form}>{children}</DialogContent>
            <DialogActions>
              <Button type="submit" appearance="primary" disabled={!canSubmit}>
                {submitLabel}
              </Button>
              <Button type="button" onClick={close}>
                Cancelar
              </Button>
            </DialogActions>
          </DialogBody>
        </form>
      </DialogSurface>
    </Dialog>
  );
}

function RenameSlideDialog({ doc, slide }: { doc: EditorDoc; slide: SlideId }) {
  const env = useEditorEnv();
  const styles = useStyles();
  const close = useClose();
  const s = viewSlide(doc, slide);
  const [name, setName] = useState(s?.name ?? '');
  const place = placeOf(doc.project, slide);
  const note = originNote(doc, slide);
  return (
    <Frame
      title="Renomear Slide"
      submitLabel="Renomear"
      canSubmit={name.trim().length <= SLIDE_NAME_MAX}
      onSubmit={() => {
        env.store.getState().dispatch(renameSlide, { slide, name });
        close();
      }}
    >
      <Field
        label="Nome do slide:"
        hint={`Slide ${place?.number ?? '?'}${note ? ` (${note})` : ''}. Vazio = sem nome (mostra a seção e o 1º texto: "${slideLabel(doc, slide, 40)}").`}
      >
        <Input value={name} autoFocus maxLength={SLIDE_NAME_MAX} onChange={(_, d) => setName(d.value)} />
      </Field>
      <span className={styles.hint}>
        O nome aparece na miniatura, nos links ("Ir para: {name.trim() || 'Parque'}") e no Localizar. O número muda
        quando você insere slides; o nome não.
      </span>
    </Frame>
  );
}

function RenameSectionDialog({ doc, chapter, section }: { doc: EditorDoc; chapter: string; section: string }) {
  const env = useEditorEnv();
  const close = useClose();
  const sec = findSection(doc.project, chapter, section);
  const [title, setTitle] = useState(sec?.title ?? '');
  if (!sec) return null;
  return (
    <Frame
      title="Renomear Seção"
      submitLabel="Renomear"
      canSubmit={title.trim().length > 0}
      onSubmit={() => {
        env.store.getState().dispatch(renameSection, { chapter, section, title });
        close();
      }}
    >
      <Field label="Nome da seção:">
        <Input value={title} autoFocus onChange={(_, d) => setTitle(d.value)} />
      </Field>
    </Frame>
  );
}

/**
 * **Novo Capítulo…** (W17, erick-04): o capítulo novo (uma seção e um slide em branco) entra depois do capítulo atual e
 * aparece na tela "Capítulos" do jogo. O núcleo (`chapter.add`) existia, mas nenhuma faixa ou menu o chamava.
 */
function NewChapterDialog({ doc, after }: { doc: EditorDoc; after?: string }) {
  const env = useEditorEnv();
  const styles = useStyles();
  const close = useClose();
  const [title, setTitle] = useState(`Capítulo ${doc.project.chapters.length + 1}`);
  const where = after ? doc.project.chapters.find((c) => c.id === after)?.title : undefined;
  // W19 (autor-02): o capítulo ANTERIOR (o de `after`, senão o último) — o fim dele pode seguir para este
  const prev = after
    ? doc.project.chapters.find((c) => c.id === after)
    : doc.project.chapters[doc.project.chapters.length - 1];
  const prevFlow = prev && (prev.kind ?? 'story') === 'story' ? chapterFlowOf(doc, prev.id) : null;
  const canLink = !!prevFlow && prevFlow.tappable && prevFlow.atEnd !== 'other';
  const [link, setLink] = useState(canLink);
  const [lock, setLock] = useState(false);
  return (
    <Frame
      title="Novo Capítulo"
      submitLabel="Criar"
      canSubmit={title.trim().length > 0}
      onSubmit={() => {
        // W17 (verificador): o núcleo seleciona o slide do capítulo novo; a "seção atual" (fixada por um clique
        // num cabeçalho) passa a seguir esse slide — senão Renomear Capítulo… abriria o capítulo do cabeçalho.
        const args = {
          title,
          ...(after ? { after } : {}),
          ...(prevFlow && link && canLink ? { linkPrevious: true } : {}),
          ...(prevFlow && lock ? { lockUntilPrevious: true } : {}),
        };
        if (env.store.getState().dispatch(addChapter, args)) setCurrentSection(env, null);
        close();
      }}
    >
      <Field label="Título do capítulo:">
        <Input value={title} autoFocus onChange={(_, d) => setTitle(d.value)} data-testid="chapter-title" />
      </Field>
      {prev && prevFlow ? (
        <>
          <Checkbox
            checked={link && canLink}
            disabled={!canLink}
            onChange={(_, d) => setLink(d.checked === true)}
            label={`Ao terminar "${prev.title}", seguir para este capítulo`}
            data-testid="chapter-link-previous"
          />
          {!canLink ? (
            <span className={styles.hint}>
              O fim de "{prev.title}" não avança pelo toque (ou tem ações próprias): depois, ponha nele um botão com
              Hiperlink para o 1º slide deste capítulo (Ctrl+K).
            </span>
          ) : null}
          <Checkbox
            checked={lock}
            onChange={(_, d) => setLock(d.checked === true)}
            label={`Na tela Capítulos, liberar só depois de terminar "${prev.title}"`}
            data-testid="chapter-lock"
          />
        </>
      ) : null}
      <span className={styles.hint}>
        {where ? `Entra depois de "${where}", ` : 'Entra no fim, '}com uma seção e um slide em branco. No jogo, ele
        aparece na tela Capítulos; o título e o que acontece ao terminar mudam depois em Renomear Capítulo….
      </span>
    </Frame>
  );
}

/** **Renomear Capítulo…** (W17, erick-04): o título e, se quiser, o início no slide selecionado. */
function ChapterDialog({ doc, chapter }: { doc: EditorDoc; chapter: string }) {
  const env = useEditorEnv();
  const styles = useStyles();
  const close = useClose();
  const c = doc.project.chapters.find((x) => x.id === chapter);
  const [title, setTitle] = useState(c?.title ?? '');
  const sel = env.store.getState().selection.slide;
  const here = sel ? placeOf(doc.project, sel) : null;
  const canStart = !!c && !!sel && here?.chapter === chapter && c.start !== sel;
  const [start, setStart] = useState(false);
  // W19 (autor-02): o que o fim do capítulo faz e se ele trava até o anterior terminar
  const flow = useMemo(() => chapterFlowOf(doc, chapter), [doc, chapter]);
  // W19 (correção final): o "Voltar…" diz para onde o jogo vai de verdade (só o capítulo do começo volta ao título)
  const exit = useMemo(() => chapterExitLabel(doc, chapterExitOf(doc, chapter)), [doc, chapter]);
  const [atEnd, setAtEnd] = useState<'title' | 'next' | 'other'>(flow.atEnd);
  const [locked, setLocked] = useState(flow.locked);
  if (!c) return null;
  const startPlace = placeOf(doc.project, c.start);
  const endPlace = flow.end ? placeOf(doc.project, flow.end) : null;
  const canChoose = flow.tappable && flow.atEnd !== 'other' && !!flow.next;
  return (
    <Frame
      title="Renomear Capítulo"
      submitLabel="OK"
      canSubmit={title.trim().length > 0}
      onSubmit={() => {
        env.store.getState().dispatch(setChapter, {
          chapter,
          title,
          ...(start && canStart && sel ? { start: sel } : {}),
          ...(canChoose && atEnd !== flow.atEnd && atEnd !== 'other' ? { atEnd } : {}),
          ...(flow.previous && locked !== flow.locked ? { locked } : {}),
        });
        close();
      }}
    >
      <Field label="Título do capítulo:">
        <Input value={title} autoFocus onChange={(_, d) => setTitle(d.value)} data-testid="chapter-title" />
      </Field>
      {canStart ? (
        <Checkbox
          checked={start}
          onChange={(_, d) => setStart(d.checked === true)}
          label={`Começar o capítulo no slide selecionado (slide ${here?.number ?? '?'})`}
          data-testid="chapter-start-here"
        />
      ) : null}
      <span className={styles.hint}>
        Hoje o capítulo começa no slide {startPlace?.number ?? '?'}. O título aparece na tela Capítulos do jogo.
      </span>
      {(c.kind ?? 'story') === 'story' ? (
        <>
          <Field label={`Ao terminar este capítulo (slide ${endPlace?.number ?? '?'}, o último):`}>
            {canChoose ? (
              <RadioGroup
                value={atEnd}
                onChange={(_, d) => setAtEnd(d.value as 'title' | 'next')}
                data-testid="chapter-at-end"
              >
                <Radio value="title" label={exit} />
                <Radio value="next" label={`Seguir para o próximo capítulo ("${flow.next?.title ?? ''}")`} />
              </RadioGroup>
            ) : (
              <span className={styles.hint} data-testid="chapter-at-end-hint">
                {!flow.next
                  ? `É o último capítulo da história. Ao terminar: ${exit.charAt(0).toLowerCase()}${exit.slice(1)}.`
                  : flow.atEnd === 'next'
                    ? flow.tappable
                      ? `Segue para "${flow.next.title}".`
                      : // W19 (correção final): o passo que avança sozinho só GUARDA a ligação (chapter-ends.ts)
                        `O último slide avança sozinho: a ida para "${flow.next.title}" fica guardada nele e vale no slide que você puser depois dele (uma fala ou um slide que espera o toque).`
                    : flow.atEnd === 'other'
                      ? 'O último slide tem ações próprias ao toque (Configurações de Ação › Slide).'
                      : `O último slide não avança pelo toque: para seguir para "${flow.next.title}", ponha nele um botão com Hiperlink para o 1º slide de lá (Ctrl+K).`}
              </span>
            )}
          </Field>
          {flow.previous ? (
            <Checkbox
              checked={locked}
              onChange={(_, d) => setLocked(d.checked === true)}
              label={`Na tela Capítulos, liberar só depois de terminar "${flow.previous.title}"`}
              data-testid="chapter-lock"
            />
          ) : null}
          {flow.customUnlock ? <span className={styles.hint}>Hoje ele libera quando: {flow.customUnlock}</span> : null}
        </>
      ) : null}
    </Frame>
  );
}

function DeleteToDialog({ doc, ids }: { doc: EditorDoc; ids: readonly SlideId[] }) {
  const env = useEditorEnv();
  const styles = useStyles();
  const close = useClose();
  const [target, setTarget] = useState<PickTarget | null>(null);
  const many = ids.length > 1;
  const confirm = (t: PickTarget | null): void => {
    if (!t || t.kind !== 'slide') return;
    // links e saves dos excluídos vão para o slide escolhido (núcleo: `deleteSlides({ retargetTo })`)
    deleteSlidesFromUi(env, ids, t.slide);
    close();
  };
  const first = ids[0] as SlideId;
  return (
    <Frame
      title={many ? `Excluir ${ids.length} slides e redirecionar` : 'Excluir slide e redirecionar'}
      submitLabel="Excluir"
      canSubmit={target?.kind === 'slide'}
      wide
      onSubmit={() => confirm(target)}
    >
      <span className={styles.hint}>
        {many
          ? `Os ${ids.length} slides selecionados serão excluídos`
          : `O slide ${placeOf(doc.project, first)?.number ?? ''} será excluído`}
        . Links de outros slides e saves dos jogadores que levavam {many ? 'a eles' : 'a ele'} passam a levar ao slide
        escolhido abaixo (Ctrl+Z desfaz tudo).
      </span>
      <SlidePicker
        value={target}
        onChange={setTarget}
        onPick={confirm}
        exclude={ids}
        height={320}
        autoFocus
        label="Redirecionar para"
      />
    </Frame>
  );
}

/** Substituta livre da fonte nova (tabela padrão do `@vnbobo/fonts` ou a própria fonte livre). */
export function substitutionFor(font: string): FontSubstitution | undefined {
  const s = findSubstitution(font);
  if (s) return s;
  return WEB_FONTS[font] ? { family: font, metricCompatible: true } : undefined;
}

function ReplaceFontsDialog({ doc }: { doc: EditorDoc }) {
  const env = useEditorEnv();
  const styles = useStyles();
  const close = useClose();
  const used = useMemo(() => fontsInUse(doc), [doc]);
  const [from, setFrom] = useState(used[0]?.font ?? '');
  const [to, setTo] = useState('');
  const choices = useMemo(
    () =>
      [...new Set([...used.map((u) => u.font), ...Object.keys(DEFAULT_SUBSTITUTIONS), ...Object.keys(WEB_FONTS)])].sort(
        (a, b) => a.localeCompare(b),
      ),
    [used],
  );
  const web = (f: string): string => {
    const sub = doc.project.fonts.substitutions[f] ?? substitutionFor(f);
    return sub && sub.family !== f ? ` (na web: ${sub.family})` : '';
  };
  const target = to.trim();
  return (
    <Frame
      title="Substituir Fonte"
      submitLabel="Substituir"
      canSubmit={!!from && !!target && from !== target}
      onSubmit={() => {
        const sub = doc.project.fonts.substitutions[target] ? undefined : substitutionFor(target);
        env.store.getState().flushPending(); // digitação pendente antes da troca (EDITOR §4.7; pedido do E09, W5)
        const ok = env.store
          .getState()
          .dispatch(replaceFonts, { from, to: target, ...(sub ? { substitution: sub } : {}) });
        if (ok)
          env.store.getState().notify('info', `"${from}" trocada por "${target}" em todos os textos (Ctrl+Z desfaz).`);
        close();
      }}
    >
      <Field label="Substituir:">
        <Dropdown
          value={from ? `${from}${web(from)}` : ''}
          selectedOptions={from ? [from] : []}
          onOptionSelect={(_, d) => setFrom(d.optionValue ?? '')}
          aria-label="Fonte a substituir"
        >
          {used.map((u) => (
            <Option key={u.font} value={u.font} text={u.font}>
              {`${u.font}${web(u.font)} — ${u.runs} ${u.runs === 1 ? 'trecho' : 'trechos'}`}
            </Option>
          ))}
        </Dropdown>
      </Field>
      <Field label="Por:" {...(target ? { hint: `Fonte do jogo${web(target) || ' (na web: a própria)'}.` } : {})}>
        <Combobox
          freeform
          value={to}
          onInput={(e) => setTo((e.target as HTMLInputElement).value)}
          onOptionSelect={(_, d) => setTo(d.optionValue ?? '')}
          aria-label="Fonte nova"
          placeholder="Escolha ou digite"
        >
          {choices.map((f) => (
            <Option key={f} value={f} text={f}>
              {`${f}${web(f)}`}
            </Option>
          ))}
        </Combobox>
      </Field>
      <span className={styles.hint}>
        O jogo nunca usa fontes da Microsoft: cada fonte do PowerPoint é desenhada com uma substituta livre ("na web").
      </span>
    </Frame>
  );
}

function DialogHost() {
  const doc = useEditor((s) => s.doc);
  const dialog = useEditor((s) => thumbsExt(s.view).dialog) as ThumbDialog | null;
  if (!doc || !dialog) return null;
  // `key`: abrir de novo (outro slide) recomeça o formulário
  switch (dialog.kind) {
    case 'renameSlide':
      return <RenameSlideDialog key={`rs:${dialog.slide}`} doc={doc} slide={dialog.slide} />;
    case 'renameSection':
      return (
        <RenameSectionDialog
          key={`rn:${dialog.chapter}/${dialog.section}`}
          doc={doc}
          chapter={dialog.chapter}
          section={dialog.section}
        />
      );
    case 'deleteTo':
      return <DeleteToDialog key={`dt:${dialog.ids.join(',')}`} doc={doc} ids={dialog.ids} />;
    case 'newChapter':
      return (
        <NewChapterDialog
          key={`nc:${dialog.after ?? ''}`}
          doc={doc}
          {...(dialog.after ? { after: dialog.after } : {})}
        />
      );
    case 'chapter':
      return <ChapterDialog key={`ch:${dialog.chapter}`} doc={doc} chapter={dialog.chapter} />;
    case 'replaceFonts':
      return <ReplaceFontsDialog doc={doc} />;
    default:
      return null;
  }
}

export const OVERLAYS: readonly OverlayDef[] = [
  // invisível: o cache de miniaturas segue o projeto aberto (descarta o anterior)
  { id: 'thumbnails.cache', order: 0, component: ThumbCacheJanitor },
  { id: 'thumbnails.sorter', order: 10, component: SlideSorterOverlay },
  { id: 'thumbnails.dialogs', order: 50, component: DialogHost },
];
