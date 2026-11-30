/**
 * Jogo › Verificar e Publicar (E13; F7) — os MESMOS IDs dos planejados em `builtin.ts` (sem atalho, como
 * no plano): **Verificar Jogo** (`game.verify`; também o clique em "N avisos" da barra de status) e
 * **Publicar** (`game.publish`: 1 clique — grava e segue para o destino lembrado: "Só gerar a pasta" gera o site como
 * antes; um destino na internet gera o site e mostra o RESUMO para confirmar em "Publicar agora" — nunca envia
 * sozinho). F7: **Publicar em…** (`deploy.publish`: abre a janela para escolher o destino — o "Publicar ▾" da faixa é
 * pedido ao arquiteto do editor) e **Contas de publicação** (`deploy.accounts`). Todos rodam depois do `flushPending`
 * do registro.
 */
import { ClipboardTaskRegular } from '@fluentui/react-icons/svg/clipboard-task';
import { GlobeArrowUpRegular } from '@fluentui/react-icons/svg/globe-arrow-up';
import { PersonKeyRegular } from '@fluentui/react-icons/svg/person-key';
import type { EditorEnv } from '../app/env.tsx';
import { openAccounts } from '../deploy/accounts.overlay.tsx';
import { loadDeploySettings, startPublish } from '../deploy/flow.ts';
import { busy, openPublishWindow, publishView } from '../publish/flow.ts';
import { runVerify, verifyView } from '../verify/state.ts';
import { hasDoc, st } from './helpers.ts';
import type { UiCommand } from './registry.ts';

const verifying = (env: EditorEnv): boolean => {
  const s = verifyView(st(env)).status;
  return s === 'running' || s === 'loading';
};

export const COMMANDS: readonly UiCommand[] = [
  {
    id: 'game.verify',
    label: 'Verificar Jogo',
    tip: 'Procura links quebrados, slides que o jogador não alcança, becos sem saída, botões pequenos para o dedo e o que impediria publicar. Clique num achado para ir até ele.',
    icon: ClipboardTaskRegular,
    enabled: hasDoc,
    describe: (env) => (verifying(env) ? 'Verificar Jogo — verificando…' : 'Verificar Jogo'),
    run: async (env) => void (await runVerify(env)),
  },
  {
    id: 'game.publish',
    label: 'Publicar',
    tip: 'Salva e publica no destino escolhido (GitHub Pages, Cloudflare, Vercel, itch.io, .zip ou só a pasta do site). Na internet, mostra um resumo e só envia quando você clica em "Publicar agora".',
    keywords: ['site', 'internet', 'github', 'link', 'subir', 'enviar'],
    icon: GlobeArrowUpRegular,
    enabled: hasDoc,
    describe: (env) => (busy(publishView(st(env))) ? 'Publicar — publicando…' : 'Publicar'),
    run: async (env) => void (await startPublish(env)),
  },
  {
    id: 'deploy.publish',
    label: 'Publicar em…',
    tip: 'Escolhe onde publicar o jogo: GitHub Pages, Cloudflare, Vercel, pacote para o itch.io, arquivo .zip ou só a pasta do site.',
    keywords: ['destino', 'github', 'cloudflare', 'vercel', 'itch', 'zip', 'hospedagem'],
    icon: GlobeArrowUpRegular,
    enabled: hasDoc,
    run: async (env) => {
      // só abre a janela (com a barra "Publicar em: … ▾ Mudar destino"): nada é gerado nem enviado
      await openPublishWindow(env);
      await loadDeploySettings(env);
    },
  },
  {
    id: 'deploy.accounts',
    label: 'Contas de publicação',
    tip: 'Conecta (ou esquece) as contas do GitHub, da Cloudflare e da Vercel deste computador. O token fica guardado cifrado pelo Windows, nunca no projeto.',
    keywords: ['conta', 'token', 'github', 'cloudflare', 'vercel', 'senha', 'login'],
    icon: PersonKeyRegular,
    // W20: contas só no VNbobo para Windows
    needsServer: true,
    run: (env) => openAccounts(env.store),
  },
];
