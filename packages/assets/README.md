# @vnbobo/assets

Pipeline de imagens, mídia e fontes do build (sharp) e detecção de formato pelos bytes.

- Contrato (API, regras, dono, critérios de pronto, medições): [`CONTRACT.md`](./CONTRACT.md)
- Visão geral: [`docs/ARQUITETURA.md`](../../docs/ARQUITETURA.md)
- Medição nos jogos originais (só na máquina do Erick, somente leitura; relatório em
  `local/.cache/assets-measure/<jogo>/report.json`):

  ```bash
  node packages/assets/scripts/measure-originals.ts subteste --fresh
  ```
