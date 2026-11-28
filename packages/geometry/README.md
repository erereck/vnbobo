# @vnbobo/geometry

Formas do PowerPoint (presets do ECMA-376 e formas livres) convertidas em caminhos SVG.

- Contrato (API, regras, dono, critérios de pronto): [`CONTRACT.md`](./CONTRACT.md)
- Visão geral: [`docs/ARQUITETURA.md`](../../docs/ARQUITETURA.md)
- Dados dos 187 presets: `src/presets.data.ts`, GERADO de `presetShapeDefinitions.xml` (ECMA-376, via
  `modern-openxml`). Regenerar: `npm run gen:presets -w @vnbobo/geometry`; conferir sem escrever:
  `node packages/geometry/scripts/gen-presets.ts --check` (o teste `presets-data.test.ts` também confere).
