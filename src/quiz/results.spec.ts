import { ForbiddenException } from '@nestjs/common';
import { QuizController } from './quiz.controller';
import { StudentTestService } from '../student-test/student-test.service';
import type { PrismaService } from '../../prisma/prisma.service';
import type { IRequestWithUser } from '../auth/types';

const teacher = { user: { sub: 42, role: 'TEACHER' } } as IRequestWithUser;
test('only return completed attempts for this teacher and student', async () => {
  const findMany = jest
    .fn()
    .mockResolvedValue([
      { quiz: { title: 'Quiz' }, score: '0', total: '5', durationMs: 1234n },
    ]);
  const findFirst = jest.fn().mockResolvedValue({ id: 9 });
  const controller = new QuizController({
    student: { findFirst },
    quizAttempt: { findMany },
  } as unknown as PrismaService);
  expect(await controller.studentResults(teacher, 9)).toEqual([
    { title: 'Quiz', score: 0, total: 5, durationMs: 1234, allowReview: false },
  ]);
  expect(findFirst.mock.calls[0][0].where).toEqual({
    id: 9,
    schoolClasses: {
      some: { schoolClass: { teachers: { some: { teacherId: 42 } } } },
    },
  });
  expect(findMany.mock.calls[0][0].where).toEqual({
    studentId: 9,
    quiz: { teacherId: 42 },
    finishedAt: { not: null },
  });
  findFirst.mockResolvedValue(null);
  await expect(controller.studentResults(teacher, 10)).rejects.toThrow(
    ForbiddenException,
  );
  expect(findMany).toHaveBeenCalledTimes(1);
});

test('student evaluations use the authenticated account and exclude classmates', async () => {
  const findMany = jest.fn().mockResolvedValue([]);
  const service = new StudentTestService({
    studenttest: { findMany },
  } as unknown as PrismaService);
  await service.myEvaluations(73);
  const { where, select } = findMany.mock.calls[0][0];
  expect(where).toEqual({ student: { userId: 73 } });
  expect(select.mark).toBe(true);
  expect(select.student).toBeUndefined();
  expect(select.test.select.studenttest).toBeUndefined();
});
