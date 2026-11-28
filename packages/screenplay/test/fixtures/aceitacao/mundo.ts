/**
 * Mundo da ACEITAÇÃO da F8 (F8.AC): copia o roteiro SINTÉTICO desta pasta para `<root>/roteiro` e GERA as 40 imagens
 * por código (gradiente + ruído com semente — nunca de cor única; nenhum binário no repositório). Os retratos de ANA
 * (e de CAIO) são a MESMA arte (mesma semente, mesmo tamanho) em telas com margens transparentes DIFERENTES: o
 * `--catalogar` acha a arte útil pelo alfa e o palco deve pôr a arte no mesmo lugar em todas as expressões.
 *
 * Só `node:` (sem dependência): o PNG sai de um codificador mínimo (zlib). Quem chama roda o `vnbobo roteiro
 * --catalogar` de verdade depois. Conteúdo inventado: nada de jogo nenhum. Dono: F8.AC.
 */
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';

export const ACEITACAO_DIR = import.meta.dirname;

/** Uma imagem gerada: tela `w`×`h`; `art` = [x, y, l, a] da arte opaca (o resto, transparente); `artSeed` = a arte. */
export interface GeneratedImage {
  readonly w: number;
  readonly h: number;
  readonly seed: number;
  readonly art?: readonly [number, number, number, number];
}

const BG = { w: 960, h: 540 } as const;

/** Arte de ANA (240 × 520) e de CAIO (260 × 540) em telas de margens diferentes. */
const ANA_ART = { w: 240, h: 520, seed: 101 } as const;
const CAIO_ART = { w: 260, h: 540, seed: 202 } as const;

function sprite(
  base: { w: number; h: number; seed: number },
  canvasW: number,
  canvasH: number,
  x: number,
  y: number,
): GeneratedImage {
  return { w: canvasW, h: canvasH, seed: base.seed, art: [x, y, base.w, base.h] };
}

/** As 40 imagens do roteiro de aceitação (alias → como gerar). */
export const IMAGES: Readonly<Record<string, GeneratedImage>> = (() => {
  const out: Record<string, GeneratedImage> = {};
  let seed = 1;
  for (const a of ['fundo_titulo', 'fundo_rua', 'fundo_telhado', 'fundo_sala', 'fundo_praca', 'fundo_observatorio'])
    out[a] = { ...BG, seed: seed++ };
  out['ana_neutra'] = sprite(ANA_ART, 320, 600, 40, 40);
  out['ana_sorriso'] = sprite(ANA_ART, 420, 640, 140, 90);
  out['ana_surpresa'] = sprite(ANA_ART, 300, 560, 30, 20);
  out['ana_pensativa'] = sprite(ANA_ART, 520, 600, 240, 50);
  out['caio_serio'] = sprite(CAIO_ART, 340, 620, 40, 40);
  out['caio_riso'] = sprite(CAIO_ART, 300, 600, 20, 30);
  out['caio_cansado'] = sprite(CAIO_ART, 460, 640, 160, 70);
  for (let i = 1; i <= 20; i++) out[`tela_${String(i).padStart(2, '0')}`] = { ...BG, seed: 20 + i };
  out['tela_03_suave'] = { ...BG, seed: 61 };
  out['tela_11_suave'] = { ...BG, seed: 62 };
  out['lembranca'] = { ...BG, seed: 63 };
  out['mapa_celeste'] = { w: 600, h: 400, seed: 64 };
  out['clarao'] = { w: 300, h: 300, seed: 65, art: [30, 30, 240, 240] };
  out['estrela'] = { w: 160, h: 160, seed: 66, art: [20, 20, 120, 120] };
  out['lupa'] = { w: 200, h: 200, seed: 67, art: [20, 20, 160, 160] };
  return out;
})();

/** Ruído determinístico por posição (a MESMA arte em qualquer tela). */
function noise(x: number, y: number, seed: number): number {
  let h = (Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ Math.imul(seed, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const b of buf) c = (CRC_TABLE[(c ^ b) & 0xff] as number) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

/** PNG RGBA 8 bits: gradiente + ruído; fora da arte, transparente. */
export function pngOf(img: GeneratedImage): Buffer {
  const { w, h, seed } = img;
  const [ax, ay, aw, ah] = img.art ?? [0, 0, w, h];
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    const row = y * (w * 4 + 1);
    raw[row] = 0;
    for (let x = 0; x < w; x++) {
      const i = row + 1 + x * 4;
      const inside = x >= ax && x < ax + aw && y >= ay && y < ay + ah;
      if (!inside) continue; // transparente (zeros)
      // coordenadas DA ARTE: a mesma arte em telas diferentes tem os mesmos pixels
      const lx = x - ax;
      const ly = y - ay;
      const n = Math.floor(noise(lx, ly, seed) * 48);
      raw[i] = Math.min(255, Math.floor((lx / aw) * 190) + n);
      raw[i + 1] = Math.min(255, Math.floor((ly / ah) * 190) + n);
      raw[i + 2] = (seed * 37 + n) % 256;
      raw[i + 3] = 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 1 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/**
 * Copia o roteiro para `<root>/roteiro` (sem este arquivo) e gera `imagens/` lá dentro. Devolve a pasta do roteiro,
 * a das imagens e a sugestão de pasta do projeto (`<root>/projeto`).
 */
export function aceitacaoWorld(root: string): { folder: string; images: string; project: string } {
  const folder = join(root, 'roteiro');
  cpSync(ACEITACAO_DIR, folder, { recursive: true, filter: (src) => !/\.ts$/.test(src) });
  const images = join(folder, 'imagens');
  mkdirSync(images, { recursive: true });
  for (const [alias, img] of Object.entries(IMAGES)) writeFileSync(join(images, `${alias}.png`), pngOf(img));
  return { folder, images, project: join(root, 'projeto') };
}

// ---------------------------------------------------------------------------------------------------------------
// O que o roteiro (ROTEIRO v0.3) ainda não diz: patches do editor ("em migração", FORMATO §11.2) que o gerador
// REAPLICA a cada geração — título desenhado, aviso de conteúdo, telas de botões sem "tocar em qualquer lugar" e com
// a ordem do teclado, e as 2 imagens sensíveis com a versão suave.
// ---------------------------------------------------------------------------------------------------------------

/** Aviso de conteúdo (inventado) do capítulo 3. */
export const CONTENT_WARNING = 'Este capítulo tem clarões e tremores na tela.';
/** Telas cheias marcadas como sensíveis → a versão suave. */
export const SENSITIVE: Readonly<Record<string, string>> = { tela_03: 'tela_03_suave', tela_11: 'tela_11_suave' };

interface MiniObject {
  id: string;
  kind: string;
  name?: string;
  ui?: boolean;
  on?: { click?: unknown[] };
  image?: { asset: string };
  identity?: string;
  children?: MiniObject[];
}
interface MiniSlide {
  id: string;
  objects: MiniObject[];
}
interface MiniProject {
  chapters: { id: string; pauseSlide?: string; sections: { id: string; file: string; slides: string[] }[] }[];
  assets: Record<string, { originalName?: string }>;
}

/** O que os patches de aceitação apontam (IDs do projeto gerado). */
export interface AcceptanceShape {
  readonly title: string;
  readonly gallery: string;
  readonly pause: string;
  /** ID do objeto → alias da tela sensível. */
  readonly sensitive: Readonly<Record<string, string>>;
  /** alias → ID do asset. */
  readonly assets: Readonly<Record<string, string>>;
  /** slide → os botões dele (na ordem). */
  readonly buttons: Readonly<Record<string, readonly string[]>>;
  /** slide (título, galeria, pausa) → nome do botão (`como=`) → ID. */
  readonly named: Readonly<Record<string, Readonly<Record<string, string>>>>;
  /** seção (= cena) → os slides dela, na ordem. */
  readonly sections: Readonly<Record<string, readonly string[]>>;
  /** capítulo → as seções, na ordem. */
  readonly chapters: Readonly<Record<string, readonly string[]>>;
}

const readJson = <T>(p: string): T => JSON.parse(readFileSync(p, 'utf8')) as T;

export function acceptanceShape(projectDir: string): AcceptanceShape {
  const p = readJson<MiniProject>(join(projectDir, 'project.json'));
  const assets: Record<string, string> = {};
  for (const [id, a] of Object.entries(p.assets)) if (a.originalName) assets[a.originalName.replace(/\.png$/, '')] = id;
  const slides = new Map<string, MiniSlide>();
  const firstOf: Record<string, string> = {};
  const sections: Record<string, string[]> = {};
  const chapters: Record<string, string[]> = {};
  for (const ch of p.chapters)
    for (const sec of ch.sections) {
      firstOf[sec.id] = sec.slides[0] as string;
      sections[sec.id] = sec.slides;
      (chapters[ch.id] ??= []).push(sec.id);
      for (const s of readJson<{ slides: MiniSlide[] }>(join(projectDir, sec.file)).slides) slides.set(s.id, s);
    }
  const pause = p.chapters.find((c) => c.pauseSlide)?.pauseSlide as string;
  const buttons: Record<string, string[]> = {};
  const named: Record<string, Record<string, string>> = {};
  for (const id of [firstOf['titulo'] as string, firstOf['galeria'] as string, pause]) {
    const objs = slides.get(id)?.objects ?? [];
    buttons[id] = objs.filter((o) => o.ui && o.on?.click?.length).map((o) => o.id);
    named[id] = Object.fromEntries(objs.filter((o) => o.name).map((o) => [o.name as string, o.id]));
  }
  const sensitive: Record<string, string> = {};
  for (const s of slides.values())
    for (const o of s.objects)
      if (o.kind === 'image' && o.image && Object.keys(SENSITIVE).some((a) => assets[a] === o.image?.asset))
        sensitive[o.id] = Object.keys(SENSITIVE).find((a) => assets[a] === o.image?.asset) as string;
  return {
    title: firstOf['titulo'] as string,
    gallery: firstOf['galeria'] as string,
    pause,
    sensitive,
    assets,
    buttons,
    named,
    sections,
    chapters,
  };
}

/** `patches/editor.json` da aceitação (o gerador reaplica a cada geração). */
export function acceptancePatches(projectDir: string): unknown {
  const shape = acceptanceShape(projectDir);
  const p = readJson<MiniProject>(join(projectDir, 'project.json'));
  const cap3 = p.chapters.findIndex((c) => c.id === 'cap3');
  const patches: unknown[] = [
    {
      id: 'aceitacao-titulo',
      description: 'título desenhado e aviso de conteúdo do capítulo 3',
      target: { kind: 'project' },
      ops: [
        { op: 'set', path: '/titleSlide', value: shape.title },
        { op: 'test', path: `/chapters/${cap3}/id`, value: 'cap3' },
        { op: 'set', path: `/chapters/${cap3}/contentWarning`, value: CONTENT_WARNING },
      ],
    },
  ];
  for (const [slide, items] of Object.entries(shape.buttons))
    patches.push({
      id: `aceitacao-botoes-${slide}`,
      description: 'tela de botões: sem tocar em qualquer lugar, ordem do teclado',
      target: { kind: 'slide', id: slide },
      ops: [
        { op: 'set', path: '/advance', value: { onClick: false } },
        { op: 'set', path: '/choices', value: { items, wrap: true } },
      ],
    });
  // CONTORNO (pedido): o ROTEIRO não marca o capítulo como CONCLUÍDO no fim (nenhum `completeChapter` gerado, nenhuma
  // diretiva), então `unlockWhen: completed("capN")` nunca abriria o seguinte. O último slide de cada capítulo de
  // história ganha o `completeChapter` antes do `next` (o fim) — o que o gerador deveria emitir.
  for (const ch of ['cap1', 'cap2', 'cap3']) {
    const secs = shape.chapters[ch] ?? [];
    const sl = shape.sections[secs[secs.length - 1] as string] ?? [];
    const last = sl[sl.length - 1];
    if (!last) continue;
    patches.push({
      id: `aceitacao-conclui-${ch}`,
      description: `o fim do ${ch} o marca como concluído`,
      target: { kind: 'slide', id: last },
      ops: [
        { op: 'test', path: '/advance/tapActions/0/do', value: 'next' },
        { op: 'set', path: '/advance/tapActions', value: [{ do: 'completeChapter' }, { do: 'next' }] },
      ],
    });
  }
  // CONTORNO (pedido): o ROTEIRO não tem a ação "voltar ao jogo" da pausa desenhada — `acao=voltar` é o `lastViewed`
  // (o último slide visto), que na sobreposição não fecha a pausa. O botão ganha o `resume` do formato (FORMATO §5.6).
  const resume = shape.named[shape.pause]?.['voltar'];
  if (resume)
    patches.push({
      id: 'aceitacao-pausa-voltar',
      description: 'Voltar ao jogo = resume',
      target: { kind: 'object', id: resume },
      ops: [{ op: 'set', path: '/on', value: { click: [{ do: 'resume' }] } }],
    });
  for (const [obj, alias] of Object.entries(shape.sensitive))
    patches.push({
      id: `aceitacao-sensivel-${obj.replace(/[^A-Za-z0-9]/g, '-')}`,
      description: `imagem sensível ${alias} → versão suave`,
      target: { kind: 'object', id: obj },
      ops: [{ op: 'set', path: '/sensitive', value: { alt: shape.assets[SENSITIVE[alias] as string] } }],
    });
  return { format: 'novelo-patches/1', patches };
}

/**
 * Gera o projeto de aceitação em `projectDir` com o `vnbobo roteiro` de verdade (`run` = o `main` da CLI): mundo →
 * `--catalogar` → 1ª geração → `patches/editor.json` → 2ª geração (que reaplica os patches). `extra` vai às duas
 * gerações (ex. `--integrar`).
 */
export async function generateAcceptance(
  root: string,
  projectDir: string,
  run: (args: string[]) => Promise<number>,
  extra: readonly string[] = [],
): Promise<{ folder: string; images: string; ms: { world: number; catalog: number; first: number; second: number } }> {
  const t0 = performance.now();
  const w = aceitacaoWorld(root);
  const t1 = performance.now();
  if ((await run(['roteiro', w.folder, '--catalogar', w.images])) !== 0) throw new Error('--catalogar falhou');
  const t2 = performance.now();
  if ((await run(['roteiro', w.folder, '--dir', projectDir, ...extra])) !== 0) throw new Error('1ª geração falhou');
  const t3 = performance.now();
  mkdirSync(join(projectDir, 'patches'), { recursive: true });
  writeFileSync(
    join(projectDir, 'patches', 'editor.json'),
    `${JSON.stringify(acceptancePatches(projectDir), null, 2)}\n`,
  );
  if ((await run(['roteiro', w.folder, '--dir', projectDir, ...extra])) !== 0) throw new Error('2ª geração falhou');
  const t4 = performance.now();
  return {
    folder: w.folder,
    images: w.images,
    ms: { world: t1 - t0, catalog: t2 - t1, first: t3 - t2, second: t4 - t3 },
  };
}
