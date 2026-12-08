import "server-only";
import { siteUrl } from "@/lib/env";

export interface SendResult {
  status: "sent" | "failed" | "skipped";
  providerId?: string;
  error?: string;
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

/**
 * Sends a "feedback available" email via the Resend REST API.
 * Deliberately contains NO scores or grades — only the assessment name and a
 * link that requires the student to sign in.
 */
export async function sendFeedbackNotification(opts: {
  to: string;
  studentName: string;
  courseCode: string;
  assessmentTitle: string;
  feedbackId: string;
}): Promise<SendResult> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return { status: "skipped", error: "RESEND_API_KEY is not configured" };
  const from = process.env.EMAIL_FROM || "Assessment Feedback <onboarding@resend.dev>";
  const link = `${siteUrl()}/student/feedback/${opts.feedbackId}`;
  const name = escapeHtml(opts.studentName || "there");
  const title = escapeHtml(opts.assessmentTitle);
  const course = escapeHtml(opts.courseCode);

  const html = `<!doctype html><html><body style="margin:0;background:#f4f6fb;font-family:Segoe UI,Arial,sans-serif;color:#1f2937">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
  <table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border-radius:12px;padding:32px">
  <tr><td>
    <p style="margin:0 0 8px;font-size:13px;color:#6366f1;font-weight:600;letter-spacing:.04em;text-transform:uppercase">${course}</p>
    <h1 style="margin:0 0 16px;font-size:20px">Your feedback for ${title} is ready</h1>
    <p style="margin:0 0 16px;line-height:1.6">Hi ${name},</p>
    <p style="margin:0 0 24px;line-height:1.6">Your instructor has published personalised feedback for <strong>${title}</strong>, including your strengths, areas to work on and recommendations for improvement.</p>
    <p style="margin:0 0 24px"><a href="${link}" style="display:inline-block;background:#4f46e5;color:#fff;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:600">View your feedback</a></p>
    <p style="margin:0;font-size:12px;color:#6b7280;line-height:1.6">For your privacy, results are only shown after you sign in. If you did not expect this email, you can ignore it.</p>
  </td></tr></table></td></tr></table></body></html>`;
  const text = `Hi ${opts.studentName || "there"},\n\nYour feedback for ${opts.assessmentTitle} (${opts.courseCode}) is ready.\nSign in to view it: ${link}\n\nFor your privacy, results are only shown after you sign in.`;

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from,
        to: [opts.to],
        subject: `Feedback available: ${opts.assessmentTitle} (${opts.courseCode})`,
        html,
        text,
      }),
      signal: AbortSignal.timeout(15_000),
    });
    const body = (await res.json().catch(() => ({}))) as { id?: string; message?: string; name?: string };
    if (!res.ok) return { status: "failed", error: body.message || `Resend responded ${res.status}` };
    return { status: "sent", providerId: body.id };
  } catch (e) {
    return { status: "failed", error: e instanceof Error ? e.message : "Unknown email error" };
  }
}
