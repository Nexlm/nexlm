import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../lib/api.js', () => ({ api: { get: vi.fn(), post: vi.fn() }, setAuthHandlers: vi.fn() }));

const { api } = await import('../../lib/api.js');
const AdminTreasuryPage = (await import('./AdminTreasuryPage.jsx')).default;

const PLATFORM = 'GBX4OAN7ZIW2TVGJRTRFGR5BW2MURXIBC64RP3A7I4F7HFZDXFS5T7V6';

const treasury = ({ platform = {}, totals = {}, escrows = [] } = {}) => ({
  network: 'public',
  checkedAt: new Date().toISOString(),
  platform: {
    publicKey: PLATFORM,
    explorerUrl: `https://stellar.expert/explorer/public/account/${PLATFORM}`,
    exists: true,
    balance: '18.5',
    minBalance: '5',
    low: false,
    unreachable: false,
    ...platform,
  },
  totals: { activeEscrows: 0, pendingEscrow: 0, expectedXlm: '0', onChainXlm: '0', issues: 0, truncated: false, ...totals },
  escrows,
});

const escrow = (overrides = {}) => ({
  tradeId: 'trade_1',
  status: 'PAID',
  buyer: { id: 'b', displayName: 'Ada' },
  seller: { id: 's', displayName: 'Tunde' },
  expectedXlm: '100',
  onChainXlm: '101.9',
  health: 'OK',
  escrowPublicKey: 'GESCROWAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAZZZZ',
  explorerUrl: 'https://stellar.expert/explorer/public/account/GESCROW',
  ...overrides,
});

const renderPage = () => render(<MemoryRouter><AdminTreasuryPage /></MemoryRouter>);

beforeEach(() => {
  vi.clearAllMocks();
  api.get.mockResolvedValue(treasury());
});

describe('AdminTreasuryPage', () => {
  it('loads the treasury snapshot', async () => {
    renderPage();
    expect(await screen.findByText('platform balance')).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith('/admin/treasury');
  });

  it('shows the platform balance and address with an explorer link', async () => {
    renderPage();
    expect(await screen.findByText('18.5 XLM')).toBeInTheDocument();
    expect(screen.getByText(PLATFORM)).toBeInTheDocument();
    const links = screen.getAllByRole('link', { name: /Stellar Expert/ });
    expect(links[0]).toHaveAttribute('href', expect.stringContaining(PLATFORM));
    expect(screen.getByText(/Stellar mainnet/)).toBeInTheDocument();
  });

  it('warns loudly when the platform account is not activated', async () => {
    api.get.mockResolvedValue(treasury({ platform: { exists: false, balance: '0', low: true } }));
    renderPage();
    expect(await screen.findByText("Platform account isn't activated")).toBeInTheDocument();
  });

  it('warns when the platform balance is low', async () => {
    api.get.mockResolvedValue(treasury({ platform: { balance: '2', low: true } }));
    renderPage();
    expect(await screen.findByText('Platform balance is low')).toBeInTheDocument();
  });

  it('lists live escrows with their on-chain balance and health', async () => {
    api.get.mockResolvedValue(
      treasury({ totals: { activeEscrows: 1, expectedXlm: '100', onChainXlm: '101.9' }, escrows: [escrow()] }),
    );
    renderPage();
    expect(await screen.findByText('Tunde → Ada')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'trade_1' })).toHaveAttribute('href', '/admin/trades/trade_1');
    expect(screen.getAllByText('101.9 XLM').length).toBeGreaterThan(0);
    expect(screen.getByText('OK')).toBeInTheDocument();
  });

  it('flags escrows whose balance does not match', async () => {
    api.get.mockResolvedValue(
      treasury({ totals: { activeEscrows: 1, issues: 1 }, escrows: [escrow({ health: 'SHORT', onChainXlm: '40' })] }),
    );
    renderPage();
    expect(await screen.findByText('1 escrow need attention')).toBeInTheDocument();
    expect(screen.getByText('Short')).toBeInTheDocument();
  });

  it('says when nothing is in escrow', async () => {
    renderPage();
    expect(await screen.findByText('No XLM in escrow')).toBeInTheDocument();
  });
});
