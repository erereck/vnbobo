/**
 * Painel **Relatório da importação** (F7, I2 — PLANO_F7 I2): abre sozinho quando a importação termina e por Arquivo ›
 * Relatório da importação. Mostra o que a importação contou (capítulos, slides, mídia, avisos por gravidade, macros
 * sem regra, correções reaplicadas) e os avisos AGRUPADOS por código de `WARNING_CODES` com o texto pt-BR; o clique
 * num caso leva ao slide (e seleciona o objeto). Não é modal: dá para corrigir com ele aberto. Lembra que o projeto
 * está "em migração" (EDITOR §8.4) e, nele, tem **Reimportar do PowerPoint** (1 clique: corrigir no PowerPoint →
 * reimportar → conferir aqui).
 *
 * Dono: I2 (F7).
 */
import { Badge, Button, Link, makeStyles, tokens } from '@fluentui/react-components';
import { ArrowSyncRegular } from '@fluentui/react-icons/svg/arrow-sync';
import { DismissRegular } from '@fluentui/react-icons/svg/dismiss';
import { useMemo } from 'react';
import { useStore } from 'zustand';
import { useEditor, useEditorEnv } from '../app/env.tsx';
import { devLocation } from '../io/dev-source.ts';
import { ioView } from '../io/view.ts';
import { goToFinding, placeText } from '../verify/navigate.ts';
import { IMPORT_API } from './protocol.ts';
import { SEVERITY_LABEL, countText, formatMB, reportGroups, reportSummary, type ReportGroup } from './report.ts';
import { closeImportReport, reimportProject } from './run.ts';
import { importStore, isBusy } from './state.ts';

const useStyles = makeStyles({
  panel: {
    position: 'fixed',
    right: '12px',
    top: '150px',
    bottom: '36px',
    width: '380px',
    maxWidth: 'calc(100vw - 24px)',
    backgroundColor: tokens.colorNeutralBackground1,
    border: `1px solid ${tokens.colorNeutralStroke1}`,
    borderRadius: tokens.borderRadiusLarge,
    boxShadow: tokens.shadow16,
    display: 'flex',
    flexDirection: 'column',
    zIndex: 20,
  },
  head: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    padding: '4px 4px 4px 12px',
    borderBottom: `1px solid ${tokens.colorNeutralStroke2}`,
    fontWeight: tokens.fontWeightSemibold,
  },
  title: { flexGrow: 1 },
  close: { minWidth: '44px', minHeight: '44px' },
  body: {
    overflowY: 'auto',
    padding: '8px 12px',
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
    fontSize: tokens.fontSizeBase200,
  },
  muted: { color: tokens.colorNeutralForeground3 },
  stats: { margin: 0, paddingLeft: '18px' },
  group: {
    border: `1px solid ${tokens.colorNeutralStroke2}`,
    borderRadius: tokens.borderRadiusMedium,
    padding: '4px 8px',
    '& summary': { cursor: 'pointer', minHeight: '28px', display: 'flex', alignItems: 'center', gap: '6px' },
  },
  items: { margin: '4px 0', paddingLeft: '16px' },
  item: { textAlign: 'left' },
  // alvo de toque ≥ 44 px
  reimport: { minHeight: '44px', alignSelf: 'flex-start' },
});

const SEVERITY_COLOR = { error: 'danger', warn: 'warning', info: 'informative' } as const;

function Group({ g, onGo }: { g: ReportGroup; onGo(slide: string, object?: string): void }) {
  const styles = useStyles();
  const doc = useEditor((s) => s.doc);
  return (
    <details className={styles.group} data-testid={`import-report-group-${g.code}`}>
      <summary title={`${g.technical} (${g.code})`}>
        <Badge appearance="tint" color={SEVERITY_COLOR[g.severity]}>
          {SEVERITY_LABEL[g.severity]}
        </Badge>
        <span>
          {g.description} ({g.count.toLocaleString('pt-BR')})
        </span>
      </summary>
      <ul className={styles.items}>
        {g.items.map((it, k) => (
          <li key={k} {...(it.technical ? { title: it.technical } : {})}>
            {it.slideId ? (
              <Link as="button" className={styles.item} onClick={() => onGo(it.slideId as string, it.objectId)}>
                {doc ? `${placeText(doc, it.slideId)}: ` : ''}
                {it.message}
              </Link>
            ) : (
              it.message
            )}
          </li>
        ))}
        {g.count > g.items.length ? <li>… e mais {(g.count - g.items.length).toLocaleString('pt-BR')}</li> : null}
      </ul>
    </details>
  );
}

function Panel() {
  const env = useEditorEnv();
  const styles = useStyles();
  const reportFor = useStore(importStore(env.store), (s) => s.reportFor);
  const migrating = useEditor((s) => ioView(s).migrating);
  const busy = useStore(importStore(env.store), (s) => isBusy(s));
  const report = reportFor?.report;
  const groups = useMemo(() => (report ? reportGroups(report) : []), [report]);
  const sum = useMemo(() => (report ? reportSummary(report) : null), [report]);
  if (!report || !sum) return null;
  const loc = devLocation(env.source);
  const go = (slide: string, object?: string): void => {
    if (!goToFinding(env, slide as never, object as never))
      env.store.getState().notify('warning', 'Esse slide não existe mais no projeto.');
  };
  return (
    <aside className={styles.panel} aria-label="Relatório da importação" data-testid="import-report">
      <div className={styles.head}>
        <span className={styles.title}>Relatório da importação</span>
        <Button
          className={styles.close}
          appearance="subtle"
          icon={<DismissRegular />}
          onClick={() => closeImportReport(env)}
          aria-label="Fechar o relatório"
        />
      </div>
      <div className={styles.body}>
        {migrating ? (
          <div className={styles.muted} data-testid="import-report-migrating">
            Projeto <b>em migração</b>: dá para reimportar do PowerPoint quando quiser — as mudanças em textos e
            propriedades ficam guardadas e voltam por cima. Criar ou excluir slides e objetos pede{' '}
            <b>Concluir migração</b> (o projeto passa a ser só do editor).
          </div>
        ) : null}
        {migrating && loc ? (
          <Button
            className={styles.reimport}
            icon={<ArrowSyncRegular />}
            disabled={busy}
            onClick={() => void reimportProject(env)}
            title="Importa de novo os arquivos do PowerPoint deste projeto, mantendo as edições feitas no editor"
            data-testid="import-report-reimport"
          >
            Reimportar do PowerPoint
          </Button>
        ) : null}
        <ul className={styles.stats} data-testid="import-report-summary">
          {/* singular/plural certos (W15, achado de produto da AC1: "1 macros", "1 informações") */}
          <li>
            {countText(sum.chapters.length, 'capítulo', 'capítulos')}, {countText(sum.slides, 'slide', 'slides')}
          </li>
          <li>
            {countText(sum.assets, 'arquivo de mídia', 'arquivos de mídia')} ({formatMB(sum.mediaBytes)})
          </li>
          <li>
            {countText(sum.errors, 'erro', 'erros')} · {countText(sum.warnings, 'aviso', 'avisos')} ·{' '}
            {countText(sum.infos, 'informação', 'informações')}
          </li>
          {sum.unresolvedMacros ? (
            <li>
              {sum.unresolvedMacros === 1
                ? '1 macro do PowerPoint que o VNbobo ainda não sabe fazer (não faz nada no jogo)'
                : `${sum.unresolvedMacros.toLocaleString('pt-BR')} macros do PowerPoint que o VNbobo ainda não sabe fazer (não fazem nada no jogo)`}
            </li>
          ) : null}
          {sum.patches.applied + sum.patches.lost + sum.patches.skipped ? (
            <li>
              Correções reaplicadas: {sum.patches.applied}
              {sum.patches.lost ? ` · perdidas: ${sum.patches.lost}` : ''}
              {sum.patches.skipped ? ` · puladas: ${sum.patches.skipped}` : ''}
            </li>
          ) : null}
        </ul>
        {groups.length ? (
          groups.map((g) => <Group key={g.code} g={g} onGo={go} />)
        ) : (
          <div className={styles.muted}>Nenhum aviso.</div>
        )}
        {loc ? (
          <Link href={`${IMPORT_API}/local/${encodeURIComponent(loc.id)}/report.html`} target="_blank" rel="noreferrer">
            Abrir o relatório técnico completo
          </Link>
        ) : null}
      </div>
    </aside>
  );
}

/** Monta o painel só quando aberto e com o projeto do relatório na tela. */
export function ReportPanel() {
  const env = useEditorEnv();
  const open = useStore(importStore(env.store), (s) => s.reportOpen);
  const forId = useStore(importStore(env.store), (s) => s.reportFor?.projectId ?? null);
  const docId = useEditor((s) => s.doc?.project.id ?? null);
  return open && forId !== null && forId === docId ? <Panel /> : null;
}
