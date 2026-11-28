/**
 * IMPORTER-LOGIC (T05): VBA — descompressão MS-OVBA (vetores da especificação §3.2),
 * leitura do `vbaProject.bin` (CFB sintético) e procedimento de música.
 */
import { describe, expect, it } from 'vitest';
import {
  decompressOvba,
  hasProcedure,
  listProcedures,
  parseMusicProcedure,
  procedureBody,
  procedureString,
  readVbaProject,
  vbaExportFiles,
  VbaFormatError,
  vbaStringLiterals,
  type VbaProject,
} from '../src/index.ts';
import { compressLiteral, enc1252, fakeVbaBin as makeVbaBin, type FakeModule } from './gen/vba.ts';

const hex = (s: string): Uint8Array =>
  Uint8Array.from(
    s
      .trim()
      .split(/\s+/)
      .map((h) => parseInt(h, 16)),
  );
const text = (b: Uint8Array): string => new TextDecoder('windows-1252').decode(b);

/** O `PROJECT` dos módulos deste arquivo (Slide1 de documento, Musica padrão, Lista de classe). */
const PROJECT_TEXT =
  'ID="{00000000-0000-0000-0000-000000000000}"\r\nDocument=Slide1/&H00000000\r\nModule=Musica\r\nClass=Lista\r\nName="VBAProject"\r\n\r\n[Host Extender Info]\r\n';
const fakeVbaBin = (modules: FakeModule[]): Uint8Array => makeVbaBin(modules, PROJECT_TEXT);

describe('MS-OVBA §2.4.1 (vetores da especificação §3.2)', () => {
  it('§3.2.1 sem compressão', () => {
    const c = hex('01 19 B0 00 61 62 63 64 65 66 67 68 00 69 6A 6B 6C 6D 6E 6F 70 00 71 72 73 74 75 76 2E');
    expect(text(decompressOvba(c))).toBe('abcdefghijklmnopqrstuv.');
  });

  it('§3.2.2 compressão normal (CopyTokens com sobreposição)', () => {
    const c = hex(
      '01 2F B0 00 23 61 61 61 62 63 64 65 82 66 00 70 61 67 68 69 6A 01 38 08 61 6B 6C 00 30 6D 6E 6F 70 06 71 02 70 04 10 72 73 74 75 76 10 77 78 79 7A 00 3C',
    );
    expect(text(decompressOvba(c))).toBe('#aaabcdefaaaaghijaaaaaklaaamnopqaaaaaaaaaaaarstuvwxyzaaa');
  });

  it('§3.2.3 compressão máxima (um literal + CopyToken de 72 bytes)', () => {
    expect(text(decompressOvba(hex('01 03 B0 02 61 45 00')))).toBe('a'.repeat(73));
  });

  it('pedaço CRU (flag 0) de 4096 bytes e pedaço seguinte comprimido', () => {
    const raw = Uint8Array.from({ length: 4096 }, (_, i) => 65 + (i % 26));
    const header = 0x3000 | 0x0fff; // tamanho 4098, assinatura 0b011, sem compressão
    const tail = compressLiteral(Uint8Array.from(enc1252('fim'))).subarray(1);
    const data = Uint8Array.from([0x01, header & 0xff, header >> 8, ...raw, ...tail]);
    const out = decompressOvba(data);
    expect(out.length).toBe(4099);
    expect(text(out.subarray(4096))).toBe('fim');
  });

  it('contêiner inválido → VbaFormatError', () => {
    expect(() => decompressOvba(hex('02 00 00'))).toThrow(VbaFormatError);
    expect(() => decompressOvba(hex('01 19 C0 00'))).toThrow(VbaFormatError); // assinatura de pedaço errada
  });
});

describe('readVbaProject (CFB sintético)', () => {
  const modules: FakeModule[] = [
    {
      name: 'Slide1',
      procedural: false,
      code: 'Attribute VB_Name = "Slide1"\r\nSub OnSlideShowPageChange()\r\nEnd Sub\r\n',
    },
    {
      name: 'Musica',
      procedural: true,
      code: [
        'Attribute VB_Name = "Musica"',
        'Function TocarMusicas()',
        '    If ShapeExists2("BattleMusic") Or ShapeExists2("Inimigo") Then Exit Function',
        '    Select Case CurrentSlide',
        "        Case 5 To 10, 20: ' comentário",
        '            PlayMusic "TemaA"',
        '        Case 8 To 30',
        '            Songlist.Volume("TemaB") = 40',
        '            PlayMusic "TemaB"',
        '        Case 31: Songlist.StopAll',
        "'        Case 40 To 50",
        '\'            PlayMusic "Comentada"',
        '        Case 60',
        '            Songlist.Pause',
        '    End Select',
        'End Function',
        'Private Sub Ajuda(x As Long)',
        'End Sub',
      ].join('\r\n'),
    },
    {
      name: 'Lista',
      procedural: false,
      code: 'Attribute VB_Name = "Lista"\r\nPublic Function Add(x)\r\nEnd Function\r\n',
    },
  ];
  const project = readVbaProject(fakeVbaBin(modules));

  it('lê codepage, módulos (tipo pelo stream PROJECT) e código descomprimido', () => {
    expect(project.codepage).toBe(1252);
    expect(project.modules.map((m) => [m.name, m.type])).toEqual([
      ['Slide1', 'document'],
      ['Musica', 'standard'],
      ['Lista', 'class'],
    ]);
    expect(project.modules[1]?.code).toBe(modules[1]?.code);
  });

  it('listProcedures: Proc e Modulo.Proc; hasProcedure sem diferenciar maiúsculas', () => {
    const procs = listProcedures(project);
    expect(procs.has('TocarMusicas')).toBe(true);
    expect(procs.has('Musica.Ajuda')).toBe(true);
    expect(procs.has('Slide1.OnSlideShowPageChange')).toBe(true);
    expect(hasProcedure(procs, 'lista.add')).toBe(true);
    expect(hasProcedure(procs, 'Slide2.PassarCarta')).toBe(false);
  });

  it('procedureBody e parseMusicProcedure: Select Case, faixas sobrepostas, volume, StopAll, comentários', () => {
    expect(procedureBody(project, 'tocarmusicas')?.module).toBe('Musica');
    const p = parseMusicProcedure(project, 'TocarMusicas');
    expect(p?.holdShapes).toEqual(['BattleMusic', 'Inimigo']);
    expect(p?.zones).toEqual([
      { from: 5, to: 10, track: 'TemaA', order: 0 },
      { from: 20, to: 20, track: 'TemaA', order: 0 },
      { from: 8, to: 30, track: 'TemaB', volume: 40, order: 1 },
      { from: 31, to: 31, track: null, order: 2 },
    ]);
    expect(p?.skipped).toEqual(['Songlist.Pause', 'Case sem PlayMusic/StopAll (60-60)']);
  });

  it('vbaExportFiles: import/vba/<capítulo>/<módulo>.bas com LF', () => {
    const files = vbaExportFiles('ep1', project as VbaProject);
    expect(files.map((f) => f.path)).toEqual([
      'import/vba/ep1/Slide1.bas',
      'import/vba/ep1/Musica.bas',
      'import/vba/ep1/Lista.bas',
    ]);
    expect(files[1]?.text.includes('\r')).toBe(false);
    expect(files[1]?.entry).toMatchObject({ chapter: 'ep1', module: 'Musica', file: 'import/vba/ep1/Musica.bas' });
  });

  it('bin que não é CFB → VbaFormatError', () => {
    expect(() => readVbaProject(Uint8Array.from([1, 2, 3, 4]))).toThrow(VbaFormatError);
  });
});

describe('literais de texto do VBA ($vba nos templates)', () => {
  it('vbaStringLiterals: "" vira aspas, vazio conta, comentário (apóstrofo fora de texto) e Rem não contam', () => {
    const code = [`x = "a" & "" & "b""c" ' "comentário"`, `Rem "também comentário"`, `    y = "it's" & "fim"`].join(
      '\r\n',
    );
    expect(vbaStringLiterals(code)).toEqual(['a', '', 'b"c', "it's", 'fim']);
  });

  it('procedureString: N-ésimo literal (1-based) do procedimento, com ou sem módulo; ausente → undefined', () => {
    const vba: VbaProject = {
      codepage: 1252,
      modules: [
        { name: 'A', type: 'standard', code: 'Sub Avisa()\r\n  MsgBox "um"\r\n  MsgBox "dois"\r\nEnd Sub' },
        { name: 'B', type: 'standard', code: 'Function Avisa()\r\n  Avisa = "de B"\r\nEnd Function' },
      ],
    };
    expect(procedureString(vba, 'Avisa', 2)).toBe('dois');
    expect(procedureString(vba, 'b.avisa', 1)).toBe('de B');
    expect(procedureString(vba, 'Avisa', 3)).toBeUndefined();
    expect(procedureString(vba, 'Avisa', 0)).toBeUndefined();
    expect(procedureString(vba, 'C.Avisa', 1)).toBeUndefined();
    expect(procedureString(vba, 'Nada', 1)).toBeUndefined();
  });
});
