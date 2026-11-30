import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../src/lib/prisma.js', () => ({
  prisma: {
    user: { findUnique: vi.fn() },
    waitlistEntry: { upsert: vi.fn(), findMany: vi.fn(), count: vi.fn() },
  },
}));

const { prisma } = await import('../../src/lib/prisma.js');
const { signAccessToken } = await import('../../src/middleware/auth.js');
const { createApp } = await import('../../src/app.js');
const { startTestServer } = await import('../helpers/httpServer.js');

const LANDING = 'https://nexlm-landing.vercel.app';
const post = (body, headers = {}) => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Origin: LANDING, ...headers },
  body: JSON.stringify(body),
});

let server;
beforeAll(async () => {
  server = await startTestServer(createApp());
});
afterAll(() => server.close());

beforeEach(() => {
  vi.clearAllMocks();
  prisma.waitlistEntry.upsert.mockResolvedValue({});
});

describe('POST /api/waitlist', () => {
  it('saves a sign-up from the landing page', async () => {
    const res = await server.json('/api/waitlist', post({ email: '  Ada@Example.COM ', role: 'seller' }));

    expect(res.status).toBe(201);
    expect(res.body).toEqual({ ok: true });
    expect(prisma.waitlistEntry.upsert).toHaveBeenCalledWith({
      where: { email: 'ada@example.com' },
      create: { email: 'ada@example.com', role: 'SELLER' },
      update: { role: 'SELLER' },
    });
  });

  it('allows the marketing site to call it cross-origin', async () => {
    const res = await server.json('/api/waitlist', post({ email: 'a@b.co', role: 'buyer' }));
    expect(res.headers.get('access-control-allow-origin')).toBe('*');

    const preflight = await server.call('/api/waitlist', {
      method: 'OPTIONS',
      headers: { Origin: LANDING, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' },
    });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('access-control-allow-origin')).toBe('*');
  });

  it('rejects an invalid email or role', async () => {
    expect((await server.json('/api/waitlist', post({ email: 'nope', role: 'buyer' }))).status).toBe(400);
    expect((await server.json('/api/waitlist', post({ email: 'a@b.co', role: 'whale' }))).status).toBe(400);
    expect(prisma.waitlistEntry.upsert).not.toHaveBeenCalled();
  });

  it('answers the same whether or not the email was already listed', async () => {
    prisma.waitlistEntry.upsert.mockResolvedValueOnce({ createdAt: new Date(0) });
    const again = await server.json('/api/waitlist', post({ email: 'a@b.co', role: 'trader' }));
    expect(again).toMatchObject({ status: 201, body: { ok: true } });
  });
});

describe('GET /api/admin/waitlist', () => {
  const adminUser = { id: 'adm_1', role: 'ADMIN', status: 'ACTIVE', emailVerified: true, totpEnabledAt: new Date() };

  it('lists sign-ups for admins, newest first', async () => {
    prisma.user.findUnique.mockResolvedValue(adminUser);
    prisma.waitlistEntry.findMany.mockResolvedValue([{ id: 'w1', email: 'a@b.co', role: 'BUYER', createdAt: new Date() }]);
    prisma.waitlistEntry.count.mockResolvedValue(1);

    const res = await server.json('/api/admin/waitlist?page=1', {
      headers: { Authorization: `Bearer ${signAccessToken(adminUser, { mfa: true })}` },
    });

    expect(res.status).toBe(200);
    expect(res.body.items).toHaveLength(1);
    expect(res.body.pagination).toMatchObject({ total: 1 });
    expect(prisma.waitlistEntry.findMany.mock.calls[0][0].orderBy).toEqual({ createdAt: 'desc' });
  });

  it('is closed to everyone else', async () => {
    expect((await server.json('/api/admin/waitlist')).status).toBe(401);
  });
});
