/**
 * Idempotent, zero-data-loss backfill script:
 * Links all existing super_admins, organisers, events, and attendees to the
 * unified `users` table without creating duplicates or dropping any data.
 *
 * Usage:
 *   npx tsx apps/api/prisma/backfill-unified-users.ts
 */

import { PrismaClient } from '@prisma/client';
import * as crypto from 'crypto';

const prisma = new PrismaClient();

function normalizeMobile(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.startsWith('[')) return null;
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 8 || digits.length > 15) return null;
  if (trimmed.startsWith('+')) {
    return `+${digits}`;
  }
  if (digits.length === 10) {
    return `+91${digits}`;
  }
  if (digits.length === 11 && digits.startsWith('0')) {
    return `+91${digits.slice(1)}`;
  }
  if (digits.length === 12 && digits.startsWith('91')) {
    return `+${digits}`;
  }
  return `+${digits}`;
}

function makeId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(10).toString('hex')}`;
}

async function claimNormalizedMobile(
  candidate: string | null,
  usedMobiles: Set<string>,
  email: string,
): Promise<string | null> {
  if (!candidate) return null;
  if (usedMobiles.has(candidate)) {
    console.warn(`  [warn] duplicate mobile ${candidate} for ${email} — leaving mobile_normalized null to avoid collision`);
    return null;
  }
  usedMobiles.add(candidate);
  return candidate;
}

async function main() {
  console.log('Starting unified users backfill...');

  const existingUsers = await prisma.$queryRawUnsafe<
    Array<{ id: string; email: string; mobile_normalized: string | null; admin_login_id: string | null }>
  >(`SELECT id, email, mobile_normalized, admin_login_id FROM users`);

  const usedMobiles = new Set<string>();
  const usedAdminIds = new Set<string>();
  for (const u of existingUsers) {
    if (u.mobile_normalized) usedMobiles.add(u.mobile_normalized);
    if (u.admin_login_id) usedAdminIds.add(u.admin_login_id);
  }

  let nextAdminSeq = 1;
  const allocAdminLoginId = () => {
    while (true) {
      const code = `VIMS-ADM-${String(nextAdminSeq++).padStart(3, '0')}`;
      if (!usedAdminIds.has(code)) {
        usedAdminIds.add(code);
        return code;
      }
    }
  };

  // 1. Backfill Super Admins
  const admins = await prisma.$queryRawUnsafe<
    Array<{
      id: string;
      email: string;
      name: string;
      password_hash: string;
      admin_login_id: string | null;
      user_id: string | null;
      last_login_at: Date | null;
    }>
  >(`SELECT id, email, name, password_hash, admin_login_id, user_id, last_login_at FROM super_admins ORDER BY created_at ASC`);

  for (const admin of admins) {
    const email = admin.email.trim().toLowerCase();
    const adminLoginId = admin.admin_login_id || allocAdminLoginId();
    const existing = await prisma.$queryRawUnsafe<Array<{ id: string }>>(
      `SELECT id FROM users WHERE email = $1 LIMIT 1`,
      email,
    );

    let userId: string;
    if (existing[0]) {
      userId = existing[0].id;
      await prisma.$executeRawUnsafe(
        `UPDATE users
         SET is_admin = true,
             can_attend = true,
             default_portal = 'ADMIN'::"DefaultPortal",
             admin_login_id = COALESCE(admin_login_id, $1),
             super_admin_id = $2,
             password_hash = COALESCE(password_hash, $3),
             email_verified_at = COALESCE(email_verified_at, NOW()),
             updated_at = NOW()
         WHERE id = $4`,
        adminLoginId,
        admin.id,
        admin.password_hash,
        userId,
      );
    } else {
      userId = makeId('usr');
      await prisma.$executeRawUnsafe(
        `INSERT INTO users (
           id, full_name, email, admin_login_id, password_hash,
           status, email_verified_at, can_attend, can_organise, is_admin,
           default_portal, super_admin_id, last_login_at, created_at, updated_at
         )
         VALUES ($1, $2, $3, $4, $5, 'ACTIVE'::"AccountStatus", NOW(), true, false, true, 'ADMIN'::"DefaultPortal", $6, $7, NOW(), NOW())`,
        userId,
        admin.name || 'Super Admin',
        email,
        adminLoginId,
        admin.password_hash,
        admin.id,
        admin.last_login_at,
      );
    }

    await prisma.$executeRawUnsafe(
      `UPDATE super_admins SET user_id = $1, admin_login_id = $2 WHERE id = $3`,
      userId,
      adminLoginId,
      admin.id,
    );
    console.log(`  ✓ Admin linked: ${email} (${adminLoginId}) -> ${userId}`);
  }

  // 2. Backfill Organisers & Events
  const organisers = await prisma.$queryRawUnsafe<
    Array<{
      id: string;
      email: string;
      name: string;
      mobile: string;
      password_hash: string;
      status: string;
      email_verified_at: Date | null;
      user_id: string | null;
    }>
  >(`SELECT id, email, name, mobile, password_hash, status::text AS status, email_verified_at, user_id FROM organisers ORDER BY created_at ASC`);

  for (const org of organisers) {
    const email = org.email.trim().toLowerCase();
    const existing = await prisma.$queryRawUnsafe<
      Array<{ id: string; is_admin: boolean; mobile_normalized: string | null }>
    >(`SELECT id, is_admin, mobile_normalized FROM users WHERE email = $1 LIMIT 1`, email);

    const status = org.status === 'SUSPENDED' ? 'SUSPENDED' : 'ACTIVE';
    let userId: string;

    if (existing[0]) {
      userId = existing[0].id;
      const mobileNorm =
        existing[0].mobile_normalized ??
        (await claimNormalizedMobile(normalizeMobile(org.mobile), usedMobiles, email));
      const nextPortal = existing[0].is_admin ? 'ADMIN' : 'ORGANISER';
      await prisma.$executeRawUnsafe(
        `UPDATE users
         SET can_attend = true,
             can_organise = true,
             organiser_id = $1,
             default_portal = $2::"DefaultPortal",
             mobile = COALESCE(mobile, $3),
             mobile_normalized = COALESCE(mobile_normalized, $4),
             password_hash = COALESCE(password_hash, $5),
             email_verified_at = COALESCE(email_verified_at, $6),
             updated_at = NOW()
         WHERE id = $7`,
        org.id,
        nextPortal,
        org.mobile || null,
        mobileNorm,
        org.password_hash,
        org.email_verified_at,
        userId,
      );
    } else {
      userId = makeId('usr');
      const mobileNorm = await claimNormalizedMobile(normalizeMobile(org.mobile), usedMobiles, email);
      await prisma.$executeRawUnsafe(
        `INSERT INTO users (
           id, full_name, email, mobile, mobile_normalized, password_hash,
           status, email_verified_at, can_attend, can_organise, is_admin,
           default_portal, organiser_id, created_at, updated_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7::"AccountStatus", $8, true, true, false, 'ORGANISER'::"DefaultPortal", $9, NOW(), NOW())`,
        userId,
        org.name || email,
        email,
        org.mobile || null,
        mobileNorm,
        org.password_hash,
        status,
        org.email_verified_at,
        org.id,
      );
    }

    await prisma.$executeRawUnsafe(
      `UPDATE organisers SET user_id = $1 WHERE id = $2`,
      userId,
      org.id,
    );
    await prisma.$executeRawUnsafe(
      `UPDATE events SET owner_user_id = $1 WHERE organiser_id = $2 AND owner_user_id IS NULL`,
      userId,
      org.id,
    );
    console.log(`  ✓ Organiser linked: ${email} -> ${userId}`);
  }

  // 3. Backfill Attendees (grouped by lowercase email — no duplicates)
  const attendeeGroups = await prisma.$queryRawUnsafe<
    Array<{
      email_lower: string;
      full_name: string;
      phone: string | null;
      first_registered_at: Date;
    }>
  >(`
    SELECT
      LOWER(TRIM(email)) AS email_lower,
      MAX(TRIM(COALESCE(first_name, '') || ' ' || COALESCE(last_name, ''))) AS full_name,
      MAX(NULLIF(TRIM(phone), '')) AS phone,
      MIN(registered_at) AS first_registered_at
    FROM attendees
    WHERE email IS NOT NULL AND email NOT LIKE '[DELETED]%'
    GROUP BY LOWER(TRIM(email))
  `);

  let linkedAttendees = 0;
  for (const grp of attendeeGroups) {
    const email = grp.email_lower;
    if (!email || !email.includes('@')) continue;

    const existing = await prisma.$queryRawUnsafe<Array<{ id: string }>>(
      `SELECT id FROM users WHERE email = $1 LIMIT 1`,
      email,
    );

    let userId: string;
    if (existing[0]) {
      userId = existing[0].id;
    } else {
      userId = makeId('usr');
      const mobileNorm = await claimNormalizedMobile(normalizeMobile(grp.phone), usedMobiles, email);
      await prisma.$executeRawUnsafe(
        `INSERT INTO users (
           id, full_name, email, mobile, mobile_normalized, password_hash,
           status, email_verified_at, can_attend, can_organise, is_admin,
           default_portal, created_at, updated_at
         )
         VALUES ($1, $2, $3, $4, $5, NULL, 'ACTIVE'::"AccountStatus", $6, true, false, false, 'ATTENDEE'::"DefaultPortal", NOW(), NOW())`,
        userId,
        grp.full_name?.trim() || email.split('@')[0],
        email,
        grp.phone || null,
        mobileNorm,
        grp.first_registered_at,
      );
    }

    const updated = await prisma.$executeRawUnsafe(
      `UPDATE attendees SET user_id = $1 WHERE LOWER(TRIM(email)) = $2 AND user_id IS NULL`,
      userId,
      email,
    );
    linkedAttendees += Number(updated);
  }

  const summary = await prisma.$queryRawUnsafe<
    Array<{
      total_users: bigint;
      admins: bigint;
      organisers: bigint;
      events_owned: bigint;
      events_total: bigint;
      attendees_linked: bigint;
      attendees_total: bigint;
    }>
  >(`
    SELECT
      (SELECT COUNT(*) FROM users) AS total_users,
      (SELECT COUNT(*) FROM users WHERE is_admin = true) AS admins,
      (SELECT COUNT(*) FROM users WHERE can_organise = true) AS organisers,
      (SELECT COUNT(*) FROM events WHERE owner_user_id IS NOT NULL) AS events_owned,
      (SELECT COUNT(*) FROM events) AS events_total,
      (SELECT COUNT(*) FROM attendees WHERE user_id IS NOT NULL) AS attendees_linked,
      (SELECT COUNT(*) FROM attendees) AS attendees_total
  `);

  console.log('\n✓ Unified user backfill complete:', summary[0]);
  console.log(`  Newly linked attendee rows: ${linkedAttendees}`);
}

main()
  .catch((err) => {
    console.error('Backfill failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
