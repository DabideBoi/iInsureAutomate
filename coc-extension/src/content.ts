import { advance } from './steps';
import { mountModal } from './modal';

// The COC the page opens in a new tab (/iWrite/printCoc) gets a copy of sessionStorage: it must never resume the run.
if (location.pathname !== '/iWrite/printCoc') {
  mountModal();
  void advance(); // resumes a run after a full-page post-back; does nothing when no run is active
}
