// Sign in by showing a bunker:// QR code from a phone to the headset's
// cameras (Quest 3 and 3S expose the passthrough cameras to the browser), so
// nobody has to type a bunker link in VR.
import { useEffect, useRef, useState } from 'react';
import { ScanLineIcon } from 'lucide-react';
import { useAccountManager } from 'applesauce-react/hooks';
import { loginBunker } from '@print-portal/client/nostr';
import { errorText } from '@print-portal/client/jobs';
import { Button } from '@/components/ui/button';
import { cameraAvailable, parseBunkerScan, startScanner, type Scanner } from './scanner';

export function ScanBunkerLogin() {
  const accounts = useAccountManager();
  const [scan, setScan] = useState<Scanner<string>>();
  const [status, setStatus] = useState<{ text: string; error?: boolean }>();
  const slot = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!scan) return;
    slot.current?.append(scan.video);
    return () => scan.stop();
  }, [scan]);

  if (!cameraAvailable()) return null;

  const start = () => {
    const next = startScanner(parseBunkerScan, (e) => setStatus({ text: errorText(e), error: true }));
    setScan(next);
    setStatus({ text: 'Starting the camera…' });
    next.video.addEventListener('playing', () => setStatus(undefined), { once: true });
    next.result.then(
      (uri) => {
        setScan(undefined);
        setStatus({ text: 'Bunker code read. Approve the connection in your signer…' });
        loginBunker(accounts, uri).then(
          () => setStatus(undefined),
          (e: unknown) => setStatus({ text: errorText(e), error: true }),
        );
      },
      (e: unknown) => {
        setScan(undefined);
        if (!/cancelled/i.test(errorText(e))) setStatus({ text: errorText(e), error: true });
      },
    );
  };

  return (
    <div className="flex flex-col gap-2">
      {scan ? (
        <>
          <div ref={slot} className="vr-viewfinder" />
          <p className="vr-note">
            Hold your phone&apos;s bunker:// QR code in front of the headset, about an arm&apos;s length away.
          </p>
          <Button variant="outline" onClick={() => setScan(undefined)}>
            Cancel
          </Button>
        </>
      ) : (
        <>
          <Button variant="outline" onClick={start}>
            <ScanLineIcon />
            Scan a bunker QR with the camera
          </Button>
          <p className="vr-note">
            Make a bunker:// link in your phone&apos;s signer app (Amber, nsec.app, …) and show its QR code to this
            device&apos;s camera. Your key stays on the phone.
          </p>
        </>
      )}
      {status && (
        <p className={status.error ? 'vr-status error' : 'vr-status'} role="status">
          {status.text}
        </p>
      )}
    </div>
  );
}
