/**
 * Arquivos da RAIZ do pacote com versões: o `VNbobo.cmd` (o laço que abre a versão de `atual.txt` e abre de
 * novo quando o servidor sai com 75), o `LEIA-ME.txt` e (W19) a troca do LEIA-ME da raiz pelo da versão em uso e a
 * nota do nome novo no guia do Novelo. Texto para o Windows: CRLF e só ASCII no `.cmd` (o console antigo troca os
 * acentos).
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CURRENT_FILE, PENDING_FILE, RESTART_EXIT_CODE, VERSIONS_DIR } from './config.ts';
import { writeFileAtomic, type PackageLayout } from './layout.ts';

/** O arquivo de duplo clique na raiz do pacote. */
export const LAUNCHER_CMD = 'VNbobo.cmd';
/** W19 (rename): o de antes de 24/10/2026 (o VNbobo se chamava Novelo) — fica onde está (atalhos, a janela aberta). */
export const LEGACY_LAUNCHER_CMD = 'Novelo.cmd';

/**
 * `VNbobo.cmd`:
 *
 * 1. no duplo clique, abre a si mesmo numa janela MINIMIZADA chamada "VNbobo" (`VNBOBO_JANELA` marca a
 *    2ª vez — o `start` herda o ambiente) e sai;
 * 2. na janela: lê a versão de `atual.txt`, roda o Node e o servidor DAQUELA versão;
 * 3. saída 75 (Atualizar / Voltar à versão anterior) → lê `atual.txt` de novo e abre;
 * 4. outra saída com `versoes\pendente.txt` presente = a versão nova NÃO abriu (o servidor apaga o arquivo
 *    assim que abre) → volta para a versão de onde veio (o conteúdo dele) e abre;
 * 5. senão termina (fechar a janela também fecha o VNbobo).
 *
 * Caminhos com `)`, `&`, `%`, `!` e espaço (ex.: `VNbobo-portatil (1)`, o nome que o navegador dá a um 2º
 * download): TODO `%~dp0`/`%~f0` fica entre aspas, e o passo 1 não usa bloco `( … )` — o cmd expande e analisa um
 * bloco inteiro antes de rodar, e um `)` do caminho fora de aspas fecharia o bloco (o VNbobo nem abriria). A linha
 * do `start` usa `^"` (aspas literais, que não abrem nem fecham o modo "entre aspas" do cmd) em volta de
 * `"%~f0" %*`, e o `/s` do `cmd` filho tira só essas duas.
 */
export function vnboboCmd(): string {
  const v = `%~dp0${VERSIONS_DIR}\\%VNBOBO_VERSAO%`;
  return [
    '@echo off',
    'rem VNbobo: duplo clique sobe o editor numa janela minimizada e abre o Edge.',
    `rem A versao em uso esta em ${CURRENT_FILE}; cada versao fica em ${VERSIONS_DIR}\\<versao>.`,
    'rem Os projetos ficam em Documentos\\VNbobo (fora desta pasta).',
    'setlocal',
    'cd /d "%~dp0"',
    'if defined VNBOBO_JANELA goto abrir',
    'set "VNBOBO_JANELA=1"',
    'start "VNbobo" /min "%ComSpec%" /d /s /c ^""%~f0" %*^"',
    'exit /b 0',
    ':abrir',
    'set "VNBOBO_VERSAO="',
    `set /p VNBOBO_VERSAO=<"%~dp0${CURRENT_FILE}"`,
    'if not defined VNBOBO_VERSAO goto semversao',
    `if not exist "${v}\\app\\server.mjs" goto semversao`,
    `"${v}\\node\\node.exe" "${v}\\app\\server.mjs" %*`,
    'set "VNBOBO_SAIDA=%errorlevel%"',
    `if "%VNBOBO_SAIDA%"=="${RESTART_EXIT_CODE}" goto abrir`,
    `if exist "%~dp0${VERSIONS_DIR}\\${PENDING_FILE}" (`,
    '  echo A versao nova nao abriu: voltando para a anterior.',
    `  move /y "%~dp0${VERSIONS_DIR}\\${PENDING_FILE}" "%~dp0${CURRENT_FILE}" >nul`,
    '  goto abrir',
    ')',
    'exit /b %VNBOBO_SAIDA%',
    ':semversao',
    'echo O VNbobo nao achou a versao em uso. Descompacte o zip do VNbobo de novo.',
    'pause',
    'exit /b 1',
    '',
  ].join('\r\n');
}

/**
 * W19 (rename): um pacote que se atualizou de antes do rename só tem o `Novelo.cmd` na raiz (as partes da atualização
 * trocam só `versoes\<versão>`). A versão nova põe ao lado o `VNbobo.cmd` — o MESMO laço, com o nome que o editor e o
 * guia citam. O `Novelo.cmd` fica (atalhos, e é ele que roda a janela aberta agora). Nunca falha a abertura.
 */
export function ensureLauncherCmd(layout: Pick<PackageLayout, 'root'>): 'created' | 'present' | 'failed' {
  const target = join(layout.root, LAUNCHER_CMD);
  if (existsSync(target)) return 'present';
  try {
    writeFileAtomic(target, vnboboCmd());
    return 'created';
  } catch {
    return 'failed';
  }
}

/** O `LEIA-ME.txt` e o guia da raiz do pacote. */
export const README_FILE = 'LEIA-ME.txt';
export const GUIDE_FILE = 'COMO_USAR.txt';
/**
 * W19: o LEIA-ME também vai DENTRO da parte `app` de cada versão (os mesmos bytes da raiz do zip inteiro), e a 1ª
 * abertura de cada versão o põe na raiz (`refreshRootDocs`). Antes, a raiz ficava para sempre com o do 1º zip — no
 * pacote que veio do Novelo, "NOVELO — editor de jogos… Dê dois cliques em Novelo.cmd". O guia (56 KB; ~21 KB no zip)
 * não vai: a parte app passaria da meta de 2,5 MB (DECISOES, "Decisões menores") — ver `GUIDE_RENAME_NOTE`.
 */
export const APP_README_REL = `app/${README_FILE}`;

/** Marca da nota do rename no guia antigo (o que já tem não ganha outra). */
export const GUIDE_RENAME_MARK = 'O nome mudou (24/10/2026)';
/**
 * W19: a nota que entra logo depois do título do `COMO_USAR.txt` do NOVELO (o do 1º zip, que a atualização não troca):
 * o que mudou com o nome e onde está o guia novo. CRLF, como o guia para o Bloco de Notas.
 */
export const GUIDE_RENAME_NOTE = [
  `> **${GUIDE_RENAME_MARK}: o Novelo agora se chama VNbobo.** Este guia é de antes da mudança e continua valendo com`,
  '> o nome novo: o VNbobo abre pelo VNbobo.cmd (o Novelo.cmd também abre o mesmo editor) e os seus jogos continuam',
  '> onde estavam, em Documentos\\Novelo (nada foi movido). O guia novo — com a seção 4.6, "O nome mudou" — vem no',
  '> próximo zip completo do VNbobo: peça a quem mandou o editor para você.',
  '',
].join('\r\n');

/**
 * Frases do LEIA-ME para quem já usava o VNbobo quando ele se chamava Novelo (W19) — as mesmas no pacote com versões e
 * no pacote sem o atualizador (`launcher/package.ts`).
 */
export const README_LEGACY_PROJECTS = [
  '  Já usava o VNbobo quando ele se chamava Novelo? Os seus jogos continuam em Documentos\\Novelo (nada é',
  '  movido). A janela "VNbobo" da barra de tarefas mostra, em "Projetos:", a pasta em uso.',
] as const;

/** `LEIA-ME.txt` do pacote com versões. */
export function readmeText(version: string, date: string): string {
  return [
    'VNbobo — editor de jogos (versão portátil)',
    `Versão ${version}, gerada em ${date}.`,
    '',
    'COMO ABRIR',
    '  Dê dois cliques em VNbobo.cmd. O editor abre numa janela do Edge.',
    '  Uma janela "VNbobo" fica minimizada na barra de tarefas: é o VNbobo funcionando.',
    '  Feche-a só depois de salvar e fechar o editor.',
    '  (Se esta pasta também tem um Novelo.cmd, do nome antigo, ele abre o mesmo VNbobo.)',
    '',
    'ONDE FICAM OS PROJETOS',
    '  Na pasta Documentos\\VNbobo (uma pasta por jogo). Ela NÃO fica dentro desta pasta:',
    '  atualizar o VNbobo nunca mexe nos seus jogos.',
    ...README_LEGACY_PROJECTS,
    '',
    'VERSÃO NOVA DO VNbobo',
    '  Quando houver versão nova, a barra de baixo do editor mostra "Versão nova — O que mudou · Atualizar".',
    '  Nada é instalado sozinho: você escolhe a hora. Só a parte que mudou é baixada (normalmente 1 a 2 MB),',
    '  conferida pela assinatura do autor, e o VNbobo abre de novo já na versão nova.',
    '  Não gostou? Arquivo › Opções › Atualizações › Voltar à versão anterior.',
    '  Para não procurar versão nova ao abrir: Arquivo › Opções › Atualizações.',
    '  Se você tinha o VNbobo sem esta função (a pasta VNbobo, com o VNbobo.cmd): pode descompactar este zip por',
    '  cima da pasta antiga. As pastas "node" e "app" que sobrarem do antigo são apagadas na 1ª abertura; os jogos',
    '  continuam onde estão.',
    '  Se ele ainda se chamava Novelo (a pasta Novelo, com o Novelo.cmd): descompacte este zip em qualquer pasta e',
    '  abra pelo VNbobo.cmd — os jogos de Documentos\\Novelo aparecem sozinhos. Depois, a pasta do Novelo antigo (a',
    '  do Novelo.cmd) pode ser apagada. NÃO apague a Documentos\\Novelo: é lá que estão os seus jogos.',
    '',
    'LEIA ANTES: O GUIA',
    '  COMO_USAR.txt (nesta pasta) é o guia completo: abrir, criar um jogo, testar no celular, publicar.',
    '',
    'SE ALGO DER ERRADO',
    '  O editor guarda uma cópia de segurança das alterações não salvas no navegador: ao reabrir o',
    '  projeto ele pergunta "Recuperar alterações não salvas?".',
    '',
    'O QUE TEM AQUI',
    `  ${CURRENT_FILE}            a versão em uso.`,
    `  ${VERSIONS_DIR}\\             as versões do VNbobo (a atual e a anterior). Não mexa aqui dentro.`,
    '  atualizacao.json     as escolhas da atualização (ligada/desligada).',
    '  Dentro de cada versão: node\\ (Node.js, licença MIT) e app\\ (o editor, o player e as fontes livres —',
    '  licenças OFL/Apache em app\\node_modules\\@fontsource).',
    '',
  ].join('\r\n');
}

/** Um `LEIA-ME.txt` da raiz que o gerador do pacote escreveu (o do VNbobo, ou o do Novelo de antes do rename). */
export function isGeneratedReadme(text: string): boolean {
  return /^(?:VNbobo|VNBOBO|Novelo|NOVELO) — editor de jogos \(versão portátil\)\r?\n/.test(
    text.replace(/^\uFEFF/, ''),
  );
}

/** O `COMO_USAR.txt` da raiz é o guia gerado do NOVELO (de antes do rename)? */
export function isLegacyGuide(text: string): boolean {
  return /^# Como usar o Novelo\b/.test(text.replace(/^\uFEFF/, ''));
}

/** O guia do Novelo com a nota do rename logo depois do título (a 1ª linha); já com a nota = igual. */
export function withGuideRenameNote(text: string): string {
  if (text.includes(GUIDE_RENAME_MARK)) return text;
  const eol = text.indexOf('\n');
  if (eol < 0) return `${text}\r\n\r\n${GUIDE_RENAME_NOTE}`;
  return `${text.slice(0, eol + 1)}\r\n${GUIDE_RENAME_NOTE}${text.slice(eol + 1)}`;
}

export type RootDocResult = 'updated' | 'same' | 'kept' | 'none' | 'failed';

/**
 * W19: na abertura de uma versão, os textos da raiz do pacote (que a atualização não troca):
 *
 * - `readme`: o `LEIA-ME.txt` passa a ser o que a versão traz em `app/LEIA-ME.txt` — a versão não traz (uma de antes
 *   desta correção, ou a do Novelo) → `none`; a raiz já igual → `same`; arquivo da pessoa (não o gerado —
 *   `isGeneratedReadme`) → `kept`; senão regrava (`updated`; também quando a pessoa o apagou);
 * - `guide`: o `COMO_USAR.txt` do NOVELO ganha a nota do rename depois do título (`withGuideRenameNote`; o resto do
 *   guia fica) → `updated`; já com a nota, ou o do VNbobo → `same`; outro arquivo → `kept`; sem guia → `none`.
 *
 * Nunca falha a abertura (`failed`).
 */
export function refreshRootDocs(
  layout: Pick<PackageLayout, 'root'>,
  appDir: string,
): { readonly readme: RootDocResult; readonly guide: RootDocResult } {
  const readme = ((): RootDocResult => {
    try {
      const src = join(appDir, README_FILE);
      if (!existsSync(src)) return 'none';
      const data = readFileSync(src);
      const dst = join(layout.root, README_FILE);
      if (existsSync(dst)) {
        const cur = readFileSync(dst);
        if (cur.equals(data)) return 'same';
        if (!isGeneratedReadme(cur.toString('utf8'))) return 'kept';
      }
      writeFileAtomic(dst, data);
      return 'updated';
    } catch {
      return 'failed';
    }
  })();
  const guide = ((): RootDocResult => {
    try {
      const dst = join(layout.root, GUIDE_FILE);
      if (!existsSync(dst)) return 'none';
      const cur = readFileSync(dst, 'utf8');
      if (!isLegacyGuide(cur)) return /^# Como usar o VNbobo\b/.test(cur.replace(/^\uFEFF/, '')) ? 'same' : 'kept';
      const next = withGuideRenameNote(cur);
      if (next === cur) return 'same';
      writeFileAtomic(dst, next);
      return 'updated';
    } catch {
      return 'failed';
    }
  })();
  return { readme, guide };
}
