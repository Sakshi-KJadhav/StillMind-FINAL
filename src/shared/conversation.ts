export type ConversationChannel = 'chat' | 'call';

export interface ConversationMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  channel: ConversationChannel;
  timestamp: string;
  callDivider?: boolean;
}

export interface ChatThreadSummary {
  id: string;
  title: string;
  lastMessagePreview: string | null;
  createdAt: string;
  updatedAt: string;
  messageCount: number;
}

export function deriveChatTitle(rawText: string, fallback = 'New Conversation'): string {
  const normalized = rawText.replace(/\s+/g, ' ').trim();
  if (!normalized) return fallback;
  if (normalized.length <= 48) return normalized;
  return `${normalized.slice(0, 45).trimEnd()}...`;
}

export function sanitizeConversationHistory(
  raw: unknown,
  limit = 40
): ConversationMessage[] {
  if (!Array.isArray(raw)) return [];

  const cleaned: ConversationMessage[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    if (obj.callDivider === true) continue;
    const role =
      obj.role === 'user' || obj.role === 'assistant' ? obj.role : null;
    const channel: ConversationChannel =
      obj.channel === 'call' ? 'call' : 'chat';
    const text =
      typeof obj.text === 'string'
        ? obj.text.replace(/\r\n/g, '\n').trim().slice(0, 2000)
        : '';
    if (!role || !text) continue;
    cleaned.push({
      id:
        typeof obj.id === 'string' && obj.id.length <= 80
          ? obj.id
          : `msg-${cleaned.length}-${Date.now()}`,
      role,
      text,
      channel,
      timestamp:
        typeof obj.timestamp === 'string' && obj.timestamp.length <= 40
          ? obj.timestamp
          : new Date().toISOString(),
    });
  }

  return cleaned.slice(-limit);
}
