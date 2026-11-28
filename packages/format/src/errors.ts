/**
 * Erros compartilhados por todos os pacotes.
 *
 * `NotImplementedError` é o que os esqueletos (stubs) lançam enquanto o pacote
 * não foi implementado. Testes dos stubs verificam exatamente essa classe.
 */
export class NotImplementedError extends Error {
  override readonly name = 'NotImplementedError';
  /** Identificador do que falta, ex.: "render.renderSlide". */
  readonly feature: string;
  constructor(feature: string) {
    super(`Não implementado: ${feature}`);
    this.feature = feature;
  }
}

/** Atalho para stubs: `return notImplemented('pacote.funcao')`. */
export function notImplemented(feature: string): never {
  throw new NotImplementedError(feature);
}

/** Erro de formato (JSON inválido para o contrato novelo/1). */
export class FormatError extends Error {
  override readonly name = 'FormatError';
  readonly issues: readonly { path: string; message: string }[];
  constructor(message: string, issues: readonly { path: string; message: string }[] = []) {
    super(issues.length ? `${message}\n${issues.map((i) => `  ${i.path}: ${i.message}`).join('\n')}` : message);
    this.issues = issues;
  }
}
