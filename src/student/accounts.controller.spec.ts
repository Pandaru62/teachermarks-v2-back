import { accountNames, StudentAccountsController } from './accounts.controller';
import type { PrismaService } from '../../prisma/prisma.service';
import type { IRequestWithUser } from '../auth/types';
import { ForbiddenException } from '@nestjs/common';

test('normalise les noms composés et les accents', () => {
  expect(accountNames(' Élise-Anne ', 'D’Œuvre')).toEqual({
    login: 'eliseanne.doeuvre',
    password: 'doeuvre.eliseanne',
  });
});

test('interdit la création groupée hors des classes du professeur', async () => {
  const findFirst = jest.fn().mockResolvedValue(null);
  const controller = new StudentAccountsController({
    schoolclass: { findFirst },
  } as unknown as PrismaService);
  await expect(
    controller.bulk({ user: { sub: 42 } } as IRequestWithUser, 8),
  ).rejects.toThrow(ForbiddenException);
  expect(findFirst).toHaveBeenCalledWith({
    where: { id: 8, isArchived: false, teachers: { some: { teacherId: 42 } } },
  });
});

test('suggestion individuelle réservée aux élèves sans compte de ses classes', async () => {
  const findFirst = jest
    .fn()
    .mockResolvedValueOnce({ firstName: 'Léo', lastName: 'Li' });
  const findUnique = jest
    .fn()
    .mockResolvedValueOnce({ id: 1 })
    .mockResolvedValue(null);
  const controller = new StudentAccountsController({
    student: { findFirst },
    user: { findUnique },
  } as unknown as PrismaService);
  const teacher = { user: { sub: 42 } } as IRequestWithUser;
  expect(await controller.suggestion(teacher, 8)).toEqual({
    login: 'leo.li2',
    password: 'li.leo00',
  });
  expect(findFirst.mock.calls[0][0].where).toEqual({
    id: 8,
    userId: null,
    schoolClasses: {
      some: {
        schoolClass: {
          isArchived: false,
          teachers: { some: { teacherId: 42 } },
        },
      },
    },
  });
  await expect(controller.suggestion(teacher, 9)).rejects.toThrow(
    ForbiddenException,
  );
});
