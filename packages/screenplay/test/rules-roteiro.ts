/**
 * Roteiro SINTÉTICO das regras de continuidade (F8.03b): seis cenas inventadas (ANA, CAIO, LIA; uma luneta, uma boina,
 * gaivotas), com as violações PLANTADAS marcadas na própria linha:
 *   - `//+ <regra>` = a linha só existe na versão SUJA (a contagem por regra é o número de marcas);
 *   - `//-`         = a linha só existe na versão LIMPA.
 * As palavras e objetos foram conferidos contra o jogo de teste (contagem 0 — `CONTRACT.md`, F8.03b). Nada de jogo.
 */
import { fakeSha } from './support.ts';
import type { LayoutDef } from '@vnbobo/format';
import {
  defaultLayout,
  type ScreenplayCast,
  type ScreenplayCatalog,
  type ScreenplayConfig,
  type StageConfig,
} from '../src/index.ts';

export const SCENES: Readonly<Record<string, string>> = {
  'abertura.vnr': `@cena abertura
@fundo fundo_parque
@objeto imagem ana_boina_sorriso em=85%,70% alt=20% //+ mesma_pessoa
@entra ANA expr=boina/neutra em=esquerda espelhar
@fx orvalho_fx em=EYE //+ rosto_coberto
ANA: Trouxe a luneta inteira hoje.
> Havia orvalho na grama. //+ termo
@entra CAIO expr=neutro em=direita //-
@entra CAIO expr=neutro em=direita espelhar //+ espelho
CAIO: Vamos ao mirante.
@expr CAIO jaqueta //+ janela
@tela gaivota_1
> Uma gaivota passou.
@tela fim
@expr ANA luneta
@objeto imagem luneta_mao em=30%,75% alt=12% de=ANA //+ inserto
@objeto imagem luneta_mao como=mao2 em=22%,60% alt=10% //+ inserto
ANA: Olha só.
@tela gaivota_3 //+ sequencia
@estado luneta=consertada //+ estado
ANA: Lá longe.
`,
  'parque.vnr': `@cena parque
@estado luneta=desmontada //+ estado
@fundo fundo_parque
@entra ANA expr=boina/neutra em=esquerda
@entra LIA expr=neutra em=direita
@entra CAIO expr=jaqueta em=centro //+ janela
@objeto imagem coral_grupo em=50%,85% alt=20% camada=multidao //+ mesma_pessoa
@fx orvalho_fx em=EYE //+ rosto_coberto
LIA: Bom dia.
@tela gaivota_2
> Outra gaivota.
@tela fim
@tela gaivota_1 //+ sequencia
ANA: Vamos.
`,
  'mirante.vnr': `@cena mirante
@fundo fundo_mirante
@objeto imagem placa_dia em=8%,8% alt=8% //+ momento
@fx sol_fx em=92%,8% //+ momento
@objeto imagem caio_jaqueta em=88%,72% alt=20% //+ janela
@entra ANA expr=luneta em=esquerda
@objeto imagem luneta_mao em=30%,75% alt=12% de=ANA //+ inserto
ANA: A luneta inteira mostra tudo.
@estado luneta=desmontada
@expr ANA neutra //-
> Pronto, desmontada.
CAIO (jaqueta): Sem luz aqui. //+ janela
> Ainda havia a luneta inteira? //+ termo
@tela gaivota_3
> A última gaivota.
@tela gaivota_2 //+ sequencia
> Ou não. //+ sequencia
@tela fim
@estado luneta=enferrujada //+ estado
> Hora de ir.
`,
  'regata.vnr': `@cena regata
@meta troca=ANA
@fundo fundo_regata
@objeto imagem placa_noite em=8%,8% alt=8% //+ momento
@fx lua_fx em=92%,8% //+ momento
@objeto imagem luneta_foto em=88%,72% alt=20% //+ proibicao
@objeto imagem caio_neutro em=10%,85% alt=15% //+ mesma_pessoa
@entra ANA expr=jaqueta/neutra em=esquerda
@entra CAIO expr=jaqueta em=direita //-
@entra CAIO expr=jaqueta em=direita espelhar //+ espelho
@fx orvalho_fx em=EYE //+ rosto_coberto
CAIO: Que manhã de orvalho.
CAIO: A luneta inteira ficou em casa. //+ termo
@estado luneta=inteira //+ estado
ANA: Vamos.
`,
  'recordacao.vnr': `@cena recordacao
@modo memoria
@fundo fundo_parque
@entra ANA expr=boina/luneta em=esquerda
@objeto imagem luneta_mao em=30%,75% alt=12% de=ANA //+ inserto
@entra CAIO expr=neutro em=direita espelhar //+ espelho
ANA: Eu lembro da luneta inteira.
`,
  'final.vnr': `@cena final
@fundo fundo_regata
ANA (boina/luneta): Onde guardei a luneta? //+ proibicao
@objeto imagem luneta_foto em=88%,72% alt=20% //+ proibicao
@entra ANA expr=jaqueta/neutra em=esquerda
@entra LIA expr=neutra em=direita //+ mesma_pessoa
@entra CAIO expr=neutro em=centro espelhar //+ espelho
@objeto imagem coral_grupo em=50%,85% alt=20% camada=multidao //+ mesma_pessoa
@fx orvalho_fx em=EYE //+ rosto_coberto
ANA: Fim do dia.
ANA: Sinto falta da luneta inteira. //+ termo
@tela gaivota_3 //+ sequencia
> Gaivotas de novo. //+ sequencia
@tela gaivota_1 //+ sequencia
> E a primeira. //+ sequencia
`,
};

/** As 10 regras plantadas, 4 de cada (40). `sequencia` tem linhas de apoio: a contagem é a da tabela. */
export const PLANTED: Readonly<Record<string, number>> = {
  janela: 4,
  estado: 4,
  proibicao: 4,
  inserto: 4,
  espelho: 4,
  termo: 4,
  momento: 4,
  sequencia: 4,
  mesma_pessoa: 4,
  rosto_coberto: 4,
};

/** Versão limpa ou suja de um texto (as marcas `//+`/`//-` decidem); `eye` = posição do efeito sobre os olhos. */
export function variant(text: string, dirty: boolean, eye: string): string {
  return text
    .split('\n')
    .filter((l) => (dirty ? !/\/\/-\s*$/.test(l) : !/\/\/\+/.test(l)))
    .map((l) => l.replace(/\s*\/\/[+-].*$/, '').replace('em=EYE', `em=${eye}`))
    .join('\n');
}

export const ORDER = ['abertura', 'parque', 'mirante', 'regata', 'recordacao', 'final'];

/** O layout de fala padrão com uma vaga de RETRATO (o padrão do gerador não tem): a placa entra nos quadros. */
function speechWithPortrait(): LayoutDef {
  const base = defaultLayout('fala') as LayoutDef;
  const id = `${base.id}/retrato`;
  return {
    ...base,
    objects: [
      ...(base.objects ?? []),
      { id, name: 'Retrato', kind: 'image', x: 20, y: 380, w: 120, h: 120, image: { asset: 'retrato' } },
    ],
    slots: [...(base.slots ?? []), { role: 'portrait', object: id }],
  } as LayoutDef;
}

export const STAGE: StageConfig = { layouts: { fala: speechWithPortrait() } };

export const CONFIG: ScreenplayConfig = {
  projeto: { id: 'regras', titulo: 'Regras sintéticas' },
  capitulos: [{ id: 'cap1', titulo: 'Capítulo 1', cenas: ORDER.map((s) => `${s}.vnr`) }],
};

export const CAST: ScreenplayCast = {
  personagens: {
    ANA: {
      nome: 'Ana',
      arcoPadrao: 'boina',
      sprites: {
        'boina/neutra': 'ana_boina_neutra',
        'boina/sorriso': 'ana_boina_sorriso',
        'boina/luneta': 'ana_luneta',
        'jaqueta/neutra': 'ana_jaqueta_neutra',
      },
    },
    CAIO: { nome: 'Caio', sprites: { neutro: 'caio_neutro', jaqueta: 'caio_jaqueta' } },
    LIA: { nome: 'Lia', sprites: { neutra: 'lia_neutra' } },
  },
  familias: { coral: { modelo: 'coral_grupo', individuos: ['LIA'] } },
};

const sprite = (tags: Record<string, string> = {}, eyes = true): Record<string, unknown> => ({
  largura: 800,
  altura: 1000,
  alfa: true,
  arteUtil: [200, 100, 400, 900],
  ...(eyes ? { olhos: 250 } : {}),
  etiquetas: tags,
});
const wide = (tags: Record<string, string> = {}): Record<string, unknown> => ({
  largura: 1920,
  altura: 1080,
  alfa: false,
  etiquetas: tags,
});
const small = (tags: Record<string, string> = {}): Record<string, unknown> => ({
  largura: 200,
  altura: 200,
  alfa: true,
  etiquetas: tags,
});

const IMAGES: Record<string, Record<string, unknown>> = {
  ana_boina_neutra: sprite({ figurino: 'boina' }),
  ana_boina_sorriso: sprite({ figurino: 'boina' }),
  ana_luneta: sprite({ figurino: 'boina', segura: 'luneta' }),
  ana_jaqueta_neutra: sprite({ figurino: 'jaqueta' }),
  caio_neutro: sprite({}, false),
  caio_jaqueta: sprite({}, false),
  lia_neutra: sprite({}, false),
  coral_grupo: wide(),
  luneta_mao: small({ segura: 'luneta' }),
  luneta_foto: small(),
  orvalho_fx: small(),
  placa_dia: small({ luz: 'dia' }),
  placa_noite: small({ luz: 'noite' }),
  sol_fx: small({ luz: 'dia' }),
  lua_fx: small({ luz: 'noite' }),
  fundo_parque: wide(),
  fundo_mirante: wide({ luz: 'noite' }),
  fundo_regata: wide({ luz: 'dia' }),
  gaivota_1: wide(),
  gaivota_2: wide(),
  gaivota_3: wide(),
};

export const CATALOG: ScreenplayCatalog = {
  formato: 'catalogo/0',
  imagens: Object.fromEntries(
    Object.entries(IMAGES).map(([a, e]) => [a, { arquivo: `img/${a}.png`, sha256: fakeSha(a), ...e }]),
  ),
} as ScreenplayCatalog;

export const RULES = {
  janelas: [{ imagens: ['caio_jaqueta'], desde: 'regata', ate: null, motivo: 'a jaqueta só existe depois da regata' }],
  estado: { luneta: { inicial: 'inteira', transicoes: [{ em: 'mirante', para: 'desmontada' }] } },
  proibicoes: [
    {
      quando: "luneta == 'desmontada' && modo == 'presente'",
      imagens: ['ana_luneta', 'luneta_foto'],
      motivo: 'a luneta foi desmontada no mirante',
    },
  ],
  insertos: [{ proibido_sobre: 'segura', motivo: 'não duplicar o objeto que a imagem já mostra' }],
  sem_espelhar: ['caio_*'],
  termos: [
    { termo: 'luneta inteira', quando: "luneta == 'desmontada' && modo == 'presente'", motivo: 'já desmontada' },
    { termo: 'orvalho', desde: 'regata', motivo: 'o orvalho só aparece na regata' },
  ],
  momento: { etiqueta: 'luz', cenas: { mirante: 'noite', regata: 'dia' } },
  sequencias: [{ imagens: ['gaivota_1', 'gaivota_2', 'gaivota_3'] }],
};
