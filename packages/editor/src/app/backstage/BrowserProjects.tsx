/**
 * W20 — peças do Arquivo para o editor como SITE e para o .zip do projeto (docs/W20_EDITOR_WEB.md §1, §2):
 *
 * - `SiteBanner`: a faixa discreta no topo do Arquivo ("Você está usando o VNbobo no navegador…");
 * - `BrowserProjectsSection`: Arquivo › Abrir › **Projetos neste navegador** (abrir, renomear, exportar .zip,
 *   excluir), o espaço usado e os avisos de que limpar os dados do site apaga os projetos;
 * - `ImportZipButton`: "Importar projeto (.zip)…" (nos dois modos);
 * - `ExportPage`: Arquivo › Exportar › "Exportar projeto (.zip)" (nos dois modos).
 *
 * Alvos ≥ 44 px (os botões principais) e textos simples (quem usa são 2 pessoas testando, sem jargão).
 */
import {
  Button,
  Card,
  Input,
  Link,
  makeStyles,
  MessageBar,
  MessageBarBody,
  Spinner,
  Text,
  Title3,
  tokens,
} from '@fluentui/react-components';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  formatStorage,
  listBrowserProjects,
  QUOTA_WARN_FRACTION,
  storageInfo,
  type BrowserProjectInfo,
  type StorageInfo,
} from '../../io/browser-projects.ts';
import { backupReminderText, daysSinceBackup, PERSIST_TIP, startBackupClock } from '../../io/backup-reminder.ts';
import { ioView } from '../../io/view.ts';
import { useEditor, useEditorEnv } from '../env.tsx';
import { DOWNLOAD_PORTABLE_URL, hasServer } from '../host.ts';
import { openBrowserId, uiDeleteBrowser, uiOpenBrowser, uiRenameBrowser } from './actions.ts';
import { uiExportBrowserProject, uiExportOpenProject, uiImportProjectZip } from './zip-actions.ts';

const useStyles = makeStyles({
  list: { display: 'flex', flexWrap: 'wrap', gap: '12px' },
  card: { width: '320px' },
  muted: { color: tokens.colorNeutralForeground3 },
  row: { display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' },
  big: { minHeight: '44px' },
  warn: { color: tokens.colorPaletteMarigoldForeground1 },
});

/** Faixa do topo do Arquivo no editor como site. */
export function SiteBanner() {
  if (hasServer()) return null;
  return (
    <MessageBar intent="info" data-testid="site-banner">
      <MessageBarBody>
        Você está usando o VNbobo no navegador. Os projetos ficam guardados neste navegador — use Exportar projeto
        (.zip) para ter uma cópia.{' '}
        <Link href={DOWNLOAD_PORTABLE_URL} target="_blank" rel="noopener noreferrer">
          Baixar o VNbobo para Windows
        </Link>
      </MessageBarBody>
    </MessageBar>
  );
}

/** "Importar projeto (.zip)…": escolhe o arquivo e importa (o destino depende do modo). */
export function ImportZipButton() {
  const env = useEditorEnv();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  return (
    <>
      <Button
        disabled={busy}
        onClick={() => input.current?.click()}
        data-testid="import-zip"
        title="Abre um projeto exportado em .zip (de outro navegador ou do VNbobo para Windows)."
      >
        {busy ? 'Importando…' : 'Importar projeto (.zip)…'}
      </Button>
      <input
        ref={input}
        type="file"
        accept=".zip,application/zip"
        style={{ display: 'none' }}
        data-testid="import-zip-input"
        onChange={(e) => {
          const f = e.currentTarget.files?.[0];
          e.currentTarget.value = '';
          if (!f) return;
          setBusy(true);
          void uiImportProjectZip(env, f).finally(() => setBusy(false));
        }}
      />
    </>
  );
}

function ProjectCard({ p, onChanged }: { p: BrowserProjectInfo; onChanged: () => void }) {
  const env = useEditorEnv();
  const styles = useStyles();
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(p.title);
  const [busy, setBusy] = useState(false);
  const run = (fn: () => Promise<unknown>): void => {
    setBusy(true);
    void fn().finally(() => {
      setBusy(false);
      onChanged();
    });
  };
  const when = p.modifiedAt ? new Date(p.modifiedAt).toLocaleString('pt-BR') : '';
  return (
    <Card className={styles.card} data-testid={`browser-project-${p.id}`}>
      {renaming ? (
        <div className={styles.row}>
          <Input
            value={name}
            onChange={(_, d) => setName(d.value)}
            aria-label="Novo nome"
            data-testid="browser-rename-input"
            autoFocus
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                setRenaming(false);
                run(() => uiRenameBrowser(env, p, name));
              } else if (e.key === 'Escape') setRenaming(false);
            }}
          />
          <Button
            size="small"
            appearance="primary"
            data-testid="browser-rename-ok"
            onClick={() => {
              setRenaming(false);
              run(() => uiRenameBrowser(env, p, name));
            }}
          >
            OK
          </Button>
        </div>
      ) : (
        <Text weight="semibold">{p.damaged ? `Projeto danificado (${p.id})` : p.title}</Text>
      )}
      <Text className={styles.muted} size={200}>
        {p.damaged
          ? 'A pasta não tem um project.json legível. Exclua para liberar o espaço.'
          : `${p.slides} ${p.slides === 1 ? 'slide' : 'slides'} · ${formatStorage(p.bytes)}${when ? ` · salvo em ${when}` : ''}`}
      </Text>
      <div className={styles.row}>
        {p.damaged ? null : (
          <>
            <Button
              size="small"
              appearance="primary"
              disabled={busy}
              onClick={() => run(() => uiOpenBrowser(env, p.id))}
              data-testid="browser-open"
            >
              Abrir
            </Button>
            <Button
              size="small"
              disabled={busy}
              onClick={() => {
                setName(p.title);
                setRenaming(true);
              }}
              data-testid="browser-rename"
            >
              Renomear
            </Button>
            <Button
              size="small"
              disabled={busy}
              onClick={() => run(() => uiExportBrowserProject(env, p))}
              data-testid="browser-export"
            >
              Exportar .zip
            </Button>
          </>
        )}
        <Button
          size="small"
          disabled={busy}
          onClick={() => run(() => uiDeleteBrowser(env, p))}
          data-testid="browser-delete"
        >
          Excluir
        </Button>
      </div>
    </Card>
  );
}

/** Arquivo › Abrir › Projetos neste navegador (só no editor como site). */
export function BrowserProjectsSection() {
  const styles = useStyles();
  const env = useEditorEnv();
  const [projects, setProjects] = useState<BrowserProjectInfo[] | null>(null);
  const [space, setSpace] = useState<StorageInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  // a lista muda quando um projeto abre/fecha/é salvo (título, tamanho)
  const epoch = useEditor((s) => s.epoch);
  const savedAt = useEditor((s) => ioView(s).savedAt);
  const reload = useCallback(() => {
    void listBrowserProjects()
      .then((p) => {
        if (p.length > 0) startBackupClock();
        setProjects(p);
        setError(null);
      })
      .catch((e: unknown) => setError((e as Error).message));
    void storageInfo().then(setSpace);
  }, []);
  useEffect(reload, [reload, epoch, savedAt]);
  const open = openBrowserId(env);
  const full = space?.usage != null && space.quota ? space.usage / space.quota : 0;
  return (
    <>
      <Title3>Projetos neste navegador</Title3>
      {error ? (
        <MessageBar intent="error">
          <MessageBarBody>
            Este navegador não deixou guardar projetos ({error}). Use uma pasta do computador.
          </MessageBarBody>
        </MessageBar>
      ) : projects === null ? (
        <Spinner size="small" label="Procurando projetos…" />
      ) : projects.length === 0 ? (
        <Text className={styles.muted}>Nenhum projeto ainda. Crie um em Novo ou importe um .zip.</Text>
      ) : (
        <div className={styles.list} data-testid="browser-projects">
          {projects.map((p) => (
            <ProjectCard key={p.id} p={p} onChanged={reload} />
          ))}
        </div>
      )}
      {open ? (
        <Text size={200} className={styles.muted}>
          O projeto aberto agora não pode ser excluído.
        </Text>
      ) : null}
      <Text size={200} className={full >= QUOTA_WARN_FRACTION ? styles.warn : styles.muted} data-testid="browser-space">
        {space?.usage != null && space.quota
          ? `Espaço usado: ${formatStorage(space.usage)} de ~${formatStorage(space.quota)}.`
          : ''}{' '}
        {full >= QUOTA_WARN_FRACTION ? 'Quase sem espaço: exporte e exclua projetos antigos. ' : ''}
        {space?.persisted === true
          ? 'Guardado de forma permanente.'
          : space?.persisted === false
            ? `O navegador pode apagar se faltar espaço no computador. ${PERSIST_TIP}`
            : ''}
      </Text>
      {backupReminderText(daysSinceBackup()) ? (
        <MessageBar intent="warning" data-testid="browser-backup-reminder">
          <MessageBarBody>{backupReminderText(daysSinceBackup())}</MessageBarBody>
        </MessageBar>
      ) : null}
      <MessageBar intent="warning" data-testid="browser-clear-warning">
        <MessageBarBody>
          Limpar os dados de navegação deste site apaga os projetos guardados no navegador. Exporte um .zip de cada
          projeto de vez em quando.
        </MessageBarBody>
      </MessageBar>
    </>
  );
}

/** Arquivo › Exportar (nos dois modos). */
export function ExportPage() {
  const env = useEditorEnv();
  const styles = useStyles();
  const [busy, setBusy] = useState(false);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', maxWidth: '640px' }}>
      <Text>
        Um arquivo .zip com o projeto inteiro (slides, imagens, sons). Serve de cópia de segurança, para passar o
        projeto para outra pessoa ou outro navegador (Arquivo › Abrir › Importar projeto) e para o VNbobo para Windows
        (descompacte na pasta de projetos dele).
      </Text>
      <div className={styles.row}>
        <Button
          appearance="primary"
          className={styles.big}
          disabled={busy}
          data-testid="export-zip"
          onClick={() => {
            setBusy(true);
            void uiExportOpenProject(env).finally(() => setBusy(false));
          }}
        >
          {busy ? 'Exportando…' : 'Exportar projeto (.zip)'}
        </Button>
      </div>
      <Text size={200} className={styles.muted}>
        Não é o jogo publicado: para jogar no celular ou mandar o link, use Jogo › Publicar.
      </Text>
    </div>
  );
}
