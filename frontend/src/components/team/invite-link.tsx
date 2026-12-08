"use client";

import { useState } from "react";
import { Check, Copy, Mail, MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/format";
import type { InviteResult } from "@/lib/api/types";

/** Invite links carry the token after "#": browsers never send that part to a server or log it. */
export function inviteUrl(token: string): string {
  return `${window.location.origin}/invite#${token}`;
}

/** The one-time link with ways to send it. LedgerFlow sends no email itself. */
export function InviteLinkPanel({ result, organisationName }: { result: InviteResult; organisationName: string }) {
  const [copied, setCopied] = useState(false);
  const url = inviteUrl(result.token);
  const expires = formatDate(result.invitation.expiresAt, "long");
  const message = `You're invited to join ${organisationName} on LedgerFlow as ${result.invitation.role.name}. Open this link to accept (it works once and expires on ${expires}):\n${url}`;

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      // Clipboard can be blocked; select the text so it can be copied by hand.
      document.getElementById("invite-url")?.focus();
      return;
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="space-y-4">
      <div className="rounded-[var(--radius-card)] border border-success/25 bg-success-soft px-4 py-3 text-[13px] text-success">
        Invite ready for <span className="font-medium">{result.invitation.email}</span> as {result.invitation.role.name}.
      </div>
      <div>
        <label htmlFor="invite-url" className="mb-1.5 block text-[13px] font-medium">
          Invite link
        </label>
        <div className="flex gap-2">
          <input
            id="invite-url"
            readOnly
            value={url}
            onFocus={(event) => event.target.select()}
            className="h-10.5 min-w-0 flex-1 rounded-[var(--radius-field)] border border-line-strong bg-surface-2 px-3 font-mono text-[12px] text-muted"
          />
          <Button variant="primary" onClick={copy} className="shrink-0">
            {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
            {copied ? "Copied" : "Copy"}
          </Button>
        </div>
        <p className="mt-1.5 text-[12px] text-muted">
          Works once and expires on {expires}. It is shown only now: if it gets lost, create a new link from Invitations.
        </p>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <a
          href={`https://wa.me/?text=${encodeURIComponent(message)}`}
          target="_blank"
          rel="noreferrer"
          className="flex h-10 items-center justify-center gap-2 rounded-lg border border-line text-[13px] font-medium hover:bg-surface-2"
        >
          <MessageCircle className="size-4 text-success" /> Send on WhatsApp
        </a>
        <a
          href={`mailto:${result.invitation.email}?subject=${encodeURIComponent(`Join ${organisationName} on LedgerFlow`)}&body=${encodeURIComponent(message)}`}
          className="flex h-10 items-center justify-center gap-2 rounded-lg border border-line text-[13px] font-medium hover:bg-surface-2"
        >
          <Mail className="size-4 text-primary" /> Send by email
        </a>
      </div>
    </div>
  );
}
