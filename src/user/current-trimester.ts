import type { TrimesterEnum } from 'prisma/generated/browser';

export const activeClasses = {
  where: { schoolClass: { isArchived: false } },
  select: {
    schoolClass: {
      select: {
        name: true,
        teachers: {
          select: {
            teacher: {
              select: { school: { select: { currentTrimester: true } } },
            },
          },
        },
      },
    },
  },
} as const;

export type StudentTerms = {
  schoolClasses: {
    schoolClass: {
      teachers: { teacher: { school: { currentTrimester: TrimesterEnum } | null } }[];
    };
  }[];
};

export function studentTrimester(student: StudentTerms | null) {
  const terms = new Set(
    student?.schoolClasses.flatMap(({ schoolClass }) =>
      schoolClass.teachers.flatMap(({ teacher }) =>
        teacher.school ? [teacher.school.currentTrimester] : [],
      ),
    ),
  );
  return terms.size === 1 ? [...terms][0] : null;
}
