import { and, desc, eq, gte, ilike, or, sql } from 'drizzle-orm';
import { db } from './index.ts';
import {
  auditLogs,
  bookings,
  contactMessages,
  coupons,
  departures,
  destinations,
  packages,
  payments,
  reviews,
  users,
} from './schema.ts';
import { isInitialOwnerEmail } from '../lib/security.ts';

function sanitizeDbError(context: string, error: unknown): never {
  console.error(`Database error [${context}]:`, error);
  throw new Error('Database request failed. Please try again later.', { cause: error });
}

export function safeJsonParse<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export async function getOrCreateUser(
  uid: string,
  email: string,
  fullName = '',
  emailVerified = false,
) {
  try {
    const isOwner = isInitialOwnerEmail(email, emailVerified);
    const existing = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
    if (existing[0]) {
      const nextRole = isOwner && existing[0].role === 'customer' ? 'super_admin' : existing[0].role;
      const shouldUpdate =
        (email && existing[0].email !== email) ||
        nextRole !== existing[0].role ||
        (fullName && !existing[0].fullName);
      if (shouldUpdate) {
        const updated = await db
          .update(users)
          .set({
            email: email || existing[0].email,
            fullName: existing[0].fullName || fullName,
            role: nextRole,
          })
          .where(eq(users.uid, uid))
          .returning();
        return updated[0];
      }
      return existing[0];
    }

    // Strict allowlist: ordinary users always sign up as 'customer'
    const assignedRole = isOwner ? 'super_admin' : 'customer';

    const inserted = await db
      .insert(users)
      .values({
        uid,
        email: email.toLowerCase(),
        fullName,
        role: assignedRole,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: { email: email.toLowerCase() },
      })
      .returning();

    return inserted[0];
  } catch (error) {
    sanitizeDbError('getOrCreateUser', error);
  }
}

export async function logAudit(
  actorUid: string,
  actorEmail: string,
  action: string,
  entityType: string,
  entityId: string,
  details = '',
) {
  try {
    await db.insert(auditLogs).values({
      actorUid,
      actorEmail,
      action,
      entityType,
      entityId,
      details,
    });
  } catch (error) {
    console.error('Audit log insert failed:', error);
  }
}

export async function listDestinations() {
  try {
    return await db.select().from(destinations).orderBy(desc(destinations.featured), destinations.name);
  } catch (error) {
    sanitizeDbError('listDestinations', error);
  }
}

export async function listPackages(opts: {
  includeDrafts?: boolean;
  destination?: string;
  category?: string;
  query?: string;
}) {
  try {
    const destRows = await db.select().from(destinations);
    const destMap = new Map(destRows.map((d) => [d.id, d]));

    const pkgRows = opts.includeDrafts
      ? await db.select().from(packages).orderBy(desc(packages.featured), desc(packages.id))
      : await db
          .select()
          .from(packages)
          .where(eq(packages.status, 'published'))
          .orderBy(desc(packages.featured), desc(packages.id));

    const depRows = await db.select().from(departures).orderBy(departures.departureDate);
    const revRows = await db
      .select()
      .from(reviews)
      .where(eq(reviews.approved, true))
      .orderBy(desc(reviews.createdAt));

    const depByPkg = new Map<number, typeof depRows>();
    for (const dep of depRows) {
      const list = depByPkg.get(dep.packageId) ?? [];
      list.push(dep);
      depByPkg.set(dep.packageId, list);
    }

    const revByPkg = new Map<number, typeof revRows>();
    for (const rev of revRows) {
      const list = revByPkg.get(rev.packageId) ?? [];
      list.push(rev);
      revByPkg.set(rev.packageId, list);
    }

    const search = (opts.query ?? '').trim().toLowerCase();
    const cat = (opts.category ?? '').trim().toLowerCase();
    const destFilter = (opts.destination ?? '').trim().toLowerCase();

    return pkgRows
      .map((pkg) => {
        const dest = destMap.get(pkg.destinationId);
        const pkgReviews = revByPkg.get(pkg.id) ?? [];
        const avgRating =
          pkgReviews.length > 0
            ? Math.round((pkgReviews.reduce((acc, r) => acc + r.rating, 0) / pkgReviews.length) * 10) / 10
            : 5.0;

        return {
          id: pkg.id,
          slug: pkg.slug,
          destinationId: pkg.destinationId,
          destinationName: dest?.name ?? 'Northern Pakistan',
          destinationRegion: dest?.region ?? 'Pakistan',
          title: pkg.title,
          category: pkg.category,
          durationDays: pkg.durationDays,
          durationNights: pkg.durationNights,
          departureCity: pkg.departureCity,
          pricePkr: pkg.pricePkr,
          childPricePkr: pkg.childPricePkr,
          discountPercent: pkg.discountPercent,
          coverImage: pkg.coverImage,
          description: pkg.description,
          itinerary: safeJsonParse(pkg.itineraryJson, []),
          included: safeJsonParse(pkg.includedJson, []),
          excluded: safeJsonParse(pkg.excludedJson, []),
          cancellationPolicy: pkg.cancellationPolicy,
          featured: pkg.featured,
          status: pkg.status,
          departures: depByPkg.get(pkg.id) ?? [],
          avgRating,
          reviewCount: pkgReviews.length,
        };
      })
      .filter((pkg) => {
        if (cat && cat !== 'all' && pkg.category.toLowerCase() !== cat) return false;
        if (
          destFilter &&
          destFilter !== 'all' &&
          !pkg.destinationName.toLowerCase().includes(destFilter) &&
          !pkg.destinationRegion.toLowerCase().includes(destFilter)
        ) {
          return false;
        }
        if (search) {
          const hay = `${pkg.title} ${pkg.destinationName} ${pkg.destinationRegion} ${pkg.category} ${pkg.departureCity}`.toLowerCase();
          if (!hay.includes(search)) return false;
        }
        return true;
      });
  } catch (error) {
    sanitizeDbError('listPackages', error);
  }
}

export async function getPackageDetail(id: number, includeDrafts = false) {
  try {
    const all = await listPackages({ includeDrafts });
    const found = all.find((p) => p.id === id);
    if (!found) return null;

    const pkgReviews = await db
      .select()
      .from(reviews)
      .where(and(eq(reviews.packageId, id), eq(reviews.approved, true)))
      .orderBy(desc(reviews.createdAt));

    return {
      ...found,
      reviews: pkgReviews.map((r) => ({
        ...r,
        createdAt: r.createdAt.toISOString(),
      })),
    };
  } catch (error) {
    sanitizeDbError('getPackageDetail', error);
  }
}

export async function validateCouponCode(code: string, subtotalPkr: number) {
  try {
    const normalized = code.trim().toUpperCase();
    if (!normalized) return null;
    const rows = await db
      .select()
      .from(coupons)
      .where(and(eq(coupons.code, normalized), eq(coupons.active, true)))
      .limit(1);
    const coupon = rows[0];
    if (!coupon) return null;
    const today = new Date().toISOString().slice(0, 10);
    if (coupon.expiresAt && coupon.expiresAt < today) return null;
    if (subtotalPkr < coupon.minAmountPkr) {
      return { error: `Minimum booking amount of PKR ${coupon.minAmountPkr.toLocaleString('en-US')} required.` };
    }
    return { coupon };
  } catch (error) {
    sanitizeDbError('validateCouponCode', error);
  }
}

export interface CreateBookingInput {
  userId: number | null;
  packageId: number;
  departureId: number;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  emergencyContact: string;
  accommodationPref: string;
  adults: number;
  children: number;
  specialRequests: string;
  couponCode: string;
  paymentMethod: string;
  bankTransferRef: string;
  payAdvanceOnly: boolean;
}

export class BookingRuleError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

export async function createBookingAtomic(input: CreateBookingInput) {
  try {
    return await db.transaction(async (tx) => {
      const pkgRows = await tx
        .select()
        .from(packages)
        .where(and(eq(packages.id, input.packageId), eq(packages.status, 'published')))
        .limit(1);

      const pkg = pkgRows[0];
      if (!pkg) {
        throw new BookingRuleError('Selected travel package is not available.', 404);
      }

      const totalSeatsNeeded = input.adults + input.children;

      // Atomically decrement available_seats only if enough seats remain
      const updatedDeps = await tx
        .update(departures)
        .set({
          availableSeats: sql`${departures.availableSeats} - ${totalSeatsNeeded}`,
          status: sql`CASE WHEN ${departures.availableSeats} - ${totalSeatsNeeded} = 0 THEN 'sold_out' ELSE ${departures.status} END`,
        })
        .where(
          and(
            eq(departures.id, input.departureId),
            eq(departures.packageId, input.packageId),
            eq(departures.status, 'open'),
            gte(departures.availableSeats, totalSeatsNeeded),
          ),
        )
        .returning();

      const dep = updatedDeps[0];
      if (!dep) {
        throw new BookingRuleError(
          'Not enough seats remain on that departure date. Please choose another date or reduce traveller count.',
          409,
        );
      }

      const baseAdultPrice = dep.priceOverridePkr ?? pkg.pricePkr;
      const discountedAdultPrice = Math.round(
        baseAdultPrice * (1 - Math.min(Math.max(pkg.discountPercent, 0), 80) / 100),
      );
      const childPrice = Math.round(
        pkg.childPricePkr * (1 - Math.min(Math.max(pkg.discountPercent, 0), 80) / 100),
      );

      const subtotalPkr = discountedAdultPrice * input.adults + childPrice * input.children;
      let discountPkr = 0;
      let appliedCoupon = '';

      if (input.couponCode.trim()) {
        const normalized = input.couponCode.trim().toUpperCase();
        const couponRows = await tx
          .select()
          .from(coupons)
          .where(and(eq(coupons.code, normalized), eq(coupons.active, true)))
          .limit(1);
        const coupon = couponRows[0];
        const today = new Date().toISOString().slice(0, 10);
        if (coupon && (!coupon.expiresAt || coupon.expiresAt >= today) && subtotalPkr >= coupon.minAmountPkr) {
          discountPkr = Math.round((subtotalPkr * Math.min(coupon.discountPercent, 50)) / 100);
          appliedCoupon = coupon.code;
        }
      }

      const totalPkr = Math.max(subtotalPkr - discountPkr, 0);
      const advancePkr = input.payAdvanceOnly ? Math.round(totalPkr * 0.3) : totalPkr;

      const year = dep.departureDate.slice(0, 4) || '2027';
      const randomTail = Math.floor(100000 + Math.random() * 899999);
      const bookingRef = `TRV-${year}-${randomTail}`;

      const hasBankRef = input.paymentMethod === 'Bank Transfer' && input.bankTransferRef.trim().length >= 4;
      const initialStatus = hasBankRef ? 'Awaiting Verification' : 'Pending';

      const insertedBookings = await tx
        .insert(bookings)
        .values({
          bookingRef,
          userId: input.userId,
          packageId: input.packageId,
          departureId: input.departureId,
          contactName: input.contactName,
          contactEmail: input.contactEmail.toLowerCase(),
          contactPhone: input.contactPhone,
          emergencyContact: input.emergencyContact,
          accommodationPref: input.accommodationPref,
          adults: input.adults,
          children: input.children,
          specialRequests: input.specialRequests,
          couponCode: appliedCoupon,
          subtotalPkr,
          discountPkr,
          totalPkr,
          advancePkr,
          paidPkr: 0,
          status: initialStatus,
          paymentMethod: input.paymentMethod,
          bankTransferRef: input.bankTransferRef.trim(),
        })
        .returning();

      const booking = insertedBookings[0];

      await tx.insert(payments).values({
        bookingId: booking.id,
        amountPkr: advancePkr,
        method: input.paymentMethod,
        transactionRef: input.bankTransferRef.trim(),
        status: hasBankRef ? 'submitted' : 'pending',
        notes: hasBankRef
          ? 'Customer submitted bank transfer reference for manual verification.'
          : 'Awaiting payment gateway verification or manual settlement.',
      });

      return { booking, pkg, departure: dep };
    });
  } catch (error) {
    if (error instanceof BookingRuleError) {
      throw error;
    }
    sanitizeDbError('createBookingAtomic', error);
  }
}

export async function listBookingsWithDetails(filter?: {
  userId?: number;
  email?: string;
  bookingRef?: string;
}) {
  try {
    const pkgRows = await db.select().from(packages);
    const destRows = await db.select().from(destinations);
    const depRows = await db.select().from(departures);
    const payRows = await db.select().from(payments).orderBy(desc(payments.createdAt));

    const pkgMap = new Map(pkgRows.map((p) => [p.id, p]));
    const destMap = new Map(destRows.map((d) => [d.id, d]));
    const depMap = new Map(depRows.map((d) => [d.id, d]));
    const payByBooking = new Map<number, typeof payRows>();
    for (const p of payRows) {
      const list = payByBooking.get(p.bookingId) ?? [];
      list.push(p);
      payByBooking.set(p.bookingId, list);
    }

    let rows;
    if (filter?.bookingRef && filter?.email) {
      rows = await db
        .select()
        .from(bookings)
        .where(
          and(
            ilike(bookings.bookingRef, filter.bookingRef.trim()),
            ilike(bookings.contactEmail, filter.email.trim()),
          ),
        )
        .orderBy(desc(bookings.createdAt))
        .limit(5);
    } else if (filter?.userId !== undefined || filter?.email) {
      const conds = [];
      if (filter.userId !== undefined) conds.push(eq(bookings.userId, filter.userId));
      if (filter.email) conds.push(ilike(bookings.contactEmail, filter.email.trim()));
      rows = await db
        .select()
        .from(bookings)
        .where(conds.length === 2 ? or(conds[0], conds[1]) : conds[0])
        .orderBy(desc(bookings.createdAt))
        .limit(100);
    } else {
      rows = await db.select().from(bookings).orderBy(desc(bookings.createdAt)).limit(200);
    }

    return rows.map((b) => {
      const pkg = pkgMap.get(b.packageId);
      const dest = pkg ? destMap.get(pkg.destinationId) : undefined;
      const dep = depMap.get(b.departureId);
      return {
        id: b.id,
        bookingRef: b.bookingRef,
        packageId: b.packageId,
        packageTitle: pkg?.title ?? 'Travel Package',
        destinationName: dest?.name ?? 'Pakistan',
        departureId: b.departureId,
        departureDate: dep?.departureDate ?? '',
        departureCity: dep?.departureCity ?? pkg?.departureCity ?? 'Islamabad',
        contactName: b.contactName,
        contactEmail: b.contactEmail,
        contactPhone: b.contactPhone,
        emergencyContact: b.emergencyContact,
        accommodationPref: b.accommodationPref,
        adults: b.adults,
        children: b.children,
        specialRequests: b.specialRequests,
        couponCode: b.couponCode,
        subtotalPkr: b.subtotalPkr,
        discountPkr: b.discountPkr,
        totalPkr: b.totalPkr,
        advancePkr: b.advancePkr,
        paidPkr: b.paidPkr,
        status: b.status,
        paymentMethod: b.paymentMethod,
        bankTransferRef: b.bankTransferRef,
        adminNotes: b.adminNotes,
        createdAt: b.createdAt.toISOString(),
        payments: (payByBooking.get(b.id) ?? []).map((p) => ({
          ...p,
          verifiedAt: p.verifiedAt ? p.verifiedAt.toISOString() : null,
          createdAt: p.createdAt.toISOString(),
        })),
      };
    });
  } catch (error) {
    sanitizeDbError('listBookingsWithDetails', error);
  }
}

export async function updateBookingStatusAtomic(
  bookingId: number,
  nextStatus: string,
  adminNotes: string | undefined,
  markPaidAmountPkr?: number,
) {
  try {
    return await db.transaction(async (tx) => {
      const existingRows = await tx
        .select()
        .from(bookings)
        .where(eq(bookings.id, bookingId))
        .limit(1);
      const existing = existingRows[0];
      if (!existing) return null;

      const restoringSeats =
        (nextStatus === 'Cancelled' || nextStatus === 'Rejected' || nextStatus === 'Refunded') &&
        existing.status !== 'Cancelled' &&
        existing.status !== 'Rejected' &&
        existing.status !== 'Refunded';

      if (restoringSeats) {
        const seatsToRestore = existing.adults + existing.children;
        await tx
          .update(departures)
          .set({
            availableSeats: sql`LEAST(${departures.totalSeats}, ${departures.availableSeats} + ${seatsToRestore})`,
            status: 'open',
          })
          .where(eq(departures.id, existing.departureId));
      }

      const nextPaid =
        markPaidAmountPkr !== undefined
          ? Math.min(Math.max(markPaidAmountPkr, 0), existing.totalPkr)
          : nextStatus === 'Confirmed' && existing.paidPkr === 0
            ? existing.advancePkr || existing.totalPkr
            : existing.paidPkr;

      const updated = await tx
        .update(bookings)
        .set({
          status: nextStatus,
          paidPkr: nextPaid,
          adminNotes: adminNotes !== undefined ? adminNotes : existing.adminNotes,
          updatedAt: new Date(),
        })
        .where(eq(bookings.id, bookingId))
        .returning();

      if (nextStatus === 'Confirmed') {
        await tx
          .update(payments)
          .set({ status: 'verified', verifiedAt: new Date() })
          .where(eq(payments.bookingId, bookingId));
      } else if (nextStatus === 'Refunded') {
        await tx
          .update(payments)
          .set({ status: 'refunded' })
          .where(eq(payments.bookingId, bookingId));
      }

      return updated[0];
    });
  } catch (error) {
    sanitizeDbError('updateBookingStatusAtomic', error);
  }
}

export async function getAdminStats() {
  try {
    const [allBookings, allPackages, allUsers, allMessages, allReviews] = await Promise.all([
      db.select().from(bookings),
      db.select().from(packages),
      db.select().from(users),
      db.select().from(contactMessages),
      db.select().from(reviews),
    ]);

    const confirmedRevenuePkr = allBookings
      .filter((b) => b.status === 'Confirmed' || b.status === 'Completed')
      .reduce((sum, b) => sum + (b.paidPkr > 0 ? b.paidPkr : b.totalPkr), 0);

    const pendingVerificationCount = allBookings.filter(
      (b) => b.status === 'Awaiting Verification' || b.status === 'Pending',
    ).length;

    return {
      totalBookings: allBookings.length,
      confirmedRevenuePkr,
      pendingVerificationCount,
      totalCustomers: allUsers.length,
      activePackages: allPackages.filter((p) => p.status === 'published').length,
      openInquiries: allMessages.filter((m) => m.status === 'new').length,
      pendingReviews: allReviews.filter((r) => !r.approved).length,
    };
  } catch (error) {
    sanitizeDbError('getAdminStats', error);
  }
}
