/**
 * Regras de continuidade como dados (`regras.json`, F8_DESENHO §3.11): o avaliador sobre `CompileResult.frames`.
 * Dono: F8.03b (`src/rules/**`); especificação em `docs/ROTEIRO_REGRAS.md`. O comando `vnbobo roteiro` (03a) lê o
 * `regras.json` e chama `checkContinuity`; violação `erro` impede a gravação, `aviso` vai ao relatório.
 */
export {
  checkContinuity,
  evaluateContinuity,
  formatCostumeLine,
  type ContinuityOptions,
  type ContinuityReport,
  type ContinuityViolation,
  type CostumeChange,
  type CostumeLine,
  type CostumeStretch,
} from './check.ts';
export {
  normalizeRules,
  RULE_DEFAULT_SEVERITY,
  type CheckName,
  type CheckSetting,
  type ContinuityRules,
  type CostumeRule,
  type InsertRule,
  type MomentRule,
  type ProhibitionRule,
  type RuleId,
  type RuleSeverity,
  type SequenceRule,
  type StateMachineRule,
  type TermRule,
  type WindowRule,
} from './schema.ts';
