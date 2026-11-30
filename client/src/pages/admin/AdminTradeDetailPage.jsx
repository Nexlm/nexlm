import { ArrowLeft, ExternalLink } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { TraderBadge } from '../../components/common/TraderBadge.jsx';
import { TradeChat } from '../../components/trade/TradeChat.jsx';
import { StatusBadge } from '../../components/ui/Badge.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { Alert, ErrorState, PageLoader } from '../../components/ui/Feedback.jsx';
import { Textarea } from '../../components/ui/Field.jsx';
import { Modal } from '../../components/ui/Modal.jsx';
import { useApi } from '../../hooks/useApi.js';
import { useLiveRefresh, useSocket, useSocketEvent } from '../../hooks/useSocket.js';
import { api } from '../../lib/api.js';
import { CANCEL_REASONS, paymentMethodLabel, TRADE_STATUS } from '../../lib/constants.js';
import { formatDateTime, formatNgn, formatXlm } from '../../lib/format.js';
import { useAuthStore } from '../../store/authStore.js';
import { toast } from '../../store/toastStore.js';

const MIN_NOTE = 10;

const OUTCOMES = {
  RELEASE: {
    title: 'Release the XLM to the buyer',
    button: 'Release to buyer',
    variant: 'gold',
    explain: 'The buyer proved they paid. The escrowed XLM goes to the buyer and the trade completes.',
  },
  REFUND: {
    title: 'Refund the XLM to the seller',
    button: 'Refund seller',
    variant: 'danger',
    explain: 'The buyer did not pay in full. The escrowed XLM goes back to the seller and the trade is cancelled.',
  },
};

const RESOLUTION_LABELS = {
  RELEASED_TO_BUYER: 'Released to the buyer',
  REFUNDED_TO_SELLER: 'Refunded to the seller',
};

/** Dispute details, and the release/refund decision while it's open. */
function DisputePanel({ trade, onResolved }) {
  const [outcome, setOutcome] = useState(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  if (!trade.disputedAt) return null;
  const openedBy = trade.disputedById === trade.buyerId ? 'Buyer' : 'Seller';
  const open = trade.status === 'DISPUTED';

  async function resolve() {
    setBusy(true);
    try {
      const updated = await api.post(`/admin/trades/${trade.id}/resolve`, { outcome, note: note.trim() });
      onResolved(updated);
      toast.success(outcome === 'RELEASE' ? 'XLM released to the buyer.' : 'XLM refunded to the seller.');
      setOutcome(null);
      setNote('');
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card space-y-4 p-6">
      <p className="eyebrow">Dispute</p>
      <Alert tone={open ? 'warning' : 'info'} title={`${openedBy} opened a dispute · ${formatDateTime(trade.disputedAt)}`}>
        &ldquo;{trade.disputeReason}&rdquo;
      </Alert>

      {trade.resolution && (
        <dl className="border-t border-line">
          <Row label="Decision">{RESOLUTION_LABELS[trade.resolution]}</Row>
          <Row label="Note">{trade.resolutionNote}</Row>
          {trade.resolvedAt && (
            <Row label="Resolved">
              <span className="num">{formatDateTime(trade.resolvedAt)}</span>
            </Row>
          )}
        </dl>
      )}

      {open && (
        <>
          <p className="text-sm text-soft">
            Read the chat and payment proof, check the seller&apos;s account details below, then decide. This moves real XLM and
            cannot be undone.
          </p>
          <div className="flex flex-wrap gap-3">
            {Object.entries(OUTCOMES).map(([key, o]) => (
              <Button key={key} variant={o.variant} onClick={() => setOutcome(key)}>
                {o.button}
              </Button>
            ))}
          </div>
        </>
      )}

      <Modal
        open={Boolean(outcome)}
        onClose={() => setOutcome(null)}
        title={outcome ? OUTCOMES[outcome].title : ''}
        footer={
          outcome && (
            <>
              <Button variant="secondary" onClick={() => setOutcome(null)}>
                Back
              </Button>
              <Button variant={OUTCOMES[outcome].variant} loading={busy} disabled={note.trim().length < MIN_NOTE} onClick={resolve}>
                {OUTCOMES[outcome].button} · {formatXlm(trade.xlmAmount)}
              </Button>
            </>
          )
        }
      >
        {outcome && (
          <div className="space-y-4 text-sm text-soft">
            <p>{OUTCOMES[outcome].explain}</p>
            <Textarea
              label="Reason for the decision"
              hint={`At least ${MIN_NOTE} characters. Both parties see this in the trade chat.`}
              rows={3}
              maxLength={1000}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
        )}
      </Modal>
    </section>
  );
}

function Row({ label, children }) {
  return (
    <div className="flex justify-between gap-4 border-b border-line py-3 text-sm">
      <dt className="table-head pt-0.5">{label}</dt>
      <dd className="text-right text-paper">{children}</dd>
    </div>
  );
}

export default function AdminTradeDetailPage() {
  const { id } = useParams();
  const admin = useAuthStore((s) => s.user);
  const socket = useSocket();
  const { data: trade, loading, error, reload, setData } = useApi(() => api.get(`/admin/trades/${id}`), [id]);

  useEffect(() => {
    if (!socket) return undefined;
    socket.emit('trade:join', id);
    return () => socket.emit('trade:leave', id);
  }, [socket, id]);

  useSocketEvent('trade:updated', (p) => p.id === id && reload({ silent: true }));
  useLiveRefresh(() => reload({ silent: true }), 6000);

  if (loading && !trade) return <PageLoader />;
  if (error) return <ErrorState error={error} onRetry={reload} />;

  const links = [
    ['Lock', trade.links.escrow],
    ['Release', trade.links.release],
    ['Refund', trade.links.refund],
  ].filter(([, href]) => href);

  return (
    <div className="space-y-8">
      <Link to="/admin/trades" className="inline-flex items-center gap-1 font-mono text-[11px] uppercase tracking-wider text-moss hover:text-paper">
        <ArrowLeft className="h-3.5 w-3.5" /> All trades
      </Link>

      <div className="grid gap-8 lg:grid-cols-5">
        <div className="space-y-6 lg:col-span-3">
          <section className="card p-6">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="num text-3xl font-semibold text-gold">{formatXlm(trade.xlmAmount)}</h2>
              <StatusBadge map={TRADE_STATUS} status={trade.status} />
            </div>
            <dl className="border-t border-line">
              <Row label="Trade ID">
                <span className="mono">{trade.id}</span>
              </Row>
              <Row label="Total">
                <span className="font-display font-bold">{formatNgn(trade.ngnAmount)}</span>
              </Row>
              <Row label="Rate">{formatNgn(trade.ngnRate)} / XLM</Row>
              <Row label="Method">{paymentMethodLabel(trade.paymentMethod)}</Row>
              <Row label="Opened">
                <span className="num">{formatDateTime(trade.createdAt)}</span>
              </Row>
              <Row label="Deadline">
                <span className="num">{formatDateTime(trade.paymentDeadline)}</span>
              </Row>
              {trade.paidAt && (
                <Row label="Marked paid">
                  <span className="num">{formatDateTime(trade.paidAt)}</span>
                </Row>
              )}
              {trade.completedAt && (
                <Row label="Completed">
                  <span className="num">{formatDateTime(trade.completedAt)}</span>
                </Row>
              )}
              {trade.cancelledAt && (
                <Row label="Cancelled">
                  <span className="num">{formatDateTime(trade.cancelledAt)}</span> · {CANCEL_REASONS[trade.cancelReason] ?? trade.cancelReason}
                </Row>
              )}
              {trade.escrowPublicKey && (
                <Row label="Escrow">
                  <span className="mono break-all">{trade.escrowPublicKey}</span>
                </Row>
              )}
            </dl>
            {links.length > 0 && (
              <div className="mt-5 flex flex-wrap gap-4">
                {links.map(([label, href]) => (
                  <a key={label} href={href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-mono text-xs text-mint hover:text-gold">
                    {label} tx <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                ))}
              </div>
            )}
          </section>

          <DisputePanel trade={trade} onResolved={setData} />

          <section className="grid gap-4 sm:grid-cols-2">
            <div className="card p-5">
              <p className="eyebrow mb-3">Buyer</p>
              <TraderBadge user={trade.buyer} showStats={false} />
              <Link to={`/admin/users/${trade.buyerId}`} className="link mt-3 block text-xs">
                Open user →
              </Link>
            </div>
            <div className="card p-5">
              <p className="eyebrow mb-3">Seller</p>
              <TraderBadge user={trade.seller} showStats={false} />
              {trade.paymentAccount && (
                <p className="mt-3 text-xs text-moss">
                  Pays into {trade.paymentAccount.accountName} · <span className="num">{trade.paymentAccount.accountNumber}</span>
                </p>
              )}
              <Link to={`/admin/users/${trade.sellerId}`} className="link mt-3 block text-xs">
                Open user →
              </Link>
            </div>
          </section>
        </div>

        <div className="lg:col-span-2">
          <TradeChat tradeId={trade.id} currentUserId={admin?.id} readOnly />
        </div>
      </div>
    </div>
  );
}
