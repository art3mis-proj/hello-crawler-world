import "server-only";

type EmailContent = {
  to: string;
  subject: string;
  html: string;
  text: string;
  idempotencyKey: string;
  unsubscribeUrl?: string;
};

export class NoticeEmailConfigurationError extends Error {
  constructor() {
    super("Notice email configuration is missing.");
    this.name = "NoticeEmailConfigurationError";
  }
}

function configuration() {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.NOTICE_FROM_EMAIL;
  const replyTo = process.env.NOTICE_REPLY_TO;

  if (!apiKey || !from) throw new NoticeEmailConfigurationError();
  return { apiKey, from, replyTo };
}

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function emailShell(content: string) {
  return `<!doctype html><html><body style="margin:0;background:#151936;color:#fff;font-family:Arial,sans-serif"><div style="max-width:560px;margin:0 auto;padding:40px 24px"><p style="color:#33ffff;font-weight:700;letter-spacing:.08em">HELLOCRAWLER.WORLD</p>${content}<p style="margin-top:36px;color:#c8cbe3;font-size:13px;line-height:1.6">Unofficial, fan-powered, noncommercial. No newsletters. No marketers. Never sold.</p></div></body></html>`;
}

async function sendEmail(content: EmailContent) {
  const { apiKey, from, replyTo } = configuration();
  const headers: Record<string, string> = {};

  if (content.unsubscribeUrl) {
    headers["List-Unsubscribe"] = `<${content.unsubscribeUrl}>`;
    headers["List-Unsubscribe-Post"] = "List-Unsubscribe=One-Click";
  }

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "Idempotency-Key": content.idempotencyKey,
    },
    body: JSON.stringify({
      from,
      to: [content.to],
      subject: content.subject,
      html: content.html,
      text: content.text,
      ...(replyTo ? { reply_to: replyTo } : {}),
      ...(Object.keys(headers).length > 0 ? { headers } : {}),
    }),
  });

  const result = (await response.json().catch(() => null)) as { id?: string; message?: string } | null;
  if (!response.ok || !result?.id) {
    const detail = result?.message?.replace(/[\r\n]+/g, " ").slice(0, 200);
    throw new Error(
      `Email provider rejected the request (${response.status})${detail ? `: ${detail}` : "."}`,
    );
  }

  return result.id;
}

export function sendVerificationEmail(input: {
  to: string;
  verificationUrl: string;
  downloadUrl: string;
  unsubscribeUrl: string;
  idempotencyKey: string;
}) {
  const verificationUrl = escapeHtml(input.verificationUrl);
  const downloadUrl = escapeHtml(input.downloadUrl);
  const unsubscribeUrl = escapeHtml(input.unsubscribeUrl);

  return sendEmail({
    to: input.to,
    subject: "Confirm your Hello Crawler opening notice",
    idempotencyKey: input.idempotencyKey,
    html: emailShell(`<h1 style="font-size:28px;line-height:1.2">CONFIRM THE SIGNAL.</h1><p style="line-height:1.7">You asked for one email when hellocrawler.world opens. Confirm within seven days.</p><p style="margin:28px 0"><a href="${verificationUrl}" style="display:inline-block;background:#ff9933;color:#151936;padding:14px 20px;font-weight:800;text-decoration:none">CONFIRM OPENING NOTICE</a></p><p style="line-height:1.7">Your stickers are already unlocked: <a href="${downloadUrl}" style="color:#33ffff">download your stickers</a>.</p><p style="line-height:1.7">Didn’t request this? Ignore it and the address will be erased automatically, or <a href="${unsubscribeUrl}" style="color:#33ffff">remove it now</a>.</p>`),
    text: `CONFIRM THE SIGNAL\n\nYou asked for one email when hellocrawler.world opens. Confirm within seven days:\n${input.verificationUrl}\n\nYour stickers are already unlocked:\n${input.downloadUrl}\n\nDidn't request this? Ignore it and the address will be erased automatically, or remove it now:\n${input.unsubscribeUrl}\n\nUnofficial, fan-powered, noncommercial. No newsletters. No marketers. Never sold.`,
  });
}

export function sendLaunchNoticeEmail(input: {
  to: string;
  siteUrl: string;
  unsubscribeUrl: string;
  idempotencyKey: string;
}) {
  const siteUrl = escapeHtml(input.siteUrl);
  const unsubscribeUrl = escapeHtml(input.unsubscribeUrl);

  return sendEmail({
    to: input.to,
    subject: "Hello Crawler opens in 24 hours",
    idempotencyKey: input.idempotencyKey,
    unsubscribeUrl: input.unsubscribeUrl,
    html: emailShell(`<h1 style="font-size:28px;line-height:1.2">THE SIGNAL IS ALMOST LIVE.</h1><p style="line-height:1.7">hellocrawler.world opens in 24 hours. This is the one opening notice you requested.</p><p style="margin:28px 0"><a href="${siteUrl}" style="display:inline-block;background:#e3fa4b;color:#151936;padding:14px 20px;font-weight:800;text-decoration:none">VISIT HELLO CRAWLER</a></p><p style="line-height:1.7"><a href="${unsubscribeUrl}" style="color:#33ffff">Remove your address now</a>.</p>`),
    text: `THE SIGNAL IS ALMOST LIVE\n\nhellocrawler.world opens in 24 hours. This is the one opening notice you requested.\n\n${input.siteUrl}\n\nRemove your address now:\n${input.unsubscribeUrl}\n\nUnofficial, fan-powered, noncommercial. No newsletters. No marketers. Never sold.`,
  });
}
