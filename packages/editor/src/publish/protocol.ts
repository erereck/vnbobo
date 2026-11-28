/**
 * Conversa do editor com a rota de PUBLICAR do servidor local (`dev/publish-route.ts`, E13) — só tipos.
 *
 *   GET  /__vnbobo/publish/<raiz>/<id>/status   onde o site fica, último build, .zip, player pronto
 *   GET  /__vnbobo/publish/<raiz>/<id>/saves    o que saiu desde o site publicado (versão do conteúdo)
 *   POST /__vnbobo/publish/<raiz>/<id>/build    o build da CLI (`buildSite`), PROGRESSO em NDJSON
 *   POST /__vnbobo/publish/<raiz>/<id>/zip      "Exportar .zip" (ao lado da pasta do site)
 *   GET  /__vnbobo/publish/<raiz>/<id>/zip      baixa o .zip exportado
 *   POST /__vnbobo/publish/<raiz>/<id>/open     abre a pasta do site (ou mostra o .zip) no Explorador
 *   POST /__vnbobo/publish/<raiz>/<id>/serve    serve o site num servidor estático local (testar)
 *   *    /__vnbobo/publish/deploy/…             F7: repassado à rota da publicação com 1 clique (`src/deploy/protocol.ts`)
 *
 * Os POST exigem `isTrustedWrite` (cabeçalho `X-VNbobo-Editor: 1`, mesma origem, do próprio PC).
 */
import type { NeutralizedRef } from './sanitize.ts';
import type { SavesImpact } from './saves.ts';
import type { SiteFile } from '@vnbobo/deploy/limits';

export interface PublishStatus {
  /** Pasta do site (caminho do computador — mostrado ao usuário, que é o dono dela). */
  readonly outDir: string;
  /** Já houve um build nessa pasta. */
  readonly built: boolean;
  /** `game/build.json`: quando e quanto (bytes de `game/`). */
  readonly builtAt?: string;
  readonly zip?: { readonly path: string; readonly bytes: number; readonly at: string };
  /** O projeto é um exemplo somente leitura (publica a versão do disco). */
  readonly readOnly: boolean;
  /** Uma publicação deste site está em andamento (outra janela/aba). */
  readonly building: boolean;
}

/** Um achado do verificador do build (o Publicar mostra e leva ao slide). */
export interface PublishIssue {
  readonly code: string;
  readonly severity: 'error' | 'warn' | 'info';
  readonly message: string;
  readonly slideId?: string;
  readonly objectId?: string;
}

export interface PublishResult {
  readonly outDir: string;
  readonly builtAt: string;
  readonly files: readonly SiteFile[];
  readonly bytes: number;
  readonly ms: number;
  readonly timings: Readonly<Record<string, number>>;
  /** Notas do build para o usuário (sem as de desenvolvimento). */
  readonly notes: readonly string[];
  /** Avisos do verificador do build (os erros recusariam). */
  readonly warnings: readonly PublishIssue[];
  /** Links quebrados tirados da versão publicada (`sanitize.ts`). */
  readonly neutralized: readonly NeutralizedRef[];
  /** O que foi liberado e por quê (ex. as correções do editor em `patches/editor.json`). */
  readonly allowed: readonly string[];
  readonly siteUrl?: string;
}

export interface PublishRefusal {
  /** `blocked` = o que impede publicar (parcial, patches…); `verify` = erros do verificador; `error` = falha. */
  readonly kind: 'blocked' | 'verify' | 'error';
  /** O que houve, para quem não programa (sem comando de terminal nem nome de arquivo interno). */
  readonly message: string;
  /** Os motivos, um por frase, também para o usuário (`friendlyBlocker`). */
  readonly reasons: readonly string[];
  /** O texto técnico do gerador (a janela mostra recolhido, em "Detalhes técnicos"). */
  readonly details: readonly string[];
  readonly issues: readonly PublishIssue[];
}

/** Uma linha do NDJSON do `POST build`. */
export type PublishEvent =
  | { readonly t: 'step'; readonly step: PublishStep; readonly label: string }
  | { readonly t: 'log'; readonly text: string }
  /** F7: aviso para o usuário DURANTE o build (ex. "convertendo as músicas — só na 1ª vez"). */
  | { readonly t: 'note'; readonly text: string }
  | { readonly t: 'done'; readonly result: PublishResult }
  | { readonly t: 'refused'; readonly refusal: PublishRefusal };

export type PublishStep = 'prepare' | 'verify' | 'assets' | 'player' | 'data' | 'finish';

export const PUBLISH_STEPS: readonly { readonly step: PublishStep; readonly label: string }[] = [
  { step: 'prepare', label: 'Preparando o projeto' },
  { step: 'verify', label: 'Verificando o jogo' },
  { step: 'assets', label: 'Imagens, sons e fontes' },
  { step: 'player', label: 'Player' },
  { step: 'data', label: 'Slides e capa' },
  { step: 'finish', label: 'Gravando o site' },
];

export interface SavesResponse extends SavesImpact {
  /** Quando o site publicado foi gerado (ausente = nunca). */
  readonly builtAt?: string;
}

export interface ZipResult {
  readonly path: string;
  readonly bytes: number;
  readonly files: number;
  readonly ms: number;
}
