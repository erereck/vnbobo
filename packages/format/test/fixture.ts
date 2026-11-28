/** Fixtures carregadas como JSON (sem `node:fs`, para o pacote continuar puro). */
import f8Abertura from '../fixtures/f8/chapters/cap1/abertura.json' with { type: 'json' };
import f8Parque from '../fixtures/f8/chapters/cap1/parque.json' with { type: 'json' };
import f8Cap2 from '../fixtures/f8/chapters/cap2/main.json' with { type: 'json' };
import f8Menu from '../fixtures/f8/chapters/menu/main.json' with { type: 'json' };
import f8Project from '../fixtures/f8/project.json' with { type: 'json' };
import f8Profile from '../fixtures/f8/saves/profile.json' with { type: 'json' };
import f8Save from '../fixtures/f8/saves/slot-24.json' with { type: 'json' };
import section from '../fixtures/minimal/chapters/demo/main.json' with { type: 'json' };
import project from '../fixtures/minimal/project.json' with { type: 'json' };
import vnSection from '../fixtures/vn/chapters/cena/main.json' with { type: 'json' };
import vnProject from '../fixtures/vn/project.json' with { type: 'json' };
import logicHud from '../fixtures/logic/chapters/jogo/hud.json' with { type: 'json' };
import logicMain from '../fixtures/logic/chapters/jogo/main.json' with { type: 'json' };
import logicItems from '../fixtures/logic/data/itens.json' with { type: 'json' };
import logicProject from '../fixtures/logic/project.json' with { type: 'json' };

/** Cópias profundas (os testes podem mutar à vontade). */
export function loadMinimal(): { project: unknown; section: unknown } {
  return { project: structuredClone(project) as unknown, section: structuredClone(section) as unknown };
}

/** Fixture SINTÉTICA da F5 (slides vinculados, layouts ADV/NVL/chat/balão, personagens). */
export function loadVn(): { project: unknown; section: unknown } {
  return { project: structuredClone(vnProject) as unknown, section: structuredClone(vnSection) as unknown };
}

/**
 * Fixture SINTÉTICA da F6 (`fixtures/logic`): HUD do capítulo (contador como componente + barra), inventário
 * (tabela com `columns`, lista com `itemTable`, grade por `imageExpr`), QTE (temporizadores + barra com
 * `slideTime()`), centro com `Advance.when`, slide com `showWhen`, Regras do Slide e do Capítulo, minigame de
 * script com `hud: 'show'`, "Executar macro", ponto de save com `label`. `sections` na ordem do projeto.
 */
export function loadLogic(): { project: unknown; sections: unknown[]; tables: { itens: unknown } } {
  return {
    project: structuredClone(logicProject) as unknown,
    sections: [structuredClone(logicMain) as unknown, structuredClone(logicHud) as unknown],
    tables: { itens: structuredClone(logicItems) as unknown },
  };
}

/**
 * Fixture SINTÉTICA da F8 (`fixtures/f8`, S0 marco 1): TODOS os campos da F8 (F8_DESENHO §1) — título desenhado num
 * capítulo `launcher`, tema, opções do jogo (uma sensível), 24 slots, fim do último capítulo, intensidade nos efeitos,
 * `autoStop`/`autoHoldMs`, retrato explícito e placa sem retrato, imagem sensível, aviso de conteúdo, título de
 * capítulo bloqueado, variável local da seção, menus `quit`/`backlog`, revisita (`replay` + `at` + `set`), funções
 * de passagem e `hasSave()`, `join`. Mais um save (miniatura, passagem) e um perfil (preferências e avisos vistos) de
 * exemplo. `sections` na ordem do projeto.
 */
export function loadF8(): { project: unknown; sections: unknown[]; save: unknown; profile: unknown } {
  return {
    project: structuredClone(f8Project) as unknown,
    sections: [f8Menu, f8Abertura, f8Parque, f8Cap2].map((s) => structuredClone(s) as unknown),
    save: structuredClone(f8Save) as unknown,
    profile: structuredClone(f8Profile) as unknown,
  };
}
