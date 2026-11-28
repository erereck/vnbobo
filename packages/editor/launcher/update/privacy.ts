/**
 * Varredura de privacidade das PARTES antes de assinar (PLANO_F7 U1: o `--release` "RECUSA assinar se a
 * varredura de privacidade (L1) achar algo nas partes"). O `@vnbobo/privacy` (L1) ainda não existe: até ele
 * chegar, esta é a varredura MÍNIMA da U1 (pedido no CONTRACT: trocar por `@vnbobo/privacy` quando houver),
 * com o que vazaria de uma máquina de autor para o pacote de todo mundo:
 *
 * - caminho da pasta do usuário (`C:\Users\<nome>`, nas 2 barras, escapado em JS, em `file:///` e em UTF-16, como
 *   os executáveis do Windows guardam texto) e o caminho do repositório (que cobre `…\local\…`);
 * - nomes dos arquivos ORIGINAIS dos jogos (lidos de `local/games.json`, se existir — nunca gravados);
 * - marcador de chave privada (`PRIVATE KEY-----`).
 *
 * O relatório diz o ARQUIVO e o TIPO do achado, nunca o texto achado.
 */
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';

export interface PrivacyNeedle {
  /** Tipo do achado (vai para o relatório). */
  readonly kind: string;
  readonly text: string;
}

export interface PrivacyFinding {
  readonly file: string;
  readonly kind: string;
}

/** As agulhas da máquina de quem gera a versão (`repoRoot` = raiz do repositório). */
export function defaultNeedles(repoRoot: string, home: string = homedir()): PrivacyNeedle[] {
  const out: PrivacyNeedle[] = [];
  const pathForms = (kind: string, p: string): void => {
    const back = p.replace(/\//g, '\\').replace(/\\+$/, '');
    const fwd = back.replace(/\\/g, '/');
    // barras invertidas, barras, escapado em JS/JSON ("C:\\Users\\…"), em URL e em file:///
    for (const t of [back, fwd, back.replace(/\\/g, '\\\\'), encodeURI(fwd), `file:///${encodeURI(fwd)}`])
      out.push({ kind, text: t });
  };
  // a pasta do usuário só pelo trecho `Users\<nome>` (a letra da unidade varia: C:, D:)
  const userTail = home
    .replace(/\//g, '\\')
    .replace(/^[A-Za-z]:/, '')
    .replace(/\\+$/, '');
  if (userTail.split('\\').filter(Boolean).length >= 2) pathForms('caminho da pasta do usuário', userTail);
  // (o caminho do repositório cobre `…\vnbobo\local\…`; o TEXTO "local/projects" aparece nos comentários do código
  // empacotado — documentação, não dado — e ficou de fora: medido, eram os únicos achados no pacote de verdade)
  pathForms('caminho do repositório', repoRoot);
  out.push({ kind: 'chave privada', text: 'PRIVATE KEY-----' });
  const games = join(repoRoot, 'local', 'games.json');
  if (existsSync(games)) {
    try {
      const catalog = JSON.parse(readFileSync(games, 'utf8')) as Record<string, { sources?: { file?: unknown }[] }>;
      for (const g of Object.values(catalog)) {
        if (typeof g !== 'object' || !g || !Array.isArray(g.sources)) continue;
        for (const s of g.sources) {
          const name = typeof s.file === 'string' ? basename(s.file.replace(/\\/g, '/')) : '';
          if (name.length >= 6) out.push({ kind: 'nome de arquivo original de um jogo', text: name });
        }
      }
    } catch {
      // catálogo ilegível: sem esta classe (o L1 cobre de vez)
    }
  }
  return out;
}

/** Procura as agulhas (sem diferenciar maiúsculas; em UTF-8 e UTF-16LE) em cada arquivo das partes. */
export function scanFiles(files: ReadonlyMap<string, Uint8Array>, needles: readonly PrivacyNeedle[]): PrivacyFinding[] {
  const forms = needles.flatMap((n) => {
    const t = n.text.toLowerCase();
    return [
      { kind: n.kind, s: Buffer.from(t, 'utf8').toString('latin1') },
      { kind: n.kind, s: Buffer.from(t, 'utf16le').toString('latin1') },
    ];
  });
  const found: PrivacyFinding[] = [];
  for (const [file, bytes] of files) {
    const hay = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('latin1').toLowerCase();
    const kinds = new Set<string>();
    for (const f of forms) if (!kinds.has(f.kind) && hay.includes(f.s)) kinds.add(f.kind);
    for (const kind of kinds) found.push({ file, kind });
  }
  return found;
}
