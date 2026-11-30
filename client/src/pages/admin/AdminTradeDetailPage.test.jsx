import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../lib/api.js', () => ({ api: { get: vi.fn(), post: vi.fn() }, setAuthHandlers: vi.fn() }));
vi.mock('../../hooks/useSocket.js', () => ({
  useSocket: () => null,
  useSocketEvent: vi.fn(),
  useLiveRefresh: vi.fn(),
  useSocketConnected: () => false,
}));

const { api } = await import('../../lib/api.js');
const { useAuthStore } = await import('../../store/authStore.js');
const AdminTradeDetailPage = (await import('./AdminTradeDetailPage.jsx')).default;

const trade = (overrides = {}) => ({
  id: 'trd_1',
  status: 'COMPLETED',
  xlmAmount: '250',
  ngnRate: '1500',
  ngnAmount: '375000.00',
  paymentMethod: 'OPAY',
  createdAt: '2026-09-01T12:00:00Z',
  paymentDeadline: '2026-09-01T12:15:00Z',
  paidAt: '2026-09-01T12:05:00Z',
  completedAt: '2026-09-01T12:08:00Z',
  cancelledAt: null,
  cancelReason: null,
  escrowPublicKey: 'GESCROWADDRESS',
  buyerId: 'buyer',
  sellerId: 'seller',
  buyer: { id: 'buyer', displayName: 'ada', kycStatus: 'VERIFIED' },
  seller: { id: 'seller', displayName: 'tunde', kycStatus: 'VERIFIED' },
  paymentAccount: { accountName: 'Tunde Bello', accountNumber: '8031234567' },
  links: {
    escrow: 'https://stellar.expert/explorer/testnet/tx/lockhash',
    release: 'https://stellar.expert/explorer/testnet/tx/releasehash',
    refund: null,
  },
  messages: [{ id: 'm1', senderId: 'buyer', content: 'Sent via OPay', createdAt: '2026-09-01T12:05:00Z', sender: { displayName: 'ada' } }],
  ...overrides,
});

const renderPage = () =>
  render(
    <MemoryRouter initialEntries={['/admin/trades/trd_1']}>
      <Routes>
        <Route path="/admin/trades/:id" element={<AdminTradeDetailPage />} />
      </Routes>
    </MemoryRouter>,
  );

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
});

beforeEach(() => {
  vi.clearAllMocks();
  useAuthStore.setState({ token: 'tok', user: { id: 'adm_1', role: 'ADMIN' } });
  api.get.mockImplementation((path) =>
    path === '/admin/trades/trd_1' ? Promise.resolve(trade()) : Promise.resolve({ items: [] }),
  );
});

describe('AdminTradeDetailPage', () => {
  it('shows the money and the trade timeline', async () => {
    renderPage();
    expect(await screen.findByText('250 XLM')).toBeInTheDocument();
    expect(screen.getByText(/375,000\.00/)).toBeInTheDocument();
    expect(screen.getByText('Marked paid')).toBeInTheDocument();
    // "Completed" is both a timeline row label and the status badge.
    expect(screen.getAllByText('Completed')).toHaveLength(2);
  });

  it('shows the escrow account and its transactions', async () => {
    renderPage();
    expect(await screen.findByText('GESCROWADDRESS')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Lock tx/ })).toHaveAttribute(
      'href',
      'https://stellar.expert/explorer/testnet/tx/lockhash',
    );
    expect(screen.getByRole('link', { name: /Release tx/ })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Refund tx/ })).not.toBeInTheDocument();
  });

  it('links both parties to their accounts', async () => {
    renderPage();
    await screen.findByText('Buyer');

    const openUserLinks = screen.getAllByRole('link', { name: /Open user/ });
    expect(openUserLinks[0]).toHaveAttribute('href', '/admin/users/buyer');
    expect(openUserLinks[1]).toHaveAttribute('href', '/admin/users/seller');
  });

  it('shows where the Naira was sent', async () => {
    renderPage();
    expect(await screen.findByText(/Pays into Tunde Bello/)).toBeInTheDocument();
  });

  it('explains a cancellation', async () => {
    api.get.mockImplementation((path) =>
      path === '/admin/trades/trd_1'
        ? Promise.resolve(
            trade({ status: 'CANCELLED', completedAt: null, cancelledAt: '2026-09-01T12:20:00Z', cancelReason: 'PAYMENT_TIMEOUT' }),
          )
        : Promise.resolve({ items: [] }),
    );
    renderPage();
    expect(await screen.findByText(/Payment window expired/)).toBeInTheDocument();
  });

  it('opens the chat read-only', async () => {
    renderPage();
    await screen.findByText('Trade chat');
    expect(screen.queryByPlaceholderText('Type a message…')).not.toBeInTheDocument();
  });

  it('links back to the trade monitor', async () => {
    renderPage();
    expect(await screen.findByRole('link', { name: /All trades/ })).toHaveAttribute('href', '/admin/trades');
  });

  it('offers a retry when the trade cannot be loaded', async () => {
    api.get.mockImplementationOnce(() => Promise.reject(new Error('Could not reach Nexlm')));
    renderPage();

    await userEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('250 XLM')).toBeInTheDocument();
  });
});

describe('AdminTradeDetailPage disputes', () => {
  const disputed = (overrides = {}) =>
    trade({
      status: 'DISPUTED',
      completedAt: null,
      links: { escrow: 'https://stellar.expert/explorer/testnet/tx/lockhash', release: null, refund: null },
      disputedAt: '2026-09-01T12:20:00Z',
      disputedById: 'buyer',
      disputeReason: 'I paid via OPay but the seller went quiet',
      ...overrides,
    });

  beforeEach(() => {
    api.get.mockImplementation((path) =>
      path === '/admin/trades/trd_1' ? Promise.resolve(disputed()) : Promise.resolve({ items: [] }),
    );
  });

  it('shows who opened the dispute and why', async () => {
    renderPage();
    expect(await screen.findByText(/Buyer opened a dispute/)).toBeInTheDocument();
    expect(screen.getByText(/I paid via OPay but the seller went quiet/)).toBeInTheDocument();
  });

  it('releases to the buyer with a required note', async () => {
    api.post.mockResolvedValue(disputed({ status: 'COMPLETED', resolution: 'RELEASED_TO_BUYER', resolutionNote: 'OPay receipt matches' }));
    renderPage();

    await userEvent.click(await screen.findByRole('button', { name: 'Release to buyer' }));
    const confirm = screen.getByRole('button', { name: /Release to buyer · 250 XLM/ });
    expect(confirm).toBeDisabled();

    await userEvent.type(screen.getByLabelText('Reason for the decision'), 'OPay receipt matches');
    await userEvent.click(confirm);

    expect(api.post).toHaveBeenCalledWith('/admin/trades/trd_1/resolve', { outcome: 'RELEASE', note: 'OPay receipt matches' });
    expect(await screen.findByText('Released to the buyer')).toBeInTheDocument();
  });

  it('can refund the seller instead', async () => {
    api.post.mockResolvedValue(disputed({ status: 'CANCELLED', resolution: 'REFUNDED_TO_SELLER', resolutionNote: 'No payment found' }));
    renderPage();

    await userEvent.click(await screen.findByRole('button', { name: 'Refund seller' }));
    await userEvent.type(screen.getByLabelText('Reason for the decision'), 'No payment found in statement');
    await userEvent.click(screen.getByRole('button', { name: /Refund seller · 250 XLM/ }));

    expect(api.post).toHaveBeenCalledWith('/admin/trades/trd_1/resolve', { outcome: 'REFUND', note: 'No payment found in statement' });
  });

  it('shows no dispute panel on undisputed trades', async () => {
    api.get.mockImplementation((path) => (path === '/admin/trades/trd_1' ? Promise.resolve(trade()) : Promise.resolve({ items: [] })));
    renderPage();
    await screen.findByText('250 XLM');
    expect(screen.queryByRole('button', { name: 'Release to buyer' })).not.toBeInTheDocument();
  });
});
