// backend/services/mailer.js
// Pluggable mail transport.
// - In test: saves sent emails to an in-memory queue.
// - Outside test with RESEND_API_KEY (unless MAIL_TRANSPORT=console): sends via Resend HTTP API using built-in fetch.
// - Otherwise: outputs a readable formatted email block to console.

const sentMailQueue = [];

async function sendViaResend({ to, subject, text, html, apiKey, from }) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 8000);

  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to: Array.isArray(to) ? to : [to],
        subject,
        ...(text ? { text } : {}),
        ...(html ? { html } : {}),
      }),
      signal: controller.signal,
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const errMsg = data?.message || data?.error?.message || `Resend HTTP ${response.status}`;
      console.error('Resend delivery failed:', errMsg);
      return { success: false, error: errMsg, provider: 'resend' };
    }

    return {
      success: true,
      id: data?.id || `resend-mail-${Date.now()}`,
      provider: 'resend',
    };
  } catch (err) {
    console.error('Resend transport error:', err?.message || err);
    return {
      success: false,
      error: err?.message || 'Resend transport failure',
      provider: 'resend',
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

async function sendMail({ to, subject, text, html }) {
  const mailItem = {
    to,
    subject,
    text,
    html,
    sentAt: new Date(),
  };

  if (process.env.NODE_ENV === 'test') {
    sentMailQueue.push(mailItem);
    return { success: true, id: `test-mail-${sentMailQueue.length}`, provider: 'test' };
  }

  const resendKey = (process.env.RESEND_API_KEY || '').trim();
  const transportMode = (process.env.MAIL_TRANSPORT || '').trim().toLowerCase();
  if (resendKey && transportMode !== 'console') {
    const from = (process.env.MAIL_FROM || '').trim() || 'OddSpot <onboarding@resend.dev>';
    return sendViaResend({ to, subject, text, html, apiKey: resendKey, from });
  }

  // Console transport for local development
  console.log('\n================== [OUTGOING EMAIL] ==================');
  console.log(`To:      ${to}`);
  console.log(`Subject: ${subject}`);
  console.log('------------------------------------------------------');
  console.log(text || html);
  console.log('======================================================\n');

  return { success: true, id: `console-mail-${Date.now()}`, provider: 'console' };
}

// Test inspection helpers
function __getSentMail() {
  return [...sentMailQueue];
}

function __clearSentMail() {
  sentMailQueue.length = 0;
}

module.exports = {
  sendMail,
  __getSentMail,
  __clearSentMail,
};
