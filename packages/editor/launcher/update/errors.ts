/**
 * Erros da atualização com frase pt-BR para a pessoa (sem jargão) e um código estável para os testes e a
 * interface. Toda recusa diz o que aconteceu E que nada mudou no VNbobo (a troca só acontece depois de tudo
 * conferido).
 */

export type UpdateErrorCode =
  /** Rede: endereço fora do ar, tempo esgotado, resposta HTTP de erro. */
  | 'network'
  /** Endereço não permitido (sem https; fora de `127.0.0.1` em teste). */
  | 'blocked-url'
  /** Resposta maior que o limite. */
  | 'too-big'
  /** O manifesto não é JSON/UTF-8 ou não segue o formato. */
  | 'bad-manifest'
  /** A assinatura não confere com os bytes (adulterado ou de outra chave com o mesmo nome). */
  | 'bad-signature'
  /** Assinado por uma chave que este VNbobo não conhece. */
  | 'unknown-key'
  /** Assinado por uma chave revogada. */
  | 'revoked-key'
  /** `revoke` num manifesto que não é da chave reserva (ou revogando a própria reserva). */
  | 'bad-revoke'
  /** Versão menor ou igual à atual. */
  | 'not-newer'
  /** A versão atual é mais velha que o `minFrom`: precisa do zip novo. */
  | 'needs-full-package'
  /** Parte com tamanho ou sha256 diferente do manifesto. */
  | 'bad-part'
  /** Zip da parte com caminho perigoso ou fora do lugar da parte. */
  | 'bad-zip'
  /** A versão nova não passou na conferência de funcionamento (o `node --check` do servidor). */
  | 'smoke-failed'
  /** A versão nova não abriu depois da troca: o `VNbobo.cmd` voltou para a anterior. */
  | 'switch-failed'
  /** Disco: sem espaço, sem permissão. */
  | 'disk'
  /** Já tem uma atualização em andamento. */
  | 'busy'
  /** Não há versão nova conferida para instalar. */
  | 'nothing'
  /** Voltar: não há versão anterior, ou ela não confere mais. */
  | 'no-previous'
  /** Fora do pacote portátil (repositório, `npm run dev`). */
  | 'not-portable'
  /** O pacote não tem endereço de atualização. */
  | 'not-configured'
  /** Configuração local estragada (`atual.txt`, `update.json`). */
  | 'bad-layout'
  /** Chave de assinatura: pasta proibida, arquivo que já existe, senha fraca, sem terminal. */
  | 'key'
  /** A varredura de privacidade achou algo nas partes (o `--release` não assina). */
  | 'privacy';

export class UpdateError extends Error {
  readonly code: UpdateErrorCode;
  constructor(code: UpdateErrorCode, message: string) {
    super(message);
    this.name = 'UpdateError';
    this.code = code;
  }
}

/** A frase de um erro qualquer (erro de fora vira "não deu certo", sem pilha nem caminho). */
export function messageOf(err: unknown): string {
  if (err instanceof UpdateError) return err.message;
  return 'Não foi possível concluir a atualização. Nada foi mudado no VNbobo.';
}

export function codeOf(err: unknown): UpdateErrorCode | 'unknown' {
  return err instanceof UpdateError ? err.code : 'unknown';
}

/** Sufixo padrão das recusas. */
export const NOTHING_CHANGED = 'Nada foi mudado no VNbobo.';
