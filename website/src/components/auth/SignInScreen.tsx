import { LockKeyholeIcon, PrinterIcon, ShieldCheckIcon } from 'lucide-react';
import { InkDots, LogoMark } from '@/components/brand/Logo';
import { SignInPanel } from './SignInPanel';

const points = [
  { icon: ShieldCheckIcon, text: 'Only npubs the server owner added can print.' },
  { icon: LockKeyholeIcon, text: 'Documents travel end-to-end encrypted over Nostr.' },
  { icon: PrinterIcon, text: 'The print server opens no ports to the internet.' },
];

/** The app's front door when nobody is signed in. */
export function SignInScreen() {
  return (
    <div className="mx-auto grid w-full max-w-5xl gap-8 px-4 py-8 md:grid-cols-[1fr_minmax(0,26rem)] md:items-center md:py-16">
      <div className="flex flex-col gap-5">
        <LogoMark className="size-14" />
        <h1 className="text-3xl font-semibold text-balance md:text-4xl">Sign in to start printing</h1>
        <p className="max-w-md text-muted-foreground">
          Print Portal sends documents to a printer you trust. Sign in with your Nostr account; your signer only signs a
          short login proof.
        </p>
        <ul className="flex flex-col gap-3">
          {points.map(({ icon: Icon, text }) => (
            <li key={text} className="flex items-center gap-3 text-sm">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-accent text-accent-foreground">
                <Icon className="size-4" aria-hidden />
              </span>
              {text}
            </li>
          ))}
        </ul>
        <InkDots />
      </div>
      <section className="paper p-5 sm:p-6" aria-labelledby="sign-in-heading">
        <h2 id="sign-in-heading" className="mb-4 text-xl font-semibold">
          Sign in with Nostr
        </h2>
        <SignInPanel onDone={() => {}} />
      </section>
    </div>
  );
}
