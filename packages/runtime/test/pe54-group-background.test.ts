/**
 * Depois da F8 — PE54 (trilha STAGE do plantão f8m) no runtime: o FUNDO dentro de GRUPOS também segura a revelação.
 * `backgroundAssetIds` anda a árvore com a transformação dos grupos acima (posição, rotação, espelho, `WorldOverride.x/y`)
 * e conta toda imagem VISÍVEL na entrada cuja parte dentro do palco cobre ≥ `LOAD_BACKGROUND_MIN_COVER` (0,95).
 * Visível = o objeto e os grupos acima (mundo por ID > identidade, linhagem; sem mudança no mundo, `hidden` falso e sem
 * `visibleWhen`). Grupo com raster válido = uma imagem. O resultado contém sempre o do PE52 (1º nível).
 * Tudo SINTÉTICO. Os importados (`local/projects`, só leitura, `skipIf`): novo ⊇ antigo em todo slide.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { AssetId, Project, SceneObject, SectionFile, Slide, WorldState } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { RUNTIME_CONFIG } from '../src/core/config.ts';
import { backgroundAssetIds, entryHoldAssetIds } from '../src/dom/game-runtime.ts';

const STAGE = { w: 960, h: 540 };
const BG = 'b0b0b0b0b0b0b0b0';
const BG2 = 'b2b2b2b2b2b2b2b2';
const CHAR = 'c1c1c1c1c1c1c1c1';

function image(id: string, asset: string, x: number, y: number, w: number, h: number, extra: object = {}): SceneObject {
  return { id, name: id, kind: 'image', x, y, w, h, image: { asset }, ...extra } as unknown as SceneObject;
}
function group(id: string, x: number, y: number, w: number, h: number, children: SceneObject[], extra: object = {}) {
  return { id, name: id, kind: 'group', x, y, w, h, children, ...extra } as unknown as SceneObject;
}
const slide = (objects: SceneObject[]): Slide =>
  ({ id: 'demo.s1', objects, background: { type: 'solid', color: '#000000' } }) as unknown as Slide;
const ids = (s: Slide, world?: WorldState | null): string[] => [...backgroundAssetIds(s, STAGE, world)].sort();
const world = (objects: object = {}, identities: object = {}) => ({ objects, identities }) as unknown as WorldState;

/** O grupo "palco": um pouco maior que o slide (para tremer/aproximar), com fundo + personagem dentro. */
const stageGroup = (extra: object = {}, kids?: SceneObject[]) =>
  group(
    'palco',
    -28.8,
    -16.2,
    1017.6,
    572.4,
    kids ?? [image('palco/fundo', BG, 0, 0, 1017.6, 572.4), image('palco/char', CHAR, 360, 60, 300, 500)],
    extra,
  );

describe('PE54 — backgroundAssetIds anda os grupos', () => {
  it('grupo palco (maior que o slide) com o fundo dentro: conta; o personagem não', () => {
    expect(RUNTIME_CONFIG.LOAD_BACKGROUND_MIN_COVER).toBe(0.95);
    expect(ids(slide([stageGroup()]))).toEqual([BG]);
  });

  it('aninhado: grupo dentro de grupo, com as posições somadas', () => {
    const inner = group('in', 10, 10, 960, 540, [image('in/f', BG, 0, 0, 960, 540)]);
    expect(ids(slide([group('out', -10, -10, 980, 560, [inner])]))).toEqual([BG]);
    // deslocado para fora do palco pelo grupo de cima: só ~50 % visível
    const far = group('out', 480, 0, 980, 560, [inner]);
    expect(ids(slide([far]))).toEqual([]);
  });

  it('girado 90° (imagem em pé que o grupo deita) conta; girado 30° não cobre os cantos', () => {
    // 540×960 em pé, centro no centro do palco: girada 90° vira 960×540
    const tall = image('g/f', BG, 0, 0, 540, 960);
    const g90 = group('g', 210, -210, 540, 960, [tall], { rot: 90 });
    expect(ids(slide([g90]))).toEqual([BG]);
    const g30 = group('g', 0, 0, 960, 540, [image('g/f', BG, 0, 0, 960, 540)], { rot: 30 });
    expect(ids(slide([g30]))).toEqual([]);
    // o mesmo 30° numa imagem bem maior (zoom) volta a cobrir
    const big = group('g', -480, -270, 1920, 1080, [image('g/f', BG, 0, 0, 1920, 1080)], { rot: 30 });
    expect(ids(slide([big]))).toEqual([BG]);
  });

  it('espelho do grupo não muda a cobertura', () => {
    expect(ids(slide([stageGroup({ flipH: true, flipV: true })]))).toEqual([BG]);
  });

  it('grupo oculto (hidden) ou escondido pelo mundo: fora; mostrado pelo mundo: dentro', () => {
    expect(ids(slide([stageGroup({ hidden: true })]))).toEqual([]);
    expect(ids(slide([stageGroup()]), world({ palco: { visible: false } }))).toEqual([]);
    expect(ids(slide([stageGroup({ hidden: true })]), world({ palco: { visible: true } }))).toEqual([BG]);
  });

  it('oculto + visível no mesmo lugar (troca de fundo por visibilidade): só o visível', () => {
    const kids = [
      image('palco/f1', BG, 0, 0, 1017.6, 572.4),
      image('palco/f2', BG2, 0, 0, 1017.6, 572.4, { hidden: true }),
    ];
    const s = slide([stageGroup({}, kids)]);
    expect(ids(s)).toEqual([BG]);
    expect(ids(s, world({ 'palco/f1': { visible: false }, 'palco/f2': { visible: true } }))).toEqual([BG2]);
    // as duas visíveis: as duas
    expect(ids(s, world({ 'palco/f2': { visible: true } }))).toEqual([BG, BG2]);
  });

  it('show/hide por IDENTIDADE (e linhagem) vale dentro do grupo', () => {
    const kids = [
      image('palco/f1', BG, 0, 0, 1017.6, 572.4, { identity: 'cenario.dia' }),
      image('palco/f2', BG2, 0, 0, 1017.6, 572.4, { hidden: true, aliases: ['orig.noite'] }),
    ];
    const s = slide([stageGroup({}, kids)]);
    expect(ids(s, world({}, { 'cenario.dia': { visible: false } }))).toEqual([]);
    expect(ids(s, world({ 'orig.noite': { visible: true } }))).toEqual([BG, BG2]);
    // o ID vence a identidade
    expect(ids(s, world({ 'palco/f1': { visible: true } }, { 'cenario.dia': { visible: false } }))).toEqual([BG]);
  });

  it('setImage do mundo e WorldOverride.x/y', () => {
    const s = slide([stageGroup()]);
    expect(ids(s, world({ 'palco/fundo': { image: BG2 } }))).toEqual([BG2]);
    // o grupo empurrado meio palco para a direita pelo mundo: não cobre mais
    expect(ids(s, world({ palco: { x: 480 } }))).toEqual([]);
  });

  it('grupo com raster válido = a imagem do raster (sem descer); raster stale = desce', () => {
    const raster = { asset: BG2, reason: 'manual' };
    expect(ids(slide([stageGroup({ raster })]))).toEqual([BG2]);
    expect(ids(slide([stageGroup({ raster: { ...raster, stale: true } })]))).toEqual([BG]);
    // raster com caixa pequena: não é fundo
    expect(ids(slide([stageGroup({ raster: { ...raster, box: { x: 0, y: 0, w: 100, h: 100 } } })]))).toEqual([]);
  });

  it('visibleWhen sem mudança no mundo NÃO conta (no grupo ou na imagem dentro dele); o mundo mostrando, conta', () => {
    expect(ids(slide([stageGroup({ visibleWhen: 'x > 1' })]))).toEqual([]);
    const kids = [image('palco/f', BG, 0, 0, 1017.6, 572.4, { visibleWhen: 'x > 1' })];
    expect(ids(slide([stageGroup({}, kids)]))).toEqual([]);
    expect(ids(slide([stageGroup({}, kids)]), world({ 'palco/f': { visible: true } }))).toEqual([BG]);
  });

  it('o PE52 continua: Slide.background e imagem de 1º nível', () => {
    const s = { ...slide([image('a', BG2, -10, -10, 980, 560)]), background: { type: 'image', image: { asset: BG } } };
    expect(ids(s as unknown as Slide)).toEqual([BG, BG2]);
  });
});

// ---------------------------------------------------------------------------
// Importados (só leitura; `skipIf` sem eles; mensagens só com IDs e números)
// ---------------------------------------------------------------------------

const PROJECTS = process.env['VNBOBO_PROJECTS_DIR'] ?? resolve(import.meta.dirname, '../../../local/projects');
const GAME_IDS = ['subteste', 'salve', 'jantar'].filter((id) => existsSync(join(PROJECTS, id, 'project.json')));

/** A regra do PE52 (e8f44aa), copiada: `Slide.background` + imagem de 1º nível alinhada. */
function legacy(s: Slide, stage: { w: number; h: number }): Set<AssetId> {
  const out = new Set<AssetId>();
  if (s.background.type === 'image') out.add(s.background.image.asset);
  const area = stage.w * stage.h;
  for (const o of s.objects) {
    if (o.kind !== 'image' || o.hidden) continue;
    const w = Math.min(stage.w, o.x + o.w) - Math.max(0, o.x);
    const h = Math.min(stage.h, o.y + o.h) - Math.max(0, o.y);
    if (w > 0 && h > 0 && (w * h) / area >= 0.95) out.add(o.image.asset);
  }
  return out;
}

describe.skipIf(GAME_IDS.length === 0)('PE54 — importados (local/projects): novo ⊇ antigo', () => {
  for (const id of GAME_IDS) {
    it(`${id}: todo slide contém o fundo de antes; conta os que ganham fundo por grupo`, () => {
      const dir = join(PROJECTS, id);
      const project = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Project;
      let n = 0;
      let gained = 0;
      let held = 0;
      for (const ch of project.chapters)
        for (const sec of ch.sections) {
          const file = JSON.parse(readFileSync(join(dir, sec.file), 'utf8')) as SectionFile;
          for (const s of file.slides) {
            const before = legacy(s, project.stage);
            const after = backgroundAssetIds(s, project.stage, null);
            for (const a of before) expect(after.has(a), s.id).toBe(true);
            if (after.size > before.size) gained++;
            if (entryHoldAssetIds(s, project.stage, null).hold !== null) held++;
            n++;
          }
        }
      expect(n).toBeGreaterThan(0);
      console.log(
        `[PE54] ${id}: ${n} slides, ${gained} ganham fundo por grupo/rotação, ${held} com imagem grande que segura (R1-02)`,
      );
    }, 120_000);
  }
});
