/** Erros do pacote de geometria. */

/** Preset sem definição (nome fora do `ST_ShapeType` do ECMA-376). */
export class UnknownPresetError extends Error {
  override readonly name = 'UnknownPresetError';
  readonly preset: string;
  constructor(preset: string) {
    super(`Forma pronta desconhecida: ${preset}`);
    this.preset = preset;
  }
}

/**
 * Fórmula de guia inválida: operador desconhecido, número errado de argumentos ou referência
 * a uma guia inexistente (ou ainda não definida). O importador transforma em aviso
 * `geometry.customEval`.
 */
export class GeometryFormulaError extends Error {
  override readonly name = 'GeometryFormulaError';
  /** Fórmula (ou valor) que falhou, como veio do XML. */
  readonly formula: string;
  constructor(message: string, formula: string) {
    super(`${message}: "${formula}"`);
    this.formula = formula;
  }
}
