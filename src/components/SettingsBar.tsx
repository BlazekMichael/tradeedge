'use client';

import { JERSEYS, jerseyById, nextJersey } from './field/jerseys';
import { usePrefs } from './PrefsProvider';

/** Footer controls: sound on/off and the colour of the two players on the field. */
export default function SettingsBar() {
  const { sound, jersey, setSound, setJersey } = usePrefs();
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2" role="group" aria-label="Display settings">
      <button type="button" className="pixel-btn-ghost" aria-pressed={sound} onClick={() => setSound(!sound)}>
        Sound: {sound ? 'On' : 'Off'}
      </button>
      <button type="button" className="pixel-btn-ghost" title={`${JERSEYS.length} jersey sets`} onClick={() => setJersey(nextJersey(jersey))}>
        Jerseys: {jerseyById(jersey).label}
      </button>
    </div>
  );
}
