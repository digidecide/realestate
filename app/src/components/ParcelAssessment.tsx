import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { latLng } from 'leaflet';
import { date, errText, fullRupees } from '../lib/format';
import {
  hasParcelReference, matchesParcel, nearbyListings, parcelFindings, parcelReference, parseBoundary,
  PARCEL_CHECKS, PARCEL_OUTCOMES, removeParcelFinding, saveParcelFinding,
  type Coordinate, type NearbyListing, type ParcelCategory, type ParcelFinding, type ParcelOutcome,
} from '../lib/parcel';
import type { Property } from '../lib/types';
import { ParcelBoundaryMap } from './Maps';
import { Notice, useAction } from './ui';

const categories = Object.keys(PARCEL_CHECKS) as ParcelCategory[];

function ParcelReference({ property }: { property: Property }) {
  return <p className="small">{property.district} district · {property.mandal} mandal · {property.village} village · Survey {property.survey_number}</p>;
}

function BoundaryDetails({ points }: { points: Coordinate[] }) {
  return (
    <div className="stack-s">
      <ParcelBoundaryMap points={points} />
      <details>
        <summary>Approximate side lengths from the mapped corners</summary>
        <ol>{points.map((point, i) => {
          const next = (i + 1) % points.length;
          const metres = latLng(point).distanceTo(latLng(points[next]));
          return <li key={i}>Corner {i + 1} to {next + 1} · {metres.toLocaleString('en-IN', { maximumFractionDigits: 1 })} m</li>;
        })}</ol>
      </details>
    </div>
  );
}

export function ParcelAssessment({ property }: { property: Property }) {
  const [findings, setFindings] = useState<ParcelFinding[]>([]);
  const [nearby, setNearby] = useState<NearbyListing[]>([]);
  const [findingsState, setFindingsState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [nearbyState, setNearbyState] = useState<'loading' | 'ready' | 'error'>('loading');
  const canFindNearby = property.listing_status === 'approved' && property.lat != null && property.lng != null;

  useEffect(() => {
    let active = true;
    parcelFindings(property.id).then((rows) => {
      if (!active) return;
      setFindings(rows);
      setFindingsState('ready');
    }).catch(() => { if (active) setFindingsState('error'); });
    if (canFindNearby) {
      nearbyListings(property.id).then((rows) => {
        if (!active) return;
        setNearby(rows);
        setNearbyState('ready');
      }).catch(() => { if (active) setNearbyState('error'); });
    }
    return () => { active = false; };
  }, [property.id, canFindNearby]);

  const completeReference = hasParcelReference(property);
  const byCategory = new Map(findings.filter((finding) => matchesParcel(finding, property))
    .map((finding) => [finding.category, finding]));

  return (
    <section className="stack" aria-labelledby="parcel-assessment">
      <h2 id="parcel-assessment">Parcel assessment</h2>
      {completeReference && <ParcelReference property={property} />}
      {!completeReference && <p>The listing needs a district, mandal, village and survey or subdivision number for the parcel assessment.</p>}
      {completeReference && findingsState === 'loading' && <p role="status">Loading parcel findings…</p>}
      {completeReference && findingsState === 'error' && <Notice kind="warn">Parcel findings are temporarily unavailable.</Notice>}
      {completeReference && findingsState === 'ready' && (
        <div className="panel flush">
          {categories.map((category) => {
            const finding = byCategory.get(category);
            return (
              <div className="item" key={category}>
                <h3>{PARCEL_CHECKS[category][0]}</h3>
                {finding ? <>
                  <small>{PARCEL_OUTCOMES[finding.outcome]} · Checked {date(finding.checked_on)}</small>
                  <p style={{ whiteSpace: 'pre-line' }}>{finding.summary}</p>
                  <small>Source · {finding.source}</small>
                  {finding.boundary && <BoundaryDetails points={finding.boundary} />}
                </> : <small>Awaiting a reviewer’s finding.</small>}
              </div>
            );
          })}
        </div>
      )}
      {canFindNearby && (
        <div className="stack-s">
          <h3>Nearby DigiDecide listings</h3>
          {nearbyState === 'loading' && <p role="status">Looking for nearby listings…</p>}
          {nearbyState === 'error' && <p>Nearby listings are temporarily unavailable.</p>}
          {nearbyState === 'ready' && (nearby.length ? (
            <ul>{nearby.map((listing) => (
              <li key={listing.id}>
                <Link to={`/property/${listing.id}`}>{listing.title}</Link> · {fullRupees(listing.price)} · {listing.distance_km.toFixed(1)} km straight-line distance
              </li>
            ))}</ul>
          ) : <p>No other listings with a map pin were found within 10 km.</p>)}
        </div>
      )}
    </section>
  );
}

function checkedToday() {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(new Date());
}

function FindingForm({ property, category, finding, onSave, onRemove }: {
  property: Property;
  category: ParcelCategory;
  finding?: ParcelFinding;
  onSave: (finding: ParcelFinding) => void;
  onRemove: (category: ParcelCategory) => void;
}) {
  const current = finding && matchesParcel(finding, property) ? finding : undefined;
  const [outcome, setOutcome] = useState<ParcelOutcome>(current?.outcome || 'documented');
  const [summary, setSummary] = useState(current?.summary || '');
  const [source, setSource] = useState(current?.source || '');
  const [checkedOn, setCheckedOn] = useState(current?.checked_on || checkedToday);
  const [corners, setCorners] = useState(current?.boundary?.map((point) => point.join(', ')).join('\n') || '');
  const [message, setMessage] = useState('');
  const action = useAction();

  function submit(event: FormEvent) {
    event.preventDefault();
    setMessage('');
    action.run(async () => {
      if (!summary.trim() || !source.trim()) throw new Error('Enter a finding and its source.');
      const updated: ParcelFinding = {
        ...parcelReference(property), property_id: property.id, category, outcome,
        summary: summary.trim(), source: source.trim(), checked_on: checkedOn,
        boundary: category === 'boundary' && outcome !== 'unavailable' ? parseBoundary(corners) : null,
      };
      await saveParcelFinding(updated);
      onSave(updated);
      setMessage('Finding saved.');
    });
  }

  return (
    <details className="panel">
      <summary>{PARCEL_CHECKS[category][0]} · {current ? PARCEL_OUTCOMES[current.outcome] : 'Awaiting review'}</summary>
      <form className="stack-s" onSubmit={submit}>
        <p className="small">{PARCEL_CHECKS[category][1]}</p>
        {finding && !current && <Notice kind="warn">The parcel reference changed. Check the new parcel before saving a replacement.</Notice>}
        <div className="grid2">
          <label>Result
            <select value={outcome} onChange={(event) => setOutcome(event.target.value as ParcelOutcome)}>
              {Object.entries(PARCEL_OUTCOMES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label>Checked on<input type="date" required value={checkedOn} max={checkedToday()} onChange={(event) => setCheckedOn(event.target.value)} /></label>
        </div>
        <label>Public finding<textarea required maxLength={1600} value={summary} onChange={(event) => setSummary(event.target.value)} /></label>
        <label>Public source or reference<input required maxLength={200} value={source} onChange={(event) => setSource(event.target.value)} /></label>
        {category === 'boundary' && outcome !== 'unavailable' && (
          <label>Mapped corners, optional
            <textarea value={corners} maxLength={6000} onChange={(event) => setCorners(event.target.value)}
              placeholder="One latitude, longitude pair per line in boundary order" />
          </label>
        )}
        {action.error && <Notice kind="error">{action.error}</Notice>}
        {message && <Notice kind="ok">{message}</Notice>}
        <div className="row">
          <button className="btn primary" disabled={action.busy}>Save finding</button>
          {finding && <button type="button" className="btn" disabled={action.busy} onClick={() => {
            if (!window.confirm('Remove this parcel finding from the assessment?')) return;
            setMessage('');
            action.run(async () => {
              await removeParcelFinding(finding);
              onRemove(category);
              setMessage('Finding removed.');
            });
          }}>Remove finding</button>}
        </div>
      </form>
    </details>
  );
}

export function ParcelAssessmentEditor({ property }: { property: Property }) {
  const [findings, setFindings] = useState<ParcelFinding[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    parcelFindings(property.id).then((rows) => { if (active) setFindings(rows); })
      .catch((reason) => { if (active) setError(errText(reason)); });
    return () => { active = false; };
  }, [property.id]);

  return (
    <section className="stack">
      <h2>Parcel assessment</h2>
      {!hasParcelReference(property) ? <p>Ask the seller to complete the district, mandal, village and survey number before entering findings.</p> : <>
        <ParcelReference property={property} />
        <p>Findings for this parcel appear on the approved listing. Keep names, personal identifiers and private document links out of public fields.</p>
        {error && <Notice kind="error">{error}</Notice>}
        {!findings && !error && <p role="status">Loading parcel findings…</p>}
        {findings && categories.map((category) => (
          <FindingForm key={category} property={property} category={category}
            finding={findings.find((row) => row.category === category)}
            onSave={(row) => setFindings((existing) => [...(existing || []).filter((other) => other.category !== row.category), row])}
            onRemove={(removed) => setFindings((existing) => (existing || []).filter((row) => row.category !== removed))}
          />
        ))}
      </>}
    </section>
  );
}
