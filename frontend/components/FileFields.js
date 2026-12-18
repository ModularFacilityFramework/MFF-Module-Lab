// The attached-file rows of the equipment form. A chosen file is sent, and a
// marked file removed, when the form is saved; a cloud file is attached at once.
import React from 'react';
import { acceptFor, displayName } from './attachments';
import * as styles from './styles';

const NoHelpTip = ({ children }) => children || null;

const row = { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap', marginTop: '12px', fontSize: '13px' };
const name = { minWidth: '90px', fontSize: '12px', color: 'var(--ink-muted)' };

function FileFields({ coreApi, page, slots, item, chosen, removed, onChoose, onRemove, onKeep, onDownload, onBrowse, busy }) {
  const HelpTip = coreApi.ui.HelpTip || NoHelpTip;
  return (
    <div>
      {slots.map(({ slot, column, label }) => {
        const stored = item ? item[column] : null;
        const marked = !!(stored && removed[slot]);
        const picked = chosen[slot];
        const id = `lab-file-${slot}`;
        return (
          <div key={slot} style={row} role="group" aria-label={`${label} file`}>
            <label htmlFor={id} style={name}>
              <HelpTip module="lab" tab={page} tipKey={`${slot}_file`}>{label} file</HelpTip>
            </label>
            {stored && !marked && !picked && (
              <>
                <span>{displayName(stored)}</span>
                <button type="button" style={styles.secondaryButton} onClick={() => onDownload(item, slot, stored)}>Download</button>
                <button type="button" style={styles.dangerButton} onClick={() => onRemove(slot)}>Remove</button>
              </>
            )}
            {marked && !picked && (
              <>
                <span style={{ color: 'var(--status-warn)' }}>{displayName(stored)} will be removed when you save.</span>
                <button type="button" style={styles.secondaryButton} onClick={() => onKeep(slot)}>Keep</button>
              </>
            )}
            {picked && (
              <>
                <span style={{ color: 'var(--status-warn)' }}>
                  {picked.name} is sent when you save{stored ? `, replacing ${displayName(stored)}` : ''}. It is not kept if you leave this page.
                </span>
                <button type="button" style={styles.secondaryButton} onClick={() => onChoose(slot, null)}>Do not send</button>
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
              ? <button type="button" style={styles.secondaryButton} disabled={busy} onClick={() => onBrowse(slot)}>Cloud browse</button>
              : <span style={{ color: 'var(--ink-muted)', fontSize: '12px' }}>Save the item first to attach a cloud file.</span>}
          </div>
        );
      })}
    </div>
  );
}

export default FileFields;
