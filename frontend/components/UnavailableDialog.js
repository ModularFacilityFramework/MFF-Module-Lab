// The popup for making an item unavailable for a while: start, end, reason, note.
// The form lives in the register's page state, so it comes back as it was left.
// Bookings already inside the period are kept; they are listed after saving.
import React, { useState } from 'react';

const REASONS = ['Maintenance', 'Training', 'Malfunctioning', 'Calibration', 'Repair', 'Other'];
const MAX_NOTE = 500;

const message = (error, fallback) =>
  (error && error.response && error.response.data && error.response.data.error) || fallback;

// What a saved draft must look like to be used again.
export const isUnavailableDraft = (saved) =>
  saved === null || !!(saved && typeof saved === 'object' && Number.isInteger(saved.id) && saved.values && typeof saved.values === 'object');

function UnavailableDialog({ coreApi, item, draft, setDraft, onClose, onSaved }) {
  const { api, dates } = coreApi;
  const { DateTimeInput, Dialog, HelpTip } = coreApi.ui;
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

  if (done) {
    return (
      <Dialog
        title="Unavailable period saved"
        onClose={onClose}
        width={520}
        actions={<button type="button" className="mff-btn mff-btn-primary" onClick={onClose}>Close</button>}
      >
        <div>
          {done.length === 1 ? 'This booking is' : 'These bookings are'} inside the period. {done.length === 1 ? 'It was' : 'They were'} kept; contact the {done.length === 1 ? 'person' : 'people'} if needed.
        </div>
        <ul>
          {done.map(booking => (
            <li key={booking.id}>{booking.userName}: {dates.formatDateTime(booking.startsAt)} to {dates.formatDateTime(booking.endsAt)}</li>
          ))}
        </ul>
      </Dialog>
    );
  }

  return (
    <Dialog
      title={`Make ${item.name} unavailable`}
      onClose={onClose}
      width={520}
      actions={(
        <>
          <button type="submit" form="lab-unavailable-form" className="mff-btn mff-btn-primary" disabled={busy || hasBadDate || incomplete}>{busy ? 'Saving...' : 'Save'}</button>
          <button type="button" className="mff-btn" onClick={onClose} disabled={busy}>Cancel</button>
        </>
      )}
    >
      <form id="lab-unavailable-form" onSubmit={save}>
        <div className="mff-field">
          <label htmlFor="lab-unavailable-start" className="mff-label">
            <HelpTip module="lab" tab="equipment" tipKey="unavailable_start">Start</HelpTip>
          </label>
          <DateTimeInput id="lab-unavailable-start" value={values.start} className="mff-input" onChange={(value, info) => setDate('start', value, info)} />
        </div>
        <div className="mff-field">
          <label htmlFor="lab-unavailable-end" className="mff-label">
            <HelpTip module="lab" tab="equipment" tipKey="unavailable_end">End</HelpTip>
          </label>
          <DateTimeInput id="lab-unavailable-end" value={values.end} min={values.start || undefined} className="mff-input" onChange={(value, info) => setDate('end', value, info)} />
        </div>
        <div className="mff-field">
          <label htmlFor="lab-unavailable-reason" className="mff-label">
            <HelpTip module="lab" tab="equipment" tipKey="unavailable_reason">Reason</HelpTip>
          </label>
          <select id="lab-unavailable-reason" value={values.reason} className="mff-input mff-input-block" onChange={event => set('reason', event.target.value)}>
            <option value="">Choose a reason</option>
            {REASONS.map(reason => <option key={reason} value={reason}>{reason}</option>)}
          </select>
        </div>
        <div className="mff-field">
          <label htmlFor="lab-unavailable-note" className="mff-label">
            <HelpTip module="lab" tab="equipment" tipKey="unavailable_note">
              Note{values.reason === 'Other' ? ' (needed for Other)' : ' (optional)'}
            </HelpTip>
          </label>
          <textarea
            id="lab-unavailable-note"
            rows={3}
            maxLength={MAX_NOTE}
            value={values.note}
            className="mff-input mff-input-block"
            onChange={event => set('note', event.target.value)}
          />
        </div>
        {error && <div className="mff-error" role="alert">{error}</div>}
      </form>
    </Dialog>
  );
}

export default UnavailableDialog;
