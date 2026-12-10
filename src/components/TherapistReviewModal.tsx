import { useCallback, useEffect, useState } from 'react';
import { Check, MessageSquareHeart, Star, X } from 'lucide-react';
import {
  THERAPIST_REVIEW_TAGS,
  type TherapistReview,
} from '../shared/therapists';

interface TherapistReviewModalProps {
  therapistId: number;
  therapistName: string;
  therapistSubtitle?: string;
  postSession?: boolean;
  roomCode?: string | null;
  clientRoomToken?: string | null;
  defaultAlias?: string;
  canWriteDirectly?: boolean;
  getIdToken: () => Promise<string | null>;
  onClose: () => void;
  onReviewSubmitted?: (stats: {
    therapistId: number;
    averageRating: number | null;
    reviewCount: number;
  }) => void;
}

export function TherapistReviewModal({
  therapistId,
  therapistName,
  therapistSubtitle,
  postSession = false,
  roomCode = null,
  clientRoomToken = null,
  defaultAlias = 'Calm Client',
  canWriteDirectly = false,
  getIdToken,
  onClose,
  onReviewSubmitted,
}: TherapistReviewModalProps) {
  const [loadingReviews, setLoadingReviews] = useState(true);
  const [reviews, setReviews] = useState<TherapistReview[]>([]);
  const [averageRating, setAverageRating] = useState<number | null>(null);
  const [reviewCount, setReviewCount] = useState<number>(0);

  const [rating, setRating] = useState<number>(postSession ? 5 : 0);
  const [hoverRating, setHoverRating] = useState<number>(0);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [comment, setComment] = useState('');
  const [reviewerAlias, setReviewerAlias] = useState(defaultAlias);

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState(false);

  const canSubmit = canWriteDirectly || Boolean(roomCode && clientRoomToken);

  const loadReviews = useCallback(async () => {
    setLoadingReviews(true);
    try {
      const res = await fetch(`/api/therapists/${therapistId}/reviews`);
      if (!res.ok) return;
      const data = await res.json();
      setAverageRating(data.averageRating ?? null);
      setReviewCount(Number(data.reviewCount) || 0);
      setReviews(Array.isArray(data.reviews) ? data.reviews : []);
    } catch {
      // Non-fatal load error
    } finally {
      setLoadingReviews(false);
    }
  }, [therapistId]);

  useEffect(() => {
    void loadReviews();
  }, [loadReviews]);

  const toggleTag = (tag: string) => {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag].slice(0, 5)
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    if (rating < 1 || rating > 5) {
      setSubmitError('Please tap a star rating from 1 to 5.');
      return;
    }

    setSubmitting(true);
    try {
      const idToken = await getIdToken();
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      };
      if (idToken) headers.Authorization = `Bearer ${idToken}`;
      if (clientRoomToken) headers['X-Room-Client-Token'] = clientRoomToken;

      const res = await fetch(`/api/therapists/${therapistId}/reviews`, {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify({
          rating,
          tags: selectedTags,
          comment: comment.trim() || null,
          reviewerAlias: reviewerAlias.trim() || defaultAlias,
          roomCode: roomCode || undefined,
          clientRoomToken: clientRoomToken || undefined,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not save your review.');
      }

      setAverageRating(data.averageRating ?? null);
      setReviewCount(Number(data.reviewCount) || 0);
      if (data.review) {
        setReviews((prev) => [
          data.review,
          ...prev.filter((r) => r.id !== data.review.id),
        ]);
      }
      setSubmitSuccess(true);
      onReviewSubmitted?.({
        therapistId,
        averageRating: data.averageRating ?? null,
        reviewCount: Number(data.reviewCount) || 0,
      });
    } catch (err: unknown) {
      setSubmitError(
        err instanceof Error ? err.message : 'Unable to save review right now.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const displayStar = hoverRating || rating;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Ratings and reviews for ${therapistName}`}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs"
    >
      <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white dark:bg-[#0D1018] border border-slate-200 dark:border-white/[0.1] shadow-2xl flex flex-col">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 dark:border-white/[0.08] flex items-start justify-between gap-4 sticky top-0 bg-white dark:bg-[#0D1018] z-10">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base sm:text-lg font-semibold text-slate-900 dark:text-slate-100 truncate">
                {postSession ? `How was your session with ${therapistName}?` : therapistName}
              </h2>
              {averageRating !== null && reviewCount > 0 && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 dark:bg-amber-500/15 border border-amber-300/60 dark:border-amber-400/30 text-xs font-semibold text-amber-800 dark:text-amber-300 tabular-nums">
                  <Star className="w-3.5 h-3.5 fill-amber-500 text-amber-500" />
                  <span>{averageRating.toFixed(1)}</span>
                  <span className="font-normal text-amber-700/80 dark:text-amber-200/80">
                    ({reviewCount})
                  </span>
                </span>
              )}
            </div>
            {therapistSubtitle && (
              <p className="text-xs text-slate-600 dark:text-slate-400">
                {therapistSubtitle}
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close reviews dialog"
            className="p-2 rounded-xl text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/[0.06] transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-6">
          {/* Write a Rating & Review Form */}
          <div className="rounded-2xl border border-slate-200 dark:border-white/[0.08] bg-slate-50/70 dark:bg-[#121726] p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-teal-700 dark:text-[#5EEAD4]">
                <MessageSquareHeart className="w-4 h-4" />
                <span>
                  {postSession
                    ? 'Rate Your Session Experience'
                    : 'Leave a Rating & Review'}
                </span>
              </div>
              {postSession && !submitSuccess && (
                <button
                  type="button"
                  onClick={onClose}
                  className="text-[11px] text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 cursor-pointer"
                >
                  Skip for now
                </button>
              )}
            </div>

            {submitSuccess ? (
              <div className="rounded-xl bg-teal-50 dark:bg-[#5EEAD4]/10 border border-teal-300 dark:border-[#5EEAD4]/35 px-4 py-3 text-xs text-teal-900 dark:text-[#A7F3D0] flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Check className="w-4 h-4 shrink-0" />
                  <span>
                    Thank you — your rating and review were saved and updated on this therapist’s profile.
                  </span>
                </div>
                {postSession && (
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-3 py-1.5 rounded-lg bg-teal-700 dark:bg-[#5EEAD4] text-white dark:text-[#050507] font-semibold cursor-pointer shrink-0"
                  >
                    Done
                  </button>
                )}
              </div>
            ) : !canSubmit ? (
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                Sign in or complete a video/voice session with {therapistName} to submit a verified rating and review.
              </p>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-4">
                {/* Interactive 5-Star Selector */}
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5">
                    {[1, 2, 3, 4, 5].map((star) => {
                      const active = star <= displayStar;
                      return (
                        <button
                          key={star}
                          type="button"
                          onMouseEnter={() => setHoverRating(star)}
                          onMouseLeave={() => setHoverRating(0)}
                          onClick={() => setRating(star)}
                          aria-label={`Rate ${star} out of 5 stars`}
                          className="p-1.5 rounded-lg hover:scale-110 transition-transform cursor-pointer"
                        >
                          <Star
                            className={`w-7 h-7 transition-colors ${
                              active
                                ? 'fill-amber-400 text-amber-400'
                                : 'text-slate-300 dark:text-slate-600'
                            }`}
                          />
                        </button>
                      );
                    })}
                    {displayStar > 0 && (
                      <span className="ml-2 text-xs font-medium text-slate-700 dark:text-slate-300">
                        {displayStar === 5
                          ? 'Deeply supportive'
                          : displayStar === 4
                            ? 'Very helpful'
                            : displayStar === 3
                              ? 'Helpful'
                              : displayStar === 2
                                ? 'Could be better'
                                : 'Not a good fit'}
                      </span>
                    )}
                  </div>
                </div>

                {/* Quick Supportive Tags */}
                <div className="flex flex-wrap gap-1.5">
                  {THERAPIST_REVIEW_TAGS.map((tag) => {
                    const selected = selectedTags.includes(tag);
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => toggleTag(tag)}
                        className={`px-3 py-1.5 rounded-lg border text-[11px] font-medium transition-colors cursor-pointer ${
                          selected
                            ? 'bg-violet-700 border-violet-700 text-white dark:bg-[#A78BFA] dark:border-[#A78BFA] dark:text-[#050507]'
                            : 'bg-white dark:bg-[#0B0F19] border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-slate-400 dark:hover:border-slate-600'
                        }`}
                      >
                        {tag}
                      </button>
                    );
                  })}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div className="sm:col-span-1">
                    <label
                      htmlFor="review-alias-input"
                      className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1"
                    >
                      Display Name / Alias
                    </label>
                    <input
                      id="review-alias-input"
                      type="text"
                      value={reviewerAlias}
                      onChange={(e) => setReviewerAlias(e.target.value)}
                      maxLength={60}
                      placeholder="Calm Client"
                      className="w-full min-h-[38px] px-3 py-1.5 rounded-xl bg-white dark:bg-[#0B0F19] border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-violet-600 dark:focus:border-[#A78BFA]"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label
                      htmlFor="review-comment-input"
                      className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1"
                    >
                      Written Review (Optional)
                    </label>
                    <textarea
                      id="review-comment-input"
                      rows={2}
                      value={comment}
                      onChange={(e) => setComment(e.target.value)}
                      maxLength={600}
                      placeholder="Share how this session felt or what helped you gain clarity..."
                      className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#0B0F19] border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-violet-600 dark:focus:border-[#A78BFA] resize-none"
                    />
                  </div>
                </div>

                {submitError && (
                  <p className="text-xs text-rose-600 dark:text-rose-300">
                    {submitError}
                  </p>
                )}

                <div className="flex items-center justify-end gap-2">
                  <button
                    type="submit"
                    disabled={submitting || rating < 1}
                    className="min-h-[40px] px-5 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-[#5EEAD4] dark:hover:bg-[#82F0DF] disabled:opacity-45 text-white dark:text-[#050507] text-xs font-semibold transition-colors cursor-pointer"
                  >
                    {submitting ? 'Saving Review...' : 'Submit Rating & Review'}
                  </button>
                </div>
              </form>
            )}
          </div>

          {/* Existing Client Reviews List */}
          <div className="space-y-3">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-800 dark:text-slate-200">
              <span>Client Reviews</span>
              <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400 font-normal">
                {reviewCount} total
              </span>
            </div>

            {loadingReviews ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center">
                Loading reviews...
              </p>
            ) : reviews.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center rounded-xl border border-dashed border-slate-200 dark:border-slate-800">
                No reviews yet. Be the first to share how your session felt.
              </p>
            ) : (
              <div className="space-y-3">
                {reviews.map((rev) => (
                  <div
                    key={rev.id}
                    className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#101626] p-4 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {rev.reviewerAlias}
                        </span>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400">
                          {new Date(rev.createdAt).toLocaleDateString('en-IN', {
                            month: 'short',
                            day: 'numeric',
                            year: 'numeric',
                          })}
                        </span>
                      </div>
                      <div className="flex items-center gap-0.5 shrink-0">
                        {[1, 2, 3, 4, 5].map((s) => (
                          <Star
                            key={s}
                            className={`w-3.5 h-3.5 ${
                              s <= rev.rating
                                ? 'fill-amber-400 text-amber-400'
                                : 'text-slate-300 dark:text-slate-700'
                            }`}
                          />
                        ))}
                      </div>
                    </div>

                    {rev.tags.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {rev.tags.map((tag) => (
                          <span
                            key={tag}
                            className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-white/[0.05] text-[10px] font-medium text-slate-700 dark:text-slate-300"
                          >
                            {tag}
                          </span>
                        ))}
                      </div>
                    )}

                    {rev.comment && (
                      <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                        {rev.comment}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
