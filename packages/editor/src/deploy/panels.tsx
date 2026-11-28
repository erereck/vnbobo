/**
 * Pedaços da janela do Publicar para a publicação com 1 clique (F7): o DESTINO ("Publicar em…"), a configuração de um
 * destino (conta, repositório, domínio), a CONFIRMAÇÃO com o resumo, o envio, o "No ar ✓" (link, Copiar link, QR do
 * site, Abrir) e a falha com o que fazer. A janela é `src/publish/publish.overlay.tsx`; o fluxo, `flow.ts`.
 *
 * O campo do token (`TokenField`) NÃO é um campo de senha para o navegador: texto com máscara CSS, fora de `<form>`,
 * nome/ID neutros, sem preenchimento automático nem corretor — o gerenciador de senhas não oferece "Salvar senha?" e
 * o valor vai uma vez ao servidor, que nunca o devolve; depois do envio o campo é limpo e desmontado.
 */
import {
  Badge,
  Button,
  Checkbox,
  Field,
  Input,
  Link,
  makeStyles,
  Menu,
  MenuItem,
  MenuList,
  MenuPopover,
  MenuTrigger,
  MessageBar,
  MessageBarBody,
  MessageBarTitle,
  ProgressBar,
  Spinner,
  tokens,
} from '@fluentui/react-components';
import { ChevronDownRegular } from '@fluentui/react-icons/svg/chevron-down';
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { ITCH_GUIDE } from '@vnbobo/deploy/limits';
import { useEditor, useEditorEnv } from '../app/env.tsx';
import { publishView, type PublishView } from '../publish/flow.ts';
import {
  chooseDestination,
  closeSetup,
  connectAccount,
  currentDestination,
  forgetAccount,
  openSetup,
  saveDestination,
  setHideFromSearch,
} from './flow.ts';
import {
  FOLDER_DESTINATION,
  type CredentialMeta,
  type DeployTarget,
  type HostId,
  type TargetKind,
} from './protocol.ts';
import { qrDataUrl } from './qr.ts';
import {
  accountFor,
  DESTINATIONS,
  expiryOf,
  githubNewRepoUrl,
  githubTokenUrl,
  HOST_LABEL,
  HOST_OF,
  KIND_LABEL,
  pagesUrl,
  suggestedName,
  summaryLines,
  TOKEN_PAGE,
  TOKEN_SCOPE_TEXT,
  formatSize,
} from './targets.ts';

const useStyles = makeStyles({
  bar: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    flexWrap: 'wrap',
    padding: '6px 8px',
    borderRadius: tokens.borderRadiusMedium,
    backgroundColor: tokens.colorNeutralBackground2,
  },
  grow: { flexGrow: 1 },
  menu: { maxWidth: 'min(480px, calc(100vw - 32px))', overflowY: 'auto' },
  // o item do Fluent para em 290 px (as dicas quebravam em 2–3 linhas e o menu passava da borda da janela)
  menuItem: { maxWidth: 'none' },
  muted: { color: tokens.colorNeutralForeground3, fontSize: tokens.fontSizeBase200 },
  col: { display: 'flex', flexDirection: 'column', gap: '8px' },
  row: { display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' },
  steps: { margin: 0, paddingLeft: '20px', display: 'flex', flexDirection: 'column', gap: '8px' },
  dl: {
    display: 'grid',
    gridTemplateColumns: 'minmax(120px, max-content) 1fr',
    gap: '4px 12px',
    margin: 0,
    fontSize: tokens.fontSizeBase300,
    '& dt': { color: tokens.colorNeutralForeground3 },
    '& dd': { margin: 0, wordBreak: 'break-word' },
  },
  strong: { fontWeight: tokens.fontWeightSemibold },
  list: { margin: '2px 0 0', paddingLeft: '20px', fontSize: tokens.fontSizeBase200 },
  details: {
    fontSize: tokens.fontSizeBase200,
    color: tokens.colorNeutralForeground3,
    '& summary': { cursor: 'pointer', minHeight: '24px' },
  },
  token: {
    fontFamily: tokens.fontFamilyMonospace,
    fontSize: tokens.fontSizeBase300,
    minHeight: '32px',
    padding: '4px 8px',
    border: `1px solid ${tokens.colorNeutralStroke1}`,
    borderRadius: tokens.borderRadiusMedium,
    backgroundColor: tokens.colorNeutralBackground1,
    color: tokens.colorNeutralForeground1,
    width: '100%',
    boxSizing: 'border-box',
  },
  qr: { width: '196px', height: '196px', imageRendering: 'pixelated', alignSelf: 'flex-start' },
  url: { fontFamily: tokens.fontFamilyMonospace, fontSize: tokens.fontSizeBase200, wordBreak: 'break-all' },
  live: { color: tokens.colorPaletteGreenForeground1, fontWeight: tokens.fontWeightSemibold, fontSize: '20px' },
  log: {
    margin: 0,
    padding: '6px 8px',
    backgroundColor: tokens.colorNeutralBackground3,
    borderRadius: tokens.borderRadiusMedium,
    fontFamily: tokens.fontFamilyMonospace,
    fontSize: tokens.fontSizeBase100,
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-all',
    maxHeight: '100px',
    overflowY: 'auto',
  },
});

/**
 * A máscara do campo do token (CSS; o tipo do campo continua "text"), posta no ATRIBUTO `style` pela referência do
 * elemento: a propriedade com prefixo não passa pelo `style` do React em todo ambiente (o happy-dom dos testes a
 * descarta) e aqui o React não controla o `style` — nada a sobrescreve.
 */
export const TOKEN_MASK_STYLE = '-webkit-text-security: disc';
const maskToken = (el: HTMLInputElement | null): void => {
  if (el && el.getAttribute('style') !== TOKEN_MASK_STYLE) el.setAttribute('style', TOKEN_MASK_STYLE);
};

const openTab = (url: string): void => void window.open(url, '_blank', 'noopener,noreferrer');

/** Nome do destino atual na barra ("GitHub Pages — fulano/jogo", "Só gerar a pasta"). */
export function destinationLabel(v: Pick<PublishView, 'destination' | 'settings'>): string {
  const dest = currentDestination(v);
  if (dest === FOLDER_DESTINATION) return 'Só gerar a pasta (neste computador)';
  const t = v.settings?.file?.targets.find((x) => x.id === dest);
  if (!t) return 'Só gerar a pasta (neste computador)';
  const where =
    t.kind === 'github-pages'
      ? ` — ${t.owner}/${t.repo}`
      : t.kind === 'cloudflare-workers'
        ? ` — ${t.script}`
        : t.kind === 'vercel'
          ? ` — ${t.project}`
          : '';
  return `${KIND_LABEL[t.kind]}${where}`;
}

/** "Publicar em: …  [Mudar destino ▾]  Esconder dos buscadores  Contas de publicação…" */
export function DestinationBar({ disabled, onAccounts }: { disabled: boolean; onAccounts(): void }) {
  const env = useEditorEnv();
  const styles = useStyles();
  const v = useEditor((s) => publishView(s));
  const dest = currentDestination(v);
  const hide = v.settings?.file?.hideFromSearch ?? true;
  const [hideError, setHideError] = useState<string | null>(null);
  // W17 (pedido 3 do grupo pipeline — codigo-04): o destino JÁ pronto também abre a configuração (repositório, domínio
  // próprio…) — antes "Mudar destino › No GitHub Pages" só o selecionava e o `openSetup` não tinha quem chamasse
  const target = dest === FOLDER_DESTINATION ? undefined : v.settings?.file?.targets.find((x) => x.id === dest);
  return (
    <div className={styles.bar} data-testid="deploy-destination" data-destination={dest}>
      <span>
        Publicar em: <span className={styles.strong}>{destinationLabel(v)}</span>
      </span>
      {/* telas baixas (notebook): o menu cabe na janela — mais largo (as dicas numa linha) e, se ainda faltar altura,
          rola por dentro (`autoSize`) em vez de passar da borda */}
      <Menu positioning={{ autoSize: 'height' }}>
        <MenuTrigger disableButtonEnhancement>
          <Button size="small" icon={<ChevronDownRegular />} iconPosition="after" disabled={disabled}>
            Mudar destino
          </Button>
        </MenuTrigger>
        <MenuPopover className={styles.menu}>
          <MenuList>
            {DESTINATIONS.map((d) => (
              <MenuItem
                key={d.id}
                className={styles.menuItem}
                onClick={() => void chooseDestination(env, d.id)}
                data-testid={`deploy-choose-${d.id}`}
              >
                <div>
                  <div>{d.label}</div>
                  <div className={styles.muted}>{d.hint}</div>
                </div>
              </MenuItem>
            ))}
            {target && !v.settings?.readOnly ? (
              <MenuItem
                className={styles.menuItem}
                onClick={() => void openSetup(env.store, target.kind)}
                data-testid="deploy-edit-destination"
              >
                <div>
                  <div>Mudar a configuração deste destino…</div>
                  <div className={styles.muted}>
                    {target.kind === 'github-pages' ? 'Repositório e domínio próprio.' : 'O nome do site e a conta.'}
                  </div>
                </div>
              </MenuItem>
            ) : null}
          </MenuList>
        </MenuPopover>
      </Menu>
      <span className={styles.grow} />
      {dest !== FOLDER_DESTINATION && v.settings && !v.settings.readOnly ? (
        <Checkbox
          label="Esconder dos buscadores"
          checked={hide}
          disabled={disabled}
          data-testid="deploy-hide"
          onChange={(_, d) => void setHideFromSearch(env, d.checked === true).then((e) => setHideError(e))}
        />
      ) : null}
      <Link as="button" onClick={onAccounts} data-testid="deploy-accounts-link">
        Contas de publicação…
      </Link>
      {hideError ? <span className={styles.muted}>{hideError}</span> : null}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Conta: o campo do token e a conexão
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Campo do token: texto com máscara CSS (`-webkit-text-security`), NUNCA `type=password` nem dentro de `<form>`, nome e
 * ID neutros, sem preenchimento automático, sem corretor — o Edge não oferece "Salvar senha?".
 */
export function TokenField({
  value,
  onChange,
  onEnter,
  label,
}: {
  value: string;
  onChange(v: string): void;
  onEnter?(): void;
  label: string;
}) {
  const styles = useStyles();
  const id = useId();
  return (
    <Field label={label}>
      <input
        id={`campo-${id}`}
        name={`campo-${id}`}
        type="text"
        className={styles.token}
        // NÃO é campo de senha: máscara só visual (o navegador não oferece guardar a senha)
        ref={maskToken}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
          if (e.key === 'Enter' && onEnter) {
            e.preventDefault();
            onEnter();
          }
        }}
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        data-lpignore="true"
        data-1p-ignore="true"
        data-form-type="other"
        data-testid="deploy-token"
        aria-describedby={`${id}-dica`}
      />
      <span id={`${id}-dica`} hidden>
        O token fica guardado só neste computador, cifrado pelo Windows.
      </span>
    </Field>
  );
}

/** Uma conta conectada: quem, qual repositório, os 4 últimos do token, validade ("vence em N dias"). */
export function AccountLine({ meta, onForget }: { meta: CredentialMeta; onForget?: () => void }) {
  const styles = useStyles();
  const exp = expiryOf(meta, Date.now());
  return (
    <div className={styles.row} data-testid="deploy-account" data-account={meta.account}>
      <span>
        <span className={styles.strong}>{HOST_LABEL[meta.host]}</span> · {meta.login}
        {meta.repo ? ` · ${meta.repo}` : ''} · token …{meta.last4}
      </span>
      <Badge
        appearance="tint"
        color={exp.expired ? 'danger' : exp.warn ? 'warning' : 'informative'}
        data-testid="deploy-expiry"
      >
        {exp.text}
      </Badge>
      {meta.problems.length ? <span className={styles.muted}>{meta.problems.join(' ')}</span> : null}
      {onForget ? (
        <Button size="small" appearance="subtle" onClick={onForget}>
          Esquecer
        </Button>
      ) : null}
    </div>
  );
}

/**
 * Conectar uma conta: os passos de cada hospedagem e o token, numa lista NUMERADA (a lista põe o número; os rótulos
 * não). GitHub: 1. "Criar o repositório" (github.com/new preenchido), 2. "Criar o token" (formulário preenchido; "Only
 * select repositories"), 3. "Colar o token".
 */
export function ConnectForm({
  host,
  owner,
  repo,
  title,
  onConnected,
}: {
  host: HostId;
  owner?: string;
  repo?: string;
  title?: string;
  onConnected?(meta: CredentialMeta): void;
}) {
  const env = useEditorEnv();
  const styles = useStyles();
  const [token, setToken] = useState('');
  // depois do envio o campo é DESMONTADO (chave nova) — o valor não fica no DOM
  const [fieldKey, setFieldKey] = useState(0);
  const [accountId, setAccountId] = useState('');
  const [state, setState] = useState<
    | { kind: 'idle' }
    | { kind: 'working' }
    | { kind: 'done'; meta: CredentialMeta }
    | { kind: 'failed'; message: string; whatToDo: string }
  >({ kind: 'idle' });
  const ghReady = host !== 'github' || (!!owner && !!repo);
  const send = async (): Promise<void> => {
    const value = token.trim();
    if (!value || !ghReady || state.kind === 'working') return;
    setState({ kind: 'working' });
    // o valor sai da tela ANTES da resposta
    setToken('');
    setFieldKey((k) => k + 1);
    const r = await connectAccount(env, {
      host,
      token: value,
      ...(host === 'github' && owner && repo ? { owner, repo } : {}),
      ...(host === 'cloudflare' && accountId.trim() ? { accountId: accountId.trim() } : {}),
    });
    if ('account' in r) {
      setState({ kind: 'done', meta: r });
      onConnected?.(r);
    } else setState({ kind: 'failed', message: r.message, whatToDo: r.whatToDo });
  };
  return (
    <div className={styles.col} data-testid={`deploy-connect-${host}`}>
      <ol className={styles.steps}>
        {host === 'github' ? (
          <>
            <li>
              <Button
                size="small"
                disabled={!repo}
                onClick={() => openTab(githubNewRepoUrl(repo ?? '', title ?? repo ?? ''))}
                data-testid="deploy-gh-new-repo"
              >
                Criar o repositório
              </Button>{' '}
              <span className={styles.muted}>
                Abre o GitHub com o nome "{repo || '…'}" e "Public" preenchidos — clique em "Create repository". Já
                existe? Pule este passo.
              </span>
            </li>
            <li>
              <Button
                size="small"
                disabled={!ghReady}
                onClick={() => openTab(githubTokenUrl(owner ?? '', repo ?? ''))}
                data-testid="deploy-gh-new-token"
              >
                Criar o token
              </Button>{' '}
              <span className={styles.muted}>
                Na página do GitHub: em "Repository access" escolha "Only select repositories" › "{repo || '…'}";
                confira Contents e Pages em "Read and write"; clique em "Generate token" e copie. Já tem um token do
                VNbobo? Edite-o e acrescente este repositório.
              </span>
            </li>
          </>
        ) : (
          <li>
            <Button size="small" onClick={() => openTab(TOKEN_PAGE[host])} data-testid={`deploy-${host}-new-token`}>
              Criar o token na {HOST_LABEL[host]}
            </Button>{' '}
            <span className={styles.muted}>{TOKEN_SCOPE_TEXT[host]}</span>
          </li>
        )}
        <li>
          <TokenField
            key={fieldKey}
            label="Colar o token"
            value={token}
            onChange={setToken}
            onEnter={() => void send()}
          />
          {host === 'cloudflare' ? (
            <Field
              label="Conta da Cloudflare (só se o token alcança mais de uma)"
              hint="O ID da conta: 32 letras e números."
            >
              <Input value={accountId} onChange={(_, d) => setAccountId(d.value)} />
            </Field>
          ) : null}
          <div className={styles.row}>
            <Button
              appearance="primary"
              disabled={!token.trim() || !ghReady || state.kind === 'working'}
              onClick={() => void send()}
              data-testid="deploy-connect"
              {...(state.kind === 'working' ? { icon: <Spinner size="extra-tiny" /> } : {})}
            >
              {state.kind === 'working' ? 'Conferindo…' : 'Conectar'}
            </Button>
            {host === 'github' ? <span className={styles.muted}>{TOKEN_SCOPE_TEXT.github}</span> : null}
          </div>
        </li>
      </ol>
      {state.kind === 'failed' ? (
        <MessageBar intent="error" layout="multiline" data-testid="deploy-connect-failed">
          <MessageBarBody>
            <MessageBarTitle>{state.message}</MessageBarTitle>
            {state.whatToDo}
          </MessageBarBody>
        </MessageBar>
      ) : null}
      {state.kind === 'done' ? <ConnectedNotice meta={state.meta} /> : null}
    </div>
  );
}

/**
 * "Conta conectada" + **Limpar a área de transferência** (sobrescreve o item atual) e o lembrete do histórico (Win+V).
 * Fica de pé também quando a configuração do destino troca o formulário pela linha da conta (o token colado ainda
 * está na área de transferência).
 */
export function ConnectedNotice({ meta }: { meta: CredentialMeta }) {
  const styles = useStyles();
  const [cleared, setCleared] = useState(false);
  const clearClipboard = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(' ');
      setCleared(true);
    } catch {
      setCleared(false);
    }
  };
  return (
    <MessageBar intent="success" layout="multiline" data-testid="deploy-connected">
      <MessageBarBody>
        <MessageBarTitle>Conta conectada</MessageBarTitle>
        <AccountLine meta={meta} />
        <div className={styles.row}>
          <Button size="small" onClick={() => void clearClipboard()} data-testid="deploy-clear-clipboard">
            Limpar a área de transferência
          </Button>
          <span className={styles.muted}>
            {cleared ? 'Área de transferência limpa. ' : ''}Se o histórico da área de transferência (Win+V) estiver
            ligado, apague o token de lá também.
          </span>
        </div>
      </MessageBarBody>
    </MessageBar>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Configurar um destino
// ---------------------------------------------------------------------------------------------------------------------

export function TargetSetup({ kind, projectId, title }: { kind: TargetKind; projectId: string; title: string }) {
  const env = useEditorEnv();
  const styles = useStyles();
  const v = useEditor((s) => publishView(s));
  const settings = v.settings;
  const existing = settings?.file?.targets.find((t) => t.kind === kind) as DeployTarget | undefined;
  const accounts = settings?.accounts ?? [];
  const host = HOST_OF[kind];
  const ghAccount = accounts.find((a) => a.host === 'github');
  const [owner, setOwner] = useState(existing?.kind === 'github-pages' ? existing.owner : (ghAccount?.login ?? ''));
  const [repo, setRepo] = useState(existing?.kind === 'github-pages' ? existing.repo : suggestedName(projectId));
  const [cname, setCname] = useState(existing?.kind === 'github-pages' ? (existing.cname ?? '') : '');
  const [name, setName] = useState(
    existing?.kind === 'cloudflare-workers'
      ? existing.script
      : existing?.kind === 'vercel'
        ? existing.project
        : suggestedName(projectId),
  );
  const [page, setPage] = useState(existing?.kind === 'itch-zip' ? (existing.page ?? '') : '');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [changeToken, setChangeToken] = useState(false);
  /** A conta acabou de ser conectada aqui: o aviso (com Limpar a área de transferência) continua de pé. */
  const [connected, setConnected] = useState<CredentialMeta | null>(null);
  // a conta que este destino usaria (GitHub: a do repositório; Cloudflare/Vercel: a conectada)
  const account = useMemo((): CredentialMeta | null => {
    if (kind === 'github-pages') {
      const want = `github:${owner.trim()}/${repo.trim()}`.toLowerCase();
      return accounts.find((a) => a.account.toLowerCase() === want) ?? null;
    }
    if (host) {
      if (existing && 'account' in existing) {
        const a = accountFor(existing, accounts);
        if (a) return a;
      }
      return accounts.find((a) => a.host === host) ?? null;
    }
    return null;
  }, [kind, owner, repo, accounts, existing, host]);
  const needsAccount = !!host && (!account || changeToken);
  const save = async (thenPublish: boolean): Promise<void> => {
    setSaving(true);
    setError(null);
    const r = await saveDestination(
      env,
      {
        kind,
        ...(account ? { account: account.account } : {}),
        owner,
        repo,
        cname,
        script: name,
        project: name,
        page,
      },
      thenPublish,
    );
    setSaving(false);
    if (typeof r === 'string') setError(r);
  };
  return (
    <div className={styles.col} data-testid="deploy-setup" data-kind={kind}>
      <div className={styles.strong}>Configurar: {KIND_LABEL[kind]}</div>
      {v.failure?.code === 'account.missing' ? (
        <MessageBar intent="warning" layout="multiline" data-testid="deploy-setup-missing">
          <MessageBarBody>
            <MessageBarTitle>{v.failure.message}</MessageBarTitle>
            {v.failure.whatToDo}
          </MessageBarBody>
        </MessageBar>
      ) : null}
      {kind === 'github-pages' ? (
        <>
          <div className={styles.row}>
            <Field label="Seu usuário (ou organização) no GitHub" className={styles.grow}>
              <Input value={owner} onChange={(_, d) => setOwner(d.value)} data-testid="deploy-gh-owner" />
            </Field>
            <Field label="Repositório" className={styles.grow}>
              <Input value={repo} onChange={(_, d) => setRepo(d.value)} data-testid="deploy-gh-repo" />
            </Field>
          </div>
          <Field
            label="Domínio próprio (opcional)"
            hint={
              cname.trim()
                ? `No seu provedor de domínio, crie um registro CNAME de ${cname.trim()} para ${owner.trim().toLowerCase() || '<usuário>'}.github.io.`
                : 'Ex.: jogos.seudominio.com — deixe vazio para não mexer no domínio (sem domínio, o endereço do GitHub).'
            }
          >
            <Input value={cname} onChange={(_, d) => setCname(d.value)} data-testid="deploy-gh-cname" />
          </Field>
          <div className={styles.muted} data-testid="deploy-site-url">
            Endereço do site:{' '}
            {owner.trim() && repo.trim() ? pagesUrl(owner.trim(), repo.trim(), cname.trim() || null) : '…'}
          </div>
        </>
      ) : null}
      {kind === 'cloudflare-workers' || kind === 'vercel' ? (
        <Field
          label={kind === 'vercel' ? 'Nome do projeto na Vercel' : 'Nome do site na Cloudflare'}
          hint={
            kind === 'vercel'
              ? `Endereço: ${name || '<projeto>'}.vercel.app (se o nome estiver livre).`
              : `Endereço: ${name || '<site>'}.<seu-subdomínio>.workers.dev — crie o subdomínio uma vez no painel da Cloudflare (Workers).`
          }
        >
          <Input value={name} onChange={(_, d) => setName(d.value)} data-testid="deploy-name" />
        </Field>
      ) : null}
      {kind === 'itch-zip' ? (
        <>
          <Field label="Página do jogo no itch.io (opcional, só para o link)">
            <Input value={page} onChange={(_, d) => setPage(d.value)} placeholder="https://voce.itch.io/meu-jogo" />
          </Field>
          <div className={styles.muted}>O itch.io recebe o .zip pelo site deles: o VNbobo gera e confere o pacote.</div>
        </>
      ) : null}
      {kind === 'zip' ? (
        <div className={styles.muted}>
          O site inteiro num .zip, ao lado da pasta do site, para mandar ou subir onde quiser.
        </div>
      ) : null}
      {host ? (
        account && !changeToken ? (
          connected && connected.account === account.account ? (
            <ConnectedNotice meta={connected} />
          ) : (
            <div className={styles.row}>
              <AccountLine meta={account} />
              <Button size="small" appearance="subtle" onClick={() => setChangeToken(true)}>
                Trocar o token
              </Button>
            </div>
          )
        ) : (
          <ConnectForm
            host={host}
            owner={owner.trim()}
            repo={repo.trim()}
            title={title}
            onConnected={(meta) => {
              setConnected(meta);
              setChangeToken(false);
            }}
          />
        )
      ) : null}
      {error ? (
        <MessageBar intent="error" data-testid="deploy-setup-error">
          <MessageBarBody>{error}</MessageBarBody>
        </MessageBar>
      ) : null}
      <div className={styles.row}>
        <Button
          appearance="primary"
          disabled={saving || needsAccount}
          onClick={() => void save(true)}
          data-testid="deploy-save-publish"
        >
          {host ? 'Salvar e publicar' : 'Salvar e gerar'}
        </Button>
        <Button disabled={saving || needsAccount} onClick={() => void save(false)} data-testid="deploy-save">
          Salvar destino
        </Button>
        <Button appearance="subtle" onClick={() => closeSetup(env.store)}>
          Voltar
        </Button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Confirmação, envio, no ar, falha
// ---------------------------------------------------------------------------------------------------------------------

/** O resumo do plano — TODOS os campos, o DESTINO primeiro — e o nome a digitar quando o destino é "de fora". */
export function ConfirmPanel({ typed, onTyped }: { typed: string; onTyped(v: string): void }) {
  const styles = useStyles();
  const v = useEditor((s) => publishView(s));
  const plan = v.plan;
  if (!plan) return null;
  const s = plan.summary;
  return (
    <div className={styles.col} data-testid="deploy-confirm">
      <MessageBar intent="info" layout="multiline">
        <MessageBarBody>
          <MessageBarTitle>Confira antes de publicar</MessageBarTitle>
          Nada foi enviado ainda. O envio só começa quando você clicar em "Publicar agora".
        </MessageBarBody>
      </MessageBar>
      <dl className={styles.dl} data-testid="deploy-summary">
        {summaryLines(s).map((l) => (
          <div key={l.label} style={{ display: 'contents' }}>
            <dt>{l.label}</dt>
            <dd className={l.strong ? styles.strong : undefined} data-label={l.label}>
              {l.value}
              {l.details?.length ? (
                <details className={styles.details}>
                  <summary>Detalhes</summary>
                  <ul className={styles.list}>
                    {l.details.map((d) => (
                      <li key={d}>{d}</li>
                    ))}
                  </ul>
                </details>
              ) : null}
            </dd>
          </div>
        ))}
      </dl>
      {s.warnings.length ? (
        <MessageBar intent="warning" layout="multiline" data-testid="deploy-warnings">
          <MessageBarBody>
            <ul className={styles.list}>
              {s.warnings.map((w) => (
                <li key={`${w.code}:${w.message}`} data-code={w.code}>
                  {w.message}
                </li>
              ))}
            </ul>
          </MessageBarBody>
        </MessageBar>
      ) : null}
      {s.foreign.needsTypedConfirm ? (
        <Field
          label={`Para substituir o que está lá, digite "${s.foreign.confirmName ?? ''}"`}
          validationState={typed && typed !== s.foreign.confirmName ? 'warning' : 'none'}
        >
          <Input value={typed} onChange={(_, d) => onTyped(d.value)} data-testid="deploy-typed" autoComplete="off" />
        </Field>
      ) : null}
      {v.result?.notes.length ? (
        <ul className={styles.list} data-testid="deploy-notes">
          {v.result.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      ) : null}
      {v.result?.neutralized.length ? (
        <div className={styles.muted}>
          {v.result.neutralized.length} link(s) quebrado(s) ficam fora da versão publicada (o projeto não muda) —
          corrija pelo Verificar Jogo.
        </div>
      ) : null}
    </div>
  );
}

/** O envio em andamento (passo, barra de progresso, últimas linhas). */
export function SendingPanel() {
  const styles = useStyles();
  const send = useEditor((s) => publishView(s).send);
  if (!send) return null;
  const value = send.total > 0 ? Math.min(1, send.sent / send.total) : undefined;
  return (
    <div className={styles.col} data-testid="deploy-sending" data-step={send.step ?? ''}>
      <div className={styles.row}>
        <Spinner size="tiny" />
        <span>{send.message || 'Enviando…'}</span>
      </div>
      <ProgressBar {...(value !== undefined ? { value } : {})} />
      {send.total > 0 ? (
        <span className={styles.muted}>
          {formatSize(send.sent)} de {formatSize(send.total)}
        </span>
      ) : null}
      {/* as linhas cruas do envio (objetos, commit, bytes) só em "Detalhes técnicos" (W15, achado de produto da AC1) */}
      {send.log.length ? (
        <details className={styles.details} data-testid="deploy-log">
          <summary>Detalhes técnicos</summary>
          <pre className={styles.log}>{send.log.slice(-4).join('\n')}</pre>
        </details>
      ) : null}
    </div>
  );
}

/** "No ar ✓" com o link, Copiar link, QR do site e Abrir (ou o pacote pronto, nos destinos locais). */
export function LivePanel({ onShowFile }: { onShowFile(what: 'zip' | 'itch'): void }) {
  const styles = useStyles();
  const v = useEditor((s) => publishView(s));
  const o = v.outcome;
  const [copied, setCopied] = useState(false);
  const [qr, setQr] = useState<string | null>(null);
  const [showQr, setShowQr] = useState(false);
  const url = o?.siteUrl ?? null;
  useEffect(() => {
    let off = false;
    setQr(null);
    if (url) void qrDataUrl(url).then((d) => !off && setQr(d));
    return () => {
      off = true;
    };
  }, [url]);
  if (!o) return null;
  const kind = v.settings?.file?.targets.find((t) => t.id === o.targetId)?.kind;
  if (o.output) {
    const itch = kind === 'itch-zip';
    return (
      <div className={styles.col} data-testid="deploy-live" data-local="1">
        <span className={styles.live}>{itch ? 'Pacote para o itch.io pronto ✓' : 'Arquivo .zip pronto ✓'}</span>
        <span className={styles.url} data-testid="deploy-output">
          {o.output.file}
        </span>
        <span className={styles.muted}>
          {o.output.files.toLocaleString('pt-BR')} arquivos · {formatSize(o.output.bytes)}
        </span>
        <div className={styles.row}>
          <Button onClick={() => onShowFile(itch ? 'itch' : 'zip')}>Mostrar na pasta</Button>
        </div>
        {itch ? (
          <ol className={styles.list} data-testid="deploy-itch-guide">
            {ITCH_GUIDE.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
        ) : null}
        {o.note ? <span className={styles.muted}>{o.note}</span> : null}
      </div>
    );
  }
  const copy = async (): Promise<void> => {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };
  return (
    <div className={styles.col} data-testid="deploy-live" data-live={o.live ? '1' : '0'}>
      <span className={styles.live}>{o.live ? 'No ar ✓' : 'Enviado ✓'}</span>
      {!o.live ? (
        <span className={styles.muted}>
          A hospedagem ainda está montando o site: o link já vale e atualiza sozinho em alguns minutos.
        </span>
      ) : null}
      {url ? (
        <>
          <Link href={url} target="_blank" rel="noreferrer" data-testid="deploy-link">
            {url}
          </Link>
          <div className={styles.row}>
            <Button appearance="primary" onClick={() => void copy()} data-testid="deploy-copy">
              {copied ? 'Copiado' : 'Copiar link'}
            </Button>
            <Button onClick={() => setShowQr((x) => !x)} aria-expanded={showQr} data-testid="deploy-qr-button">
              QR do site
            </Button>
            <Button onClick={() => openTab(url)} data-testid="deploy-open">
              Abrir
            </Button>
          </div>
          {showQr && qr ? (
            <img className={styles.qr} src={qr} alt={`QR code: ${url}`} data-testid="deploy-qr" data-url={url} />
          ) : null}
        </>
      ) : null}
      {o.note ? <span className={styles.muted}>{o.note}</span> : null}
    </div>
  );
}

/** A falha da conferência ou do envio, com o que fazer. */
export function FailurePanel() {
  const v = useEditor((s) => publishView(s));
  const f = v.failure;
  if (!f) return null;
  return (
    <MessageBar intent="error" layout="multiline" data-testid="deploy-failed" data-code={f.code}>
      <MessageBarBody>
        <MessageBarTitle>{f.message}</MessageBarTitle>
        {f.whatToDo ? <>O que fazer: {f.whatToDo}</> : null}
      </MessageBarBody>
    </MessageBar>
  );
}

/** Lista das contas deste PC (Contas de publicação). */
export function AccountsList({ accounts, onChanged }: { accounts: readonly CredentialMeta[]; onChanged(): void }) {
  const env = useEditorEnv();
  const styles = useStyles();
  const [error, setError] = useState<string | null>(null);
  if (!accounts.length) return <div className={styles.muted}>Nenhuma conta conectada neste computador.</div>;
  return (
    <div className={styles.col} data-testid="deploy-accounts">
      {accounts.map((a) => (
        <AccountLine
          key={a.account}
          meta={a}
          onForget={() =>
            void forgetAccount(env, a.account).then((f) => {
              setError(f ? f.message : null);
              onChanged();
            })
          }
        />
      ))}
      {error ? <div className={styles.muted}>{error}</div> : null}
    </div>
  );
}

/** Foca o botão Cancelar quando a confirmação aparece (Enter = cancelar; nunca publica). */
export function useFocusOnConfirm<T extends HTMLElement>(phase: PublishView['phase']) {
  const ref = useRef<T | null>(null);
  useEffect(() => {
    if (phase === 'confirm') {
      const t = setTimeout(() => ref.current?.focus(), 0);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [phase]);
  return ref;
}
