const AppError = require('./AppError');

const MAX_RULES = 10;

const COMPARE = {
  gt: (answer, value) => answer > value,
  gte: (answer, value) => answer >= value,
  lt: (answer, value) => answer < value,
  lte: (answer, value) => answer <= value,
  is: (answer, value) => answer === value,
  is_not: (answer, value) => answer !== value,
};

const isNumber = (value) => typeof value === 'number' && Number.isFinite(value);
const NUMBERS = { operators: ['gt', 'gte', 'lt', 'lte'], accepts: isNumber };

// The questions a stage can depend on, by type.
const USABLE = {
  number: NUMBERS,
  amount: NUMBERS,
  choice: { operators: ['is', 'is_not'], accepts: (value, field) => field.options.includes(value) },
  yes_no: { operators: ['is'], accepts: (value) => typeof value === 'boolean' },
};

const canDecideRoute = (field) => Object.hasOwn(USABLE, field.type);

function fits(rule, field) {
  if (!canDecideRoute(field)) return false;
  const { operators, accepts } = USABLE[field.type];
  return operators.includes(rule.operator) && accepts(rule.value, field);
}

// `questions` are those of every form that uses the workflow.
function parseConditions(input, questions) {
  if (input === undefined || input === null) return null;
  const { match, rules } = input;
  if (!['all', 'any'].includes(match) || !Array.isArray(rules) || rules.length === 0 || rules.length > MAX_RULES) {
    throw new AppError(400, `conditions need "match" (all or any) and between 1 and ${MAX_RULES} rules`);
  }
  return {
    match,
    rules: rules.map((rule) => {
      const { fieldId, operator, value } = rule || {};
      const question = questions.find((candidate) => candidate.id === fieldId);
      if (!question) throw new AppError(400, 'A condition uses a question that is no longer on the form');
      if (!fits({ operator, value }, question)) {
        throw new AppError(400, 'The condition on "{question}" does not fit its question', { question: question.label });
      }
      return { fieldId, operator, value };
    }),
  };
}

// Whether a request with these answers passes the stage. When in doubt it
// does: an approval too many is seen by someone, a missing one by nobody. So a
// rule counts as met when its question was left empty or has changed since.
// Rules about questions this form does not have are left out.
function stageApplies(stage, { form_fields: fields, form_values: answers }) {
  if (!stage.conditions) return true;
  const { match, rules } = stage.conditions;
  const outcomes = rules.flatMap((rule) => {
    const field = fields.find((candidate) => candidate.id === rule.fieldId);
    if (!field) return [];
    const isOpen = !Object.hasOwn(answers, field.id) || !fits(rule, field);
    return [isOpen || COMPARE[rule.operator](answers[field.id], rule.value)];
  });
  if (outcomes.length === 0) return true;
  return match === 'any' ? outcomes.some(Boolean) : outcomes.every(Boolean);
}

module.exports = { canDecideRoute, parseConditions, stageApplies };
