import {
  Body,
  Controller,
  Get,
  Post,
  Req,
  Param,
  ParseIntPipe,
  ForbiddenException,
  ConflictException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { Roles } from '../decorators/roles.decorator';
import { IRequestWithUser } from '../auth/types';

import {
  Question,
  check,
  label,
  grade,
  sum,
  validateQuestion,
} from './grading';

type Definition = {
  title: string;
  questions: Question[];
  showScore: boolean;
  immediate: boolean;
};
export function elapsed(
  a: { durationMs: bigint | null; activeSince: Date | null },
  now: Date,
) {
  // Au-delà de deux battements manqués, ne pas compter l'absence.
  const delta = a.activeSince ? now.getTime() - a.activeSince.getTime() : 0;
  return Number(a.durationMs ?? 0) + (delta > 0 && delta <= 30000 ? delta : 0);
}
type Draft = Definition & {
  description?: string | null;
  singleAttempt: boolean;
  allowReview: boolean;
  id?: number;
  folderId: number | null;
  published: boolean;
  classIds: number[];
};
export function completion(rosters: number[][], finishedIds: number[]) {
  const assigned = new Set(rosters.flat());
  const completed = new Set(finishedIds.filter((id) => assigned.has(id)));
  return { completed: completed.size, total: assigned.size };
}

const names = { firstName: true, lastName: true, id: true };
const owned = (teacherId: number) => ({
  isArchived: false,
  teachers: { some: { teacherId } },
});
const available = (userId: number) => ({
  published: true,
  classes: {
    some: { isArchived: false, students: { some: { student: { userId } } } },
  },
});

@Roles('TEACHER')
@Controller('quizzes')
export class QuizController {
  constructor(private db: PrismaService) {}

  @Get()
  async library(@Req() r: IRequestWithUser) {
    const teacherId = r.user.sub;
    const [folders, classes, quizzes] = await Promise.all([
      this.db.quizFolder.findMany({
        where: { teacherId },
        orderBy: { name: 'asc' },
      }),
      this.db.schoolclass.findMany({
        where: owned(teacherId),
        select: {
          id: true,
          name: true,
          students: { select: { studentId: true } },
        },
      }),
      this.db.quiz.findMany({
        where: { teacherId },
        orderBy: { id: 'desc' },
        include: {
          classes: { select: { id: true } },
          attempts: {
            where: { finishedAt: { not: null } },
            orderBy: { finishedAt: 'desc' },
            select: {
              id: true,
              student: { select: names },
              score: true,
              total: true,
              durationMs: true,
              finishedAt: true,
            },
          },
        },
      }),
    ]);
    const rosters = new Map(
      classes.map((c) => [c.id, c.students.map((s) => s.studentId)]),
    );
    return {
      folders,
      classes: classes.map(({ id, name }) => ({ id, name })),
      quizzes: quizzes.map(({ classes, attempts, ...q }) => ({
        ...q,
        classIds: classes.map((c) => c.id).filter((id) => rosters.has(id)),
        completion: completion(
          classes.map((c) => rosters.get(c.id) ?? []),
          attempts.map((a) => a.student.id),
        ),
        attempts: attempts.map((a) => ({
          ...a,
          durationMs: Number(a.durationMs),
        })),
      })),
    };
  }

  @Post(':id/publication')
  publication(
    @Req() r: IRequestWithUser,
    @Param('id', ParseIntPipe) id: number,
    @Body('published') published: boolean,
  ) {
    check(typeof published === 'boolean');
    return this.db.quiz.update({
      where: { id, teacherId: r.user.sub },
      data: { published },
      select: { id: true, published: true },
    });
  }
  @Post(':id/access')
  async access(
    @Req() r: IRequestWithUser,
    @Param('id', ParseIntPipe) id: number,
    @Body() b: { classId: number; enabled: boolean },
  ) {
    const teacherId = r.user.sub;
    check(Number.isSafeInteger(b?.classId) && typeof b.enabled === 'boolean');
    if (
      !(await this.db.schoolclass.findFirst({
        where: { id: b.classId, ...owned(teacherId) },
      }))
    )
      throw new ForbiddenException();
    return this.db.quiz.update({
      where: { id, teacherId },
      data: {
        classes: b.enabled
          ? { connect: { id: b.classId } }
          : { disconnect: { id: b.classId } },
      },
      select: { id: true },
    });
  }

  @Post('folders/:id/access')
  async folderAccess(
    @Req() r: IRequestWithUser,
    @Param('id', ParseIntPipe) id: number,
    @Body('classId') classId: number,
  ) {
    check(Number.isSafeInteger(classId));
    const teacherId = r.user.sub;
    return this.db.$transaction(async (tx) => {
      const folder = await tx.quizFolder.findFirst({
        where: { id, teacherId, isArchived: false },
        select: {
          quizzes: {
            where: { teacherId, classes: { none: { id: classId } } },
            select: { id: true },
          },
        },
      });
      const group = await tx.schoolclass.findFirst({
        where: { id: classId, ...owned(teacherId) },
        select: { id: true },
      });
      if (!folder || !group) throw new ForbiddenException();
      if (folder.quizzes.length) {
        await tx.schoolclass.update({
          where: { id: classId },
          data: { quizzes: { connect: folder.quizzes } },
          select: { id: true },
        });
      }
      return { added: folder.quizzes.length };
    });
  }

  @Post('folders')
  folder(@Req() r: IRequestWithUser, @Body('name') name: string) {
    return this.db.quizFolder.create({
      data: { teacherId: r.user.sub, name: label(name) },
    });
  }

  @Post('folders/:id')
  updateFolder(
    @Req() r: IRequestWithUser,
    @Param('id', ParseIntPipe) id: number,
    @Body() b: { name?: string; isArchived?: boolean },
  ) {
    check(typeof b?.name === 'string' || typeof b?.isArchived === 'boolean');
    check(b.isArchived === undefined || typeof b.isArchived === 'boolean');
    return this.db.quizFolder.update({
      where: { id, teacherId: r.user.sub },
      data: {
        name: b.name === undefined ? undefined : label(b.name),
        isArchived: b.isArchived,
      },
    });
  }

  @Post()
  async save(@Req() r: IRequestWithUser, @Body() b: Draft) {
    const teacherId = r.user.sub;
    check(
      b &&
        Array.isArray(b.questions) &&
        b.questions.length &&
        Array.isArray(b.classIds) &&
        b.classIds.every(Number.isSafeInteger),
    );
    check(
      [
        b.published,
        b.immediate,
        b.showScore,
        b.singleAttempt,
        b.allowReview,
      ].every((v) => typeof v === 'boolean'),
    );
    check(b.id === undefined || Number.isSafeInteger(b.id));
    check(b.folderId === null || Number.isSafeInteger(b.folderId));
    check(
      b.description == null ||
        (typeof b.description === 'string' &&
          Buffer.byteLength(b.description) <= 65535),
    );
    const questions = b.questions.map(validateQuestion);
    check(sum(questions) < 1e13);
    const data = {
      title: label(b.title),
      description: b.description?.trim() || null,
      folderId: b.folderId,
      questions,
      published: b.published,
      singleAttempt: b.singleAttempt,
      allowReview: b.allowReview,
      immediate: b.immediate,
      showScore: b.showScore,
    };
    const classes = b.classIds.map((id) => ({ id }));
    return this.db.$transaction(async (tx) => {
      if (
        b.folderId !== null &&
        !(await tx.quizFolder.findFirst({
          where: {
            id: b.folderId,
            teacherId,
            OR: [
              { isArchived: false },
              ...(b.id ? [{ quizzes: { some: { id: b.id, teacherId } } }] : []),
            ],
          },
        }))
      )
        throw new ForbiddenException();
      if (
        (await tx.schoolclass.count({
          where: { ...owned(teacherId), id: { in: b.classIds } },
        })) !== classes.length
      )
        throw new ForbiddenException();
      return b.id === undefined
        ? tx.quiz.create({
            data: { ...data, teacherId, classes: { connect: classes } },
          })
        : tx.quiz.update({
            where: { id: b.id, teacherId },
            data: { ...data, classes: { set: classes } },
          });
    });
  }

  @Roles('STUDENT')
  @Get('available')
  async list(@Req() r: IRequestWithUser) {
    const userId = r.user.sub;
    const quizzes = await this.db.quiz.findMany({
      where: available(userId),
      select: {
        id: true,
        title: true,
        immediate: true,
        showScore: true,
        singleAttempt: true,
        allowReview: true,
        folder: { select: { id: true, name: true } },
        description: true,
        attempts: {
          where: { student: { userId } },
          orderBy: { id: 'desc' },
          select: {
            id: true,
            finishedAt: true,
            position: true,
            durationMs: true,
            score: true,
            total: true,
          },
        },
      },
    });
    return quizzes.map(({ attempts, ...q }) => {
      const last = attempts.find((a) => a.finishedAt);
      const current =
        attempts[0] && !attempts[0].finishedAt ? attempts[0] : null;
      const locked = !!last && q.singleAttempt;
      return {
        ...q,
        locked,
        completed: !!last,
        finishedAt: last?.finishedAt ?? null,
        progress:
          !locked && current
            ? {
                position: current.position,
                durationMs: Number(current.durationMs),
              }
            : null,
        ...(last && q.showScore
          ? { score: Number(last.score), total: Number(last.total) }
          : {}),
      };
    });
  }

  @Get('results/student/:studentId')
  async studentResults(
    @Req() r: IRequestWithUser,
    @Param('studentId', ParseIntPipe) studentId: number,
  ) {
    const teacherId = r.user.sub;
    const pupil = await this.db.student.findFirst({
      where: {
        id: studentId,
        schoolClasses: {
          some: { schoolClass: { teachers: { some: { teacherId } } } },
        },
      },
      select: { id: true },
    });
    if (!pupil) throw new ForbiddenException();
    const attempts = await this.db.quizAttempt.findMany({
      where: { studentId, quiz: { teacherId }, finishedAt: { not: null } },
      orderBy: [{ finishedAt: 'desc' }, { id: 'desc' }],
      select: {
        id: true,
        quizId: true,
        finishedAt: true,
        durationMs: true,
        score: true,
        total: true,
        quiz: { select: { title: true } },
      },
    });
    return attempts.map(({ quiz, score, total, durationMs, ...attempt }) => ({
      ...attempt,
      title: quiz.title,
      durationMs: Number(durationMs),
      score: Number(score),
      total: Number(total),
      allowReview: false,
    }));
  }

  @Roles('STUDENT')
  @Get('results')
  async results(@Req() r: IRequestWithUser) {
    const userId = r.user.sub;
    const attempts = await this.db.quizAttempt.findMany({
      where: { student: { userId }, finishedAt: { not: null } },
      orderBy: [{ finishedAt: 'desc' }, { id: 'desc' }],
      select: {
        id: true,
        quizId: true,
        finishedAt: true,
        durationMs: true,
        score: true,
        total: true,
        quiz: {
          select: {
            title: true,
            showScore: true,
            allowReview: true,
            published: true,
            classes: {
              where: {
                isArchived: false,
                students: { some: { student: { userId } } },
              },
              select: { id: true },
              take: 1,
            },
          },
        },
      },
    });
    return attempts.map(({ quiz, score, total, durationMs, ...attempt }) => ({
      ...attempt,
      title: quiz.title,
      durationMs: Number(durationMs),
      allowReview:
        quiz.allowReview && quiz.published && quiz.classes.length > 0,
      ...(quiz.showScore ? { score: Number(score), total: Number(total) } : {}),
    }));
  }

  @Roles('STUDENT')
  @Get(':id/review/:attemptId')
  reviewAttempt(
    @Req() r: IRequestWithUser,
    @Param('id', ParseIntPipe) quizId: number,
    @Param('attemptId', ParseIntPipe) attemptId: number,
  ) {
    return this.readReview(r.user.sub, quizId, attemptId);
  }

  @Roles('STUDENT')
  @Get(':id/review')
  async review(
    @Req() r: IRequestWithUser,
    @Param('id', ParseIntPipe) quizId: number,
  ) {
    return this.readReview(r.user.sub, quizId);
  }

  private async readReview(userId: number, quizId: number, attemptId?: number) {
    const a = await this.db.quizAttempt.findFirst({
      where: {
        id: attemptId,
        quizId,
        student: { userId },
        finishedAt: { not: null },
        quiz: { ...available(userId), allowReview: true },
      },
      orderBy: { id: 'desc' },
    });
    if (!a) throw new ForbiddenException();
    const { title, questions } = a.snapshot as Definition;
    const answers = a.answers as string[][];
    return {
      title,
      questions: questions.map((q, i) => ({
        prompt: q.prompt,
        answer: answers[i],
        expected: q.correct,
        correct: grade(q, answers[i]),
      })),
    };
  }

  // Sérialise le démarrage, la pause et la validation entre onglets.
  private locked<T>(
    userId: number,
    run: (
      tx: import('../../prisma/generated/client').Prisma.TransactionClient,
      studentId: number,
    ) => Promise<T>,
  ) {
    return this.db.$transaction(async (tx) => {
      const [row] = await tx.$queryRaw<
        { id: number }[]
      >`SELECT id FROM student WHERE userId = ${userId} FOR UPDATE`;
      if (!row) throw new ForbiddenException();
      return run(tx, row.id);
    });
  }

  @Roles('STUDENT')
  @Post(':id/start')
  start(@Req() r: IRequestWithUser, @Param('id', ParseIntPipe) id: number) {
    const userId = r.user.sub;
    return this.locked(userId, async (tx, studentId) => {
      const quiz = await tx.quiz.findFirst({
        where: { id, ...available(userId) },
      });
      if (!quiz) throw new ForbiddenException();
      const where = { quizId: id, studentId };
      if (
        quiz.singleAttempt &&
        (await tx.quizAttempt.findFirst({
          where: { ...where, finishedAt: { not: null } },
          select: { id: true },
        }))
      )
        throw new ConflictException('QCM déjà terminé.');
      const prior = await tx.quizAttempt.findFirst({
        where,
        orderBy: { id: 'desc' },
      });
      const now = new Date();
      const questions = quiz.questions as Question[];
      const a =
        prior && !prior.finishedAt
          ? await tx.quizAttempt.update({
              where: { id: prior.id },
              data: { durationMs: elapsed(prior, now), activeSince: now },
            })
          : await tx.quizAttempt.create({
              data: {
                ...where,
                startedAt: now,
                activeSince: now,
                durationMs: 0,
                snapshot: { title: quiz.title, questions },
                answers: [],
                total: sum(questions),
              },
            });
      const snapshot = a.snapshot as Definition;
      return {
        id: a.id,
        title: snapshot.title,
        position: a.position,
        durationMs: Number(a.durationMs),
        questions: snapshot.questions.map(
          ({ prompt, kind, points, options }) => ({
            prompt,
            kind,
            points,
            options,
          }),
        ),
      };
    });
  }

  @Roles('STUDENT')
  @Post('attempts/:id/clock')
  clock(
    @Req() r: IRequestWithUser,
    @Param('id', ParseIntPipe) id: number,
    @Body('pause') pause: boolean,
  ) {
    check(typeof pause === 'boolean');
    const userId = r.user.sub;
    return this.locked(userId, async (tx, studentId) => {
      const a = await tx.quizAttempt.findFirst({
        where: { id, studentId, finishedAt: null, quiz: available(userId) },
        select: { activeSince: true, durationMs: true },
      });
      if (!a) throw new ForbiddenException();
      const now = new Date(),
        durationMs = elapsed(a, now);
      if (a.activeSince)
        await tx.quizAttempt.update({
          where: { id },
          data: { durationMs, activeSince: pause ? null : now },
        });
      return { durationMs, paused: pause || !a.activeSince };
    });
  }
  @Roles('STUDENT')
  @Post('attempts/:id')
  async answer(
    @Req() r: IRequestWithUser,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { position: number; answer: string[] },
  ) {
    const userId = r.user.sub;
    return this.locked(userId, async (tx, studentId) => {
      const a = await tx.quizAttempt.findFirst({
        include: {
          quiz: {
            select: { showScore: true, immediate: true, singleAttempt: true },
          },
        },
        where: { id, studentId, quiz: available(userId) },
      });
      if (!a) throw new ForbiddenException();
      if (a.finishedAt || a.position !== body?.position)
        throw new ConflictException('Réponse déjà validée.');
      if (!a.activeSince) throw new ConflictException('Reprenez la tentative.');
      const latest = await tx.quizAttempt.findFirst({
        where: { studentId, quizId: a.quizId },
        orderBy: { id: 'desc' },
        select: { id: true },
      });
      if (
        latest.id !== id ||
        (a.quiz.singleAttempt &&
          (await tx.quizAttempt.findFirst({
            where: { studentId, quizId: a.quizId, finishedAt: { not: null } },
          })))
      )
        throw new ConflictException('Tentative verrouillée.');
      const { questions } = a.snapshot as Definition;
      const { immediate, showScore } = a.quiz;
      const q = questions[a.position];
      const correct = grade(q, body.answer);
      const answers = [...(a.answers as string[][]), body.answer];
      const done = answers.length === questions.length;
      const now = new Date(),
        finishedAt = done ? now : null,
        durationMs = elapsed(a, now);
      const score = done
        ? sum(questions.filter((question, i) => grade(question, answers[i])))
        : null;
      // Une seule validation possible par position, même en cas de requêtes simultanées.
      const result = await tx.quizAttempt.updateMany({
        where: { id, position: a.position, finishedAt: null },
        data: {
          position: { increment: 1 },
          answers,
          activeSince: done ? null : now,
          finishedAt,
          durationMs,
          score,
        },
      });
      if (!result.count) throw new ConflictException();
      return {
        done,
        durationMs,
        ...(immediate ? { correct, expected: q.correct } : {}),
        ...(done && showScore ? { score, total: Number(a.total) } : {}),
      };
    });
  }
}
