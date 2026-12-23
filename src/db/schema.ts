import { relations } from 'drizzle-orm';
import {
  boolean,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  fullName: text('full_name').notNull().default(''),
  phone: text('phone').notNull().default(''),
  role: text('role').notNull().default('customer'), // 'customer' | 'booking_manager' | 'content_manager' | 'super_admin'
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const adminSecurity = pgTable('admin_security', {
  id: serial('id').primaryKey(),
  ownerUid: text('owner_uid').notNull(),
  passcodeHash: text('passcode_hash').notNull(), // saltHex:scryptHashHex
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const destinations = pgTable('destinations', {
  id: serial('id').primaryKey(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  region: text('region').notNull(),
  description: text('description').notNull(),
  bestSeason: text('best_season').notNull(),
  coverImage: text('cover_image').notNull(),
  featured: boolean('featured').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const packages = pgTable('packages', {
  id: serial('id').primaryKey(),
  slug: text('slug').notNull().unique(),
  destinationId: integer('destination_id')
    .references(() => destinations.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  category: text('category').notNull(), // 'Family' | 'Adventure' | 'Honeymoon' | 'Group'
  durationDays: integer('duration_days').notNull(),
  durationNights: integer('duration_nights').notNull(),
  departureCity: text('departure_city').notNull(),
  pricePkr: integer('price_pkr').notNull(),
  childPricePkr: integer('child_price_pkr').notNull(),
  discountPercent: integer('discount_percent').notNull().default(0),
  coverImage: text('cover_image').notNull(),
  description: text('description').notNull(),
  itineraryJson: text('itinerary_json').notNull(), // JSON array of { day, title, details }
  includedJson: text('included_json').notNull(), // JSON array of strings
  excludedJson: text('excluded_json').notNull(), // JSON array of strings
  cancellationPolicy: text('cancellation_policy').notNull(),
  featured: boolean('featured').notNull().default(false),
  status: text('status').notNull().default('published'), // 'published' | 'draft'
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const departures = pgTable('departures', {
  id: serial('id').primaryKey(),
  packageId: integer('package_id')
    .references(() => packages.id, { onDelete: 'cascade' })
    .notNull(),
  departureDate: text('departure_date').notNull(), // YYYY-MM-DD
  departureCity: text('departure_city').notNull(),
  totalSeats: integer('total_seats').notNull(),
  availableSeats: integer('available_seats').notNull(),
  priceOverridePkr: integer('price_override_pkr'),
  status: text('status').notNull().default('open'), // 'open' | 'sold_out' | 'closed'
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const coupons = pgTable('coupons', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  discountPercent: integer('discount_percent').notNull(),
  minAmountPkr: integer('min_amount_pkr').notNull().default(0),
  active: boolean('active').notNull().default(true),
  expiresAt: text('expires_at').notNull(), // YYYY-MM-DD
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const bookings = pgTable('bookings', {
  id: serial('id').primaryKey(),
  bookingRef: text('booking_ref').notNull().unique(), // e.g., TRV-2027-000125
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  packageId: integer('package_id')
    .references(() => packages.id, { onDelete: 'restrict' })
    .notNull(),
  departureId: integer('departure_id')
    .references(() => departures.id, { onDelete: 'restrict' })
    .notNull(),
  contactName: text('contact_name').notNull(),
  contactEmail: text('contact_email').notNull(),
  contactPhone: text('contact_phone').notNull(),
  emergencyContact: text('emergency_contact').notNull().default(''),
  accommodationPref: text('accommodation_pref').notNull().default('Family Room'),
  adults: integer('adults').notNull(),
  children: integer('children').notNull().default(0),
  specialRequests: text('special_requests').notNull().default(''),
  couponCode: text('coupon_code').notNull().default(''),
  subtotalPkr: integer('subtotal_pkr').notNull(),
  discountPkr: integer('discount_pkr').notNull().default(0),
  totalPkr: integer('total_pkr').notNull(),
  advancePkr: integer('advance_pkr').notNull().default(0),
  paidPkr: integer('paid_pkr').notNull().default(0),
  status: text('status').notNull().default('Pending'), // Pending | Awaiting Verification | Confirmed | Cancelled | Rejected | Refunded | Completed
  paymentMethod: text('payment_method').notNull(), // Safepay | JazzCash | Easypaisa | Bank Transfer | Cash
  bankTransferRef: text('bank_transfer_ref').notNull().default(''),
  adminNotes: text('admin_notes').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const payments = pgTable('payments', {
  id: serial('id').primaryKey(),
  bookingId: integer('booking_id')
    .references(() => bookings.id, { onDelete: 'cascade' })
    .notNull(),
  amountPkr: integer('amount_pkr').notNull(),
  method: text('method').notNull(),
  transactionRef: text('transaction_ref').notNull().default(''),
  status: text('status').notNull().default('pending'), // pending | submitted | verified | failed | refunded
  notes: text('notes').notNull().default(''),
  verifiedAt: timestamp('verified_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const reviews = pgTable('reviews', {
  id: serial('id').primaryKey(),
  packageId: integer('package_id')
    .references(() => packages.id, { onDelete: 'cascade' })
    .notNull(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  authorName: text('author_name').notNull(),
  rating: integer('rating').notNull(),
  comment: text('comment').notNull(),
  approved: boolean('approved').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const contactMessages = pgTable('contact_messages', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull(),
  phone: text('phone').notNull().default(''),
  type: text('type').notNull().default('contact'), // 'contact' | 'custom_trip' | 'newsletter'
  destinationPref: text('destination_pref').notNull().default(''),
  travellers: integer('travellers').notNull().default(1),
  budgetPkr: integer('budget_pkr').notNull().default(0),
  travelDate: text('travel_date').notNull().default(''),
  message: text('message').notNull().default(''),
  status: text('status').notNull().default('new'), // 'new' | 'reviewed' | 'resolved'
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const auditLogs = pgTable('audit_logs', {
  id: serial('id').primaryKey(),
  actorUid: text('actor_uid').notNull(),
  actorEmail: text('actor_email').notNull(),
  action: text('action').notNull(),
  entityType: text('entity_type').notNull(),
  entityId: text('entity_id').notNull(),
  details: text('details').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const destinationsRelations = relations(destinations, ({ many }) => ({
  packages: many(packages),
}));

export const packagesRelations = relations(packages, ({ one, many }) => ({
  destination: one(destinations, {
    fields: [packages.destinationId],
    references: [destinations.id],
  }),
  departures: many(departures),
  bookings: many(bookings),
  reviews: many(reviews),
}));

export const departuresRelations = relations(departures, ({ one, many }) => ({
  pkg: one(packages, {
    fields: [departures.packageId],
    references: [packages.id],
  }),
  bookings: many(bookings),
}));

export const bookingsRelations = relations(bookings, ({ one, many }) => ({
  user: one(users, {
    fields: [bookings.userId],
    references: [users.id],
  }),
  pkg: one(packages, {
    fields: [bookings.packageId],
    references: [packages.id],
  }),
  departure: one(departures, {
    fields: [bookings.departureId],
    references: [departures.id],
  }),
  payments: many(payments),
}));

export const paymentsRelations = relations(payments, ({ one }) => ({
  booking: one(bookings, {
    fields: [payments.bookingId],
    references: [bookings.id],
  }),
}));
