import { useState } from 'react';
import { Link } from 'react-router-dom';
import { parcelsAtLocation, type ParcelLocationMatch } from '../lib/parcel';
import { googleMapsLink } from './Maps';
import { Notice } from './ui';

type Position = { latitude: number; longitude: number; accuracy: number };

const LOCATION_ERRORS: Record<number, string> = {
  1: 'Location access was denied. Allow it in your browser settings and try again.',
  2: 'Your device could not determine its location. Check that location services are on and try again.',
  3: 'Finding your location took too long. Try again from an open area.',
};

export function FindLandLocation() {
  const [position, setPosition] = useState<Position | null>(null);
  const [matches, setMatches] = useState<ParcelLocationMatch[]>([]);
  const [busy, setBusy] = useState(false);
  const [locationError, setLocationError] = useState('');
  const [lookupFailed, setLookupFailed] = useState(false);

  function useCurrentLocation() {
    setLocationError('');
    if (!navigator.geolocation) {
      setLocationError('Your browser does not support location access on this page.');
      return;
    }

    setBusy(true);
    setPosition(null);
    setMatches([]);
    setLookupFailed(false);
    navigator.geolocation.getCurrentPosition(async ({ coords }) => {
      const { latitude, longitude, accuracy } = coords;
      setPosition({ latitude, longitude, accuracy });
      try {
        setMatches(await parcelsAtLocation(latitude, longitude));
      } catch {
        setLookupFailed(true);
      } finally {
        setBusy(false);
      }
    }, (error) => {
      setLocationError(LOCATION_ERRORS[error.code] || 'Your location could not be read.');
      setBusy(false);
    }, { enableHighAccuracy: true, timeout: 15_000, maximumAge: 0 });
  }

  return (
    <div className="stack-s">
      <div className="row">
        <button className="btn" type="button" disabled={busy} onClick={useCurrentLocation}>
          {busy ? 'Checking your location…' : 'Use current location'}
        </button>
        {position && (
          <a className="btn" href={googleMapsLink(position.latitude, position.longitude)}
            target="_blank" rel="noopener noreferrer">Open in Google Maps</a>
        )}
      </div>
      {locationError && <Notice kind="warn">{locationError}</Notice>}
      {position && (
        <section className="panel stack-s" aria-label="Current location">
          <h2>Current location</h2>
          <dl className="kv">
            <dt>Latitude</dt><dd>{position.latitude.toFixed(6)}</dd>
            <dt>Longitude</dt><dd>{position.longitude.toFixed(6)}</dd>
            <dt>Device accuracy</dt><dd>About {Math.ceil(position.accuracy)} m</dd>
          </dl>
          {busy ? <p role="status">Checking for a mapped plot…</p> : lookupFailed ? (
            <Notice kind="warn">Survey lookup is temporarily unavailable. The coordinates and Google Maps link are ready.</Notice>
          ) : matches.length ? (
            <>
              <h3>{matches.length === 1 ? 'Mapped survey match' : 'Overlapping mapped survey matches'}</h3>
              <ul>{matches.map((match) => (
                <li key={match.property_id}>
                  Survey {match.survey_number} · {match.village}, {match.mandal}, {match.district} ·{' '}
                  <Link to={`/property/${match.property_id}`}>{match.title}</Link>
                </li>
              ))}</ul>
              <small>Matches use your estimated GPS point and reviewer-mapped boundaries. Check Bhu Naksha if you are near a plot edge.</small>
            </>
          ) : <p>No reviewed plot boundary in DigiDecide matches this point. Use Official parcel lookup to check the government map.</p>}
        </section>
      )}
    </div>
  );
}
