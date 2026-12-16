/**
 * Input validation for LeafScan AI.
 *
 * Farmers log in with a USERNAME and password. Email is not
 * collected, so a phone number is required instead - it is the
 * only way the CAO can contact a farmer.
 */

import { z } from 'zod';
import { BARANGAYS } from '../constants/barangays';
import { ApiError } from './ApiError';
import { findBrandName } from './brandNames';
import { isValidClockTime, isValidIsoDate } from './manilaDate';

/**
 * An agriculturist's service area: every barangay they cover, each one
 * from the fixed list (constants/barangays.ts) - keeps the CAO side of
 * the barangay matching on the same values as the farmers'. An
 * agriculturist can handle several, so this is a list (empty = no
 * service area set). Duplicates are dropped by the service layer, not
 * rejected here.
 */
const serviceAreaRule = z.array(z.enum(BARANGAYS)).max(BARANGAYS.length);

/**
 * Usernames are lowercase letters, numbers, underscore and dot.
 * Restricting the character set avoids confusing lookalikes and
 * makes the value safe to display anywhere.
 */
const usernameRule = z
  .string()
  .trim()
  .toLowerCase()
  .min(4, 'Username must be at least 4 characters')
  .max(50, 'Username must be at most 50 characters')
  .regex(
    /^[a-z0-9._]+$/,
    'Username can only contain letters, numbers, dots and underscores'
  );

/**
 * Philippine mobile numbers: 11 digits starting 09,
 * or the +63 form.
 */
const phoneRule = z
  .string()
  .trim()
  .regex(
    /^(09\d{9}|\+639\d{9})$/,
    'Enter a valid mobile number, for example 09171234567'
  );

/**
 * Collapses the two accepted phone forms into one, so "09171234567"
 * and "+639171234567" are recognised as the same number everywhere
 * that looks a user up by phone (registration uniqueness, the
 * "Forgot password" flow).
 */
export function normalizePhone(phoneNumber: string): string {
  const trimmed = phoneNumber.trim();
  return trimmed.startsWith('+63') ? `0${trimmed.slice(3)}` : trimmed;
}

/** A 6-digit password-reset code, exactly as typed into the app. */
const resetCodeRule = z
  .string()
  .trim()
  .regex(/^\d{6}$/, 'Enter the 6-digit code from the text message');

/** An email address, lowercased so lookups and the UNIQUE index agree. */
const emailRule = z
  .string()
  .trim()
  .toLowerCase()
  .max(150, 'Email must be at most 150 characters')
  .email('Enter a valid email address');

export const registerSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, 'Full name must be at least 2 characters')
    .max(150, 'Full name must be at most 150 characters'),

  username: usernameRule,

  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(72, 'Password must be at most 72 characters'),

  phoneNumber: phoneRule,

  address: z.string().trim().max(255).optional().or(z.literal('')),

  cornType: z.enum(['white', 'yellow', 'both']).optional(),
  farmSizeHectares: z.number().positive().max(9999).optional(),
  yearsFarming: z.number().int().nonnegative().max(120).optional(),
});

export const loginSchema = z.object({
  username: z.string().trim().toLowerCase().min(1, 'Username is required'),
  password: z.string().min(1, 'Password is required'),
  /** The "Remember me" box. Missing (e.g. the admin site) = a short session. */
  rememberMe: z.boolean().optional().default(false),
  /**
   * Which app is signing in. Farmer accounts belong to the mobile app and
   * CAO admin accounts to the admin platform, and login() refuses the
   * wrong pairing. Defaults to 'mobile' so a client that says nothing
   * (e.g. an app build from before this field existed) is held to the
   * stricter farmer-only rule rather than slipping past it.
   */
  client: z.enum(['mobile', 'admin']).optional().default('mobile'),
});

/**
 * Editing an existing profile (Settings screen). Every field is
 * optional - a request only sends what actually changed - and an
 * empty string clears a text field rather than being ignored.
 * cornType/address/municipality only apply to farmer accounts; the
 * service quietly ignores them for an admin.
 */
export const updateProfileSchema = z.object({
  /** CAO staff edit this from the admin Profile page; farmers do not. */
  fullName: z
    .string()
    .trim()
    .min(2, 'Full name must be at least 2 characters')
    .max(150, 'Full name must be at most 150 characters')
    .optional(),
  phoneNumber: phoneRule.optional(),
  /**
   * CAO staff only - the address their password-reset code is sent to.
   * Changing it needs `currentPassword`, so a stolen session token
   * cannot redirect the reset code to someone else's inbox.
   */
  email: emailRule.optional(),
  currentPassword: z.string().optional(),
  address: z.string().trim().max(255).optional().or(z.literal('')),
  municipality: z.string().trim().max(100).optional().or(z.literal('')),
  cornType: z.enum(['white', 'yellow', 'both']).optional(),
  /** Relative path from a prior POST /api/uploads, or '' to remove the photo. */
  avatarPath: z.string().trim().max(255).optional().or(z.literal('')),
});

/** Step 1 of a reset: "text a code to this phone number". */
export const forgotPasswordSchema = z.object({
  phoneNumber: phoneRule,
});

/** Step 2 of a reset: "here is the code and my new password". */
export const resetPasswordSchema = z.object({
  phoneNumber: phoneRule,
  code: resetCodeRule,
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(72, 'Password must be at most 72 characters'),
});

/** Step 1 of a CAO reset: "email a code to this address". */
export const adminForgotPasswordSchema = z.object({
  email: emailRule,
});

/** The 6-digit code emailed for a CAO reset; leading zeros are kept. */
const adminResetCodeRule = z
  .string()
  .trim()
  .regex(/^\d{6}$/, 'Enter the 6-digit code from the email');

/** Step 2 of a CAO reset: "is this the code you emailed me?" */
export const adminVerifyResetCodeSchema = z.object({
  email: emailRule,
  code: adminResetCodeRule,
});

/** Step 3 of a CAO reset: "here is the code and my new password". */
export const adminResetPasswordSchema = z.object({
  email: emailRule,
  code: adminResetCodeRule,
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(72, 'Password must be at most 72 characters'),
});

/**
 * A signed-in user changing their own password. The CAO issues the
 * account; the account holder then sets a password only they know.
 * Used by the admin Profile page and the mobile Settings screen
 * through the same POST /api/auth/change-password.
 */
export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Enter your current password'),
  newPassword: z
    .string()
    .min(8, 'New password must be at least 8 characters')
    .max(72, 'New password must be at most 72 characters'),
});

/**
 * A farmer's outbreak report. The counts and breakdown are a
 * snapshot the phone computed from the farmer's own scan history -
 * this endpoint trusts and stores them rather than recomputing them
 * server-side, since there is no server-side scan history yet
 * (Phase 13 - see backend/src/services/scanLog equivalent on mobile).
 */
export const createReportSchema = z.object({
  // Free text, not the fixed BARANGAYS enum: this comes from
  // farmers.address, which a farmer can still self-edit as free text
  // on the mobile Settings screen - constraining it here would reject
  // real report submissions from anyone whose saved address predates
  // (or falls outside) the fixed barangay list.
  barangay: z.string().trim().max(150).optional().or(z.literal('')),
  municipality: z.string().trim().max(100).optional().or(z.literal('')),

  totalScans: z.number().int().nonnegative().max(100000),
  affectedScans: z.number().int().nonnegative().max(100000),
  healthyScans: z.number().int().nonnegative().max(100000),

  diseaseBreakdown: z
    .array(
      z.object({
        classLabel: z.string().trim().min(1).max(50),
        displayName: z.string().trim().min(1).max(150),
        count: z.number().int().nonnegative().max(100000),
      })
    )
    .max(20)
    .optional(),

  /**
   * The farmer's OWN scan photos for this report, one per image
   * they chose to include. class_label/display_name mirror what the
   * phone classified that photo as, so the CAO can group photos by
   * disease and verify them. image_path is a relative "uploads/xxx.jpg"
   * from a prior POST /api/uploads.
   */
  images: z
    .array(
      z.object({
        imagePath: z.string().trim().min(1).max(255),
        classLabel: z.string().trim().max(50).optional().or(z.literal('')),
        displayName: z.string().trim().max(150).optional().or(z.literal('')),
        confidenceScore: z.number().min(0).max(100).optional(),
        riskLevel: z.enum(['none', 'low', 'moderate', 'high']).optional(),
      })
    )
    .max(30)
    .optional(),

  estimatedAreaHectares: z.number().nonnegative().max(99999).optional(),
  remarks: z.string().trim().max(2000).optional().or(z.literal('')),
});

/**
 * An admin moving a report through the field-assessment lifecycle:
 *   pending -> under_review -> verified -> agriculturist_required
 *   -> agriculturist_assigned -> field_assessment_completed -> resolved
 * Any forward (or corrective) jump is allowed; the UI presents the
 * sensible next steps. An optional short message is relayed to the
 * farmer with the status-change notification.
 */
export const reportStatusSchema = z.object({
  status: z.enum([
    'under_review',
    'verified',
    'agriculturist_required',
    'agriculturist_assigned',
    'field_assessment_completed',
    'resolved',
  ]),
  message: z.string().trim().max(500).optional().or(z.literal('')),
  /**
   * The agriculturist being sent to the area, chosen from the CAO's
   * directory. Only meaningful with status agriculturist_assigned (the
   * admin UI sends it for no other status), where it is required. Send a
   * numeric id to assign, `null` to clear it, or omit to leave
   * whatever is already recorded untouched. Moving a report back to a
   * step before assignment clears the assignment whatever is sent here
   * (see utils/reportAssignment.ts).
   */
  agriculturistId: z.number().int().positive().nullable().optional(),
  /**
   * The day of the agriculturist's field visit, 'YYYY-MM-DD' (a calendar
   * day in Manila, no time). Required when an agriculturist is assigned
   * (together with assignedTime). Omit to leave the recorded date alone;
   * `null` clears it.
   */
  assignedDate: z
    .string()
    .trim()
    .refine(isValidIsoDate, 'Pick a valid date (YYYY-MM-DD)')
    .nullable()
    .optional(),
  /**
   * The start time of that visit, 'HH:MM' on the 24-hour clock (Manila
   * wall-clock time). Required whenever an agriculturist is assigned (the
   * service answers 400 ASSIGN_TIME_REQUIRED without it): it is what lets
   * one agriculturist do several visits in a day without overlapping
   * (utils/visitSlots.ts). Omit to leave it alone. Only means something
   * together with a date.
   */
  assignedTime: z
    .string()
    .trim()
    .refine(isValidClockTime, 'Pick a valid time (HH:MM, 24-hour)')
    .nullable()
    .optional(),
  /**
   * Legacy free-text agriculturist name. Superseded by
   * `agriculturistId`; kept so older mobile builds keep working.
   */
  agriculturist: z.string().trim().max(150).optional(),
});

/**
 * Query for GET /api/agriculturists/schedule: the visits between two
 * days (inclusive), both 'YYYY-MM-DD'. Capped so a typo cannot ask for
 * years of rows at once.
 */
export const scheduleQuerySchema = z
  .object({
    from: z.string().trim().refine(isValidIsoDate, 'from must be a date (YYYY-MM-DD)'),
    to: z.string().trim().refine(isValidIsoDate, 'to must be a date (YYYY-MM-DD)'),
  })
  .refine((range) => range.from <= range.to, { message: 'from must not be after to' })
  .refine(
    (range) =>
      (Date.parse(`${range.to}T00:00:00Z`) - Date.parse(`${range.from}T00:00:00Z`)) / 86_400_000 <= 400,
    { message: 'Ask for at most about a year at a time' }
  );

/**
 * One farm plot ("luna"). A farmer can work several across different
 * puroks, each quoted in hectares or square metres. The service
 * normalises area_value to hectares for summing.
 */
export const farmPlotSchema = z.object({
  purok: z.string().trim().max(100).optional().or(z.literal('')),
  areaValue: z.number().positive('Plot area must be greater than zero').max(10_000_000),
  areaUnit: z.enum(['hectare', 'sqm']),
  note: z.string().trim().max(255).optional().or(z.literal('')),
});

/**
 * The CAO creating an account from the admin platform's Users page -
 * a farmer (with a farm profile) or a fellow admin. Nobody self-
 * registers (see auth.routes.ts); the City Agriculture Office issues
 * credentials, choosing the username and password itself.
 *
 * Region/province/city-municipality/barangay come from the Create
 * Account form's cascading picker (backed by /api/address), not free
 * text, so they are plain trimmed strings rather than the closed
 * BARANGAYS enum used for agriculturist service areas - the picker itself is what
 * keeps them consistent, and it covers far more than this app's
 * usual Pagadian-City-only barangay list. Meaningful for both roles;
 * farmSizeHectares/plots/yearsFarming are farmer-only.
 */
export const createAccountSchema = z.object({
  role: z.enum(['farmer', 'admin']).default('farmer'),

  firstName: z
    .string()
    .trim()
    .min(1, 'Enter a first name')
    .max(75, 'First name must be at most 75 characters'),
  middleName: z.string().trim().max(75).optional().or(z.literal('')),
  lastName: z
    .string()
    .trim()
    .min(1, 'Enter a last name')
    .max(75, 'Last name must be at most 75 characters'),

  username: usernameRule,

  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(72, 'Password must be at most 72 characters'),

  phoneNumber: phoneRule,

  gender: z.enum(['male', 'female', 'other']).optional(),
  dateOfBirth: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
    .optional()
    .or(z.literal('')),
  /** Set by uploading through POST /api/uploads first. */
  avatarPath: z.string().trim().max(255).optional().or(z.literal('')),

  // ---- Farmer-only below; ignored when role is 'admin' ----
  region: z.string().trim().max(100).optional().or(z.literal('')),
  province: z.string().trim().max(100).optional().or(z.literal('')),
  municipality: z.string().trim().max(100).optional().or(z.literal('')),
  barangay: z.string().trim().max(150).optional().or(z.literal('')),
  /** Legacy single-number farm size. Superseded by `plots`; still accepted. */
  farmSizeHectares: z.number().positive().max(9999).optional(),
  /** The farmer's plots by purok. When present, drives farm_size_hectares. */
  plots: z.array(farmPlotSchema).max(20).optional(),
  yearsFarming: z.number().int().nonnegative().max(120).optional(),
});

/** The CAO editing a farmer or admin account (activate / deactivate / fix details). */
export const updateFarmerSchema = z.object({
  fullName: z.string().trim().min(2).max(150).optional(),
  phoneNumber: phoneRule.optional(),
  gender: z.enum(['male', 'female', 'other']).optional(),
  dateOfBirth: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
    .optional()
    .or(z.literal('')),
  // Same shape as createAccountSchema's address fields below - free
  // text from the Region/Province/City/Barangay cascade, which spans
  // the whole country, not just the fixed Pagadian-City BARANGAYS
  // enum used by the agriculturist service-area forms.
  region: z.string().trim().max(100).optional().or(z.literal('')),
  province: z.string().trim().max(100).optional().or(z.literal('')),
  municipality: z.string().trim().max(100).optional().or(z.literal('')),
  barangay: z.string().trim().max(150).optional().or(z.literal('')),
  /** Relative path from a prior POST /api/uploads, or '' to remove the photo. */
  avatarPath: z.string().trim().max(255).optional().or(z.literal('')),
  farmSizeHectares: z.number().positive().max(9999).optional(),
  /** Replaces the farmer's whole set of plots when present. */
  plots: z.array(farmPlotSchema).max(20).optional(),
  yearsFarming: z.number().int().nonnegative().max(120).optional(),
  isActive: z.boolean().optional(),
  /** Set a new password for the farmer; returned once to the CAO. */
  password: z.string().min(8).max(72).optional(),
});

/**
 * The CAO adding an agriculturist to its directory. Not a login
 * account - just a reference record. Only the name is required; the
 * phone rule is deliberately loose here (an office landline is fine),
 * unlike a farmer's mobile number.
 */
export const createAgriculturistSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, 'Full name must be at least 2 characters')
    .max(150, 'Full name must be at most 150 characters'),
  phoneNumber: z.string().trim().max(20).optional().or(z.literal('')),
  email: z
    .string()
    .trim()
    .max(150)
    .email('Enter a valid email address')
    .optional()
    .or(z.literal('')),
  /** Every barangay this agriculturist handles. */
  barangays: serviceAreaRule.optional(),
  municipality: z.string().trim().max(100).optional().or(z.literal('')),
  /** Relative path from a prior POST /api/uploads. */
  avatarPath: z.string().trim().max(255).optional().or(z.literal('')),
});

/** The CAO editing an agriculturist (fix details / activate / deactivate). */
export const updateAgriculturistSchema = z.object({
  fullName: z.string().trim().min(2).max(150).optional(),
  phoneNumber: z.string().trim().max(20).optional().or(z.literal('')),
  email: z
    .string()
    .trim()
    .max(150)
    .email('Enter a valid email address')
    .optional()
    .or(z.literal('')),
  /** Replaces the agriculturist's whole set of barangays when present. */
  barangays: serviceAreaRule.optional(),
  municipality: z.string().trim().max(100).optional().or(z.literal('')),
  /** Relative path from a prior POST /api/uploads, or '' to remove the photo. */
  avatarPath: z.string().trim().max(255).optional().or(z.literal('')),
  isActive: z.boolean().optional(),
});

/**
 * The CAO editing a disease's reference content from the admin
 * Diseases page. The four classes are fixed (they mirror the model's
 * output), so there is no create/delete - only edits to the text and
 * the default risk level, which the schema deliberately stores as
 * data so the CAO can change it without code.
 */
export const updateDiseaseSchema = z.object({
  displayName: z.string().trim().min(2).max(100).optional(),
  scientificName: z.string().trim().max(150).optional().or(z.literal('')),
  description: z.string().trim().max(4000).optional().or(z.literal('')),
  symptoms: z.string().trim().max(4000).optional().or(z.literal('')),
  defaultRiskLevel: z.enum(['none', 'low', 'moderate', 'high']).optional(),
});

/** How severe an infection each treatment is meant for - see database/update_disease_content.sql. */
const controlLevelSchema = z.enum(['prevention', 'cultural', 'monitoring', 'chemical', 'planning']);

/**
 * Free-text Cebuano twin of an English field. Optional everywhere: ''
 * (or null) means "no Cebuano text", which the database stores as NULL
 * and the mobile app answers with the English text. It is only ever
 * what the admin typed - nothing here translates anything.
 */
const cebuanoText = (max: number) =>
  z.string().trim().max(max).nullable().optional();

/** ApiError.code sent when a treatment names a pesticide brand. */
export const BRAND_NAME_NOT_ALLOWED = 'BRAND_NAME_NOT_ALLOWED';

/** Every free-text field of a recommendation, with how it is named in an error. */
const RECOMMENDATION_TEXT_FIELDS = [
  ['title', 'the title'],
  ['recommendationText', 'the recommendation text'],
  ['applicationMethod', 'the application method'],
  ['preventiveMeasures', 'the preventive measures'],
  ['titleCeb', 'the Cebuano title'],
  ['recommendationTextCeb', 'the Cebuano recommendation text'],
  ['applicationMethodCeb', 'the Cebuano application method'],
  ['preventiveMeasuresCeb', 'the Cebuano preventive measures'],
] as const;

/**
 * Content rule: treatments name ACTIVE INGREDIENTS only, never pesticide
 * brand names - in English and in Cebuano alike. Reports the first brand
 * found, naming the field, so the admin knows what to fix.
 */
function rejectBrandNames(
  data: Partial<Record<(typeof RECOMMENDATION_TEXT_FIELDS)[number][0], string | null>>,
  ctx: { addIssue: (issue: { code: 'custom'; message: string; params: { code: string } }) => void }
): void {
  for (const [field, label] of RECOMMENDATION_TEXT_FIELDS) {
    const brand = findBrandName(data[field]);
    if (brand) {
      ctx.addIssue({
        code: 'custom',
        message: `"${brand}" is a brand name, found in ${label}. Name the active ingredient only - never a brand or trade name.`,
        params: { code: BRAND_NAME_NOT_ALLOWED },
      });
      return;
    }
  }
}

/**
 * The CAO adding a treatment recommendation for a disease. The English
 * title and text are required (the English app and the table need them);
 * every Cebuano field is optional.
 */
export const createRecommendationSchema = z
  .object({
    diseaseId: z.number().int().positive(),
    title: z.string().trim().min(2, 'Title must be at least 2 characters').max(150),
    recommendationText: z
      .string()
      .trim()
      .min(2, 'Recommendation text is required')
      .max(4000),
    applicationMethod: z.string().trim().max(4000).optional().or(z.literal('')),
    preventiveMeasures: z.string().trim().max(4000).optional().or(z.literal('')),
    titleCeb: cebuanoText(150),
    recommendationTextCeb: cebuanoText(4000),
    applicationMethodCeb: cebuanoText(4000),
    preventiveMeasuresCeb: cebuanoText(4000),
    controlLevel: controlLevelSchema.nullable().optional(),
    isActive: z.boolean().optional(),
  })
  .superRefine(rejectBrandNames);

/**
 * The CAO editing an existing recommendation. A field that is left out
 * is not touched, and English and Cebuano are saved independently (see
 * utils/recommendationUpdate.ts).
 */
export const updateRecommendationSchema = z
  .object({
    title: z.string().trim().min(2).max(150).optional(),
    recommendationText: z.string().trim().min(2).max(4000).optional(),
    applicationMethod: z.string().trim().max(4000).optional().or(z.literal('')),
    preventiveMeasures: z.string().trim().max(4000).optional().or(z.literal('')),
    titleCeb: cebuanoText(150),
    recommendationTextCeb: cebuanoText(4000),
    applicationMethodCeb: cebuanoText(4000),
    preventiveMeasuresCeb: cebuanoText(4000),
    controlLevel: controlLevelSchema.nullable().optional(),
    isActive: z.boolean().optional(),
  })
  .superRefine(rejectBrandNames);

/**
 * When a leaf was actually scanned. A scan queued offline reaches the
 * server later, so a past time is fine - but not in the future (5 min
 * of slack for a phone clock that runs a little fast) and not older
 * than 30 days, so a wrong or tampered clock cannot back-date records.
 */
/** ApiError.code sent when `detectedAt` is outside the allowed window. */
export const SCAN_TIME_OUT_OF_RANGE = 'SCAN_TIME_OUT_OF_RANGE';
const MAX_SCAN_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const CLOCK_SKEW_MS = 5 * 60 * 1000;

const scanTimeSchema = z
  .string()
  .datetime()
  .refine(
    (value) => {
      const time = Date.parse(value);
      const now = Date.now();
      return time <= now + CLOCK_SKEW_MS && time >= now - MAX_SCAN_AGE_MS;
    },
    {
      message: 'Scan time must be within the last 30 days and not in the future',
      // Lets the phone tell "too old, drop it" apart from any other 400.
      params: { code: SCAN_TIME_OUT_OF_RANGE },
    }
  );

/**
 * A leaf scan the server classifies itself (Phase 13). The phone has
 * already uploaded the photo via POST /api/uploads and sends back the
 * relative path it got. Only a bare filename directly inside uploads/
 * is accepted - no "..", no subfolders, no leading slash - so the path
 * can never point at anything outside the uploads folder. (The
 * controller also re-checks the resolved path on disk.)
 */
export const scanDetectionSchema = z.object({
  imagePath: z
    .string()
    .trim()
    .max(255)
    .regex(/^uploads\/[A-Za-z0-9._-]+$/, 'Invalid image path')
    .refine((value) => !value.includes('..'), 'Invalid image path'),
  /** When the leaf was actually scanned. Defaults to now. */
  detectedAt: scanTimeSchema.optional(),
});

/**
 * A CAO agronomist reviewing a leaf scan. This never edits the
 * model's output - it records a parallel verdict: leave it
 * 'unreviewed', mark it 'confirmed', or mark it 'corrected' and name
 * the class it really is.
 */
export const reviewDetectionSchema = z.object({
  status: z.enum(['unreviewed', 'confirmed', 'corrected']),
  /** class_label of the true disease; required in spirit when status is 'corrected'. */
  correctedClass: z.string().trim().max(50).optional().or(z.literal('')),
  note: z.string().trim().max(2000).optional().or(z.literal('')),
});

export type FarmPlotInput = z.infer<typeof farmPlotSchema>;
export type CreateAccountInput = z.infer<typeof createAccountSchema>;
export type UpdateFarmerInput = z.infer<typeof updateFarmerSchema>;
export type CreateAgriculturistInput = z.infer<typeof createAgriculturistSchema>;
export type UpdateAgriculturistInput = z.infer<typeof updateAgriculturistSchema>;
export type UpdateDiseaseInput = z.infer<typeof updateDiseaseSchema>;
export type CreateRecommendationInput = z.infer<typeof createRecommendationSchema>;
export type UpdateRecommendationInput = z.infer<typeof updateRecommendationSchema>;
export type ScanDetectionInput = z.infer<typeof scanDetectionSchema>;
export type ReviewDetectionInput = z.infer<typeof reviewDetectionSchema>;

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
export type AdminForgotPasswordInput = z.infer<typeof adminForgotPasswordSchema>;
export type AdminVerifyResetCodeInput = z.infer<typeof adminVerifyResetCodeSchema>;
export type AdminResetPasswordInput = z.infer<typeof adminResetPasswordSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
export type CreateReportInput = z.infer<typeof createReportSchema>;
export type ReportStatusInput = z.infer<typeof reportStatusSchema>;
export type ScheduleQueryInput = z.infer<typeof scheduleQuerySchema>;
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;

export function validate<T>(schema: z.ZodType<T>, data: unknown): T {
  const result = schema.safeParse(data);

  if (!result.success) {
    const firstIssue = result.error.issues[0];
    const field = firstIssue.path.join('.');
    const message = field ? `${field}: ${firstIssue.message}` : firstIssue.message;

    // A refinement can attach its own stable code (see scanTimeSchema).
    const params = (firstIssue as { params?: { code?: unknown } }).params;
    const code = typeof params?.code === 'string' ? params.code : undefined;

    throw ApiError.badRequest(message, code);
  }

  return result.data;
}