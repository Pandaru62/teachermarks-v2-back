import { ConflictException, ForbiddenException } from '@nestjs/common';
import { QuizController, elapsed, completion } from './quiz.controller';
import { grade, Question, validateQuestion, sum } from './grading';
import type { IRequestWithUser } from '../auth/types';
import type { PrismaService } from '../../prisma/prisma.service';

const q: Question = {
  kind: 'choice',
  options: ['A', 'B', 'C'],
  correct: ['A', 'B'],
  prompt: 'Choix',
  points: 1.2,
};
const req = { user: { sub: 7, role: 'STUDENT' } } as IRequestWithUser;

test('exact set, no duplicate or unknown choices', () => {
  expect(grade(q, ['B', 'A'])).toBe(true);
  expect(grade(q, ['A'])).toBe(false);
  expect(grade(q, ['A', 'B', 'C'])).toBe(false);
  expect(() => grade(q, ['A', 'A'])).toThrow();
  expect(() => grade(q, ['X'])).toThrow();
});
test('text and fractional points', () => {
  expect(
    grade(
      validateQuestion({ ...q, kind: 'text', options: [], correct: ['Été'] }),
      [' été '],
    ),
  ).toBe(true);
  expect(
    sum([
      { ...q, points: 0.1 },
      { ...q, points: 0.2 },
    ]),
  ).toBe(0.3);
});
test('true or false requires one correct answer', () => {
  const b: Question = {
    ...q,
    kind: 'boolean',
    options: ['Vrai', 'Faux'],
    correct: ['Faux'],
  };
  expect(grade(validateQuestion(b), ['Vrai'])).toBe(false);
  expect(() => validateQuestion({ ...b, correct: b.options })).toThrow();
  expect(() => validateQuestion({ ...q, correct: [] })).toThrow();
});
function setup(immediate = false, showScore = false) {
  const snapshot = { questions: [q], immediate, showScore, title: 'Test' };
  const attempt = {
    snapshot,
    id: 31,
    quizId: 1,
    quiz: { immediate, showScore, singleAttempt: false },
    activeSince: new Date(),
    durationMs: 0n,
    startedAt: new Date(),
    total: 1.2,
    position: 0,
    answers: [],
  };
  const db = {
    $transaction: async (run: Function) => run(db),
    $queryRaw: async () => [{ id: 21 }],
    quiz: { findFirst: jest.fn().mockResolvedValue(snapshot) },
    student: { findUniqueOrThrow: async () => ({ id: 21 }) },
    quizAttempt: {
      create: async () => attempt,
      update: async () => attempt,
      findFirst: jest.fn().mockResolvedValue(attempt),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
  };
  return { db, controller: new QuizController(db as unknown as PrismaService) };
}
const answer = { position: 0, answer: ['A', 'B'] };
test('only public fields at start and private score persisted', async () => {
  const { controller, db } = setup();
  db.quizAttempt.findFirst.mockResolvedValueOnce(null);
  expect((await controller.start(req, 1)).questions[0]).not.toHaveProperty(
    'correct',
  );
  expect(await controller.answer(req, 31, answer)).toEqual({
    done: true,
    durationMs: expect.any(Number),
  });
  expect(db.quizAttempt.updateMany.mock.calls[0][0].data).toMatchObject({
    score: 1.2,
    answers: [answer.answer],
    finishedAt: expect.any(Date),
  });
});
test('feedback and score on request', async () => {
  expect(
    await setup(true, true).controller.answer(req, 31, {
      position: 0,
      answer: ['C'],
    }),
  ).toMatchObject({
    score: 0,
    correct: false,
    expected: q.correct,
    total: 1.2,
  });
});
test('missing access and concurrent submission', async () => {
  const { controller, db } = setup();
  db.quiz.findFirst.mockResolvedValueOnce(null);
  await expect(controller.start(req, 1)).rejects.toThrow(ForbiddenException);
  db.quizAttempt.findFirst.mockResolvedValueOnce(null);
  await expect(controller.answer(req, 31, answer)).rejects.toThrow(
    ForbiddenException,
  );
  db.quizAttempt.updateMany.mockResolvedValueOnce({ count: 0 });
  await expect(controller.answer(req, 31, answer)).rejects.toThrow(
    ConflictException,
  );
});
test('paused time and stale windows are excluded', () => {
  const now = new Date(50000);
  expect(elapsed({ durationMs: 120n, activeSince: null }, now)).toBe(120);
  expect(elapsed({ durationMs: 120n, activeSince: new Date(49000) }, now)).toBe(
    1120,
  );
  expect(elapsed({ durationMs: 120n, activeSince: new Date(1000) }, now)).toBe(
    120,
  );
});
test('completed single attempt cannot be restarted', async () => {
  const { controller, db } = setup();
  db.quiz.findFirst.mockResolvedValueOnce({ singleAttempt: true });
  await expect(controller.start(req, 1)).rejects.toThrow(ConflictException);
});
test('review requires completed work and current authorisation', async () => {
  const { controller, db } = setup();
  db.quizAttempt.findFirst.mockResolvedValueOnce(null);
  await expect(controller.review(req, 1)).rejects.toThrow(ForbiddenException);
  expect(db.quizAttempt.findFirst.mock.calls[0][0].where).toMatchObject({
    quizId: 1,
    student: { userId: 7 },
    finishedAt: { not: null },
    quiz: { allowReview: true, published: true },
  });
});

test('history omits hidden marks and disables corrections for closed quizzes', async () => {
  const findMany = jest.fn().mockResolvedValue([
    {
      id: 9,
      quizId: 4,
      score: 2,
      total: 3,
      durationMs: 4800n,
      quiz: {
        title: 'Test',
        showScore: false,
        allowReview: true,
        published: false,
        classes: [{ id: 1 }],
      },
    },
  ]);
  const controller = new QuizController({
    quizAttempt: { findMany },
  } as unknown as PrismaService);
  expect(await controller.results(req)).toEqual([
    { id: 9, quizId: 4, title: 'Test', durationMs: 4800, allowReview: false },
  ]);
  expect(findMany.mock.calls[0][0].where).toEqual({
    student: { userId: 7 },
    finishedAt: { not: null },
  });
});
test('review by attempt requires ownership of that specific submission', async () => {
  const { controller, db } = setup();
  db.quizAttempt.findFirst.mockResolvedValueOnce(null);
  await expect(controller.reviewAttempt(req, 4, 91)).rejects.toThrow(
    ForbiddenException,
  );
  expect(db.quizAttempt.findFirst.mock.calls[0][0].where).toMatchObject({
    id: 91,
    quizId: 4,
    student: { userId: 7 },
    finishedAt: { not: null },
  });
});

test('completion counts each assigned student once across classes and attempts', () => {
  expect(
    completion(
      [
        [1, 2],
        [2, 3],
      ],
      [1, 1, 2, 4],
    ),
  ).toEqual({ completed: 2, total: 3 });
  expect(completion([], [1])).toEqual({ completed: 0, total: 0 });
});

test('folder changes are scoped to the current teacher', async () => {
  const update = jest.fn();
  const controller = new QuizController({
    quizFolder: { update },
  } as unknown as PrismaService);
  await controller.updateFolder(req, 5, { isArchived: true });
  expect(update).toHaveBeenCalledWith({
    where: { id: 5, teacherId: 7 },
    data: { isArchived: true },
  });
});
