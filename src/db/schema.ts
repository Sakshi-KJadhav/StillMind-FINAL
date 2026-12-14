import { relations } from 'drizzle-orm';
import {
  boolean,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  vector,
} from 'drizzle-orm/pg-core';
import type { SharedReflectionSnapshot } from '../shared/therapists.ts';

export interface TranscriptEntry {
  role: 'user' | 'assistant';
  text: string;
  timestamp: string;
}

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name'),
  passwordHash: text('password_hash'),
  emailVerified: boolean('email_verified').default(false).notNull(),
  reflectionShareConsent: boolean('reflection_share_consent').default(false).notNull(),
  reflectionShareConsentAt: timestamp('reflection_share_consent_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const otpVerifications = pgTable('otp_verifications', {
  id: serial('id').primaryKey(),
  email: text('email').notNull(),
  purpose: text('purpose').notNull(),
  codeHash: text('code_hash').notNull(),
  attempts: integer('attempts').default(0).notNull(),
  expiresAt: timestamp('expires_at').notNull(),
  consumedAt: timestamp('consumed_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const userSessions = pgTable('user_sessions', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  tokenHash: text('token_hash').notNull().unique(),
  expiresAt: timestamp('expires_at').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const therapySessions = pgTable('therapy_sessions', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  startedAt: timestamp('started_at').defaultNow().notNull(),
  endedAt: timestamp('ended_at'),
  durationSeconds: integer('duration_seconds').default(0).notNull(),
  moodScore: integer('mood_score'),
  moodLabel: text('mood_label'),
  summary: text('summary'),
  takeaways: jsonb('takeaways').$type<string[]>().default([]).notNull(),
  transcript: jsonb('transcript').$type<TranscriptEntry[]>().default([]).notNull(),
  crisisFlagged: boolean('crisis_flagged').default(false).notNull(),
  embedding: vector('embedding', { dimensions: 768 }),
});

export const chatThreads = pgTable('chat_threads', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  lastMessagePreview: text('last_message_preview'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const conversationMessages = pgTable('conversation_messages', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  threadId: integer('thread_id').references(() => chatThreads.id, {
    onDelete: 'cascade',
  }),
  role: text('role').notNull(),
  text: text('text').notNull(),
  channel: text('channel').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const therapists = pgTable('therapists', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  fullName: text('full_name').notNull(),
  email: text('email').notNull(),
  accessTokenHash: text('access_token_hash').notNull(),
  practiceType: text('practice_type').notNull(),
  qualification: text('qualification').notNull(),
  licenseBody: text('license_body').notNull(),
  licenseNumber: text('license_number').notNull(),
  yearsExperience: integer('years_experience').default(1).notNull(),
  supervisedHours: integer('supervised_hours').default(0).notNull(),
  specializations: jsonb('specializations').$type<string[]>().default([]).notNull(),
  therapyApproaches: jsonb('therapy_approaches').$type<string[]>().default([]).notNull(),
  languages: jsonb('languages').$type<string[]>().default([]).notNull(),
  region: text('region').notNull(),
  bio: text('bio').notNull(),
  upiId: text('upi_id'),
  sessionFeeInr: integer('session_fee_inr').default(0).notNull(),
  offersDiscoveryCall: boolean('offers_discovery_call').default(true).notNull(),
  credentialStatus: text('credential_status').notNull(),
  verificationNotes: text('verification_notes'),
  termsAccepted: boolean('terms_accepted').default(false).notNull(),
  termsAcceptedAt: timestamp('terms_accepted_at'),
  isAvailableNow: boolean('is_available_now').default(true).notNull(),
  supportsVideo: boolean('supports_video').default(true).notNull(),
  supportsVoice: boolean('supports_voice').default(true).notNull(),
  sessionsCompleted: integer('sessions_completed').default(0).notNull(),
  lastSeenAt: timestamp('last_seen_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const therapistConnections = pgTable('therapist_connections', {
  id: serial('id').primaryKey(),
  roomCode: text('room_code').notNull().unique(),
  therapistId: integer('therapist_id')
    .references(() => therapists.id, { onDelete: 'cascade' })
    .notNull(),
  clientUserId: integer('client_user_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  clientAlias: text('client_alias').notNull(),
  callMode: text('call_mode').notNull(),
  status: text('status').default('waiting').notNull(),
  clientReflectionConsent: boolean('client_reflection_consent')
    .default(false)
    .notNull(),
  sharedMemorySnapshot: jsonb('shared_memory_snapshot')
    .$type<SharedReflectionSnapshot | null>()
    .default(null),
  startedAt: timestamp('started_at').defaultNow().notNull(),
  expiresAt: timestamp('expires_at'),
  endedAt: timestamp('ended_at'),
  durationSeconds: integer('duration_seconds').default(0).notNull(),
});

export const therapistReviews = pgTable('therapist_reviews', {
  id: serial('id').primaryKey(),
  therapistId: integer('therapist_id')
    .references(() => therapists.id, { onDelete: 'cascade' })
    .notNull(),
  clientUserId: integer('client_user_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  roomCode: text('room_code'),
  reviewerAlias: text('reviewer_alias').notNull(),
  rating: integer('rating').notNull(),
  tags: jsonb('tags').$type<string[]>().default([]).notNull(),
  comment: text('comment'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const therapistPayments = pgTable('therapist_payments', {
  id: serial('id').primaryKey(),
  receiptCode: text('receipt_code').notNull().unique(),
  therapistId: integer('therapist_id')
    .references(() => therapists.id, { onDelete: 'cascade' })
    .notNull(),
  connectionId: integer('connection_id').references(() => therapistConnections.id, {
    onDelete: 'set null',
  }),
  roomCode: text('room_code'),
  clientUserId: integer('client_user_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  clientAlias: text('client_alias').notNull(),
  callMode: text('call_mode').notNull(),
  sessionType: text('session_type').notNull(),
  paymentMethod: text('payment_method').notNull(),
  grossAmountInr: integer('gross_amount_inr').default(0).notNull(),
  platformFeeInr: integer('platform_fee_inr').default(0).notNull(),
  therapistNetInr: integer('therapist_net_inr').default(0).notNull(),
  status: text('status').default('authorized').notNull(),
  payoutStatus: text('payout_status').default('pending_settlement').notNull(),
  isTestSandbox: boolean('is_test_sandbox').default(true).notNull(),
  paymentReference: text('payment_reference'),
  platformUpiSnapshot: text('platform_upi_snapshot'),
  notes: text('notes'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  settledAt: timestamp('settled_at'),
});

export const platformPaymentSettings = pgTable('platform_payment_settings', {
  id: serial('id').primaryKey(),
  singletonKey: text('singleton_key').default('default').notNull().unique(),
  upiId: text('upi_id').default('stillmind.platform@upi').notNull(),
  accountHolderName: text('account_holder_name')
    .default('StillMind Care Services')
    .notNull(),
  businessName: text('business_name').default('StillMind').notNull(),
  bankAccountHint: text('bank_account_hint').default('').notNull(),
  notes: text('notes')
    .default(
      '15% platform & escrow share for StillMind video, AI reflection memory & operations.'
    )
    .notNull(),
  updatedByEmail: text('updated_by_email'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const clientAiCarePlans = pgTable('client_ai_care_plans', {
  id: serial('id').primaryKey(),
  therapistId: integer('therapist_id')
    .references(() => therapists.id, { onDelete: 'cascade' })
    .notNull(),
  clientUserId: integer('client_user_id').references(() => users.id, {
    onDelete: 'cascade',
  }),
  clientAlias: text('client_alias').notNull(),
  lastRoomCode: text('last_room_code'),
  communicationTone: text('communication_tone').default('warm_validating').notNull(),
  keyThemesAndSolutions: text('key_themes_and_solutions').default('').notNull(),
  copingExercises: jsonb('coping_exercises').$type<string[]>().default([]).notNull(),
  topicsToAvoid: text('topics_to_avoid').default('').notNull(),
  sessionGuidanceSummary: text('session_guidance_summary').default('').notNull(),
  isActive: boolean('is_active').default(true).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const clientTherapistRelationships = pgTable(
  'client_therapist_relationships',
  {
    id: serial('id').primaryKey(),
    clientUserId: integer('client_user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    therapistId: integer('therapist_id')
      .references(() => therapists.id, { onDelete: 'cascade' })
      .notNull(),
    status: text('status').default('active').notNull(),
    chemistryCallCompleted: boolean('chemistry_call_completed')
      .default(false)
      .notNull(),
    chemistryCallRoomCode: text('chemistry_call_room_code'),
    highLevelGoals: text('high_level_goals').default('').notNull(),
    recurringDay: text('recurring_day'),
    recurringTime: text('recurring_time'),
    recurringCadence: text('recurring_cadence').default('weekly').notNull(),
    preferredChannel: text('preferred_channel').default('video').notNull(),
    whatsappOrPhoneNote: text('whatsapp_or_phone_note').default('').notNull(),
    sessionsCompletedTogether: integer('sessions_completed_together')
      .default(0)
      .notNull(),
    lastSessionAt: timestamp('last_session_at'),
    switchedReason: text('switched_reason'),
    switchedAt: timestamp('switched_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  }
);

export const therapistClinicalNotes = pgTable('therapist_clinical_notes', {
  id: serial('id').primaryKey(),
  therapistId: integer('therapist_id')
    .references(() => therapists.id, { onDelete: 'cascade' })
    .notNull(),
  clientUserId: integer('client_user_id').references(() => users.id, {
    onDelete: 'cascade',
  }),
  clientAlias: text('client_alias').notNull(),
  lastRoomCode: text('last_room_code'),
  presentingHistory: text('presenting_history').default('').notNull(),
  triggersAndPatterns: text('triggers_and_patterns').default('').notNull(),
  progressNotes: text('progress_notes').default('').notNull(),
  nextSessionFocus: text('next_session_focus').default('').notNull(),
  safetyFlag: boolean('safety_flag').default(false).notNull(),
  safetyFlagNote: text('safety_flag_note').default('').notNull(),
  confidentialityAttested: boolean('confidentiality_attested')
    .default(true)
    .notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const usersRelations = relations(users, ({ many }) => ({
  sessions: many(therapySessions),
  authSessions: many(userSessions),
  chatThreads: many(chatThreads),
  messages: many(conversationMessages),
  therapistProfiles: many(therapists),
  aiCarePlans: many(clientAiCarePlans),
  therapistRelationships: many(clientTherapistRelationships),
}));

export const userSessionsRelations = relations(userSessions, ({ one }) => ({
  user: one(users, {
    fields: [userSessions.userId],
    references: [users.id],
  }),
}));

export const therapySessionsRelations = relations(therapySessions, ({ one }) => ({
  user: one(users, {
    fields: [therapySessions.userId],
    references: [users.id],
  }),
}));

export const chatThreadsRelations = relations(chatThreads, ({ one, many }) => ({
  user: one(users, {
    fields: [chatThreads.userId],
    references: [users.id],
  }),
  messages: many(conversationMessages),
}));

export const conversationMessagesRelations = relations(
  conversationMessages,
  ({ one }) => ({
    user: one(users, {
      fields: [conversationMessages.userId],
      references: [users.id],
    }),
    thread: one(chatThreads, {
      fields: [conversationMessages.threadId],
      references: [chatThreads.id],
    }),
  })
);

export const therapistsRelations = relations(therapists, ({ one, many }) => ({
  user: one(users, {
    fields: [therapists.userId],
    references: [users.id],
  }),
  connections: many(therapistConnections),
  reviews: many(therapistReviews),
  payments: many(therapistPayments),
  carePlans: many(clientAiCarePlans),
  clientRelationships: many(clientTherapistRelationships),
  clinicalNotes: many(therapistClinicalNotes),
}));

export const therapistConnectionsRelations = relations(
  therapistConnections,
  ({ one }) => ({
    therapist: one(therapists, {
      fields: [therapistConnections.therapistId],
      references: [therapists.id],
    }),
    clientUser: one(users, {
      fields: [therapistConnections.clientUserId],
      references: [users.id],
    }),
  })
);

export const therapistReviewsRelations = relations(
  therapistReviews,
  ({ one }) => ({
    therapist: one(therapists, {
      fields: [therapistReviews.therapistId],
      references: [therapists.id],
    }),
    clientUser: one(users, {
      fields: [therapistReviews.clientUserId],
      references: [users.id],
    }),
  })
);

export const therapistPaymentsRelations = relations(
  therapistPayments,
  ({ one }) => ({
    therapist: one(therapists, {
      fields: [therapistPayments.therapistId],
      references: [therapists.id],
    }),
    connection: one(therapistConnections, {
      fields: [therapistPayments.connectionId],
      references: [therapistConnections.id],
    }),
    clientUser: one(users, {
      fields: [therapistPayments.clientUserId],
      references: [users.id],
    }),
  })
);

export const clientAiCarePlansRelations = relations(
  clientAiCarePlans,
  ({ one }) => ({
    therapist: one(therapists, {
      fields: [clientAiCarePlans.therapistId],
      references: [therapists.id],
    }),
    clientUser: one(users, {
      fields: [clientAiCarePlans.clientUserId],
      references: [users.id],
    }),
  })
);

export const clientTherapistRelationshipsRelations = relations(
  clientTherapistRelationships,
  ({ one }) => ({
    clientUser: one(users, {
      fields: [clientTherapistRelationships.clientUserId],
      references: [users.id],
    }),
    therapist: one(therapists, {
      fields: [clientTherapistRelationships.therapistId],
      references: [therapists.id],
    }),
  })
);

export const therapistClinicalNotesRelations = relations(
  therapistClinicalNotes,
  ({ one }) => ({
    therapist: one(therapists, {
      fields: [therapistClinicalNotes.therapistId],
      references: [therapists.id],
    }),
    clientUser: one(users, {
      fields: [therapistClinicalNotes.clientUserId],
      references: [users.id],
    }),
  })
);


