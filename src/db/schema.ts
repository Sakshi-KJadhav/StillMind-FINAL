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
  languages: jsonb('languages').$type<string[]>().default([]).notNull(),
  region: text('region').notNull(),
  bio: text('bio').notNull(),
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

export const usersRelations = relations(users, ({ many }) => ({
  sessions: many(therapySessions),
  authSessions: many(userSessions),
  chatThreads: many(chatThreads),
  messages: many(conversationMessages),
  therapistProfiles: many(therapists),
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
