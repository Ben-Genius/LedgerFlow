import { z } from 'zod';

const email = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email('Enter a valid email address').max(320));

const name = (label: string) =>
  z
    .string()
    .trim()
    .min(2, `${label} must be at least 2 characters`)
    .max(200, `${label} must be at most 200 characters`);

export const registerSchema = z.object({
  fullName: name('Full name'),
  email,
  password: z
    .string()
    .min(10, 'Password must be at least 10 characters')
    .max(128, 'Password must be at most 128 characters'),
  organisationName: name('Organisation name'),
  companyName: name('Company name').optional(),
});

export const loginSchema = z.object({
  email,
  password: z.string().min(1, 'Enter your password').max(128),
});

export type RegisterInput = z.output<typeof registerSchema>;
export type LoginInput = z.output<typeof loginSchema>;

const inviteToken = z.string().trim().min(20, 'This invitation link is not valid').max(200);

export const invitationPreviewSchema = z.object({ token: inviteToken });

export const acceptInvitationSchema = z.object({
  token: inviteToken,
  password: z.string().min(1, 'Enter a password').max(128, 'Password must be at most 128 characters'),
  /** Needed only when the invited email has no LedgerFlow account yet. */
  fullName: name('Full name').optional(),
});

export type InvitationPreviewInput = z.output<typeof invitationPreviewSchema>;
export type AcceptInvitationInput = z.output<typeof acceptInvitationSchema>;
