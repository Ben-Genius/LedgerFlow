"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, LockKeyhole, Mail } from "lucide-react";
import { AuthFrame } from "@/components/auth/auth-frame";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/input";
import { useAuth } from "@/lib/providers/auth-provider";
import { errorMessage } from "@/lib/hooks/use-api";

export default function SignInPage() {
  const router = useRouter();
  const { status, signIn } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (status === "authenticated") router.replace("/dashboard");
  }, [status, router]);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await signIn({ email: email.trim(), password });
      router.replace("/dashboard");
    } catch (caught) {
      setError(errorMessage(caught, "Could not sign you in."));
      setLoading(false);
    }
  }

  return (
    <AuthFrame
      footer={
        <p className="text-center text-[13px] text-muted">
          New to LedgerFlow?{" "}
          <Link href="/sign-up" className="font-medium text-primary hover:underline">
            Create a workspace
          </Link>
        </p>
      }
    >
      <div className="mb-7">
        <h1 className="font-display text-[34px] font-medium tracking-[-0.035em]">Welcome back</h1>
        <p className="mt-1.5 text-sm leading-6 text-muted">
          Sign in to open your ledger and pick up where you left off.
        </p>
      </div>

      {error ? (
        <div className="mb-5 rounded-md border border-danger/25 bg-danger-soft px-3.5 py-2.5 text-[13px] leading-5 text-danger">
          {error}
        </div>
      ) : null}

      <form onSubmit={onSubmit} className="space-y-4">
        <Field label="Email" htmlFor="email" required>
          <div className="relative">
            <Mail className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
            <input
              id="email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="you@company.com"
              className="h-11 w-full rounded-[var(--radius-control)] border border-line-strong bg-surface pl-9.5 pr-3 text-sm placeholder:text-faint focus:border-primary focus:outline-none focus:ring-[3px] focus:ring-primary/15"
            />
          </div>
        </Field>

        <Field label="Password" htmlFor="password" required>
          <div className="relative">
            <LockKeyhole className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
            <input
              id="password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="Your password"
              className="h-11 w-full rounded-[var(--radius-control)] border border-line-strong bg-surface pl-9.5 pr-10 text-sm placeholder:text-faint focus:border-primary focus:outline-none focus:ring-[3px] focus:ring-primary/15"
            />
            <button
              type="button"
              onClick={() => setShowPassword((value) => !value)}
              aria-label={showPassword ? "Hide password" : "Show password"}
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-faint hover:bg-surface-2 hover:text-muted"
            >
              {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            </button>
          </div>
        </Field>

        <Button type="submit" variant="primary" size="lg" loading={loading} className="w-full">
          Sign in
        </Button>
      </form>

      <p className="mt-6 text-center text-[12px] leading-5 text-faint">
        Sessions last 15 minutes and renew quietly in the background.
      </p>
    </AuthFrame>
  );
}
