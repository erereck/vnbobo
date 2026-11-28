/**
 * F6 — os 3 jogos IMPORTADOS de verdade (L00 (b); só na máquina do Erick: `local/` é privado e fora do git —
 * `skipIf`). Nenhum campo da F6 é gravado: a guarda não acha nada, o padrão (`refuse` da F6) dá o MESMO
 * resultado que `ENGINE_ACCEPT`, os arquivos continuam na forma canônica (bytes iguais pela
 * `serializeDocument`) e a validação/integridade continuam sem erro. Lê CÓPIAS (outros agentes reimportam
 * `local/projects`). A comparação com a linha de base de ANTES da L00 (contagens e hashes) está no CONTRACT.
 */
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  checkProjectIntegrity,
  ENGINE_ACCEPT,
  f6ProjectFieldIssues,
  f6SectionFieldIssues,
  serializeDocument,
  validateProject,
  validateSectionFile,
  type Project,
  type SectionFile,
} from '../src/index.ts';

const projects = fileURLToPath(new URL('../../../local/projects/', import.meta.url));

describe.each(['subteste', 'salve', 'jantar'])('F6 — %s (cópia, sem campo da F6)', (key) => {
  const dir = join(projects, key);
  it.skipIf(!existsSync(join(dir, 'project.json')))(
    'guarda vazia; padrão = ENGINE_ACCEPT; bytes canônicos; validação e integridade sem erro',
    () => {
      const tmp = mkdtempSync(join(tmpdir(), `f6-real-${key}-`));
      try {
        cpSync(join(dir, 'project.json'), join(tmp, 'project.json'));
        cpSync(join(dir, 'chapters'), join(tmp, 'chapters'), { recursive: true });
        const text = readFileSync(join(tmp, 'project.json'), 'utf8');
        const project = JSON.parse(text) as Project;
        expect(serializeDocument(project)).toBe(text);
        expect(f6ProjectFieldIssues(project)).toEqual([]);
        const pDefault = validateProject(project);
        expect(pDefault).toEqual(validateProject(project, ENGINE_ACCEPT));
        expect(pDefault.ok ? [] : pDefault.errors).toEqual([]);
        const sections: SectionFile[] = [];
        for (const ch of project.chapters)
          for (const sec of ch.sections) {
            const raw = readFileSync(join(tmp, sec.file), 'utf8');
            const json = JSON.parse(raw) as SectionFile;
            expect(serializeDocument(json), sec.file).toBe(raw);
            expect(f6SectionFieldIssues(json), sec.file).toEqual([]);
            const r = validateSectionFile(json);
            expect(r, sec.file).toEqual(validateSectionFile(json, ENGINE_ACCEPT));
            expect(r.ok ? [] : r.errors, sec.file).toEqual([]);
            sections.push(json);
          }
        const issues = checkProjectIntegrity(project, sections);
        expect(issues.filter((i) => i.severity === 'error')).toEqual([]);
        // nenhum campo da F6 em disco: nada de `conditional`/`hud`/`watches` nem de campos novos nos slides
        expect(JSON.stringify(project)).not.toMatch(/"(conditional|watches|hud|itemTable|columns)":/);
        for (const s of sections)
          expect(JSON.stringify(s)).not.toMatch(/"(timers|watches|showWhen|hud|imageExpr|component)":|"type":"meter"/);
      } finally {
        rmSync(tmp, { recursive: true, force: true });
      }
    },
    120_000,
  );
});
