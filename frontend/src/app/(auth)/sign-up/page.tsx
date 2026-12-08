"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, LockKeyhole, Mail, Building2, UserRound } from "lucide-react";
import { AuthFrame } from "@/components/auth/auth-frame";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/input";
import { useAuth } from "@/lib/providers/auth-provider";
import { errorMessage } from "@/lib/hooks/use-api";

export default function SignUpPage() {
  const router = useRouter();
  const { status, signUp } = useAuth();
  const [form, setForm] = useState({
    fullName: "",
    email: "",
    organisationName: "",
    companyName: "",
    password: "",
  });
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (status === "authenticated") router.replace("/dashboard");
  }, [status, router]);

  const update = (key: keyof typeof form, value: string) =>
    setForm((current) => ({ ...current, [key]: value }));

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    if (form.password.length < 10) {
      setError("Choose a password with at least 10 characters.");
      return;
    }
    setLoading(true);
    try {
      await signUp({
        fullName: form.fullName.trim(),
        email: form.email.trim(),
        password: form.password,
        organisationName: form.organisationName.trim(),
        companyName: form.companyName.trim() || undefined,
      });
      router.replace("/dashboard");
    } catch (caught) {
      setError(errorMessage(caught, "Could not create your workspace."));
      setLoading(false);
    }
  }

  const inputClass =
    "h-11 w-full rounded-[var(--radius-control)] border border-line-strong bg-surface pl-9.5 pr-3 text-sm placeholder:text-faint focus:border-primary focus:outline-none focus:ring-[3px] focus:ring-primary/15";
  const iconClass =
    "pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint";

  return (
    <AuthFrame
      footer={
        <p className="text-center text-[13px] text-muted">
          Already have an account?{" "}
          <Link href="/sign-in" className="font-medium text-primary hover:underline">
            Sign in
          </Link>
        </p>
      }
    >
      <div className="mb-6">
        <h1 className="font-display text-[34px] font-medium tracking-[-0.035em]">Start your ledger</h1>
        <p className="mt-1.5 text-sm leading-6 text-muted">
          Create a workspace, your first company, and a chart of accounts in one step.
        </p>
      </div>

      {error ? (
        <div className="mb-5 rounded-md border border-danger/25 bg-danger-soft px-3.5 py-2.5 text-[13px] leading-5 text-danger">
          {error}
        </div>
      ) : null}

      <form onSubmit={onSubmit} className="space-y-3.5">
        <div className="grid gap-3.5 sm:grid-cols-2">
          <Field label="Your name" htmlFor="fullName" required>
            <div className="relative">
              <UserRound className={iconClass} />
              <input
                id="fullName"
                required
                autoComplete="name"
                value={form.fullName}
                onChange={(event) => update("fullName", event.target.value)}
                placeholder="Ama Mensah"
                className={inputClass}
              />
            </div>
          </Field>
          <Field label="Work email" htmlFor="email" required>
            <div className="relative">
              <Mail className={iconClass} />
              <input
                id="email"
                type="email"
                required
                autoComplete="email"
                value={form.email}
                onChange={(event) => update("email", event.target.value)}
                placeholder="ama@company.com"
                className={inputClass}
              />
            </div>
          </Field>
        </div>

        <Field label="Organisation" htmlFor="organisationName" hint="The group that owns your companies." required>
          <div className="relative">
            <Building2 className={iconClass} />
            <input
              id="organisationName"
              required
              value={form.organisationName}
              onChange={(event) => update("organisationName", event.target.value)}
              placeholder="Mensah Holdings"
              className={inputClass}
            />
          </div>
        </Field>

        <Field label="First company" htmlFor="companyName" hint="Optional — defaults to your organisation name.">
          <div className="relative">
            <Building2 className={iconClass} />
            <input
              id="companyName"
              value={form.companyName}
              onChange={(event) => update("companyName", event.target.value)}
              placeholder="Mensah Trading Ltd"
              className={inputClass}
            />
          </div>
        </Field>

        <Field label="Password" htmlFor="password" hint="At least 10 characters." required>
          <div className="relative">
            <LockKeyhole className={iconClass} />
            <input
              id="password"
              type={showPassword ? "text" : "password"}
              required
              minLength={10}
              autoComplete="new-password"
              value={form.password}
              onChange={(event) => update("password", event.target.value)}
              placeholder="Choose a strong password"
              className={`${inputClass} pr-10`}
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

        <p className="text-[11.5px] leading-5 text-faint">
          By creating a workspace you confirm you are authorised to keep books for this
          organisation.
        </p>

        <Button type="submit" variant="primary" size="lg" loading={loading} className="w-full">
          Create workspace
        </Button>
      </form>
    </AuthFrame>
  );
}
