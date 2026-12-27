import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import sanitizeHtml from 'sanitize-html';
import { CreateNotificationDto } from './dto/create-notification.dto';
import { UpdateNotificationDto } from './dto/update-notification.dto';
import { PrismaService } from '../../prisma/prisma.service';
import type { Prisma } from '../../prisma/generated/client';

export function cleanNotification(input: CreateNotificationDto) {
  const title = input.title?.trim();
  const message = sanitizeHtml(input.message ?? '', {
    allowedTags: [
      'p',
      'br',
      'strong',
      'b',
      'em',
      'i',
      'u',
      's',
      'ol',
      'ul',
      'li',
      'blockquote',
      'h1',
      'h2',
      'h3',
      'code',
      'pre',
      'a',
      'span',
    ],
    allowedAttributes: { a: ['href'] },
    allowedSchemes: ['https', 'http', 'mailto'],
    allowProtocolRelative: false,
  });
  const text = sanitizeHtml(message, { allowedTags: [], allowedAttributes: {} })
    .replace(/&nbsp;|\u200b/g, '')
    .trim();
  if (!title || !text || Buffer.byteLength(message) > 65535)
    throw new BadRequestException(
      'Renseignez un titre et un message lisible de moins de 64 Ko.',
    );
  return { title, message, audience: input.audience ?? 'TEACHER' };
}

@Injectable()
export class NotificationsService {
  constructor(private readonly db: PrismaService) {}
  findAll() {
    return this.db.notifications.findMany({
      orderBy: { id: 'desc' },
      include: { _count: { select: { users: true } } },
    });
  }
  async findOne(id: number) {
    const item = await this.db.notifications.findUnique({ where: { id } });
    if (!item) throw new NotFoundException();
    return item;
  }
  async inbox(userId: number) {
    const rows = await this.db.userHasNotifications.findMany({
      where: { userId, notification: { publishedAt: { not: null } } },
      orderBy: [
        { notification: { publishedAt: 'desc' } },
        { notificationId: 'desc' },
      ],
      select: {
        isRead: true,
        notification: {
          select: { id: true, title: true, message: true, publishedAt: true },
        },
      },
    });
    return rows.map(({ notification, isRead }) => ({
      ...notification,
      isRead,
    }));
  }
  async read(userId: number, notificationId: number) {
    const { count } = await this.db.userHasNotifications.updateMany({
      where: { userId, notificationId },
      data: { isRead: true },
    });
    if (!count) throw new NotFoundException();
    return { isRead: true };
  }
  create(input: CreateNotificationDto, publish = false) {
    const data = cleanNotification(input);
    return this.db.$transaction(async (tx) => {
      const item = await tx.notifications.create({ data });
      return publish ? this.deliver(tx, item.id) : item;
    });
  }
  publish(id: number) {
    return this.db.$transaction((tx) => this.deliver(tx, id));
  }

  private async deliver(tx: Prisma.TransactionClient, id: number) {
    const { count } = await tx.notifications.updateMany({
      where: { id, publishedAt: null },
      data: { publishedAt: new Date() },
    });
    if (!count)
      throw new ConflictException(
        'Cette notification a déjà été publiée ou supprimée.',
      );
    const item = await tx.notifications.findUniqueOrThrow({ where: { id } });
    const recipients = await tx.user.findMany({
      where: {
        role: {
          in:
            item.audience === 'ALL'
              ? ['TEACHER', 'STUDENT']
              : item.audience === 'STUDENT'
                ? ['STUDENT']
                : ['TEACHER'],
        },
      },
      select: { id: true },
    });
    if (!recipients.length)
      throw new BadRequestException('Aucun compte ne correspond à ce public.');
    await tx.userHasNotifications.createMany({
      data: recipients.map(({ id: userId }) => ({
        userId,
        notificationId: id,
      })),
    });
    return item;
  }
  async update(id: number, body: UpdateNotificationDto) {
    const item = await this.findOne(id);
    const data = cleanNotification({
      title: body.title ?? item.title,
      message: body.message ?? item.message,
      audience:
        body.audience ?? (item.audience as CreateNotificationDto['audience']),
    });
    const { count } = await this.db.notifications.updateMany({
      where: { id, publishedAt: null },
      data,
    });
    if (!count)
      throw new ConflictException('Seuls les brouillons sont modifiables.');
    return this.findOne(id);
  }
  remove(id: number) {
    return this.db.notifications.delete({ where: { id } });
  }
}
