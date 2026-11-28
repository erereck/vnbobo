/**
 * W19 (correção final do PPTX-09/13): de que JOGO é o arquivo, para as regras de UM jogo num perfil compartilhado
 * (`MacroRule.projects`, `ShapeRule.projects`, `params.slides.<capítulo>.<n>.projects` — o `generic` leva as do
 * JANTAR: a seta de fala como "tocar em qualquer lugar", o save do Slide215, o Label1 e os labirintos de hover).
 *
 * O jogo é reconhecido pelo CONTEÚDO quando o perfil declara a marca dele (`params.projectMarks.<id>.vba`): o arquivo
 * (um capítulo) é do jogo quando o VBA dele tem TODOS aqueles procedimentos. Com marca declarada, o ID da importação
 * NÃO conta: no editor ele sai do nome do arquivo (ex.: "Jantar versão final.pptm" → `jantar-versao-final`), e um
 * jogo novo chamado "Jantar" ganharia `jantar` — a primeira versão do filtro (pelo ID) tirava as regras do JANTAR
 * importado pelo editor e as daria a esse outro jogo. Sem marca declarada, vale o `ImportSettings.projectId`.
 *
 * Os papéis de fala (`params.textRoles.rules[].projects`, I01/F5) continuam pelo ID (`roles.ts`): o passo é de
 * projeto e a conta dos patches (`planTextRoles`) não vê os arquivos — pedido no CONTRACT.
 *
 * Dono: grupo pipeline (W19).
 */
import type { FileContext } from '../context.ts';
import { hasProcedure } from '../vba/vba.ts';
import { profileParams } from './params.ts';

/** O que a conta lê do arquivo: o perfil e o ID da importação (`ctx.options`) e os procedimentos do VBA. */
export type ProjectFile = Pick<FileContext, 'vbaProcedures'> & {
  readonly ctx: { readonly options: Pick<FileContext['ctx']['options'], 'profile' | 'projectId'> };
};

/** O arquivo é do jogo `project`? Pela marca do perfil, se houver; senão pelo ID da importação. */
export function fileIsProject(file: ProjectFile, project: string): boolean {
  const { profile, projectId } = file.ctx.options;
  const mark = profileParams(profile).projectMarks[project];
  if (!mark) return project === projectId;
  return mark.vba.every((proc) => hasProcedure(file.vbaProcedures, proc));
}

/** A regra vale neste arquivo? Sem `projects` = qualquer arquivo; com, o arquivo precisa ser de um deles. */
export function appliesToFile(projects: readonly string[] | undefined, file: ProjectFile): boolean {
  return !projects || projects.some((p) => fileIsProject(file, p));
}
