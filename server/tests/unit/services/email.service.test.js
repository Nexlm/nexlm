import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('nodemailer', () => ({ default: { createTransport: vi.fn(() => ({ sendMail: vi.fn() })) } }));

const { sendMail, sendPasswordResetEmail, sendTradeUpdateEmail, sendVerificationEmail } = await import(
  '../../../src/services/email.service.js'
);
const { logger } = await import('../../../src/lib/logger.js');

beforeEach(() => vi.clearAllMocks());

describe('trade update email', () => {
  it('includes every paragraph and links to the trade room', async () => {
    const info = vi.spyOn(logger, 'info').mockImplementation(() => {});
    await sendTradeUpdateEmail('ada@x.ng', {
      subject: 'Trade complete',
      heading: 'Trade complete',
      paragraphs: ['First line.', 'Trade trade_9'],
      tradeId: 'trade_9',
    });
    expect(info.mock.calls[0][0]).toContain('Trade complete → ada@x.ng');
    const { text } = info.mock.calls[0][1];
    expect(text).toContain('First line.\n\nTrade trade_9');
    expect(text).toMatch(/Open the trade: https?:\/\/[^\s]+\/trades\/trade_9$/);
    info.mockRestore();
  });
});

describe('email service without SMTP', () => {
  it('logs the message instead of failing', async () => {
    const info = vi.spyOn(logger, 'info').mockImplementation(() => {});
    await sendMail({ to: 'ada@x.ng', subject: 'Hello', text: 'body' });
    expect(info.mock.calls[0][0]).toContain('[email disabled] Hello → ada@x.ng');
    info.mockRestore();
  });
});

describe('verification email', () => {
  it('links to the client with the token', async () => {
    const info = vi.spyOn(logger, 'info').mockImplementation(() => {});
    await sendVerificationEmail('ada@x.ng', 'tok123');
    expect(info.mock.calls[0][1].text).toContain('/verify-email?token=tok123');
    info.mockRestore();
  });
});

describe('password reset email', () => {
  it('links to the reset page and says how long it lasts', async () => {
    const info = vi.spyOn(logger, 'info').mockImplementation(() => {});
    await sendPasswordResetEmail('ada@x.ng', 'tok456');
    const { text } = info.mock.calls[0][1];
    expect(text).toContain('/reset-password?token=tok456');
    expect(text).toContain('1 hour');
    info.mockRestore();
  });
});
