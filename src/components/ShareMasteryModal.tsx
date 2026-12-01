import { Check, Copy, Download, ExternalLink, Image as ImageIcon, Loader2, Share2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { apiFetch } from '../utils/api';
import {
  buildShareUrl,
  buildSocialShareLinks,
  renderMasteryCardDataUrl,
  type MasteryCardData,
} from '../utils/shareResult';

interface ShareMasteryModalProps {
  isOpen: boolean;
  onClose: () => void;
  attemptId: string;
  cardData: MasteryCardData;
  onPreviewSharedPage?: (shareToken: string) => void;
}

export function ShareMasteryModal({
  isOpen,
  onClose,
  attemptId,
  cardData,
  onPreviewSharedPage,
}: ShareMasteryModalProps) {
  const [shareToken, setShareToken] = useState('');
  const [shareUrl, setShareUrl] = useState('');
  const [previewDataUrl, setPreviewDataUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    setLoading(true);
    setError('');
    setCopied(false);

    Promise.all([
      apiFetch<{ shareToken: string; sharePath: string }>(`/api/attempts/${attemptId}/share`, {
        method: 'POST',
      }),
      renderMasteryCardDataUrl(cardData),
    ])
      .then(([shareRes, imgUrl]) => {
        if (!active) return;
        setShareToken(shareRes.shareToken);
        const fullUrl = buildShareUrl(window.location.origin, shareRes.shareToken);
        setShareUrl(fullUrl);
        setPreviewDataUrl(imgUrl);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to generate shareable mastery preview.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [isOpen, attemptId, cardData]);

  if (!isOpen) return null;

  const socialLinks = shareUrl
    ? buildSocialShareLinks({
        url: shareUrl,
        quizTitle: cardData.quizTitle,
        percentage: cardData.percentage,
        passed: cardData.passed,
        gradeLabel: cardData.gradeLabel,
      })
    : null;

  const handleCopyLink = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setError('Clipboard access was denied. Copy the share URL manually from the field.');
    }
  };

  const handleNativeShare = async () => {
    if (!shareUrl || !socialLinks || typeof navigator.share !== 'function') return;
    try {
      await navigator.share({
        title: `${cardData.quizTitle} — QuizVerse Nexus Mastery`,
        text: socialLinks.shareText,
        url: shareUrl,
      });
    } catch {
      // User cancelled native share sheet
    }
  };

  const imageDownloadName = `QuizVerse-Mastery-${cardData.quizTitle
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32) || 'result'}.png`;

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-mastery-heading"
    >
      <div className="w-full max-w-2xl rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] shadow-2xl overflow-hidden max-h-[92vh] flex flex-col">
        <div className="flex items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <Share2 className="w-5 h-5 text-blue-600 dark:text-sky-400" />
            <div>
              <h2 id="share-mastery-heading" className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
                Share Your Mastery Result
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Share a verified public scorecard link or download your mastery card image.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share dialog"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5 overflow-y-auto">
          {error && (
            <div role="alert" className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-2.5 text-xs text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          {/* Rendered Mastery Image Preview */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-300">
                <ImageIcon className="w-4 h-4 text-blue-600 dark:text-sky-400" />
                Social Image Preview (1200×630 PNG)
              </span>
              {previewDataUrl && (
                <a
                  href={previewDataUrl}
                  download={imageDownloadName}
                  className="inline-flex items-center gap-1.5 font-semibold text-blue-600 dark:text-sky-400 hover:underline"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download PNG Image
                </a>
              )}
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-950 overflow-hidden aspect-[1200/630] flex items-center justify-center">
              {loading && !previewDataUrl ? (
                <div className="flex flex-col items-center gap-2 text-xs text-slate-400">
                  <Loader2 className="w-6 h-6 animate-spin text-blue-500" />
                  <span>Rendering mastery scorecard & shareable link...</span>
                </div>
              ) : previewDataUrl ? (
                <img
                  src={previewDataUrl}
                  alt={`QuizVerse Nexus mastery scorecard for ${cardData.quizTitle}: ${cardData.percentage}%`}
                  className="w-full h-full object-contain"
                />
              ) : (
                <p className="text-xs text-slate-400">Preview unavailable</p>
              )}
            </div>
          </div>

          {/* Shareable Link */}
          <div className="space-y-2">
            <label htmlFor="shareable-result-url" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Shareable Public Link
            </label>
            <div className="flex flex-wrap sm:flex-nowrap gap-2">
              <input
                id="shareable-result-url"
                type="text"
                readOnly
                value={shareUrl || (loading ? 'Generating secure link...' : '')}
                onFocus={(e) => e.currentTarget.select()}
                className="flex-1 min-w-[200px] rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs font-mono-tabular text-slate-800 dark:text-slate-200"
              />
              <button
                type="button"
                disabled={!shareUrl}
                onClick={handleCopyLink}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white whitespace-nowrap"
              >
                {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                {copied ? 'Copied Link' : 'Copy Link'}
              </button>
            </div>
          </div>

          {/* Social Share Actions */}
          {socialLinks && (
            <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <a
                  href={socialLinks.xUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Share on X
                </a>
                <a
                  href={socialLinks.linkedInUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Share on LinkedIn
                </a>
                {typeof navigator !== 'undefined' && typeof navigator.share === 'function' && (
                  <button
                    type="button"
                    onClick={handleNativeShare}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-blue-500/40 bg-blue-500/10 hover:bg-blue-500/20 px-3.5 py-2 text-xs font-semibold text-blue-700 dark:text-sky-300"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    Device Share
                  </button>
                )}
              </div>

              {onPreviewSharedPage && shareToken && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onPreviewSharedPage(shareToken);
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 dark:text-sky-400 hover:underline"
                >
                  Preview Shared Page
                  <ExternalLink className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
