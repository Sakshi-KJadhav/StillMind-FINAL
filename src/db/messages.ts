import { desc, eq } from 'drizzle-orm';
import { db } from './index.ts';
import { conversationMessages } from './schema.ts';
import type { ConversationChannel, ConversationMessage } from '../shared/conversation.ts';

export async function getUserConversationMessages(
  userId: number,
  limitCount = 60
): Promise<ConversationMessage[]> {
  try {
    const rows = await db
      .select({
        id: conversationMessages.id,
        role: conversationMessages.role,
        text: conversationMessages.text,
        channel: conversationMessages.channel,
        createdAt: conversationMessages.createdAt,
      })
      .from(conversationMessages)
      .where(eq(conversationMessages.userId, userId))
      .orderBy(desc(conversationMessages.createdAt), desc(conversationMessages.id))
      .limit(limitCount);

    return rows.reverse().map((row) => ({
      id: `db-${row.id}`,
      role: row.role === 'user' ? 'user' : 'assistant',
      text: row.text,
      channel: row.channel === 'call' ? 'call' : 'chat',
      timestamp: row.createdAt.toISOString(),
    }));
  } catch (error) {
    console.error('Database query failed in getUserConversationMessages:', error);
    throw new Error('Failed to load conversation history.', { cause: error });
  }
}

export async function appendConversationMessages(
  userId: number,
  entries: Array<{
    role: 'user' | 'assistant';
    text: string;
    channel: ConversationChannel;
    createdAt?: Date;
  }>
): Promise<ConversationMessage[]> {
  const valid = entries
    .map((e) => ({
      userId,
      role: e.role,
      text: e.text.trim().slice(0, 2000),
      channel: e.channel,
      createdAt: e.createdAt ?? new Date(),
    }))
    .filter((e) => e.text.length > 0);

  if (valid.length === 0) return [];

  try {
    const inserted = await db
      .insert(conversationMessages)
      .values(valid)
      .returning({
        id: conversationMessages.id,
        role: conversationMessages.role,
        text: conversationMessages.text,
        channel: conversationMessages.channel,
        createdAt: conversationMessages.createdAt,
      });

    return inserted
      .sort((a, b) => a.id - b.id)
      .map((row) => ({
        id: `db-${row.id}`,
        role: row.role === 'user' ? 'user' : 'assistant',
        text: row.text,
        channel: row.channel === 'call' ? 'call' : 'chat',
        timestamp: row.createdAt.toISOString(),
      }));
  } catch (error) {
    console.error('Database query failed in appendConversationMessages:', error);
    throw new Error('Failed to save conversation messages.', { cause: error });
  }
}

export async function deleteAllUserMessages(userId: number) {
  try {
    await db
      .delete(conversationMessages)
      .where(eq(conversationMessages.userId, userId));
  } catch (error) {
    console.error('Database query failed in deleteAllUserMessages:', error);
    throw new Error('Failed to clear conversation history.', { cause: error });
  }
}
