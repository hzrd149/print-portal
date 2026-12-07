import { ChevronDownIcon } from 'lucide-react';
import { Section } from './Section';

const FAQ = [
  {
    q: 'Do I need to open a port, a VPN or a domain?',
    a: 'No. The server connects out to Nostr relays and waits for encrypted requests there, so it works behind any home router or office firewall. It never serves HTTP.',
  },
  {
    q: 'Who can print on my printer?',
    a: 'Only the npubs the owner adds, only on the printers each one is granted, and only up to their daily quota. The owner can disable or remove an account at any time, and every change lands in the audit log.',
  },
  {
    q: 'Can the relays read my documents?',
    a: "No. Requests are NIP-44 encrypted and gift wrapped to the server, and they come from a throwaway session key. Relays see sealed events, their size and their timing, but not the document, the settings or the filename. In this app and its VR station the login proof is sealed too; the napplet publishes it to the server's relays, which reveals that your npub uses that server.",
  },
  {
    q: 'What can I print?',
    a: 'PDF always, plus JPEG, PNG, GIF, TIFF, PostScript and plain text on printers whose CUPS queue accepts them. Files up to 2 MiB go straight to the server; bigger ones (up to 50 MiB by default) are encrypted and passed through a Blossom file host.',
  },
  {
    q: 'Can I print from my word processor or browser?',
    a: 'On Linux, yes: run the gateway. It adds your Print Portal printers to the computer’s CUPS, so any app can print to them from its usual print dialog. The gateway signs in with its own account, which the server’s owner adds like any other. It does not run on macOS or Windows yet; there, print from this web app.',
  },
  {
    q: 'What do I need to sign in?',
    a: 'A Nostr account. Use a browser extension, a signer app through Nostr Connect (scan a QR code or paste a bunker link), or a private key. Your key signs a short login proof (plus an upload authorization for files over 2 MiB, which the file host sees) and is never sent anywhere.',
  },
  {
    q: 'What happens when the server restarts?',
    a: 'Sessions live in memory, so everyone is signed out. The app signs you in again the next time you use it (your signer may ask you to approve). Jobs already handed to the printer are not affected.',
  },
  {
    q: 'Is it free?',
    a: 'Yes. Print Portal is open source under the MIT license. Run it on your own hardware; there is no service to sign up for.',
  },
];

export function FaqSection() {
  return (
    <Section id="faq" eyebrow="FAQ" title="Questions, answered" className="bg-secondary/40">
      <div className="mx-auto flex max-w-3xl flex-col gap-3">
        {FAQ.map(({ q, a }) => (
          <details key={q} className="paper group p-0 [&_summary::-webkit-details-marker]:hidden">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-4 rounded-2xl px-5 py-4 font-heading text-lg font-semibold outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
              {q}
              <ChevronDownIcon
                className="size-5 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
                aria-hidden
              />
            </summary>
            <p className="px-5 pb-5 text-muted-foreground">{a}</p>
          </details>
        ))}
      </div>
    </Section>
  );
}
