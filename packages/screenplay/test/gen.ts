/**
 * Gerador de roteiro SINTÉTICO grande (F8.03a, critérios de escala e de IDs): capítulos, cenas, falas com troca de
 * expressão, telas cheias, escolhas com ramos e condicionais — tudo inventado e determinístico (semente). Os personagens
 * são códigos sem significado (`PA`, `PB`…), o texto sai de um léxico comum e as imagens só existem no catálogo (a CLI
 * gera os PNGs quando precisa). Nada de jogo.
 */
import type { ScreenplayCast, ScreenplayCatalog, ScreenplayConfig, ScreenplaySource } from '../src/index.ts';
import { fakeSha } from './support.ts';

/** PRNG com semente (mulberry32): o mesmo roteiro a cada execução. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const WORDS = (
  'a o de que e do da em um para com uma os no se na por mais as dos como mas ao ele das tem seu sua ou quando muito ' +
  'nos já eu também só pelo pela até isso ela entre depois sem mesmo aos seus quem nas esse eles você essa num nem ' +
  'suas meu minha numa pelos elas qual nós lhe deles essas esses pelas este dele tu te vocês vos lhes meus minhas ' +
  'casa rua tarde manhã noite chuva sol mar rio ponte praça janela porta mesa livro carta caminho tempo dia hora ' +
  'ontem hoje amanhã cedo longe perto azul verde amarelo claro escuro frio quente calmo rápido devagar sempre nunca'
).split(' ');

export interface GenOptions {
  readonly chapters?: number;
  readonly scenesPerChapter?: number;
  readonly boxesPerScene?: number;
  readonly characters?: number;
  readonly expressions?: number;
  readonly backgrounds?: number;
  readonly fullscreens?: number;
  readonly seed?: number;
}

export interface GeneratedScreenplay {
  readonly sources: ScreenplaySource[];
  readonly config: ScreenplayConfig;
  readonly cast: ScreenplayCast;
  readonly catalog: ScreenplayCatalog;
  /** Número de caixas (falas + narrações). */
  readonly boxes: number;
  /** Aliases de imagem do catálogo. */
  readonly images: number;
}

const code = (i: number): string =>
  `P${String.fromCharCode(65 + (i % 26))}${i >= 26 ? String.fromCharCode(65 + Math.floor(i / 26)) : ''}`;

/** Um roteiro grande (padrão: 15 capítulos × 10 cenas × ~67 caixas ≈ 10 mil falas, ~1.500 imagens). */
export function generateScreenplay(o: GenOptions = {}): GeneratedScreenplay {
  const C = o.chapters ?? 15;
  const S = o.scenesPerChapter ?? 10;
  const B = o.boxesPerScene ?? 67;
  const N = o.characters ?? 20;
  const E = o.expressions ?? 55;
  const BG = o.backgrounds ?? 80;
  const CG = o.fullscreens ?? 300;
  const rnd = seeded(o.seed ?? 42);
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)] as T;
  const sentence = (): string => {
    const n = 4 + Math.floor(rnd() * 14);
    const w: string[] = [];
    for (let i = 0; i < n; i++) w.push(pick(WORDS));
    const s = w.join(' ');
    return `${s.charAt(0).toUpperCase()}${s.slice(1)}${pick(['.', '.', '.', '?', '!', '…'])}`;
  };
  const imagens: Record<string, unknown> = {};
  const personagens: Record<string, unknown> = {};
  const codes: string[] = [];
  for (let i = 0; i < N; i++) {
    const c = code(i);
    codes.push(c);
    const sprites: Record<string, string> = {};
    for (let e = 0; e < E; e++) {
      const alias = `${c.toLowerCase()}_base_e${String(e + 1).padStart(2, '0')}`;
      sprites[`base/e${String(e + 1).padStart(2, '0')}`] = alias;
      // margens diferentes por expressão (a arte útil é que manda)
      const mx = 100 + ((e * 37) % 120);
      const my = 40 + ((e * 53) % 90);
      imagens[alias] = {
        arquivo: `img/${alias}.png`,
        sha256: fakeSha(alias),
        largura: 600 + mx * 2,
        altura: 1000 + my,
        alfa: true,
        arteUtil: [mx, my, 600, 1000],
      };
    }
    personagens[c] = { nome: `Pessoa ${c}`, cor: '#888888', arcoPadrao: 'base', sprites };
  }
  for (let i = 1; i <= BG; i++) {
    const a = `fundo_${String(i).padStart(3, '0')}`;
    imagens[a] = { arquivo: `img/${a}.png`, sha256: fakeSha(a), largura: 1920, altura: 1080, alfa: false };
  }
  for (let i = 1; i <= CG; i++) {
    const a = `cg_${String(i).padStart(3, '0')}`;
    imagens[a] = { arquivo: `img/${a}.png`, sha256: fakeSha(a), largura: 1920, altura: 1080, alfa: false };
  }
  const sources: ScreenplaySource[] = [];
  const capitulos: { id: string; titulo: string; cenas: string[] }[] = [];
  let boxes = 0;
  let cg = 0;
  for (let ch = 1; ch <= C; ch++) {
    const cid = `cap${ch}`;
    const cenas: string[] = [];
    for (let sc = 1; sc <= S; sc++) {
      const sid = `c${ch}_cena${String(sc).padStart(2, '0')}`;
      const lines: string[] = [
        `@cena ${sid} titulo="Cena ${sc} do capítulo ${ch}"`,
        `@fundo ${pick(Object.keys(imagens).filter((a) => a.startsWith('fundo_')))} transicao=esmaecer 500`,
      ];
      const onStage: string[] = [];
      const slots = ['esquerda', 'centro', 'direita'];
      const cast = [pick(codes), pick(codes), pick(codes)].filter((x, i, xs) => xs.indexOf(x) === i);
      cast.forEach((c, i) => {
        lines.push(
          `@entra ${c} expr=base/e${String(1 + Math.floor(rnd() * E)).padStart(2, '0')} em=${slots[i] as string}`,
        );
        onStage.push(c);
      });
      let fullOpen = false;
      const menuAt = rnd() < 0.5 ? Math.floor(B / 2) : -1;
      for (let b = 0; b < B; b++) {
        if (b > 0 && b % 30 === 0) {
          if (fullOpen) lines.push('@tela fim transicao=esmaecer 400');
          else lines.push(`@tela cg_${String((cg++ % CG) + 1).padStart(3, '0')} transicao=esmaecer 600`);
          fullOpen = !fullOpen;
        }
        if (b === menuAt) {
          const k = sid.replace(/[^a-z0-9]/g, '');
          lines.push(
            `${pick(onStage)}: ${sentence()}`,
            '@escolha',
            `  * ${sentence()} -> #${k}_a {escolha_${k} = 1}`,
            `  * ${sentence()} -> #${k}_b {escolha_${k} = 2}`,
          );
          lines.push(
            `#${k}_a`,
            `> ${sentence()}`,
            `${pick(onStage)}: ${sentence()}`,
            '@junta',
            `#${k}_b`,
            `> ${sentence()}`,
            '@junta',
          );
          lines.push(`@se escolha_${k} == 2`, `> ${sentence()}`, '@fim');
          boxes += 5;
          continue;
        }
        if (rnd() < 0.25) {
          lines.push(`> ${sentence()}`);
        } else {
          const c = pick(onStage);
          const change = rnd() < 0.33 ? ` (e${String(1 + Math.floor(rnd() * E)).padStart(2, '0')})` : '';
          lines.push(`${c}${change}: ${sentence()}`);
        }
        boxes++;
      }
      sources.push({ name: `${cid}/${sid}.vnr`, text: `${lines.join('\n')}\n` });
      cenas.push(`${cid}/${sid}.vnr`);
    }
    capitulos.push({ id: cid, titulo: `Capítulo ${ch}`, cenas });
  }
  return {
    sources,
    config: { projeto: { id: 'sintetico', titulo: 'Roteiro sintético' }, capitulos } as ScreenplayConfig,
    cast: { personagens } as ScreenplayCast,
    catalog: { formato: 'catalogo/0', imagens } as ScreenplayCatalog,
    boxes,
    images: Object.keys(imagens).length,
  };
}
