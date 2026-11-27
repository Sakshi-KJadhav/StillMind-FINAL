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

export const usersRelations = relations(users, ({ many }) => ({
  sessions: many(therapySessions),
  chatThreads: many(chatThreads),
  messages: many(conversationMessages),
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
