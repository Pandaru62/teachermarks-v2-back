import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Req,
} from '@nestjs/common';
import { hash } from 'argon2';
import { PrismaService } from '../../prisma/prisma.service';
import { Roles } from '../decorators/roles.decorator';
import { IRequestWithUser } from '../auth/types';
const names = { firstName: true, lastName: true, id: true };
const owned = (teacherId: number) => ({
  isArchived: false,
  teachers: { some: { teacherId } },
});

@Roles('TEACHER')
@Controller('student-accounts')
export class StudentAccountsController {
  constructor(private db: PrismaService) {}
  @Get()
  accounts(@Req() r: IRequestWithUser) {
    return this.db.schoolclass.findMany({
      where: owned(r.user.sub),
      select: {
        id: true,
        name: true,
        students: {
          select: {
            student: {
              select: { ...names, user: { select: { login: true } } },
            },
          },
        },
      },
    });
  }

  @Post(':id')
  async account(
    @Req() r: IRequestWithUser,
    @Param('id', ParseIntPipe) id: number,
    @Body() b: { login: string; password?: string },
  ) {
    const login = b?.login?.trim?.();
    if (typeof login !== 'string' || !/^[a-zA-Z0-9._-]{3,64}$/.test(login))
      throw new BadRequestException(
        'Identifiant invalide (3 à 64 lettres, chiffres, points, tirets ou underscores).',
      );
    if (
      b.password !== undefined &&
      (typeof b.password !== 'string' ||
        b.password.length < 8 ||
        b.password.length > 128)
    )
      throw new BadRequestException(
        'Choisissez un mot de passe de 8 à 128 caractères.',
      );
    const where = {
      id,
      schoolClasses: { some: { schoolClass: owned(r.user.sub) } },
    };
    const student = await this.db.student.findFirst({
      where,
      select: { userId: true },
    });
    if (!student) throw new ForbiddenException();
    if (!student.userId && !b.password)
      throw new BadRequestException('Mot de passe requis.');
    const password = b.password ? await hash(b.password) : undefined;
    return this.db.$transaction(async (tx) => {
      if (
        await tx.user.findFirst({
          where: {
            login,
            ...(student.userId ? { id: { not: student.userId } } : {}),
          },
        })
      )
        throw new ConflictException('Identifiant déjà utilisé.');
      if (student.userId) {
        await tx.user.update({
          where: { id: student.userId, role: 'STUDENT', student: where },
          data: { login, password, tokens: { deleteMany: {} } },
        });
      } else {
        const u = await tx.user.create({
          data: { login, password, role: 'STUDENT', isValidated: true },
        });
        if (
          !(
            await tx.student.updateMany({
              where: { ...where, userId: null },
              data: { userId: u.id },
            })
          ).count
        )
          throw new ConflictException();
      }
      return { login };
    });
  }
}
