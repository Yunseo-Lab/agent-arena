import type { GameMove, Stone } from '../src/lib/game/types';
import { BOARD_COLUMNS } from '../src/lib/game/rules';
export function OmokBoard({ board, lastMove, onSelect, selected }: { board: Stone[][]; lastMove?: GameMove; onSelect?: (coord: string) => void; selected?: string }) {
  return <div className="board-shell mx-auto w-full max-w-[660px] p-2 sm:p-4">
    <table className="omok-board" aria-label="15 곱하기 15 오목판">
      <thead><tr><th aria-label="행과 열" />{Array.from(BOARD_COLUMNS).map((column) => <th scope="col" key={column}>{column}</th>)}</tr></thead>
      <tbody>{board.map((row, r) => <tr key={r}><th scope="row">{r + 1}</th>{row.map((stone, c) => {
        const coord = `${BOARD_COLUMNS[c]}${r + 1}`; const last = lastMove?.row === r && lastMove?.col === c;
        return <td key={c}><button type="button" className={`omok-cell ${selected === coord ? 'omok-selected' : ''}`} disabled={!onSelect || Boolean(stone)} onClick={() => onSelect?.(coord)} aria-label={`${coord}: ${stone === 1 ? '흑' : stone === 2 ? '백' : '빈 자리'}${last ? ', 마지막 수' : ''}`}>
          {stone ? <span className={`omok-stone ${stone === 1 ? 'omok-black' : 'omok-white'} ${last ? 'omok-last' : ''}`} /> : [3, 7, 11].includes(r) && [3, 7, 11].includes(c) ? <span className="omok-star" /> : null}
        </button></td>;
      })}</tr>)}</tbody>
    </table>
  </div>;
}
