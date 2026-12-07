import 'dotenv/config';
import assert from 'node:assert/strict';
import { eq } from 'drizzle-orm';
import { createPool, db } from '../src/db/index.ts';
import { bookings, bookingSlots, services, staff, users } from '../src/db/schema.ts';
import { ensureCatalogSeeded } from '../src/db/catalog.ts';
import { ensureOverlapConstraint, expandSlotMinutes } from '../src/db/constraints.ts';

const BASE_URL = process.env.TEST_BASE_URL || 'http://127.0.0.1:3000';

async function testSecurityAuditRequiresAuth() {
  const res = await fetch(`${BASE_URL}/api/security/audit`);
  const text = await res.text();
  assert.equal(res.status, 401, `Expected 401 from /api/security/audit without auth, got ${res.status}`);
  assert.ok(!text.includes('@gmail.com'), 'Security audit unauthenticated response must never leak owner emails');
  console.log('PASS [1/4] /api/security/audit rejects unauthenticated callers (401) with zero email leakage');
}

async function testStrictCalendarDateValidation() {
  const res = await fetch(`${BASE_URL}/api/availability?date=2026-02-30&serviceId=1`);
  assert.equal(res.status, 400, `Expected 400 for impossible calendar date 2026-02-30, got ${res.status}`);
  const leapRes = await fetch(`${BASE_URL}/api/availability?date=2025-02-29&serviceId=1`);
  assert.equal(leapRes.status, 400, `Expected 400 for non-leap date 2025-02-29, got ${leapRes.status}`);
  console.log('PASS [2/4] Strict calendar validation rejects 2026-02-30 and 2025-02-29 with HTTP 400');
}

async function testAiChatRateLimit() {
  const testIp = `198.51.100.${Math.floor(Math.random() * 200) + 20}`;
  let saw429 = false;
  for (let i = 1; i <= 12; i++) {
    const res = await fetch(`${BASE_URL}/api/chat/hair-type`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': testIp,
      },
      body: JSON.stringify({
        message: 'My hair curls up after a wash',
        gender: 'men',
        history: [],
      }),
    });
    if (res.status === 429) {
      saw429 = true;
      assert.ok(res.headers.get('retry-after'), '429 response should include Retry-After header');
      break;
    }
  }
  assert.ok(saw429, 'Expected /api/chat/hair-type to enforce burst rate limiting with HTTP 429');
  console.log('PASS [3/4] /api/chat/hair-type enforces burst rate limit and returns HTTP 429 + Retry-After');
}

async function testConcurrentBookingCollisionConstraint() {
  await ensureCatalogSeeded();
  await ensureOverlapConstraint();

  const [firstService] = await db.select().from(services).limit(1);
  const [firstStaff] = await db.select().from(staff).limit(1);
  assert.ok(firstService && firstStaff, 'Seeded service and staff are required for concurrency test');

  const testUid = `concurrency-test-${Date.now()}`;
  const [testUser] = await db
    .insert(users)
    .values({
      uid: testUid,
      email: `${testUid}@example.test`,
      fullName: 'Concurrency Test Client',
      phone: '',
      role: 'customer',
    })
    .returning({ id: users.id });

  // Pick a future date 20 days out so it never interferes with active appointments
  const future = new Date();
  future.setDate(future.getDate() + 20);
  const testDate = `${future.getFullYear()}-${String(future.getMonth() + 1).padStart(2, '0')}-${String(future.getDate()).padStart(2, '0')}`;

  try {
    // Launch 5 simultaneous overlapping transactions (3 identical 10:00-10:30 + 2 partial overlap 10:15-10:45)
    // WITHOUT advisory locks to prove PostgreSQL's booking_slots_unique_slot_idx stops every collision atomically.
    const specs = [
      { startTime: '10:00', startMin: 600, endMin: 630 },
      { startTime: '10:00', startMin: 600, endMin: 630 },
      { startTime: '10:00', startMin: 600, endMin: 630 },
      { startTime: '10:15', startMin: 615, endMin: 645 },
      { startTime: '10:15', startMin: 615, endMin: 645 },
    ];

    const attempts = specs.map((spec, idx) =>
      db.transaction(async (tx) => {
        const [inserted] = await tx
          .insert(bookings)
          .values({
            userId: testUser.id,
            serviceId: firstService.id,
            addonServiceId: null,
            staffId: firstStaff.id,
            pricingTier: 'neighborhood',
            bookingDate: testDate,
            startTime: spec.startTime,
            startMinutes: spec.startMin,
            endMinutes: spec.endMin,
            isCustomSlot: false,
            customStyleNote: '',
            durationMinutes: 30,
            basePriceInr: 100,
            addonPriceInr: 0,
            discountInr: 0,
            priceInr: 100,
            status: 'confirmed',
            notes: `Concurrent attempt ${idx + 1}`,
            rescheduleCount: 0,
            notificationChannel: 'none',
            notificationConsent: false,
            notificationPhone: '',
            reminderDueDate: testDate,
          })
          .returning({ id: bookings.id });

        const buckets = expandSlotMinutes(spec.startMin, spec.endMin);
        await tx.insert(bookingSlots).values(
          buckets.map((slotMinute) => ({
            bookingId: inserted.id,
            staffId: firstStaff.id,
            bookingDate: testDate,
            slotMinute,
          }))
        );

        return inserted.id;
      })
    );

    const results = await Promise.allSettled(attempts);
    const succeeded = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected') as PromiseRejectedResult[];

    assert.equal(
      succeeded.length,
      1,
      `Expected strictly 1 concurrent overlapping transaction to succeed, got ${succeeded.length}`
    );
    assert.equal(
      rejected.length,
      4,
      `Expected 4 overlapping transactions to be rejected, got ${rejected.length}`
    );

    for (const rej of rejected) {
      const code =
        (rej.reason as { code?: string; cause?: { code?: string } })?.code ??
        (rej.reason as { cause?: { code?: string } })?.cause?.code;
      assert.equal(
        code,
        '23505',
        `Expected PostgreSQL unique_violation (23505) on booking_slots_unique_slot_idx, got ${String(code ?? rej.reason)}`
      );
    }

    // Confirm rolled-back transactions left strictly 1 booking row in PostgreSQL
    const persisted = await db.select().from(bookings).where(eq(bookings.userId, testUser.id));
    assert.equal(persisted.length, 1, `Expected strictly 1 committed booking row, found ${persisted.length}`);

    console.log(
      'PASS [4/4] Simultaneous 5-way overlapping race (identical + partial overlap) committed strictly 1 booking and rolled back 4 with PG 23505'
    );
  } finally {
    await db.delete(bookings).where(eq(bookings.userId, testUser.id));
    await db.delete(users).where(eq(users.id, testUser.id));
  }
}

async function main() {
  try {
    await testSecurityAuditRequiresAuth();
    await testStrictCalendarDateValidation();
    await testAiChatRateLimit();
    await testConcurrentBookingCollisionConstraint();
    console.log('ALL INTEGRATION, SECURITY & CONCURRENCY TESTS PASSED');
  } finally {
    await createPool().end();
  }
}

main().catch((err) => {
  console.error('TEST FAILURE:', err);
  process.exit(1);
});
