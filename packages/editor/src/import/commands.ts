/**
 * Comandos de interface da IMPORTAÇÃO (F7, I2 — IDs do PLANO_F7 §3): `import.pptx` (Arquivo › Abrir › Importar do
 * PowerPoint…), `import.reimport` (Reimportar do PowerPoint, projeto "em migração") e `import.report` (Relatório da
 * importação). O registro recolhe `commands-ui/*.commands.ts`: o arquivo `commands-ui/import.commands.ts` (uma linha,
 * `export { COMMANDS } from '../import/commands.ts';`) é PEDIDO ao arquiteto do editor (editor/CONTRACT.md, seção I2,
 * pedido 3) — até lá, só os roteiros (ganchos aplicados na memória, `e2e/F7-I2-hooks.ts`) os ligam.
 *
 * Dono: I2 (F7).
 */
import { ArrowImportRegular } from '@fluentui/react-icons/svg/arrow-import';
import { ArrowSyncRegular } from '@fluentui/react-icons/svg/arrow-sync';
import { DocumentBulletListRegular } from '@fluentui/react-icons/svg/document-bullet-list';
import type { UiCommand } from '../commands-ui/registry.ts';
import { ioView } from '../io/view.ts';
import { openImportWindow, reimportBlocker, reimportProject, showImportReport } from './run.ts';
import { importStore, isBusy } from './state.ts';

export const IMPORT_PPTX = 'import.pptx';
export const IMPORT_REIMPORT = 'import.reimport';
export const IMPORT_REPORT = 'import.report';

export const COMMANDS: readonly UiCommand[] = [
  {
    id: IMPORT_PPTX,
    label: 'Importar do PowerPoint…',
    tip: 'Transforma um jogo feito no PowerPoint (.pptm, .pptx, .ppsm) num projeto do VNbobo. O arquivo original só é lido, nunca alterado.',
    icon: ArrowImportRegular,
    enabled: (env) => !isBusy(importStore(env.store).getState()),
    run: (env) => openImportWindow(env),
  },
  {
    id: IMPORT_REIMPORT,
    label: 'Reimportar do PowerPoint',
    tip: 'Importa de novo os arquivos do PowerPoint deste projeto "em migração", mantendo as edições feitas no editor.',
    icon: ArrowSyncRegular,
    enabled: (env) =>
      !isBusy(importStore(env.store).getState()) &&
      reimportBlocker(env) === null &&
      ioView(env.store.getState()).migrating,
    run: (env) => void reimportProject(env),
  },
  {
    id: IMPORT_REPORT,
    label: 'Relatório da importação',
    tip: 'O que a importação do PowerPoint encontrou: avisos por tipo, com o clique levando ao slide.',
    icon: DocumentBulletListRegular,
    enabled: (env) => !!env.store.getState().doc?.project.import,
    run: (env) => void showImportReport(env),
  },
];
