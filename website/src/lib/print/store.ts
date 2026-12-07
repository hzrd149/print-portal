// The app's one batch tray, recording sent jobs in the local library.
import { library } from '@/lib/library';
import { Tray } from './tray';

export const tray = new Tray(library);
