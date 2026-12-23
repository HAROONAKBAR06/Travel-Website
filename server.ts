import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { desc, eq, ilike } from 'drizzle-orm';
import { z } from 'zod';
import QRCode from 'qrcode';
import { db } from './src/db/index.ts';
import {
  adminSecurity,
  auditLogs,
  bookings,
  contactMessages,
  coupons,
  departures,
  destinations,
  packages,
  reviews,
  users,
} from './src/db/schema.ts';
import {
  BookingRuleError,
  createBookingAtomic,
  getAdminStats,
  getPackageDetail,
  listBookingsWithDetails,
  listDestinations,
  listPackages,
  logAudit,
  updateBookingStatusAtomic,
  validateCouponCode,
} from './src/db/queries.ts';
import {
  attachOptionalAuth,
  requireAdminElevated,
  requireAuth,
  requireRole,
  type AuthRequest,
} from './src/middleware/auth.ts';
import {
  createRateLimiter,
  hashPasscode,
  isSafeMediaUrl,
  signAdminElevationToken,
  verifyPasscodeConstantTime,
  verifyPasscodeHash,
} from './src/lib/security.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = Number(process.env['PORT'] || 3000);

app.disable('x-powered-by');
app.set('trust proxy', 1);

// Hardened HTTP response headers (iframe-compatible: no X-Frame-Options)
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('X-XSS-Protection', '0');
  next();
});

app.use(express.json({ limit: '1mb' }));

// Rate limiters for sensitive / public endpoints
const bookingLimiter = createRateLimiter('booking', 15, 60_000);
const lookupLimiter = createRateLimiter('lookup', 20, 60_000);
const messageLimiter = createRateLimiter('message', 12, 60_000);
const adminPinLimiter = createRateLimiter('admin_pin', 5, 60_000);
const reviewLimiter = createRateLimiter('review', 10, 60_000);

const ANY_STAFF = ['super_admin', 'booking_manager', 'content_manager'];
const BOOKING_STAFF = ['super_admin', 'booking_manager'];
const CONTENT_STAFF = ['super_admin', 'content_manager'];

// ==================== PUBLIC CATALOG ====================
app.get('/api/destinations', async (_req: Request, res: Response) => {
  try {
    const rows = await listDestinations();
    res.json({ destinations: rows });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to load destinations';
    res.status(500).json({ error: message });
  }
});

app.get('/api/packages', async (req: Request, res: Response) => {
  try {
    const query = typeof req.query.q === 'string' ? req.query.q : '';
    const destination = typeof req.query.destination === 'string' ? req.query.destination : '';
    const category = typeof req.query.category === 'string' ? req.query.category : '';
    const rows = await listPackages({
      includeDrafts: false,
      query,
      destination,
      category,
    });
    res.json({ packages: rows });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to load packages';
    res.status(500).json({ error: message });
  }
});

app.get('/api/packages/:id', async (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid package ID.' });
      return;
    }
    const detail = await getPackageDetail(id, false);
    if (!detail) {
      res.status(404).json({ error: 'Travel package not found.' });
      return;
    }
    res.json({ pkg: detail });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to load package';
    res.status(500).json({ error: message });
  }
});

app.get('/api/reviews', async (_req: Request, res: Response) => {
  try {
    const rows = await db
      .select({
        id: reviews.id,
        packageId: reviews.packageId,
        authorName: reviews.authorName,
        rating: reviews.rating,
        comment: reviews.comment,
        approved: reviews.approved,
        createdAt: reviews.createdAt,
        packageTitle: packages.title,
      })
      .from(reviews)
      .innerJoin(packages, eq(reviews.packageId, packages.id))
      .where(eq(reviews.approved, true))
      .orderBy(desc(reviews.createdAt))
      .limit(12);
    res.json({
      reviews: rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })),
    });
  } catch (error) {
    console.error('Failed to load reviews:', error);
    res.status(500).json({ error: 'Failed to load customer reviews.' });
  }
});

const reviewSubmitSchema = z.object({
  packageId: z.number().int().positive(),
  authorName: z.string().trim().min(2).max(80),
  rating: z.number().int().min(1).max(5),
  comment: z.string().trim().min(10).max(800),
});

app.post('/api/reviews', reviewLimiter, attachOptionalAuth, async (req: AuthRequest, res: Response) => {
  const parsed = reviewSubmitSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please provide your name, a rating (1–5), and a short review.' });
    return;
  }
  try {
    const inserted = await db
      .insert(reviews)
      .values({
        packageId: parsed.data.packageId,
        userId: req.dbUser?.id ?? null,
        authorName: parsed.data.authorName,
        rating: parsed.data.rating,
        comment: parsed.data.comment,
        approved: false,
      })
      .returning();
    res.status(201).json({
      review: inserted[0],
      message: 'Thank you! Your review has been submitted for approval.',
    });
  } catch (error) {
    console.error('Review submit error:', error);
    res.status(500).json({ error: 'Could not submit review right now.' });
  }
});

app.post('/api/coupons/validate', lookupLimiter, async (req: Request, res: Response) => {
  const code = typeof req.body?.code === 'string' ? req.body.code : '';
  const subtotalPkr = Number(req.body?.subtotalPkr || 0);
  if (!code.trim()) {
    res.status(400).json({ error: 'Enter a promo code first.' });
    return;
  }
  try {
    const result = await validateCouponCode(code, subtotalPkr);
    if (!result) {
      res.status(404).json({ error: 'Promo code is invalid or expired.' });
      return;
    }
    if ('error' in result) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json({ coupon: result.coupon });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Coupon check failed.';
    res.status(500).json({ error: message });
  }
});

// ==================== BOOKINGS ====================
const createBookingSchema = z.object({
  packageId: z.number().int().positive(),
  departureId: z.number().int().positive(),
  contactName: z.string().trim().min(2).max(100),
  contactEmail: z.string().trim().email().max(150),
  contactPhone: z.string().trim().min(7).max(30),
  emergencyContact: z.string().trim().max(80).optional().default(''),
  accommodationPref: z.string().trim().max(60).optional().default('Family Room'),
  adults: z.number().int().min(1).max(25),
  children: z.number().int().min(0).max(20).optional().default(0),
  specialRequests: z.string().trim().max(500).optional().default(''),
  couponCode: z.string().trim().max(40).optional().default(''),
  paymentMethod: z.enum(['Safepay', 'JazzCash', 'Easypaisa', 'Bank Transfer', 'Cash']),
  bankTransferRef: z.string().trim().max(120).optional().default(''),
  payAdvanceOnly: z.boolean().optional().default(false),
});

app.post('/api/bookings', bookingLimiter, attachOptionalAuth, async (req: AuthRequest, res: Response) => {
  const parsed = createBookingSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please complete all required traveller details accurately.' });
    return;
  }

  try {
    const { booking, pkg, departure } = await createBookingAtomic({
      ...parsed.data,
      userId: req.dbUser?.id ?? null,
    });

    const qrDataUrl = await QRCode.toDataURL(
      JSON.stringify({
        ref: booking.bookingRef,
        pkg: pkg.title,
        date: departure.departureDate,
        guests: booking.adults + booking.children,
      }),
      { margin: 1, width: 180 },
    );

    res.status(201).json({
      booking: {
        ...booking,
        packageTitle: pkg.title,
        departureDate: departure.departureDate,
        departureCity: departure.departureCity,
        createdAt: booking.createdAt.toISOString(),
      },
      qrDataUrl,
    });
  } catch (error) {
    if (error instanceof BookingRuleError) {
      res.status(error.statusCode).json({ error: error.message });
      return;
    }
    const message = error instanceof Error ? error.message : 'Unable to create booking.';
    res.status(500).json({ error: message });
  }
});

app.get('/api/bookings/lookup', lookupLimiter, async (req: Request, res: Response) => {
  const ref = typeof req.query.ref === 'string' ? req.query.ref.trim() : '';
  const email = typeof req.query.email === 'string' ? req.query.email.trim() : '';
  if (!ref || !email) {
    res.status(400).json({ error: 'Provide both your booking ID and email address.' });
    return;
  }
  try {
    const matches = await listBookingsWithDetails({ bookingRef: ref, email });
    if (matches.length === 0) {
      res.status(404).json({ error: 'No booking found matching that reference and email.' });
      return;
    }
    const qrDataUrl = await QRCode.toDataURL(
      JSON.stringify({
        ref: matches[0].bookingRef,
        pkg: matches[0].packageTitle,
        date: matches[0].departureDate,
        guests: matches[0].adults + matches[0].children,
      }),
      { margin: 1, width: 180 },
    );
    res.json({ booking: matches[0], qrDataUrl });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Lookup failed.';
    res.status(500).json({ error: message });
  }
});

app.post('/api/bookings/:ref/bank-proof', bookingLimiter, attachOptionalAuth, async (req: AuthRequest, res: Response) => {
  const bookingRef = String(req.params.ref || '').trim();
  const email = typeof req.body?.email === 'string' ? req.body.email.trim() : '';
  const transferRef = typeof req.body?.transferRef === 'string' ? req.body.transferRef.trim() : '';
  if (!bookingRef || transferRef.length < 4 || transferRef.length > 100) {
    res.status(400).json({ error: 'Enter a valid bank transaction reference (4–100 characters).' });
    return;
  }
  try {
    const existingRows = await db
      .select()
      .from(bookings)
      .where(ilike(bookings.bookingRef, bookingRef))
      .limit(1);
    const existing = existingRows[0];
    if (!existing) {
      res.status(404).json({ error: 'Booking not found.' });
      return;
    }

    const authorized =
      (req.dbUser &&
        (req.dbUser.id === existing.userId ||
          req.dbUser.email.toLowerCase() === existing.contactEmail.toLowerCase())) ||
      (email && email.toLowerCase() === existing.contactEmail.toLowerCase());

    if (!authorized) {
      res.status(403).json({ error: 'Email does not match this booking.' });
      return;
    }

    const updated = await db
      .update(bookings)
      .set({
        bankTransferRef: transferRef,
        paymentMethod: 'Bank Transfer',
        status: 'Awaiting Verification',
        updatedAt: new Date(),
      })
      .where(eq(bookings.id, existing.id))
      .returning();

    res.json({ booking: updated[0] });
  } catch (error) {
    console.error('Bank proof error:', error);
    res.status(500).json({ error: 'Could not submit bank transfer reference.' });
  }
});

app.get('/api/bookings/:ref/qr', lookupLimiter, attachOptionalAuth, async (req: AuthRequest, res: Response) => {
  const ref = String(req.params.ref || '').trim();
  const email = typeof req.query.email === 'string' ? req.query.email.trim() : '';
  try {
    const rows = await db
      .select()
      .from(bookings)
      .where(ilike(bookings.bookingRef, ref))
      .limit(1);
    const b = rows[0];
    if (!b) {
      res.status(404).json({ error: 'Booking not found.' });
      return;
    }
    const isStaff = req.dbUser && BOOKING_STAFF.includes(req.dbUser.role);
    const isOwner =
      (req.dbUser &&
        (req.dbUser.id === b.userId ||
          req.dbUser.email.toLowerCase() === b.contactEmail.toLowerCase())) ||
      (email && email.toLowerCase() === b.contactEmail.toLowerCase());
    if (!isStaff && !isOwner) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }
    const qrDataUrl = await QRCode.toDataURL(
      JSON.stringify({ ref: b.bookingRef, total: b.totalPkr, guests: b.adults + b.children }),
      { margin: 1, width: 180 },
    );
    res.json({ qrDataUrl });
  } catch (error) {
    console.error('QR generation failed:', error);
    res.status(500).json({ error: 'Failed to generate QR code.' });
  }
});

// ==================== CUSTOMER ACCOUNT ====================
app.get('/api/auth/me', requireAuth, async (req: AuthRequest, res: Response) => {
  res.json({ user: req.dbUser });
});

const profileUpdateSchema = z.object({
  fullName: z.string().trim().min(2).max(100),
  phone: z.string().trim().max(30),
});

// Customers can update only their own name & phone — never role or email
app.patch('/api/auth/me', requireAuth, async (req: AuthRequest, res: Response) => {
  const parsed = profileUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please enter a valid full name and phone number.' });
    return;
  }
  try {
    const updated = await db
      .update(users)
      .set({
        fullName: parsed.data.fullName,
        phone: parsed.data.phone,
      })
      .where(eq(users.id, req.dbUser!.id))
      .returning();
    res.json({ user: updated[0] });
  } catch (error) {
    console.error('Profile update failed:', error);
    res.status(500).json({ error: 'Could not save profile changes.' });
  }
});

app.get('/api/my-bookings', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const rows = await listBookingsWithDetails({
      userId: req.dbUser!.id,
      email: req.dbUser!.email,
    });
    res.json({ bookings: rows });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to load your bookings.';
    res.status(500).json({ error: message });
  }
});

app.post('/api/my-bookings/:id/cancel', requireAuth, async (req: AuthRequest, res: Response) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid booking ID.' });
    return;
  }
  try {
    const existingRows = await db.select().from(bookings).where(eq(bookings.id, id)).limit(1);
    const existing = existingRows[0];
    if (!existing) {
      res.status(404).json({ error: 'Booking not found.' });
      return;
    }
    const isOwner =
      existing.userId === req.dbUser!.id ||
      existing.contactEmail.toLowerCase() === req.dbUser!.email.toLowerCase();
    if (!isOwner && !BOOKING_STAFF.includes(req.dbUser!.role)) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }
    if (existing.status === 'Cancelled' || existing.status === 'Completed' || existing.status === 'Refunded') {
      res.status(400).json({ error: `Booking is already ${existing.status}.` });
      return;
    }
    const updated = await updateBookingStatusAtomic(id, 'Cancelled', 'Cancelled by customer');
    await logAudit(req.dbUser!.uid, req.dbUser!.email, 'cancel_booking', 'booking', String(id), existing.bookingRef);
    res.json({ booking: updated });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Cancellation failed.';
    res.status(500).json({ error: message });
  }
});

// ==================== PUBLIC MESSAGES / CUSTOM TRIPS ====================
const contactSchema = z.object({
  name: z.string().trim().min(1).max(100),
  email: z.string().trim().email().max(150),
  phone: z.string().trim().max(30).optional().default(''),
  type: z.enum(['contact', 'custom_trip', 'newsletter']).default('contact'),
  destinationPref: z.string().trim().max(120).optional().default(''),
  travellers: z.number().int().min(1).max(100).optional().default(1),
  budgetPkr: z.number().int().min(0).max(50000000).optional().default(0),
  travelDate: z.string().trim().max(40).optional().default(''),
  message: z.string().trim().max(1500).optional().default(''),
});

app.post('/api/messages', messageLimiter, async (req: Request, res: Response) => {
  const parsed = contactSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please enter a valid name and email address.' });
    return;
  }
  try {
    const inserted = await db.insert(contactMessages).values(parsed.data).returning();
    res.status(201).json({ messageRecord: inserted[0] });
  } catch (error) {
    console.error('Contact message save failed:', error);
    res.status(500).json({ error: 'Unable to submit your request right now.' });
  }
});

// ==================== ADMIN SECOND-FACTOR SECURITY ====================
app.get('/api/admin/security/status', requireAuth, async (req: AuthRequest, res: Response) => {
  const isVerifiedStaff = Boolean(req.user?.email_verified && ANY_STAFF.includes(req.dbUser!.role));
  if (!isVerifiedStaff) {
    res.status(403).json({ error: 'Access denied.' });
    return;
  }
  try {
    const envPasscodeSet = Boolean((process.env['ADMIN_PASSCODE'] ?? '').trim());
    const storedRows = await db.select({ id: adminSecurity.id }).from(adminSecurity).limit(1);
    res.json({
      isStaff: true,
      role: req.dbUser!.role,
      needsSetup: !envPasscodeSet && storedRows.length === 0,
      usesEnvPasscode: envPasscodeSet,
    });
  } catch (error) {
    console.error('Admin security status failed:', error);
    res.status(500).json({ error: 'Unable to check security status.' });
  }
});

const passcodeSetupSchema = z.object({
  passcode: z.string().min(8).max(64),
});

// One-time first-run passcode setup strictly by verified super_admin when ADMIN_PASSCODE env is unset
app.post('/api/admin/security/setup', adminPinLimiter, requireAuth, requireRole(['super_admin']), async (req: AuthRequest, res: Response) => {
  const envPasscode = (process.env['ADMIN_PASSCODE'] ?? '').trim();
  if (envPasscode) {
    res.status(403).json({ error: 'Admin passcode is managed via server environment secrets.' });
    return;
  }
  const parsed = passcodeSetupSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Passcode must be between 8 and 64 characters.' });
    return;
  }
  try {
    const existing = await db.select({ id: adminSecurity.id }).from(adminSecurity).limit(1);
    if (existing.length > 0) {
      res.status(409).json({ error: 'Admin passcode is already configured. Please enter it to unlock.' });
      return;
    }
    const hashed = hashPasscode(parsed.data.passcode);
    await db.insert(adminSecurity).values({
      ownerUid: req.dbUser!.uid,
      passcodeHash: hashed,
    });
    const adminToken = signAdminElevationToken(req.dbUser!.uid, req.dbUser!.role, 3600);
    await logAudit(req.dbUser!.uid, req.dbUser!.email, 'admin_passcode_configured', 'security', 'admin');
    res.status(201).json({ adminToken });
  } catch (error) {
    console.error('Admin passcode setup failed:', error);
    res.status(500).json({ error: 'Could not configure admin passcode.' });
  }
});

app.post('/api/admin/security/verify', adminPinLimiter, requireAuth, requireRole(ANY_STAFF), async (req: AuthRequest, res: Response) => {
  const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode : '';
  if (!passcode) {
    res.status(400).json({ error: 'Enter your admin passcode.' });
    return;
  }
  try {
    const envPasscode = (process.env['ADMIN_PASSCODE'] ?? '').trim();
    let valid = false;

    if (envPasscode) {
      valid = verifyPasscodeConstantTime(passcode, envPasscode);
    } else {
      const storedRows = await db.select().from(adminSecurity).limit(1);
      if (storedRows[0]) {
        valid = verifyPasscodeHash(passcode, storedRows[0].passcodeHash);
      }
    }

    if (!valid) {
      await logAudit(req.dbUser!.uid, req.dbUser!.email, 'admin_passcode_failed', 'security', 'admin');
      res.status(403).json({ error: 'Incorrect admin passcode.' });
      return;
    }

    const adminToken = signAdminElevationToken(req.dbUser!.uid, req.dbUser!.role, 3600);
    await logAudit(req.dbUser!.uid, req.dbUser!.email, 'admin_session_unlocked', 'security', 'admin');
    res.json({ adminToken });
  } catch (error) {
    console.error('Admin passcode verify failed:', error);
    res.status(500).json({ error: 'Verification failed.' });
  }
});

// ==================== ADMIN DATA ROUTES (Factor 1 + Factor 2 Required) ====================
app.get('/api/admin/overview', requireAuth, requireAdminElevated(ANY_STAFF), async (_req: AuthRequest, res: Response) => {
  try {
    const [stats, allPackages, allDestinations, allBookings, allCoupons, allMessages, allReviews, allUsers, logs] =
      await Promise.all([
        getAdminStats(),
        listPackages({ includeDrafts: true }),
        listDestinations(),
        listBookingsWithDetails(),
        db.select().from(coupons).orderBy(desc(coupons.id)),
        db.select().from(contactMessages).orderBy(desc(contactMessages.createdAt)).limit(100),
        db
          .select({
            id: reviews.id,
            packageId: reviews.packageId,
            authorName: reviews.authorName,
            rating: reviews.rating,
            comment: reviews.comment,
            approved: reviews.approved,
            createdAt: reviews.createdAt,
            packageTitle: packages.title,
          })
          .from(reviews)
          .innerJoin(packages, eq(reviews.packageId, packages.id))
          .orderBy(desc(reviews.createdAt))
          .limit(100),
        db.select().from(users).orderBy(desc(users.createdAt)).limit(100),
        db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(60),
      ]);

    res.json({
      stats,
      packages: allPackages,
      destinations: allDestinations,
      bookings: allBookings,
      coupons: allCoupons,
      messages: allMessages.map((m) => ({ ...m, createdAt: m.createdAt.toISOString() })),
      reviews: allReviews.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })),
      users: allUsers.map((u) => ({
        id: u.id,
        uid: u.uid,
        email: u.email,
        fullName: u.fullName,
        phone: u.phone,
        role: u.role,
        createdAt: u.createdAt.toISOString(),
      })),
      auditLogs: logs.map((l) => ({ ...l, createdAt: l.createdAt.toISOString() })),
    });
  } catch (error) {
    console.error('Admin overview failed:', error);
    res.status(500).json({ error: 'Could not load admin dashboard.' });
  }
});

const updateBookingSchema = z.object({
  status: z.enum([
    'Pending',
    'Awaiting Verification',
    'Confirmed',
    'Cancelled',
    'Rejected',
    'Refunded',
    'Completed',
  ]),
  adminNotes: z.string().trim().max(1000).optional(),
  markPaidAmountPkr: z.number().int().min(0).optional(),
});

app.patch('/api/admin/bookings/:id', requireAuth, requireAdminElevated(BOOKING_STAFF), async (req: AuthRequest, res: Response) => {
  const id = Number(req.params.id);
  const parsed = updateBookingSchema.safeParse(req.body);
  if (!Number.isInteger(id) || id <= 0 || !parsed.success) {
    res.status(400).json({ error: 'Invalid booking update payload.' });
    return;
  }
  try {
    const updated = await updateBookingStatusAtomic(
      id,
      parsed.data.status,
      parsed.data.adminNotes,
      parsed.data.markPaidAmountPkr,
    );
    if (!updated) {
      res.status(404).json({ error: 'Booking not found.' });
      return;
    }
    await logAudit(
      req.dbUser!.uid,
      req.dbUser!.email,
      `booking_status_${parsed.data.status.toLowerCase().replace(/\s+/g, '_')}`,
      'booking',
      updated.bookingRef,
      parsed.data.adminNotes ?? '',
    );
    res.json({ booking: updated });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to update booking.';
    res.status(500).json({ error: message });
  }
});

const packageSchema = z.object({
  title: z.string().trim().min(3).max(120),
  destinationId: z.number().int().positive(),
  category: z.enum(['Family', 'Adventure', 'Honeymoon', 'Group']),
  durationDays: z.number().int().min(1).max(30),
  durationNights: z.number().int().min(0).max(29),
  departureCity: z.string().trim().min(2).max(60),
  pricePkr: z.number().int().min(1000).max(5000000),
  childPricePkr: z.number().int().min(0).max(5000000),
  discountPercent: z.number().int().min(0).max(70).default(0),
  coverImage: z.string().trim().min(1).max(500).refine(isSafeMediaUrl, 'Cover image must be a local asset or HTTPS URL.'),
  description: z.string().trim().min(10).max(2000),
  included: z.array(z.string().trim().min(1)).default([]),
  excluded: z.array(z.string().trim().min(1)).default([]),
  itinerary: z
    .array(
      z.object({
        day: z.number().int().positive(),
        title: z.string().trim().min(1),
        details: z.string().trim().min(1),
      }),
    )
    .default([]),
  cancellationPolicy: z.string().trim().min(5).max(800),
  featured: z.boolean().default(false),
  status: z.enum(['published', 'draft']).default('published'),
});

app.post('/api/admin/packages', requireAuth, requireAdminElevated(CONTENT_STAFF), async (req: AuthRequest, res: Response) => {
  const parsed = packageSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please complete all package fields properly.' });
    return;
  }
  try {
    const slug = `${parsed.data.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-${Date.now().toString().slice(-4)}`;
    const inserted = await db
      .insert(packages)
      .values({
        slug,
        destinationId: parsed.data.destinationId,
        title: parsed.data.title,
        category: parsed.data.category,
        durationDays: parsed.data.durationDays,
        durationNights: parsed.data.durationNights,
        departureCity: parsed.data.departureCity,
        pricePkr: parsed.data.pricePkr,
        childPricePkr: parsed.data.childPricePkr,
        discountPercent: parsed.data.discountPercent,
        coverImage: parsed.data.coverImage,
        description: parsed.data.description,
        itineraryJson: JSON.stringify(parsed.data.itinerary),
        includedJson: JSON.stringify(parsed.data.included),
        excludedJson: JSON.stringify(parsed.data.excluded),
        cancellationPolicy: parsed.data.cancellationPolicy,
        featured: parsed.data.featured,
        status: parsed.data.status,
      })
      .returning();

    await logAudit(req.dbUser!.uid, req.dbUser!.email, 'create_package', 'package', String(inserted[0].id), parsed.data.title);
    res.status(201).json({ pkg: inserted[0] });
  } catch (error) {
    console.error('Create package error:', error);
    res.status(500).json({ error: 'Failed to create package.' });
  }
});

app.patch('/api/admin/packages/:id', requireAuth, requireAdminElevated(CONTENT_STAFF), async (req: AuthRequest, res: Response) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid package ID.' });
    return;
  }
  const statusOnly = z.object({ status: z.enum(['published', 'draft']) }).safeParse(req.body);
  try {
    if (statusOnly.success && Object.keys(req.body).length === 1) {
      const updated = await db
        .update(packages)
        .set({ status: statusOnly.data.status, updatedAt: new Date() })
        .where(eq(packages.id, id))
        .returning();
      if (!updated[0]) {
        res.status(404).json({ error: 'Package not found.' });
        return;
      }
      await logAudit(req.dbUser!.uid, req.dbUser!.email, `package_${statusOnly.data.status}`, 'package', String(id), updated[0].title);
      res.json({ pkg: updated[0] });
      return;
    }

    const parsed = packageSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid package update fields.' });
      return;
    }

    const updated = await db
      .update(packages)
      .set({
        destinationId: parsed.data.destinationId,
        title: parsed.data.title,
        category: parsed.data.category,
        durationDays: parsed.data.durationDays,
        durationNights: parsed.data.durationNights,
        departureCity: parsed.data.departureCity,
        pricePkr: parsed.data.pricePkr,
        childPricePkr: parsed.data.childPricePkr,
        discountPercent: parsed.data.discountPercent,
        coverImage: parsed.data.coverImage,
        description: parsed.data.description,
        itineraryJson: JSON.stringify(parsed.data.itinerary),
        includedJson: JSON.stringify(parsed.data.included),
        excludedJson: JSON.stringify(parsed.data.excluded),
        cancellationPolicy: parsed.data.cancellationPolicy,
        featured: parsed.data.featured,
        status: parsed.data.status,
        updatedAt: new Date(),
      })
      .where(eq(packages.id, id))
      .returning();

    if (!updated[0]) {
      res.status(404).json({ error: 'Package not found.' });
      return;
    }
    await logAudit(req.dbUser!.uid, req.dbUser!.email, 'update_package', 'package', String(id), parsed.data.title);
    res.json({ pkg: updated[0] });
  } catch (error) {
    console.error('Update package error:', error);
    res.status(500).json({ error: 'Failed to update package.' });
  }
});

app.delete('/api/admin/packages/:id', requireAuth, requireAdminElevated(['super_admin']), async (req: AuthRequest, res: Response) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid package ID.' });
    return;
  }
  try {
    const linked = await db.select({ id: bookings.id }).from(bookings).where(eq(bookings.packageId, id)).limit(1);
    if (linked.length > 0) {
      res.status(409).json({ error: 'Cannot delete a package that has existing bookings. Unpublish it instead.' });
      return;
    }
    const deleted = await db.delete(packages).where(eq(packages.id, id)).returning();
    if (!deleted[0]) {
      res.status(404).json({ error: 'Package not found.' });
      return;
    }
    await logAudit(req.dbUser!.uid, req.dbUser!.email, 'delete_package', 'package', String(id), deleted[0].title);
    res.json({ deletedId: id });
  } catch (error) {
    console.error('Delete package error:', error);
    res.status(500).json({ error: 'Failed to delete package.' });
  }
});

const departureSchema = z.object({
  packageId: z.number().int().positive(),
  departureDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  departureCity: z.string().trim().min(2).max(60),
  totalSeats: z.number().int().min(1).max(200),
  priceOverridePkr: z.number().int().min(1000).nullable().optional(),
});

app.post('/api/admin/departures', requireAuth, requireAdminElevated(BOOKING_STAFF), async (req: AuthRequest, res: Response) => {
  const parsed = departureSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide valid package, date (YYYY-MM-DD), city, and seat count.' });
    return;
  }
  try {
    const inserted = await db
      .insert(departures)
      .values({
        packageId: parsed.data.packageId,
        departureDate: parsed.data.departureDate,
        departureCity: parsed.data.departureCity,
        totalSeats: parsed.data.totalSeats,
        availableSeats: parsed.data.totalSeats,
        priceOverridePkr: parsed.data.priceOverridePkr ?? null,
        status: 'open',
      })
      .returning();
    await logAudit(req.dbUser!.uid, req.dbUser!.email, 'create_departure', 'departure', String(inserted[0].id), parsed.data.departureDate);
    res.status(201).json({ departure: inserted[0] });
  } catch (error) {
    console.error('Create departure error:', error);
    res.status(500).json({ error: 'Failed to add departure date.' });
  }
});

app.patch('/api/admin/departures/:id', requireAuth, requireAdminElevated(BOOKING_STAFF), async (req: AuthRequest, res: Response) => {
  const id = Number(req.params.id);
  const status = typeof req.body?.status === 'string' ? req.body.status : '';
  if (!Number.isInteger(id) || id <= 0 || !['open', 'sold_out', 'closed'].includes(status)) {
    res.status(400).json({ error: 'Invalid departure status update.' });
    return;
  }
  try {
    const updated = await db.update(departures).set({ status }).where(eq(departures.id, id)).returning();
    res.json({ departure: updated[0] });
  } catch (error) {
    console.error('Update departure error:', error);
    res.status(500).json({ error: 'Failed to update departure.' });
  }
});

const couponSchema = z.object({
  code: z.string().trim().min(3).max(30),
  discountPercent: z.number().int().min(1).max(50),
  minAmountPkr: z.number().int().min(0).default(0),
  expiresAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

app.post('/api/admin/coupons', requireAuth, requireAdminElevated(BOOKING_STAFF), async (req: AuthRequest, res: Response) => {
  const parsed = couponSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Enter a valid promo code, discount (1–50%), and expiry date.' });
    return;
  }
  try {
    const code = parsed.data.code.toUpperCase();
    const inserted = await db
      .insert(coupons)
      .values({
        code,
        discountPercent: parsed.data.discountPercent,
        minAmountPkr: parsed.data.minAmountPkr,
        expiresAt: parsed.data.expiresAt,
        active: true,
      })
      .returning();
    await logAudit(req.dbUser!.uid, req.dbUser!.email, 'create_coupon', 'coupon', code);
    res.status(201).json({ coupon: inserted[0] });
  } catch (error) {
    console.error('Create coupon error:', error);
    res.status(409).json({ error: 'Promo code already exists or could not be saved.' });
  }
});

app.patch('/api/admin/coupons/:id', requireAuth, requireAdminElevated(BOOKING_STAFF), async (req: AuthRequest, res: Response) => {
  const id = Number(req.params.id);
  const active = Boolean(req.body?.active);
  try {
    const updated = await db.update(coupons).set({ active }).where(eq(coupons.id, id)).returning();
    res.json({ coupon: updated[0] });
  } catch (error) {
    console.error('Toggle coupon error:', error);
    res.status(500).json({ error: 'Could not update coupon.' });
  }
});

app.patch('/api/admin/reviews/:id', requireAuth, requireAdminElevated(CONTENT_STAFF), async (req: AuthRequest, res: Response) => {
  const id = Number(req.params.id);
  const approved = Boolean(req.body?.approved);
  try {
    const updated = await db.update(reviews).set({ approved }).where(eq(reviews.id, id)).returning();
    await logAudit(req.dbUser!.uid, req.dbUser!.email, approved ? 'approve_review' : 'hide_review', 'review', String(id));
    res.json({ review: updated[0] });
  } catch (error) {
    console.error('Review update error:', error);
    res.status(500).json({ error: 'Could not update review.' });
  }
});

app.patch('/api/admin/messages/:id', requireAuth, requireAdminElevated(ANY_STAFF), async (req: AuthRequest, res: Response) => {
  const id = Number(req.params.id);
  const status = typeof req.body?.status === 'string' ? req.body.status : '';
  if (!['new', 'reviewed', 'resolved'].includes(status)) {
    res.status(400).json({ error: 'Invalid status.' });
    return;
  }
  try {
    const updated = await db.update(contactMessages).set({ status }).where(eq(contactMessages.id, id)).returning();
    res.json({ messageRecord: updated[0] });
  } catch (error) {
    console.error('Message update error:', error);
    res.status(500).json({ error: 'Could not update inquiry.' });
  }
});

app.patch('/api/admin/users/:id/role', requireAuth, requireAdminElevated(['super_admin']), async (req: AuthRequest, res: Response) => {
  const id = Number(req.params.id);
  const role = typeof req.body?.role === 'string' ? req.body.role : '';
  if (!['customer', 'booking_manager', 'content_manager', 'super_admin'].includes(role)) {
    res.status(400).json({ error: 'Invalid role.' });
    return;
  }
  if (id === req.dbUser!.id && role !== 'super_admin') {
    res.status(400).json({ error: 'You cannot remove your own Super Admin access.' });
    return;
  }
  try {
    const updated = await db.update(users).set({ role }).where(eq(users.id, id)).returning();
    if (!updated[0]) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    await logAudit(req.dbUser!.uid, req.dbUser!.email, 'update_user_role', 'user', String(id), `${updated[0].email} -> ${role}`);
    res.json({ user: updated[0] });
  } catch (error) {
    console.error('Update role error:', error);
    res.status(500).json({ error: 'Could not update user role.' });
  }
});

const destinationSchema = z.object({
  name: z.string().trim().min(2).max(80),
  region: z.string().trim().min(2).max(80),
  description: z.string().trim().min(10).max(800),
  bestSeason: z.string().trim().min(2).max(60),
  coverImage: z.string().trim().min(1).max(500).refine(isSafeMediaUrl, 'Cover image must be a local asset or HTTPS URL.'),
  featured: z.boolean().default(false),
});

app.post('/api/admin/destinations', requireAuth, requireAdminElevated(CONTENT_STAFF), async (req: AuthRequest, res: Response) => {
  const parsed = destinationSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please complete all destination fields.' });
    return;
  }
  try {
    const slug = `${parsed.data.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`;
    const inserted = await db.insert(destinations).values({ slug, ...parsed.data }).returning();
    await logAudit(req.dbUser!.uid, req.dbUser!.email, 'create_destination', 'destination', String(inserted[0].id), parsed.data.name);
    res.status(201).json({ destination: inserted[0] });
  } catch (error) {
    console.error('Create destination error:', error);
    res.status(409).json({ error: 'Destination already exists or could not be saved.' });
  }
});

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ ok: true });
});

async function startServer() {
  const isProd = process.env['NODE_ENV'] === 'production';

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Indus Trails server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
