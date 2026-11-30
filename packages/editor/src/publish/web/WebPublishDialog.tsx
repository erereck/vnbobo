/**
 * W20 — a janela **Publicar** do editor como SITE: o site do jogo é gerado aqui no navegador e baixado como .zip
 * ("Baixar site (.zip)" para GitHub Pages/Cloudflare/Netlify; "Baixar para o itch.io (.zip)"). As contas de
 * publicação ficam só no VNbobo para Windows (a frase explica). Modal enquanto aberta (`openModal`).
 */
import {
  Button,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  makeStyles,
  MessageBar,
  MessageBarBody,
  MessageBarTitle,
  Spinner,
  tokens,
} from '@fluentui/react-components';
import { useEffect, useState } from 'react';
import { useEditor, useEditorEnv } from '../../app/env.tsx';
import { closeWebPublish, formatMB, publishInBrowser, webPublishView, type WebPackageKind } from './flow.ts';

const useStyles = makeStyles({
  surface: { width: '680px', maxWidth: 'calc(100vw - 32px)' },
  content: {
    display: 'flex',
    flexDirection: 'column',
    gap: '12px',
    maxHeight: 'calc(100vh - 220px)',
    overflowY: 'auto',
  },
  row: { display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' },
  big: { minHeight: '44px' },
  muted: { color: tokens.colorNeutralForeground3, fontSize: tokens.fontSizeBase200 },
  list: { margin: '2px 0 0', paddingLeft: '20px', fontSize: tokens.fontSizeBase200 },
});

function useElapsed(from: number | null, running: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [running]);
  return from ? Math.max(0, (now - from) / 1000) : 0;
}

function WebPublishDialog() {
  const env = useEditorEnv();
  const styles = useStyles();
  const v = useEditor((s) => webPublishView(s));
  const running = v.phase === 'working';
  const elapsed = useElapsed(v.startedAt, running);
  useEffect(() => env.store.getState().openModal('publish.web'), [env]);
  const go = (kind: WebPackageKind): void => void publishInBrowser(env, kind);
  return (
    <Dialog
      open
      modalType="modal"
      onOpenChange={(_, d) => {
        if (!d.open && !running) closeWebPublish(env.store);
      }}
    >
      <DialogSurface
        className={styles.surface}
        aria-label="Publicar"
        data-testid="web-publish-dialog"
        data-phase={v.phase}
      >
        <DialogBody>
          <DialogTitle>Publicar</DialogTitle>
          <DialogContent className={styles.content}>
            <div>
              O VNbobo gera o site do jogo aqui no navegador e baixa um arquivo .zip. Depois é só enviar o .zip (ou a
              pasta descompactada) para um site de hospedagem grátis — o arquivo PUBLICAR.md dentro dele explica.
            </div>
            <div className={styles.row}>
              <Button
                appearance="primary"
                className={styles.big}
                disabled={running}
                onClick={() => go('site')}
                data-testid="web-publish-site"
              >
                Baixar site (.zip)
              </Button>
              <Button
                className={styles.big}
                disabled={running}
                onClick={() => go('itch')}
                data-testid="web-publish-itch"
              >
                Baixar para o itch.io (.zip)
              </Button>
            </div>
            <div className={styles.muted}>
              Site (.zip): para GitHub Pages, Cloudflare Pages ou Netlify Drop. Publicar direto numa conta (GitHub,
              Cloudflare, Vercel) só no VNbobo para Windows. Aqui: baixe o .zip e envie ao site.
            </div>
            {running ? (
              <div className={styles.row} data-testid="web-publish-progress">
                <Spinner size="tiny" />
                <span>
                  {v.step ?? 'Gerando o site…'} — {Math.floor(elapsed)} s
                </span>
              </div>
            ) : null}
            {v.phase === 'done' && v.result ? (
              <MessageBar intent="success" layout="multiline" data-testid="web-publish-done">
                <MessageBarBody>
                  <MessageBarTitle>Pronto: {v.result.name}</MessageBarTitle>
                  {formatMB(v.result.zipBytes)} ({v.result.files.toLocaleString('pt-BR')} arquivos) — o download
                  começou. Se não apareceu, clique de novo no botão acima.
                </MessageBarBody>
              </MessageBar>
            ) : null}
            {v.phase === 'refused' || v.phase === 'failed' ? (
              <MessageBar intent="error" layout="multiline" data-testid="web-publish-refused">
                <MessageBarBody>
                  <MessageBarTitle>
                    {v.phase === 'refused' ? 'Não foi possível publicar' : 'A publicação parou'}
                  </MessageBarTitle>
                  {v.message}
                  {v.reasons.length ? (
                    <ul className={styles.list}>
                      {v.reasons.map((r, k) => (
                        <li key={k}>{r}</li>
                      ))}
                    </ul>
                  ) : null}
                </MessageBarBody>
              </MessageBar>
            ) : null}
            {v.result?.warnings.length && v.phase === 'done' ? (
              <ul className={styles.list} data-testid="web-publish-warnings">
                {v.result.warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            ) : null}
            {v.notes.length && !running ? (
              <details className={styles.muted} data-testid="web-publish-notes">
                <summary>Avisos ({v.notes.length})</summary>
                <ul className={styles.list}>
                  {v.notes.map((n) => (
                    <li key={n}>{n}</li>
                  ))}
                </ul>
              </details>
            ) : null}
          </DialogContent>
          <DialogActions>
            <Button disabled={running} onClick={() => closeWebPublish(env.store)} data-testid="web-publish-close">
              Fechar
            </Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}

/** Monta a janela só quando aberta. */
export function WebPublishOverlay() {
  const open = useEditor((s) => webPublishView(s).open);
  return open ? <WebPublishDialog /> : null;
}
