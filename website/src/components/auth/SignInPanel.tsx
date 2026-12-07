import { KeyRoundIcon, PuzzleIcon, SmartphoneIcon } from 'lucide-react';
import { useAccounts } from 'applesauce-react/hooks';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { AccountList } from './AccountList';
import { ExtensionLogin } from './ExtensionLogin';
import { KeyLogin } from './KeyLogin';
import { NostrConnectLogin } from './NostrConnectLogin';

const hasExtension = () => typeof window !== 'undefined' && 'nostr' in window;

/** Saved accounts plus every way to add one. Used by the dialog and the full-page sign-in screen. */
export function SignInPanel({ onDone }: { onDone: () => void }) {
  const accounts = useAccounts();
  return (
    <div className="flex flex-col gap-5">
      {accounts.length > 0 && (
        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-medium text-muted-foreground">Signed in on this browser</h3>
          <AccountList onPick={onDone} />
        </section>
      )}
      <section className="flex flex-col gap-3">
        {accounts.length > 0 && <h3 className="text-sm font-medium text-muted-foreground">Add an account</h3>}
        <Tabs defaultValue={hasExtension() ? 'extension' : 'connect'}>
          <TabsList className="w-full">
            <TabsTrigger value="extension">
              <PuzzleIcon />
              Extension
            </TabsTrigger>
            <TabsTrigger value="connect">
              <SmartphoneIcon />
              Signer app
            </TabsTrigger>
            <TabsTrigger value="key">
              <KeyRoundIcon />
              Key
            </TabsTrigger>
          </TabsList>
          <TabsContent value="extension" className="pt-3">
            <ExtensionLogin onDone={onDone} />
          </TabsContent>
          <TabsContent value="connect" className="pt-3">
            <NostrConnectLogin onDone={onDone} />
          </TabsContent>
          <TabsContent value="key" className="pt-3">
            <KeyLogin onDone={onDone} />
          </TabsContent>
        </Tabs>
      </section>
    </div>
  );
}
