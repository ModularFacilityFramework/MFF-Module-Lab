// The attached-file rows of the equipment form. A chosen file is sent, and a
// marked file removed, when the form is saved; a cloud file is attached at once.
import React from 'react';
import { acceptFor, displayName } from './attachments';

const name = { minWidth: '90px' };

function FileFields({ coreApi, page, slots, item, chosen, removed, onChoose, onRemove, onKeep, onDownload, onBrowse, busy }) {
  const { HelpTip } = coreApi.ui;
  return (
    <div>
      {slots.map(({ slot, column, label }) => {
        const stored = item ? item[column] : null;
        const marked = !!(stored && removed[slot]);
        const picked = chosen[slot];
        const id = `lab-file-${slot}`;
        return (
          <div key={slot} className="mff-toolbar" role="group" aria-label={`${label} file`}>
            <label htmlFor={id} className="mff-label" style={name}>
              <HelpTip module="lab" tab={page} tipKey={`${slot}_file`}>{label} file</HelpTip>
            </label>
            {stored && !marked && !picked && (
              <>
                <span>{displayName(stored)}</span>
                <button type="button" className="mff-btn" onClick={() => onDownload(item, slot, stored)}>Download</button>
                <button type="button" className="mff-btn mff-btn-danger" onClick={() => onRemove(slot)}>Remove</button>
              </>
            )}
            {marked && !picked && (
              <>
                <span className="mff-warn-text">{displayName(stored)} will be removed when you save.</span>
                <button type="button" className="mff-btn" onClick={() => onKeep(slot)}>Keep</button>
              </>
            )}
            {picked && (
              <>
                <span className="mff-warn-text">
                  {picked.name} is sent when you save{stored ? `, replacing ${displayName(stored)}` : ''}. It is not kept if you leave this page.
                </span>
                <button type="button" className="mff-btn" onClick={() => onChoose(slot, null)}>Do not send</button>
              </>
            )}
            <input
              id={id}
              type="file"
              accept={acceptFor(slot)}
              // Emptied after each choice, so the same file can be chosen again.
              onChange={event => { const file = event.target.files[0]; event.target.value = ''; if (file) onChoose(slot, file); }}
            />
            {item
              ? <button type="button" className="mff-btn" disabled={busy} onClick={() => onBrowse(slot)}>Cloud browse</button>
              : <span className="mff-muted">Save the item first to attach a cloud file.</span>}
          </div>
        );
      })}
    </div>
  );
}

export default FileFields;
