import { and, asc, desc, eq, isNull, sql } from 'drizzle-orm';
import { db } from './index.ts';
import { chatThreads, conversationMessages } from './schema.ts';
import {
  deriveChatTitle,
  type ChatThreadSummary,
  type ConversationChannel,
  type ConversationMessage,
} from '../shared/conversation.ts';

export function parseDbThreadId(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isInteger(raw) && raw > 0) {
    return raw;
  }
  if (typeof raw === 'string') {
    const cleaned = raw.trim().startsWith('db-') ? raw.trim().slice(3) : raw.trim();
    const num = Number(cleaned);
    if (Number.isInteger(num) && num > 0) {
      return num;
    }
  }
  return null;
}

export function formatDbThreadId(id: number): string {
  return `db-${id}`;
}

async function adoptLegacyOrphanedMessages(userId: number): Promise<void> {
  const orphans = await db
    .select({
      id: conversationMessages.id,
      role: conversationMessages.role,
      text: conversationMessages.text,
      createdAt: conversationMessages.createdAt,
    })
    .from(conversationMessages)
    .where(
      and(
        eq(conversationMessages.userId, userId),
        isNull(conversationMessages.threadId)
      )
    )
    .orderBy(asc(conversationMessages.createdAt), asc(conversationMessages.id));

  if (orphans.length === 0) return;

  const firstUserMsg = orphans.find((m) => m.role === 'user');
  const lastMsg = orphans[orphans.length - 1];
  const title = firstUserMsg
    ? deriveChatTitle(firstUserMsg.text, 'Previous Conversation')
    : 'Previous Conversation';
  const preview = lastMsg ? lastMsg.text.replace(/\s+/g, ' ').trim().slice(0, 140) : null;

  const [createdThread] = await db
    .insert(chatThreads)
    .values({
      userId,
      title,
      lastMessagePreview: preview,
      createdAt: orphans[0].createdAt,
      updatedAt: lastMsg.createdAt,
    })
    .returning({ id: chatThreads.id });

  if (!createdThread) return;

  await db
    .update(conversationMessages)
    .set({ threadId: createdThread.id })
    .where(
      and(
        eq(conversationMessages.userId, userId),
        isNull(conversationMessages.threadId)
      )
    );
}

export async function listUserChatThreads(
  userId: number
): Promise<ChatThreadSummary[]> {
  try {
    await adoptLegacyOrphanedMessages(userId);

    const rows = await db
      .select({
        id: chatThreads.id,
        title: chatThreads.title,
        lastMessagePreview: chatThreads.lastMessagePreview,
        createdAt: chatThreads.createdAt,
        updatedAt: chatThreads.updatedAt,
        messageCount: sql<number>`count(${conversationMessages.id})::int`,
      })
      .from(chatThreads)
      .leftJoin(
        conversationMessages,
        and(
          eq(conversationMessages.threadId, chatThreads.id),
          eq(conversationMessages.userId, userId)
        )
      )
      .where(eq(chatThreads.userId, userId))
      .groupBy(chatThreads.id)
      .orderBy(desc(chatThreads.updatedAt), desc(chatThreads.id));

    return rows.map((row) => ({
      id: formatDbThreadId(row.id),
      title: row.title,
      lastMessagePreview: row.lastMessagePreview ?? null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      messageCount: Number(row.messageCount) || 0,
    }));
  } catch (error) {
    console.error('Database query failed in listUserChatThreads:', error);
    throw new Error('Failed to load chat history.', { cause: error });
  }
}

export async function getUserChatThreadSummary(
  userId: number,
  threadNumericId: number
): Promise<ChatThreadSummary | null> {
  try {
    const [row] = await db
      .select({
        id: chatThreads.id,
        title: chatThreads.title,
        lastMessagePreview: chatThreads.lastMessagePreview,
        createdAt: chatThreads.createdAt,
        updatedAt: chatThreads.updatedAt,
        messageCount: sql<number>`count(${conversationMessages.id})::int`,
      })
      .from(chatThreads)
      .leftJoin(
        conversationMessages,
        and(
          eq(conversationMessages.threadId, chatThreads.id),
          eq(conversationMessages.userId, userId)
        )
      )
      .where(and(eq(chatThreads.id, threadNumericId), eq(chatThreads.userId, userId)))
      .groupBy(chatThreads.id);

    if (!row) return null;
    return {
      id: formatDbThreadId(row.id),
      title: row.title,
      lastMessagePreview: row.lastMessagePreview ?? null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      messageCount: Number(row.messageCount) || 0,
    };
  } catch (error) {
    console.error('Database query failed in getUserChatThreadSummary:', error);
    throw new Error('Failed to load chat thread.', { cause: error });
  }
}

export async function getThreadMessagesForUser(
  userId: number,
  threadNumericId: number,
  limitCount = 80
): Promise<ConversationMessage[] | null> {
  try {
    const [ownedThread] = await db
      .select({ id: chatThreads.id })
      .from(chatThreads)
      .where(and(eq(chatThreads.id, threadNumericId), eq(chatThreads.userId, userId)))
      .limit(1);

    if (!ownedThread) return null;

    const rows = await db
      .select({
        id: conversationMessages.id,
        role: conversationMessages.role,
        text: conversationMessages.text,
        channel: conversationMessages.channel,
        createdAt: conversationMessages.createdAt,
      })
      .from(conversationMessages)
      .where(
        and(
          eq(conversationMessages.userId, userId),
          eq(conversationMessages.threadId, threadNumericId)
        )
      )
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
    console.error('Database query failed in getThreadMessagesForUser:', error);
    throw new Error('Failed to load thread messages.', { cause: error });
  }
}

export async function getUserConversationMessages(
  userId: number,
  limitCount = 60,
  threadNumericId?: number | null
): Promise<{ threadId: string | null; messages: ConversationMessage[] }> {
  try {
    await adoptLegacyOrphanedMessages(userId);

    let targetThreadId = threadNumericId ?? null;
    if (!targetThreadId) {
      const [latestThread] = await db
        .select({ id: chatThreads.id })
        .from(chatThreads)
        .where(eq(chatThreads.userId, userId))
        .orderBy(desc(chatThreads.updatedAt), desc(chatThreads.id))
        .limit(1);
      if (!latestThread) {
        return { threadId: null, messages: [] };
      }
      targetThreadId = latestThread.id;
    }

    const messages = await getThreadMessagesForUser(
      userId,
      targetThreadId,
      limitCount
    );
    return {
      threadId: messages ? formatDbThreadId(targetThreadId) : null,
      messages: messages ?? [],
    };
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
  }>,
  options?: {
    threadNumericId?: number | null;
    fallbackTitle?: string;
  }
): Promise<{ thread: ChatThreadSummary | null; messages: ConversationMessage[] }> {
  const valid = entries
    .map((e) => ({
      role: e.role,
      text: e.text.trim().slice(0, 2000),
      channel: e.channel,
      createdAt: e.createdAt ?? new Date(),
    }))
    .filter((e) => e.text.length > 0);

  if (valid.length === 0) {
    return { thread: null, messages: [] };
  }

  try {
    let targetThreadId: number | null = null;
    let existingTitle: string | null = null;

    if (options?.threadNumericId) {
      const [owned] = await db
        .select({ id: chatThreads.id, title: chatThreads.title })
        .from(chatThreads)
        .where(
          and(
            eq(chatThreads.id, options.threadNumericId),
            eq(chatThreads.userId, userId)
          )
        )
        .limit(1);
      if (owned) {
        targetThreadId = owned.id;
        existingTitle = owned.title;
      }
    }

    const firstUserEntry = valid.find((e) => e.role === 'user');
    const lastEntry = valid[valid.length - 1];
    const preview = lastEntry.text.replace(/\s+/g, ' ').trim().slice(0, 140);

    if (!targetThreadId) {
      const title = firstUserEntry
        ? deriveChatTitle(firstUserEntry.text, options?.fallbackTitle ?? 'New Conversation')
        : deriveChatTitle(valid[0].text, options?.fallbackTitle ?? 'Voice Call');

      const [created] = await db
        .insert(chatThreads)
        .values({
          userId,
          title,
          lastMessagePreview: preview,
          createdAt: valid[0].createdAt,
          updatedAt: lastEntry.createdAt,
        })
        .returning({ id: chatThreads.id });

      targetThreadId = created.id;
    } else {
      const nextTitle =
        existingTitle === 'New Conversation' && firstUserEntry
          ? deriveChatTitle(firstUserEntry.text, existingTitle)
          : existingTitle ?? 'Conversation';

      await db
        .update(chatThreads)
        .set({
          title: nextTitle,
          lastMessagePreview: preview,
          updatedAt: lastEntry.createdAt,
        })
        .where(and(eq(chatThreads.id, targetThreadId), eq(chatThreads.userId, userId)));
    }

    const inserted = await db
      .insert(conversationMessages)
      .values(
        valid.map((item) => ({
          userId,
          threadId: targetThreadId,
          role: item.role,
          text: item.text,
          channel: item.channel,
          createdAt: item.createdAt,
        }))
      )
      .returning({
        id: conversationMessages.id,
        role: conversationMessages.role,
        text: conversationMessages.text,
        channel: conversationMessages.channel,
        createdAt: conversationMessages.createdAt,
      });

    const thread = await getUserChatThreadSummary(userId, targetThreadId);

    return {
      thread,
      messages: inserted
        .sort((a, b) => a.id - b.id)
        .map((row) => ({
          id: `db-${row.id}`,
          role: row.role === 'user' ? 'user' : 'assistant',
          text: row.text,
          channel: row.channel === 'call' ? 'call' : 'chat',
          timestamp: row.createdAt.toISOString(),
        })),
    };
  } catch (error) {
    console.error('Database query failed in appendConversationMessages:', error);
    throw new Error('Failed to save conversation messages.', { cause: error });
  }
}

export async function deleteChatThreadById(
  userId: number,
  threadNumericId: number
): Promise<boolean> {
  try {
    const deleted = await db
      .delete(chatThreads)
      .where(and(eq(chatThreads.id, threadNumericId), eq(chatThreads.userId, userId)))
      .returning({ id: chatThreads.id });
    return deleted.length > 0;
  } catch (error) {
    console.error('Database query failed in deleteChatThreadById:', error);
    throw new Error('Failed to delete chat thread.', { cause: error });
  }
}

export async function deleteAllUserMessages(userId: number) {
  try {
    await db
      .delete(conversationMessages)
      .where(eq(conversationMessages.userId, userId));
    await db.delete(chatThreads).where(eq(chatThreads.userId, userId));
  } catch (error) {
    console.error('Database query failed in deleteAllUserMessages:', error);
    throw new Error('Failed to clear conversation history.', { cause: error });
  }
}
