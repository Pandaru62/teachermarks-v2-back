import 'dotenv/config';
import { randomBytes } from 'node:crypto';
import { hash } from 'argon2';
import { PrismaService } from '../prisma/prisma.service';

// Local command only. Never upgrade or overwrite an existing account.
async function createAdmin() {
  const login = process.argv[2]?.trim();
  if (!login || !/^[a-zA-Z0-9._-]{3,64}$/.test(login))
    throw new Error('Usage: npm run admin:create -- identifiant');
  const db = new PrismaService();
  try {
    const password = randomBytes(24).toString('base64url');
    await db.user.create({
      data: {
        login,
        password: await hash(password),
        role: 'ADMIN',
        isValidated: true,
        isFirstVisit: false,
      },
    });
    console.log(password);
  } finally {
    await db.$disconnect();
  }
}
void createAdmin().catch(() => {
  console.error(
    'Création impossible. Vérifiez la connexion et choisissez un identifiant disponible (3 à 64 caractères).',
  );
  process.exitCode = 1;
});
