import { useState } from 'react';
import { ArrowUpRightIcon, BookOpenIcon, FileTextIcon, ShieldCheckIcon, WandSparklesIcon } from 'lucide-react';
import { BuildClientDialog } from '@/components/build/BuildClientDialog';
import { Button } from '@/components/ui/button';
import { hostedGuideUrl } from '@/build/guide';
import { cn } from '@/lib/utils';
import { SPEC_URL } from './links';
import { Section } from './Section';

const STEPS = [
  {
    title: 'Copy the prompt',
    body: 'It carries the Print Portal guide: the tools, the login proof, uploads and limits. Add your server’s address if you like.',
    ink: 'text-cyan',
  },
  {
    title: 'Open an AI builder',
    body: 'Replit Agent opens with the prompt filled in. For Shakespeare or any other assistant, paste it into the chat.',
    ink: 'text-magenta',
  },
  {
    title: 'Sign in and print',
    body: 'Your app signs in with Nostr (sigport, an extension or the builder’s own login) and prints on the same server, accounts and quotas.',
    ink: 'text-yellow-foreground dark:text-yellow',
  },
];

const linkClass =
  'inline-flex items-center gap-1.5 rounded font-medium text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50';

/** "Build your own client": what it is, three steps, and the dialog with the prompts. */
export function BuildSection() {
  const [open, setOpen] = useState(false);
  return (
    <Section
      id="build"
      eyebrow="Build your own"
      title="Make your own print app with AI"
      lede="Print Portal speaks an open protocol, so a custom client works with any server: a kiosk by the door, a one-button photo printer for the family, a print button in your own app."
    >
      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr] lg:gap-8">
        <ol className="grid gap-4 sm:grid-cols-3 lg:grid-cols-1">
          {STEPS.map(({ title, body, ink }, i) => (
            <li key={title} className="paper flex gap-4 p-5">
              <span
                className={cn('w-7 shrink-0 text-center font-heading text-4xl leading-none font-bold', ink)}
                aria-hidden
              >
                {i + 1}
              </span>
              <div>
                <h3 className="font-semibold">
                  <span className="sr-only">Step {i + 1}: </span>
                  {title}
                </h3>
                <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{body}</p>
              </div>
            </li>
          ))}
        </ol>
        <div className="paper relative flex flex-col overflow-hidden p-6">
          <div aria-hidden className="absolute -top-12 -right-12 size-36 rounded-full bg-yellow/25 blur-2xl" />
          <span className="relative flex size-12 items-center justify-center rounded-2xl bg-yellow/25 text-yellow-foreground dark:text-yellow">
            <WandSparklesIcon className="size-6" aria-hidden />
          </span>
          <h3 className="relative mt-4 text-xl font-semibold">Start with a ready prompt</h3>
          <p className="relative mt-2 text-sm leading-relaxed text-muted-foreground">
            Open in Replit, copy for Shakespeare, or take the prompt and the full guide to any AI assistant.
          </p>
          <Button size="lg" className="relative mt-5 h-11 text-base" onClick={() => setOpen(true)}>
            <WandSparklesIcon aria-hidden />
            Build your own client
          </Button>
          <ul className="relative mt-5 flex flex-col gap-2 text-sm">
            <li>
              <a href={SPEC_URL} target="_blank" rel="noopener noreferrer" className={linkClass}>
                <BookOpenIcon className="size-4" aria-hidden />
                Read the protocol spec
                <ArrowUpRightIcon className="size-3.5" aria-hidden />
              </a>
            </li>
            <li>
              <a href={hostedGuideUrl()} target="_blank" rel="noopener noreferrer" className={linkClass}>
                <FileTextIcon className="size-4" aria-hidden />
                The AI guide (context.md)
                <ArrowUpRightIcon className="size-3.5" aria-hidden />
              </a>
            </li>
          </ul>
          <p className="relative mt-auto flex gap-2 pt-5 text-xs text-muted-foreground">
            <ShieldCheckIcon className="size-4 shrink-0" aria-hidden />
            The prompt goes to the builder you pick. Your keys and documents never do, and a server address only if you
            add one.
          </p>
        </div>
      </div>
      <BuildClientDialog open={open} onOpenChange={setOpen} />
    </Section>
  );
}
