// The popup for making an item unavailable for a while: start, end, reason, note.
// The form lives in the register's page state, so it comes back as it was left.
// Bookings already inside the period are kept; they are listed after saving.
import React, { useState } from 'react';
import * as styles from './styles';

const REASONS = ['Maintenance', 'Training', 'Malfunctioning', 'Calibration', 'Repair', 'Other'];
const MAX_NOTE = 500;

const message = (error, fallback) =>
  (error && error.response && error.response.data && error.response.data.error) || fallback;

// What a saved draft must look like to be used again.
export const isUnavailableDraft = (saved) =>
  saved === null || !!(saved && typeof saved === 'object' && Number.isInteger(saved.id) && saved.values && typeof saved.values === 'object');

const field = { marginTop: '12px' };

function UnavailableDialog({ coreApi, item, draft, setDraft, onClose, onSaved }) {
  const { api, dates } = coreApi;
  const { DateTimeInput } = coreApi.ui;
  const { values, done } = draft;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Date boxes holding text that is not a date: saving then would lose what was typed.
  const [badDates, setBadDates] = useState({});
  const hasBadDate = Object.values(badDates).some(Boolean);

  const set = (key, value) => setDraft(open => (open ? { ...open, values: { ...open.values, [key]: value } } : open));

  function setDate(key, value, info) {
    setBadDates(previous => ({ ...previous, [key]: value === '' && !!info && info.text.trim() !== '' }));
    if (!(value === '' && info && info.text.trim() !== '')) set(key, value);
  }

  const reasonNeedsNote = values.reason === 'Other' && values.note.trim() === '';
  const incomplete = !values.start || !values.end || !values.reason || reasonNeedsNote;

  async function save(event) {
    event.preventDefault();
    if (busy || hasBadDate || incomplete) return;
    setBusy(true);
    setError('');
    try {
      // The boxes give the user's own time; Bookings is sent the moment in UTC.
      const response = await api.post(`/lab/equipment/${item.id}/unavailable`, {
        start: new Date(values.start).toISOString(),
        end: new Date(values.end).toISOString(),
        reason: values.reason,
        note: values.note
      });
      const affected = response.data.affected || [];
      await onSaved();
      if (affected.length === 0) onClose();
      else setDraft(open => (open ? { ...open, done: affected } : open));
    } catch (err) {
      setError(message(err, 'It could not be saved.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mff-dialog-backdrop">
      <div className="mff-dialog" role="dialog" aria-modal="true" aria-label={`Make ${item.name} unavailable`}>
        <div className="mff-dialog-head">
          <strong>{done ? 'Unavailable period saved' : `Make ${item.name} unavailable`}</strong>
        </div>
        {done ? (
          <div className="mff-dialog-body">
            <div>
              {done.length === 1 ? 'This booking is' : 'These bookings are'} inside the period. {done.length === 1 ? 'It was' : 'They were'} kept; contact the {done.length === 1 ? 'person' : 'people'} if needed.
            </div>
            <ul>
              {done.map(booking => (
                <li key={booking.id}>{booking.userName}: {dates.formatDateTime(booking.startsAt)} to {dates.formatDateTime(booking.endsAt)}</li>
              ))}
            </ul>
            <div className="mff-dialog-foot">
              <button type="button" className="mff-btn mff-btn-primary" onClick={onClose}>Close</button>
            </div>
          </div>
        ) : (
          <form className="mff-dialog-body" onSubmit={save}>
            <div>
              <label htmlFor="lab-unavailable-start" style={styles.fieldLabel}>Start</label>
              <DateTimeInput id="lab-unavailable-start" value={values.start} style={styles.input} onChange={(value, info) => setDate('start', value, info)} />
            </div>
            <div style={field}>
              <label htmlFor="lab-unavailable-end" style={styles.fieldLabel}>End</label>
              <DateTimeInput id="lab-unavailable-end" value={values.end} min={values.start || undefined} style={styles.input} onChange={(value, info) => setDate('end', value, info)} />
            </div>
            <div style={field}>
              <label htmlFor="lab-unavailable-reason" style={styles.fieldLabel}>Reason</label>
              <select id="lab-unavailable-reason" value={values.reason} style={styles.input} onChange={event => set('reason', event.target.value)}>
                <option value="">Choose a reason</option>
                {REASONS.map(reason => <option key={reason} value={reason}>{reason}</option>)}
              </select>
            </div>
            <div style={field}>
              <label htmlFor="lab-unavailable-note" style={styles.fieldLabel}>
                Note{values.reason === 'Other' ? ' (needed for Other)' : ' (optional)'}
              </label>
              <textarea
                id="lab-unavailable-note"
                rows={3}
                maxLength={MAX_NOTE}
                value={values.note}
                style={styles.input}
                onChange={event => set('note', event.target.value)}
              />
            </div>
            {error && <div style={styles.errorText} role="alert">{error}</div>}
            <div className="mff-dialog-foot" style={{ ...field, display: 'flex', gap: '8px' }}>
              <button type="submit" className="mff-btn mff-btn-primary" disabled={busy || hasBadDate || incomplete}>{busy ? 'Saving...' : 'Save'}</button>
              <button type="button" className="mff-btn" onClick={onClose} disabled={busy}>Cancel</button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

export default UnavailableDialog;
