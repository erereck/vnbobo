/**
 * Barra de status (como a do PowerPoint — docs/EDITOR.md §3.1): "Slide N de M" (no capítulo,
 * contando ocultos), capítulo, carga das seções, alterações não salvas, **avisos** (clicável →
 * Verificar Jogo, E13), Anotações, **▶ Apresentação de Slides** (E12), zoom com Ajustar à janela.
 * Mensagens (avisos de comandos, erros de carga) aparecem por cima, a mais nova — com o botão da
 * AÇÃO quando a mensagem traz uma (`EditorMessage.action`: "Fixar destino antigo" do aviso de links
 * relativos; `runMessageAction` despacha e fecha).
 *
 * UMA dica de teclado (E03, medido no Edge): numa ABA comum do navegador Ctrl+N e Ctrl+T não chegam
 * à página (abrem janela/aba) — no perfil português são Negrito e Selecionar Tudo. Fora da janela
 * de aplicativo (`--app`, lançador) e fora de telas só de toque a barra diz isso uma vez
 * (dispensável; encolhe com reticências numa janela estreita).
 *
 * Cada pedaço lê só o campo que usa (seletores estáveis): a barra não re-renderiza a cada mudança
 * de visão (zoom efetivo, foco…).
 *
 * F5: pedaços de outras tarefas (`src/**\/*.status.tsx` → `STATUS_ITEMS`, `app/extensions.tsx`) — o
 * seletor de alcance da V02 fica SEMPRE à vista aqui (PLANO_F5 regra 7).
 */
import {
  Button,
  makeStyles,
  MessageBar,
  MessageBarActions,
  MessageBarBody,
  Slider,
  tokens,
  Tooltip,
} from '@fluentui/react-components';
import { useEffect, useState } from 'react';
import { useEditor, useEditorEnv, useUiRegistries } from '../app/env.tsx';
import { statusItemDefs, type StatusItemDef } from '../app/extensions.tsx';
import { dismiss, isDismissed } from '../app/preferences.ts';
import { OFFICE_COLORS } from '../app/theme.ts';
import { ZOOM_STEPS } from '../commands-ui/builtin.ts';
import { KeyboardIcon, PlayCurrentIcon, WarningIcon } from '../commands-ui/icons.ts';
import { pendingNote } from '../commands-ui/registry.ts';
import { isAppWindow } from '../commands-ui/shortcuts.ts';
import { placeOf } from '../doc/model.ts';
import { warningsOf } from './warnings.ts';

/** Comando do ▶ da barra (o PowerPoint começa a apresentação do slide ATUAL por ele). */
export const STATUS_PLAY_COMMAND = 'show.fromCurrent';
/** Comando do clique nos avisos. */
export const STATUS_WARNINGS_COMMAND = 'game.verify';
/** ID da dica de teclado dispensável. */
export const BROWSER_KEYS_HINT = 'browser-keys';

/** Quanto tempo uma mensagem de INFORMAÇÃO sem botão fica à vista (V08; avisos e erros ficam até fechar). */
export const INFO_MESSAGE_MS = 10_000;

/** Mensagens de informação que já saíram da tela (a mensagem é imutável no store: a identidade basta). */
const FADED = new WeakSet<object>();

const useStyles = makeStyles({
  bar: {
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
    height: '26px',
    padding: '0 8px',
    backgroundColor: OFFICE_COLORS.statusBar,
    borderTop: `1px solid ${OFFICE_COLORS.ribbonBorder}`,
    fontSize: tokens.fontSizeBase200,
    color: tokens.colorNeutralForeground2,
    whiteSpace: 'nowrap',
  },
  grow: { flexGrow: 1 },
  zoom: { width: '120px', minWidth: '120px' },
  // a mensagem flutua sobre a área de baixo (aba Fala): só o ✕ e o botão da ação recebem o ponteiro — o resto deixa
  // o clique passar para o que está embaixo (V08: "Mudou também 1 slide vinculado…" ficava sobre o Mais ▾, a Nova
  // Fala e o seletor de alcance da aba Fala, e engolia o clique até alguém fechar a mensagem)
  messages: {
    position: 'absolute',
    right: '12px',
    bottom: '34px',
    maxWidth: '520px',
    zIndex: 10,
    pointerEvents: 'none',
  },
  messageButton: { pointerEvents: 'auto' },
  item: { minWidth: 'auto', height: '22px', padding: '0 6px', fontWeight: tokens.fontWeightRegular },
  // a dica ENCOLHE (reticências) antes de empurrar Anotações/zoom para fora da barra
  hint: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '2px',
    minWidth: 0,
    // encolhe PRIMEIRO (peso alto): com peso 1 ela dividia a falta com o "Aplicar a: …" e o "Anotações", que
    // saíam cortados numa janela estreita (860 px, 27/10)
    flexShrink: 100,
    color: tokens.colorNeutralForeground3,
  },
  // sem quebrar linha: numa janela estreita a dica encolhe com "…" (antes ela quebrava e quem cortava era o
  // "Aplicar a: …" ao lado)
  hintText: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 },
});

/**
 * Tela SÓ de toque (celular/tablet sem teclado nem mouse): a dica de teclado não faz sentido ali e
 * só tomava a largura da barra (medido no Edge a 800 × 360: "Anotações" saía cortado).
 */
export function isTouchOnly(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(hover: none) and (pointer: coarse)').matches;
}

function Position() {
  const project = useEditor((s) => s.doc?.project ?? null);
  const slideId = useEditor((s) => s.selection.slide);
  const place = project && slideId ? placeOf(project, slideId) : null;
  const chapter = place ? project?.chapters[place.ci] : undefined;
  const total = chapter ? chapter.sections.reduce((n, s) => n + s.slides.length, 0) : 0;
  return (
    <>
      <span data-testid="slide-position">
        {place && chapter ? `Slide ${place.number} de ${total}` : 'Nenhum slide'}
      </span>
      {chapter ? <span>{chapter.title}</span> : null}
    </>
  );
}

/** Roda um comando pelo ID; planejado → "em breve" na barra. */
function useRunById(): (id: string) => void {
  const env = useEditorEnv();
  const registries = useUiRegistries();
  return (id) => {
    const cmd = registries?.commands.get(id);
    if (!cmd) return;
    if (cmd.pending) env.store.getState().notify('info', `${cmd.label}: ${pendingNote(cmd)}.`);
    else registries?.commands.run(id, env);
  };
}

function Warnings() {
  const styles = useStyles();
  const summary = useEditor((s) => warningsOf(s.view));
  const run = useRunById();
  if (!summary || summary.count <= 0) return null;
  const n = summary.count;
  return (
    <Tooltip
      content="Verificar Jogo: lista os avisos (links quebrados, slides inalcançáveis…)"
      relationship="description"
    >
      <Button
        className={styles.item}
        size="small"
        appearance="subtle"
        icon={<WarningIcon />}
        data-testid="status-warnings"
        onClick={() => run(STATUS_WARNINGS_COMMAND)}
      >
        {n === 1 ? '1 aviso' : `${n.toLocaleString('pt-BR')} avisos`}
      </Button>
    </Tooltip>
  );
}

function BrowserKeysHint() {
  const styles = useStyles();
  const profile = useEditor((s) => s.view.keyboardProfile);
  const [hidden, setHidden] = useState(() => isDismissed(BROWSER_KEYS_HINT) || isAppWindow() || isTouchOnly());
  if (hidden || profile !== 'pt') return null;
  return (
    <span className={styles.hint} data-testid="browser-keys-hint">
      <Tooltip
        content="Numa aba do navegador, Ctrl+N abre outra janela e Ctrl+T outra aba — o editor não recebe essas teclas. Use os botões N (Negrito) e Selecionar Tudo (ou Ctrl+A), ou abra o editor pelo VNbobo (janela própria, onde todas as teclas funcionam)."
        relationship="description"
      >
        <span className={styles.hintText}>
          <KeyboardIcon /> Ctrl+N e Ctrl+T são do navegador nesta aba
        </span>
      </Tooltip>
      <Button
        className={styles.item}
        size="small"
        appearance="transparent"
        aria-label="Dispensar a dica de teclado"
        onClick={() => {
          dismiss(BROWSER_KEYS_HINT);
          setHidden(true);
        }}
      >
        ✕
      </Button>
    </span>
  );
}

/** Pedaços das tarefas (F5), recolhidos uma vez. */
const STATUS_ITEM_DEFS: readonly StatusItemDef[] = statusItemDefs();

/** Os pedaços de um lado (cada um numa caixa que não deixa a barra quebrar linha). */
function Contributed({ items, side }: { items: readonly StatusItemDef[]; side: StatusItemDef['side'] }) {
  return (
    <>
      {items
        .filter((i) => i.side === side)
        .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))
        .map((i) => (
          <span
            key={i.id}
            data-status-item={i.id}
            style={{ display: 'inline-flex', alignItems: 'center', minWidth: 0 }}
          >
            <i.component />
          </span>
        ))}
    </>
  );
}

export function StatusBar({
  items = STATUS_ITEM_DEFS,
}: {
  /** Pedaços contribuídos (testes); padrão: os recolhidos (`src/**\/*.status.tsx`). */
  items?: readonly StatusItemDef[];
} = {}) {
  const env = useEditorEnv();
  const styles = useStyles();
  const loading = useEditor((s) => s.loading);
  const dirty = useEditor((s) => s.isDirty());
  const notesVisible = useEditor((s) => s.view.notesVisible);
  const zoom = useEditor((s) => s.view.zoom);
  const effectiveZoom = useEditor((s) => s.view.effectiveZoom);
  const messages = useEditor((s) => s.messages);
  const run = useRunById();
  const registries = useUiRegistries();
  const play = registries?.commands.get(STATUS_PLAY_COMMAND);
  const zoomPct = Math.round(effectiveZoom * 100);
  const latest = messages[messages.length - 1];
  // a de INFORMAÇÃO sem botão (o alcance da F5, "Salvo"…) sai da tela depois de INFO_MESSAGE_MS (continua no store; a
  // próxima mensagem substitui) — avisos, erros e as que têm botão ficam até fechar
  // W17 (AMIGO-04): quem já saiu da tela continua fora ao REMONTAR a barra (abrir outro projeto, voltar da tela
  // inicial) — antes o estado local recomeçava e a última mensagem voltava por mais 10 s
  // W17 (verificador, AMIGO-04): a INFORMAÇÃO solta de OUTRO documento (época) não aparece — "Migração concluída" dada
  // com o Backstage aberto (sem esta barra) e logo Abrir › outro projeto ficava ~10 s por cima do outro
  const epoch = useEditor((s) => s.epoch);
  const foreign = !!latest && latest.level === 'info' && latest.epoch !== undefined && latest.epoch !== epoch;
  const [, setFaded] = useState<object | null>(null);
  useEffect(() => {
    if (!latest || latest.level !== 'info' || latest.action || FADED.has(latest) || foreign) return;
    const t = setTimeout(() => {
      FADED.add(latest);
      setFaded(latest);
    }, INFO_MESSAGE_MS);
    return () => clearTimeout(t);
  }, [latest, foreign]);
  const last = latest && !FADED.has(latest) && !foreign ? latest : undefined;
  const st = () => env.store.getState();
  const zoomIndex = ZOOM_STEPS.reduce(
    (best, z, i) => (Math.abs(z - effectiveZoom) < Math.abs((ZOOM_STEPS[best] ?? 1) - effectiveZoom) ? i : best),
    0,
  );
  return (
    <>
      {last ? (
        <div className={styles.messages}>
          <MessageBar intent={last.level === 'error' ? 'error' : last.level === 'warning' ? 'warning' : 'info'}>
            <MessageBarBody>{last.text}</MessageBarBody>
            <MessageBarActions
              containerAction={
                <Button
                  appearance="transparent"
                  size="small"
                  aria-label="Fechar mensagem"
                  className={styles.messageButton}
                  onClick={() => st().dismiss(last.id)}
                >
                  ✕
                </Button>
              }
            >
              {/* o botão da mensagem ("Fixar destino antigo"): um comando do documento, desfazível */}
              {last.action ? (
                <Button
                  size="small"
                  className={styles.messageButton}
                  data-testid="message-action"
                  onClick={() => st().runMessageAction(last.id)}
                >
                  {last.action.label}
                </Button>
              ) : null}
            </MessageBarActions>
          </MessageBar>
        </div>
      ) : null}
      <footer className={styles.bar} data-testid="status-bar">
        <Position />
        {loading ? <span>{`Carregando seções: ${loading.done} de ${loading.total}`}</span> : null}
        {dirty ? <span>Alterações não salvas</span> : null}
        <Warnings />
        {items.length ? <Contributed items={items} side="start" /> : null}
        <BrowserKeysHint />
        <span className={styles.grow} />
        {items.length ? <Contributed items={items} side="end" /> : null}
        <Button
          className={styles.item}
          size="small"
          appearance="subtle"
          onClick={() => st().setView({ notesVisible: !notesVisible })}
        >
          Anotações
        </Button>
        {play ? (
          <Tooltip
            content={`Apresentação de Slides: joga a partir do slide atual (Shift+F5)${play.pending ? ` — ${pendingNote(play)}` : ''}`}
            relationship="description"
          >
            <Button
              className={styles.item}
              size="small"
              appearance="subtle"
              icon={<PlayCurrentIcon />}
              aria-label="Apresentação de Slides"
              data-testid="status-play"
              onClick={() => run(STATUS_PLAY_COMMAND)}
            />
          </Tooltip>
        ) : null}
        <Slider
          className={styles.zoom}
          size="small"
          min={0}
          max={ZOOM_STEPS.length - 1}
          step={1}
          value={zoomIndex}
          aria-label="Zoom"
          onChange={(_, d) => st().setView({ zoom: ZOOM_STEPS[d.value] ?? 1 })}
        />
        <span data-testid="zoom-value">{zoomPct}%</span>
        <Button
          size="small"
          appearance={zoom === 'fit' ? 'primary' : 'subtle'}
          onClick={() => st().setView({ zoom: 'fit' })}
          title="Ajustar o slide à janela atual"
        >
          Ajustar
        </Button>
      </footer>
    </>
  );
}
