async function sendViaResendApi({ apiKey, from, to, subject, html }) {
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ from, to, subject, html }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.message || data?.error || `Resend API failed (${res.status})`);
  }
  return data;
}

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export async function sendRunReportEmail(report) {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const to = process.env.NOTIFICATION_EMAIL?.trim() || 'abdulraheemq59@gmail.com';
  const from = process.env.RESEND_FROM_EMAIL?.trim() || 'onboarding@resend.dev';

  if (!apiKey) {
    return { sent: false, skipped: true, reason: 'RESEND_API_KEY not configured' };
  }

  const isError = report.status === 'error';
  const isDryRun = report.status === 'dry_run';
  const subjectPrefix = isError
    ? '[ERROR]'
    : isDryRun
    ? '[DRY RUN]'
    : '[PUBLISHED]';

  const subject = `${subjectPrefix} Abdul Dev Post #${report.topicIndex} (Cycle ${report.cycleNumber}) — ${report.topicTitle}`;

  const statusBadgeColor = isError ? '#b91c1c' : isDryRun ? '#92400e' : '#04342C';
  const statusBadgeBg = isError ? '#fee2e2' : isDryRun ? '#fef3c7' : '#9FE1CB';

  const linksHtml = [];
  if (report.facebookUrl) {
    linksHtml.push(
      `<a href="${escapeHtml(report.facebookUrl)}" style="display:inline-block;padding:10px 16px;background:#04342C;color:#E1F5EE;text-decoration:none;border-radius:6px;font-weight:700;margin:0 8px 8px 0;">View Facebook Post &rarr;</a>`
    );
  }
  if (report.linkedinUrl) {
    linksHtml.push(
      `<a href="${escapeHtml(report.linkedinUrl)}" style="display:inline-block;padding:10px 16px;background:#04342C;color:#E1F5EE;text-decoration:none;border-radius:6px;font-weight:700;margin:0 8px 8px 0;">View LinkedIn Post &rarr;</a>`
    );
  }
  if (report.instagramUrl) {
    linksHtml.push(
      `<a href="${escapeHtml(report.instagramUrl)}" style="display:inline-block;padding:10px 16px;background:#04342C;color:#E1F5EE;text-decoration:none;border-radius:6px;font-weight:700;margin:0 8px 8px 0;">View Instagram Post &rarr;</a>`
    );
  }

  const nextSlotsHtml = (report.nextRuns || [])
    .map(
      (slot) =>
        `<li style="margin-bottom:4px;"><strong>${escapeHtml(slot.label)}:</strong> ${escapeHtml(
          slot.utc
        )} &nbsp;|&nbsp; ${escapeHtml(slot.pkt)}</li>`
    )
    .join('');

  const html = `
  <div style="font-family:Inter,Arial,sans-serif;background:#E1F5EE;padding:24px;color:#04342C;">
    <div style="max-width:640px;margin:0 auto;background:#ffffff;border:1px solid #9FE1CB;border-radius:12px;overflow:hidden;">
      <div style="background:#04342C;color:#E1F5EE;padding:20px 24px;">
        <div style="font-size:12px;letter-spacing:0.12em;color:#9FE1CB;font-weight:700;">ABDUL DEV &middot; DAILY AUTOMATION</div>
        <h1 style="margin:6px 0 0;font-size:20px;color:#E1F5EE;">${escapeHtml(report.topicTitle)}</h1>
      </div>
      <div style="padding:24px;">
        <div style="margin-bottom:16px;">
          <span style="display:inline-block;padding:5px 12px;border-radius:999px;font-size:12px;font-weight:700;background:${statusBadgeBg};color:${statusBadgeColor};text-transform:uppercase;">
            ${escapeHtml(report.status)}
          </span>
        </div>

        <table style="width:100%;border-collapse:collapse;font-size:14px;margin-bottom:18px;">
          <tr><td style="padding:6px 0;color:#475569;width:140px;">Topic #</td><td style="padding:6px 0;font-weight:700;">#${escapeHtml(report.topicIndex)} (${escapeHtml(report.mediaKind || report.topicType)})</td></tr>
          <tr><td style="padding:6px 0;color:#475569;">Cycle #</td><td style="padding:6px 0;font-weight:700;">Cycle ${escapeHtml(report.cycleNumber)}</td></tr>
          <tr><td style="padding:6px 0;color:#475569;">Slot (UTC)</td><td style="padding:6px 0;font-weight:700;">${escapeHtml(report.slotLabel || 'Manual')} (${escapeHtml(report.runAtUtc)})</td></tr>
        </table>

        ${
          report.error
            ? `<div style="background:#fef2f2;border:1px solid #fecaca;color:#b91c1c;padding:12px 14px;border-radius:8px;margin-bottom:18px;font-size:13px;"><strong>Error:</strong> ${escapeHtml(report.error)}</div>`
            : ''
        }

        ${
          linksHtml.length > 0
            ? `<div style="margin-bottom:20px;">${linksHtml.join('')}</div>`
            : `<p style="font-size:13px;color:#475569;margin-bottom:18px;">No live post links (Dry Run or publish did not return URLs).</p>`
        }

        ${
          report.captionPreview
            ? `<div style="background:#f8fafc;border-left:4px solid #04342C;padding:12px 14px;margin-bottom:18px;font-size:13px;white-space:pre-wrap;">${escapeHtml(report.captionPreview)}</div>`
            : ''
        }

        <div style="border-top:1px solid #e2e8f0;padding-top:14px;font-size:13px;">
          <strong>Next Scheduled Runs:</strong>
          <ul style="padding-left:18px;margin:8px 0 0;">${nextSlotsHtml}</ul>
        </div>
      </div>
      <div style="background:#f1f5f9;padding:12px 24px;font-size:12px;color:#64748b;">
        abduldev.tech &middot; Automated Social System
      </div>
    </div>
  </div>`;

  const response = await sendViaResendApi({
    apiKey,
    from,
    to,
    subject,
    html,
  });

  return { sent: true, id: response?.id || null };
}
