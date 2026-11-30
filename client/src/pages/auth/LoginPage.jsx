import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AuthLayout } from '../../components/layout/AppLayout.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { Alert } from '../../components/ui/Feedback.jsx';
import { Input } from '../../components/ui/Field.jsx';
import { safeRedirect } from '../../lib/forms.js';
import { useAuthStore } from '../../store/authStore.js';
import { usePageTitle } from '../../hooks/usePageTitle.js';

export default function LoginPage() {
  usePageTitle('Log in');
  const login = useAuthStore((s) => s.login);
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [form, setForm] = useState({ email: '', password: '', code: '' });
  const [needsCode, setNeedsCode] = useState(false);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);

  const update = (field) => (e) => setForm((f) => ({ ...f, [field]: e.target.value }));

  async function handleSubmit(e) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const { code, ...credentials } = form;
      const result = await login(needsCode ? { ...credentials, code: code.trim() } : credentials);
      if (result?.mfaRequired) {
        setNeedsCode(true);
        return;
      }
      navigate(safeRedirect(params.get('next')), { replace: true });
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }

  if (needsCode) {
    return (
      <AuthLayout title="Two-factor code" subtitle="Open your authenticator app and enter the 6-digit code for Nexlm.">
        <form onSubmit={handleSubmit} className="space-y-5" noValidate>
          {error && <Alert tone="error">{error.message}</Alert>}
          <Input
            label="Authentication code"
            hint="Lost your phone? Enter one of your recovery codes instead."
            inputMode="numeric"
            autoComplete="one-time-code"
            autoFocus
            value={form.code}
            onChange={update('code')}
            required
          />
          <Button type="submit" size="lg" className="w-full" loading={loading} disabled={form.code.trim().length < 6}>
            Verify and log in
          </Button>
          <button
            type="button"
            className="link text-sm"
            onClick={() => {
              setNeedsCode(false);
              setError(null);
              setForm((f) => ({ ...f, code: '' }));
            }}
          >
            Use a different account
          </button>
        </form>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Welcome back" subtitle="Log in to trade XLM for Naira.">
      <form onSubmit={handleSubmit} className="space-y-5" noValidate>
        {error && <Alert tone="error">{error.message}</Alert>}
        <Input label="Email" type="email" autoComplete="email" value={form.email} onChange={update('email')} required />
        <div>
          <Input
            label="Password"
            type="password"
            autoComplete="current-password"
            value={form.password}
            onChange={update('password')}
            required
          />
          <Link to="/forgot-password" className="link mt-2 inline-block text-xs">
            Forgot password?
          </Link>
        </div>
        <Button type="submit" size="lg" className="w-full" loading={loading}>
          Log in
        </Button>
        <p className="text-sm text-moss">
          New to Nexlm?{' '}
          <Link to="/register" className="link">
            Create an account
          </Link>
        </p>
      </form>
    </AuthLayout>
  );
}
