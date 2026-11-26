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

export const conversationMessages = pgTable('conversation_messages', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  role: text('role').notNull(),
  text: text('text').notNull(),
  channel: text('channel').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const usersRelations = relations(users, ({ many }) => ({
  sessions: many(therapySessions),
  messages: many(conversationMessages),
}));

export const therapySessionsRelations = relations(therapySessions, ({ one }) => ({
  user: one(users, {
    fields: [therapySessions.userId],
    references: [users.id],
  }),
}));

export const conversationMessagesRelations = relations(
  conversationMessages,
  ({ one }) => ({
    user: one(users, {
      fields: [conversationMessages.userId],
      references: [users.id],
    }),
  })
);
