/**
 * Janela **Trocar por versões melhores…** (A1 — docs/PLANO_F7.md, F7_DESENHO §15):
 *
 * 1. **De onde**: uma PASTA de imagens ou um arquivo do PowerPoint (`.pptx/.pptm`) — os dois SÓ PARA LEITURA.
 * 2. **Procurar**: lê as candidatas e as imagens do projeto e acha os pares (`analyze.ts`), com progresso e Cancelar.
 *    Nada muda no projeto.
 * 3. **Revisar** (a grade): para cada imagem do projeto com par — a atual × a candidata, o tamanho de cada uma, "vetor",
 *    onde é usada (N objetos em M slides, layouts, personagens), o motivo da marcação (só as MAIORES ou vetoriais e
 *    bem parecidas vêm marcadas) e se o site publicado muda; marcar/desmarcar uma a uma ou todas.
 * 4. **Aplicar** = UMA entrada de desfazer (`asset.swapArt`); as versões antigas que ficarem sem uso saem do projeto
 *    (a janela e a mensagem dizem que, ao salvar, os arquivos delas saem da pasta) — a não ser com "Manter as versões
 *    antigas no projeto". Cancelar durante a LEITURA da origem (não só da análise) para tudo. O plano lido ao Aplicar
 *    vale só para o conjunto marcado com que foi feito. Num projeto importado "em migração" a troca não é
 *    gravada sem escolher **Concluir migração e trocar** ou **Trocar numa cópia do projeto…** (`flow.ts`); a pergunta
 *    do Concluir migração / o Salvar como são OUTRA janela: esta se esconde enquanto elas estão abertas e volta depois
 *    (duas janelas modais do Fluent juntas deixavam a de baixo escondida do leitor de tela — achado da V07).
 *
 * Modal enquanto aberta (`openModal`). Alvos de toque ≥ 44 px no celular/tablet.
 *
 * LIGAR (gancho, depois que a F5 fechar — CONTRACT, seção A1): `src/art-swap/art-swap.overlay.tsx` reexporta
 * `ART_SWAP_OVERLAYS` como `OVERLAYS`.
 */
import {
  Badge,
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  makeStyles,
  MessageBar,
  MessageBarBody,
  ProgressBar,
  tokens,
} from '@fluentui/react-components';
import type { AssetId } from '@vnbobo/format';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { OverlayDef } from '../app/extensions.tsx';
import { useEditor, useEditorEnv } from '../app/env.tsx';
import { assetIdOf } from '../io/hash.ts';
import { ioView } from '../io/view.ts';
import { analyzeArtSwap, type AnalyzeProgress, type Proposal, type ProposalRow } from './analyze.ts';
import { planSwaps, type SwapPlan } from './apply.ts';
import { applyArtSwap, type ApplyChoice } from './flow.ts';
import { BROWSER_SERVICES, type ArtSwapServices } from './services.ts';
import { folderCandidates, pptxCandidates, type CandidateOrigin } from './sources.ts';
import { ART_SWAP_MODAL, artSwapGate, artSwapView, closeArtSwap, GATE_TEXT, MIGRATING_TEXT } from './state.ts';

const useStyles = makeStyles({
  surface: { width: '880px', maxWidth: 'calc(100vw - 32px)' },
  content: {
    display: 'flex',
    flexDirection: 'column',
    gap: '10px',
    maxHeight: 'calc(100vh - 220px)',
    overflowY: 'auto',
    '& > *': { flexShrink: 0 },
  },
  hint: { fontSize: tokens.fontSizeBase200, color: tokens.colorNeutralForeground3 },
  row: {
    display: 'grid',
    gridTemplateColumns: 'auto 72px 72px 1fr',
    alignItems: 'center',
    gap: '10px',
    padding: '6px 4px',
    borderBottom: `1px solid ${tokens.colorNeutralStroke2}`,
  },
  thumb: {
    width: '72px',
    height: '72px',
    objectFit: 'contain',
    backgroundColor: tokens.colorNeutralBackground3,
    borderRadius: tokens.borderRadiusSmall,
  },
  text: { display: 'flex', flexDirection: 'column', gap: '2px', fontSize: tokens.fontSizeBase200, minWidth: 0 },
  strong: { fontWeight: tokens.fontWeightSemibold },
  bar: { display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' },
  coarse: { '@media (pointer: coarse)': { minHeight: '44px', minWidth: '44px' } },
});

// ---------------------------------------------------------------------------
// Textos (pt-BR, sem jargão)
// ---------------------------------------------------------------------------

const plural = (n: number, one: string, many: string): string => `${n.toLocaleString('pt-BR')} ${n === 1 ? one : many}`;

/**
 * Por que a linha veio (des)marcada. Marcada sempre quer dizer que a imagem do jogo fica MAIOR que a atual
 * (`match.ts`) — então "a arte maior fica guardada no projeto" é verdade quando o site publicado não muda.
 */
export function reasonText(row: Pick<ProposalRow, 'reason' | 'marked' | 'visibleGain'>): string {
  const gain = row.visibleGain
    ? ' O jogo publicado fica mais nítido.'
    : row.marked
      ? ' A atual já cobre o tamanho em que aparece: o jogo publicado não muda (a arte maior fica guardada no projeto).'
      : '';
  switch (row.reason) {
    case 'bigger':
      return `Maior que a atual.${gain}`;
    case 'vector':
      return `Tem a versão vetorial e a imagem do jogo fica maior que a atual.${gain}`;
    case 'vectorSame':
      return 'Tem a versão vetorial, mas a imagem do jogo ficaria do mesmo tamanho da atual — não marcada.';
    case 'smaller':
      return 'Menor que a atual — não marcada.';
    case 'same':
      return 'Do mesmo tamanho (outra compressão) — não marcada.';
    case 'far':
      return 'Parecida, mas confira antes de marcar: pode ser outra versão do desenho.';
    case 'ambiguous':
      return 'Há mais de uma imagem parecida na origem (outra expressão ou versão?): confira se esta é a certa antes de marcar.';
    case 'chain':
      return 'Esta versão já é uma imagem do projeto, e ela mesma também é trocada nesta lista — marque só uma das duas trocas.';
  }
}

/** Onde a imagem aparece ("3 objetos em 2 slides · 1 personagem"). */
export function whereText(row: Pick<ProposalRow, 'use'>): string {
  const u = row.use;
  const parts: string[] = [];
  if (u.objects)
    parts.push(`${plural(u.objects, 'objeto', 'objetos')} em ${plural(u.slides.length, 'slide', 'slides')}`);
  if (u.layouts) parts.push(plural(u.layouts, 'layout', 'layouts'));
  if (u.characters) parts.push(plural(u.characters, 'personagem', 'personagens'));
  if (u.actions) parts.push(plural(u.actions, 'ação "Trocar imagem"', 'ações "Trocar imagem"'));
  if (u.cover) parts.push('capa');
  return parts.join(' · ') || 'sem uso visível';
}

const sizeText = (s: { w?: number | undefined; h?: number | undefined }): string => `${s.w ?? '?'} × ${s.h ?? '?'}`;

// ---------------------------------------------------------------------------
// Janela
// ---------------------------------------------------------------------------

type Phase =
  | { readonly kind: 'choose' }
  | { readonly kind: 'reading'; readonly label: string }
  | { readonly kind: 'analyzing'; readonly progress: AnalyzeProgress | null }
  | { readonly kind: 'review' }
  | { readonly kind: 'choice' }
  | { readonly kind: 'asking' }
  | { readonly kind: 'applying' }
  | { readonly kind: 'done'; readonly count: number; readonly dropped: number };

interface Found {
  readonly origin: CandidateOrigin;
  readonly proposal: Proposal;
}

/** Miniatura da candidata (URL `blob:` dos bytes lidos da origem; liberada ao sair). */
function CandidateThumb({ row, className }: { row: ProposalRow; className: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    let made: string | null = null;
    const part = row.candidateInfo.source.raster ?? row.candidateInfo.source.svg;
    if (!part || typeof URL === 'undefined' || !('createObjectURL' in URL)) return;
    const type = part === row.candidateInfo.source.svg ? 'image/svg+xml' : '';
    void part
      .read()
      .then((b) => {
        if (!live) return;
        made = URL.createObjectURL(new Blob([b as Uint8Array<ArrayBuffer>], type ? { type } : {}));
        setUrl(made);
      })
      .catch(() => undefined);
    return () => {
      live = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [row]);
  return url ? <img className={className} src={url} alt="Candidata" /> : <div className={className} />;
}

export function ArtSwapDialog({ services = BROWSER_SERVICES }: { services?: ArtSwapServices }) {
  const env = useEditorEnv();
  const styles = useStyles();
  const doc = useEditor((s) => s.doc);
  const io = useEditor((s) => ioView(s));
  const gate = artSwapGate(doc, io);
  const [phase, setPhase] = useState<Phase>({ kind: 'choose' });
  const [found, setFound] = useState<Found | null>(null);
  const [chosen, setChosen] = useState<ReadonlySet<AssetId>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [keepOld, setKeepOld] = useState(false);
  const zipReady = services.zipAvailable;
  const abort = useRef<AbortController | null>(null);
  // o plano (bytes lidos) vale só para o conjunto ESCOLHIDO com que foi feito: outra escolha = outro plano
  const plan = useRef<{ key: string; plan: SwapPlan } | null>(null);

  useEffect(() => env.store.getState().openModal(ART_SWAP_MODAL), [env]);
  // ao fechar: cancela o que estiver rodando e solta o arquivo aberto
  useEffect(
    () => () => {
      abort.current?.abort();
    },
    [],
  );
  useEffect(() => () => void found?.origin.close().catch(() => undefined), [found]);

  const close = (): void => closeArtSwap(env.store);

  /**
   * Um controlador de cancelamento por leitura, criado JÁ ao escolher a origem (o Cancelar durante "Lendo a pasta…" /
   * "Abrindo…" para a leitura — não só a análise); quem foi cancelado não mexe mais na janela.
   */
  const startReading = (): AbortController => {
    abort.current?.abort();
    const ctl = new AbortController();
    abort.current = ctl;
    return ctl;
  };

  const analyze = async (origin: CandidateOrigin, ctl: AbortController): Promise<void> => {
    const live = doc;
    if (!live || ctl.signal.aborted) {
      void origin.close().catch(() => undefined);
      return;
    }
    setPhase({ kind: 'analyzing', progress: null });
    try {
      const proposal = await analyzeArtSwap({
        doc: live,
        origin,
        readAsset: (id, entry) => services.readAsset(env, id, entry),
        decode: services.decode,
        assetIdOf,
        signal: ctl.signal,
        onProgress: (p) => {
          if (!ctl.signal.aborted) setPhase({ kind: 'analyzing', progress: p });
        },
      });
      if (ctl.signal.aborted) {
        void origin.close().catch(() => undefined);
        return;
      }
      setFound({ origin, proposal });
      setChosen(new Set(proposal.rows.filter((r) => r.marked).map((r) => r.current)));
      plan.current = null;
      setPhase({ kind: 'review' });
    } catch (e) {
      void origin.close().catch(() => undefined);
      if (ctl.signal.aborted) return; // o Cancelar já voltou ao início
      setError((e as Error).message);
      setPhase({ kind: 'choose' });
    }
  };

  const fromFolder = async (): Promise<void> => {
    setError(null);
    const ctl = startReading();
    setPhase({ kind: 'reading', label: 'Lendo a pasta…' });
    try {
      const picked = await services.pickFolder(ctl.signal);
      if (ctl.signal.aborted) return;
      if (!picked) return setPhase({ kind: 'choose' });
      await analyze(folderCandidates(picked.name, picked.files, picked.truncated), ctl);
    } catch (e) {
      if (ctl.signal.aborted) return;
      setError((e as Error).message);
      setPhase({ kind: 'choose' });
    }
  };

  const fromPresentation = async (): Promise<void> => {
    setError(null);
    // o seletor PRIMEIRO (dentro do gesto do clique); o leitor de ZIP é carregado depois (pedaço à parte do bundle)
    const file = await services.pickPresentation();
    if (!file) return;
    const ctl = startReading();
    setPhase({ kind: 'reading', label: `Abrindo ${file.name}…` });
    try {
      const open = await services.openZip();
      if (ctl.signal.aborted) return;
      if (!open) {
        setError('Este navegador não consegue ler o arquivo do PowerPoint: use uma pasta de imagens.');
        return setPhase({ kind: 'choose' });
      }
      const zip = await open(file);
      if (ctl.signal.aborted) {
        void zip.close().catch(() => undefined);
        return;
      }
      let origin: CandidateOrigin;
      try {
        origin = await pptxCandidates(file.name, zip, ctl.signal);
      } catch (e) {
        void zip.close().catch(() => undefined);
        throw e;
      }
      await analyze(origin, ctl);
    } catch (e) {
      if (ctl.signal.aborted) return;
      setError(`Não foi possível ler "${file.name}" como arquivo do PowerPoint (${(e as Error).message}).`);
      setPhase({ kind: 'choose' });
    }
  };

  const apply = async (choice?: ApplyChoice): Promise<void> => {
    if (!found) return;
    setError(null);
    setPhase(choice ? { kind: 'asking' } : { kind: 'applying' });
    try {
      const key = [...chosen].sort().join(',');
      if (plan.current?.key !== key) {
        const made = await planSwaps(found.proposal.rows, chosen, {
          assetIdOf,
          ...(services.rasterize ? { rasterize: services.rasterize } : {}),
          originName: found.origin.name,
          originKind: found.origin.kind,
        });
        plan.current = { key, plan: made };
      }
      const current = plan.current.plan;
      const r = await applyArtSwap(env, current, choice, services.applyDeps, { keepOld });
      if (r.status === 'needsChoice') return setPhase({ kind: 'choice' });
      if (r.status === 'applied') {
        return setPhase({ kind: 'done', count: current.args.swaps.length, dropped: r.dropped ?? 0 });
      }
      if (r.status === 'refused' && r.message) setError(r.message);
      setPhase({ kind: 'review' });
    } catch (e) {
      setError((e as Error).message);
      setPhase({ kind: 'review' });
    }
  };

  const rows = useMemo(() => {
    const all = found?.proposal.rows ?? [];
    // marcadas primeiro, depois as que pedem conferência; dentro, a ordem das imagens no projeto
    return [...all].sort((a, b) => Number(b.marked) - Number(a.marked));
  }, [found]);

  let body: ReactNode;
  let actions: ReactNode = (
    <Button className={styles.coarse} onClick={close}>
      Fechar
    </Button>
  );
  if (gate === 'noDoc' || gate === 'readOnly' || gate === 'loading') {
    body = <span data-art-swap-state={gate}>{GATE_TEXT[gate]}</span>;
  } else if (phase.kind === 'choose') {
    body = (
      <>
        <span>
          Escolha de onde vêm as versões melhores. Nada muda no projeto antes de você conferir os pares e clicar em
          Aplicar; a pasta e o arquivo do PowerPoint só são LIDOS.
        </span>
        {gate === 'migrating' ? (
          <MessageBar intent="info">
            <MessageBarBody>{MIGRATING_TEXT}</MessageBarBody>
          </MessageBar>
        ) : null}
        {error ? (
          <MessageBar intent="error">
            <MessageBarBody>{error}</MessageBarBody>
          </MessageBar>
        ) : null}
      </>
    );
    actions = (
      <>
        <Button
          appearance="primary"
          className={styles.coarse}
          data-testid="art-swap-folder"
          onClick={() => void fromFolder()}
        >
          Pasta de imagens…
        </Button>
        <Button
          className={styles.coarse}
          data-testid="art-swap-pptx"
          disabled={!zipReady}
          title={zipReady ? undefined : 'Indisponível neste navegador'}
          onClick={() => void fromPresentation()}
        >
          Arquivo do PowerPoint…
        </Button>
        <Button className={styles.coarse} onClick={close}>
          Cancelar
        </Button>
      </>
    );
  } else if (phase.kind === 'reading' || phase.kind === 'analyzing') {
    const p = phase.kind === 'analyzing' ? phase.progress : null;
    const label =
      phase.kind === 'reading'
        ? phase.label
        : p?.phase === 'project'
          ? `Comparando com as imagens do projeto (${p.done} de ${p.total})…`
          : p
            ? `Lendo as candidatas (${p.done} de ${p.total})…`
            : 'Procurando…';
    body = (
      <div data-art-swap-state="analyzing" role="status" aria-live="polite">
        <span>{label}</span>
        {/* sem total ainda: a barra "indeterminada" (sem `value`) */}
        {p && p.total ? (
          <ProgressBar value={p.done / p.total} max={1} thickness="medium" />
        ) : (
          <ProgressBar thickness="medium" />
        )}
      </div>
    );
    actions = (
      <Button
        className={styles.coarse}
        onClick={() => {
          abort.current?.abort();
          setPhase({ kind: 'choose' });
        }}
      >
        Cancelar
      </Button>
    );
  } else if (
    found &&
    (phase.kind === 'review' || phase.kind === 'choice' || phase.kind === 'applying' || phase.kind === 'asking')
  ) {
    const st = found.proposal.stats;
    body = (
      <>
        <span data-art-swap-state={phase.kind}>
          {`${plural(st.candidates, 'imagem lida', 'imagens lidas')} de "${found.origin.name}"` +
            (st.identical ? ` (${plural(st.identical, 'já está', 'já estão')} no projeto)` : '') +
            ` — ${plural(rows.length, 'par encontrado', 'pares encontrados')}, ${plural(st.marked, 'marcado', 'marcados')}.`}
        </span>
        {phase.kind === 'choice' ? (
          <MessageBar intent="warning">
            <MessageBarBody>{MIGRATING_TEXT}</MessageBarBody>
          </MessageBar>
        ) : null}
        {error ? (
          <MessageBar intent="error">
            <MessageBarBody>{error}</MessageBarBody>
          </MessageBar>
        ) : null}
        {rows.length ? (
          <>
            <div className={styles.bar}>
              <Button
                className={styles.coarse}
                size="small"
                onClick={() => {
                  plan.current = null;
                  setChosen(new Set(rows.map((r) => r.current)));
                }}
              >
                Marcar todas
              </Button>
              <Button
                className={styles.coarse}
                size="small"
                onClick={() => {
                  plan.current = null;
                  setChosen(new Set());
                }}
              >
                Desmarcar todas
              </Button>
            </div>
            <Checkbox
              className={styles.coarse}
              data-testid="art-swap-keep-old"
              checked={keepOld}
              onChange={(_, d) => setKeepOld(!!d.checked)}
              label="Manter as versões antigas no projeto (senão, as que ficarem sem uso saem do projeto e, ao salvar, da pasta dele)"
            />
          </>
        ) : (
          <span className={styles.hint}>
            Nenhuma imagem desta origem é a mesma arte de uma imagem do projeto (mesma proporção e o mesmo desenho).
          </span>
        )}
        <div role="list" aria-label="Pares encontrados">
          {rows.map((r) => {
            const on = chosen.has(r.current);
            const name = r.entry.originalName || r.current;
            const cand = r.candidate.split('/').pop() ?? r.candidate;
            return (
              <div key={r.current} role="listitem" className={styles.row} data-art-swap-row={r.current}>
                <Checkbox
                  className={styles.coarse}
                  checked={on}
                  aria-label={`Trocar ${name} por ${cand}`}
                  onChange={(_, d) => {
                    const next = new Set(chosen);
                    if (d.checked) next.add(r.current);
                    else next.delete(r.current);
                    plan.current = null;
                    setChosen(next);
                  }}
                />
                {env.assets ? (
                  <img className={styles.thumb} src={env.assets.imageUrl({ asset: r.current })} alt="Atual" />
                ) : (
                  <div className={styles.thumb} />
                )}
                <CandidateThumb row={r} className={styles.thumb} />
                <div className={styles.text}>
                  <span className={styles.strong}>
                    {`${name} → ${cand} `}
                    {r.candidateInfo.vector ? <Badge appearance="tint">vetor</Badge> : null}
                  </span>
                  <span>{`${sizeText(r.entry)} → ${sizeText(r.candidateInfo.size)} px · ${whereText(r)}`}</span>
                  <span className={styles.hint}>{reasonText(r)}</span>
                </div>
              </div>
            );
          })}
        </div>
      </>
    );
    const busy = phase.kind === 'applying' || phase.kind === 'asking';
    actions =
      phase.kind === 'choice' ? (
        <>
          <Button
            appearance="primary"
            className={styles.coarse}
            data-testid="art-swap-conclude"
            onClick={() => void apply('conclude')}
          >
            Concluir migração e trocar
          </Button>
          <Button className={styles.coarse} data-testid="art-swap-copy" onClick={() => void apply('copy')}>
            Trocar numa cópia do projeto…
          </Button>
          <Button className={styles.coarse} onClick={() => setPhase({ kind: 'review' })}>
            Voltar
          </Button>
        </>
      ) : (
        <>
          <Button
            appearance="primary"
            className={styles.coarse}
            data-testid="art-swap-apply"
            disabled={busy || chosen.size === 0}
            onClick={() => void apply()}
          >
            {`Aplicar (${chosen.size})`}
          </Button>
          <Button className={styles.coarse} disabled={busy} onClick={close}>
            Cancelar
          </Button>
        </>
      );
  } else if (phase.kind === 'done') {
    body = (
      <span data-art-swap-state="done" role="status">
        {`${plural(phase.count, 'imagem trocada', 'imagens trocadas')} pela versão melhor em todo o projeto.` +
          (phase.dropped
            ? ` ${phase.dropped === 1 ? 'A versão antiga ficou sem uso e saiu' : `${phase.dropped.toLocaleString('pt-BR')} versões antigas ficaram sem uso e saíram`} do projeto: ao salvar, ${phase.dropped === 1 ? 'o arquivo dela sai' : 'os arquivos delas saem'} da pasta do projeto.`
            : '') +
          ' Salve para guardar; Ctrl+Z desfaz.'}
      </span>
    );
  }

  return (
    <Dialog
      open={phase.kind !== 'asking'}
      modalType="modal"
      onOpenChange={(_, d) => {
        if (!d.open && phase.kind !== 'applying') close();
      }}
    >
      <DialogSurface className={styles.surface} aria-describedby={undefined}>
        <DialogBody>
          <DialogTitle>Trocar por versões melhores</DialogTitle>
          <DialogContent className={styles.content}>{body}</DialogContent>
          <DialogActions>{actions}</DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}

function ArtSwapOverlay() {
  const view = useEditor((s) => artSwapView(s.view));
  return view ? <ArtSwapDialog /> : null;
}

export const ART_SWAP_OVERLAYS: readonly OverlayDef[] = [{ id: ART_SWAP_MODAL, order: 44, component: ArtSwapOverlay }];
