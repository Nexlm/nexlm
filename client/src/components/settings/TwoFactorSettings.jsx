import { ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { formatDateTime } from '../../lib/format.js';
import { useAuthStore } from '../../store/authStore.js';
import { toast } from '../../store/toastStore.js';
import { Badge } from '../ui/Badge.jsx';
import { Button } from '../ui/Button.jsx';
import { CopyButton } from '../ui/CopyButton.jsx';
import { Alert } from '../ui/Feedback.jsx';
import { Input } from '../ui/Field.jsx';

/**
 * Two-factor authentication with an authenticator app: set up (scan, confirm,
 * save recovery codes) and turn off (password + code).
 */
export function TwoFactorSettings() {
  const user = useAuthStore((s) => s.user);
  const setUser = useAuthStore((s) => s.setUser);
  const setToken = useAuthStore((s) => s.setToken);

  const [setup, setSetup] = useState(null); // { secret, qrCode }
  const [recoveryCodes, setRecoveryCodes] = useState(null);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [disabling, setDisabling] = useState(false);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const enabled = Boolean(user?.totpEnabledAt);
  const isAdmin = user?.role === 'ADMIN';

  async function run(fn) {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  const start = () =>
    run(async () => {
      setSetup(await api.post('/auth/2fa/setup'));
      setCode('');
    });

  const confirm = (e) => {
    e.preventDefault();
    return run(async () => {
      const result = await api.post('/auth/2fa/enable', { code: code.trim() });
      setToken(result.token);
      setUser({ ...user, totpEnabledAt: new Date().toISOString() });
      setRecoveryCodes(result.recoveryCodes);
      setSetup(null);
      setCode('');
      toast.success('Two-factor authentication is on');
    });
  };

  const turnOff = (e) => {
    e.preventDefault();
    return run(async () => {
      const result = await api.post('/auth/2fa/disable', { password, code: code.trim() });
      setToken(result.token);
      setUser({ ...user, totpEnabledAt: null });
      setDisabling(false);
      setPassword('');
      setCode('');
      toast.success('Two-factor authentication is off');
    });
  };

  return (
    <section className="card space-y-5 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="eyebrow">Security</p>
          <h2 className="mt-2 text-lg font-semibold text-paper">Two-factor authentication</h2>
        </div>
        {enabled ? <Badge tone="mint">On</Badge> : <Badge tone={isAdmin ? 'ember' : 'gold'}>Off</Badge>}
      </div>

      {error && <Alert tone="error">{error.message}</Alert>}

      {recoveryCodes && (
        <Alert tone="warning" title="Save your recovery codes now">
          <p>
            Each code works once if you lose your phone. They won&apos;t be shown again — store them somewhere safe, like a password
            manager or on paper.
          </p>
          <ul className="mono mt-3 grid grid-cols-2 gap-1 text-paper">
            {recoveryCodes.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
          <div className="mt-3 flex flex-wrap gap-3">
            <CopyButton value={recoveryCodes.join('\n')} label="Copy codes" />
            <Button variant="ghost" size="sm" onClick={() => setRecoveryCodes(null)}>
              I&apos;ve saved them
            </Button>
          </div>
        </Alert>
      )}

      {enabled && !recoveryCodes && (
        <>
          <p className="flex items-start gap-2 text-sm text-soft">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-mint" aria-hidden />
            Logging in needs a code from your authenticator app
            {user.totpEnabledAt ? ` · on since ${formatDateTime(user.totpEnabledAt)}` : ''}.
          </p>
          {!disabling ? (
            <Button variant="ghost" size="sm" onClick={() => setDisabling(true)}>
              Turn off
            </Button>
          ) : (
            <form onSubmit={turnOff} className="space-y-4">
              {isAdmin && (
                <Alert tone="warning">Admin tools stop working until you turn two-factor back on.</Alert>
              )}
              <Input label="Password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
              <Input
                label="Authentication code"
                hint="Or one of your recovery codes."
                inputMode="numeric"
                autoComplete="one-time-code"
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
              <div className="flex gap-3">
                <Button type="button" variant="secondary" onClick={() => setDisabling(false)}>
                  Keep it on
                </Button>
                <Button type="submit" variant="danger" loading={busy} disabled={!password || code.trim().length < 6}>
                  Turn off two-factor
                </Button>
              </div>
            </form>
          )}
        </>
      )}

      {!enabled && !setup && (
        <>
          <p className="text-sm text-soft">
            Protect your account with a 6-digit code from an authenticator app (Google Authenticator, Authy, 1Password…) every time
            you log in.
            {isAdmin && <strong className="text-paper"> Admins must turn this on to use admin tools.</strong>}
          </p>
          <Button onClick={start} loading={busy}>
            Set up two-factor
          </Button>
        </>
      )}

      {!enabled && setup && (
        <form onSubmit={confirm} className="space-y-4">
          <ol className="list-decimal space-y-2 pl-5 text-sm text-soft">
            <li>Open your authenticator app and scan this QR code.</li>
            <li>Enter the 6-digit code it shows to finish.</li>
          </ol>
          <img src={setup.qrCode} alt="QR code for your authenticator app" width={200} height={200} className="rounded bg-white p-2" />
          <p className="text-xs text-moss">
            Can&apos;t scan? Enter this key manually: <span className="mono break-all text-paper">{setup.secret}</span>{' '}
            <CopyButton value={setup.secret} label="Copy key" />
          </p>
          <Input
            label="6-digit code"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
          <div className="flex gap-3">
            <Button type="button" variant="secondary" onClick={() => setSetup(null)}>
              Cancel
            </Button>
            <Button type="submit" loading={busy} disabled={!/^\d{6}$/.test(code.trim())}>
              Turn on two-factor
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}
