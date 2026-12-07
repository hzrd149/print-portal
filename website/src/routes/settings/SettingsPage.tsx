import { DatabaseIcon, PaletteIcon } from 'lucide-react';
import { Page, PageHeader } from '@/components/app/PageHeader';
import { ThemeSegments } from '@/components/theme/ThemeToggle';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export function SettingsPage() {
  return (
    <Page className="max-w-3xl">
      <PageHeader title="Settings" description="Preferences for this browser." />
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <PaletteIcon className="size-5 text-primary" aria-hidden />
            Appearance
          </CardTitle>
          <CardDescription>Follow your system, or pick light or dark.</CardDescription>
        </CardHeader>
        <CardContent>
          <ThemeSegments />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <DatabaseIcon className="size-5 text-primary" aria-hidden />
            Local data
          </CardTitle>
          <CardDescription>
            Keeping printed files and their names in this browser, so you can reprint them, is coming soon. It will be
            opt-in, with a size cap and a button to forget everything.
          </CardDescription>
        </CardHeader>
      </Card>
    </Page>
  );
}
