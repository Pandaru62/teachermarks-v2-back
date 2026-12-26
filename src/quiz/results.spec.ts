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

test('folder access only connects missing quizzes from an owned active folder', async () => {
  const update = jest.fn();
  const folder = jest
    .fn()
    .mockResolvedValue({ quizzes: [{ id: 7 }, { id: 9 }] });
  const group = jest.fn().mockResolvedValue({ id: 3 });
  const tx = {
    quizFolder: { findFirst: folder },
    schoolclass: { findFirst: group, update },
  };
  const controller = new QuizController({
    $transaction: (fn: (client: typeof tx) => unknown) => fn(tx),
  } as unknown as PrismaService);
  expect(await controller.folderAccess(teacher, 5, 3)).toEqual({ added: 2 });
  expect(folder.mock.calls[0][0]).toEqual({
    where: { id: 5, teacherId: 42, isArchived: false },
    select: {
      quizzes: {
        where: { teacherId: 42, classes: { none: { id: 3 } } },
        select: { id: true },
      },
    },
  });
  expect(group.mock.calls[0][0].where).toEqual({
    id: 3,
    isArchived: false,
    teachers: { some: { teacherId: 42 } },
  });
  expect(update.mock.calls[0][0].data).toEqual({
    quizzes: { connect: [{ id: 7 }, { id: 9 }] },
  });
  folder.mockResolvedValueOnce({ quizzes: [] });
  expect(await controller.folderAccess(teacher, 5, 3)).toEqual({ added: 0 });
  folder.mockResolvedValueOnce(null);
  await expect(controller.folderAccess(teacher, 5, 3)).rejects.toThrow(
    ForbiddenException,
  );
  group.mockResolvedValueOnce(null);
  await expect(controller.folderAccess(teacher, 5, 3)).rejects.toThrow(
    ForbiddenException,
  );
  expect(update).toHaveBeenCalledTimes(1);
});
