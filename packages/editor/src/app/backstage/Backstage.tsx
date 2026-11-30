/**
 * Arquivo (o "Backstage" do PowerPoint — E02): coluna à esquerda com Novo, Abrir, Informações,
 * Salvar, Salvar como, Concluir migração, Opções e Fechar; à direita a página escolhida. Sem projeto
 * aberto é a TELA INICIAL (Novo e Abrir). Abrir: Recentes (deste navegador), Projetos locais (servidor),
 * Exemplos, "Abrir pasta…" (pasta do computador) e "Importar do PowerPoint…" (F7, I2 — ligado na W14; com projeto
 * importado, a coluna ganha "Reimportar do PowerPoint" e "Relatório da importação").
 *
 * F7 (W15): páginas de outras tarefas pelo ponto `*.backstage.tsx` (`pages.ts`) — no bloco de baixo, antes de Opções
 * (Arquivo › **Contas de publicação**, da publicação com 1 clique).
 */
import {
  Button,
  Card,
  makeStyles,
  MessageBar,
  MessageBarActions,
  MessageBarBody,
  MessageBarTitle,
  Spinner,
  Text,
  Title2,
  Title3,
  tokens,
} from '@fluentui/react-components';
import { ArrowLeftRegular } from '@fluentui/react-icons/svg/arrow-left';
import { Fragment, useEffect, useMemo, useState } from 'react';
import {
  ignoredFolderAdvice,
  listDevProjects,
  listIgnoredDevFolders,
  type DevProjectInfo,
  type IgnoredDevFolder,
} from '../../io/dev-source.ts';
import { canPickDirectory } from '../../io/directory-source.ts';
import { listRecents, type RecentRecord } from '../../io/recents.ts';
import { ioView } from '../../io/view.ts';
import { pendingNote } from '../../commands-ui/registry.ts';
import { OpenIcon } from '../../commands-ui/icons.ts';
import { useEditor, useEditorEnv, useUiRegistries } from '../env.tsx';
import { uiClose, uiConcludeMigration, uiOpenFolder, uiOpenRecent, uiSave } from './actions.ts';
import { InfoForm, NewProjectForm, SaveAsForm } from './Forms.tsx';
import { ImportButton, ImportNavItems } from '../../import/backstage.tsx';
import { backstagePageDefs, onBackstageRequest, takeBackstageRequest, type BackstagePageDef } from './pages.ts';
import { hasServer } from '../host.ts';
import { BrowserProjectsSection, ExportPage, ImportZipButton, SiteBanner } from './BrowserProjects.tsx';

/** As páginas próprias do Arquivo e as das tarefas (`page:<id>` — ponto `*.backstage.tsx`). */
export type BackstagePage = 'new' | 'open' | 'info' | 'saveAs' | 'export' | `page:${string}`;

const BRAND = '#B7472A';

const useStyles = makeStyles({
  page: { height: '100%', display: 'flex', backgroundColor: '#FFFFFF' },
  nav: {
    width: '200px',
    flexShrink: 0,
    backgroundColor: BRAND,
    color: '#FFFFFF',
    display: 'flex',
    flexDirection: 'column',
    paddingTop: '8px',
  },
  navItem: {
    border: 'none',
    background: 'none',
    color: 'inherit',
    font: 'inherit',
    textAlign: 'left',
    cursor: 'pointer',
    padding: '10px 24px',
    fontSize: tokens.fontSizeBase300,
    ':hover': { backgroundColor: 'rgba(0,0,0,0.15)' },
    ':focus-visible': { outline: '2px solid #FFFFFF', outlineOffset: '-2px' },
  },
  navActive: { backgroundColor: 'rgba(0,0,0,0.25)' },
  navDisabled: { opacity: 0.5, cursor: 'default' },
  back: { padding: '12px 16px' },
  sep: { height: '1px', backgroundColor: 'rgba(255,255,255,0.35)', margin: '8px 24px' },
  content: {
    flexGrow: 1,
    overflowY: 'auto',
    padding: '32px 48px',
    boxSizing: 'border-box',
    display: 'flex',
    flexDirection: 'column',
    gap: '16px',
  },
  list: { display: 'flex', flexWrap: 'wrap', gap: '12px' },
  card: { width: '300px' },
  muted: { color: tokens.colorNeutralForeground3 },
  chapters: { display: 'flex', flexWrap: 'wrap', gap: '4px' },
  actions: { display: 'flex', gap: '8px' },
});

function ProjectCards({
  projects,
  onOpen,
}: {
  projects: DevProjectInfo[];
  onOpen: (p: DevProjectInfo, chapter?: string) => void;
}) {
  const styles = useStyles();
  return (
    <div className={styles.list}>
      {projects.map((p) => (
        <Card key={`${p.root}/${p.id}`} className={styles.card} data-testid={`project-${p.root}-${p.id}`}>
          <Text weight="semibold">{p.title}</Text>
          <Text className={styles.muted} size={200}>
            {p.root === 'local' ? 'Projetos locais' : 'exemplo (somente leitura)'} · {p.id} · {p.slides} slides
            {p.editor === 'migrating' || ((p.imported || p.generated) && !p.editor)
              ? p.generated
                ? ' · gerado do roteiro, em migração'
                : ' · importado, em migração'
              : ''}
          </Text>
          <div className={styles.chapters}>
            <Button size="small" appearance="primary" onClick={() => onOpen(p)}>
              Abrir
            </Button>
            {p.chapters.length > 1
              ? p.chapters.map((c) => (
                  <Button key={c.id} size="small" onClick={() => onOpen(p, c.id)} title={`${c.slides} slides`}>
                    {c.title}
                  </Button>
                ))
              : null}
          </div>
        </Card>
      ))}
    </div>
  );
}

function OpenPage({
  fetcher,
  onOpenDev,
}: {
  fetcher?: typeof fetch;
  onOpenDev: (p: DevProjectInfo, chapter?: string) => void;
}) {
  const env = useEditorEnv();
  const styles = useStyles();
  const [projects, setProjects] = useState<DevProjectInfo[] | null>(null);
  const [recents, setRecents] = useState<RecentRecord[]>([]);
  const [ignored, setIgnored] = useState<IgnoredDevFolder[]>([]);
  const site = !hasServer();
  useEffect(() => {
    let alive = true;
    void listRecents().then((r) => alive && setRecents(r));
    // W20: no editor como site não há Projetos locais nem Exemplos do servidor
    if (site)
      return () => {
        alive = false;
      };
    void listDevProjects(fetcher).then((p) => alive && setProjects(p));
    // W17 (ROB-03): as pastas com projeto que a lista deixa de fora dizem o que fazer (antes sumiam sem aviso)
    void listIgnoredDevFolders(fetcher).then((f) => alive && setIgnored(f));
    return () => {
      alive = false;
    };
  }, [fetcher, site]);
  const local = (projects ?? []).filter((p) => p.root === 'local');
  const examples = (projects ?? []).filter((p) => p.root === 'fixture');
  return (
    <>
      <div className={styles.actions}>
        <Button
          icon={<OpenIcon />}
          {...(canPickDirectory() ? { onClick: () => void uiOpenFolder(env) } : { disabledFocusable: true })}
          title={
            canPickDirectory()
              ? 'Abrir uma pasta de projeto do computador (Ctrl+O)'
              : 'Use o Edge ou o Chrome no PC para abrir pastas.'
          }
        >
          Abrir pasta…
        </Button>
        <ImportButton />
        <ImportZipButton />
      </div>
      {recents.length ? (
        <>
          <Title3>Recentes</Title3>
          <div className={styles.list}>
            {recents.map((r) => (
              <Card key={r.id} className={styles.card} data-testid={`recent-${r.id}`}>
                <Text weight="semibold">{r.title}</Text>
                <Text className={styles.muted} size={200}>
                  {r.label} · {new Date(r.openedAt).toLocaleString('pt-BR')}
                </Text>
                <div className={styles.actions}>
                  <Button size="small" appearance="primary" onClick={() => void uiOpenRecent(env, r, fetcher)}>
                    Abrir
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        </>
      ) : null}
      {/* o teste do build no lugar (não `site`): o build normal corta a seção pelo tree-shaking (`site-env.d.ts`) */}
      {typeof __VNBOBO_SITE__ !== 'undefined' && __VNBOBO_SITE__ === true ? <BrowserProjectsSection /> : null}
      {site ? null : <Title3>Projetos locais</Title3>}
      {site ? null : projects === null ? (
        <Spinner size="small" label="Procurando projetos…" />
      ) : local.length === 0 ? (
        <Text className={styles.muted}>
          {import.meta.env.DEV
            ? 'Nenhum projeto encontrado. Rode o editor com o servidor local (npm run dev -w @vnbobo/editor) e importe um jogo (vnbobo import), ou crie um em Novo.'
            : 'Nenhum projeto ainda. Crie um em Novo.'}
        </Text>
      ) : (
        <ProjectCards projects={local} onOpen={onOpenDev} />
      )}
      {ignored.length ? (
        <MessageBar intent="warning" data-testid="ignored-folders">
          <MessageBarBody>
            <MessageBarTitle>
              {ignored.length === 1
                ? 'Uma pasta tem projeto mas não aparece aqui'
                : `${ignored.length} pastas têm projeto mas não aparecem aqui`}
            </MessageBarTitle>
            <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>
              {ignored.map((f) => (
                <li key={`${f.reason}:${f.folder}`}>{ignoredFolderAdvice(f)}</li>
              ))}
            </ul>
          </MessageBarBody>
        </MessageBar>
      ) : null}
      {examples.length ? (
        <>
          <Title3>Exemplos</Title3>
          <ProjectCards projects={examples} onOpen={onOpenDev} />
        </>
      ) : null}
    </>
  );
}

/**
 * W17 (verificador, AMIGO-04): o que a pessoa faz NO Backstage (Concluir migração, Salvar…) responde AQUI — a barra
 * de status fica escondida atrás dele, e a confirmação só aparecia ao voltar ao projeto (ou, abrindo outro projeto
 * logo depois, por cima do outro). Mostra a última mensagem que saiu depois de o Backstage abrir, do MESMO documento.
 */
function BackstageNotice() {
  const env = useEditorEnv();
  const [since] = useState(() => env.store.getState().messages.at(-1)?.id ?? 0);
  const latest = useEditor((s) => s.messages.at(-1));
  const epoch = useEditor((s) => s.epoch);
  if (!latest || latest.id <= since || (latest.epoch !== undefined && latest.epoch !== epoch)) return null;
  return (
    <MessageBar
      intent={latest.level === 'error' ? 'error' : latest.level === 'warning' ? 'warning' : 'info'}
      data-testid="backstage-message"
    >
      <MessageBarBody>{latest.text}</MessageBarBody>
      <MessageBarActions
        containerAction={
          <Button
            appearance="transparent"
            size="small"
            aria-label="Fechar mensagem"
            onClick={() => env.store.getState().dismiss(latest.id)}
          >
            ✕
          </Button>
        }
      />
    </MessageBar>
  );
}

export interface BackstageProps {
  /** Abrir um projeto do servidor pelo caminho da janela (o `onOpen` do App). */
  onOpenDev: (p: DevProjectInfo, chapter?: string) => void;
  /** Voltar ao projeto (há projeto aberto). */
  onClose?: () => void;
  fetcher?: typeof fetch;
  /** Páginas das tarefas (padrão: as recolhidas de `*.backstage.tsx`; os testes dão as suas). */
  pages?: readonly BackstagePageDef[];
}

export function Backstage({ onOpenDev, onClose, fetcher, pages: given }: BackstageProps) {
  const env = useEditorEnv();
  const styles = useStyles();
  const registries = useUiRegistries();
  const hasDoc = useEditor((s) => s.doc !== null);
  const title = useEditor((s) => s.doc?.project.title ?? null);
  const io = useEditor((s) => ioView(s));
  // um comando pediu uma página (`requestBackstagePage`, ex.: Atualizar do roteiro): abre nela
  const [chosen, setPage] = useState<BackstagePage>(() => {
    const asked = takeBackstageRequest(env.store);
    return asked ? `page:${asked}` : hasDoc ? 'info' : 'open';
  });
  useEffect(
    () =>
      onBackstageRequest(env.store, (id) => {
        takeBackstageRequest(env.store);
        setPage(`page:${id}`);
      }),
    [env.store],
  );
  const epoch = useEditor((s) => s.epoch);
  const allPages = useMemo(() => (given ?? backstagePageDefs()).filter((p) => hasDoc || !p.needsDoc), [given, hasDoc]);
  // `when` (F8): páginas que só valem em certos projetos — pode perguntar ao servidor; escondida até responder
  const [shown, setShown] = useState<ReadonlySet<string>>(
    () => new Set(allPages.filter((p) => !p.when).map((p) => p.id)),
  );
  useEffect(() => {
    let live = true;
    const sync = allPages.filter((p) => !p.when).map((p) => p.id);
    setShown(new Set(sync));
    for (const p of allPages) {
      if (!p.when) continue;
      void Promise.resolve()
        .then(() => p.when!(env))
        .catch(() => false)
        .then((ok) => {
          if (live && ok) setShown((prev) => new Set([...prev, p.id]));
        });
    }
    return () => {
      live = false;
    };
  }, [allPages, env, epoch]);
  const extPages = useMemo(() => allPages.filter((p) => shown.has(p.id)), [allPages, shown]);
  // W17 (ROB-08): Arquivo › Fechar com o Backstage aberto tira o projeto — a página do projeto (Informações, Salvar
  // como, uma página que precisa dele) cai em Abrir, como na primeira abertura (antes a área ficava em branco)
  const needsDoc =
    chosen === 'info' ||
    chosen === 'saveAs' ||
    chosen === 'export' ||
    (chosen.startsWith('page:') && !extPages.some((p) => `page:${p.id}` === chosen));
  const page: BackstagePage = !hasDoc && needsDoc ? 'open' : chosen;
  const extPage = page.startsWith('page:') ? extPages.find((p) => `page:${p.id}` === page) : undefined;
  // W17 (ROB-09): Esc volta ao projeto (como no PowerPoint e o botão Voltar) — não quando uma janela, um menu ou uma
  // lista aberta por cima é quem responde ao Esc
  useEffect(() => {
    if (!onClose) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || e.defaultPrevented || e.repeat) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]')) return;
      e.preventDefault();
      onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const options = registries?.commands.get('file.options');
  // Arquivo › Publicar (EDITOR §3.2 "Exportar/Publicar"; o comando é do E13) — pedido 5 do E13, W6
  const publish = registries?.commands.get('game.publish');
  const nav = (id: BackstagePage, label: string, testid: string) => (
    <button
      type="button"
      className={`${styles.navItem} ${page === id ? styles.navActive : ''}`}
      onClick={() => setPage(id)}
      data-testid={testid}
      aria-current={page === id ? 'page' : undefined}
    >
      {label}
    </button>
  );
  const action = (label: string, run: () => void, testid: string, disabled = false, tip?: string) => (
    <button
      type="button"
      className={`${styles.navItem} ${disabled ? styles.navDisabled : ''}`}
      onClick={() => !disabled && run()}
      data-testid={testid}
      aria-disabled={disabled || undefined}
      {...(tip ? { title: tip } : {})}
    >
      {label}
    </button>
  );
  return (
    <div className={styles.page} data-testid="start-screen">
      <nav className={styles.nav} aria-label="Arquivo">
        {onClose ? (
          <div className={styles.back}>
            <Button
              appearance="transparent"
              icon={<ArrowLeftRegular />}
              onClick={onClose}
              style={{ color: '#FFFFFF' }}
              aria-label="Voltar ao projeto"
            >
              Voltar
            </Button>
          </div>
        ) : (
          <Title2 style={{ padding: '16px 24px', color: '#FFFFFF' }}>VNbobo</Title2>
        )}
        {nav('new', 'Novo', 'backstage-new')}
        {nav('open', 'Abrir', 'backstage-open')}
        {hasDoc ? (
          <>
            {nav('info', 'Informações', 'backstage-info')}
            {action('Salvar', () => void uiSave(env), 'backstage-save', !!io.readOnly, io.readOnly ?? undefined)}
            {nav('saveAs', 'Salvar como', 'backstage-saveas')}
            {nav('export', 'Exportar', 'backstage-export')}
            {io.migrating
              ? action('Concluir migração', () => void uiConcludeMigration(env), 'backstage-conclude')
              : null}
            <ImportNavItems className={styles.navItem} onClose={onClose} />
            {publish
              ? action(
                  'Publicar',
                  () => {
                    onClose?.();
                    registries?.commands.run('game.publish', env);
                  },
                  'backstage-publish',
                  !!publish.pending || !registries?.commands.isEnabled(publish, env),
                  publish.pending ? pendingNote(publish) : publish.tip,
                )
              : null}
            <div className={styles.sep} />
            {action('Fechar', () => void uiClose(env), 'backstage-close')}
          </>
        ) : null}
        <div className={styles.sep} />
        {extPages.map((p) => (
          <Fragment key={p.id}>{nav(`page:${p.id}`, p.label, `backstage-page-${p.id}`)}</Fragment>
        ))}
        {action(
          'Opções',
          () => options && registries?.commands.run('file.options', env),
          'backstage-options',
          !options || !!options.pending,
          options?.pending ? pendingNote(options) : undefined,
        )}
      </nav>
      <main className={styles.content}>
        <SiteBanner />
        <BackstageNotice />
        {page === 'new' ? (
          <>
            <Title2>Novo</Title2>
            <NewProjectForm {...(fetcher ? { fetcher } : {})} {...(onClose ? { onDone: onClose } : {})} />
          </>
        ) : page === 'open' ? (
          <>
            <Title2>Abrir</Title2>
            <OpenPage onOpenDev={onOpenDev} {...(fetcher ? { fetcher } : {})} />
          </>
        ) : page === 'info' && hasDoc ? (
          <>
            <Title2>Informações{title ? ` — ${title}` : ''}</Title2>
            <InfoForm {...(onClose ? { onDone: onClose } : {})} />
          </>
        ) : page === 'export' && hasDoc ? (
          <>
            <Title2>Exportar</Title2>
            <ExportPage />
          </>
        ) : page === 'saveAs' && hasDoc ? (
          <>
            <Title2>Salvar como</Title2>
            <SaveAsForm {...(fetcher ? { fetcher } : {})} {...(onClose ? { onDone: onClose } : {})} />
          </>
        ) : extPage ? (
          <section
            data-testid={`backstage-content-${extPage.id}`}
            aria-label={extPage.label}
            style={{ display: 'contents' }}
          >
            <Title2 as="h2">{extPage.label}</Title2>
            <extPage.component {...(onClose ? { onClose } : {})} />
          </section>
        ) : null}
      </main>
    </div>
  );
}
