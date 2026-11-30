import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../lib/api.js', () => ({ api: { get: vi.fn(), post: vi.fn() }, setAuthHandlers: vi.fn() }));

const { api } = await import('../../lib/api.js');
const { useAuthStore } = await import('../../store/authStore.js');
const { TwoFactorSettings } = await import('./TwoFactorSettings.jsx');

const baseUser = { id: 'usr_1', email: 'ada@example.com', role: 'USER', totpEnabledAt: null };

beforeEach(() => {
  vi.clearAllMocks();
  useAuthStore.setState({ token: 'old-token', user: baseUser });
});

describe('TwoFactorSettings', () => {
  it('sets up two-factor: scan, confirm, then shows recovery codes once', async () => {
    api.post.mockImplementation(async (path) => {
      if (path === '/auth/2fa/setup') return { secret: 'ABCDEFGHIJKLMNOP', qrCode: 'data:image/png;base64,xyz' };
      if (path === '/auth/2fa/enable') return { token: 'mfa-token', recoveryCodes: ['aaaaa-bbbbb', 'ccccc-ddddd'] };
      return {};
    });
    render(<TwoFactorSettings />);

    await userEvent.click(screen.getByRole('button', { name: 'Set up two-factor' }));
    expect(await screen.findByAltText('QR code for your authenticator app')).toHaveAttribute('src', 'data:image/png;base64,xyz');
    expect(screen.getByText('ABCDEFGHIJKLMNOP')).toBeInTheDocument();

    const turnOn = screen.getByRole('button', { name: 'Turn on two-factor' });
    expect(turnOn).toBeDisabled();
    await userEvent.type(screen.getByLabelText('6-digit code'), '123456');
    await userEvent.click(turnOn);

    expect(api.post).toHaveBeenCalledWith('/auth/2fa/enable', { code: '123456' });
    expect(await screen.findByText('Save your recovery codes now')).toBeInTheDocument();
    expect(screen.getByText('aaaaa-bbbbb')).toBeInTheDocument();
    expect(useAuthStore.getState().token).toBe('mfa-token');
    expect(useAuthStore.getState().user.totpEnabledAt).toBeTruthy();
  });

  it('shows the error when the code is wrong', async () => {
    api.post.mockImplementation(async (path) => {
      if (path === '/auth/2fa/setup') return { secret: 'ABC', qrCode: 'data:image/png;base64,x' };
      throw Object.assign(new Error("That code isn't right."), { status: 422 });
    });
    render(<TwoFactorSettings />);

    await userEvent.click(screen.getByRole('button', { name: 'Set up two-factor' }));
    await userEvent.type(await screen.findByLabelText('6-digit code'), '000000');
    await userEvent.click(screen.getByRole('button', { name: 'Turn on two-factor' }));

    expect(await screen.findByText("That code isn't right.")).toBeInTheDocument();
  });

  it('tells admins it is required', () => {
    useAuthStore.setState({ user: { ...baseUser, role: 'ADMIN' } });
    render(<TwoFactorSettings />);
    expect(screen.getByText(/Admins must turn this on/)).toBeInTheDocument();
  });

  it('turns two-factor off with the password and a code', async () => {
    useAuthStore.setState({ user: { ...baseUser, totpEnabledAt: '2026-11-30T10:00:00Z' } });
    api.post.mockResolvedValue({ token: 'plain-token' });
    render(<TwoFactorSettings />);

    expect(screen.getByText('On')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Turn off' }));
    await userEvent.type(screen.getByLabelText('Password'), 'Passw0rd!');
    await userEvent.type(screen.getByLabelText('Authentication code'), '654321');
    await userEvent.click(screen.getByRole('button', { name: 'Turn off two-factor' }));

    expect(api.post).toHaveBeenCalledWith('/auth/2fa/disable', { password: 'Passw0rd!', code: '654321' });
    await waitFor(() => expect(useAuthStore.getState().user.totpEnabledAt).toBeNull());
    expect(useAuthStore.getState().token).toBe('plain-token');
  });
});
