/**
 * Tela inicial / Arquivo (o "Backstage" do PowerPoint — E02): Novo, Abrir (Recentes, Projetos locais,
 * Exemplos, Abrir pasta…), Informações, Salvar, Salvar como, Concluir migração, Opções e Fechar —
 * `backstage/Backstage.tsx`.
 *
 * Enquanto está montada, registra o `onOpen` da janela como a PONTE para abrir qualquer fonte
 * (`registerOpenBridge`: pasta do computador, projeto novo — `io/opener.ts`).
 */
import { useEffect } from 'react';
import type { DevProjectInfo } from '../io/dev-source.ts';
import { registerOpenBridge, type DevOpenRequest } from '../io/opener.ts';
import { confirmSwitch, skipNextConfirm } from '../io/session.ts';
import { Backstage } from './backstage/Backstage.tsx';
import { useEditorEnv } from './env.tsx';

/** Pedido de abertura que a tela entrega à janela (`root`/`id` do servidor; `source` = qualquer fonte). */
export type OpenRequest = DevOpenRequest;

export function StartScreen({
  onOpen,
  onClose,
  fetcher,
}: {
  onOpen: (req: OpenRequest) => void;
  onClose?: () => void;
  fetcher?: typeof fetch;
}) {
  const env = useEditorEnv();
  useEffect(() => registerOpenBridge(env.store, onOpen), [env.store, onOpen]);
  const openDev = (p: DevProjectInfo, chapter?: string): void => {
    // "Salvar alterações?" ANTES de entregar à janela (cancelar = nada muda)
    void confirmSwitch(env.store, 'abrir outro projeto').then((go) => {
      if (!go) return;
      skipNextConfirm(env.store);
      onOpen({ root: p.root, id: p.id, ...(chapter ? { chapter } : {}) });
    });
  };
  return <Backstage onOpenDev={openDev} {...(onClose ? { onClose } : {})} {...(fetcher ? { fetcher } : {})} />;
}
