/**
 * Catálogo da galeria **Formas** (Inserir › Ilustrações, Página Inicial › Desenho e Formato da
 * Forma — docs/EDITOR.md §3.2): as categorias e os nomes do PowerPoint em português sobre os presets
 * da `@vnbobo/geometry` (`listPresets`). Os nomes viram o nome-base do objeto novo ("Retângulo 3").
 * Linhas › Forma Livre: Forma / Rabisco usam a ferramenta `draw` (`custom` geometry).
 *
 * Também o desenho do ÍCONE de cada forma (SVG pelo MESMO `resolveGeometry` que o render usa).
 */
import { hasPreset, resolveGeometry } from '@vnbobo/geometry';
import type { InsertStyle } from '../doc/commands/insert.ts';

/** Uma forma da galeria. `draw` = ferramenta de desenho (Forma Livre). */
export interface ShapeSpec {
  /** Preset OOXML (para `draw`, o ícone). */
  preset: string;
  /** Nome do PowerPoint em português (dica e nome-base do objeto). */
  name: string;
  style?: InsertStyle;
  draw?: 'freeform' | 'scribble';
}

export interface ShapeCategory {
  id: string;
  title: string;
  shapes: readonly ShapeSpec[];
}

const S = (preset: string, name: string, extra: Partial<ShapeSpec> = {}): ShapeSpec => ({ preset, name, ...extra });

const CATALOG: readonly ShapeCategory[] = [
  {
    id: 'lines',
    title: 'Linhas',
    shapes: [
      S('line', 'Conector Reto', { style: 'line' }),
      S('straightConnector1', 'Conector de Seta Reta', { style: 'arrow' }),
      S('bentConnector3', 'Conector: Angulado', { style: 'line' }),
      S('curvedConnector3', 'Conector: Curvo', { style: 'line' }),
      S('freeform', 'Forma Livre: Forma', { draw: 'freeform' }),
      S('scribble', 'Forma Livre: Rabisco', { draw: 'scribble' }),
    ],
  },
  {
    id: 'rects',
    title: 'Retângulos',
    shapes: [
      S('rect', 'Retângulo'),
      S('roundRect', 'Retângulo: Cantos Arredondados'),
      S('snip1Rect', 'Retângulo: Canto Único Recortado'),
      S('snip2SameRect', 'Retângulo: Cantos do Mesmo Lado Recortados'),
      S('snip2DiagRect', 'Retângulo: Cantos Diagonais Recortados'),
      S('snipRoundRect', 'Retângulo: Canto Recortado e Arredondado'),
      S('round1Rect', 'Retângulo: Canto Único Arredondado'),
      S('round2SameRect', 'Retângulo: Cantos do Mesmo Lado Arredondados'),
      S('round2DiagRect', 'Retângulo: Cantos Diagonais Arredondados'),
    ],
  },
  {
    id: 'basic',
    title: 'Formas Básicas',
    shapes: [
      S('ellipse', 'Elipse'),
      S('triangle', 'Triângulo Isósceles'),
      S('rtTriangle', 'Triângulo Retângulo'),
      S('parallelogram', 'Paralelogramo'),
      S('trapezoid', 'Trapézio'),
      S('diamond', 'Losango'),
      S('pentagon', 'Pentágono Regular'),
      S('hexagon', 'Hexágono'),
      S('heptagon', 'Heptágono'),
      S('octagon', 'Octógono'),
      S('decagon', 'Decágono'),
      S('dodecagon', 'Dodecágono'),
      S('pie', 'Parcial'),
      S('chord', 'Corda'),
      S('teardrop', 'Lágrima'),
      S('frame', 'Moldura'),
      S('halfFrame', 'Meia Moldura'),
      S('corner', 'Forma em L'),
      S('diagStripe', 'Listra Diagonal'),
      S('plus', 'Cruz'),
      S('plaque', 'Placa'),
      S('can', 'Cilindro'),
      S('cube', 'Cubo'),
      S('bevel', 'Retângulo: Chanfrado'),
      S('donut', 'Círculo: Vazio'),
      S('noSmoking', 'Símbolo "Não"'),
      S('blockArc', 'Arco Sólido'),
      S('foldedCorner', 'Retângulo: Canto Dobrado'),
      S('smileyFace', 'Rosto Feliz'),
      S('heart', 'Coração'),
      S('lightningBolt', 'Raio'),
      S('sun', 'Sol'),
      S('moon', 'Lua'),
      S('cloud', 'Nuvem'),
      S('arc', 'Arco', { style: 'line' }),
      S('bracketPair', 'Colchete Duplo', { style: 'line' }),
      S('bracePair', 'Chave Dupla', { style: 'line' }),
      S('leftBracket', 'Colchete Esquerdo', { style: 'line' }),
      S('rightBracket', 'Colchete Direito', { style: 'line' }),
      S('leftBrace', 'Chave Esquerda', { style: 'line' }),
      S('rightBrace', 'Chave Direita', { style: 'line' }),
    ],
  },
  {
    id: 'arrows',
    title: 'Setas Largas',
    shapes: [
      S('rightArrow', 'Seta: para a Direita'),
      S('leftArrow', 'Seta: para a Esquerda'),
      S('upArrow', 'Seta: para Cima'),
      S('downArrow', 'Seta: para Baixo'),
      S('leftRightArrow', 'Seta: para a Esquerda e para a Direita'),
      S('upDownArrow', 'Seta: para Cima e para Baixo'),
      S('quadArrow', 'Seta: Cruzada'),
      S('leftRightUpArrow', 'Seta: para a Esquerda, para a Direita e para Cima'),
      S('bentArrow', 'Seta: Dobrada'),
      S('uturnArrow', 'Seta: em U'),
      S('leftUpArrow', 'Seta: para a Esquerda e para Cima'),
      S('bentUpArrow', 'Seta: Dobrada para Cima'),
      S('curvedRightArrow', 'Seta: Curvada para a Direita'),
      S('curvedLeftArrow', 'Seta: Curvada para a Esquerda'),
      S('curvedUpArrow', 'Seta: Curvada para Cima'),
      S('curvedDownArrow', 'Seta: Curvada para Baixo'),
      S('stripedRightArrow', 'Seta: Listrada para a Direita'),
      S('notchedRightArrow', 'Seta: Entalhada para a Direita'),
      S('homePlate', 'Seta: Pentágono'),
      S('chevron', 'Seta: Divisa'),
      S('rightArrowCallout', 'Texto Explicativo: Seta para a Direita'),
      S('downArrowCallout', 'Texto Explicativo: Seta para Baixo'),
      S('leftArrowCallout', 'Texto Explicativo: Seta para a Esquerda'),
      S('upArrowCallout', 'Texto Explicativo: Seta para Cima'),
      S('leftRightArrowCallout', 'Texto Explicativo: Seta para a Esquerda e para a Direita'),
      S('quadArrowCallout', 'Texto Explicativo: Seta Cruzada'),
      S('circularArrow', 'Seta: Circular'),
    ],
  },
  {
    id: 'math',
    title: 'Formas de Equação',
    shapes: [
      S('mathPlus', 'Sinal de Adição'),
      S('mathMinus', 'Sinal de Subtração'),
      S('mathMultiply', 'Sinal de Multiplicação'),
      S('mathDivide', 'Sinal de Divisão'),
      S('mathEqual', 'Igual a'),
      S('mathNotEqual', 'Diferente de'),
    ],
  },
  {
    id: 'flowchart',
    title: 'Fluxograma',
    shapes: [
      S('flowChartProcess', 'Fluxograma: Processo'),
      S('flowChartAlternateProcess', 'Fluxograma: Processo Alternativo'),
      S('flowChartDecision', 'Fluxograma: Decisão'),
      S('flowChartInputOutput', 'Fluxograma: Dados'),
      S('flowChartPredefinedProcess', 'Fluxograma: Processo Predefinido'),
      S('flowChartInternalStorage', 'Fluxograma: Armazenamento Interno'),
      S('flowChartDocument', 'Fluxograma: Documento'),
      S('flowChartMultidocument', 'Fluxograma: Vários Documentos'),
      S('flowChartTerminator', 'Fluxograma: Terminação'),
      S('flowChartPreparation', 'Fluxograma: Preparação'),
      S('flowChartManualInput', 'Fluxograma: Entrada Manual'),
      S('flowChartManualOperation', 'Fluxograma: Operação Manual'),
      S('flowChartConnector', 'Fluxograma: Conector'),
      S('flowChartOffpageConnector', 'Fluxograma: Conector Fora de Página'),
      S('flowChartPunchedCard', 'Fluxograma: Cartão'),
      S('flowChartPunchedTape', 'Fluxograma: Fita Perfurada'),
      S('flowChartSummingJunction', 'Fluxograma: Junção de Soma'),
      S('flowChartOr', 'Fluxograma: Ou'),
      S('flowChartCollate', 'Fluxograma: Agrupar'),
      S('flowChartSort', 'Fluxograma: Classificar'),
      S('flowChartExtract', 'Fluxograma: Extrair'),
      S('flowChartMerge', 'Fluxograma: Mesclar'),
      S('flowChartOnlineStorage', 'Fluxograma: Dados Armazenados'),
      S('flowChartDelay', 'Fluxograma: Atraso'),
      S('flowChartMagneticTape', 'Fluxograma: Armazenamento de Acesso Sequencial'),
      S('flowChartMagneticDisk', 'Fluxograma: Disco Magnético'),
      S('flowChartMagneticDrum', 'Fluxograma: Armazenamento de Acesso Direto'),
      S('flowChartDisplay', 'Fluxograma: Exibir'),
    ],
  },
  {
    id: 'stars',
    title: 'Estrelas e Faixas',
    shapes: [
      S('irregularSeal1', 'Explosão: 8 Pontos'),
      S('irregularSeal2', 'Explosão: 14 Pontos'),
      S('star4', 'Estrela: 4 Pontas'),
      S('star5', 'Estrela: 5 Pontas'),
      S('star6', 'Estrela: 6 Pontas'),
      S('star7', 'Estrela: 7 Pontas'),
      S('star8', 'Estrela: 8 Pontas'),
      S('star10', 'Estrela: 10 Pontas'),
      S('star12', 'Estrela: 12 Pontas'),
      S('star16', 'Estrela: 16 Pontas'),
      S('star24', 'Estrela: 24 Pontas'),
      S('star32', 'Estrela: 32 Pontas'),
      S('ribbon2', 'Faixa: Inclinada para Cima'),
      S('ribbon', 'Faixa: Inclinada para Baixo'),
      S('ellipseRibbon2', 'Faixa: Curvada e Inclinada para Cima'),
      S('ellipseRibbon', 'Faixa: Curvada e Inclinada para Baixo'),
      S('verticalScroll', 'Rolagem: Vertical'),
      S('horizontalScroll', 'Rolagem: Horizontal'),
      S('wave', 'Onda'),
      S('doubleWave', 'Onda Dupla'),
    ],
  },
  {
    id: 'callouts',
    title: 'Textos Explicativos',
    shapes: [
      S('wedgeRectCallout', 'Texto Explicativo: Retângulo'),
      S('wedgeRoundRectCallout', 'Texto Explicativo: Retângulo com Cantos Arredondados'),
      S('wedgeEllipseCallout', 'Texto Explicativo: Oval'),
      S('cloudCallout', 'Texto Explicativo: Nuvem'),
      S('borderCallout1', 'Texto Explicativo: Linha'),
      S('borderCallout2', 'Texto Explicativo: Linha Dobrada'),
      S('borderCallout3', 'Texto Explicativo: Linha Dobrada Dupla'),
      S('accentCallout1', 'Texto Explicativo: Linha com Barra de Ênfase'),
      S('accentCallout2', 'Texto Explicativo: Linha Dobrada com Barra de Ênfase'),
      S('accentCallout3', 'Texto Explicativo: Linha Dobrada Dupla com Barra de Ênfase'),
      S('callout1', 'Texto Explicativo: Linha sem Borda'),
      S('callout2', 'Texto Explicativo: Linha Dobrada sem Borda'),
      S('callout3', 'Texto Explicativo: Linha Dobrada Dupla sem Borda'),
      S('accentBorderCallout1', 'Texto Explicativo: Linha com Borda e Barra de Ênfase'),
      S('accentBorderCallout2', 'Texto Explicativo: Linha Dobrada com Borda e Barra de Ênfase'),
      S('accentBorderCallout3', 'Texto Explicativo: Linha Dobrada Dupla com Borda e Barra de Ênfase'),
    ],
  },
  {
    id: 'action',
    title: 'Botões de Ação',
    shapes: [
      S('actionButtonBackPrevious', 'Botão de Ação: Voltar ou Anterior'),
      S('actionButtonForwardNext', 'Botão de Ação: Avançar ou Próximo'),
      S('actionButtonBeginning', 'Botão de Ação: Início'),
      S('actionButtonEnd', 'Botão de Ação: Fim'),
      S('actionButtonHome', 'Botão de Ação: Página Inicial'),
      S('actionButtonInformation', 'Botão de Ação: Informações'),
      S('actionButtonReturn', 'Botão de Ação: Retornar'),
      S('actionButtonMovie', 'Botão de Ação: Filme'),
      S('actionButtonDocument', 'Botão de Ação: Documento'),
      S('actionButtonSound', 'Botão de Ação: Som'),
      S('actionButtonHelp', 'Botão de Ação: Ajuda'),
      S('actionButtonBlank', 'Botão de Ação: Personalizado'),
    ],
  },
];

/** A galeria: as categorias do PowerPoint, só com os presets que a geometria conhece. */
export const SHAPE_CATEGORIES: readonly ShapeCategory[] = CATALOG.map((c) => ({
  ...c,
  shapes: c.shapes.filter((s) => s.draw !== undefined || hasPreset(s.preset)),
}));

const BY_PRESET = new Map<string, ShapeSpec>(
  SHAPE_CATEGORIES.flatMap((c) => c.shapes)
    .filter((s) => !s.draw)
    .map((s) => [s.preset, s] as const),
);

/** Forma do catálogo pelo preset (ou `null`). */
export function shapeSpec(preset: string): ShapeSpec | null {
  return BY_PRESET.get(preset) ?? null;
}

/** Nome do PowerPoint de um preset (o próprio preset se não estiver na galeria). */
export function shapeName(preset: string): string {
  return BY_PRESET.get(preset)?.name ?? preset;
}

/**
 * Caminhos do ícone de uma forma numa caixa `size × size` (o componente desenha com margem:
 * `translate(1.5 1.5)`). Formas que não são preset (Forma Livre) têm o próprio desenho.
 */
export function shapeIconPaths(spec: ShapeSpec, size = 17): { d: string; filled: boolean }[] {
  const s = size;
  if (spec.draw === 'freeform') {
    return [{ d: `M0 ${s}L${s * 0.3} ${s * 0.2}L${s * 0.7} ${s * 0.7}L${s} 0`, filled: false }];
  }
  if (spec.draw === 'scribble') {
    return [
      {
        d: `M0 ${s * 0.7}C${s * 0.2} 0,${s * 0.4} ${s},${s * 0.6} ${s * 0.4}S${s} ${s * 0.2},${s} ${s * 0.6}`,
        filled: false,
      },
    ];
  }
  try {
    const flat = spec.style === 'line' || spec.style === 'arrow';
    return resolveGeometry({ preset: spec.preset }, s, s).paths.map((p) => ({
      d: p.d,
      filled: !flat && p.fill !== 'none',
    }));
  } catch {
    return [{ d: `M0 0h${s}v${s}h${-s}Z`, filled: true }];
  }
}
