/** Tipos compartilhados pelos comandos (dono: arquiteto). */
export interface CliIO {
  out(line: string): void;
  err(line: string): void;
}

/** Corpo de um comando: devolve o código de saída (0 = ok, 1 = erro, 2 = uso errado). */
export type CommandRun = (
  positionals: string[],
  values: Record<string, string | boolean | undefined>,
  io: CliIO,
) => Promise<number>;
