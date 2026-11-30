/**
 * Arquivo › Opções › **Atualizações** (F7, U1): procurar versão nova ao abrir (no máximo 1× por dia — desligado,
 * NENHUM pedido sai), "Procurar agora", a versão em uso e **Voltar à versão anterior** (só para ela, conferida de
 * novo; o projeto é salvo antes). Fora do VNbobo portátil, só diz que a atualização é dele.
 *
 * Entra pelo ponto `*.options.tsx` — o arquivo de ligação `src/update/update.options.tsx` é PEDIDO da U1.
 */
import { Button, Checkbox, makeStyles, MessageBar, MessageBarBody, tokens } from '@fluentui/react-components';
import { useEffect, useRef, useState } from 'react';
import { useEditorEnv } from '../app/env.tsx';
import type { OptionSectionDef, OptionSectionProps } from '../app/extensions.tsx';
import { saveOpenProject, useUpdateModel, useUpdateState } from './hooks.tsx';
import { shortVersion } from './text.ts';

const useStyles = makeStyles({
  box: { display: 'flex', flexDirection: 'column', gap: '8px', alignItems: 'flex-start' },
  row: { display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' },
  hint: { fontSize: tokens.fontSizeBase200, color: tokens.colorNeutralForeground3 },
  coarse: { '@media (pointer: coarse)': { minHeight: '44px' } },
});

export function UpdateOptionsSection({ onCommit }: OptionSectionProps) {
  const styles = useStyles();
  const env = useEditorEnv();
  const model = useUpdateModel();
  const status = useUpdateState((s) => s.status);
  const failure = useUpdateState((s) => s.failure);
  const pending = useUpdateState((s) => s.pending);
  const [enabled, setEnabled] = useState(() => status?.enabled ?? true);
  const [checking, setChecking] = useState(false);
  // o rascunho segue o servidor até a pessoa mexer (o estado pode chegar depois de a janela abrir)
  const touched = useRef(false);
  const draft = useRef(enabled);
  draft.current = enabled;
  const serverEnabled = status?.enabled;
  useEffect(() => {
    if (!touched.current && serverEnabled !== undefined) setEnabled(serverEnabled);
  }, [serverEnabled]);
  useEffect(() => {
    void model.refresh();
  }, [model]);
  useEffect(
    () =>
      onCommit(() => {
        const s = model.store.getState().status;
        if (touched.current && s?.mode === 'portable' && s.enabled !== draft.current)
          void model.setEnabled(draft.current);
      }),
    [onCommit, model],
  );
  if (!status || status.mode !== 'portable')
    return (
      <span className={styles.hint} data-testid="update-options">
        {/* W15 (achado de produto da AC1): a frase de antes ("é do VNbobo portátil") se contradizia no pacote SEM o
            atualizador — que também abre pelo VNbobo.cmd */}
        Este VNbobo não se atualiza sozinho. A versão nova chega num zip novo: peça a quem mandou o VNbobo para você,
        apague a pasta do VNbobo e descompacte o zip novo. Os jogos não se perdem: ficam fora dela, em Documentos\VNbobo
        (ou Documentos\Novelo, se você já usava o VNbobo quando ele se chamava Novelo) — guia, seções 4.4 e 4.6. Os
        pacotes com atualização automática mostram aqui a versão em uso.
      </span>
    );
  const busy = !!status.job || !!pending || !!status.restarting;
  return (
    <div className={styles.box} data-testid="update-options">
      <span>{`Versão em uso: ${shortVersion(status.version ?? '')}${status.available ? ` — há uma versão nova (${shortVersion(status.available.version)})` : ''}`}</span>
      <Checkbox
        checked={enabled}
        onChange={(_, d) => {
          touched.current = true;
          setEnabled(d.checked === true);
        }}
        label="Procurar versão nova ao abrir o VNbobo (no máximo 1 vez por dia)"
        data-testid="update-enabled"
      />
      {status.configured ? null : <span className={styles.hint}>Este pacote não tem endereço de atualização.</span>}
      <div className={styles.row}>
        <Button
          className={styles.coarse}
          disabled={busy || checking || !status.configured}
          data-testid="update-check-now"
          onClick={() => {
            setChecking(true);
            void model.checkNow().finally(() => setChecking(false));
          }}
        >
          {checking ? 'Procurando…' : 'Procurar agora'}
        </Button>
        {status.available ? (
          <Button className={styles.coarse} onClick={() => model.openNotes()}>
            O que mudou
          </Button>
        ) : null}
        <Button
          className={styles.coarse}
          disabled={busy || !status.previous}
          data-testid="update-rollback"
          onClick={() => void model.rollback(saveOpenProject(env))}
        >
          {status.previous ? `Voltar à versão anterior (${shortVersion(status.previous)})` : 'Voltar à versão anterior'}
        </Button>
      </div>
      {checking || !status.lastCheckAt ? null : (
        <span className={styles.hint}>
          {`Última procura: ${new Date(status.lastCheckAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}.`}
        </span>
      )}
      {failure ? (
        <MessageBar intent="error">
          <MessageBarBody>{failure.message}</MessageBarBody>
        </MessageBar>
      ) : null}
    </div>
  );
}

export const UPDATE_OPTION_SECTIONS: readonly OptionSectionDef[] = [
  // W20: sem o portátil no site (`needsServer`)
  { id: 'update', title: 'Atualizações', order: 80, component: UpdateOptionsSection, needsServer: true },
];
