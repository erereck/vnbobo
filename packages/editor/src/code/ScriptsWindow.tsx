/**
 * A janela **Editor de Scripts** (Desenvolvedor › Editor de Scripts, **Alt+F11** — dono: L10; PLANO_F6 L10;
 * F6_DESENHO §D7.2), como o Editor do Visual Basic do PowerPoint: **Arquivos** à esquerda (os `scripts/` do projeto,
 * os tipos gerados e a **Referência VBA** do projeto importado — SÓ LEITURA), o código (CodeMirror 6, abas por
 * arquivo) no meio, a **Ajuda da API** à direita e **Problemas | Console** embaixo. Bloco PREGUIÇOSO (o CodeMirror e a
 * documentação só carregam quando a janela abre — critério (h)).
 *
 * - Digitar muda só o RASCUNHO da aba (`drafts.ts`, FORA da janela: fechar/esconder/desmontar não o perde); ele entra
 *   no documento (um comando por arquivo, `script.write`) no Salvar (Ctrl+B/Ctrl+S — o Salvar de sempre, que grava
 *   pelo `fs/`), no F5, ao FECHAR ou esconder a janela e em todo `flushPending` do editor. Com a prévia aberta,
 *   salvar RECARREGA o script nela (`code/live.ts`).
 * - Problemas: os lints pt-BR (navegar, `eval`, `Math.random`, import proibido, VBA colado) ao digitar; erros de
 *   SINTAXE pelo leitor do CodeMirror; erros de TIPO pelo TS 7 do servidor 500 ms depois de parar de digitar (ou só
 *   sintaxe no pacote portátil); no Salvar, também as recusas do empacotador.
 * - **Usar neste slide**: cria as peças que faltam no slide selecionado e liga o módulo ("Minigame deste slide" da
 *   L06 abre logo depois, para os resultados). **Jogar (F5)** (o botão, F5 ou Shift+F5 com o foco na janela): a
 *   prévia no slide que usa o minigame.
 * - Projeto sem a confiança do navegador: tudo SÓ LEITURA, com o botão "Confiar neste projeto" (F6_DESENHO §D7.6).
 * - Com a prévia aberta e "encaixado" (Alt+F11 na prévia), a janela fica à DIREITA, por cima do jogo.
 */
import {
  Button,
  makeStyles,
  Menu,
  MenuItem,
  MenuList,
  MenuPopover,
  MenuTrigger,
  MessageBar,
  MessageBarActions,
  MessageBarBody,
  Tab,
  TabList,
  tokens,
  Tooltip,
} from '@fluentui/react-components';
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import type { SlideId } from '@vnbobo/format';
import { openActionsPane } from '../actions/view.ts';
import { uiSave } from '../app/backstage/actions.ts';
import { useEditor, useEditorEnv } from '../app/env.tsx';
import { placeOf } from '../doc/model.ts';
import { devLocation } from '../io/dev-source.ts';
import { listScripts } from '../io/doc-files.ts';
import { ConsolePanel } from '../preview/console-panel.tsx';
import { openPreview } from '../preview/view.ts';
import {
  authorScriptFiles,
  checkScripts,
  scriptModuleRefs,
  scriptsStatus,
  vbaFiles,
  vbaText,
  writeTypes,
} from './client.ts';
import { completeAt, projectNames, slidesUsingModule } from './complete.ts';
import { useScriptOnSlide } from './doc-commands.ts';
import { exportsOfText } from './exports.ts';
import { HelpPane } from './HelpPane.tsx';
import { dropScriptDraft, scriptDrafts, setScriptDraft, subscribeScriptDrafts } from './drafts.ts';
import {
  ensureAuthorScripts,
  ensureScriptsWatch,
  flushScriptDrafts,
  onExternalScriptChange,
  previewReloading,
} from './live.ts';
import { isAuthorScript, isGeneratedTypesFile } from './paths.ts';
import { looseProblems, problemsOf, type Problem } from './problems.ts';
import type { ScriptDiagnostic, ScriptsStatus } from './protocol.ts';
import type { SurfaceDiagnostic } from './surface.tsx';
import { SCRIPT_KINDS } from './templates.ts';
import {
  isProjectTrusted,
  projectHasScripts,
  projectTrustKey,
  setTrust,
  subscribeTrust,
  trustVersion,
} from './trust.ts';
import {
  closeScripts,
  closeTab,
  codeExt,
  openNewScript,
  openScripts,
  SCRIPTS_DOCK_WIDTH,
  SCRIPTS_MODAL,
  setBottomTab,
} from './view.ts';
import { hasServer } from '../app/host.ts';

/** O CodeMirror num bloco PRÓPRIO (critério (h): a superfície ≤ 150 KB gzip, medida sozinha). */
const CodeSurface = lazy(() => import('./surface.tsx'));

const useStyles = makeStyles({
  root: {
    position: 'fixed',
    inset: '0',
    zIndex: 1000,
    display: 'flex',
    flexDirection: 'column',
    backgroundColor: tokens.colorNeutralBackground2,
    color: tokens.colorNeutralForeground1,
  },
  docked: {
    left: 'auto',
    width: SCRIPTS_DOCK_WIDTH,
    zIndex: 1150,
    boxShadow: '-4px 0 16px rgba(0,0,0,0.35)',
  },
  bar: {
    display: 'flex',
    alignItems: 'center',
    gap: '4px',
    flexWrap: 'wrap',
    padding: '4px 8px',
    borderBottom: `1px solid ${tokens.colorNeutralStroke2}`,
    backgroundColor: tokens.colorNeutralBackground1,
    flexShrink: 0,
  },
  title: { fontWeight: 600, marginRight: '8px' },
  body: { display: 'flex', flexGrow: 1, minHeight: 0 },
  side: {
    width: '230px',
    flexShrink: 0,
    overflowY: 'auto',
    borderRight: `1px solid ${tokens.colorNeutralStroke2}`,
    backgroundColor: tokens.colorNeutralBackground1,
    padding: '4px',
    fontSize: '12px',
  },
  sideHead: { fontWeight: 600, margin: '10px 4px 2px', color: tokens.colorNeutralForeground2 },
  file: {
    display: 'flex',
    alignItems: 'center',
    gap: '4px',
    width: '100%',
    textAlign: 'start',
    padding: '4px 6px',
    border: 'none',
    borderRadius: tokens.borderRadiusMedium,
    background: 'none',
    cursor: 'pointer',
    font: 'inherit',
    minHeight: '28px',
    ':hover': { backgroundColor: tokens.colorNeutralBackground1Hover },
    '@media (pointer: coarse)': { minHeight: '44px' },
  },
  fileActive: { backgroundColor: tokens.colorBrandBackground2 },
  center: { display: 'flex', flexDirection: 'column', flexGrow: 1, minWidth: 0, minHeight: 0 },
  tabs: { display: 'flex', overflowX: 'auto', flexShrink: 0, backgroundColor: tokens.colorNeutralBackground3 },
  tab: {
    display: 'flex',
    alignItems: 'center',
    gap: '4px',
    padding: '4px 4px 4px 10px',
    borderRight: `1px solid ${tokens.colorNeutralStroke2}`,
    cursor: 'pointer',
    whiteSpace: 'nowrap',
    fontSize: '12px',
    minHeight: '30px',
    '@media (pointer: coarse)': { minHeight: '44px' },
  },
  tabActive: { backgroundColor: '#ffffff', fontWeight: 600 },
  editor: { flexGrow: 1, minHeight: 0, borderBottom: `1px solid ${tokens.colorNeutralStroke2}` },
  empty: { padding: '24px', color: tokens.colorNeutralForeground3 },
  bottom: { height: '30%', minHeight: '140px', display: 'flex', flexDirection: 'column', flexShrink: 0 },
  bottomTabs: { flexShrink: 0, backgroundColor: tokens.colorNeutralBackground1 },
  problems: { overflowY: 'auto', flexGrow: 1, minHeight: 0, fontSize: '12px', backgroundColor: '#ffffff' },
  problem: {
    display: 'flex',
    gap: '8px',
    width: '100%',
    textAlign: 'start',
    padding: '3px 8px',
    border: 'none',
    borderBottom: `1px solid ${tokens.colorNeutralStroke3}`,
    background: 'none',
    cursor: 'pointer',
    font: 'inherit',
    ':hover': { backgroundColor: tokens.colorNeutralBackground1Hover },
    '@media (pointer: coarse)': { minHeight: '44px' },
  },
  help: {
    width: '300px',
    flexShrink: 0,
    borderLeft: `1px solid ${tokens.colorNeutralStroke2}`,
    backgroundColor: tokens.colorNeutralBackground1,
  },
  status: {
    display: 'flex',
    gap: '12px',
    padding: '2px 8px',
    fontSize: '11px',
    color: tokens.colorNeutralForeground3,
    backgroundColor: tokens.colorNeutralBackground1,
    flexShrink: 0,
  },
});

/** Espera depois de parar de digitar para pedir os erros de tipo ao servidor (F6_DESENHO §D7.3). */
const CHECK_DEBOUNCE_MS = 500;

function useTrusted(): boolean {
  const env = useEditorEnv();
  useSyncExternalStore(subscribeTrust, trustVersion, trustVersion);
  useEditor((s) => s.doc?.project);
  useEditor((s) => s.doc?.files);
  return isProjectTrusted(env.store);
}

function languageOf(path: string): 'ts' | 'js' | 'text' {
  if (path.endsWith('.ts')) return 'ts';
  if (path.endsWith('.js') || path.endsWith('.mjs')) return 'js';
  return 'text';
}

function shortName(path: string): string {
  return path.replace(/^scripts\//, '').replace(/^import\/vba\//, 'VBA/');
}

export default function ScriptsWindow() {
  const env = useEditorEnv();
  const store = env.store;
  const styles = useStyles();
  const doc = useEditor((s) => s.doc);
  const ext = useEditor((s) => codeExt(s.view));
  const previewOpen = useEditor((s) => s.view.preview !== null);
  const selectedSlide = useEditor((s) => s.selection.slide);
  const trusted = useTrusted();
  const loc = devLocation(env.source);
  const [diskScripts, setDiskScripts] = useState<string[]>([]);
  const [listed, setListed] = useState(false);
  const [vba, setVba] = useState<string[]>([]);
  const [readOnlyTexts, setReadOnlyTexts] = useState<Record<string, string>>({});
  /** Os rascunhos das abas (fora da janela — `drafts.ts`). */
  const buffers = useSyncExternalStore(
    subscribeScriptDrafts,
    () => scriptDrafts(store),
    () => scriptDrafts(store),
  );
  const [server, setServer] = useState<readonly ScriptDiagnostic[]>([]);
  const [syntax, setSyntax] = useState<Record<string, readonly { from: number; to: number }[]>>({});
  const [status, setStatus] = useState<ScriptsStatus | null>(null);
  const [cursor, setCursor] = useState({ line: 1, column: 1 });
  const [checking, setChecking] = useState(false);
  const insertRef = useRef<((text: string) => void) | null>(null);
  const docked = previewOpen;

  // modal (as teclas do slide por trás não valem) enquanto a janela está aberta e não encaixada na prévia
  useEffect(() => {
    if (docked) return;
    return store.getState().openModal(SCRIPTS_MODAL);
  }, [store, docked]);

  // abrir: lê os scripts, a lista do disco, a Referência VBA, o status do servidor e (com confiança) grava os tipos
  const refreshLists = useCallback(async () => {
    await ensureAuthorScripts(store);
    setDiskScripts(await listScripts(store));
    setListed(true);
  }, [store]);
  useEffect(() => {
    void refreshLists();
    void scriptsStatus().then(setStatus);
    if (loc) void vbaFiles(loc.root, loc.id).then(setVba);
    ensureScriptsWatch(store);
  }, [store, refreshLists, loc?.root, loc?.id]);
  useEffect(() => {
    if (trusted && loc && loc.root === 'local' && doc && projectHasScripts(doc)) void writeTypes(loc.root, loc.id);
  }, [trusted, loc?.root, loc?.id, doc?.project.modules]);
  useEffect(
    () =>
      onExternalScriptChange((paths) => {
        void refreshLists();
        // o rascunho igual ao texto novo some (o disco e a aba concordam)
        for (const p of paths) {
          const d = scriptDrafts(store)[p];
          if (d !== undefined && d === store.getState().doc?.files[p]) dropScriptDraft(store, p);
        }
      }),
    [refreshLists, store],
  );

  const authorFiles = useMemo(
    () => [...new Set([...diskScripts, ...Object.keys(doc?.files ?? {})])].filter(isAuthorScript).sort(),
    [diskScripts, doc?.files],
  );
  const generated = useMemo(() => diskScripts.filter((p) => isGeneratedTypesFile(p)), [diskScripts]);
  const modules = useMemo(() => (doc ? scriptModuleRefs(doc) : []), [doc?.project.modules]);

  const active = ext.file ?? modules[0]?.entry ?? authorFiles[0] ?? null;
  const tabs = useMemo(() => {
    const t = [...(ext.tabs ?? [])];
    if (active && !t.includes(active)) t.push(active);
    return t;
  }, [ext.tabs, active]);

  // texto de arquivos SÓ LEITURA (VBA, tipos gerados) — pela rota/fonte
  useEffect(() => {
    if (!active || readOnlyTexts[active] !== undefined || isAuthorScript(active)) return;
    let alive = true;
    void (async () => {
      let text: string | null = null;
      if (active.startsWith('import/vba/') && loc) text = await vbaText(loc.root, loc.id, active);
      else if (env.source?.readText) text = await env.source.readText(active);
      if (alive) setReadOnlyTexts((t) => ({ ...t, [active]: text ?? '(não foi possível ler este arquivo)' }));
    })();
    return () => {
      alive = false;
    };
  }, [active, loc?.root, loc?.id, env.source, readOnlyTexts]);

  const isAuthor = !!active && isAuthorScript(active);
  const editable = isAuthor && trusted;
  const docText = active ? doc?.files[active] : undefined;
  const text = active ? (buffers[active] ?? docText ?? readOnlyTexts[active] ?? '') : '';
  const dirty = (p: string): boolean => buffers[p] !== undefined && buffers[p] !== doc?.files[p];

  // o RASCUNHO entra no documento (Salvar, F5, Fechar, flushPending do editor); a recarga da prévia aberta começa JÁ
  const flush = useCallback((): string[] => flushScriptDrafts(store), [store]);
  useEffect(() => store.getState().registerFlush(() => void flush()), [store, flush]);
  // a janela saiu da tela por um caminho qualquer (a prévia abriu por cima, o projeto fechou): o rascunho entra
  useEffect(() => () => void flushScriptDrafts(store), [store]);

  // erros do servidor (TS 7 / sintaxe; com `bundle`, o empacotador)
  const checkSeq = useRef(0);
  const runCheck = useCallback(
    async (bundle: boolean) => {
      const d = store.getState().doc;
      if (!d || !isProjectTrusted(store) || !status) return;
      const files = { ...authorScriptFiles(d), ...scriptDrafts(store) };
      if (!Object.keys(files).length) return setServer([]);
      const seq = ++checkSeq.current;
      setChecking(true);
      try {
        const r = await checkScripts({ trusted: true, files, modules: scriptModuleRefs(d), bundle });
        if (seq === checkSeq.current) setServer(r.diagnostics);
      } catch {
        // servidor fora do ar: ficam os lints do editor
      } finally {
        if (seq === checkSeq.current) setChecking(false);
      }
    },
    [store, status],
  );
  useEffect(() => {
    if (!trusted || !status) return;
    const t = setTimeout(() => void runCheck(false), CHECK_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [buffers, doc?.files, trusted, status, runCheck]);

  const save = useCallback(async () => {
    flush();
    const r = await uiSave(env);
    await previewReloading(store);
    if (r.status === 'saved' || r.status === 'nothing') void runCheck(true);
  }, [env, flush, runCheck]);

  // problemas: de todos os arquivos do autor com texto
  const problems = useMemo(() => {
    const out: Problem[] = [];
    for (const p of authorFiles) {
      const t = buffers[p] ?? doc?.files[p];
      if (t === undefined) continue;
      out.push(...problemsOf({ file: p, text: t, syntax: syntax[p] ?? [], server }));
    }
    return [...out, ...looseProblems(server)];
  }, [authorFiles, buffers, doc?.files, syntax, server]);
  const activeDiags: SurfaceDiagnostic[] = useMemo(
    () =>
      problems
        .filter((p) => p.file === active)
        .map((p) => ({
          from: p.from,
          to: p.to,
          severity: p.severity,
          message: p.message,
          ...(p.fix ? { fix: p.fix } : {}),
        })),
    [problems, active],
  );
  const errors = problems.filter((p) => p.severity === 'error').length;

  // autocompletar com os nomes do projeto
  const names = useMemo(() => (doc ? projectNames(doc, active, selectedSlide) : null), [doc, active, selectedSlide]);
  const complete = useCallback(
    (t: string, pos: number, explicit: boolean) => (names ? completeAt(t, pos, names, explicit) : null),
    [names],
  );

  // módulo do arquivo ativo
  const activeModule = modules.find((m) => m.entry === active) ?? null;
  const isMinigame = !!activeModule && exportsOfText(text).defaultExport;
  const slideLabel = (id: SlideId | null): string => {
    if (!id || !doc) return '';
    const place = placeOf(doc.project, id);
    const name = doc.slides[id]?.name;
    return place ? `slide ${place.number}${name ? ` · ${name}` : ''}` : id;
  };
  const canUse = editable && isMinigame && !!selectedSlide && !String(selectedSlide).startsWith('layout:');

  const useOnSlide = (): void => {
    if (!activeModule || !selectedSlide) return;
    flush();
    if (store.getState().dispatch(useScriptOnSlide, { slide: selectedSlide, module: activeModule.id })) {
      closeScripts(store);
      openActionsPane(env, { mode: 'slide', focus: 'module' });
    }
  };

  const play = (): void => {
    flush();
    const d = store.getState().doc;
    if (activeModule && d) {
      const using = slidesUsingModule(d, activeModule.id);
      const sel = store.getState().selection.slide;
      const target = sel && using.includes(sel) ? sel : using[0];
      if (target) {
        store.getState().select({ slide: target, slides: [target], objects: [] });
        openPreview(store, 'current');
        return;
      }
    }
    openPreview(store, 'chapter');
  };

  const trustNow = (): void => {
    const key = projectTrustKey(store);
    if (key) setTrust(key, 'trusted');
  };

  const gotoProblem = (p: Problem): void => {
    if (p.file) openScripts(store, p.file, p.line || 1);
  };

  /** O conserto do lint (troca o trecho no RASCUNHO do arquivo — Ctrl+Z da superfície desfaz). */
  const applyFix = (p: Problem): void => {
    const fix = p.fix;
    if (!fix || !p.file || !isProjectTrusted(store)) return;
    const cur = scriptDrafts(store)[p.file] ?? store.getState().doc?.files[p.file];
    if (cur === undefined || fix.to > cur.length) return;
    const next = cur.slice(0, fix.from) + fix.insert + cur.slice(fix.to);
    setScriptDraft(store, p.file, next);
    openScripts(store, p.file, p.line || 1);
  };

  const onChange = (t: string): void => {
    if (!active || !editable) return;
    setScriptDraft(store, active, t);
  };

  // F5 / Shift+F5 com o foco na janela = Jogar (a janela modal segura os atalhos do editor; o navegador não recarrega)
  const onKeyDown = (e: ReactKeyboardEvent): void => {
    if (e.key !== 'F5' || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented || !doc) return;
    e.preventDefault();
    e.stopPropagation();
    play();
  };

  return (
    <div
      className={docked ? `${styles.root} ${styles.docked}` : styles.root}
      role="dialog"
      aria-modal={!docked}
      aria-label="Editor de Scripts"
      data-testid="code-window"
      data-docked={docked ? '1' : '0'}
      onKeyDown={onKeyDown}
    >
      <div className={styles.bar}>
        <span className={styles.title}>Editor de Scripts</span>
        <Menu>
          <MenuTrigger disableButtonEnhancement>
            <Button size="small" disabled={!trusted && projectHasScripts(doc)}>
              Novo Script ▾
            </Button>
          </MenuTrigger>
          <MenuPopover>
            <MenuList>
              {SCRIPT_KINDS.map((k) => (
                <MenuItem key={k.kind} onClick={() => openNewScript(store, k.kind)}>
                  {k.label}
                </MenuItem>
              ))}
            </MenuList>
          </MenuPopover>
        </Menu>
        <Tooltip content="Grava o projeto (Ctrl+B no perfil português, Ctrl+S no inglês)" relationship="description">
          <Button size="small" appearance="primary" disabled={!editable} onClick={() => void save()}>
            Salvar
          </Button>
        </Tooltip>
        <Tooltip
          content={
            canUse
              ? `Cria as peças que faltam no ${slideLabel(selectedSlide)} e liga este minigame a ele (Minigame deste slide)`
              : 'Abra um minigame (módulo) e selecione um slide do jogo'
          }
          relationship="description"
        >
          <Button size="small" disabled={!canUse} onClick={useOnSlide}>
            Usar neste slide
          </Button>
        </Tooltip>
        <Tooltip content="Joga a partir do slide que usa este minigame (F5 ou Shift+F5)" relationship="description">
          <Button size="small" disabled={!doc} onClick={play}>
            Jogar (F5)
          </Button>
        </Tooltip>
        <span style={{ flexGrow: 1 }} />
        <Button size="small" appearance="subtle" onClick={() => closeScripts(store)}>
          Fechar
        </Button>
      </div>
      {!hasServer() ? (
        <MessageBar intent="info" data-testid="scripts-site-note">
          <MessageBarBody>
            No navegador os scripts não rodam na prévia nem são publicados. Para testar e publicar scripts, use o VNbobo
            para Windows.
          </MessageBarBody>
        </MessageBar>
      ) : null}
      {!trusted && projectHasScripts(doc) && hasServer() ? (
        <MessageBar intent="warning">
          <MessageBarBody>
            Este projeto não tem a sua confiança: os scripts dele só podem ser LIDOS, não rodam na prévia e não são
            empacotados. Confie só se ele foi feito por você ou por alguém de confiança.
          </MessageBarBody>
          <MessageBarActions>
            <Button size="small" onClick={trustNow}>
              Confiar neste projeto
            </Button>
          </MessageBarActions>
        </MessageBar>
      ) : null}
      <div className={styles.body}>
        {!docked ? (
          <nav className={styles.side} aria-label="Arquivos">
            <div className={styles.sideHead}>Scripts (scripts/)</div>
            {authorFiles.length === 0 ? (
              <div style={{ padding: '4px 6px', color: tokens.colorNeutralForeground3 }}>
                {listed ? 'Nenhum script ainda: Novo Script ▾ › Minigame (módulo).' : 'Lendo os scripts…'}
              </div>
            ) : null}
            {authorFiles.map((p) => {
              const mod = modules.find((m) => m.entry === p);
              return (
                <button
                  key={p}
                  type="button"
                  className={p === active ? `${styles.file} ${styles.fileActive}` : styles.file}
                  onClick={() => openScripts(store, p)}
                  title={mod ? `Minigame/módulo "${mod.id}"` : p}
                >
                  <span>{shortName(p)}</span>
                  {mod ? <span style={{ color: tokens.colorBrandForeground1 }}>· {mod.id}</span> : null}
                  {dirty(p) ? <span aria-label="não salvo">●</span> : null}
                </button>
              );
            })}
            {generated.length ? <div className={styles.sideHead}>Tipos (gerados — só leitura)</div> : null}
            {generated.map((p) => (
              <button
                key={p}
                type="button"
                className={p === active ? `${styles.file} ${styles.fileActive}` : styles.file}
                onClick={() => openScripts(store, p)}
              >
                {shortName(p)}
              </button>
            ))}
            {vba.length ? <div className={styles.sideHead}>Referência VBA (só leitura)</div> : null}
            {vba.map((p) => (
              <button
                key={p}
                type="button"
                className={p === active ? `${styles.file} ${styles.fileActive}` : styles.file}
                onClick={() => openScripts(store, p)}
              >
                {shortName(p)}
              </button>
            ))}
          </nav>
        ) : null}
        <div className={styles.center}>
          <div className={styles.tabs} role="tablist" aria-label="Arquivos abertos">
            {tabs.map((p) => (
              <div
                key={p}
                role="tab"
                aria-selected={p === active}
                tabIndex={0}
                className={p === active ? `${styles.tab} ${styles.tabActive}` : styles.tab}
                onClick={() => openScripts(store, p)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') openScripts(store, p);
                }}
              >
                {shortName(p)}
                {dirty(p) ? ' ●' : ''}
                {!isAuthorScript(p) ? ' (só leitura)' : ''}
                <Button
                  size="small"
                  appearance="transparent"
                  aria-label={`Fechar ${shortName(p)}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    closeTab(store, p);
                  }}
                >
                  ×
                </Button>
              </div>
            ))}
          </div>
          <div className={styles.editor}>
            {active ? (
              <Suspense fallback={<div className={styles.empty}>Carregando o editor de código…</div>}>
                <CodeSurface
                  key={active}
                  value={text}
                  language={languageOf(active)}
                  readOnly={!editable}
                  diagnostics={activeDiags}
                  {...(editable ? { complete } : {})}
                  onChange={onChange}
                  {...(editable ? { onSave: () => void save() } : {})}
                  gotoLine={ext.line}
                  onCursor={(line, column) => setCursor({ line, column })}
                  onSyntaxErrors={(errs) => setSyntax((s) => ({ ...s, [active]: errs }))}
                  label={`Código de ${shortName(active)}`}
                  insertRef={insertRef}
                />
              </Suspense>
            ) : (
              <div className={styles.empty}>
                Crie um script em Novo Script ▾ (Minigame, Função para "Executar macro" ou Vazio) ou abra um à esquerda.
              </div>
            )}
          </div>
          <div className={styles.bottom}>
            <TabList
              className={styles.bottomTabs}
              size="small"
              selectedValue={ext.bottom ?? 'problems'}
              onTabSelect={(_, d) => setBottomTab(store, d.value as 'problems' | 'console')}
            >
              <Tab value="problems">Problemas ({problems.length})</Tab>
              <Tab value="console">Console</Tab>
            </TabList>
            {(ext.bottom ?? 'problems') === 'problems' ? (
              <div className={styles.problems} role="list" aria-label="Problemas" data-testid="code-problems">
                {problems.length === 0 ? (
                  <div style={{ padding: '6px 8px', color: tokens.colorNeutralForeground3 }}>
                    {checking ? 'Conferindo…' : 'Nenhum problema.'}
                  </div>
                ) : null}
                {problems.map((p, i) => (
                  <div
                    key={`${p.file}:${p.line}:${p.code}:${i}`}
                    role="listitem"
                    style={{ display: 'flex', alignItems: 'center' }}
                    data-severity={p.severity}
                    data-code={p.code}
                  >
                    <button type="button" className={styles.problem} onClick={() => gotoProblem(p)}>
                      <span aria-hidden="true" style={{ color: p.severity === 'error' ? '#c50f1f' : '#bc4b09' }}>
                        {p.severity === 'error' ? '✖' : '⚠'}
                      </span>
                      <span style={{ flexGrow: 1 }}>{p.message}</span>
                      <span style={{ color: tokens.colorNeutralForeground3, whiteSpace: 'nowrap' }}>
                        {p.file ? `${shortName(p.file)}${p.line ? `:${p.line}` : ''}` : ''}
                      </span>
                    </button>
                    {p.fix && editable ? (
                      <Button size="small" appearance="subtle" onClick={() => applyFix(p)} title={p.fix.label}>
                        Consertar
                      </Button>
                    ) : null}
                  </div>
                ))}
              </div>
            ) : (
              <ConsolePanel />
            )}
          </div>
        </div>
        {!docked ? (
          <aside className={styles.help} aria-label="Ajuda da API">
            <HelpPane onInsert={editable ? (t) => insertRef.current?.(t) : null} />
          </aside>
        ) : null}
      </div>
      <div className={styles.status}>
        <span>
          Ln {cursor.line}, Col {cursor.column}
        </span>
        <span>{errors ? `${errors} erro(s)` : 'sem erros'}</span>
        <span>
          {status
            ? status.types === 'tsc'
              ? 'erros de tipo pelo TypeScript do VNbobo'
              : 'só erros de sintaxe (este VNbobo não tem o TypeScript)'
            : 'sem o servidor local: só os avisos do editor'}
        </span>
        {status?.bundler === 'strip' ? <span>scripts de UM arquivo (sem o empacotador)</span> : null}
        {!trusted && projectHasScripts(doc) ? <span>só leitura (sem confiança)</span> : null}
      </div>
    </div>
  );
}
