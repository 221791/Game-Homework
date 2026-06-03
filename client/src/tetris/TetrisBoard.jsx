export function TetrisBoard({ board, theme }) {
  return (
    <div className={`tetris-board ${theme}`}>
      {board.flatMap((row, rowIndex) => row.map((cell, colIndex) => {
        const names = (cell.cssClasses || []).filter(Boolean).join(' ');
        return (
          <span
            key={`${rowIndex}-${colIndex}`}
            className={`cell ${cell.val ? 'filled' : ''} ${names}`}
          />
        );
      }))}
    </div>
  );
}

export function NextShape({ shape }) {
  const cells = shape?.body || [];

  return (
    <div className="next-shape">
      {Array.from({ length: 25 }).map((_, index) => {
        const row = Math.floor(index / 5);
        const col = index % 5;
        const active = cells[row]?.[col];
        return <span key={index} className={active ? `active ${shape.name}` : ''} />;
      })}
    </div>
  );
}
