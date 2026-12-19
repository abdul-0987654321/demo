import 'dotenv/config';
import { createCommentAutomation, getAccounts } from './zernio.js';

const TRIGGER_KEYWORDS = ['BOT', 'POST', 'yes', 'interested', 'need', 'price', 'demo'];

async function resolveProfileId(accountId) {
  if (process.env.ZERNIO_PROFILE_ID?.trim()) {
    return process.env.ZERNIO_PROFILE_ID.trim();
  }
  const accounts = await getAccounts();
  const match = accounts.find((a) => a.accountId === accountId) || accounts[0];
  if (!match?.profileId) {
    throw new Error(
      'ZERNIO_PROFILE_ID is not set and could not be auto-detected from GET /v1/accounts.'
    );
  }
  return match.profileId;
}

async function main() {
  const fbAccountId = process.env.ZERNIO_FB_ACCOUNT_ID?.trim();
  const igAccountId = process.env.ZERNIO_IG_ACCOUNT_ID?.trim();

  if (!fbAccountId && !igAccountId) {
    throw new Error(
      'Set at least ZERNIO_FB_ACCOUNT_ID (and/or ZERNIO_IG_ACCOUNT_ID) in .env first.'
    );
  }

  if (fbAccountId) {
    const profileId = await resolveProfileId(fbAccountId);
    const fbRes = await createCommentAutomation({
      profileId,
      accountId: fbAccountId,
      name: 'Abdul Dev Facebook Public Reply',
      keywords: TRIGGER_KEYWORDS,
      commentReply: 'Here you can check the demos and contact me: https://abduldev.tech',
    });
    console.log('Facebook public comment automation created:', JSON.stringify(fbRes));
  } else {
    console.log('Skipping Facebook rule: ZERNIO_FB_ACCOUNT_ID is not set.');
  }

  if (igAccountId) {
    const profileId = await resolveProfileId(igAccountId);
    const igRes = await createCommentAutomation({
      profileId,
      accountId: igAccountId,
      name: 'Abdul Dev Instagram Public Reply',
      keywords: TRIGGER_KEYWORDS,
      commentReply:
        'Here you can check the demos and contact me: abduldev.tech (link is also in my bio!)',
    });
    console.log('Instagram public comment automation created:', JSON.stringify(igRes));
  } else {
    console.log('Skipping Instagram rule: ZERNIO_IG_ACCOUNT_ID is not set (appeal pending).');
  }
}

main().catch((err) => {
  console.error('Setup comment rules failed:', err.message);
  process.exit(1);
});
