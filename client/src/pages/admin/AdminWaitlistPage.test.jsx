import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../lib/api.js', () => ({ api: { get: vi.fn() }, setAuthHandlers: vi.fn() }));

const { api } = await import('../../lib/api.js');
const AdminWaitlistPage = (await import('./AdminWaitlistPage.jsx')).default;

const page = (items) => ({
  items,
  pagination: { page: 1, pageSize: 20, total: items.length, totalPages: 1, hasMore: false },
});

const renderPage = () => render(<MemoryRouter><AdminWaitlistPage /></MemoryRouter>);

beforeEach(() => {
  vi.clearAllMocks();
});

describe('AdminWaitlistPage', () => {
  it('lists sign-ups with what they want to do', async () => {
    api.get.mockResolvedValue(
      page([
        { id: 'w1', email: 'ada@example.com', role: 'SELLER', createdAt: '2026-11-30T10:00:00Z' },
        { id: 'w2', email: 'tunde@example.com', role: 'BUYER', createdAt: '2026-11-29T10:00:00Z' },
      ]),
    );
    renderPage();

    expect(await screen.findByRole('link', { name: 'ada@example.com' })).toHaveAttribute('href', 'mailto:ada@example.com');
    expect(screen.getByText('Seller')).toBeInTheDocument();
    expect(screen.getByText('Buyer')).toBeInTheDocument();
    expect(screen.getByText(/2 total/)).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith('/admin/waitlist', { page: 1 });
  });

  it('says when nobody has signed up yet', async () => {
    api.get.mockResolvedValue(page([]));
    renderPage();
    expect(await screen.findByText('No sign-ups yet')).toBeInTheDocument();
  });
});
