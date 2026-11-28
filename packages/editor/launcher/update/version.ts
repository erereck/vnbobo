/**
 * Versões do pacote (`0.9.0`): só três números, sem sufixo — o nome vira PASTA (`versoes\0.9.0`) e o
 * `VNbobo.cmd` lê de `atual.txt` sem aspas (nada além de dígitos e pontos entra na linha de comando).
 */
import { VERSION_RE } from './config.ts';

export type Version = readonly [number, number, number];

export function isVersion(v: unknown): v is string {
  return typeof v === 'string' && VERSION_RE.test(v);
}

export function parseVersion(v: string): Version {
  const m = VERSION_RE.exec(v);
  if (!m) throw new Error(`versão inválida: ${JSON.stringify(v).slice(0, 40)}`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

/** < 0: `a` é mais velha; 0: iguais; > 0: `a` é mais nova. */
export function compareVersions(a: string, b: string): number {
  const x = parseVersion(a);
  const y = parseVersion(b);
  for (let i = 0; i < 3; i++) {
    const d = (x[i] as number) - (y[i] as number);
    if (d !== 0) return d;
  }
  return 0;
}

/** "0.9" para a interface quando o último número é 0 ("Versão nova (0.9)"); senão a versão inteira. */
export function shortVersion(v: string): string {
  return v.endsWith('.0') ? v.slice(0, -2) : v;
}
