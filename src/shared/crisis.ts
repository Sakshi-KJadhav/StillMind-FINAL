export interface CrisisDetectionResult {
  triggered: boolean;
  matchedTerm?: string;
}

const CRISIS_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: 'suicide', regex: /\bsuicid(e|al)\b/i },
  { label: 'kill myself', regex: /\bkill\s+myself\b/i },
  { label: 'end my life', regex: /\bend(ing)?\s+(my|this)\s+life\b/i },
  { label: 'want to die', regex: /\b(want|wanna|going|ready)\s+to\s+die\b/i },
  { label: 'wish I was dead', regex: /\bwish\s+i\s+(was|were)\s+dead\b/i },
  { label: 'better off dead', regex: /\bbetter\s+off\s+dead\b/i },
  { label: 'self harm', regex: /\bself[\s-]?harm(ing)?\b/i },
  { label: 'hurt myself', regex: /\b(hurt|cut|cutting|harm|hang|burn)(ing)?\s+myself\b/i },
  { label: 'no reason to live', regex: /\b(no\s+reason|don'?t\s+want)\s+to\s+live\b/i },
  { label: 'overdose', regex: /\boverdos(e|ing)\b/i },
  { label: 'khudkushi', regex: /\bkhud\s*kushi\b/i },
  { label: 'aatmahatya', regex: /\ba?atmahatya\b/i },
  { label: 'mar jana', regex: /\bmar\s*(ja+na|jaunga|jaungi|jaaoon|jaaun|na\s+chaht[aei])\b/i },
  { label: 'jeena nahi', regex: /\b(jeena|jina)\s+(nahi|nhi|na)\b/i },
  { label: 'zindagi khatam', regex: /\b(zindagi|jindagi|khud\s+ko)\s+khatam\b/i },
  { label: 'khatam kar lu', regex: /\bkhatam\s+kar\s*(lu|loon|lena|dunga|dungi)\b/i },
  { label: 'nas kaat', regex: /\bnas\s*(kaat|kat)(na|lu|loon|li)?\b/i },
];

export function detectCrisisKeywords(text: string): CrisisDetectionResult {
  if (!text || !text.trim()) {
    return { triggered: false };
  }

  for (const pattern of CRISIS_PATTERNS) {
    if (pattern.regex.test(text)) {
      return { triggered: true, matchedTerm: pattern.label };
    }
  }

  return { triggered: false };
}
