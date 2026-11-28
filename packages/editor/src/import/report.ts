/**
 * O RELATÓRIO DA IMPORTAÇÃO como a janela mostra (F7, I2 — PLANO_F7 I2: "avisos por código de `WARNING_CODES` com o
 * texto pt-BR, contagens, clique leva ao slide"). PURO: agrupa o `ImportReport` (o mesmo de `import/report.json`) por
 * código, na ordem erro → aviso → informação e depois pelo número de casos; cada caso guarda o slide (e o objeto) para
 * o clique levar até ele.
 *
 * Dono: I2 (F7).
 */
import {
  WARNING_CODES,
  type ImportReport,
  type ObjectId,
  type Severity,
  type SlideId,
  type WarningCode,
} from '@vnbobo/format';

/**
 * O texto de cada código PARA QUEM NÃO PROGRAMA (W15, achado de produto da AC1: o painel mostrava o catálogo técnico do
 * formato — ".wdp (JPEG XR)… blip", "prstTxWarp", "origin.raw", "Patch", "DECISOES #18c" — a quem importou o .pptm
 * dele). O formato está congelado: o texto técnico continua no `WARNING_CODES` (relatório completo, CLI) e vai na dica.
 * "(nada a fazer)" marca o que é só registro. Todo código do catálogo tem texto aqui (conferido por teste).
 */
export const WARNING_TEXTS: Readonly<Record<WarningCode, string>> = {
  'pkg.partMissing': 'Uma parte do arquivo do PowerPoint está faltando (o arquivo pode estar danificado).',
  'pkg.xmlError': 'Uma parte do arquivo do PowerPoint está ilegível (o arquivo pode estar danificado).',
  'slide.graphicFrame': 'Tabela, gráfico, SmartArt ou objeto incorporado: o VNbobo ainda não mostra (ficou de fora).',
  // W19 (pedido 3 do grupo pipeline): os itens agora são só as perdas reais do mestre/layout, com os nomes
  'slide.placeholder':
    'Parte do Slide Mestre ou do layout (formas, logotipo, aparência de um espaço reservado) que ficou de fora.',
  'geometry.unknownPreset': 'Forma pronta que o VNbobo não conhece: aparece como retângulo.',
  'geometry.customEval': 'Forma livre que não pôde ser calculada: confira o desenho no slide.',
  'fill.pattern': 'Preenchimento com padrão (hachura): aparece parecido, não idêntico.',
  'fill.groupGradient': 'Grupo com gradiente ou imagem: cada parte recebeu o seu (pode ficar um pouco diferente).',
  'fill.backgroundApprox': 'Forma com "preenchimento do fundo do slide": aparece aproximada.',
  'line.gradient': 'Contorno com gradiente: aparece aproximado.',
  'effect.3d': 'Efeito 3D (bisel, extrusão): o VNbobo ainda não desenha; a forma aparece sem ele.',
  'effect.scene3d': 'Rotação 3D: feita pelo navegador (pode ficar um pouco diferente).',
  'effect.perspectiveShadow': 'Sombra em perspectiva: aparece aproximada (nada a fazer).',
  'effect.unsupported': 'Efeito de forma que o VNbobo ainda não desenha: a forma aparece sem ele.',
  'image.wdpIgnored': 'Efeito de edição de imagem do PowerPoint já aplicado na imagem (nada a fazer).',
  'image.disguisedFormat':
    'Imagem com a extensão trocada (ex.: BMP salvo como .png): o VNbobo usou o formato certo (nada a fazer).',
  'image.colorOpUnsupported': 'Ajuste de cor de imagem que o VNbobo ainda não faz: a imagem aparece sem ele.',
  'image.missing': 'Imagem que não está no arquivo: ficou faltando no slide.',
  'image.vector': 'Imagem WMF/EMF (desenho antigo do Office): o navegador não mostra; troque por uma PNG.',
  'text.fontSubstituted': 'Fonte trocada por uma livre parecida (nada a fazer).',
  'text.fontUnknown': 'Fonte sem substituta conhecida: o texto usa uma fonte comum; confira a aparência.',
  'text.decorativeFont': 'Fonte decorativa sem equivalente livre: confira o texto (pode valer trocar por imagem).',
  'text.symbolFont':
    'Fonte de símbolos (Wingdings, Webdings, Symbol): os símbolos foram trocados pelos equivalentes; confira.',
  'text.3d': 'Texto 3D: aparece sem o efeito 3D.',
  'text.warp': 'WordArt deformado (curvo, ondulado): aparece reto.',
  'text.overflowRisk': 'Texto que pode não caber na caixa com a fonte substituta: confira o slide.',
  'text.dataHidden': 'Texto invisível que guardava um valor do jogo: virou uma variável (nada a fazer).',
  'text.roleAmbiguous': 'Caixa de texto que parece fala de mais de um tipo: confira quem fala (aba Fala).',
  'anim.filterApprox': 'Animação com efeito especial: aparece como esmaecer.',
  'anim.attrUnsupported': 'Animação de algo que o VNbobo ainda não anima: o objeto fica parado.',
  'anim.behaviorUnsupported': 'Tipo de animação que o VNbobo ainda não faz: ficou de fora.',
  'anim.iterateWord': 'Animação palavra por palavra (nada a fazer).',
  'anim.clickInKiosk': 'Animação "ao clicar" num slide que avança sozinho (nada a fazer).',
  'anim.triggerMediaDropped': 'Gatilho de som repetido numa animação interativa: ficou um só (nada a fazer).',
  'anim.targetMissing': 'Animação de um objeto que não existe no slide: ficou de fora.',
  'anim.approx': 'Detalhe de tempo de animação (quicar, repetir, acumular): aparece aproximado.',
  'transition.approx': 'Transição especial: aparece como esmaecer.',
  'transition.sound': 'Som de transição convertido (nada a fazer).',
  'action.macroUnresolved': 'Botão com macro que o VNbobo ainda não sabe fazer: o clique não faz nada no jogo.',
  'action.macroMissing': 'Botão que chama uma macro que não existe (já não funcionava no PowerPoint).',
  'action.badParameter': 'Nome de objeto com um comando inválido: o clique foi ignorado.',
  'action.deadLink': 'Link para um slide que não existe: o clique não leva a lugar nenhum. Corrija no Verificar Jogo.',
  'action.windowsOnly': 'Ação que só existia no Windows/PowerPoint (Discord, registro…): ficou de fora (nada a fazer).',
  'action.external': 'Clique que abria um arquivo ou programa do computador: não funciona num site.',
  'action.sound': 'Som ao clicar convertido (nada a fazer).',
  'action.dropped': 'Clique do original desligado de propósito na importação (nada a fazer).',
  // W19 (fechamento; pedido 2 do grupo pipeline): Zoom com "Voltar ao Zoom" e apresentação personalizada em parte
  'action.approx': 'Link do PowerPoint convertido em parte: confira o caminho no jogo.',
  'data.imageApprox': 'Imagem de uma tabela de dados achada por um nome parecido: confira.',
  'data.file': 'Arquivo de dados do jogo faltando ou com erro: confira os dados importados.',
  'data.ignored': 'Arquivo de save do jogo original deixado de fora de propósito (nada a fazer).',
  'media.external': 'Som ou vídeo que estava fora do arquivo do PowerPoint: ficou faltando.',
  'media.unsupportedFormat': 'Som ou vídeo num formato que o navegador não toca: troque por MP3 ou MP4.',
  'control.activex': 'Controle do PowerPoint (caixa de texto, botão) convertido.',
  // W19 (fechamento; pedido 10 do grupo pipeline): cobre também o rótulo ActiveX que entra SEM o texto
  'control.unsupported': 'Controle do PowerPoint (ou o texto dele) que ficou de fora.',
  'cleanup.removed': 'Objeto técnico do PowerPoint (temporizador, marcador) removido (nada a fazer).',
  'privacy.altText': 'Texto alternativo que mostrava uma pasta do seu computador: removido (privacidade).',
  'privacy.draftDropped': 'Slide oculto que nenhum caminho alcança (rascunho): deixado de fora.',
  'project.integrity': 'Referência a algo que ficou de fora da importação: confira no Verificar Jogo.',
  'patch.applied': 'Correção guardada aplicada de novo (nada a fazer).',
  'patch.targetLost': 'Correção guardada que não achou mais o seu lugar (o PowerPoint mudou): confira.',
  'patch.testFailed': 'Correção guardada não aplicada (o slide mudou desde então): confira.',
  'patch.convertedChanged': 'Correção guardada aplicada, mas a importação mudou desde então: confira se ficou certo.',
  'vba.parse': 'Trecho de macro que não pôde ser lido: o que ele fazia não entrou no jogo.',
};

/** "1 aviso" / "2 avisos" (com o número no formato pt-BR). */
export function countText(n: number, one: string, many: string): string {
  return `${n.toLocaleString('pt-BR')} ${n === 1 ? one : many}`;
}

/** O gatilho do PowerPoint em português ("click" → "ao clicar"). */
const TRIGGER_TEXT: Record<string, string> = {
  click: 'ao clicar',
  hover: 'ao passar o mouse',
  mouseover: 'ao passar o mouse',
  mouseOver: 'ao passar o mouse',
};

/** Reescritas do texto TÉCNICO de um caso do importador para quem não programa, por código (W17, AMIGO-09). */
const LAY_ITEMS: Readonly<Record<string, (m: string) => string | null>> = {
  'action.macroUnresolved': (m) => {
    const x = /^macro (\S+) \((\w+)\) sem regra no perfil .*$/.exec(m);
    if (!x) return null;
    const when = TRIGGER_TEXT[x[2] as string];
    return `o botão chama a macro ${x[1]}${when ? ` ${when}` : ''}, que o VNbobo ainda não sabe fazer`;
  },
  'action.macroMissing': (m) => {
    const x = /^macro (\S+) \((\w+)\) não existe no VBA.*$/.exec(m);
    return x ? `o botão chama a macro ${x[1]}, que não existe no arquivo (já não funcionava no PowerPoint)` : null;
  },
};

/**
 * O texto de UM caso do relatório para quem não programa (W17, AMIGO-09): "macro Avancar (click) sem regra no perfil
 * generic" → "o botão chama a macro Avancar ao clicar, que o VNbobo ainda não sabe fazer". Sem reescrita conhecida, o
 * texto do importador (o técnico continua na dica — `ReportItem.technical` — e no relatório técnico completo).
 */
export function layItemText(code: string, message: string): string {
  return LAY_ITEMS[code]?.(message) ?? message;
}

export interface ReportItem {
  message: string;
  /** O texto técnico do importador (quando `message` é a reescrita leiga). */
  technical?: string;
  slideId?: SlideId;
  objectId?: ObjectId;
  chapter?: string;
}

export interface ReportGroup {
  code: string;
  severity: Severity;
  /** Texto para quem não programa (`WARNING_TEXTS`); sem ele, o do catálogo; código desconhecido = o próprio código. */
  description: string;
  /** O texto técnico do catálogo (`WARNING_CODES`), para a dica. */
  technical: string;
  count: number;
  items: ReportItem[];
}

export interface ReportSummary {
  chapters: { id: string; file: string; slides: number; hidden: number }[];
  slides: number;
  /** Mídia depois do "mesmo arquivo = um asset" (bytes) e por tipo. */
  mediaBytes: number;
  assets: number;
  errors: number;
  warnings: number;
  infos: number;
  /** Macros do PowerPoint sem regra (viraram ação "não suportada"). */
  unresolvedMacros: number;
  /** Referências que não resolveram (slide, asset, forma, expressão). */
  unresolved: number;
  /** Correções (`patches/`) — aplicadas / perdidas / puladas. */
  patches: { applied: number; lost: number; skipped: number };
  durationMs: number;
}

const ORDER: Record<Severity, number> = { error: 0, warn: 1, info: 2 };

/** Casos guardados por código (o resto entra só na contagem). */
export const ITEMS_PER_GROUP = 200;

export function reportGroups(report: Pick<ImportReport, 'warnings'>): ReportGroup[] {
  const groups = new Map<string, ReportGroup>();
  for (const w of report.warnings) {
    let g = groups.get(w.code);
    if (!g) {
      const known = (WARNING_CODES as Record<string, { severity: Severity; description: string }>)[w.code];
      const technical = known?.description ?? w.code;
      const lay = (WARNING_TEXTS as Record<string, string>)[w.code];
      g = { code: w.code, severity: w.severity, description: lay ?? technical, technical, count: 0, items: [] };
      groups.set(w.code, g);
    }
    // a pior severidade do código manda no grupo
    if (ORDER[w.severity] < ORDER[g.severity]) g.severity = w.severity;
    g.count++;
    if (g.items.length < ITEMS_PER_GROUP)
      g.items.push({
        message: layItemText(w.code, w.message),
        ...(layItemText(w.code, w.message) !== w.message ? { technical: w.message } : {}),
        ...(w.slideId ? { slideId: w.slideId } : {}),
        ...(w.objectId ? { objectId: w.objectId } : {}),
        ...(w.chapter ? { chapter: w.chapter } : {}),
      });
  }
  return [...groups.values()].sort(
    (a, b) => ORDER[a.severity] - ORDER[b.severity] || b.count - a.count || a.code.localeCompare(b.code),
  );
}

export function reportSummary(report: ImportReport): ReportSummary {
  let errors = 0;
  let warnings = 0;
  let infos = 0;
  for (const w of report.warnings) {
    if (w.severity === 'error') errors++;
    else if (w.severity === 'warn') warnings++;
    else infos++;
  }
  const patches = { applied: 0, lost: 0, skipped: 0 };
  for (const p of report.patches ?? []) patches[p.status]++;
  const assets = Object.values(report.weight.byKind).reduce((n, k) => n + (k?.count ?? 0), 0);
  return {
    chapters: report.chapters.map((c) => ({ id: c.id, file: c.file, slides: c.slides, hidden: c.hidden })),
    slides: report.chapters.reduce((n, c) => n + c.slides, 0),
    mediaBytes: report.weight.mediaBytes,
    assets,
    errors,
    warnings,
    infos,
    unresolvedMacros: report.macros.filter((m) => m.resolved < m.count).length,
    unresolved: report.unresolved.length,
    patches,
    durationMs: report.durationMs,
  };
}

/** "12,3 MB". */
export function formatMB(bytes: number): string {
  return `${(bytes / 1024 / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 1, minimumFractionDigits: 1 })} MB`;
}

export const SEVERITY_LABEL: Record<Severity, string> = { error: 'Erro', warn: 'Aviso', info: 'Informação' };
