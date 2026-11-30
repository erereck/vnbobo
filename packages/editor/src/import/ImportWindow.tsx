/**
 * Janela **Importar do PowerPoint** (F7, I2 — PLANO_F7 I2): escolher a PASTA DO JOGO (preferido: uma permissão só
 * leitura) ou os ARQUIVOS (um por capítulo), o nome do jogo, os capítulos (ordem, título, código), o perfil e onde
 * salvar → **Importar** → progresso por slide com **Cancelar** → o projeto abre "em migração" com o Relatório da
 * importação. Também **Reimportar do PowerPoint** (os originais lembrados ou escolhidos de novo) e **Importar como
 * cópia**. Enquanto aberta é MODAL no store (`openModal`): os atalhos do documento param.
 *
 * Sem os seletores do navegador (`showDirectoryPicker`), os botões abrem `<input type="file">` — a pasta pelo
 * `webkitdirectory` (sem handle: a reimportação pede de novo).
 *
 * Dono: I2 (F7).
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
  Field,
  Input,
  makeStyles,
  MessageBar,
  MessageBarBody,
  MessageBarTitle,
  ProgressBar,
  Radio,
  RadioGroup,
  Spinner,
  tokens,
} from '@fluentui/react-components';
import { ArrowDownRegular } from '@fluentui/react-icons/svg/arrow-down';
import { ArrowUpRegular } from '@fluentui/react-icons/svg/arrow-up';
import { FolderOpenRegular } from '@fluentui/react-icons/svg/folder-open';
import { DocumentMultipleRegular } from '@fluentui/react-icons/svg/document-multiple';
import { useEffect, useRef, useState } from 'react';
import { useStore } from 'zustand';
import { useEditorEnv } from '../app/env.tsx';
import { draftProblems, moveChapter, renumberDefaults, type ChapterChoice, type ImportDraft } from './plan.ts';
import { formatMB } from './report.ts';
import {
  canPickOriginals,
  cancelImport,
  chooseFiles,
  chooseFolder,
  chooseTargetFolder,
  closeImportWindow,
  importAsCopy,
  openImportWindow,
  setDraftTitle,
  setProfileChoice,
  startImport,
  updateDraft,
  takeFilesInput,
  takeFolderInput,
  takeProfileFile,
  targetServer,
} from './run.ts';
import { importStore, isBusy, type ImportState } from './state.ts';
import { hasServer } from '../app/host.ts';

const useStyles = makeStyles({
  surface: { width: '760px', maxWidth: 'calc(100vw - 32px)' },
  content: {
    display: 'flex',
    flexDirection: 'column',
    gap: '12px',
    maxHeight: 'calc(100vh - 220px)',
    overflowY: 'auto',
    '& > *': { flexShrink: 0 },
  },
  row: { display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' },
  muted: { color: tokens.colorNeutralForeground3, fontSize: tokens.fontSizeBase200 },
  chapters: { listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: '6px' },
  chapter: {
    display: 'grid',
    gridTemplateColumns: 'auto 1fr 110px auto auto',
    gap: '8px',
    alignItems: 'center',
    padding: '4px 6px',
    border: `1px solid ${tokens.colorNeutralStroke2}`,
    borderRadius: tokens.borderRadiusMedium,
  },
  file: { gridColumn: '2 / span 4', fontSize: tokens.fontSizeBase200, color: tokens.colorNeutralForeground3 },
  hidden: { display: 'none' },
  // alvo de toque ≥ 44 px (CLAUDE.md, mobile-first) nos botões de mover
  move: { minWidth: '44px', minHeight: '44px' },
});

function useElapsed(s: ImportState): number {
  const [now, setNow] = useState(() => Date.now());
  const running = isBusy(s);
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [running]);
  return s.startedAt ? Math.max(0, (now - s.startedAt) / 1000) : 0;
}

/** Os botões de escolher (seletor do navegador ou `<input>` escondido). */
function Pickers({ reimport }: { reimport: boolean }) {
  const env = useEditorEnv();
  const styles = useStyles();
  const folderInput = useRef<HTMLInputElement>(null);
  const filesInput = useRef<HTMLInputElement>(null);
  const pickers = canPickOriginals();
  useEffect(() => {
    // `webkitdirectory` não é propriedade do React: liga direto no elemento
    folderInput.current?.setAttribute('webkitdirectory', '');
  }, []);
  return (
    <div className={styles.row}>
      <Button
        appearance="primary"
        icon={<FolderOpenRegular />}
        onClick={() => (pickers ? void chooseFolder(env) : folderInput.current?.click())}
        data-testid="import-pick-folder"
      >
        {reimport ? 'Escolher a pasta do jogo…' : 'Escolher pasta do jogo…'}
      </Button>
      <Button
        icon={<DocumentMultipleRegular />}
        onClick={() => (pickers ? void chooseFiles(env) : filesInput.current?.click())}
        data-testid="import-pick-files"
      >
        Escolher arquivos…
      </Button>
      <input
        ref={folderInput}
        className={styles.hidden}
        type="file"
        multiple
        data-testid="import-folder-input"
        onChange={(e) => {
          const files = [...(e.currentTarget.files ?? [])];
          e.currentTarget.value = '';
          if (files.length) void takeFolderInput(env, files);
        }}
      />
      <input
        ref={filesInput}
        className={styles.hidden}
        type="file"
        multiple
        accept=".pptx,.pptm,.ppsx,.ppsm"
        data-testid="import-files-input"
        onChange={(e) => {
          const files = [...(e.currentTarget.files ?? [])];
          e.currentTarget.value = '';
          if (files.length) void takeFilesInput(env, files);
        }}
      />
    </div>
  );
}

function ChapterRow({
  c,
  index,
  count,
  editable,
  onChange,
  onMove,
}: {
  c: ChapterChoice;
  index: number;
  count: number;
  editable: boolean;
  onChange(next: ChapterChoice): void;
  onMove(delta: -1 | 1): void;
}) {
  const styles = useStyles();
  return (
    <li className={styles.chapter} data-testid={`import-chapter-${index}`}>
      <Checkbox
        checked={c.include}
        disabled={!editable}
        onChange={(_, d) => onChange({ ...c, include: !!d.checked })}
        aria-label={`Importar ${c.name}`}
      />
      <Input
        value={c.title}
        disabled={!editable || !c.include}
        onChange={(_, d) => onChange({ ...c, title: d.value })}
        aria-label="Título do capítulo"
      />
      <Input
        value={c.chapter}
        disabled={!editable || !c.include}
        onChange={(_, d) => onChange({ ...c, chapter: d.value.toLowerCase() })}
        aria-label="Código do capítulo"
        title="Código do capítulo (letras minúsculas e números)"
      />
      <Button
        className={styles.move}
        appearance="subtle"
        icon={<ArrowUpRegular />}
        disabled={!editable || index === 0}
        onClick={() => onMove(-1)}
        aria-label="Subir"
      />
      <Button
        className={styles.move}
        appearance="subtle"
        icon={<ArrowDownRegular />}
        disabled={!editable || index === count - 1}
        onClick={() => onMove(1)}
        aria-label="Descer"
      />
      <span className={styles.file}>
        {c.path} · {formatMB(c.size)}
      </span>
    </li>
  );
}

function DraftForm({ s }: { s: ImportState }) {
  const env = useEditorEnv();
  const styles = useStyles();
  const d = s.draft as ImportDraft;
  const editable = s.mode !== 'reimport';
  const profileInput = useRef<HTMLInputElement>(null);
  const dataFiles = d.dataDir && d.origin.kind === 'folder' ? countUnder(d.origin.tree, d.dataDir) : 0;
  const setChapters = (chapters: ChapterChoice[]): void => updateDraft(env, { chapters });
  return (
    <>
      {editable ? (
        <div className={styles.row}>
          <Field label="Nome do jogo" style={{ flexGrow: 1 }}>
            <Input value={d.title} onChange={(_, v) => setDraftTitle(env, v.value)} data-testid="import-title" />
          </Field>
          <Field label="Pasta do projeto" hint="letras minúsculas, números, - e _">
            <Input
              value={d.id}
              onChange={(_, v) => updateDraft(env, { id: v.value.toLowerCase() })}
              data-testid="import-id"
            />
          </Field>
        </div>
      ) : (
        <div className={styles.muted}>
          Projeto: {d.title} ({d.id})
        </div>
      )}
      <div className={styles.muted}>
        {d.origin.kind === 'folder' ? `Pasta do jogo: ${d.origin.name}` : 'Arquivos escolhidos'} · cada apresentação
        vira um capítulo, nesta ordem
      </div>
      <ul className={styles.chapters} data-testid="import-chapters">
        {d.chapters.map((c, i) => (
          <ChapterRow
            key={c.path}
            c={c}
            index={i}
            count={d.chapters.length}
            editable={editable}
            onChange={(next) => setChapters(renumberDefaults(d.chapters.map((x, k) => (k === i ? next : x))))}
            onMove={(delta) => setChapters(moveChapter(d.chapters, i, delta))}
          />
        ))}
      </ul>
      {d.dataDir ? (
        <div className={styles.muted} data-testid="import-data">
          Pasta de dados do jogo: {d.dataDir} ({dataFiles.toLocaleString('pt-BR')} arquivos — tabelas, músicas, imagens)
        </div>
      ) : null}
      {s.sizeChanged.length ? (
        <MessageBar intent="warning" layout="multiline">
          <MessageBarBody>
            {s.sizeChanged.join(', ')} {s.sizeChanged.length === 1 ? 'mudou de tamanho' : 'mudaram de tamanho'} desde a
            importação anterior (alguém salvou o PowerPoint de novo). A reimportação usa a versão de agora.
          </MessageBarBody>
        </MessageBar>
      ) : null}
      {editable ? (
        <Field label="Regras de importação (perfil)">
          <RadioGroup
            value={s.profile.kind}
            onChange={(_, v) => {
              if (v.value === 'generic') setProfileChoice(env, { kind: 'generic' });
              else if (v.value === 'project') setProfileChoice(env, { kind: 'project' });
              else profileInput.current?.click();
            }}
            data-testid="import-profile"
          >
            <Radio value="generic" label="Genérico — recomendado" />
            {s.info?.profile ? <Radio value="project" label={`O do projeto (${s.info.profile.id})`} /> : null}
            <Radio
              value="file"
              label={s.profile.kind === 'file' ? `Arquivo de perfil: ${s.profile.name}` : 'Arquivo de perfil…'}
            />
          </RadioGroup>
          <input
            ref={profileInput}
            className={styles.hidden}
            type="file"
            accept=".json,application/json"
            onChange={(e) => {
              const f = e.currentTarget.files?.[0];
              e.currentTarget.value = '';
              if (f) void takeProfileFile(env, f);
            }}
          />
        </Field>
      ) : (
        <div className={styles.muted}>
          Regras: {s.info?.profile ? `as do projeto (${s.info.profile.id})` : 'as do projeto'} · as edições feitas no
          editor ({s.info?.patchFiles.length ?? 0} arquivo(s) de correções) são reaplicadas
        </div>
      )}
      {editable && canPickOriginals() ? (
        <Field label="Onde salvar">
          <RadioGroup
            value={s.target.kind}
            onChange={(_, v) => (v.value === 'server' ? targetServer(env) : void chooseTargetFolder(env))}
          >
            <Radio value="server" label={hasServer() ? 'Na pasta de projetos do VNbobo' : 'Neste navegador'} />
            <Radio
              value="folder"
              label={s.target.kind === 'folder' ? `Na pasta ${s.target.name}` : 'Numa pasta do computador…'}
            />
          </RadioGroup>
        </Field>
      ) : null}
    </>
  );
}

function countUnder(tree: ReadonlyMap<string, unknown>, dir: string): number {
  const prefix = `${dir.toLowerCase()}/`;
  let n = 0;
  for (const k of tree.keys()) if (k.toLowerCase().startsWith(prefix)) n++;
  return n;
}

function Running({ s }: { s: ImportState }) {
  const styles = useStyles();
  const elapsed = useElapsed(s);
  const p = s.progress;
  const chapters = s.draft?.chapters.filter((c) => c.include) ?? [];
  const idx = p ? chapters.findIndex((c) => c.chapter === p.chapter) : -1;
  const fraction =
    p && chapters.length && idx >= 0 ? Math.min(1, (idx + p.slide / Math.max(1, p.of)) / chapters.length) : undefined;
  const title = idx >= 0 ? chapters[idx]?.title : p?.chapter;
  return (
    <div data-testid="import-progress">
      {s.phase === 'preparing' ? (
        <Spinner size="small" label="Conferindo o projeto e os arquivos do PowerPoint…" />
      ) : s.phase === 'finishing' ? (
        <Spinner size="small" label="Gravando e abrindo o projeto…" />
      ) : (
        <>
          <ProgressBar {...(fraction !== undefined ? { value: fraction } : {})} thickness="large" />
          <div className={styles.row} style={{ marginTop: 8 }}>
            {p ? (
              <span>
                {title}: slide {p.slide.toLocaleString('pt-BR')} de {p.of.toLocaleString('pt-BR')} ·{' '}
                {p.slides.toLocaleString('pt-BR')} slides convertidos
              </span>
            ) : (
              <span>Abrindo os arquivos…</span>
            )}
          </div>
        </>
      )}
      <div className={styles.muted}>{Math.floor(elapsed)} s · o PowerPoint original só é lido, nunca alterado</div>
    </div>
  );
}

export function ImportWindow() {
  const env = useEditorEnv();
  const styles = useStyles();
  const s = useStore(importStore(env.store));
  useEffect(() => env.store.getState().openModal('import.window'), [env]);
  const busy = isBusy(s);
  const reimport = s.mode === 'reimport';
  const title = reimport
    ? 'Reimportar do PowerPoint'
    : s.mode === 'copy'
      ? 'Importar como cópia'
      : 'Importar do PowerPoint';
  const problems = s.draft ? draftProblems(s.draft) : [];
  const close = (): void => closeImportWindow(env);
  return (
    <Dialog open modalType="modal" onOpenChange={(_, d) => (d.open || busy ? undefined : close())}>
      <DialogSurface className={styles.surface} aria-label={title} data-testid="import-dialog" data-phase={s.phase}>
        <DialogBody>
          <DialogTitle>{title}</DialogTitle>
          <DialogContent className={styles.content}>
            {s.phase === 'choose' && !s.draft ? (
              <div className={styles.muted}>
                {reimport && s.needOriginals?.length
                  ? `Escolha de novo a pasta do jogo (ou os arquivos): ${s.needOriginals.join(', ')}. O editor confere o nome e o tamanho de cada um.`
                  : 'Escolha a pasta do jogo (recomendado para jogos com vários arquivos e uma pasta Data) ou as apresentações, uma por capítulo. Os arquivos do PowerPoint só são lidos — nunca alterados.'}
              </div>
            ) : null}
            {s.phase === 'choose' && (!s.draft || s.needOriginals) ? <Pickers reimport={reimport} /> : null}
            {s.phase === 'choose' && s.draft ? <DraftForm s={s} /> : null}
            {busy ? <Running s={s} /> : null}
            {s.refusal ? (
              <MessageBar intent="warning" layout="multiline" data-testid="import-refusal">
                <MessageBarBody>
                  <MessageBarTitle>
                    {s.refusal.code === 'owned' ? 'Projeto do editor' : 'Não foi possível importar aqui'}
                  </MessageBarTitle>
                  {s.refusal.message}
                  {s.refusal.code === 'exists' && s.refusal.suggestion && s.draft ? (
                    <div className={styles.row} style={{ marginTop: 6 }}>
                      <Button
                        size="small"
                        onClick={() => updateDraft(env, { id: s.refusal?.suggestion as string })}
                        data-testid="import-use-suggestion"
                      >
                        Usar a pasta "{s.refusal.suggestion}"
                      </Button>
                    </div>
                  ) : null}
                  {s.refusal.code === 'owned' && s.info ? (
                    <div className={styles.row} style={{ marginTop: 6 }}>
                      <Button size="small" onClick={() => void importAsCopy(env)} data-testid="import-as-copy">
                        Importar como cópia
                      </Button>
                    </div>
                  ) : null}
                </MessageBarBody>
              </MessageBar>
            ) : null}
            {s.message ? (
              <MessageBar
                intent={s.phase === 'failed' ? 'error' : 'warning'}
                layout="multiline"
                data-testid="import-message"
              >
                <MessageBarBody>{s.message}</MessageBarBody>
              </MessageBar>
            ) : null}
            {s.phase === 'cancelled' ? (
              <MessageBar intent="info" data-testid="import-cancelled">
                <MessageBarBody>Importação cancelada. Nada foi gravado.</MessageBarBody>
              </MessageBar>
            ) : null}
            {s.phase === 'choose' && s.draft && problems.length ? (
              <ul className={styles.muted} data-testid="import-problems">
                {problems.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            ) : null}
          </DialogContent>
          <DialogActions>
            {s.phase === 'choose' && s.draft ? (
              <Button
                appearance="primary"
                disabled={problems.length > 0 || (s.refusal?.code === 'owned' && s.mode !== 'copy')}
                onClick={() => void startImport(env)}
                data-testid="import-start"
              >
                {reimport ? 'Reimportar' : 'Importar'}
              </Button>
            ) : null}
            {s.phase === 'failed' || s.phase === 'cancelled' ? (
              <Button onClick={() => openImportWindow(env)} data-testid="import-again">
                Importar de novo
              </Button>
            ) : null}
            {busy ? (
              <Button onClick={() => cancelImport(env)} disabled={s.phase === 'finishing'} data-testid="import-cancel">
                Cancelar
              </Button>
            ) : (
              <Button onClick={close} data-testid="import-close">
                {s.phase === 'choose' ? 'Cancelar' : 'Fechar'}
              </Button>
            )}
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}
