// v0.25.0 (M1) doors and openings of a wall, a length or a room that come off twice, or off more than there is: said over its
// figures, a click shows them on the drawing. In projects measured before too: no figure changes by itself.
import { useMemo } from 'react';
import { TIcon } from './ticons';
import { clashText, openingClashes } from '../../engine/qto/openclash';
import type { QtoModel, TItem } from '../../engine/qto/model';

export function OpeningNote({ model, it, onShow }: { model: QtoModel; it: TItem; onShow: (shape: string, ids: string[]) => void }) {
  const list = useMemo(() => openingClashes(model, it), [model, it]);
  if (!list.length) return null;
  return (
    <div className="warnbox" data-openclash><TIcon k="warn" /><div>
      {list.slice(0, 5).map((c) => <div key={c.k + c.ids[0]}><button type="button" className="linkbtn" title="Show them on the drawing" onClick={() => onShow(c.shape, c.ids)}>{clashText(model, c, model.openingsByShape.get(c.shape) ?? [])}</button></div>)}
      {list.length > 5 && <div>and {list.length - 5} more</div>}
    </div></div>
  );
}
