/**
 * A página "Arquivo › Atualizar do roteiro" (F8.03c): explica o "em migração" de um projeto GERADO pelo roteiro (textos
 * próprios — `protocol.ts`), pede a pasta do roteiro (lembrada pelo servidor) e atualiza. Mobile-first: campo e botão
 * com 44 px de altura. Dono: F8.03c.
 */
import {
  Button,
  Field,
  Input,
  MessageBar,
  MessageBarBody,
  MessageBarTitle,
  Spinner,
  Text,
} from '@fluentui/react-components';
import { useEffect, useState } from 'react';
import { uiReload, uiSave } from '../app/backstage/actions.ts';
import { useEditor, useEditorEnv } from '../app/env.tsx';
import type { EditorStore } from '../doc/store.ts';
import { fetchScreenplayStatus, openProjectLocation, runScreenplayUpdate, type UpdateFlowResult } from './client.ts';
import {
  doneText,
  GENERATED_MIGRATING_TEXT,
  GENERATED_OWNED_TEXT,
  NOT_GENERATED_TEXT,
  NOT_SERVER_TEXT,
  refusalText,
  type ScreenplayStatus,
} from './protocol.ts';

const TOUCH = { minHeight: '44px' } as const;

/** O último resultado por editor (sobrevive ao recarregar o projeto, que desmonta a página). */
const lastResults = new WeakMap<EditorStore, UpdateFlowResult>();

export interface UpdatePanelProps {
  readonly fetcher?: typeof fetch;
}

function Notice({
  intent,
  title,
  text,
  details,
}: {
  intent: 'success' | 'error' | 'warning' | 'info';
  title: string;
  text: string;
  details?: readonly string[];
}) {
  return (
    <MessageBar intent={intent} layout="multiline" data-testid="screenplay-result">
      <MessageBarBody>
        <MessageBarTitle>{title}</MessageBarTitle>
        {text}
        {details?.length ? (
          <ul style={{ margin: '6px 0 0', paddingLeft: '20px' }} data-testid="screenplay-details">
            {details.slice(0, 20).map((d, i) => (
              <li key={i} style={{ wordBreak: 'break-word' }}>
                {d}
              </li>
            ))}
            {details.length > 20 ? <li>… e mais {details.length - 20}</li> : null}
          </ul>
        ) : null}
      </MessageBarBody>
    </MessageBar>
  );
}

export function UpdatePanel({ fetcher }: UpdatePanelProps) {
  const env = useEditorEnv();
  const epoch = useEditor((s) => s.epoch);
  const dirty = useEditor((s) => s.isDirty());
  const [status, setStatus] = useState<ScreenplayStatus | null | 'loading'>('loading');
  const [folder, setFolder] = useState('');
  const [busy, setBusy] = useState(false);
  // a atualização que deu certo RECARREGA o projeto (o Arquivo fecha e esta página desmonta): o último resultado fica
  // guardado por store, para quem voltar aqui ver o que aconteceu
  const [result, setResultState] = useState<UpdateFlowResult | null>(() => lastResults.get(env.store) ?? null);
  const setResult = (r: UpdateFlowResult | null): void => {
    if (r) lastResults.set(env.store, r);
    else lastResults.delete(env.store);
    setResultState(r);
  };
  const loc = openProjectLocation(env.store);
  const locKey = loc ? `${loc.root}/${loc.id}` : '';

  useEffect(() => {
    let live = true;
    const where = openProjectLocation(env.store);
    if (!where) {
      setStatus(null);
      return;
    }
    setStatus('loading');
    void fetchScreenplayStatus(where, fetcher).then((s) => {
      if (!live) return;
      setStatus(s);
      if (s?.folder) setFolder((f) => f || (s.folder as string));
    });
    return () => {
      live = false;
    };
  }, [env.store, fetcher, locKey, epoch]);

  if (!loc) return <Text data-testid="screenplay-not-server">{NOT_SERVER_TEXT}</Text>;
  if (status === 'loading') return <Spinner size="small" label="Lendo o projeto…" />;
  if (!status)
    return (
      <Text data-testid="screenplay-unavailable">Esta instalação do VNbobo não tem a atualização pelo roteiro.</Text>
    );
  if (status.markInvalid) {
    const t = refusalText('mark-invalid');
    return <Notice intent="warning" title={t.title} text={t.text} />;
  }
  if (!status.generated) return <Text data-testid="screenplay-not-generated">{NOT_GENERATED_TEXT}</Text>;
  if (status.state === 'owned') return <Text data-testid="screenplay-owned">{GENERATED_OWNED_TEXT}</Text>;

  const run = async (): Promise<void> => {
    setBusy(true);
    setResult(null);
    try {
      const r = await runScreenplayUpdate(env.store, folder, {
        save: async () => {
          const s = await uiSave(env);
          return s.status === 'saved' || s.status === 'nothing';
        },
        reload: () => uiReload(env),
        ...(fetcher ? { fetcher } : {}),
      });
      setResult(r);
      if (r.kind === 'reply' && r.reply.ok) env.store.getState().notify('info', doneText(r.reply));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      data-testid="screenplay-panel"
      style={{ display: 'flex', flexDirection: 'column', gap: '14px', maxWidth: '760px' }}
    >
      <Text data-testid="screenplay-migrating-text">{GENERATED_MIGRATING_TEXT}</Text>
      <Field
        label="Pasta do roteiro"
        hint={
          status.folderGuessed
            ? 'Achamos esta pasta ao lado do projeto. Confira antes de atualizar.'
            : 'O caminho completo da pasta com os arquivos .vnr e o roteiro.json. O VNbobo lembra dela neste computador.'
        }
      >
        <Input
          value={folder}
          onChange={(_, d) => setFolder(d.value)}
          placeholder="C:\Users\…\meu-roteiro"
          style={TOUCH}
          input={{ style: TOUCH }}
          data-testid="screenplay-folder"
          disabled={busy}
        />
      </Field>
      {dirty ? (
        <Text size={200} data-testid="screenplay-dirty-note">
          Há alterações não salvas: elas serão salvas antes de atualizar.
        </Text>
      ) : null}
      <div style={{ display: 'flex', gap: '12px', alignItems: 'center', flexWrap: 'wrap' }}>
        <Button
          appearance="primary"
          style={TOUCH}
          disabled={busy || !folder.trim() || !status.writable}
          onClick={() => void run()}
          data-testid="screenplay-update"
        >
          Atualizar do roteiro
        </Button>
        {busy ? <Spinner size="tiny" label="Gerando o projeto a partir do roteiro…" /> : null}
      </div>
      {!status.writable ? <Text>{refusalText('read-only').text}</Text> : null}
      {result?.kind === 'not-saved' ? (
        <Notice
          intent="warning"
          title="Salve antes de atualizar"
          text="As alterações não foram salvas, então o projeto não foi atualizado."
        />
      ) : result?.kind === 'not-server' ? (
        <Notice intent="warning" title="Projeto fora do servidor" text={NOT_SERVER_TEXT} />
      ) : result?.kind === 'reply' ? (
        result.reply.ok ? (
          <Notice
            intent={result.reply.verify.errors ? 'warning' : 'success'}
            title="Projeto atualizado"
            text={`${doneText(result.reply)}${result.reply.verify.errors ? ` O Verificar achou ${result.reply.verify.errors} erro(s): veja em Jogo › Verificar.` : ''}${result.reloaded ? '' : ' Reabra o projeto para ver as mudanças.'}`}
            details={result.reply.warnings}
          />
        ) : (
          <Notice intent="error" {...refusalText(result.reply.code)} details={result.reply.details} />
        )
      ) : null}
    </div>
  );
}
