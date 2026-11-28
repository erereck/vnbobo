/**
 * "Versão publicada (de <data>)" na janela Jogar no Celular (F7): o QR do ENDEREÇO do site no ar (o último destino
 * publicado deste projeto, lido do `publish.json`), para testar no celular a versão que os jogadores veem — sem a rede
 * local. Some quando o projeto nunca foi publicado na internet. O texto do QR é exatamente o endereço.
 */
import { Button, makeStyles, tokens } from '@fluentui/react-components';
import { useEffect, useState } from 'react';
import { useEditorEnv } from '../app/env.tsx';
import { devLocation } from '../io/dev-source.ts';
import { deployClientOf } from './flow.ts';
import { qrDataUrl } from './qr.ts';
import { KIND_LABEL, latestPublished } from './targets.ts';

const useStyles = makeStyles({
  box: {
    display: 'flex',
    flexDirection: 'column',
    gap: '6px',
    paddingTop: '8px',
    borderTop: `1px solid ${tokens.colorNeutralStroke2}`,
  },
  title: { fontWeight: tokens.fontWeightSemibold },
  qr: { alignSelf: 'center', width: '160px', height: '160px', imageRendering: 'pixelated' },
  url: { fontFamily: tokens.fontFamilyMonospace, fontSize: tokens.fontSizeBase200, wordBreak: 'break-all' },
  hint: { color: tokens.colorNeutralForeground3, fontSize: tokens.fontSizeBase200, margin: 0 },
});

export function PublishedVersion() {
  const env = useEditorEnv();
  const styles = useStyles();
  const loc = devLocation(env.source);
  const [pub, setPub] = useState<{ siteUrl: string; at: string; label: string; qr: string } | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!loc) return;
    let off = false;
    void deployClientOf(env.store)
      .settings(loc)
      .then(async (s) => {
        const last = latestPublished(s.file);
        if (!last || off) return;
        const qr = await qrDataUrl(last.siteUrl);
        if (!off) setPub({ siteUrl: last.siteUrl, at: last.at, label: KIND_LABEL[last.target.kind], qr });
      })
      .catch(() => undefined);
    return () => {
      off = true;
    };
    // o projeto aberto (raiz/id): a janela relê a cada abertura
  }, [env, loc?.root, loc?.id]);
  if (!pub) return null;
  const date = new Date(pub.at).toLocaleDateString('pt-BR');
  return (
    <div className={styles.box} data-testid="phone-published" data-url={pub.siteUrl}>
      <span className={styles.title}>
        Versão publicada (de {date}) — {pub.label}
      </span>
      {open ? (
        <>
          <img className={styles.qr} src={pub.qr} alt={`QR code: ${pub.siteUrl}`} data-testid="phone-published-qr" />
          <span className={styles.url}>{pub.siteUrl}</span>
          <p className={styles.hint}>
            É o site que está na internet (não precisa da mesma rede Wi-Fi). As mudanças de agora só aparecem nele
            depois de publicar de novo.
          </p>
        </>
      ) : null}
      <Button size="small" onClick={() => setOpen((x) => !x)} aria-expanded={open} data-testid="phone-published-toggle">
        {open ? 'Esconder' : 'Mostrar o QR da versão publicada'}
      </Button>
    </div>
  );
}
