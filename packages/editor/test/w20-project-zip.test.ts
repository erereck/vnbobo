// @vitest-environment node
/**
 * W20 — Exportar / Importar projeto (.zip) (`src/io/project-zip.ts`): ida e volta BYTE A BYTE (com imagem), zip com
 * uma pasta na raiz ou o projeto solto, caminho perigoso recusado, zip-bomba (limites), projeto inválido recusado ANTES
 * de gravar, `uid` repetido → cópia com `uid` novo, zip determinístico.
 */
import { zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { createMemoryFs, textBytes } from '../src/io/fs.ts';
import { writeNewProject } from '../src/io/new-project.ts';
import {
  asCopy,
  buildProjectZip,
  exportProjectZip,
  ProjectZipError,
  readProjectZip,
  writeImportedProject,
  ZIP_LIMITS,
} from '../src/io/project-zip.ts';
import { newProjectFiles } from '../src/io/templates.ts';

let n = 0;
const ulid = (): string => `01J${String(++n).padStart(23, '0')}`;

async function sampleFs() {
  const fs = createMemoryFs();
  await writeNewProject(
    fs,
    newProjectFiles('novela-visual', { id: 'minha-novela', title: 'Minha novela', newUlid: ulid }),
  );
  // o editor.json `owned` (o Novo do editor grava) e uma imagem binária
  await fs.write(
    'editor.json',
    textBytes(JSON.stringify({ editedBy: 'novelo-editor', version: 1, uid: 'UID-A', state: 'owned' })),
  );
  await fs.write('assets/abc.png', new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 250, 251]));
  await fs.write('assets/lixo.png.tmp', new Uint8Array([1]));
  return fs;
}

const source = (fs: ReturnType<typeof createMemoryFs>) => ({ fs, listFiles: (d: string) => fs.list!(d) });

describe('W20 — projeto em .zip', () => {
  it('exportar → importar: os mesmos arquivos byte a byte (sem .tmp nem o manifesto), pasta <id>/ na raiz', async () => {
    const fs = await sampleFs();
    const out = await exportProjectZip(source(fs), 'minha-novela');
    expect(out.name).toBe('minha-novela.zip');
    const z = readProjectZip(out.zip);
    expect(z.folder).toBe('minha-novela');
    expect(z.uid).toBe('UID-A');
    expect(z.files.has('assets/lixo.png.tmp')).toBe(false);
    const dest = createMemoryFs();
    await writeImportedProject(dest, z);
    const want = [...fs.files.keys()].filter((p) => !p.endsWith('.tmp')).sort();
    const got = [...dest.files.keys()].filter((p) => !p.endsWith('.tmp') && !p.startsWith('.')).sort();
    expect(got).toEqual(want);
    for (const p of want) expect(Buffer.from(dest.files.get(p)!).equals(Buffer.from(fs.files.get(p)!)), p).toBe(true);
    // determinístico: o mesmo projeto = os mesmos bytes
    const again = await exportProjectZip(source(fs), 'minha-novela');
    expect(Buffer.from(again.zip).equals(Buffer.from(out.zip))).toBe(true);
  });

  it('aceita o projeto solto na raiz do zip', async () => {
    const fs = await sampleFs();
    const loose: Record<string, Uint8Array> = {};
    for (const [p, d] of fs.files) if (!p.endsWith('.tmp')) loose[p] = d;
    const z = readProjectZip(zipSync(loose));
    expect(z.folder).toBeNull();
    expect(z.project.id).toBe('minha-novela');
  });

  it('caminho perigoso (..) é recusado sem gravar nada', async () => {
    const fs = await sampleFs();
    const files: Record<string, Uint8Array> = {};
    for (const [p, d] of fs.files) files[`x/${p}`] = d;
    files['x/../../fora.txt'] = textBytes('mal');
    expect(() => readProjectZip(zipSync(files))).toThrow(/Caminho perigoso/);
  });

  it('zip-bomba: razão de compressão absurda, arquivos demais e tamanho total são recusados', async () => {
    const fs = await sampleFs();
    const files: Record<string, Uint8Array | [Uint8Array, { level: 9 }]> = {};
    for (const [p, d] of fs.files) files[`x/${p}`] = d;
    files['x/assets/zeros.bin'] = [new Uint8Array(8 * 1024 * 1024), { level: 9 }];
    expect(() => readProjectZip(zipSync(files))).toThrow(ProjectZipError);
    expect(() => readProjectZip(zipSync(files))).toThrow(/compressão suspeita/);
    const few = { ...ZIP_LIMITS, maxFiles: 3 };
    const plain = await exportProjectZip(source(fs), 'minha-novela');
    expect(() => readProjectZip(plain.zip, few)).toThrow(/arquivos demais/);
    expect(() => readProjectZip(plain.zip, { ...ZIP_LIMITS, maxBytes: 100 })).toThrow(/2 GB/);
  });

  it('projeto inválido ou sem project.json: recusa ANTES de gravar', async () => {
    expect(() => readProjectZip(zipSync({ 'a/readme.txt': textBytes('oi') }))).toThrow(/não tem um projeto/);
    expect(() => readProjectZip(zipSync({ 'project.json': textBytes('{"format":"novelo/1"}') }))).toThrow(
      /não é válido/,
    );
    expect(() => readProjectZip(textBytes('não é zip'))).toThrow(/não é um .zip válido/);
  });

  it('uid repetido → "Criar uma cópia" grava editor.json owned com uid NOVO (o resto igual)', async () => {
    const fs = await sampleFs();
    const z = readProjectZip(buildProjectZip('minha-novela', fs.files));
    const copy = asCopy(z, () => 'UID-NOVO');
    expect(copy.uid).toBe('UID-NOVO');
    const meta = JSON.parse(new TextDecoder().decode(copy.files.get('editor.json'))) as { uid: string; state: string };
    expect(meta).toMatchObject({ uid: 'UID-NOVO', state: 'owned' });
    expect(Buffer.from(copy.files.get('project.json')!).equals(Buffer.from(z.files.get('project.json')!))).toBe(true);
  });
});
