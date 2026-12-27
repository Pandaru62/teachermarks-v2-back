import { Reflector } from '@nestjs/core';
import { NotificationsController } from './notifications.controller';
import { ROLES_KEY } from '../decorators/roles.decorator';

test('la gestion est réservée aux administrateurs et seuls les destinataires ont une boîte', () => {
  const reflector = new Reflector();
  for (const key of [
    'create',
    'createAndPublish',
    'publish',
    'findAll',
    'findOne',
    'update',
    'remove',
    'inbox',
    'read',
  ] as const) {
    const roles = reflector.getAllAndOverride(ROLES_KEY, [
      NotificationsController.prototype[key],
      NotificationsController,
    ]);
    expect(roles).toEqual(
      ['inbox', 'read'].includes(key) ? ['TEACHER', 'STUDENT'] : ['ADMIN'],
    );
  }
});
