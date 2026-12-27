import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import type { PrismaService } from '../../prisma/prisma.service';
import {
  cleanNotification,
  NotificationsService,
} from './notifications.service';

test('nettoie le HTML de Lexical et refuse un message vide', () => {
  const title = 'Nouvelle version';
  expect(
    cleanNotification({
      title,
      message: '<p style="color:red"><b>Quiz</b><script>hidden</script></p>',
    }).message,
  ).toBe('<p><b>Quiz</b></p>');
  expect(() => cleanNotification({ title, message: '<p><br></p>' })).toThrow(
    BadRequestException,
  );
});

test('la lecture cible uniquement le compte connecté', async () => {
  const updateMany = jest.fn().mockResolvedValue({ count: 0 });
  const service = new NotificationsService({
    userHasNotifications: { updateMany },
  } as unknown as PrismaService);
  await expect(service.read(7, 3)).rejects.toThrow(NotFoundException);
  expect(updateMany).toHaveBeenCalledWith({
    where: { userId: 7, notificationId: 3 },
    data: { isRead: true },
  });
});

test('ne distribue une publication qu’une fois au public choisi', async () => {
  const tx = {
    notifications: {
      updateMany: jest
        .fn()
        .mockResolvedValueOnce({ count: 1 })
        .mockResolvedValue({ count: 0 }),
      findUniqueOrThrow: jest.fn().mockResolvedValue({ audience: 'STUDENT' }),
    },
    user: { findMany: jest.fn().mockResolvedValue([{ id: 9 }]) },
    userHasNotifications: { createMany: jest.fn() },
  };
  const service = new NotificationsService({
    $transaction: (fn: (client: typeof tx) => unknown) => fn(tx),
  } as unknown as PrismaService);
  await service.publish(5);
  expect(tx.user.findMany.mock.calls[0][0].where.role.in).toEqual(['STUDENT']);
  expect(tx.userHasNotifications.createMany).toHaveBeenCalledWith({
    data: [{ notificationId: 5, userId: 9 }],
  });
  await expect(service.publish(5)).rejects.toThrow(ConflictException);
  expect(tx.userHasNotifications.createMany).toHaveBeenCalledTimes(1);
});
