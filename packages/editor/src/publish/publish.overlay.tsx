/**
 * Janela **Publicar** (E13; PLANO_F4: "mostra o resultado, abre a pasta; 'Colocar na internet' na tela de
 * resultado + 'Exportar .zip'"). Aberta por Jogo › Publicar (`publish.commands.ts`) e enquanto aberta é
 * MODAL no store (`openModal`): os atalhos do documento param.
 *
 * - durante: os passos (salvar, versão do conteúdo, verificar, imagens/sons/fontes, player, slides, gravar)
 *   e as últimas linhas do log do build, com o tempo correndo;
 * - recusado: o motivo e a lista (erros do verificador levam ao slide; "Verificar Jogo" abre o painel);
 * - pronto: a pasta do site com **Abrir pasta**, **Testar no navegador** (servidor estático local) e
 *   **Exportar .zip** (+ baixar/mostrar na pasta), os números, os avisos, os links quebrados tirados da
 *   versão publicada e **Colocar na internet**: cada hospedagem de arrastar a pasta conferida contra o
 *   site (arquivos, tamanho de cada um, total — `@vnbobo/deploy/limits`, desde a W15), com o passo a passo.
 */
import {
  Badge,
  Button,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  Link,
  makeStyles,
  MessageBar,
  MessageBarBody,
  MessageBarTitle,
  Spinner,
  tokens,
} from '@fluentui/react-components';
import { CheckmarkCircleRegular } from '@fluentui/react-icons/svg/checkmark-circle';
import { CircleRegular } from '@fluentui/react-icons/svg/circle';
import { useEffect, useMemo, useState } from 'react';
import type { OverlayDef } from '../app/extensions.tsx';
import { useEditor, useEditorEnv, useUiRegistries } from '../app/env.tsx';
import { useKeepFocusInside } from '../app/return-focus.ts';
import { placeOf } from '../doc/model.ts';
import { friendlyMessage, type FindingCode } from '../verify/findings.ts';
import { goToFinding, placeText } from '../verify/navigate.ts';
import { checkHosts, formatBytes, recommendedHost, siteStats, type HostCheck } from '@vnbobo/deploy/limits';
import { neutralizedDescriber } from './sanitize.ts';
import {
  busy,
  closePublishWindow,
  exportZip,
  openSiteFolder,
  patchPublish,
  publishClientOf,
  publishProject,
  publishTarget,
  publishView,
  testSite,
  type PublishView,
} from './flow.ts';
import { PUBLISH_STEPS, type PublishIssue, type PublishStep } from './protocol.ts';
import { openAccounts } from '../deploy/accounts.overlay.tsx';
import { cancelPlan, confirmPublish, currentDestination, loadDeploySettings, planDestination } from '../deploy/flow.ts';
import {
  ConfirmPanel,
  DestinationBar,
  FailurePanel,
  LivePanel,
  SendingPanel,
  TargetSetup,
  useFocusOnConfirm,
} from '../deploy/panels.tsx';
import { FOLDER_DESTINATION } from '../deploy/protocol.ts';
import { hasServer } from '../app/host.ts';
import { WebPublishOverlay } from './web/WebPublishDialog.tsx';

const useStyles = makeStyles({
  surface: { width: '760px', maxWidth: 'calc(100vw - 32px)' },
  content: {
    display: 'flex',
    flexDirection: 'column',
    gap: '12px',
    maxHeight: 'calc(100vh - 220px)',
    overflowY: 'auto',
    // a coluna ROLA: os blocos não encolhem (um aviso com lista vazava por cima do vizinho)
    '& > *': { flexShrink: 0 },
  },
  steps: { listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: '4px' },
  step: { display: 'flex', alignItems: 'center', gap: '8px', minHeight: '24px' },
  stepDone: { color: tokens.colorPaletteGreenForeground1 },
  stepTodo: { color: tokens.colorNeutralForeground4 },
  log: {
    margin: 0,
    padding: '6px 8px',
    backgroundColor: tokens.colorNeutralBackground3,
    borderRadius: tokens.borderRadiusMedium,
    fontFamily: tokens.fontFamilyMonospace,
    fontSize: tokens.fontSizeBase100,
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-all',
    maxHeight: '120px',
    overflowY: 'auto',
  },
  row: { display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' },
  path: {
    fontFamily: tokens.fontFamilyMonospace,
    fontSize: tokens.fontSizeBase200,
    wordBreak: 'break-all',
    padding: '4px 6px',
    backgroundColor: tokens.colorNeutralBackground3,
    borderRadius: tokens.borderRadiusMedium,
  },
  muted: { color: tokens.colorNeutralForeground3, fontSize: tokens.fontSizeBase200 },
  h: { margin: '4px 0 0', fontSize: tokens.fontSizeBase400, fontWeight: tokens.fontWeightSemibold },
  list: { margin: '2px 0 0', paddingLeft: '20px', fontSize: tokens.fontSizeBase200 },
  hosts: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: '8px' },
  host: {
    border: `1px solid ${tokens.colorNeutralStroke2}`,
    borderRadius: tokens.borderRadiusMedium,
    padding: '8px 10px',
    display: 'flex',
    flexDirection: 'column',
    gap: '4px',
  },
  hostBest: { border: `2px solid ${tokens.colorBrandStroke1}` },
  hostHead: {
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    flexWrap: 'wrap',
    fontWeight: tokens.fontWeightSemibold,
  },
  link: { textAlign: 'left' },
  /** "Publicar agora" e "Enviando…" com a MESMA largura: o botão não anda quando a fase troca. */
  commit: { minWidth: '136px' },
  details: {
    marginTop: '6px',
    fontSize: tokens.fontSizeBase200,
    color: tokens.colorNeutralForeground3,
    '& summary': { cursor: 'pointer', minHeight: '24px' },
  },
});

/**
 * O 2º clique de um DUPLO clique (`detail` > 1 no evento do mouse): a fase trocou no 1º clique e o 2º cairia noutro
 * botão (ou no fundo da janela, que a fecha) — ignorado. Teclado e clique simples têm `detail` 0 ou 1.
 */
const secondClick = (e: unknown): boolean => {
  const detail = (e as { detail?: unknown } | null)?.detail;
  return typeof detail === 'number' && detail > 1;
};

const PRE_STEPS: readonly { id: 'saving' | 'checking'; label: string }[] = [
  { id: 'saving', label: 'Salvando o projeto' },
  { id: 'checking', label: 'Comparando com o site publicado (saves dos jogadores)' },
];

const PHASE_ORDER: Record<PublishView['phase'], number> = {
  idle: 0,
  setup: 0,
  saving: 1,
  checking: 2,
  building: 3,
  planning: 4,
  done: 5,
  refused: 5,
  failed: 5,
  confirm: 5,
  sending: 6,
  live: 7,
};

function useElapsed(v: PublishView): number {
  const [now, setNow] = useState(() => Date.now());
  const running = busy(v);
  useEffect(() => {
    if (!running) return;
    // o relógio acerta JÁ no começo (W15, achado da AC1: o `now` da montagem da janela, mais velho que o `startedAt`,
    // mostrava "Publicando… -5 s" até o 1º tique num projeto grande)
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [running]);
  if (!v.startedAt) return 0;
  return Math.max(0, ((running ? Math.max(now, Date.now()) : (v.endedAt ?? now)) - v.startedAt) / 1000);
}

function StepRow({ state, label }: { state: 'done' | 'active' | 'todo'; label: string }) {
  const styles = useStyles();
  return (
    <li className={styles.step} data-state={state}>
      {state === 'done' ? (
        <CheckmarkCircleRegular className={styles.stepDone} fontSize={18} />
      ) : state === 'active' ? (
        <Spinner size="extra-tiny" />
      ) : (
        <CircleRegular className={styles.stepTodo} fontSize={18} />
      )}
      <span className={state === 'todo' ? styles.stepTodo : undefined}>{label}</span>
    </li>
  );
}

function Progress({ v }: { v: PublishView }) {
  const styles = useStyles();
  const phase = PHASE_ORDER[v.phase];
  const stepState = (s: PublishStep): 'done' | 'active' | 'todo' =>
    v.done.includes(s) ? 'done' : v.step === s ? 'active' : 'todo';
  return (
    <ul className={styles.steps} data-testid="publish-steps">
      {PRE_STEPS.map((p) => (
        <StepRow
          key={p.id}
          label={p.label}
          state={phase > PHASE_ORDER[p.id] ? 'done' : v.phase === p.id ? 'active' : 'todo'}
        />
      ))}
      {PUBLISH_STEPS.map((s) => (
        <StepRow
          key={s.step}
          label={s.label}
          state={v.phase === 'building' ? stepState(s.step) : phase > PHASE_ORDER.building ? 'done' : 'todo'}
        />
      ))}
      {/* F7: publicação com 1 clique — o destino é conferido depois do site gerado */}
      {currentDestination(v) !== FOLDER_DESTINATION ? (
        <StepRow
          label="Conferindo o destino (o que vai mudar)"
          state={v.phase === 'planning' ? 'active' : phase > PHASE_ORDER.planning ? 'done' : 'todo'}
        />
      ) : null}
    </ul>
  );
}

function IssueList({ issues, onGo }: { issues: readonly PublishIssue[]; onGo(i: PublishIssue): void }) {
  const styles = useStyles();
  const doc = useEditor((s) => s.doc);
  const shown = issues.slice(0, 30);
  return (
    <ul className={styles.list}>
      {shown.map((i, k) => (
        <li key={k}>
          {i.slideId ? (
            <Link as="button" className={styles.link} onClick={() => onGo(i)}>
              {doc ? `${placeText(doc, i.slideId)}: ` : ''}
              {i.message}
            </Link>
          ) : (
            i.message
          )}
        </li>
      ))}
      {issues.length > shown.length ? <li>… e mais {issues.length - shown.length}</li> : null}
    </ul>
  );
}

const STATUS_TEXT: Record<HostCheck['status'], { text: string; color: 'success' | 'warning' | 'danger' }> = {
  ok: { text: 'Cabe', color: 'success' },
  warn: { text: 'Cabe, com ressalva', color: 'warning' },
  over: { text: 'Não cabe', color: 'danger' },
};

function Hosts({ checks, zip }: { checks: readonly HostCheck[]; zip: boolean }) {
  const styles = useStyles();
  const best = recommendedHost(checks);
  return (
    <div className={styles.hosts} data-testid="publish-hosts">
      {checks.map((c) => (
        <section
          key={c.host.id}
          className={`${styles.host} ${best === c ? styles.hostBest : ''}`}
          data-testid={`publish-host-${c.host.id}`}
          data-status={c.status}
          aria-label={c.host.name}
        >
          <div className={styles.hostHead}>
            <span>{c.host.name}</span>
            <Badge appearance="tint" color={STATUS_TEXT[c.status].color}>
              {STATUS_TEXT[c.status].text}
            </Badge>
            {best === c ? (
              <Badge appearance="filled" color="brand">
                Recomendado
              </Badge>
            ) : null}
          </div>
          <div className={styles.muted}>Endereço: {c.host.address}</div>
          {c.problems.length ? (
            <ul className={styles.list}>
              {c.problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          ) : null}
          <ol className={styles.list}>
            {c.host.steps.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
          {c.host.note ? <div className={styles.muted}>{c.host.note}</div> : null}
          {c.host.acceptsZip && zip ? <div className={styles.muted}>Aceita o .zip exportado.</div> : null}
          <Link href={c.host.url} target="_blank" rel="noreferrer">
            Abrir {c.host.url.replace(/^https:\/\//, '').replace(/\/$/, '')}
          </Link>
        </section>
      ))}
    </div>
  );
}

function Result({ v, onGo }: { v: PublishView; onGo(i: PublishIssue): void }) {
  const env = useEditorEnv();
  const styles = useStyles();
  const registries = useUiRegistries();
  const r = v.result;
  const checks = useMemo(() => (r ? checkHosts(r.files) : []), [r]);
  const stats = useMemo(() => (r ? siteStats(r.files) : null), [r]);
  const chapters = useEditor((s) => s.doc?.project.chapters ?? null);
  if (!r || !stats) return null;
  const describe = neutralizedDescriber((id) => chapters?.find((c) => c.id === id)?.title);
  const target = publishTarget(env);
  const zip = v.zip;
  return (
    <>
      <MessageBar intent="success">
        <MessageBarBody>
          <MessageBarTitle>Site gerado</MessageBarTitle>
          {stats.files.toLocaleString('pt-BR')} arquivos · {formatBytes(stats.bytes)} · em{' '}
          {(r.ms / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} s
        </MessageBarBody>
      </MessageBar>
      <div className={styles.path} data-testid="publish-out">
        {r.outDir}
      </div>
      <div className={styles.row}>
        <Button appearance="primary" onClick={() => void openSiteFolder(env, 'site')}>
          Abrir pasta
        </Button>
        <Button
          onClick={() => void testSite(env, (url) => window.open(url, '_blank', 'noopener'))}
          data-testid="publish-test"
        >
          Testar no navegador
        </Button>
        <Button
          onClick={() => void exportZip(env)}
          disabled={zip.state === 'working'}
          data-testid="publish-zip"
          {...(zip.state === 'working' ? { icon: <Spinner size="extra-tiny" /> } : {})}
        >
          {zip.state === 'working' ? 'Exportando…' : 'Exportar .zip'}
        </Button>
      </div>
      {zip.state === 'done' && zip.result ? (
        <div className={styles.row} data-testid="publish-zip-done">
          <span className={styles.muted}>
            .zip exportado ({formatBytes(zip.result.bytes)}, {zip.result.files.toLocaleString('pt-BR')} arquivos):
          </span>
          <span className={styles.path}>{zip.result.path}</span>
          <Button size="small" onClick={() => void openSiteFolder(env, 'zip')}>
            Mostrar na pasta
          </Button>
          {target ? (
            <Link href={publishClientOf(env.store).zipUrl(target)} download>
              Baixar
            </Link>
          ) : null}
        </div>
      ) : null}
      {zip.state === 'failed' ? <div className={styles.muted}>{zip.message}</div> : null}

      {v.notes.length || r.notes.length || r.allowed.length ? (
        <ul className={styles.list} data-testid="publish-notes">
          {[...v.notes, ...r.allowed, ...r.notes].map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      ) : null}
      {r.neutralized.length ? (
        <MessageBar intent="warning" layout="multiline" data-testid="publish-neutralized">
          <MessageBarBody>
            <MessageBarTitle>
              {r.neutralized.length} {r.neutralized.length === 1 ? 'link quebrado ficou' : 'links quebrados ficaram'}{' '}
              fora da versão publicada
            </MessageBarTitle>
            No jogo eles não fariam nada; o projeto não mudou. Corrija pelo Verificar Jogo.
            <IssueList
              issues={r.neutralized.map((n) => ({
                code: 'flow.deadLink',
                severity: 'warn',
                message: describe(n),
                ...(n.slide ? { slideId: n.slide } : {}),
                ...(n.object ? { objectId: n.object } : {}),
              }))}
              onGo={onGo}
            />
          </MessageBarBody>
        </MessageBar>
      ) : null}
      {r.warnings.length ? (
        <div className={styles.row}>
          <span className={styles.muted}>
            {r.warnings.length} {r.warnings.length === 1 ? 'aviso' : 'avisos'} do verificador (não impedem publicar).
          </span>
          <Button
            size="small"
            appearance="subtle"
            onClick={() => {
              closePublishWindow(env.store);
              void registries?.commands.run('game.verify', env);
            }}
          >
            Ver no Verificar Jogo
          </Button>
        </div>
      ) : null}

      <h3 className={styles.h}>Colocar na internet</h3>
      <div className={styles.muted}>
        Arraste a PASTA do site (ou o .zip, onde aceitam) para uma destas hospedagens grátis — ou, sem arrastar nada,
        use Jogo › Publicar ▾ › GitHub Pages, Cloudflare ou Vercel (o VNbobo envia e lembra o endereço).
      </div>
      <Hosts checks={checks} zip={zip.state === 'done'} />
    </>
  );
}

function PublishDialog() {
  const env = useEditorEnv();
  const styles = useStyles();
  const registries = useUiRegistries();
  const v = useEditor((s) => publishView(s));
  const doc = useEditor((s) => s.doc);
  const elapsed = useElapsed(v);
  const [typed, setTyped] = useState('');
  const cancelRef = useFocusOnConfirm<HTMLButtonElement>(v.phase);
  // a janela troca de fase sem fechar (parada → configuração, publicando → pronto, "Mudar destino ▾ › …"): o foco que
  // sumia com a barra/o botão de antes volta à janela e o Esc continua fechando (W15, correção final da T2)
  const surfaceRef = useKeepFocusInside<HTMLDivElement>();
  useEffect(() => env.store.getState().openModal('publish.dialog'), [env]);
  // a janela mostra o que terminou com ela fechada: já foi visto
  useEffect(() => {
    if (publishView(env.store.getState()).unseen) patchPublish(env.store, { unseen: false });
  }, [env]);
  // as configurações de publicação (destino lembrado, contas deste PC) ao abrir — menos com um Publicar JÁ em andamento,
  // que pede as dele (W16: o 2º pedido igual esperava na mesma fila do navegador, atrás da abertura do projeto)
  useEffect(() => {
    const cur = publishView(env.store.getState());
    if (!cur.settings && !busy(cur)) void loadDeploySettings(env);
  }, [env]);
  useEffect(() => {
    if (v.phase !== 'confirm') setTyped('');
  }, [v.phase]);
  const running = busy(v);
  const dest = currentDestination(v);
  const toFolder = dest === FOLDER_DESTINATION;
  const close = (): void => {
    // fechar na confirmação DESCARTA o resumo: reabrir a janela nunca publica
    cancelPlan(env.store);
    closePublishWindow(env.store);
  };
  const go = (i: PublishIssue): void => {
    if (!i.slideId) return;
    close();
    if (!goToFinding(env, i.slideId, i.objectId)) env.store.getState().notify('warning', 'Esse slide não existe mais.');
  };
  const confirmName = v.plan?.summary.foreign.needsTypedConfirm ? (v.plan.summary.foreign.confirmName ?? '') : null;
  const canCommit =
    v.phase === 'confirm' && (confirmName === null || (confirmName !== '' && typed.trim() === confirmName));
  const publishAgain = (): void => {
    if (toFolder) void publishProject(env);
    else void planDestination(env, dest);
  };
  const mainLabel = toFolder
    ? v.phase === 'done'
      ? 'Gerar de novo'
      : 'Gerar o site'
    : v.phase === 'live'
      ? 'Publicar de novo'
      : 'Publicar';
  return (
    <Dialog
      open
      modalType="modal"
      onOpenChange={(ev, d) => {
        if (d.open) return;
        // o 2º clique de um DUPLO clique (no Publicar da faixa, por exemplo) cai no fundo da janela: não fecha
        if (d.type === 'backdropClick' && secondClick(ev)) return;
        close();
      }}
    >
      <DialogSurface
        ref={surfaceRef as never}
        className={styles.surface}
        aria-label="Publicar"
        data-testid="publish-dialog"
        data-phase={v.phase}
      >
        <DialogBody>
          <DialogTitle>{v.phase === 'confirm' ? 'Publicar — confirme' : 'Publicar'}</DialogTitle>
          <DialogContent className={styles.content}>
            {v.phase !== 'setup' && v.phase !== 'confirm' && !running ? (
              <DestinationBar disabled={running} onAccounts={() => openAccounts(env.store)} />
            ) : null}
            {v.phase === 'idle' ? (
              <div className={styles.muted}>
                {toFolder
                  ? v.status?.built
                    ? `Última publicação: ${new Date(v.status.builtAt ?? '').toLocaleString('pt-BR')} em ${v.status.outDir}.`
                    : 'Gera o site do jogo numa pasta do computador, pronto para colocar na internet.'
                  : 'Clique em Publicar: o VNbobo gera o site, confere o destino e mostra o resumo — nada é enviado sem você confirmar.'}
              </div>
            ) : null}
            {v.phase === 'idle' && v.notes.length ? (
              <ul className={styles.list} data-testid="publish-notes">
                {v.notes.map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
            ) : null}
            {v.phase === 'setup' && v.setup ? (
              <TargetSetup kind={v.setup} projectId={doc?.project.id ?? 'meu-jogo'} title={doc?.project.title ?? ''} />
            ) : null}
            {running && v.phase !== 'sending' ? (
              <>
                <div className={styles.muted} data-testid="publish-elapsed">
                  {/* o destino só é certo depois das configurações (o clique já mostra o progresso — W16) */}
                  {toFolder && (v.settings || v.destination) ? 'Publicando…' : 'Preparando a publicação…'}{' '}
                  {Math.floor(elapsed)} s (projetos grandes levam alguns minutos na 1ª vez)
                </div>
                <Progress v={v} />
                {v.notes.length ? (
                  <ul className={styles.list} data-testid="publish-live-notes">
                    {v.notes.map((n) => (
                      <li key={n}>{n}</li>
                    ))}
                  </ul>
                ) : null}
                {/* as linhas cruas do build (variantes, player, cadeia de slides…) só em "Detalhes técnicos": quem
                    publica vê os passos acima (W15, achado de produto da AC1) */}
                {v.log.length ? (
                  <details className={styles.details} data-testid="publish-log">
                    <summary>Detalhes técnicos</summary>
                    <pre className={styles.log}>{v.log.slice(-6).join('\n')}</pre>
                  </details>
                ) : null}
              </>
            ) : null}
            {v.phase === 'confirm' ? <ConfirmPanel typed={typed} onTyped={setTyped} /> : null}
            {v.phase === 'sending' ? <SendingPanel /> : null}
            {v.phase === 'live' ? <LivePanel onShowFile={(what) => void openSiteFolder(env, what)} /> : null}
            {v.phase === 'refused' && v.refusal ? (
              <MessageBar intent="error" layout="multiline" data-testid="publish-refused">
                <MessageBarBody>
                  <MessageBarTitle>Não foi possível publicar</MessageBarTitle>
                  {v.refusal.message}
                  {v.refusal.reasons.length ? (
                    <ul className={styles.list} data-testid="publish-reasons">
                      {v.refusal.reasons.map((d, k) => (
                        <li key={k}>{d}</li>
                      ))}
                    </ul>
                  ) : null}
                  {v.refusal.issues.length ? (
                    <IssueList
                      issues={v.refusal.issues.map((i) => ({
                        ...i,
                        // o texto do verificador do build vira o mesmo do painel Verificar Jogo
                        message: friendlyMessage(i.code as FindingCode, i.message, (id) =>
                          doc && placeOf(doc.project, id) ? placeText(doc, id) : undefined,
                        ),
                      }))}
                      onGo={go}
                    />
                  ) : null}
                  {v.refusal.details.length ? (
                    <details className={styles.details} data-testid="publish-details">
                      <summary>Detalhes técnicos</summary>
                      <ul className={styles.list}>
                        {v.refusal.details.slice(0, 40).map((d, k) => (
                          <li key={k}>{d}</li>
                        ))}
                      </ul>
                    </details>
                  ) : null}
                </MessageBarBody>
              </MessageBar>
            ) : null}
            {v.phase === 'failed' && v.failure ? <FailurePanel /> : null}
            {v.phase === 'failed' && !v.failure ? (
              <MessageBar intent="error" layout="multiline" data-testid="publish-failed">
                <MessageBarBody>
                  <MessageBarTitle>A publicação parou</MessageBarTitle>
                  {v.message}
                </MessageBarBody>
              </MessageBar>
            ) : null}
            {v.phase === 'done' ? <Result v={v} onGo={go} /> : null}
          </DialogContent>
          <DialogActions>
            {v.phase === 'confirm' || v.phase === 'sending' ? (
              <>
                {/* no envio, "Continuar em segundo plano" fica À ESQUERDA (no lugar do Cancelar): o 2º clique de um
                    duplo clique em "Publicar agora" cai no MESMO botão, agora "Enviando…" e desabilitado */}
                {v.phase === 'confirm' ? (
                  <Button
                    key="cancel"
                    ref={cancelRef as never}
                    onClick={() => cancelPlan(env.store)}
                    data-testid="deploy-cancel"
                  >
                    Cancelar
                  </Button>
                ) : (
                  <Button key="background" onClick={(e) => (secondClick(e) ? undefined : close())}>
                    Continuar em segundo plano
                  </Button>
                )}
                <Button
                  key="commit"
                  appearance="primary"
                  className={styles.commit}
                  disabled={!canCommit}
                  onClick={() => void confirmPublish(env, confirmName === null ? null : typed.trim())}
                  data-testid="deploy-commit"
                >
                  {v.phase === 'confirm' ? 'Publicar agora' : 'Enviando…'}
                </Button>
              </>
            ) : v.phase === 'setup' ? (
              <Button onClick={close}>Fechar</Button>
            ) : (
              <>
                {v.phase === 'refused' ? (
                  <Button
                    onClick={() => {
                      close();
                      void registries?.commands.run('game.verify', env);
                    }}
                  >
                    Verificar Jogo
                  </Button>
                ) : null}
                {v.phase === 'failed' && v.failure?.code === 'account.missing' ? (
                  <Button onClick={() => openAccounts(env.store)}>Contas de publicação</Button>
                ) : null}
                <Button
                  appearance={v.phase === 'done' || v.phase === 'live' ? 'secondary' : 'primary'}
                  disabled={running}
                  onClick={(e) => (secondClick(e) ? undefined : publishAgain())}
                  data-testid="publish-again"
                >
                  {mainLabel}
                </Button>
                <Button onClick={close}>{running ? 'Continuar em segundo plano' : 'Fechar'}</Button>
              </>
            )}
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}

/** Monta a janela só quando aberta (o modal no store vale enquanto ela existe). */
function PublishOverlay() {
  const open = useEditor((s) => publishView(s).open);
  // W20: no editor como site, a janela é a do Publicar no navegador (baixar o .zip)
  if (!hasServer()) return <WebPublishOverlay />;
  return open ? <PublishDialog /> : null;
}

export const OVERLAYS: readonly OverlayDef[] = [{ id: 'publish.dialog', order: 40, component: PublishOverlay }];
