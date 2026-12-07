// The app's one batch tray, recording sent jobs in the local library and
// freeing a document's parsed PDF when it leaves the tray.
import { library } from '@/lib/library';
import { closePdf } from './pdf';
import { Tray } from './tray';

export const tray = new Tray({ library, release: closePdf });
