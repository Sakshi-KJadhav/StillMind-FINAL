import { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  Clock,
  Copy,
  ExternalLink,
  QrCode,
  RefreshCw,
} from 'lucide-react';
import {
  buildUpiPaymentUri,
  isValidUpiId,
  normalizeUpiId,
} from '../shared/therapists';

interface UpiQrCardProps {
  upiId: string;
  payeeName: string;
  amountInr?: number;
  transactionNote?: string;
  transactionRef?: string | null;
  title?: string;
  subtitle?: string;
  compact?: boolean;
  qrDataUrlOverride?: string | null;
  upiUriOverride?: string | null;
  secondsRemaining?: number | null;
  isExpired?: boolean;
  isGenerating?: boolean;
  onRegenerateQr?: () => void;
}

function formatCountdown(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function UpiQrCard({
  upiId,
  payeeName,
  amountInr,
  transactionNote,
  transactionRef,
  title = 'UPI Payment QR Code',
  subtitle,
  compact = false,
  qrDataUrlOverride,
  upiUriOverride,
  secondsRemaining,
  isExpired = false,
  isGenerating = false,
  onRegenerateQr,
}: UpiQrCardProps) {
  const normalizedUpi = normalizeUpiId(upiId || '');
  const validUpi = isValidUpiId(normalizedUpi);

  const computedUpiUri = useMemo(() => {
    if (!validUpi) return '';
    return buildUpiPaymentUri({
      upiId: normalizedUpi,
      payeeName,
      amountInr,
      transactionNote,
      transactionRef: transactionRef ?? undefined,
    });
  }, [
    validUpi,
    normalizedUpi,
    payeeName,
    amountInr,
    transactionNote,
    transactionRef,
  ]);

  const upiUri = (upiUriOverride && upiUriOverride.trim()) || computedUpiUri;

  const [qrState, setQrState] = useState<{ uri: string; dataUrl: string } | null>(
    null
  );
  const [qrError, setQrError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const overrideMatchesUpi = Boolean(
    qrDataUrlOverride &&
      validUpi &&
      (!upiUriOverride || upiUriOverride.toLowerCase().includes(`pa=${normalizedUpi}`))
  );

  useEffect(() => {
    if (overrideMatchesUpi) {
      setQrError(null);
      return;
    }
    if (!upiUri) {
      setQrState(null);
      setQrError(null);
      return;
    }

    let cancelled = false;
    setQrError(null);
    QRCode.toDataURL(upiUri, {
      width: compact ? 168 : 220,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#0B0F19',
        light: '#FFFFFF',
      },
    })
      .then((url) => {
        if (!cancelled) {
          setQrState({ uri: upiUri, dataUrl: url });
          setQrError(null);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setQrState(null);
          setQrError('Unable to render UPI QR code.');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [upiUri, compact, overrideMatchesUpi]);

  const activeQrDataUrl = overrideMatchesUpi
    ? qrDataUrlOverride
    : qrState && qrState.uri === upiUri
      ? qrState.dataUrl
      : null;

  const hasTimer = typeof secondsRemaining === 'number';
  const expiredState = Boolean(isExpired || (hasTimer && secondsRemaining <= 0));
  const isUrgent = hasTimer && !expiredState && secondsRemaining <= 30;
  const qrSize = compact ? 144 : 184;

  const handleCopyUpi = async () => {
    if (!validUpi) return;
    try {
      await navigator.clipboard.writeText(normalizedUpi);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  return (
    <div
      className={`rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#0D1322] ${
        compact ? 'p-3.5' : 'p-4 sm:p-5'
      } flex flex-col sm:flex-row items-center gap-4`}
    >
      <div className="shrink-0 flex flex-col items-center">
        {validUpi && activeQrDataUrl ? (
          <div className="relative p-2.5 rounded-xl bg-white border border-slate-200 shadow-xs overflow-hidden">
            <img
              key={upiUri}
              src={activeQrDataUrl}
              alt={`UPI QR code for ${normalizedUpi}${typeof amountInr === 'number' && amountInr > 0 ? ` (₹${amountInr})` : ''}`}
              width={qrSize}
              height={qrSize}
              className={`block rounded-md transition-all ${
                expiredState || isGenerating ? 'opacity-20 blur-[2px]' : ''
              }`}
            />

            {(expiredState || isGenerating) && (
              <div className="absolute inset-0 bg-slate-950/70 backdrop-blur-[1px] flex flex-col items-center justify-center p-3 text-center gap-2.5">
                {isGenerating ? (
                  <>
                    <RefreshCw className="w-6 h-6 text-[#5EEAD4] animate-spin" />
                    <span className="text-xs font-semibold text-white">
                      Generating fresh QR...
                    </span>
                  </>
                ) : (
                  <>
                    <Clock className="w-6 h-6 text-rose-300" />
                    <div className="space-y-0.5">
                      <div className="text-xs font-semibold text-white">
                        QR Expired
                      </div>
                      <div className="text-[11px] text-slate-200">
                        3-minute window ended
                      </div>
                    </div>
                    {onRegenerateQr && (
                      <button
                        type="button"
                        onClick={onRegenerateQr}
                        className="min-h-[34px] px-3 py-1.5 rounded-lg bg-[#5EEAD4] hover:bg-[#82F0DF] text-[#050507] text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Generate New QR Code</span>
                      </button>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        ) : (
          <div
            className={`${
              compact ? 'w-[144px] h-[144px]' : 'w-[184px] h-[184px]'
            } rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white/70 dark:bg-[#0B0F19] flex flex-col items-center justify-center p-3 text-center gap-2 text-slate-500 dark:text-slate-400`}
          >
            <QrCode className="w-7 h-7 opacity-60" />
            <span className="text-[11px] leading-snug">
              {qrError ||
                (isGenerating
                  ? 'Generating fresh UPI QR...'
                  : validUpi
                    ? 'Generating UPI QR code...'
                    : 'Enter a valid UPI ID (e.g., name@upi) to generate your scannable QR')}
            </span>
          </div>
        )}
      </div>

      <div className="flex-1 min-w-0 w-full space-y-2.5 text-center sm:text-left">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              {title}
            </div>
            {subtitle && (
              <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5 leading-relaxed">
                {subtitle}
              </p>
            )}
          </div>

          {hasTimer && (
            <div
              className={`inline-flex items-center gap-1.5 text-xs font-mono font-semibold tabular-nums whitespace-nowrap shrink-0 ${
                expiredState
                  ? 'text-rose-700 dark:text-rose-300'
                  : isUrgent
                    ? 'text-amber-700 dark:text-amber-300'
                    : 'text-teal-700 dark:text-[#5EEAD4]'
              }`}
              aria-live="polite"
            >
              <Clock className="w-3.5 h-3.5" />
              <span>
                {expiredState
                  ? 'Expired · 00:00'
                  : `Valid for ${formatCountdown(secondsRemaining)}`}
              </span>
            </div>
          )}
        </div>

        {/* Receiving UPI ID Display + Copy + Open App */}
        <div className="space-y-1">
          <div className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
            Therapist Receiving UPI ID
          </div>
          <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
            <div className="inline-flex items-center px-3 py-1.5 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700 font-mono text-xs font-semibold text-slate-900 dark:text-slate-100 max-w-full">
              <span className="truncate">
                {validUpi ? normalizedUpi : 'Not set'}
              </span>
            </div>
            {validUpi && (
              <button
                type="button"
                onClick={() => void handleCopyUpi()}
                className="min-h-[32px] inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#141B2D] hover:bg-slate-100 dark:hover:bg-[#1B243B] text-[11px] font-medium text-slate-700 dark:text-slate-200 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-teal-600 dark:text-[#5EEAD4]" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy UPI ID</span>
                  </>
                )}
              </button>
            )}
            {validUpi && upiUri && !expiredState && !isGenerating && (
              <a
                href={upiUri}
                className="min-h-[32px] inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-teal-600/40 dark:border-[#5EEAD4]/40 bg-teal-50/70 dark:bg-[#5EEAD4]/10 hover:bg-teal-100/80 dark:hover:bg-[#5EEAD4]/20 text-[11px] font-semibold text-teal-800 dark:text-[#5EEAD4] transition-colors whitespace-nowrap shrink-0"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Open UPI App</span>
              </a>
            )}
          </div>
        </div>

        {/* Exact Amount, Payee & Optional Transaction Reference */}
        <div className="pt-1 border-t border-slate-200/80 dark:border-slate-800/80 flex flex-wrap items-center justify-center sm:justify-start gap-x-3 gap-y-1 text-xs">
          <span className="font-mono font-semibold text-teal-800 dark:text-[#5EEAD4] tabular-nums">
            {typeof amountInr === 'number' && amountInr > 0
              ? `Amount: ₹${amountInr}`
              : 'Open Amount (₹0 / Free)'}
          </span>
          <span aria-hidden="true" className="text-slate-400">
            ·
          </span>
          <span className="text-slate-600 dark:text-slate-300">
            Payee: {payeeName || 'StillMind Practitioner'}
          </span>
          {transactionRef && (
            <>
              <span aria-hidden="true" className="text-slate-400">
                ·
              </span>
              <span className="font-mono text-[11px] text-slate-600 dark:text-slate-400">
                Ref: {transactionRef}
              </span>
            </>
          )}
        </div>

        {onRegenerateQr && (
          <div className="pt-0.5 flex flex-wrap items-center justify-center sm:justify-start gap-2">
            <button
              type="button"
              disabled={isGenerating}
              onClick={onRegenerateQr}
              className={`min-h-[32px] inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-55 ${
                expiredState
                  ? 'bg-teal-700 hover:bg-teal-600 dark:bg-[#5EEAD4] dark:hover:bg-[#82F0DF] text-white dark:text-[#050507]'
                  : 'border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#141B2D] hover:bg-slate-100 dark:hover:bg-[#1B243B] text-slate-700 dark:text-slate-200'
              }`}
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${isGenerating ? 'animate-spin' : ''}`}
              />
              <span>
                {isGenerating ? 'Generating QR...' : 'Generate New QR Code'}
              </span>
            </button>
            {hasTimer && !expiredState && (
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Complete payment within 3 minutes or generate a fresh QR.
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
