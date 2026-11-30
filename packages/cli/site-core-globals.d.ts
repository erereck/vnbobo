/**
 * W20: as globais que o núcleo puro do build (`src/site-core.ts`) usa além do ES2023 — existem no Node E no navegador
 * (inclusive no Worker do Publicar do editor). Só para o `tsconfig.src.json` (pureza, sem `@types/node` nem DOM); na
 * raiz do pacote para não colidir com o `@types/node` do `tsconfig.json` (o mesmo molde do `@vnbobo/importer`).
 */
declare function structuredClone<T>(value: T): T;
