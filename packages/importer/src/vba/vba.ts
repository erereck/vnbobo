/**
 * VBA: lê `ppt/vbaProject.bin` (OLE/CFB via `cfb`), o stream `VBA/dir` (descomprimido
 * com MS-OVBA §2.4.1) e o código-fonte de cada módulo (offset do `MODULEOFFSET`).
 * O VBA original vai para `import/vba/<capítulo>/<módulo>.bas` como REFERÊNCIA (não é
 * traduzido automaticamente — análise §4.5) e alimenta: lista de procedimentos (macro
 * inexistente?), tabela de músicas, dados de batalha e os textos/códigos que os templates
 * `$vba(Proc,N)` leem (`procedureString`).
 *
 * Referência: [MS-OVBA] Office VBA File Format Structure — §2.3.4.2 (stream `dir`),
 * §2.3.4.3 (módulos), §2.4.1 (compressão), §3.2 (vetores de exemplo, usados nos testes).
 * Puro (sem `node:*`): roda igual num Web Worker no editor (F7).
 *
 * Dono: agente IMPORTER-LOGIC.
 */
import CFB from 'cfb';

export interface VbaModule {
  name: string;
  type: 'standard' | 'class' | 'document' | 'form';
  /** Código-fonte decodificado (codepage do projeto, normalmente 1252). */
  code: string;
}

export interface VbaProject {
  modules: VbaModule[];
  /** Codepage declarada no `dir` (ex. 1252). */
  codepage: number;
}

/** Erro de formato do VBA (o chamador converte em aviso `vba.parse`). */
export class VbaFormatError extends Error {
  override name = 'VbaFormatError';
}

/**
 * W16 (pedido 7 da I2): o leitor de CFB (`cfb`) NÃO veio no ambiente — o empacotamento do Worker o deixou vazio (o
 * `cfb` é UMD: num Worker `iife` o `import CFB from 'cfb'` vira `{}`). É problema do VNbobo, não do arquivo: a
 * importação PARA com esta mensagem (antes, cada VBA virava um aviso `vba.parse` "não é um arquivo CFB: … is not a
 * function", como se o original estivesse estragado, e o projeto saía sem macros e sem as zonas de música, em silêncio).
 */
export class VbaReaderMissingError extends Error {
  override name = 'VbaReaderMissingError';
}

/** Confere que o leitor de CFB veio (`parse` é função); senão lança `VbaReaderMissingError`. */
export function assertCfbReader(reader: unknown = CFB): void {
  if (typeof (reader as { parse?: unknown } | null | undefined)?.parse !== 'function')
    throw new VbaReaderMissingError(
      'O leitor do VBA (cfb) não foi carregado neste ambiente — a importação sairia sem as macros e as músicas. ' +
        'É um problema do VNbobo (do empacotamento do importador), não do arquivo.',
    );
}

// ---------------------------------------------------------------------------
// MS-OVBA §2.4.1 — descompressão
// ---------------------------------------------------------------------------

const CHUNK_DECOMPRESSED_MAX = 4096;

/**
 * Descompressão MS-OVBA (CompressedContainer → bytes). O contêiner começa com o byte de
 * assinatura `0x01`, seguido de pedaços (`CompressedChunk`): cabeçalho de 16 bits
 * (tamanho − 3 nos 12 bits baixos, assinatura `0b011`, bit 15 = comprimido) e, se
 * comprimido, sequências de `FlagByte` + 8 tokens (literal ou `CopyToken`).
 */
export function decompressOvba(data: Uint8Array): Uint8Array {
  if (data.length === 0 || data[0] !== 0x01) throw new VbaFormatError('contêiner MS-OVBA sem assinatura 0x01');
  const out: number[] = [];
  let pos = 1;
  while (pos < data.length) {
    if (pos + 2 > data.length) throw new VbaFormatError('cabeçalho de pedaço truncado');
    const header = (data[pos] as number) | ((data[pos + 1] as number) << 8);
    const size = (header & 0x0fff) + 3;
    const signature = (header >> 12) & 0b111;
    const compressed = (header & 0x8000) !== 0;
    if (signature !== 0b011) throw new VbaFormatError(`assinatura de pedaço inválida (${signature})`);
    const chunkEnd = Math.min(pos + size, data.length);
    pos += 2;
    const chunkStart = out.length;
    if (!compressed) {
      // Pedaço cru: sempre 4096 bytes (o último pode vir truncado no arquivo).
      const end = Math.min(pos + CHUNK_DECOMPRESSED_MAX, data.length);
      for (; pos < end; pos++) out.push(data[pos] as number);
      continue;
    }
    while (pos < chunkEnd) {
      const flags = data[pos++] as number;
      for (let bit = 0; bit < 8 && pos < chunkEnd; bit++) {
        if ((flags & (1 << bit)) === 0) {
          out.push(data[pos++] as number);
          continue;
        }
        if (pos + 2 > chunkEnd) throw new VbaFormatError('CopyToken truncado');
        const token = (data[pos] as number) | ((data[pos + 1] as number) << 8);
        pos += 2;
        const difference = out.length - chunkStart;
        let bitCount = 0;
        while (1 << bitCount < difference) bitCount++;
        bitCount = Math.max(bitCount, 4);
        const lengthMask = 0xffff >> bitCount;
        const offsetMask = ~lengthMask & 0xffff;
        const length = (token & lengthMask) + 3;
        const offset = ((token & offsetMask) >> (16 - bitCount)) + 1;
        const from = out.length - offset;
        if (from < chunkStart) throw new VbaFormatError('CopyToken aponta antes do início do pedaço');
        for (let k = 0; k < length; k++) out.push(out[from + k] as number);
      }
    }
  }
  return Uint8Array.from(out);
}

// ---------------------------------------------------------------------------
// MS-OVBA §2.3.4.2 — stream `dir`
// ---------------------------------------------------------------------------

/** Rótulo do `TextDecoder` para uma codepage do Windows (fallback: windows-1252). */
function decoderLabel(codepage: number): string {
  if (codepage === 65001) return 'utf-8';
  if (codepage === 1200) return 'utf-16le';
  if (codepage >= 1250 && codepage <= 1258) return `windows-${codepage}`;
  if (codepage === 932) return 'shift_jis';
  if (codepage === 936) return 'gbk';
  if (codepage === 949) return 'euc-kr';
  if (codepage === 950) return 'big5';
  if (codepage === 874) return 'windows-874';
  return 'windows-1252';
}

function makeDecoder(codepage: number): TextDecoder {
  try {
    return new TextDecoder(decoderLabel(codepage));
  } catch {
    return new TextDecoder('windows-1252');
  }
}

interface DirModule {
  name: string;
  nameUnicode?: string;
  streamName: string;
  offset: number;
  procedural: boolean;
}

interface DirInfo {
  codepage: number;
  modules: DirModule[];
}

const u16 = (b: Uint8Array, o: number): number => (b[o] as number) | ((b[o + 1] as number) << 8);
const u32 = (b: Uint8Array, o: number): number =>
  ((b[o] as number) | ((b[o + 1] as number) << 8) | ((b[o + 2] as number) << 16) | ((b[o + 3] as number) << 24)) >>> 0;

/**
 * Percorre os registros do `dir` (Id u16 + Size u32 + dados). Exceção conhecida:
 * `PROJECTVERSION` (0x0009) declara Size = 4 mas traz 6 bytes (MajorVersion u32 +
 * MinorVersion u16).
 */
function parseDir(dir: Uint8Array): DirInfo {
  let codepage = 1252;
  const modules: DirModule[] = [];
  let cur: Partial<DirModule> | null = null;
  const latin = new TextDecoder('windows-1252');
  const utf16 = new TextDecoder('utf-16le');
  let pos = 0;
  while (pos + 6 <= dir.length) {
    const id = u16(dir, pos);
    let size = u32(dir, pos + 2);
    pos += 6;
    if (id === 0x0009) size = 6;
    if (pos + size > dir.length) throw new VbaFormatError(`registro 0x${id.toString(16)} do dir truncado`);
    const data = dir.subarray(pos, pos + size);
    pos += size;
    switch (id) {
      case 0x0003: // PROJECTCODEPAGE
        codepage = u16(data, 0);
        break;
      case 0x0019: // MODULENAME
        if (cur?.name !== undefined && cur.streamName !== undefined) modules.push(finishModule(cur));
        cur = { name: makeDecoder(codepage).decode(data) || latin.decode(data), offset: 0, procedural: true };
        break;
      case 0x0047: // MODULENAMEUNICODE
        if (cur) cur.nameUnicode = utf16.decode(data);
        break;
      case 0x001a: // MODULESTREAMNAME
        if (cur) cur.streamName = makeDecoder(codepage).decode(data);
        break;
      case 0x0032: // MODULESTREAMNAMEUNICODE (preferido quando existir)
        if (cur && data.length > 0) cur.streamName = utf16.decode(data);
        break;
      case 0x0031: // MODULEOFFSET
        if (cur) cur.offset = u32(data, 0);
        break;
      case 0x0021: // MODULETYPE procedural
        if (cur) cur.procedural = true;
        break;
      case 0x0022: // MODULETYPE documento/classe/designer
        if (cur) cur.procedural = false;
        break;
      case 0x002b: // terminador do módulo
        if (cur?.name !== undefined && cur.streamName !== undefined) modules.push(finishModule(cur));
        cur = null;
        break;
      case 0x0010: // terminador do dir
        pos = dir.length;
        break;
      default:
        break;
    }
  }
  if (cur?.name !== undefined && cur.streamName !== undefined) modules.push(finishModule(cur));
  return { codepage, modules };
}

function finishModule(m: Partial<DirModule>): DirModule {
  return {
    name: m.name ?? '',
    ...(m.nameUnicode ? { nameUnicode: m.nameUnicode } : {}),
    streamName: m.streamName ?? m.name ?? '',
    offset: m.offset ?? 0,
    procedural: m.procedural ?? true,
  };
}

/**
 * Tipos dos módulos não procedurais pelo stream de texto `PROJECT` (§2.3.1):
 * `Document=Slide1/&H00000000`, `Class=List`, `BaseClass=UserForm1` (designer).
 */
function parseProjectStream(text: string): Map<string, VbaModule['type']> {
  const out = new Map<string, VbaModule['type']>();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith('[')) break; // [Host Extender Info], [Workspace]
    const m = /^(Document|Module|Class|BaseClass)=([^/]+)/.exec(line);
    if (!m) continue;
    const kind = m[1] as string;
    const name = (m[2] as string).trim();
    out.set(
      name.toLowerCase(),
      kind === 'Document' ? 'document' : kind === 'BaseClass' ? 'form' : kind === 'Class' ? 'class' : 'standard',
    );
  }
  return out;
}

function streamOf(container: ReturnType<typeof CFB.parse>, path: string): Uint8Array | null {
  const want = path.toLowerCase();
  for (let i = 0; i < container.FullPaths.length; i++) {
    const full = (container.FullPaths[i] ?? '').toLowerCase();
    // FullPaths começam com "Root Entry/"; streams não terminam em "/".
    const rel = full.slice(full.indexOf('/') + 1);
    if (rel === want) {
      const e = container.FileIndex[i];
      if (!e || !e.content) return null;
      return e.content instanceof Uint8Array ? e.content : Uint8Array.from(e.content);
    }
  }
  return null;
}

/**
 * Lê o projeto VBA de um `vbaProject.bin`. Lança `VbaFormatError` se a estrutura for inválida e
 * `VbaReaderMissingError` se o leitor de CFB não veio no ambiente (W16).
 */
export function readVbaProject(bin: Uint8Array): VbaProject {
  assertCfbReader();
  let container: ReturnType<typeof CFB.parse>;
  try {
    container = CFB.parse(bin);
  } catch (e) {
    throw new VbaFormatError(`vbaProject.bin não é um arquivo CFB: ${(e as Error).message}`);
  }
  const dirStream = streamOf(container, 'VBA/dir');
  if (!dirStream) throw new VbaFormatError('stream VBA/dir ausente');
  const dir = parseDir(decompressOvba(dirStream));
  const decoder = makeDecoder(dir.codepage);
  const projectText = streamOf(container, 'PROJECT');
  const kinds = projectText ? parseProjectStream(decoder.decode(projectText)) : new Map<string, VbaModule['type']>();
  const modules: VbaModule[] = [];
  for (const m of dir.modules) {
    const stream = streamOf(container, `VBA/${m.streamName}`);
    if (!stream) throw new VbaFormatError(`stream do módulo ${m.name} ausente (VBA/${m.streamName})`);
    if (m.offset > stream.length) throw new VbaFormatError(`MODULEOFFSET além do fim do módulo ${m.name}`);
    const code = decoder.decode(decompressOvba(stream.subarray(m.offset)));
    const name = m.nameUnicode || m.name;
    const type = m.procedural ? 'standard' : (kinds.get(name.toLowerCase()) ?? 'class');
    modules.push({ name, type: type === 'standard' && !m.procedural ? 'class' : type, code });
  }
  return { modules, codepage: dir.codepage };
}

// ---------------------------------------------------------------------------
// Procedimentos
// ---------------------------------------------------------------------------

const PROC_RE =
  /^[ \t]*(?:(?:Public|Private|Friend)[ \t]+)?(?:Static[ \t]+)?(?:Sub|Function|Property[ \t]+(?:Get|Let|Set))[ \t]+([\p{L}_][\p{L}\p{N}_]*)/gimu;

/** Procedimentos declarados num módulo (`Sub`/`Function`/`Property`), na ordem. */
export function moduleProcedures(module: VbaModule): string[] {
  const out: string[] = [];
  for (const m of module.code.matchAll(PROC_RE)) out.push(m[1] as string);
  return out;
}

/**
 * Procedimentos declarados (`Sub`/`Function`), como `Modulo.Proc` e `Proc`. Comparação
 * sem diferenciar maiúsculas é responsabilidade do chamador (`hasProcedure`).
 */
export function listProcedures(project: VbaProject): Set<string> {
  const out = new Set<string>();
  for (const m of project.modules) {
    for (const p of moduleProcedures(m)) {
      out.add(p);
      out.add(`${m.name}.${p}`);
    }
  }
  return out;
}

/**
 * A macro (`Mod.Proc` ou `Proc`, como no `ppaction://macro?name=`) existe no projeto? Sem
 * diferenciar maiúsculas (o VBA não diferencia). `Mod.Proc` exige o módulo; `Proc` vale para
 * qualquer módulo PADRÃO ou o próprio nome qualificado.
 */
export function hasProcedure(procedures: ReadonlySet<string>, macro: string): boolean {
  const want = macro.toLowerCase();
  for (const p of procedures) if (p.toLowerCase() === want) return true;
  return false;
}

/** Procedimento (corpo, sem a linha de declaração nem `End Sub`) por nome; null se não houver. */
export function procedureBody(project: VbaProject, name: string): { module: string; body: string } | null {
  const want = name.toLowerCase();
  for (const m of project.modules) {
    const lines = m.code.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const decl =
        /^[ \t]*(?:(?:Public|Private|Friend)[ \t]+)?(?:Static[ \t]+)?(Sub|Function)[ \t]+([\p{L}_][\p{L}\p{N}_]*)/iu.exec(
          lines[i] as string,
        );
      if (!decl || (decl[2] as string).toLowerCase() !== want) continue;
      const kind = (decl[1] as string).toLowerCase();
      const endRe = new RegExp(`^[ \\t]*End[ \\t]+${kind}\\b`, 'i');
      const body: string[] = [];
      for (let j = i + 1; j < lines.length && !endRe.test(lines[j] as string); j++) body.push(lines[j] as string);
      return { module: m.name, body: body.join('\n') };
    }
  }
  return null;
}

/**
 * Literais de texto (`"…"`, com `""` = aspas) de um trecho de VBA, na ordem em que aparecem.
 * Comentários (`'` fora de texto, até o fim da linha, e linhas `Rem`) não contam.
 */
export function vbaStringLiterals(code: string): string[] {
  const out: string[] = [];
  for (const line of code.split(/\r?\n/)) {
    if (/^[ \t]*Rem\b/i.test(line)) continue;
    let i = 0;
    while (i < line.length) {
      const c = line[i];
      if (c === "'") break;
      if (c !== '"') {
        i++;
        continue;
      }
      let s = '';
      i++;
      while (i < line.length) {
        if (line[i] === '"') {
          if (line[i + 1] === '"') {
            s += '"';
            i += 2;
            continue;
          }
          break;
        }
        s += line[i];
        i++;
      }
      out.push(s);
      i++;
    }
  }
  return out;
}

/**
 * N-ésimo literal de texto (1-based, contando TODOS, inclusive `""`) do corpo de um
 * procedimento — o que os templates `$vba(Proc,N)` leem (mensagens e códigos do jogo ficam no
 * VBA do original, não no perfil). `undefined` se o procedimento ou o literal não existir.
 */
export function procedureString(project: VbaProject, name: string, n: number): string | undefined {
  const dot = name.lastIndexOf('.');
  const mod = dot < 0 ? undefined : name.slice(0, dot).toLowerCase();
  const scope =
    mod === undefined ? project : { ...project, modules: project.modules.filter((m) => m.name.toLowerCase() === mod) };
  const proc = procedureBody(scope, name.slice(dot + 1));
  if (!proc || !Number.isInteger(n) || n < 1) return undefined;
  return vbaStringLiterals(proc.body)[n - 1];
}
