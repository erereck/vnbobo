/**
 * Janela "Jogar no Celular" (E12; docs/EDITOR.md §9): o QR da prévia na rede local. NÃO é modal — o
 * Erick edita com ela aberta e o celular recarrega sozinho a cada mudança (sem gravar, sem escanear
 * de novo). A prévia na rede só existe enquanto esta janela está aberta (fechar = `stop`; o servidor
 * fecha sozinho se o editor some). Mostra:
 *
 * - o QR do IP do adaptador com a ROTA PADRÃO (Wi-Fi/Ethernet) e, embaixo, os outros endereços;
 * - **"Celular conectado ✓"** (páginas abertas no celular, pelas conexões SSE);
 * - JÁ na abertura (sem esperar), o que o Windows impede: rede como PÚBLICA, firewall bloqueando o Node
 *   (consulta do servidor, `network.ts`; o teste "pela rede" deste PC não passa pelo firewall);
 * - sem conexão em 20 s, o passo a passo (mesma Wi-Fi, rede "Privada", firewall, isolamento de
 *   clientes do roteador);
 * - imagens/sons inseridos e AINDA NÃO GRAVADOS (os bytes estão só no navegador — `PendingAssets`): o celular lê os
 *   arquivos do disco e não os recebe até o Salvar — a janela avisa, com "Salvar agora" (achado do E14: a música
 *   recém-inserida dava 404 no celular, em silêncio).
 * - F7: **"Versão publicada (de <data>)"** com o QR do ENDEREÇO do site no ar (`src/deploy/PublishedVersion.tsx`).
 */
import { Button, makeStyles, tokens } from '@fluentui/react-components';
import { useEffect, useRef, useState } from 'react';
import * as QRCode from 'qrcode';
import { useEditor, useEditorEnv, useUiRegistries } from '../app/env.tsx';
import { pendingAssetsOf } from '../io/pending-assets.ts';
import { devLocation } from '../io/dev-source.ts';
import { phoneNetworkIssues } from './network.ts';
import { authorScriptFiles, scriptModuleRefs } from '../code/client.ts';
import { ensureAuthorScripts } from '../code/live.ts';
import { isProjectTrusted, subscribeTrust } from '../code/trust.ts';
import { phoneClient, phonePush, samePayload } from './phone.ts';
import {
  PHONE_HELP_AFTER_MS,
  PHONE_POLL_MS,
  phoneUrl,
  type PhoneAddress,
  type PhonePush,
  type PhoneStart,
  type PhoneStatus,
} from './phone-protocol.ts';
import { patchPreviewExt, previewExt } from './view.ts';
import { PublishedVersion } from '../deploy/PublishedVersion.tsx';
import { hasServer } from '../app/host.ts';

const useStyles = makeStyles({
  card: {
    position: 'fixed',
    right: '16px',
    bottom: '40px',
    width: '344px',
    maxHeight: 'calc(100vh - 120px)',
    overflowY: 'auto',
    zIndex: 950,
    backgroundColor: tokens.colorNeutralBackground1,
    border: `1px solid ${tokens.colorNeutralStroke1}`,
    borderRadius: tokens.borderRadiusLarge,
    boxShadow: tokens.shadow28,
    padding: '12px 14px',
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
    fontSize: tokens.fontSizeBase300,
  },
  head: { display: 'flex', alignItems: 'center', gap: '6px' },
  title: { flexGrow: 1, fontWeight: tokens.fontWeightSemibold, fontSize: tokens.fontSizeBase400 },
  qr: { alignSelf: 'center', width: '196px', height: '196px', imageRendering: 'pixelated' },
  url: {
    fontFamily: tokens.fontFamilyMonospace,
    fontSize: tokens.fontSizeBase200,
    wordBreak: 'break-all',
    userSelect: 'text',
  },
  ok: { color: tokens.colorPaletteGreenForeground1, fontWeight: tokens.fontWeightSemibold },
  wait: { color: tokens.colorNeutralForeground3 },
  error: { color: tokens.colorPaletteRedForeground1 },
  warn: {
    display: 'flex',
    flexDirection: 'column',
    gap: '6px',
    padding: '8px 10px',
    borderRadius: tokens.borderRadiusMedium,
    backgroundColor: tokens.colorPaletteYellowBackground1,
    color: tokens.colorNeutralForeground1,
    fontSize: tokens.fontSizeBase200,
  },
  hint: { color: tokens.colorNeutralForeground3, fontSize: tokens.fontSizeBase200, margin: 0 },
  list: {
    margin: 0,
    paddingLeft: '18px',
    fontSize: tokens.fontSizeBase200,
    display: 'flex',
    flexDirection: 'column',
    gap: '4px',
  },
});

/** Tempos da janela (constantes do protocolo; os testes encurtam). */
export const PHONE_PANEL_TIMING = { pollMs: PHONE_POLL_MS, helpAfterMs: PHONE_HELP_AFTER_MS, pushDebounceMs: 400 };

type PanelState =
  | { kind: 'starting' }
  | { kind: 'error'; text: string }
  | { kind: 'ready'; start: PhoneStart; url: string; qr: string };

/** W20: "Jogar no Celular" no editor como site (sem servidor na rede local). */
export const PHONE_SITE_TEXT =
  'No navegador não dá para abrir o jogo no celular pela rede. Publique (Jogo › Publicar › Baixar site ou itch.io) e abra o link no celular, ou use o VNbobo para Windows.';

export function PhonePanelOverlay() {
  const open = useEditor((s) => s.doc !== null && previewExt(s.view).phone);
  return open ? <PhonePanel /> : null;
}

function addressUrl(start: PhoneStart, a: PhoneAddress, slide: string | null): string {
  return phoneUrl(a.address, start.port, start.session, slide);
}

/** Quantos assets do projeto ainda só existem no navegador (inseridos e não gravados). */
function usePendingMedia(): number {
  const env = useEditorEnv();
  const assets = useEditor((s) => s.doc?.project.assets ?? null);
  const pending = pendingAssetsOf(env.store);
  const [tick, setTick] = useState(0);
  useEffect(() => pending.subscribe(() => setTick((t) => t + 1)), [pending]);
  void tick;
  return assets ? pending.ids().filter((id) => id in assets).length : 0;
}

export function PhonePanel() {
  const env = useEditorEnv();
  const styles = useStyles();
  const registries = useUiRegistries();
  const unsavedMedia = usePendingMedia();
  const loc = devLocation(env.source);
  const root = loc?.root ?? null;
  const id = loc?.id ?? null;
  const [state, setState] = useState<PanelState>({ kind: 'starting' });
  const [status, setStatus] = useState<PhoneStatus | null>(null);
  const [lost, setLost] = useState(false);
  const [pushError, setPushError] = useState<string | null>(null);
  const [help, setHelp] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [copied, setCopied] = useState(false);
  const slideAtOpen = useRef(env.store.getState().selection.slide);
  // com a prévia F5 aberta por cima, a janela fica INERTE (o Tab da prévia não chega ao "Fechar" daqui)
  const behindPreview = useEditor((s) => s.view.preview !== null);

  useEffect(() => {
    setState({ kind: 'starting' });
    setStatus(null);
    setLost(false);
    setHelp(false);
    // W20: no editor como site não há o servidor que abre o jogo na rede local — a janela explica o que fazer
    if (!hasServer()) {
      setState({ kind: 'error', text: PHONE_SITE_TEXT });
      return;
    }
    if (!root || !id) {
      setState({
        kind: 'error',
        text: 'Jogar no Celular funciona com os projetos da pasta de projetos do VNbobo. Use Arquivo › Salvar como… para colocar este projeto lá.',
      });
      return;
    }
    const client = phoneClient();
    let session: string | null = null;
    let cancelled = false;
    let pushTimer: ReturnType<typeof setTimeout> | null = null;
    let poll: ReturnType<typeof setInterval> | null = null;
    let helpTimer: ReturnType<typeof setTimeout> | null = null;
    let unsub: (() => void) | null = null;
    let unsubTrust: (() => void) | null = null;
    let pushing: Promise<void> = Promise.resolve();
    /** O último envio (o servidor começa sem sobreposição = o gravado). */
    let sent: Pick<PhonePush, 'project' | 'sections' | 'scripts'> | null = { project: null, sections: [] };
    /**
     * F6 (L11): os scripts do autor vão ao celular SÓ com a confiança do navegador (regra 3 do PLANO_F6) — sem ela, o
     * celular joga com o cartão no lugar de cada minigame de script, como a prévia F5.
     */
    const scriptsToSend = (
      doc: NonNullable<ReturnType<typeof env.store.getState>['doc']>,
    ): Record<string, string> | null =>
      scriptModuleRefs(doc).length && isProjectTrusted(env.store) ? authorScriptFiles(doc) : null;

    const push = (): void => {
      const s = env.store.getState();
      const token = session;
      if (!token || !s.doc) return;
      const payload = phonePush(token, s.doc, s.savedDoc, s.selection.slide, scriptsToSend(s.doc));
      // nada mudou para o celular (seção hidratada, desfazer até o gravado já enviado…): não recarrega
      if (samePayload(sent, payload)) return;
      sent = payload;
      // um envio por vez, na ordem (o último sempre chega por último)
      pushing = pushing
        .then(() => client.push(payload))
        .then(
          (st) => {
            if (cancelled) return;
            setStatus(st);
            setPushError(null);
          },
          (e: unknown) => {
            sent = null; // a próxima mudança manda tudo de novo
            if (!cancelled) setPushError(e instanceof Error ? e.message : String(e));
          },
        );
    };

    void (async () => {
      try {
        const start = await client.start(root, id);
        if (cancelled) {
          void client.stop(start.session);
          return;
        }
        session = start.session;
        const primary = start.addresses[0];
        if (!primary) {
          setState({
            kind: 'error',
            text: 'Este computador não está em nenhuma rede. Ligue o Wi-Fi (o mesmo do celular) e abra de novo.',
          });
          return;
        }
        const url = addressUrl(start, primary, slideAtOpen.current);
        const svg = await QRCode.toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
        if (cancelled) return;
        setState({ kind: 'ready', start, url, qr: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}` });
        // os scripts dos módulos que ainda não estão no documento (só com a confiança: nada é lido sem ela)
        const doc0 = env.store.getState().doc;
        if (doc0 && scriptModuleRefs(doc0).length && isProjectTrusted(env.store))
          await ensureAuthorScripts(env.store).catch(() => undefined);
        if (cancelled) return;
        // o que ainda não foi gravado vai para a sobreposição em memória da prévia
        push();
        // a resposta da confiança (dada com a janela aberta) liga/desliga os scripts no celular na hora
        unsubTrust = subscribeTrust(() => {
          const d = env.store.getState().doc;
          if (d && scriptModuleRefs(d).length && isProjectTrusted(env.store))
            void ensureAuthorScripts(env.store)
              .catch(() => undefined)
              .then(() => !cancelled && push());
          else push();
        });
        unsub = env.store.subscribe((s, p) => {
          if (s.doc === p.doc || !s.doc) return;
          if (pushTimer) clearTimeout(pushTimer);
          pushTimer = setTimeout(push, PHONE_PANEL_TIMING.pushDebounceMs);
        });
        poll = setInterval(() => {
          const token = session;
          if (!token) return;
          client.status(token).then(
            (st2) => {
              if (cancelled) return;
              setStatus(st2);
              setLost(false);
            },
            () => {
              if (!cancelled) setLost(true);
            },
          );
        }, PHONE_PANEL_TIMING.pollMs);
        helpTimer = setTimeout(() => {
          if (!cancelled) setHelp(true);
        }, PHONE_PANEL_TIMING.helpAfterMs);
      } catch (e) {
        if (!cancelled) setState({ kind: 'error', text: e instanceof Error ? e.message : String(e) });
      }
    })();

    return () => {
      cancelled = true;
      if (pushTimer) clearTimeout(pushTimer);
      if (poll) clearInterval(poll);
      if (helpTimer) clearTimeout(helpTimer);
      unsub?.();
      unsubTrust?.();
      if (session) void client.stop(session);
    };
  }, [env, root, id]);

  const close = (): void => patchPreviewExt(env.store, { phone: false });
  const connected = (status?.phones ?? 0) > 0;
  const statusText = lost
    ? 'A prévia na rede parou de responder. Feche e abra de novo.'
    : connected
      ? `Celular conectado ✓${status && status.phones > 1 ? ` (${status.phones})` : ''}`
      : status?.ever
        ? 'O celular saiu da prévia.'
        : 'Aguardando o celular…';
  const statusClass = lost ? styles.error : connected ? styles.ok : styles.wait;
  // o que o Windows impede AGORA (some sozinho quando o autor arruma: o servidor consulta de novo)
  const issues = status?.ever ? [] : phoneNetworkIssues(status?.network);

  const copy = async (url: string): Promise<void> => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };

  return (
    <section className={styles.card} aria-label="Jogar no Celular" data-testid="phone-panel" inert={behindPreview}>
      <div className={styles.head}>
        <span className={styles.title}>Jogar no Celular</span>
        <Button size="small" appearance="subtle" onClick={() => setCollapsed((c) => !c)} aria-expanded={!collapsed}>
          {collapsed ? 'Mostrar' : 'Recolher'}
        </Button>
        <Button size="small" appearance="subtle" onClick={close} data-testid="phone-close">
          Fechar
        </Button>
      </div>
      {state.kind === 'ready' ? (
        <span className={statusClass} data-testid="phone-status" data-phones={status?.phones ?? 0} role="status">
          {statusText}
        </span>
      ) : null}
      {state.kind === 'ready' && issues.length ? (
        <div className={styles.warn} role="alert" data-testid="phone-network">
          <strong>O celular não vai conseguir abrir:</strong>
          {issues.map((i) => (
            <span key={i.code} data-code={i.code}>
              {i.text}
            </span>
          ))}
        </div>
      ) : null}
      {collapsed ? null : state.kind === 'starting' ? (
        <span className={styles.wait}>Preparando a prévia na rede…</span>
      ) : state.kind === 'error' ? (
        <span className={styles.error} data-testid="phone-error">
          {state.text}
        </span>
      ) : (
        <>
          <img className={styles.qr} src={state.qr} alt={`QR code: ${state.url}`} data-testid="phone-qr" />
          <p className={styles.hint}>
            Aponte a câmera do celular para o código — o celular precisa estar na MESMA rede Wi-Fi deste computador.
          </p>
          <span className={styles.url} data-testid="phone-url">
            {state.url}
          </span>
          <Button size="small" onClick={() => void copy(state.url)}>
            {copied ? 'Copiado' : 'Copiar endereço'}
          </Button>
          <p className={styles.hint}>
            Pode continuar editando: o celular recarrega sozinho a cada mudança, sem salvar. A prévia na rede fecha
            quando esta janela fecha.
          </p>
          {unsavedMedia > 0 ? (
            <div className={styles.warn} role="status" data-testid="phone-unsaved-media">
              <span>
                {unsavedMedia === 1
                  ? 'Uma imagem ou som novo ainda não foi salvo e não aparece no celular.'
                  : `${unsavedMedia} imagens ou sons novos ainda não foram salvos e não aparecem no celular.`}{' '}
                Salve e o celular recarrega sozinho.
              </span>
              <Button size="small" onClick={() => void registries?.commands.run('file.save', env)}>
                Salvar agora
              </Button>
            </div>
          ) : null}
          {pushError ? <span className={styles.error}>{pushError}</span> : null}
          {help && !status?.ever ? (
            <div data-testid="phone-help">
              <strong>O celular não abriu?</strong>
              <ol className={styles.list}>
                <li>Celular e computador na MESMA rede Wi-Fi (não a rede de visitantes nem os dados móveis).</li>
                <li>
                  No Windows, a rede deste computador como <strong>Privada</strong> (Configurações › Rede e Internet ›
                  Wi-Fi › propriedades da rede).
                </li>
                <li>
                  Firewall: na 1ª vez o Windows pergunta — permita o Node.js em redes <strong>privadas</strong>. Se
                  negou, libere em Segurança do Windows › Firewall › Permitir um aplicativo.
                </li>
                <li>
                  Alguns roteadores isolam os aparelhos ("isolamento de clientes/AP"): desligue no roteador ou use outra
                  rede.
                </li>
                <li>Ainda não? Tente um dos outros endereços abaixo no navegador do celular.</li>
              </ol>
            </div>
          ) : null}
          {state.start.addresses.length > 1 ? (
            <div>
              <span className={styles.hint}>Outros endereços deste computador:</span>
              <ul className={styles.list} data-testid="phone-others">
                {state.start.addresses.slice(1).map((a) => (
                  <li key={a.address}>
                    {a.name}
                    {a.virtual ? ' (virtual)' : ''}:{' '}
                    <span className={styles.url}>{addressUrl(state.start, a, slideAtOpen.current)}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </>
      )}
      {/* F7 (D2): "Versão publicada (de <data>)" — o QR do site no ar */}
      {collapsed ? null : <PublishedVersion />}
    </section>
  );
}
