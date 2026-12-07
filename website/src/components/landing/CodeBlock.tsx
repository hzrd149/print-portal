import { useEffect, useState } from 'react';
import { CheckIcon, CopyIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/** A shell snippet on a dark slip of paper, with a copy button. Lines starting with `#` render as comments. */
export function CodeBlock({ code, label, className }: { code: string; label: string; className?: string }) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <figure
      className={cn(
        'group relative overflow-hidden rounded-xl bg-[oklch(0.24_0.02_55)] text-[oklch(0.94_0.014_84)] shadow-paper ring-1 ring-black/10 dark:bg-[oklch(0.16_0.01_60)] dark:ring-white/10',
        className,
      )}
    >
      <figcaption className="flex items-center justify-between gap-2 border-b border-white/10 py-1.5 pr-1.5 pl-4 text-xs text-white/60">
        <span>{label}</span>
        <Button
          variant="ghost"
          size="sm"
          onClick={copy}
          aria-label={copied ? `Copied ${label}` : `Copy ${label}`}
          className="h-7 text-white/80 hover:bg-white/10 hover:text-white"
        >
          {copied ? <CheckIcon className="text-success" /> : <CopyIcon />}
          {copied ? 'Copied' : 'Copy'}
        </Button>
      </figcaption>
      <pre className="overflow-x-auto px-4 py-3 font-mono text-[13px] leading-relaxed">
        <code>
          {code.split('\n').map((line, i) => (
            <span key={i} className={cn('block', line.startsWith('#') && 'text-white/60')}>
              {line || ' '}
            </span>
          ))}
        </code>
      </pre>
      <span aria-live="polite" className="sr-only">
        {copied ? 'Copied to the clipboard' : ''}
      </span>
    </figure>
  );
}
