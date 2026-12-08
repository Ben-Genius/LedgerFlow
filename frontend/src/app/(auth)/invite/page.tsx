"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Building2, Eye, EyeOff, LinkIcon, LockKeyhole, ShieldCheck, UserRound } from "lucide-react";
import { AuthFrame } from "@/components/auth/auth-frame";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/misc";
import { authApi } from "@/lib/api/endpoints";
import type { InvitationPreview } from "@/lib/api/types";
import { useAuth } from "@/lib/providers/auth-provider";
import { errorMessage } from "@/lib/hooks/use-api";
import { formatDate } from "@/lib/format";

const FIELD =
  "h-11 w-full rounded-[var(--radius-control)] border border-line-strong bg-surface pl-9.5 pr-3 text-sm placeholder:text-faint focus:border-primary focus:outline-none focus:ring-[3px] focus:ring-primary/15";

const CLOSED: Record<Exclude<InvitationPreview["state"], "open">, { title: string; body: string }> = {
  accepted: { title: "This invite was already used", body: "If it was you, sign in to open the organisation." },
  expired: { title: "This invite has expired", body: "Ask the person who invited you to send a new link." },
  revoked: { title: "This invite was cancelled", body: "Ask the person who invited you to send a new link." },
};

export default function InvitePage() {
  const router = useRouter();
  const { acceptInvitation } = useAuth();
  const [token, setToken] = useState<string | null>(null);
  const [preview, setPreview] = useState<InvitationPreview | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [fullName, setFullName] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // The token is after "#", so it only exists in the browser.
  useEffect(() => {
    const value = window.location.hash.replace(/^#/, "").trim();
    if (!value) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the hash is only readable after mount
      setLoadError("This invite link is incomplete. Copy the whole link from the message you received.");
      return;
    }
    setToken(value);
    authApi
      .previewInvitation(value)
      .then((data) => {
        setPreview(data);
        setFullName(data.fullName ?? "");
      })
      .catch((caught) => setLoadError(errorMessage(caught, "This invite link is not valid.")));
  }, []);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!token || !preview) return;
    setError(null);
    if (!preview.accountExists && password.length < 10) {
      setError("Choose a password of at least 10 characters.");
      return;
    }
    setBusy(true);
    try {
      await acceptInvitation({
        token,
        password,
        fullName: preview.accountExists ? undefined : fullName.trim(),
      });
      // Drop the token from the address bar and history.
      window.history.replaceState(null, "", "/invite");
      router.replace("/dashboard");
    } catch (caught) {
      setError(errorMessage(caught, "Could not accept the invite."));
      setBusy(false);
    }
  }

  const closed = preview && preview.state !== "open" ? CLOSED[preview.state] : null;

  return (
    <AuthFrame
      footer={
        <p className="text-center text-[13px] text-muted">
          Already a member?{" "}
          <Link href="/sign-in" className="font-medium text-primary hover:underline">
            Sign in
          </Link>
        </p>
      }
    >
      {loadError || closed ? (
        <div>
          <span className="grid size-11 place-items-center rounded-full bg-warning-soft text-warning">
            <LinkIcon className="size-5" />
          </span>
          <h1 className="mt-5 font-display text-[30px] font-medium tracking-[-0.035em]">
            {closed?.title ?? "This invite link does not work"}
          </h1>
          <p className="mt-2 text-sm leading-6 text-muted">{closed?.body ?? loadError}</p>
        </div>
      ) : !preview ? (
        <div className="space-y-4">
          <Skeleton className="h-10 w-3/4" />
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-11 w-full" />
        </div>
      ) : (
        <>
          <div className="mb-6">
            <h1 className="font-display text-[32px] font-medium leading-[1.1] tracking-[-0.035em]">
              Join {preview.organisationName}
            </h1>
            <p className="mt-2 text-sm leading-6 text-muted">
              {preview.invitedBy ? `${preview.invitedBy} invited you` : "You've been invited"} to LedgerFlow.
            </p>
          </div>

          <dl className="mb-6 grid gap-px overflow-hidden rounded-[var(--radius-card)] border border-line bg-line text-[13px]">
            {[
              { icon: <Building2 className="size-4" />, label: "Organisation", value: preview.organisationName },
              { icon: <ShieldCheck className="size-4" />, label: "Your role", value: preview.roleName },
              { icon: <UserRound className="size-4" />, label: "Email", value: preview.email },
            ].map((row) => (
              <div key={row.label} className="flex items-center gap-3 bg-surface px-4 py-2.5">
                <span className="text-faint">{row.icon}</span>
                <dt className="w-28 shrink-0 text-muted">{row.label}</dt>
                <dd className="min-w-0 truncate font-medium">{row.value}</dd>
              </div>
            ))}
          </dl>

          {error ? (
            <div className="mb-5 rounded-lg border border-danger/25 bg-danger-soft px-3.5 py-2.5 text-[13px] leading-5 text-danger">
              {error}
            </div>
          ) : null}

          <form onSubmit={onSubmit} className="space-y-4">
            {preview.accountExists ? null : (
              <Field label="Your full name" htmlFor="invite-full-name" required>
                <div className="relative">
                  <UserRound className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
                  <input
                    id="invite-full-name"
                    required
                    minLength={2}
                    autoComplete="name"
                    value={fullName}
                    onChange={(event) => setFullName(event.target.value)}
                    placeholder="Kofi Mensah"
                    className={FIELD}
                  />
                </div>
              </Field>
            )}
            <Field
              label={preview.accountExists ? "Your LedgerFlow password" : "Choose a password"}
              htmlFor="invite-password"
              hint={
                preview.accountExists
                  ? `You already have an account as ${preview.email}. Confirm it's you.`
                  : "At least 10 characters."
              }
              required
            >
              <div className="relative">
                <LockKeyhole className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
                <input
                  id="invite-password"
                  type={showPassword ? "text" : "password"}
                  required
                  autoComplete={preview.accountExists ? "current-password" : "new-password"}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  className={`${FIELD} pr-10`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((value) => !value)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-faint hover:bg-surface-2 hover:text-muted"
                >
                  {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
            </Field>
            <Button type="submit" variant="primary" size="lg" loading={busy} className="w-full">
              {preview.accountExists ? "Accept and sign in" : "Create account and join"}
            </Button>
          </form>

          <p className="mt-5 text-center text-[12px] leading-5 text-faint">
            This link works once and expires on {formatDate(preview.expiresAt, "long")}.
          </p>
        </>
      )}
    </AuthFrame>
  );
}
