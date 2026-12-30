import { z } from 'zod';

const safeAssetUrlSchema = z
  .string()
  .trim()
  .min(1)
  .max(2048)
  .refine(
    (val) =>
      val.startsWith('/') ||
      /^https?:\/\//i.test(val),
    { message: 'Image URL must be an https/http URL or relative / path.' }
  );

const optionalSafeAssetUrlSchema = z
  .string()
  .trim()
  .max(2048)
  .refine(
    (val) =>
      val === '' ||
      val.startsWith('/') ||
      /^https?:\/\//i.test(val),
    { message: 'Avatar URL must be an https/http URL or relative / path.' }
  );

export const OtpSendSchema = z.object({
  email: z.string().trim().email('Please enter a valid email address'),
  role: z.enum(['customer', 'guest', 'host']).optional().default('guest'),
  fullName: z.string().trim().max(80).optional(),
});

export const OtpVerifySchema = z.object({
  email: z.string().trim().email('Please enter a valid email address'),
  code: z
    .string()
    .trim()
    .regex(/^\d{8}$/, 'Verification code must be exactly 8 digits'),
  fullName: z.string().trim().max(80).optional(),
  role: z.enum(['customer', 'guest', 'host']).optional().default('guest'),
});

export const ListingSchema = z.object({
  id: z.string().trim().min(1).max(120),
  title: z.string().trim().min(3, 'Title must be at least 3 characters').max(140),
  area: z.string().trim().min(2, 'Area is required').max(100),
  city: z.string().trim().min(2).max(80).default('Kuala Lumpur'),
  subType: z.string().trim().min(2).max(60).default('Apartment'),
  propertyType: z
    .enum(['Apartment', 'Studio', 'Private Room', 'Sky Condo', 'Villa', 'Suite', 'Penthouse'])
    .optional(),
  roomType: z.enum(['Entire place', 'Private room', 'Shared room']).optional().default('Entire place'),
  category: z.enum(['stay', 'experiences', 'services']).default('stay'),
  twoNightPriceUsd: z.number().positive('Price must be greater than 0').max(50000),
  priceDaily: z.number().positive().max(25000).optional(),
  priceWeekly: z.number().nonnegative().max(150000).optional(),
  priceMonthly: z.number().nonnegative().max(500000).optional(),
  rating: z.union([z.string(), z.number()]).optional().default('5.0'),
  reviewsCount: z.number().int().nonnegative().default(0),
  guestFavorite: z.boolean().default(false),
  image: safeAssetUrlSchema,
  gallery: z.array(safeAssetUrlSchema).max(10, 'A listing can have up to 10 photos').default([]),
  galleryDetails: z.array(z.object({
    url: safeAssetUrlSchema,
    title: z.string().trim().min(1).max(60),
  })).max(10, 'A listing can have up to 10 photo captions').optional().default([]),
  maxGuests: z.number().int().min(1).max(30).default(2),
  bedrooms: z.string().trim().min(1).max(40).default('1 bedroom'),
  bathrooms: z.number().int().min(1).max(20).optional().default(1),
  beds: z.number().int().min(1).max(30).optional().default(1),
  hostName: z.string().trim().min(1).max(80).default('Host'),
  hostEmail: z.string().trim().email().optional(),
  hostYears: z.number().int().nonnegative().default(1),
  amenities: z.array(z.string()).default([]),
  facilities: z
    .object({
      wifi: z.boolean().default(true),
      ac: z.boolean().default(true),
      kitchen: z.boolean().default(true),
      pool: z.boolean().default(false),
      gym: z.boolean().default(false),
      parking: z.boolean().default(false),
      washer: z.boolean().optional(),
      security: z.boolean().optional(),
      tv: z.boolean().optional(),
      balcony: z.boolean().optional(),
    })
    .optional(),
  description: z.string().max(4000).default(''),
  status: z.enum(['active', 'inactive', 'pending_approval', 'rejected']).optional().default('active'),
});

export const ListingUpdateSchema = ListingSchema.partial().extend({
  id: z.string().trim().min(1),
});

export const BookingSchema = z.object({
  id: z.string().trim().min(1).max(120),
  confirmationCode: z.string().trim().min(4).max(40),
  listingId: z.string().trim().min(1).max(120),
  propertyId: z.string().trim().min(1).max(120).optional(),
  guestEmail: z.string().trim().email('Please enter a valid email address'),
  guestName: z.string().trim().min(1, 'Guest name is required').max(100),
  title: z.string().trim().min(1).max(200),
  area: z.string().trim().min(1).max(120),
  image: safeAssetUrlSchema,
  checkIn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Invalid check-in date format').optional(),
  checkOut: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Invalid check-out date format').optional(),
  checkInLabel: z.string().trim().min(1).max(120),
  nights: z.number().int().min(1).max(365),
  guests: z.number().int().min(1).max(30),
  totalUsd: z.number().positive(),
  hostEmail: z.string().trim().email().optional(),
  hostName: z.string().trim().min(1).max(100),
  specialRequests: z.string().max(1000).optional(),
  status: z
    .enum(['Pending', 'Confirmed', 'Accepted', 'Rejected', 'Cancelled', 'Completed'])
    .default('Pending'),
});

export const BookingStatusUpdateSchema = z.object({
  id: z.string().trim().min(1),
  status: z.enum(['Pending', 'Confirmed', 'Accepted', 'Rejected', 'Cancelled', 'Completed']),
  cancellationReason: z.string().max(500).optional(),
});

export const ReviewSchema = z.object({
  listingId: z.string().trim().min(1),
  author: z.string().trim().min(2, 'Author name must be at least 2 characters').max(80),
  rating: z.number().int().min(1).max(5),
  comment: z.string().trim().min(4, 'Comment must be at least 4 characters').max(1000),
});

export const MessageSchema = z.object({
  threadId: z.string().trim().min(1).max(160),
  sender: z.enum(['host', 'guest', 'admin']),
  text: z.string().trim().min(1, 'Message cannot be empty').max(2000),
  time: z.string().trim().min(1).max(40),
  hostName: z.string().trim().max(100).optional(),
  hostEmail: z.string().trim().email().optional(),
  listingTitle: z.string().trim().max(160).optional(),
  listingImage: z.string().trim().optional(),
});

// Note: 'admin' is intentionally forbidden from self-service profile updates
export const ProfileSchema = z.object({
  fullName: z.string().trim().min(2, 'Name must be at least 2 characters').max(80),
  email: z.string().trim().email('Please enter a valid email address'),
  city: z.string().trim().min(2).max(60).default('Kuala Lumpur'),
  phone: z.string().trim().max(30).optional().or(z.literal('')),
  bio: z.string().trim().max(600).optional().or(z.literal('')),
  avatarUrl: optionalSafeAssetUrlSchema.optional().default(''),
  emergencyContact: z.string().trim().max(120).optional().or(z.literal('')),
  role: z.enum(['customer', 'guest', 'host']).default('customer'),
});

export const AdminUserUpdateSchema = z.object({
  email: z.string().trim().email(),
  role: z.enum(['customer', 'guest', 'host', 'admin']).optional(),
  status: z.enum(['active', 'suspended', 'pending']).optional(),
  verified: z.boolean().optional(),
});

export const BrandingUpdateSchema = z.object({
  logoUrl: z.string().nullable().optional(),
  faviconUrl: z.string().nullable().optional(),
  altText: z.string().trim().min(1).max(80).optional(),
  fallbackText: z.string().trim().max(40).optional(),
  fallbackDomain: z.string().trim().max(30).optional(),
  showTextWhenRemoved: z.boolean().optional(),
  size: z.enum(['sm', 'md', 'lg', 'xl']).optional(),
  blendMultiply: z.boolean().optional(),
});

export type ValidatedListing = z.infer<typeof ListingSchema>;
export type ValidatedBooking = z.infer<typeof BookingSchema>;
export type ValidatedReview = z.infer<typeof ReviewSchema>;
export type ValidatedMessage = z.infer<typeof MessageSchema>;
export type ValidatedProfile = z.infer<typeof ProfileSchema>;
