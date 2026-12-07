import { cn } from '@/lib/utils';
import { Section } from './Section';

const STEPS = [
  {
    title: 'Run the server by your printer',
    body: 'One Docker command on a Raspberry Pi, a NAS or any Linux box on the same network. It prints its address, an nprofile, when it starts.',
    ink: 'text-cyan',
    tilt: '-rotate-1',
  },
  {
    title: 'Invite your people',
    body: 'As the owner, add the npubs that may print, choose which printers each can use and set a daily quota.',
    ink: 'text-magenta',
    tilt: 'rotate-1',
  },
  {
    title: 'Sign in and connect',
    body: 'Sign in with a Nostr extension, a signer app or a key, then paste the server address or open the share link you were sent.',
    ink: 'text-yellow-foreground dark:text-yellow',
    tilt: '-rotate-[0.5deg]',
  },
  {
    title: 'Print from anywhere',
    body: 'Drop in files, check the preview, pick copies, paper and sides, and watch the job until it comes out of the tray.',
    ink: 'text-foreground',
    tilt: 'rotate-[0.75deg]',
  },
];

export function HowItWorks() {
  return (
    <Section
      id="how-it-works"
      eyebrow="How it works"
      title="From your pocket to the paper tray in four steps"
      lede="Set it up once at home or at the office. After that, printing is as easy as sharing a photo."
    >
      <ol className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
        {STEPS.map(({ title, body, ink, tilt }, i) => (
          <li
            key={title}
            className={cn(
              'paper relative flex flex-col p-6 pt-5 transition-transform duration-300 motion-safe:hover:-translate-y-1 motion-safe:hover:rotate-0',
              tilt,
            )}
          >
            <span className={cn('font-heading text-5xl leading-none font-bold', ink)} aria-hidden>
              {i + 1}
            </span>
            <h3 className="mt-3 text-lg font-semibold">
              <span className="sr-only">Step {i + 1}: </span>
              {title}
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{body}</p>
          </li>
        ))}
      </ol>
    </Section>
  );
}
