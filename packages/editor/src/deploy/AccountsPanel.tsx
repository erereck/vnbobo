/**
 * O conteúdo de **Contas de publicação** (F7): as contas guardadas NESTE computador (hospedagem, conta, repositório, os
 * 4 últimos do token, validade com aviso a 14 dias) com "Esquecer", e "Conectar" por hospedagem (GitHub, Cloudflare,
 * Vercel) com os passos e o campo do token. O token vai uma vez ao servidor do VNbobo, que o guarda cifrado pelo
 * Windows (`%LOCALAPPDATA%\VNbobo`) e nunca o devolve à página.
 *
 * O MESMO painel em dois lugares (W15, G6): a página **Arquivo › Contas de publicação** (`accounts.backstage.tsx`) e a
 * janela `deploy.accounts` (`accounts.overlay.tsx` — Pesquisar comandos, "Publicar ▾ › Contas de publicação…" e o link
 * da janela do Publicar, EMPILHADA por cima dela).
 */
import { Field, Input, makeStyles, Tab, TabList, tokens } from '@fluentui/react-components';
import { useCallback, useEffect, useState } from 'react';
import { useEditor, useEditorEnv } from '../app/env.tsx';
import { listAccounts } from './flow.ts';
import { AccountsList, ConnectForm } from './panels.tsx';
import type { CredentialMeta, HostId } from './protocol.ts';
import { HOST_LABEL, suggestedName } from './targets.ts';

const useStyles = makeStyles({
  h: { margin: '4px 0 0', fontSize: tokens.fontSizeBase400, fontWeight: tokens.fontWeightSemibold },
  muted: { color: tokens.colorNeutralForeground3, fontSize: tokens.fontSizeBase200 },
  row: { display: 'flex', gap: '8px', flexWrap: 'wrap' },
  grow: { flexGrow: 1 },
});

export function AccountsBody({ initialHost = 'github' }: { initialHost?: HostId }) {
  const env = useEditorEnv();
  const styles = useStyles();
  const projectId = useEditor((s) => s.doc?.project.id ?? 'meu-jogo');
  const [host, setHost] = useState<HostId>(initialHost);
  const [accounts, setAccounts] = useState<readonly CredentialMeta[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const gh = accounts?.find((a) => a.host === 'github');
  const [owner, setOwner] = useState('');
  const [repo, setRepo] = useState(suggestedName(projectId));
  const reload = useCallback(() => {
    void listAccounts(env).then((r) => {
      if (Array.isArray(r)) {
        setAccounts(r);
        setError(null);
      } else setError(`${r.message} ${r.whatToDo}`.trim());
    });
  }, [env]);
  useEffect(reload, [reload]);
  useEffect(() => {
    if (!owner && gh) setOwner(gh.login);
  }, [gh, owner]);
  return (
    <>
      <div className={styles.muted}>
        O token de cada conta fica guardado só neste computador, cifrado pelo Windows (outra conta do Windows não abre).
        Ele nunca vai para o projeto, o site ou as configurações de publicação.
      </div>
      <h3 className={styles.h}>Neste computador</h3>
      {accounts ? (
        <AccountsList accounts={accounts} onChanged={reload} />
      ) : (
        <span className={styles.muted}>Carregando…</span>
      )}
      {error ? <div className={styles.muted}>{error}</div> : null}
      <h3 className={styles.h}>Conectar</h3>
      <TabList selectedValue={host} onTabSelect={(_, d) => setHost(d.value as HostId)}>
        {(['github', 'cloudflare', 'vercel'] as const).map((h) => (
          <Tab key={h} value={h}>
            {HOST_LABEL[h]}
          </Tab>
        ))}
      </TabList>
      {host === 'github' ? (
        <div className={styles.row}>
          <Field label="Seu usuário (ou organização) no GitHub" className={styles.grow}>
            <Input value={owner} onChange={(_, d) => setOwner(d.value)} />
          </Field>
          <Field label="Repositório" className={styles.grow}>
            <Input value={repo} onChange={(_, d) => setRepo(d.value)} />
          </Field>
        </div>
      ) : null}
      <ConnectForm
        key={host}
        host={host}
        owner={owner.trim()}
        repo={repo.trim()}
        title={projectId}
        onConnected={() => reload()}
      />
    </>
  );
}
