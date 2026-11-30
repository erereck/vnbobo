/**
 * Barra de status: "Versão nova (0.9) — O que mudou · Atualizar" (F7_DESENHO §12; PLANO_F7 U1). Só aparece no
 * VNbobo portátil com versão nova CONFERIDA (assinatura) — sem rede, sem endereço ou desligado: nada. Enquanto
 * atualiza, o progresso; depois, "Abrindo de novo na versão 0.9…". NUNCA instala sozinho: "Atualizar" é um clique
 * (grava o projeto antes).
 *
 * Entra na barra pelo ponto de extensão `*.status.tsx` (`app/extensions.tsx`) — o arquivo de ligação
 * `src/update/update.status.tsx` é um PEDIDO da U1 (CONTRACT do editor), criado depois que a rota existir no
 * servidor (sem ela, a leitura do estado daria 404 em todo editor aberto).
 */
import { Button, makeStyles, tokens, Tooltip } from '@fluentui/react-components';
import { ArrowDownloadRegular } from '@fluentui/react-icons/svg/arrow-download';
import { useEditorEnv } from '../app/env.tsx';
import type { StatusItemDef } from '../app/extensions.tsx';
import { saveOpenProject, useUpdateModel, useUpdateState } from './hooks.tsx';
import { availableLabel, downloadSummary, jobLabel, shortVersion } from './text.ts';

const useStyles = makeStyles({
  box: { display: 'inline-flex', alignItems: 'center', gap: '2px', minWidth: 0 },
  label: { color: tokens.colorBrandForeground1, whiteSpace: 'nowrap' },
  item: { minWidth: 'auto', height: '22px', padding: '0 6px', fontWeight: tokens.fontWeightRegular },
  dot: { color: tokens.colorNeutralForeground3 },
  busy: { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
});

export function UpdateStatusItem() {
  const styles = useStyles();
  const env = useEditorEnv();
  const model = useUpdateModel();
  const status = useUpdateState((s) => s.status);
  const waitingFor = useUpdateState((s) => s.waitingFor);
  const pending = useUpdateState((s) => s.pending);
  if (!status || status.mode !== 'portable') return null;
  if (waitingFor || status.restarting) {
    const to = waitingFor ?? status.restarting?.to ?? '';
    return (
      <span className={styles.busy} data-testid="update-status" data-update-state="restarting">
        {`Abrindo de novo na versão ${shortVersion(to)}…`}
      </span>
    );
  }
  if (status.job || pending) {
    return (
      <span className={styles.busy} data-testid="update-status" data-update-state="working">
        {status.job ? jobLabel(status.job) : pending === 'saving' ? 'Salvando antes de atualizar…' : 'Atualizando…'}
      </span>
    );
  }
  const a = status.available;
  if (!a) return null;
  return (
    <span className={styles.box} data-testid="update-status" data-update-state="available">
      <span className={styles.label}>{availableLabel(a)} —</span>
      <Button
        className={styles.item}
        size="small"
        appearance="transparent"
        data-testid="update-notes"
        onClick={() => model.openNotes()}
      >
        O que mudou
      </Button>
      <span className={styles.dot} aria-hidden>
        ·
      </span>
      <Tooltip
        content={
          a.needsFullPackage
            ? 'Esta versão precisa do pacote novo (zip): veja "O que mudou".'
            : `Baixa ${downloadSummary(a)}, confere a assinatura e abre o VNbobo de novo (o projeto é salvo antes; seus jogos não são tocados).`
        }
        relationship="description"
      >
        <Button
          className={styles.item}
          size="small"
          appearance="subtle"
          icon={<ArrowDownloadRegular />}
          data-testid="update-apply"
          onClick={() => (a.needsFullPackage ? model.openNotes() : void model.update(saveOpenProject(env)))}
        >
          Atualizar
        </Button>
      </Tooltip>
    </span>
  );
}

export const UPDATE_STATUS_ITEMS: readonly StatusItemDef[] = [
  // W20: sem o portátil no site (`needsServer`)
  { id: 'app.update', order: 90, side: 'end', component: UpdateStatusItem, needsServer: true },
];
