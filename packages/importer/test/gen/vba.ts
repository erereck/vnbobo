/**
 * `vbaProject.bin` SINTÉTICO (CFB com `VBA/dir`, módulos e `PROJECT`), para os testes que leem o VBA de um pacote:
 * `logic-vba` (leitor) e, W19, `w19-finalfix` (a marca do JANTAR num .pptm gerado). Código-fonte inventado (CLAUDE.md
 * #3). Antes morava dentro do `logic-vba.test.ts`.
 *
 * Dono: grupo pipeline (W19).
 */
import CFB from 'cfb';

/** "Compressor" válido só com literais (sem CopyToken, MS-OVBA §2.4.1): suficiente para montar fixtures. */
export function compressLiteral(data: Uint8Array): Uint8Array {
  const out: number[] = [0x01];
  for (let start = 0; start < data.length || start === 0; start += 4096) {
    const chunk = data.subarray(start, start + 4096);
    const body: number[] = [];
    for (let i = 0; i < chunk.length; i += 8) {
      body.push(0x00);
      for (let k = i; k < Math.min(i + 8, chunk.length); k++) body.push(chunk[k] as number);
    }
    const size = body.length + 2;
    const header = 0xb000 | (size - 3);
    out.push(header & 0xff, header >> 8, ...body);
    if (data.length === 0) break;
  }
  return Uint8Array.from(out);
}

export const enc1252 = (s: string): number[] => [...s].map((c) => c.charCodeAt(0) & 0xff);
const u16 = (n: number): number[] => [n & 0xff, (n >> 8) & 0xff];
const u32 = (n: number): number[] => [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, (n >>> 24) & 0xff];
const rec = (id: number, data: number[]): number[] => [...u16(id), ...u32(data.length), ...data];
const utf16 = (s: string): number[] => [...s].flatMap((c) => u16(c.charCodeAt(0)));

export interface FakeModule {
  name: string;
  /** Módulo padrão (`Module=`); `false` = de documento/classe. */
  procedural: boolean;
  code: string;
}

/** Stream `dir` (MS-OVBA §2.3.4.2) com os registros obrigatórios. */
function dirStream(modules: readonly FakeModule[], offset: number): Uint8Array {
  const b: number[] = [
    ...rec(0x0001, u32(3)),
    ...rec(0x0002, u32(0x0416)),
    ...rec(0x0014, u32(0x0416)),
    ...rec(0x0003, u16(1252)),
    ...rec(0x0004, enc1252('VBAProject')),
    ...rec(0x0005, []),
    ...rec(0x0040, []),
    ...rec(0x0006, []),
    ...rec(0x003d, []),
    ...rec(0x0007, u32(0)),
    ...rec(0x0008, u32(0)),
    // PROJECTVERSION: Size = 4 (reservado) mas os dados têm 6 bytes.
    ...u16(0x0009),
    ...u32(4),
    ...u32(1),
    ...u16(2),
    ...rec(0x000c, []),
    ...rec(0x003c, []),
    ...rec(0x000f, u16(modules.length)),
    ...rec(0x0013, u16(0xffff)),
  ];
  for (const m of modules) {
    b.push(
      ...rec(0x0019, enc1252(m.name)),
      ...rec(0x0047, utf16(m.name)),
      ...rec(0x001a, enc1252(m.name)),
      ...rec(0x0032, utf16(m.name)),
      ...rec(0x001c, []),
      ...rec(0x0048, []),
      ...rec(0x0031, u32(offset)),
      ...rec(0x001e, u32(0)),
      ...rec(0x002c, u16(0xffff)),
      ...rec(m.procedural ? 0x0021 : 0x0022, []),
      ...rec(0x002b, []),
    );
  }
  b.push(...u16(0x0010), ...u32(0));
  return compressLiteral(Uint8Array.from(b));
}

/** Stream `PROJECT` mínimo: `Module=` para os padrão, `Document=` para os de documento. */
function projectText(modules: readonly FakeModule[]): string {
  const lines = modules.map((m) => (m.procedural ? `Module=${m.name}` : `Document=${m.name}/&H00000000`));
  return `ID="{00000000-0000-0000-0000-000000000000}"\r\n${lines.join('\r\n')}\r\nName="VBAProject"\r\n\r\n[Host Extender Info]\r\n`;
}

/** O `vbaProject.bin` com estes módulos (`project` = o texto do stream `PROJECT`; padrão: pelos módulos). */
export function fakeVbaBin(modules: readonly FakeModule[], project: string = projectText(modules)): Uint8Array {
  const cfb = CFB.utils.cfb_new();
  const cache = Uint8Array.from([9, 9, 9, 9, 9, 9, 9, 9]); // "performance cache" antes do código
  CFB.utils.cfb_add(cfb, '/VBA/dir', dirStream(modules, cache.length));
  for (const m of modules) {
    const code = compressLiteral(Uint8Array.from(enc1252(m.code)));
    const stream = new Uint8Array(cache.length + code.length);
    stream.set(cache);
    stream.set(code, cache.length);
    CFB.utils.cfb_add(cfb, `/VBA/${m.name}`, stream);
  }
  CFB.utils.cfb_add(cfb, '/PROJECT', Uint8Array.from(enc1252(project)));
  return new Uint8Array(CFB.write(cfb, { type: 'buffer' }) as Uint8Array);
}
