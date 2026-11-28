/**
 * Travamento de IDs, IDs provisórios e alinhamento (F8_DESENHO §3.5; ROTEIRO.md §8). Puro. Dono: F8.03a.
 *
 * - Caixas: alinhadas ao travamento por âncora e por diferença (LCS sobre falante + hash do texto normalizado); num
 *   trecho alterado do MESMO tamanho, a substituição 1:1 (mesmo falante) mantém o ID — a caixa EDITADA no mesmo
 *   lugar não perde o "já lido"; num trecho de tamanhos diferentes, ninguém herda (correção final da F8.03a).
 * - Passos, objetos e opções: por chave.
 * - ID provisório = SHA-256(cena, tipo, chave) → 26 caracteres do alfabeto do ULID: o MESMO que a integração grava.
 */
import { sha256Hex } from '@vnbobo/format';

/** Uma caixa do travamento, na ordem da cena. */
export interface LockedBox {
  readonly chave: string;
  readonly falante: string;
  readonly hashTexto: string;
  readonly id: string;
}

/** `<cena>.ids.json` (§3.5). */
export interface SceneIdLock {
  readonly versao: number;
  readonly cena: string;
  readonly caixas: readonly LockedBox[];
  readonly passos: Readonly<Record<string, string>>;
  readonly objetos: Readonly<Record<string, string>>;
  readonly opcoes: Readonly<Record<string, string>>;
  /** Acumulados (a→b, b→c vira a→c). */
  readonly redirects: Readonly<Record<string, string>>;
}

export const LOCK_VERSION = 1;

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** 26 caracteres Crockford a partir de um hex (130 bits; o 1º caractere fica em 0..7, como num ULID). */
export function ulidFromHex(hex: string): string {
  let bits = '';
  for (const c of hex.slice(0, 33)) bits += parseInt(c, 16).toString(2).padStart(4, '0');
  bits = `00${bits}`.slice(0, 130);
  let out = '';
  for (let i = 0; i < 130; i += 5) out += CROCKFORD[parseInt(bits.slice(i, i + 5), 2)] as string;
  return out;
}

/** ID provisório determinístico de uma chave nova (cena + chave → ULID com o alfabeto do formato). */
export function provisionalId(scene: string, key: string): string {
  return ulidFromHex(sha256Hex(`vnbobo-roteiro\u0000${scene}\u0000${key}`));
}

/** Uma caixa nova a alinhar. */
export interface BoxKey {
  readonly speaker: string;
  readonly hash: string;
  readonly anchor?: string;
}

export interface BoxAlignment {
  /** Para cada caixa nova, o ID travado que ela herda (ou `null` = nova). */
  readonly ids: readonly (string | null)[];
  /** Caixas do travamento que sumiram (índices em `lock`). */
  readonly deleted: readonly number[];
  /** Para cada caixa do travamento que sobrou, o índice da caixa nova (ou -1). */
  readonly lockToNew: readonly number[];
  /**
   * Para cada caixa APAGADA num trecho alterado que tem caixas novas, o índice da nova que a substitui no mesmo lugar
   * (o alvo do redirect); -1 = apagada sem substituta (o redirect vai para a vizinha que ficou).
   */
  readonly replacedBy: readonly number[];
}

const same = (a: { falante: string; hashTexto: string }, b: BoxKey): boolean =>
  a.falante === b.speaker && a.hashTexto === b.hash;

/** LCS por programação dinâmica (meio pequeno) ou guloso por chave única (meio grande). Devolve pares [i, j]. */
function lcsPairs<A, B>(
  a: readonly A[],
  b: readonly B[],
  eq: (x: A, y: B) => boolean,
  keyA: (x: A) => string,
  keyB: (y: B) => string,
): [number, number][] {
  const n = a.length;
  const m = b.length;
  if (n === 0 || m === 0) return [];
  if (n * m <= 4_000_000) {
    const w = m + 1;
    const dp = new Int32Array((n + 1) * w);
    for (let i = n - 1; i >= 0; i--)
      for (let j = m - 1; j >= 0; j--)
        dp[i * w + j] = eq(a[i] as A, b[j] as B)
          ? (dp[(i + 1) * w + j + 1] as number) + 1
          : Math.max(dp[(i + 1) * w + j] as number, dp[i * w + j + 1] as number);
    const pairs: [number, number][] = [];
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (eq(a[i] as A, b[j] as B)) {
        pairs.push([i, j]);
        i++;
        j++;
      } else if ((dp[(i + 1) * w + j] as number) >= (dp[i * w + j + 1] as number)) i++;
      else j++;
    }
    return pairs;
  }
  // guloso: chaves que aparecem uma vez dos dois lados, em ordem crescente (paciência simplificada)
  const countA = new Map<string, number>();
  const countB = new Map<string, number>();
  for (const x of a) countA.set(keyA(x), (countA.get(keyA(x)) ?? 0) + 1);
  for (const y of b) countB.set(keyB(y), (countB.get(keyB(y)) ?? 0) + 1);
  const posB = new Map<string, number>();
  b.forEach((y, j) => {
    if (countB.get(keyB(y)) === 1) posB.set(keyB(y), j);
  });
  const pairs: [number, number][] = [];
  let last = -1;
  a.forEach((x, i) => {
    const k = keyA(x);
    if (countA.get(k) !== 1) return;
    const j = posB.get(k);
    if (j !== undefined && j > last) {
      pairs.push([i, j]);
      last = j;
    }
  });
  return pairs;
}

/** Alinha as caixas novas às do travamento (§3.5). */
export function alignBoxes(lock: readonly LockedBox[], boxes: readonly BoxKey[]): BoxAlignment {
  const ids: (string | null)[] = boxes.map(() => null);
  const lockToNew: number[] = lock.map(() => -1);
  // 1) âncoras
  const byAnchor = new Map<string, number>();
  lock.forEach((b, i) => {
    if (b.chave.startsWith('^')) byAnchor.set(b.chave.slice(1), i);
  });
  boxes.forEach((b, j) => {
    if (!b.anchor) return;
    const i = byAnchor.get(b.anchor);
    if (i !== undefined && lockToNew[i] === -1) {
      ids[j] = (lock[i] as LockedBox).id;
      lockToNew[i] = j;
    }
  });
  // 2) LCS no resto (pula as caixas travadas por âncora dos dois lados)
  const restA = lock
    .map((_, i) => i)
    .filter((i) => lockToNew[i] === -1 && !(lock[i] as LockedBox).chave.startsWith('^'));
  const restB = boxes.map((_, j) => j).filter((j) => ids[j] === null && !boxes[j]?.anchor);
  const keyA = (i: number): string => `${(lock[i] as LockedBox).falante}\u0000${(lock[i] as LockedBox).hashTexto}`;
  const keyB = (j: number): string => `${(boxes[j] as BoxKey).speaker}\u0000${(boxes[j] as BoxKey).hash}`;
  // corta prefixo e sufixo iguais (o caso comum: poucas mudanças)
  let pre = 0;
  while (
    pre < restA.length &&
    pre < restB.length &&
    same(lock[restA[pre] as number] as LockedBox, boxes[restB[pre] as number] as BoxKey)
  )
    pre++;
  let suf = 0;
  while (
    suf < restA.length - pre &&
    suf < restB.length - pre &&
    same(
      lock[restA[restA.length - 1 - suf] as number] as LockedBox,
      boxes[restB[restB.length - 1 - suf] as number] as BoxKey,
    )
  )
    suf++;
  const midA = restA.slice(pre, restA.length - suf);
  const midB = restB.slice(pre, restB.length - suf);
  const pairs: [number, number][] = [];
  for (let k = 0; k < pre; k++) pairs.push([restA[k] as number, restB[k] as number]);
  const mid = lcsPairs(midA, midB, (i, j) => same(lock[i] as LockedBox, boxes[j] as BoxKey), keyA, keyB);
  // trechos alterados entre os pares do meio (F8_DESENHO §3.5): só num trecho do MESMO tamanho dos dois lados há
  // substituição 1:1 — a caixa editada no mesmo lugar (mesmo falante) mantém o ID; falante trocado = caixa nova. Num
  // trecho de tamanhos DIFERENTES (inserção ou remoção junto de uma edição) ninguém herda: sem o texto antigo (o
  // travamento só tem o hash), não dá para saber qual nova é a editada, e herdar errado faria o Pular passar por
  // texto não lido. A apagada de um trecho com caixas novas é redirecionada para a nova do mesmo lugar (a da mesma
  // posição num trecho do mesmo tamanho; a 1ª do trecho nos outros) — o save feito ali retoma no começo da mudança.
  const replacedBy: number[] = lock.map(() => -1);
  const gapPairs = (ga: number[], gb: number[]): void => {
    if (ga.length === 0 || gb.length === 0) return;
    if (ga.length === gb.length) {
      ga.forEach((i, k) => {
        const j = gb[k] as number;
        if ((lock[i] as LockedBox).falante === (boxes[j] as BoxKey).speaker) pairs.push([i, j]);
        else replacedBy[i] = j;
      });
      return;
    }
    for (const i of ga) replacedBy[i] = gb[0] as number;
  };
  let ia = 0;
  let ib = 0;
  for (const [x, y] of mid) {
    gapPairs(midA.slice(ia, x), midB.slice(ib, y));
    pairs.push([midA[x] as number, midB[y] as number]);
    ia = x + 1;
    ib = y + 1;
  }
  gapPairs(midA.slice(ia), midB.slice(ib));
  for (let k = suf; k > 0; k--) pairs.push([restA[restA.length - k] as number, restB[restB.length - k] as number]);
  for (const [i, j] of pairs) {
    ids[j] = (lock[i] as LockedBox).id;
    lockToNew[i] = j;
  }
  const deleted = lock.map((_, i) => i).filter((i) => lockToNew[i] === -1);
  return { ids, deleted, lockToNew, replacedBy };
}

/** Junta redirects e colapsa as cadeias (a→b, b→c vira a→c); laços e alvos que são origem de si mesmos saem. */
export function collapseRedirects(map: Readonly<Record<string, string>>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const from of Object.keys(map).sort()) {
    let to = map[from] as string;
    const seen = new Set([from]);
    let cycle = false;
    while (Object.hasOwn(map, to)) {
      if (seen.has(to)) {
        cycle = true;
        break;
      }
      seen.add(to);
      to = map[to] as string;
    }
    if (!cycle && to !== from) out[from] = to;
  }
  return out;
}

/** Travamento vazio de uma cena. */
export function emptyLock(scene: string): SceneIdLock {
  return { versao: LOCK_VERSION, cena: scene, caixas: [], passos: {}, objetos: {}, opcoes: {}, redirects: {} };
}

/** Confere a forma de um `<cena>.ids.json` lido do disco. */
export function readLock(json: unknown, scene: string): SceneIdLock | string {
  if (!json || typeof json !== 'object') return 'travamento ilegível';
  const j = json as Record<string, unknown>;
  if (j['versao'] !== LOCK_VERSION) return `versão de travamento desconhecida (${JSON.stringify(j['versao'])})`;
  if (j['cena'] !== scene) return `o travamento é da cena "${String(j['cena'])}", não de "${scene}"`;
  const rec = (v: unknown): Record<string, string> =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? (Object.fromEntries(
          Object.entries(v as Record<string, unknown>).filter(([, x]) => typeof x === 'string'),
        ) as Record<string, string>)
      : {};
  const caixas = Array.isArray(j['caixas'])
    ? (j['caixas'] as unknown[]).filter(
        (b): b is LockedBox =>
          !!b &&
          typeof b === 'object' &&
          typeof (b as LockedBox).id === 'string' &&
          typeof (b as LockedBox).falante === 'string' &&
          typeof (b as LockedBox).hashTexto === 'string' &&
          typeof (b as LockedBox).chave === 'string',
      )
    : [];
  return {
    versao: LOCK_VERSION,
    cena: scene,
    caixas,
    passos: rec(j['passos']),
    objetos: rec(j['objetos']),
    opcoes: rec(j['opcoes']),
    redirects: rec(j['redirects']),
  };
}

/** O rótulo de uma chave de passo (`<rótulo>|<assinatura>|<ordinal>`; o começo da cena = `''`). `null` = outra chave. */
export function stepKeyLabel(key: string): string | null {
  const i = key.indexOf('|');
  return i < 0 ? null : key.slice(0, i);
}

/**
 * ROTEIRO v0.7 (PE39, correção declarada): passos SEM chave no travamento herdam o ID de uma chave ÓRFÃ (travada e
 * não usada nesta geração) do MESMO rótulo — 1:1 na ordem, e só quando o rótulo tem tantas órfãs quantos passos sem
 * chave (o caso de trocar o tipo do passo, `@espera` → `@clique botoes`, ou de acrescentar um objeto à página: a
 * assinatura muda e a chave inteira também). Contagens diferentes = ninguém herda (não dá para saber quem é quem).
 * Nenhum ID que hoje casa pela chave exata muda: só os que ganhariam um ID novo. O ID herdado não pode estar em uso.
 *
 * `newcomers`: as chaves dos passos sem chave no travamento, na ordem da cena. `lockSteps`: o `passos` do travamento
 * (na ordem gravada — a da cena na geração que o gravou). `usedKeys`: as chaves que casaram exatamente. `inUse`: IDs
 * já dados nesta cena. Devolve chave nova → ID herdado.
 */
export function inheritOrphanSteps(
  lockSteps: Readonly<Record<string, string>>,
  usedKeys: ReadonlySet<string>,
  newcomers: readonly string[],
  inUse: ReadonlySet<string>,
): Map<string, string> {
  const out = new Map<string, string>();
  if (newcomers.length === 0) return out;
  const orphans = new Map<string, string[]>();
  for (const [key, id] of Object.entries(lockSteps)) {
    if (usedKeys.has(key) || inUse.has(id)) continue;
    const label = stepKeyLabel(key);
    if (label === null) continue;
    const list = orphans.get(label) ?? [];
    list.push(id);
    orphans.set(label, list);
  }
  if (orphans.size === 0) return out;
  const fresh = new Map<string, string[]>();
  for (const key of newcomers) {
    const label = stepKeyLabel(key);
    if (label === null) continue;
    const list = fresh.get(label) ?? [];
    list.push(key);
    fresh.set(label, list);
  }
  for (const [label, keys] of fresh) {
    const ids = orphans.get(label);
    if (!ids || ids.length !== keys.length) continue;
    keys.forEach((key, i) => out.set(key, ids[i] as string));
  }
  return out;
}
