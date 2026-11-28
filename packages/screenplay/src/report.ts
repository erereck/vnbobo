/**
 * Relatórios (`--relatorio`, F8_DESENHO §3.9; ROTEIRO.md §11.4): `cenas.csv`, `imagens.json`, `menus.json`. Nomes de
 * coluna genéricos; o projeto do usuário converte no formato que quiser. Determinístico. Dono: F8.03a.
 */
import { serializeDocument } from '@vnbobo/format';
import type { CompileResult } from './compile.ts';

/** Nome do arquivo → conteúdo (texto). */
export type ScreenplayReports = Readonly<Record<string, string>>;

const csvCell = (v: string | number): string => {
  const s = String(v);
  return /[",;\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function buildReports(result: CompileResult): ScreenplayReports {
  const header = [
    'cena',
    'capitulo',
    'ordem',
    'secao',
    'arquivo',
    'primeiro_slide',
    'ultimo_slide',
    'falas',
    'narracoes',
    'passos',
    'menus',
    'palavras',
    'maior_sequencia_sem_interacao',
    'imagens',
    'meta',
  ];
  const rows = result.scenes.map((s) =>
    [
      s.id,
      s.chapter,
      s.order,
      s.section,
      s.file,
      s.slides[0] ?? '',
      s.slides[s.slides.length - 1] ?? '',
      s.counts.falas,
      s.counts.narracoes,
      s.counts.passos,
      s.counts.menus,
      s.words,
      s.longestRun,
      s.images.join(' '),
      Object.keys(s.meta).length ? JSON.stringify(Object.fromEntries(Object.entries(s.meta).sort())) : '',
    ]
      .map(csvCell)
      .join(','),
  );
  const cenas = `${[header.join(','), ...rows].join('\n')}\n`;
  const usedBy = new Map<string, string[]>();
  const over = new Map<string, number>();
  for (const s of result.scenes) {
    for (const a of s.images) usedBy.set(a, [...(usedBy.get(a) ?? []), s.id]);
    for (const [a, n] of Object.entries(s.boxesOverFullscreen)) over.set(a, (over.get(a) ?? 0) + n);
  }
  const imagens: Record<string, unknown> = {};
  for (const alias of Object.keys(result.assets).sort()) {
    const a = result.assets[alias];
    if (!a) continue;
    imagens[alias] = {
      asset: a.id,
      arquivo: a.image.file ?? null,
      sha256: a.image.sha256 ?? null,
      cenas: usedBy.get(alias) ?? [],
      ...(over.has(alias) ? { caixasSobreTela: over.get(alias) } : {}),
    };
  }
  const menus = result.scenes.flatMap((s) =>
    s.menus.map((m) => ({
      cena: s.id,
      slide: m.slide,
      pergunta: m.pergunta,
      opcoes: m.opcoes,
      ...(m.tipo !== undefined ? { tipo: m.tipo } : {}),
      ...(m.rotulo !== undefined ? { rotulo: m.rotulo } : {}),
    })),
  );
  return {
    'cenas.csv': cenas,
    'imagens.json': serializeDocument({ formato: 'roteiro-imagens/1', imagens }),
    'menus.json': serializeDocument({ formato: 'roteiro-menus/1', menus }),
  };
}
