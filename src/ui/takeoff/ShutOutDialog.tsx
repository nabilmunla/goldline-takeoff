// v0.25.3 asked before the first change in a project that versions before 0.25 would count wrongly: they can only look at the
// project from then on.
import { Modal } from './Dialogs';

export function ShutOutDialog({ onClose, onGo, onVoid }: { onClose: () => void; onGo: () => void; /** a cut-out: without its sides, which every version counts */ onVoid?: () => void }) {
  return (
    <Modal title="This needs version 0.25 on every PC" onClose={onClose}>
      <p>A PC still on 0.24 or older would count this wrongly, so it can only look at this project until it is updated. Asked once for this project.</p>
      {onVoid && <p>It is the sides of the column that count as wall. Cut out as a void, nothing changes for the older PCs.</p>}
      <div className="actions">
        <button className="btn ghost" data-shutno onClick={onClose}>Cancel</button>
        {onVoid && <button className="btn" data-shutvoid onClick={onVoid}>Cut out as a void</button>}
        <button className="btn primary" data-shutgo autoFocus onClick={onGo}>Go on</button>
      </div>
    </Modal>
  );
}
