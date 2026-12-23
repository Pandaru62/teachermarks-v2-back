import { BadRequestException } from '@nestjs/common';

export type Question = {
  kind: 'choice' | 'boolean' | 'text';
  prompt: string;
  points: number;
  options: string[];
  correct: string[];
};

export function check(ok: unknown): asserts ok {
  if (!ok)
    throw new BadRequestException(
      'Vérifiez les questions, les réponses et le barème.',
    );
}

export function label(value: string) {
  check(
    typeof value === 'string' && value.trim() && value.trim().length <= 191,
  );
  return value.trim();
}

const normalized = (s: string) => s.trim().normalize().toLowerCase();
function strings(values: unknown): values is string[] {
  return (
    Array.isArray(values) &&
    values.every((v) => typeof v === 'string' && v.trim()) &&
    new Set(values.map(normalized)).size === values.length
  );
}

export function validateQuestion(q: Question): Question {
  check(
    q &&
      typeof q.prompt === 'string' &&
      q.prompt.trim() &&
      Number.isFinite(q.points) &&
      q.points > 0 &&
      Number(q.points.toFixed(2)) === q.points,
  );
  check(strings(q.options) && strings(q.correct) && q.correct.length);
  if (q.kind === 'text') check(!q.options.length && q.correct.length === 1);
  else {
    check(
      q.options.length >= 2 && q.correct.every((v) => q.options.includes(v)),
    );
    check(
      q.kind === 'choice' ||
        (q.kind === 'boolean' &&
          q.correct.length === 1 &&
          JSON.stringify(q.options) === '["Vrai","Faux"]'),
    );
  }
  return {
    prompt: q.prompt.trim(),
    kind: q.kind,
    options: q.options,
    correct: q.correct,
    points: q.points,
  };
}

export function grade(q: Question, answer: string[]) {
  check(strings(answer) && answer.length);
  if (q.kind === 'text') {
    check(answer.length === 1);
    return normalized(answer[0]) === normalized(q.correct[0]);
  }
  check(
    answer.every((v) => q.options.includes(v)) &&
      (q.kind !== 'boolean' || answer.length === 1),
  );
  return (
    answer.length === q.correct.length &&
    answer.every((v) => q.correct.includes(v))
  );
}

export const sum = (qs: Question[]) =>
  qs.reduce((n, q) => n + Math.round(q.points * 100), 0) / 100;
