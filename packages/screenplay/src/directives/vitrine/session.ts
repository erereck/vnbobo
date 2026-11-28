/**
 * Estado da vitrine durante UMA compilação (F8.03d; `docs/ROTEIRO_VITRINE.md` §2). As diretivas e os atributos da
 * vitrine compilam pelo contrato de extensão (`extension.ts`) para itens do palco e efeitos; o que o palco do núcleo
 * não sabe dizer (hotspot, controle, sobreposição de cor, operações de cor, recorte, parâmetros extras da transição,
 * posição do menu, iteração por letra) fica anotado AQUI, pela identidade do item ou pela posição no arquivo, e o
 * pós-passo `finalizeVitrine` (`finalize.ts`) aplica no projeto compilado. Puro. Dono: F8.03d.
 *
 * A sessão de uma compilação chega à extensão por `CompileInput.data.vitrine` (o que `compileVitrine` faz). Sem ela
 * (o compilador chamado direto com o registro da vitrine), vale a sessão AMBIENTE do módulo, que o `finalizeVitrine`
 * consome e zera — a compilação é síncrona, então nada de outra compilação se mistura. Pedido à F8.03a-fix: um gancho
 * de pós-compilação com a sessão por compilação no contrato de extensão (`CONTRACT.md`, F8.03d, Pedidos).
 */
import type { ColorOp, Fill, Insets, Iterate, MeterControl, Rect, Transition } from '@vnbobo/format';
import type { CompileContext } from '../../extension.ts';
import type { SourceLocation } from '../../types.ts';

/** O que o pós-passo faz com o objeto de uma identidade da vitrine. */
export type ItemSpec =
  | {
      /** Ponto clicável (`@alvo`): aro discreto (ou hotspot puro com `aro=nao`) que entra nas `choices` do slide. */
      readonly type: 'alvo';
      readonly ring: boolean;
      /** Caixa do alvo de toque (pt do palco), para o aviso de alvos sobrepostos. */
      readonly box: Rect;
      readonly at: SourceLocation;
    }
  | {
      /** Saída explícita do `@alvo sair`: o botão do núcleo, que entra nas `choices` do slide. */
      readonly type: 'alvoSair';
      readonly box: Rect;
      readonly at: SourceLocation;
    }
  | {
      /** Contador "N de M" dos pontos do slide (`@alvo contador`). */
      readonly type: 'contador';
      readonly at: SourceLocation;
    }
  | {
      /** Sobreposição de cor (`@luz`, `@foco`, a vinheta do `@lampejo`). */
      readonly type: 'veu';
      readonly fill: Fill;
      readonly at: SourceLocation;
    }
  | {
      /** `@quadro`: rótulo com template. */
      readonly type: 'quadro';
      readonly template: string;
      readonly at: SourceLocation;
    }
  | {
      /** `@medidor`: barra/contador da F6. */
      readonly type: 'medidor';
      readonly meter: MeterControl;
      readonly at: SourceLocation;
    }
  | {
      /** Imagem com operações de cor (`@lampejo`) e/ou recorte (`@recorte`). */
      readonly type: 'imagem';
      readonly colorOps?: readonly ColorOp[];
      readonly crop?: Insets;
      readonly at: SourceLocation;
    }
  | {
      /** Texto com cor/tamanho/fonte/rotação próprios (`cor=`, `tamanho=`, `@cartao`, `@carimbo`). */
      readonly type: 'texto';
      readonly color?: string;
      readonly size?: number;
      readonly font?: string;
      readonly bold?: boolean;
      readonly italic?: boolean;
      readonly fill?: Fill;
      readonly line?: { readonly color: string; readonly width: number };
      readonly rot?: number;
      readonly at: SourceLocation;
    };

/** Alteração num slide localizado pela posição de uma diretiva (os quadros `CompileResult.frames` dão o slide). */
export interface SlidePatch {
  readonly scene: string;
  readonly at: SourceLocation;
  readonly kind: 'transicao' | 'iteracao';
  /** `transicao`: campos que completam a transição do PRÓXIMO slide depois da diretiva. */
  readonly transition?: Partial<Pick<Transition, 'dir' | 'throughBlack' | 'morph'>>;
  /** `iteracao`: o efeito de entrada do item no PRÓXIMO slide anda por letra/palavra. */
  readonly identity?: string;
  readonly iterate?: Iterate;
}

export interface VitrineSession {
  readonly items: Map<string, ItemSpec>;
  readonly patches: SlidePatch[];
  /** Contadores de instância por cena e tipo (`<cena>|<tipo>`), para identidades únicas e estáveis na ordem. */
  readonly counters: Map<string, number>;
  /** Deslocamento vertical de personagem (`dy=`), por `<cena>|<identidade>` — o `@move` o mantém. */
  readonly offsets: Map<string, number>;
  /** O item corrente de luz/foco de cada cena (`<cena>|luz`, `<cena>|foco`). */
  readonly current: Map<string, string>;
  /** Grupos nomeados (`@multidao`/`@enxame … como=`): `<cena>|<nome>` → identidades. */
  readonly groups: Map<string, string[]>;
  /** Caixa de antes da 1ª `@camera` de um item (`<cena>|<identidade>`), para o `@camera … volta`. */
  readonly cameras: Map<string, { readonly x: number; readonly y: number; readonly w: number; readonly h: number }>;
}

export function createVitrineSession(): VitrineSession {
  return {
    items: new Map(),
    patches: [],
    counters: new Map(),
    offsets: new Map(),
    current: new Map(),
    groups: new Map(),
    cameras: new Map(),
  };
}

/** Chave de `CompileInput.data` com a sessão da compilação. */
export const VITRINE_DATA_KEY = 'vitrine';

let ambient: VitrineSession | undefined;

const isSession = (v: unknown): v is VitrineSession =>
  typeof v === 'object' && v !== null && (v as VitrineSession).items instanceof Map;

/** A sessão da compilação corrente (a do `data.vitrine`, ou a ambiente). */
export function sessionOf(ctx: CompileContext): VitrineSession {
  const own = ctx.resolve.data(VITRINE_DATA_KEY);
  if (isSession(own)) return own;
  return (ambient ??= createVitrineSession());
}

/** Consome a sessão ambiente (o pós-passo chamado sem sessão explícita). */
export function takeAmbientSession(): VitrineSession {
  const s = ambient ?? createVitrineSession();
  ambient = undefined;
  return s;
}

/** Descarta a sessão ambiente (antes de uma compilação que não vai ao pós-passo). */
export function resetAmbientSession(): void {
  ambient = undefined;
}

/** Próximo número de instância de `tipo` na cena (1, 2, …). */
export function nextInstance(session: VitrineSession, scene: string, tipo: string): number {
  const k = `${scene}|${tipo}`;
  const n = (session.counters.get(k) ?? 0) + 1;
  session.counters.set(k, n);
  return n;
}
