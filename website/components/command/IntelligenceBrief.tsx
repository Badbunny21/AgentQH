'use client';

import { MEASURES, readMeasure, type FloorScope, type MeasureId } from '@/lib/commandCenter/model';

export function IntelligenceBrief({
  scope,
  measureId,
  onMeasure,
}: {
  scope: FloorScope;
  measureId: MeasureId;
  onMeasure: (measureId: MeasureId) => void;
}) {
  const current = readMeasure(measureId, scope);
  return (
    <div className="cc-brief">
      <nav className="cc-index" aria-label="Business measures">
        {MEASURES.map(id => {
          const measure = readMeasure(id, scope);
          const tag = measure.availability === 'unavailable' ? 'Not recorded' : measure.availability === 'empty' ? 'Empty' : 'Sample count';
          return (
            <button key={id} type="button" aria-pressed={id === measureId} onClick={() => onMeasure(id)}>
              <span>{measure.title}</span>
              <em>{tag}</em>
            </button>
          );
        })}
      </nav>
      <article className="cc-brief-body" aria-labelledby="measure-title">
        <p className="cc-kicker">{current.kicker}</p>
        <h1 id="measure-title">{current.title}</h1>
        <p className="cc-lead">{current.explanation}</p>
        {current.figure ? <p className="cc-figure">{current.figure}</p> : <p className="cc-unavail">Nothing is estimated for this measure.</p>}
        {current.rows.length > 0 ? (
          <>
            <h2>Rows behind this count</h2>
            <ul className="cc-ledger">
              {current.rows.map(row => (
                <li key={row.id}>
                  <strong>{row.label}</strong>
                  <span>{row.meta}</span>
                </li>
              ))}
            </ul>
          </>
        ) : null}
        <p className="cc-quiet">Organization, workspace, and department filters apply here. Switching back to the map keeps the same scope.</p>
      </article>
    </div>
  );
}
