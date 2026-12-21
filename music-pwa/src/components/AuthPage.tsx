import { useState, type FormEvent } from 'react'
import { AlertCircle, CheckCircle2, KeyRound, LoaderCircle, Lock, Mail, Music2 } from 'lucide-react'
import { sendPasswordReset, signInWithEmail, signInWithOAuth, signUpWithEmail, updatePassword } from '../services/supabase'

export type AuthView = 'login' | 'register' | 'forgot' | 'reset'

interface AuthPageProps {
  initialView?: AuthView
  onResetComplete?: () => void
}

export function AuthPage({ initialView = 'login', onResetComplete }: AuthPageProps) {
  const [view, setView] = useState<AuthView>(initialView)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  function switchView(next: AuthView) {
    setView(next)
    setError('')
    setMessage('')
  }

  async function handleOAuth(provider: 'google' | 'github') {
    if (busy) return
    setError('')
    setMessage('')
    setBusy(true)
    try {
      await signInWithOAuth(provider)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'OAuth sign-in failed.')
      setBusy(false)
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setError('')
    setMessage('')
    setBusy(true)

    try {
      if (view === 'login') {
        await signInWithEmail(email, password)
      } else if (view === 'register') {
        if (password.length < 6) {
          throw new Error('Password must be at least 6 characters.')
        }
        if (password !== confirmPassword) {
          throw new Error('Passwords do not match.')
        }
        const data = await signUpWithEmail(email, password)
        if (!data.session) {
          setMessage('Account created! Check your email to confirm your address, then sign in.')
          setView('login')
          setPassword('')
          setConfirmPassword('')
        }
      } else if (view === 'forgot') {
        await sendPasswordReset(email)
        setMessage('Password reset link sent! Check your email inbox.')
      } else if (view === 'reset') {
        if (password.length < 6) {
          throw new Error('Password must be at least 6 characters.')
        }
        if (password !== confirmPassword) {
          throw new Error('Passwords do not match.')
        }
        await updatePassword(password)
        setMessage('Password updated! Entering your account...')
        onResetComplete?.()
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="grid min-h-dvh place-items-center bg-[#090b0d] px-4 py-10 text-[#f3f4ef] selection:bg-[#b5ef68] selection:text-[#13200a]">
      <div className="w-full max-w-md rounded-[28px] border border-white/[0.08] bg-[#111517] p-6 shadow-2xl shadow-black/40 sm:p-8">
        <div className="flex items-center gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-[#b5ef68] text-[#17220e] shadow-[0_8px_30px_rgba(181,239,104,.16)]">
            <Music2 size={20} />
          </span>
          <div>
            <span className="block text-[17px] font-bold tracking-[-0.04em]">VYBEON</span>
            <span className="block text-[8px] font-semibold uppercase tracking-[0.23em] text-[#727a78]">Feel every frequency.</span>
          </div>
        </div>

        <h1 className="mt-7 text-2xl font-semibold tracking-tight">
          {view === 'login' && 'Sign in to VYBEON'}
          {view === 'register' && 'Create your account'}
          {view === 'forgot' && 'Reset your password'}
          {view === 'reset' && 'Set a new password'}
        </h1>
        <p className="mt-1.5 text-xs leading-5 text-[#8d9692]">
          {view === 'login' && 'Enter your email and password to access your music.'}
          {view === 'register' && 'Register with your email to save favorites and playlists.'}
          {view === 'forgot' && 'Enter your email address and we will send you a password reset link.'}
          {view === 'reset' && 'Choose a new password for your Raaga account.'}
        </p>

        {error && (
          <div role="alert" className="mt-5 flex items-start gap-2 rounded-xl border border-rose-300/15 bg-rose-300/[0.06] p-3 text-xs leading-5 text-rose-100">
            <AlertCircle size={15} className="mt-0.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {message && (
          <div role="status" className="mt-5 flex items-start gap-2 rounded-xl border border-[#b5ef68]/20 bg-[#b5ef68]/[0.07] p-3 text-xs leading-5 text-[#d9f6b5]">
            <CheckCircle2 size={15} className="mt-0.5 shrink-0" />
            <span>{message}</span>
          </div>
        )}

        {(view === 'login' || view === 'register') && (
          <div className="mt-6">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleOAuth('google')}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/10 bg-[#0b0e10] px-4 py-2.5 text-xs font-medium text-[#f3f4ef] transition hover:border-[#b5ef68]/40 hover:bg-white/[0.04] disabled:opacity-50"
            >
              Continue with Google
            </button>
            <div className="my-5 flex items-center gap-3 text-[10px] uppercase tracking-[0.2em] text-[#727a78]">
              <span className="h-px flex-1 bg-white/[0.08]" />
              <span>or</span>
              <span className="h-px flex-1 bg-white/[0.08]" />
            </div>
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-6 space-y-4">
          {view !== 'reset' && (
            <label className="block">
              <span className="mb-1.5 block text-xs font-medium text-[#cbd1cd]">Email address</span>
              <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-[#0b0e10] px-3 focus-within:border-[#b5ef68]/50">
                <Mail size={15} className="shrink-0 text-[#727a78]" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.currentTarget.value)}
                  placeholder="you@example.com"
                  className="w-full bg-transparent py-3 text-sm outline-none placeholder:text-[#555d5a]"
                />
              </div>
            </label>
          )}

          {(view === 'login' || view === 'register' || view === 'reset') && (
            <label className="block">
              <span className="mb-1.5 block text-xs font-medium text-[#cbd1cd]">
                {view === 'reset' ? 'New password' : 'Password'}
              </span>
              <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-[#0b0e10] px-3 focus-within:border-[#b5ef68]/50">
                <Lock size={15} className="shrink-0 text-[#727a78]" />
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.currentTarget.value)}
                  placeholder="••••••••"
                  className="w-full bg-transparent py-3 text-sm outline-none placeholder:text-[#555d5a]"
                />
              </div>
            </label>
          )}

          {(view === 'register' || view === 'reset') && (
            <label className="block">
              <span className="mb-1.5 block text-xs font-medium text-[#cbd1cd]">Confirm password</span>
              <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-[#0b0e10] px-3 focus-within:border-[#b5ef68]/50">
                <KeyRound size={15} className="shrink-0 text-[#727a78]" />
                <input
                  type="password"
                  required
                  minLength={6}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.currentTarget.value)}
                  placeholder="••••••••"
                  className="w-full bg-transparent py-3 text-sm outline-none placeholder:text-[#555d5a]"
                />
              </div>
            </label>
          )}

          {view === 'login' && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => switchView('forgot')}
                className="text-xs text-[#b5ef68] hover:underline"
              >
                Forgot password?
              </button>
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#b5ef68] py-3 text-xs font-bold text-[#17220e] transition hover:bg-[#caf58f] disabled:opacity-50"
          >
            {busy && <LoaderCircle size={15} className="animate-spin" />}
            {view === 'login' && (busy ? 'Signing in...' : 'Sign in')}
            {view === 'register' && (busy ? 'Creating account...' : 'Create account')}
            {view === 'forgot' && (busy ? 'Sending link...' : 'Send reset link')}
            {view === 'reset' && (busy ? 'Updating password...' : 'Update password')}
          </button>
        </form>

        <div className="mt-6 border-t border-white/[0.07] pt-5 text-center text-xs text-[#8d9692]">
          {view === 'login' && (
            <>
              Don&apos;t have an account?{' '}
              <button type="button" onClick={() => switchView('register')} className="font-semibold text-[#b5ef68] hover:underline">
                Register
              </button>
            </>
          )}
          {(view === 'register' || view === 'forgot') && (
            <>
              Already have an account?{' '}
              <button type="button" onClick={() => switchView('login')} className="font-semibold text-[#b5ef68] hover:underline">
                Sign in
              </button>
            </>
          )}
        </div>
      </div>
    </main>
  )
}
