import clsx from 'clsx';
import { ExternalLink, RefreshCw } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Badge, StatusBadge } from '../../components/ui/Badge.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { CopyButton } from '../../components/ui/CopyButton.jsx';
import { Alert, EmptyState, ErrorState, PageLoader } from '../../components/ui/Feedback.jsx';
import { useApi } from '../../hooks/useApi.js';
import { usePageTitle } from '../../hooks/usePageTitle.js';
import { api } from '../../lib/api.js';
import { TRADE_STATUS } from '../../lib/constants.js';
import { formatXlm, shortAddress, timeAgo } from '../../lib/format.js';

export const ESCROW_HEALTH = {
  OK: { label: 'OK', tone: 'mint' },
  SHORT: { label: 'Short', tone: 'ember' },
  MISSING: { label: 'Missing', tone: 'ember' },
  SETTLING: { label: 'Settling', tone: 'gold' },
  UNKNOWN: { label: 'Unknown', tone: 'moss' },
};

function Stat({ value, label, sub, accent }) {
  return (
    <div className="stat-cell">
      <p className={clsx('stat-value', accent)}>{value}</p>
      <p className="stat-label">{label}</p>
      {sub && <p className="mt-0.5 font-mono text-[11px] text-moss">{sub}</p>}
    </div>
  );
}

function ExplorerLink({ href, children = 'Stellar Expert' }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-gold hover:underline">
      {children} <ExternalLink className="h-3.5 w-3.5" aria-hidden />
    </a>
  );
}

function PlatformAlert({ platform }) {
  if (platform.unreachable) {
    return (
      <Alert tone="warning" title="Couldn't reach the Stellar network">
        Balances below may be incomplete. Try refreshing in a minute.
      </Alert>
    );
  }
  if (!platform.exists) {
    return (
      <Alert tone="error" title="Platform account isn't activated">
        It doesn&apos;t exist on the network yet. Send at least {formatXlm(platform.minBalance)} to{' '}
        <span className="mono break-all">{platform.publicKey}</span> before opening trading — escrows can&apos;t be
        released or refunded without it.
      </Alert>
    );
  }
  if (platform.low) {
    return (
      <Alert tone="warning" title="Platform balance is low">
        {formatXlm(platform.balance)} left, below the {formatXlm(platform.minBalance)} minimum. Top it up so network
        fees keep getting paid.
      </Alert>
    );
  }
  return null;
}

export default function AdminTreasuryPage() {
  usePageTitle('Admin · treasury');
  const { data, loading, error, reload } = useApi(() => api.get('/admin/treasury'), []);

  if (loading && !data) return <PageLoader />;
  if (error) return <ErrorState error={error} onRetry={reload} />;

  const { platform, totals, escrows } = data;
  const mainnet = data.network === 'public';

  return (
    <div className="space-y-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-moss">
          Live from Stellar {mainnet ? 'mainnet' : 'testnet'} · checked {timeAgo(data.checkedAt)}
        </p>
        <Button variant="ghost" size="sm" onClick={reload} disabled={loading}>
          <RefreshCw className={clsx('h-4 w-4', loading && 'animate-spin')} aria-hidden /> Refresh
        </Button>
      </div>

      <PlatformAlert platform={platform} />
      {totals.issues > 0 && (
        <Alert tone="error" title={`${totals.issues} escrow${totals.issues === 1 ? '' : 's'} need attention`}>
          The on-chain balance doesn&apos;t match the trade. Open each one below and check it on Stellar Expert before
          releasing or refunding.
        </Alert>
      )}

      <section>
        <p className="eyebrow">Platform account</p>
        <div className="stat-grid stat-cols-3 mt-4 sm:grid-cols-3">
          <Stat
            value={platform.balance === null ? '—' : formatXlm(platform.balance)}
            label="platform balance"
            sub={`minimum ${formatXlm(platform.minBalance)}`}
            accent={platform.low ? 'text-ember' : platform.low === false ? 'text-mint' : undefined}
          />
          <Stat value={formatXlm(totals.onChainXlm)} label="XLM locked in escrow now" sub={`expected ${formatXlm(totals.expectedXlm)}`} />
          <Stat
            value={totals.activeEscrows}
            label="live escrows"
            sub={totals.pendingEscrow ? `${totals.pendingEscrow} waiting to lock` : undefined}
            accent={totals.issues ? 'text-ember' : undefined}
          />
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
          <span className="mono break-all text-soft">{platform.publicKey}</span>
          <CopyButton value={platform.publicKey} label="Copy address" />
          <ExplorerLink href={platform.explorerUrl} />
        </div>
      </section>

      <section className="card overflow-hidden">
        <div className="border-b border-line p-4">
          <p className="font-semibold">Live escrows</p>
          <p className="text-sm text-moss">
            Every trade whose XLM should be sitting in its own escrow account, checked against the network.
            {totals.truncated && ' Showing the oldest 200.'}
          </p>
        </div>
        {escrows.length === 0 ? (
          <EmptyState title="No XLM in escrow" description="Escrows appear here while a trade is in progress." />
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="table-head border-b border-line text-left">
                <tr>
                  <th className="px-5 py-3 font-semibold">Trade</th>
                  <th className="px-5 py-3 font-semibold">Seller → Buyer</th>
                  <th className="px-5 py-3 font-semibold">Expected</th>
                  <th className="px-5 py-3 font-semibold">On chain</th>
                  <th className="px-5 py-3 font-semibold">Health</th>
                  <th className="px-5 py-3 font-semibold">Escrow account</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {escrows.map((e) => (
                  <tr key={e.tradeId} className="hover:bg-raised/50">
                    <td className="px-5 py-3.5">
                      <Link to={`/admin/trades/${e.tradeId}`} className="mono text-gold hover:underline">
                        {e.tradeId}
                      </Link>
                      <div className="mt-1">
                        <StatusBadge map={TRADE_STATUS} status={e.status} />
                      </div>
                    </td>
                    <td className="px-5 py-3.5 text-soft">
                      {e.seller.displayName} → {e.buyer.displayName}
                    </td>
                    <td className="num whitespace-nowrap px-5 py-3.5">{formatXlm(e.expectedXlm)}</td>
                    <td className="num whitespace-nowrap px-5 py-3.5">{e.onChainXlm === null ? '—' : formatXlm(e.onChainXlm)}</td>
                    <td className="px-5 py-3.5">
                      <StatusBadge map={ESCROW_HEALTH} status={e.health} />
                    </td>
                    <td className="whitespace-nowrap px-5 py-3.5">
                      <ExplorerLink href={e.explorerUrl}>{shortAddress(e.escrowPublicKey, 6)}</ExplorerLink>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {!mainnet && <Badge tone="gold">Testnet — balances are not real XLM</Badge>}
    </div>
  );
}
