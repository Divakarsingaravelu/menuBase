import { useEffect, useState } from 'react';
import { Check, Copy, Globe, RefreshCw, Sparkles, X } from 'lucide-react';
import { apiRequest } from '@/lib/api';
import type { EnhancerTone, MenuItem, TargetLanguage } from '@/types';
import { cn } from '@/lib/utils';

interface EnhanceDescriptionModalProps {
  open: boolean;
  item: MenuItem | null;
  onClose: () => void;
  onApply: (item: MenuItem, newDescription: string) => Promise<void>;
}

const TONES: Array<{ id: EnhancerTone; label: string; hint: string }> = [
  { id: 'appetizing', label: 'Appetizing', hint: 'Warm & craveable' },
  { id: 'crisp', label: 'Crisp', hint: 'Short & scannable' },
  { id: 'chef_special', label: 'Chef reserve', hint: 'Elevated craft' },
];

const LANGUAGES: Array<{ id: TargetLanguage; label: string }> = [
  { id: 'en', label: 'English' },
  { id: 'hi', label: 'Hindi' },
  { id: 'mr', label: 'Marathi' },
  { id: 'ta', label: 'Tamil' },
  { id: 'kn', label: 'Kannada' },
];

export function EnhanceDescriptionModal({
  open,
  item,
  onClose,
  onApply,
}: EnhanceDescriptionModalProps) {
  const [tone, setTone] = useState<EnhancerTone>('appetizing');
  const [targetLanguage, setTargetLanguage] = useState<TargetLanguage>('en');
  const [variant, setVariant] = useState(0);
  const [suggestion, setSuggestion] = useState('');
  const [note, setNote] = useState('');
  const [provider, setProvider] = useState<string>('local');
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [applying, setApplying] = useState(false);

  const fetchSuggestion = async (
    nextTone: EnhancerTone,
    nextVariant: number,
    nextLang: TargetLanguage
  ) => {
    if (!item) return;
    setLoading(true);
    try {
      const res = await apiRequest<{ suggestion: string; note: string; provider?: string }>(
        '/api/menu-items/enhance-description',
        {
          method: 'POST',
          body: JSON.stringify({
            name: item.name,
            category: item.category,
            currentDescription: item.description,
            tone: nextTone,
            variant: nextVariant,
            targetLanguage: nextLang,
          }),
        }
      );
      setSuggestion(res.suggestion);
      setNote(res.note);
      setProvider(res.provider ?? 'local');
    } catch {
      setSuggestion(item.description);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open && item) {
      setVariant(0);
      setCopied(false);
      void fetchSuggestion(tone, 0, targetLanguage);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, item?.id]);

  if (!open || !item) return null;

  const handleToneChange = (nextTone: EnhancerTone) => {
    setTone(nextTone);
    setVariant(0);
    void fetchSuggestion(nextTone, 0, targetLanguage);
  };

  const handleLanguageChange = (nextLang: TargetLanguage) => {
    setTargetLanguage(nextLang);
    void fetchSuggestion(tone, variant, nextLang);
  };

  const handleRegenerate = () => {
    const next = variant + 1;
    setVariant(next);
    setCopied(false);
    void fetchSuggestion(tone, next, targetLanguage);
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(suggestion);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleApply = async () => {
    setApplying(true);
    try {
      await onApply(item, suggestion);
      onClose();
    } finally {
      setApplying(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="enhance-title"
    >
      <div className="w-full max-w-lg rounded-2xl border border-line bg-surface p-6 shadow-pop">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <h3 id="enhance-title" className="text-lg font-bold text-ink">
                Enhance description
              </h3>
              <p className="text-sm text-muted">
                {item.image} {item.name}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-muted hover:text-ink hover:bg-subtle transition-colors"
            aria-label="Close enhancer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 grid grid-cols-3 gap-2">
          {TONES.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => handleToneChange(t.id)}
              className={cn(
                'rounded-xl border px-3 py-2 text-left transition-colors',
                tone === t.id
                  ? 'border-accent bg-accent-soft text-ink'
                  : 'border-line bg-canvas text-muted hover:text-ink hover:bg-subtle'
              )}
            >
              <span className="block text-sm font-semibold">{t.label}</span>
              <span className="block text-xs opacity-80">{t.hint}</span>
            </button>
          ))}
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted">
            <Globe className="h-3.5 w-3.5" /> Language
          </span>
          <div className="flex flex-wrap gap-1">
            {LANGUAGES.map((lang) => (
              <button
                key={lang.id}
                type="button"
                onClick={() => handleLanguageChange(lang.id)}
                className={cn(
                  'rounded-lg border px-2 py-1 text-[11px] font-semibold transition-colors',
                  targetLanguage === lang.id
                    ? 'border-accent bg-accent-soft text-accent'
                    : 'border-line bg-canvas text-muted hover:text-ink'
                )}
              >
                {lang.label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4 rounded-xl border border-line bg-canvas p-4">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold text-muted">Suggested menu copy</span>
            <span
              className={cn(
                'rounded-full px-2 py-0.5 text-[11px] font-semibold',
                provider === 'local'
                  ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                  : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
              )}
            >
              {provider === 'azure_openai_and_translator'
                ? 'Azure OpenAI + Translator'
                : provider === 'azure_openai'
                  ? 'Azure OpenAI'
                  : provider === 'azure_translator'
                    ? 'Azure Translator'
                    : 'Local fallback'}
            </span>
          </div>
          <p className={cn('text-sm leading-relaxed text-ink min-h-[72px]', loading && 'opacity-50')}>
            {suggestion || 'Generating suggestion…'}
          </p>
          {note && <p className="mt-3 text-xs text-muted">{note}</p>}
        </div>

        {item.description && (
          <div className="mt-3 px-1">
            <span className="text-xs font-medium text-muted">Current copy: </span>
            <span className="text-xs text-ink/80">{item.description}</span>
          </div>
        )}

        <div className="mt-6 flex flex-wrap items-center justify-between gap-2.5 border-t border-line pt-4">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleRegenerate}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface px-3.5 py-2 text-sm font-medium text-ink hover:bg-subtle transition-colors disabled:opacity-50"
            >
              <RefreshCw className={cn('h-3.5 w-3.5', loading && 'animate-spin')} />
              Regenerate
            </button>
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface px-3.5 py-2 text-sm font-medium text-ink hover:bg-subtle transition-colors"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  Copy
                </>
              )}
            </button>
          </div>
          <button
            type="button"
            onClick={handleApply}
            disabled={applying || loading || !suggestion}
            className="rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-white hover:bg-accent-hover transition-colors disabled:opacity-60"
          >
            {applying ? 'Applying…' : 'Apply to item'}
          </button>
        </div>
      </div>
    </div>
  );
}
