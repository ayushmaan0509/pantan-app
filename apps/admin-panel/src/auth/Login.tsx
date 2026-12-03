import { type FormEvent, useState } from 'react';

import { Button, Field } from '@/ui';

import { useAuth } from './AuthProvider';

export function Login() {
  const { signIn } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await signIn(email, password);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not sign in.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login">
      <form className="card" onSubmit={submit}>
        <div className="brand" style={{ color: 'var(--ink)', padding: '0 0 16px' }}>
          <span className="brand-mark" style={{ color: '#fff' }}>P</span>
          Pantan Admin
        </div>
        <Field label="Email" type="email" value={email} onChange={setEmail} autoFocus required />
        <Field label="Password" type="password" value={password} onChange={setPassword} required />
        {error ? <div className="banner banner-error">{error}</div> : null}
        <Button type="submit" variant="primary" loading={busy} disabled={!email || !password}>
          Sign in
        </Button>
        <p className="muted" style={{ fontSize: 12, marginTop: 14 }}>
          Admin accounts are created in the Supabase dashboard. App accounts can't sign in here.
        </p>
      </form>
    </div>
  );
}
