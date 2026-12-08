import { advance } from './steps';
import { mountModal } from './modal';

mountModal();
void advance(); // resumes a run after a full-page post-back; does nothing when no run is active
