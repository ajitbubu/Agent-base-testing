import { signDevelopmentToken } from "./auth.js";

// Local-dev convenience token. Defaults to a 12h TTL (override with a 4th CLI arg or
// DEV_TOKEN_TTL, in seconds) so it doesn't expire mid-session and make the web UI look
// "broken" with empty/auth-error states. signDevelopmentToken still defaults to 1h for
// every other caller; development auth is rejected in production regardless.
const subject = process.argv[2] || "dev-owner";
const organizationId = process.argv[3] || "org-demo";
const expiresIn = Number(process.argv[4] || process.env.DEV_TOKEN_TTL || 43200);
const token = signDevelopmentToken({ subject, organizationId, expiresIn, secret: process.env.DEV_AUTH_SECRET });
process.stdout.write(`${token}\n`);
