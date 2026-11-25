import { and, cosineDistance, desc, eq, isNotNull, sql } from 'drizzle-orm';
import { db } from './index.ts';
import { therapySessions, type TranscriptEntry } from './schema.ts';

export interface SessionSummaryContext {
  id: number;
  startedAt: Date;
  moodScore: number | null;
  moodLabel: string | null;
  summary: string | null;
  takeaways: string[];
}

export async function getRecentSessionSummaries(
  userId: number,
  limitCount = 3
): Promise<SessionSummaryContext[]> {
  try {
    return await db
      .select({
        id: therapySessions.id,
        startedAt: therapySessions.startedAt,
        moodScore: therapySessions.moodScore,
        moodLabel: therapySessions.moodLabel,
        summary: therapySessions.summary,
        takeaways: therapySessions.takeaways,
      })
      .from(therapySessions)
      .where(eq(therapySessions.userId, userId))
      .orderBy(desc(therapySessions.startedAt))
      .limit(limitCount);
  } catch (error) {
    console.error('Database query failed in getRecentSessionSummaries:', error);
    throw new Error('Failed to load recent session memories.', { cause: error });
  }
}

export async function findRelevantMemoriesByEmbedding(
  userId: number,
  queryEmbedding: number[],
  limitCount = 3
) {
  try {
    const similarity = sql<number>`1 - (${cosineDistance(
      therapySessions.embedding,
      queryEmbedding
    )})`;
    return await db
      .select({
        id: therapySessions.id,
        startedAt: therapySessions.startedAt,
        summary: therapySessions.summary,
        moodLabel: therapySessions.moodLabel,
        similarity,
      })
      .from(therapySessions)
      .where(
        and(
          eq(therapySessions.userId, userId),
          isNotNull(therapySessions.embedding)
        )
      )
      .orderBy(desc(similarity))
      .limit(limitCount);
  } catch (error) {
    console.error('Database query failed in findRelevantMemoriesByEmbedding:', error);
    throw new Error('Failed to retrieve semantic memories.', { cause: error });
  }
}

export async function getUserSessions(userId: number) {
  try {
    return await db
      .select({
        id: therapySessions.id,
        startedAt: therapySessions.startedAt,
        endedAt: therapySessions.endedAt,
        durationSeconds: therapySessions.durationSeconds,
        moodScore: therapySessions.moodScore,
        moodLabel: therapySessions.moodLabel,
        summary: therapySessions.summary,
        takeaways: therapySessions.takeaways,
        crisisFlagged: therapySessions.crisisFlagged,
      })
      .from(therapySessions)
      .where(eq(therapySessions.userId, userId))
      .orderBy(desc(therapySessions.startedAt));
  } catch (error) {
    console.error('Database query failed in getUserSessions:', error);
    throw new Error('Failed to fetch session history.', { cause: error });
  }
}

export async function saveTherapySession(params: {
  userId: number;
  startedAt?: Date;
  endedAt?: Date;
  durationSeconds: number;
  moodScore: number;
  moodLabel: string;
  summary: string;
  takeaways: string[];
  transcript: TranscriptEntry[];
  crisisFlagged: boolean;
  embedding: number[] | null;
}) {
  try {
    const [inserted] = await db
      .insert(therapySessions)
      .values({
        userId: params.userId,
        startedAt: params.startedAt ?? new Date(),
        endedAt: params.endedAt ?? new Date(),
        durationSeconds: params.durationSeconds,
        moodScore: params.moodScore,
        moodLabel: params.moodLabel,
        summary: params.summary,
        takeaways: params.takeaways,
        transcript: params.transcript,
        crisisFlagged: params.crisisFlagged,
        embedding: params.embedding,
      })
      .returning({
        id: therapySessions.id,
        startedAt: therapySessions.startedAt,
        endedAt: therapySessions.endedAt,
        durationSeconds: therapySessions.durationSeconds,
        moodScore: therapySessions.moodScore,
        moodLabel: therapySessions.moodLabel,
        summary: therapySessions.summary,
        takeaways: therapySessions.takeaways,
        crisisFlagged: therapySessions.crisisFlagged,
      });

    return inserted;
  } catch (error) {
    console.error('Database query failed in saveTherapySession:', error);
    throw new Error('Failed to save session reflection.', { cause: error });
  }
}

export async function deleteAllUserSessions(userId: number) {
  try {
    await db.delete(therapySessions).where(eq(therapySessions.userId, userId));
  } catch (error) {
    console.error('Database query failed in deleteAllUserSessions:', error);
    throw new Error('Failed to delete memories.', { cause: error });
  }
}

export async function deleteUserSessionById(userId: number, sessionId: number) {
  try {
    const deleted = await db
      .delete(therapySessions)
      .where(
        and(
          eq(therapySessions.id, sessionId),
          eq(therapySessions.userId, userId)
        )
      )
      .returning({ id: therapySessions.id });
    return deleted.length > 0;
  } catch (error) {
    console.error('Database query failed in deleteUserSessionById:', error);
    throw new Error('Failed to delete session memory.', { cause: error });
  }
}
