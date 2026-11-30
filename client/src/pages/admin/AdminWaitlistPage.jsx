import { useState } from 'react';
import { Badge } from '../../components/ui/Badge.jsx';
import { CopyButton } from '../../components/ui/CopyButton.jsx';
import { EmptyState, ErrorState, PageLoader } from '../../components/ui/Feedback.jsx';
import { Pagination } from '../../components/ui/Pagination.jsx';
import { useApi } from '../../hooks/useApi.js';
import { usePageTitle } from '../../hooks/usePageTitle.js';
import { api } from '../../lib/api.js';
import { formatDateTime } from '../../lib/format.js';

const ROLE = {
  BUYER: { label: 'Buyer', tone: 'mint' },
  SELLER: { label: 'Seller', tone: 'gold' },
  TRADER: { label: 'Active trader', tone: 'frost' },
};

export default function AdminWaitlistPage() {
  usePageTitle('Admin · waitlist');
  const [page, setPage] = useState(1);
  const { data, loading, error, reload } = useApi(() => api.get('/admin/waitlist', { page }), [page]);

  const emails = data?.items.map((i) => i.email).join(', ') ?? '';

  return (
    <div className="card overflow-hidden">
      <div className="flex flex-col gap-3 border-b border-line p-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-moss">
          Early-access sign-ups from the website{data ? ` · ${data.pagination.total} total` : ''}
        </p>
        {emails && <CopyButton value={emails} label="Copy emails on this page" />}
      </div>

      {loading && !data ? (
        <PageLoader />
      ) : error ? (
        <div className="p-4">
          <ErrorState error={error} onRetry={reload} />
        </div>
      ) : data.items.length === 0 ? (
        <EmptyState title="No sign-ups yet" description="People who join the waitlist on the website appear here." />
      ) : (
        <div className="overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead className="table-head border-b border-line text-left">
              <tr>
                <th className="px-5 py-3 font-semibold">Email</th>
                <th className="px-5 py-3 font-semibold">Wants to</th>
                <th className="px-5 py-3 font-semibold">Joined</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {data.items.map((entry) => (
                <tr key={entry.id} className="hover:bg-raised/50">
                  <td className="px-5 py-3.5">
                    <a href={`mailto:${entry.email}`} className="text-paper hover:underline">
                      {entry.email}
                    </a>
                  </td>
                  <td className="px-5 py-3.5">
                    <Badge tone={ROLE[entry.role]?.tone}>{ROLE[entry.role]?.label ?? entry.role}</Badge>
                  </td>
                  <td className="num whitespace-nowrap px-5 py-3.5 text-xs text-moss">{formatDateTime(entry.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pagination pagination={data?.pagination} onChange={setPage} />
    </div>
  );
}
