import { activeClasses, studentTrimester } from '../user/current-trimester';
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
import { hash, verify } from 'argon2';
import { PrismaService } from '../../prisma/prisma.service';
import { Roles } from '../decorators/roles.decorator';
import { IRequestWithUser } from '../auth/types';
const names = { firstName: true, lastName: true, id: true };
const owned = (teacherId: number) => ({
  isArchived: false,
  teachers: { some: { teacherId } },
});

export function accountNames(firstName: string, lastName: string) {
  const slug = (v: string) =>
    v
      .trim()
      .toLowerCase()
      .replace(/œ/g, 'oe')
      .replace(/æ/g, 'ae')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]/g, '')
      .slice(0, 27);
  const first = slug(firstName) || 'eleve',
    last = slug(lastName) || 'classe';
  return { login: first + '.' + last, password: last + '.' + first };
}

@Roles('TEACHER')
@Controller('student-accounts')
export class StudentAccountsController {
  constructor(private db: PrismaService) {}
  @Roles('STUDENT')
  @Get('me')
  async me(@Req() r: IRequestWithUser) {
    const profile = await this.db.student.findUniqueOrThrow({
      where: { userId: r.user.sub },
      select: {
        firstName: true,
        lastName: true,
        user: { select: { login: true } },
        schoolClasses: activeClasses,
      },
    });
    return {
      currentTrimester: studentTrimester(profile),
      firstName: profile.firstName,
      lastName: profile.lastName,
      login: profile.user.login,
      classes: profile.schoolClasses.map((c) => c.schoolClass.name),
    };
  }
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

  @Roles('STUDENT')
  @Post('password')
  async password(
    @Req() r: IRequestWithUser,
    @Body() b: { current: string; password: string },
  ) {
    if (
      typeof b?.current !== 'string' ||
      typeof b.password !== 'string' ||
      b.password.trim().length < 8 ||
      b.password.length > 128 ||
      b.password === b.current
    )
      throw new BadRequestException(
        'Choisissez un nouveau mot de passe de 8 à 128 caractères.',
      );
    const user = await this.db.user.findUniqueOrThrow({
      where: { id: r.user.sub, role: 'STUDENT' },
    });
    if (!(await verify(user.password, b.current)))
      throw new BadRequestException('Mot de passe actuel incorrect.');
    await this.db.user.update({
      where: { id: user.id, password: user.password },
      data: { password: await hash(b.password), isFirstVisit: false },
    });
    return { changed: true };
  }

  @Post('class/:id')
  async bulk(
    @Req() r: IRequestWithUser,
    @Param('id', ParseIntPipe) id: number,
  ) {
    const group = { id, ...owned(r.user.sub) };
    const where = {
      userId: null,
      schoolClasses: { some: { schoolClass: group } },
    };
    if (!(await this.db.schoolclass.findFirst({ where: group })))
      throw new ForbiddenException();
    const students = await this.db.student.findMany({
      where,
      select: names,
      orderBy: { id: 'asc' },
    });
    // Calculer les empreintes hors transaction pour limiter la durée des verrous.
    const prepared = [];
    for (const s of students) {
      const { login, password } = accountNames(s.firstName, s.lastName);
      prepared.push({ id: s.id, login, password: await hash(password) });
    }
    return this.db.$transaction(
      async (tx) => {
        let created = 0;
        for (const item of prepared) {
          const [row] = await tx.$queryRaw<
            { userId: number | null }[]
          >`SELECT userId FROM student WHERE id = ${item.id} FOR UPDATE`;
          if (!row || row.userId !== null) continue;
          let login = item.login,
            n = 1;
          while (
            await tx.user.findUnique({ where: { login }, select: { id: true } })
          )
            login = item.login + ++n;
          const user = await tx.user.create({
            data: {
              login,
              password: item.password,
              role: 'STUDENT',
              isValidated: true,
              isFirstVisit: true,
            },
          });
          if (
            !(
              await tx.student.updateMany({
                where: { ...where, id: item.id },
                data: { userId: user.id },
              })
            ).count
          )
            throw new ConflictException('La classe a changé. Réessayez.');
          created++;
        }
        return { created };
      },
      { timeout: 30000 },
    );
  }
  @Post(':id/suggestion')
  async suggestion(
    @Req() r: IRequestWithUser,
    @Param('id', ParseIntPipe) id: number,
  ) {
    const student = await this.db.student.findFirst({
      where: {
        id,
        userId: null,
        schoolClasses: { some: { schoolClass: owned(r.user.sub) } },
      },
      select: names,
    });
    if (!student) throw new ForbiddenException();
    const base = accountNames(student.firstName, student.lastName);
    let login = base.login;
    let suffix = 1;
    while (
      await this.db.user.findUnique({ where: { login }, select: { id: true } })
    ) {
      login = base.login + ++suffix;
    }
    return { login, password: base.password.padEnd(8, '0') };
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
          data: {
            login,
            password,
            isFirstVisit: password ? true : undefined,
            tokens: { deleteMany: {} },
          },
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
