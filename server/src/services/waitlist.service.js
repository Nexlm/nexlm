import { paginated, toPrismaPage } from '../lib/pagination.js';
import { prisma } from '../lib/prisma.js';

/**
 * Adds an email to the early-access list, or updates its role if it's already
 * there. The response is the same either way so the endpoint can't be used to
 * check whether someone signed up.
 */
export async function joinWaitlist({ email, role }) {
  await prisma.waitlistEntry.upsert({
    where: { email },
    create: { email, role },
    update: { role },
  });
  return { ok: true };
}

export async function listWaitlist(pageInput) {
  const { skip, take, page, pageSize } = toPrismaPage(pageInput);
  const [items, total] = await Promise.all([
    prisma.waitlistEntry.findMany({
      select: { id: true, email: true, role: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
      skip,
      take,
    }),
    prisma.waitlistEntry.count(),
  ]);
  return paginated(items, total, { page, pageSize });
}
