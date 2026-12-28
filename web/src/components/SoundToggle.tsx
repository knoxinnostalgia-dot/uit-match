import { toggleSound, useSound } from '../sound';

export default function SoundToggle({ showStatus = false }: { showStatus?: boolean } = {}) {
  const enabled = useSound();
  if (!window.AudioContext) return null;
  return (
    <button type="button" className={'sound-toggle' + (showStatus ? ' with-status' : '')} onClick={toggleSound} aria-pressed={enabled}
      title={enabled ? 'Mute sound effects' : 'Enable sound effects'} aria-label="Sound effects">
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M3 9h4l5-4v14l-5-4H3z" />
        {enabled ? <path d="M15.5 9a5 5 0 0 1 0 6M18 6a8.4 8.4 0 0 1 0 12" /> :
          <path d="m16 10 4.5 4.5m0-4.5L16 14.5" />}
      </svg>
      {showStatus && <span>{enabled ? 'Sound on' : 'Sound off'}</span>}
    </button>
  );
}
