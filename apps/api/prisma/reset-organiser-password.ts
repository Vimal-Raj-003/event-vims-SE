/**
 * Safe one-shot CLI: list organisers or reset/invalidate an organiser's password
 * WITHOUT deleting any events, attendees, connections, or other database data.
 *
 * Usage:
 *   1) List organiser emails in the database:
 *        npm run db:reset-organiser-password --workspace=apps/api -- --list
 *
 *   2) Set a new password for a specific organiser:
 *        ORGANISER_EMAIL=you@domain.com \
 *        ORGANISER_PASSWORD='YourNewStrongPassword' \
 *        npm run db:reset-organiser-password --workspace=apps/api
 *
 *   3) Invalidate existing password(s) so old password stops working (forces reset):
 *        ORGANISER_EMAIL=you@domain.com \
 *        npm run db:reset-organiser-password --workspace=apps/api -- --invalidate
 *        (omit ORGANISER_EMAIL with --invalidate-all to invalidate all organiser passwords)
 */

import { PrismaClient } from "@prisma/client";
import * as bcrypt from "bcrypt";

const prisma = new PrismaClient();

// Unmatchable sentinel (never a valid bcrypt hash) — login will reject until password is recreated
const INVALIDATED_PASSWORD_SENTINEL = "!PASSWORD_RESET_REQUIRED!";

async function main() {
  const args = new Set(process.argv.slice(2));

  if (args.has("--list")) {
    const organisers = await prisma.organiser.findMany({
      select: {
        id: true,
        name: true,
        email: true,
        organisation: true,
        status: true,
        emailVerifiedAt: true,
        _count: { select: { events: true } },
      },
      orderBy: { createdAt: "asc" },
    });

    if (organisers.length === 0) {
      console.log("No organisers found in database.");
      return;
    }

    console.log(`Found ${organisers.length} organiser(s):`);
    for (const org of organisers) {
      console.log(
        `  - ${org.email} | ${org.name} (${org.organisation}) | status=${org.status} | verified=${org.emailVerifiedAt ? "yes" : "no"} | events=${org._count.events}`,
      );
    }
    return;
  }

  if (args.has("--invalidate-all")) {
    const now = new Date();
    const [updated, revoked] = await prisma.$transaction([
      prisma.organiser.updateMany({
        data: { passwordHash: INVALIDATED_PASSWORD_SENTINEL },
      }),
      prisma.refreshToken.updateMany({
        where: { userRole: "organiser", revokedAt: null },
        data: { revokedAt: now },
      }),
    ]);

    console.log(`✓ Invalidated passwords for ${updated.count} organiser(s).`);
    console.log(`✓ Revoked ${revoked.count} active organiser session(s).`);
    console.log("  All events, attendees, and other data are untouched.");
    console.log("  Recreate your password via Forgot Password or re-run this script with ORGANISER_PASSWORD.");
    return;
  }

  const email = process.env.ORGANISER_EMAIL?.trim().toLowerCase();
  if (!email || !email.includes("@")) {
    console.error("error: set ORGANISER_EMAIL=you@domain.com (or pass --list / --invalidate-all)");
    process.exit(1);
  }

  const organiser = await prisma.organiser.findUnique({
    where: { email },
    select: { id: true, email: true, name: true, emailVerifiedAt: true },
  });

  if (!organiser) {
    console.error(`error: no organiser found with email "${email}"`);
    process.exit(1);
  }

  const now = new Date();

  if (args.has("--invalidate")) {
    await prisma.$transaction([
      prisma.organiser.update({
        where: { id: organiser.id },
        data: { passwordHash: INVALIDATED_PASSWORD_SENTINEL },
      }),
      prisma.refreshToken.updateMany({
        where: { userId: organiser.id, userRole: "organiser", revokedAt: null },
        data: { revokedAt: now },
      }),
    ]);

    console.log(`✓ Old password removed/invalidated for ${organiser.email}.`);
    console.log("  All events, attendees, and other data are untouched.");
    return;
  }

  const password = process.env.ORGANISER_PASSWORD?.trim();
  if (!password || password.length < 8) {
    console.error("error: set ORGANISER_PASSWORD (minimum 8 characters), or pass --invalidate");
    process.exit(1);
  }

  const saltRounds = Number(process.env.BCRYPT_SALT_ROUNDS) || 12;
  const passwordHash = await bcrypt.hash(password, saltRounds);

  await prisma.$transaction([
    prisma.organiser.update({
      where: { id: organiser.id },
      data: {
        passwordHash,
        ...(organiser.emailVerifiedAt ? {} : { emailVerifiedAt: now }),
      },
    }),
    prisma.refreshToken.updateMany({
      where: { userId: organiser.id, userRole: "organiser", revokedAt: null },
      data: { revokedAt: now },
    }),
  ]);

  console.log(`✓ Password recreated for ${organiser.email} (${organiser.name}).`);
  console.log("  Old sessions revoked. All events, attendees, and other data are untouched.");
}

main()
  .catch((e) => {
    console.error("Failed:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
