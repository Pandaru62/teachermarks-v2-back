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
