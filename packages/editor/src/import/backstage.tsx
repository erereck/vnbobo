/**
 * Os pedaços da IMPORTAÇÃO no Arquivo (Backstage) — F7, I2. O Backstage (`app/backstage/Backstage.tsx`) é do
 * arquiteto do editor: o GANCHO (3 linhas) é pedido (editor/CONTRACT.md, seção I2, pedido 4) e os componentes ficam
 * prontos aqui:
 *
 * - `ImportButton` — em Abrir, ao lado de "Abrir pasta…": **Importar do PowerPoint…**;
 * - `ImportNavItems` — na coluna, com projeto aberto: **Reimportar do PowerPoint** (projeto "em migração") e
 *   **Relatório da importação** (projeto importado), no mesmo estilo dos itens da coluna.
 *
 * Dono: I2 (F7).
 */
import { Button } from '@fluentui/react-components';
import { ArrowImportRegular } from '@fluentui/react-icons/svg/arrow-import';
import { useEditor, useEditorEnv } from '../app/env.tsx';
import { ioView } from '../io/view.ts';
import { openImportWindow, reimportProject, showImportReport } from './run.ts';

export function ImportButton() {
  const env = useEditorEnv();
  return (
    <Button
      icon={<ArrowImportRegular />}
      onClick={() => openImportWindow(env)}
      data-testid="backstage-import"
      title="Transforma um jogo feito no PowerPoint num projeto do VNbobo (o original só é lido)"
    >
      Importar do PowerPoint…
    </Button>
  );
}

export function ImportNavItems({ className, onClose }: { className: string; onClose?: (() => void) | undefined }) {
  const env = useEditorEnv();
  const migrating = useEditor((s) => ioView(s).migrating);
  const imported = useEditor((s) => !!s.doc?.project.import);
  if (!imported) return null;
  return (
    <>
      {migrating ? (
        <button
          type="button"
          className={className}
          onClick={() => {
            onClose?.();
            void reimportProject(env);
          }}
          data-testid="backstage-reimport"
        >
          Reimportar do PowerPoint
        </button>
      ) : null}
      <button
        type="button"
        className={className}
        onClick={() => {
          onClose?.();
          void showImportReport(env);
        }}
        data-testid="backstage-import-report"
      >
        Relatório da importação
      </button>
    </>
  );
}
