/**
 * Gera os MODELOS do "Novo projeto" (docs/EDITOR.md §12.0 item 4; PLANO_F4 E02): conteúdo
 * SINTÉTICO, licença MIT (nada dos jogos importados). Rode depois de mudar `projects.ts`:
 *
 *   node packages/editor/templates/generate.ts
 *
 * - `em-branco/`: 1 capítulo, 1 seção, 1 slide de fala vazio (fundo branco, "Ao tocar em qualquer lugar").
 * - `novela-visual/`: slide de abertura (título; a tela de título do jogador — Novo jogo/Continuar — é a
 *   NATIVA do player, com o título e a capa do projeto; vira `Project.titleSlide` quando o pedido 8
 *   chegar), um slide de FALA pronto, uma 2ª fala do outro personagem, um HUB de escolha (duas setas com
 *   destinos diferentes, quiosque) e o fim; 2 personagens (Ana e Beto, com cor). Enquanto a camada de VN
 *   não vale em todo projeto (`LINKED_BY_DEFAULT` da V02 = falso: a P01 ainda não entrou no portão
 *   global — FORMATO §5.3.7), é a Fala v0 (caixa com `role: 'dialogue'` e "Reduzir o texto quando houver
 *   excesso", etiqueta `role: 'speaker'`, ▶ e o typewriter "Aparecer por letra" na timeline); com ela
 *   ligada, o MESMO jogo com o layout ADV "Caixa padrão" e as falas vinculadas (`novelaVisualVn`, marco 2
 *   da V05 — o passo explícito: ligar a chave e rodar este gerador).
 *
 * Os arquivos são validados aqui (formato — com `ENGINE_ACCEPT`, a constante única da guarda (PLANO_F6 §1.1) —,
 * integridade) e gravados FORMATADOS pelo Prettier (o portão confere a pasta); o editor os embute no build
 * (`src/io/templates.ts`, `import.meta.glob`) e grava o projeto novo em bytes CANÔNICOS
 * (`serializeDocument` de cada arquivo).
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { format, resolveConfig } from 'prettier';
import {
  checkProjectIntegrity,
  ENGINE_ACCEPT,
  serializeDocument,
  validateProject,
  validateSectionFile,
  type Project,
  type SectionFile,
} from '@vnbobo/format';
import { LINKED_BY_DEFAULT } from '../src/doc/commands/link.ts';
import { NOVELA_VISUAL_HUD, withExampleHud } from '../src/hud/example.ts';
import { emBranco, novelaVisual, novelaVisualVn } from './projects.ts';

const HERE = import.meta.dirname;

async function write(dir: string, t: { project: Project; sections: SectionFile[] }): Promise<void> {
  const pr = validateProject(t.project, ENGINE_ACCEPT);
  if (!pr.ok) throw new Error(`${dir}: project.json inválido: ${JSON.stringify(pr.errors.slice(0, 3))}`);
  for (const s of t.sections) {
    // F6 (L01): a guarda pela constante ÚNICA (`ENGINE_ACCEPT`); o que o modelo pode LEVAR (sem campo da F6
    // até a guarda virar `accept`) é conferido pelo teste dos modelos (`io-templates`)
    const r = validateSectionFile(s, ENGINE_ACCEPT);
    if (!r.ok) throw new Error(`${dir}: seção ${s.section} inválida: ${JSON.stringify(r.errors.slice(0, 3))}`);
  }
  const issues = checkProjectIntegrity(t.project, t.sections).filter((i) => i.severity === 'error');
  if (issues.length) throw new Error(`${dir}: integridade: ${JSON.stringify(issues.slice(0, 3))}`);
  const root = join(HERE, dir);
  rmSync(root, { recursive: true, force: true });
  const put = async (rel: string, value: unknown): Promise<void> => {
    const file = join(root, ...rel.split('/'));
    mkdirSync(dirname(file), { recursive: true });
    const config = (await resolveConfig(file)) ?? {};
    writeFileSync(file, await format(serializeDocument(value), { ...config, filepath: file }));
  };
  await put('project.json', t.project);
  for (const c of t.project.chapters)
    for (const s of c.sections)
      await put(
        s.file,
        t.sections.find((x) => x.chapter === c.id && x.section === s.id),
      );
  console.log(`modelo ${dir}: ${t.sections.reduce((n, s) => n + s.slides.length, 0)} slides`);
}

await write('em-branco', emBranco());
// L08 (PLANO_F6 regra 4): o HUD de exemplo (Contador + Barra) entra no "Novela visual" só com `NOVELA_VISUAL_HUD`
// ligado — DESLIGADO até a guarda do formato virar `accept` (L11)
const novela = LINKED_BY_DEFAULT ? novelaVisualVn() : novelaVisual();
await write('novela-visual', NOVELA_VISUAL_HUD ? withExampleHud(novela) : novela);
