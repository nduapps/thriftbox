// Opens the app in the right language: the words first, then the app itself.
import { startLanguage } from './i18n.js';
startLanguage().then(() => import('./app.js'));
