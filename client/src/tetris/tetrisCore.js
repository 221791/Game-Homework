export const BOARD_WIDTH = 10;
export const BOARD_HEIGHT = 20;

export const STATUS_LABEL = {
  0: '未开始',
  1: '进行中',
  2: '已暂停',
  3: '已结束',
};

export function emptyBoard() {
  return Array.from({ length: BOARD_HEIGHT }, () => (
    Array.from({ length: BOARD_WIDTH }, () => ({ val: 0, cssClasses: [] }))
  ));
}

export function calculateLevel(startLevel = 1, lines = 0) {
  return Math.min(20, Number(startLevel || 1) + Math.floor(lines / 5));
}

export function calculateScore(statistic = {}, level = 1) {
  const lines = statistic.countLinesReduced || 0;
  const pieces = statistic.countShapesFalled || 0;
  const doubles = statistic.countDoubleLinesReduced || 0;
  const triples = statistic.countTrippleLinesReduced || 0;
  const quads = statistic.countQuadrupleLinesReduced || 0;

  return (lines * 120 * level) + (pieces * 7) + (doubles * 90) + (triples * 180) + (quads * 520);
}

export function formatClock(seconds) {
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return `${minutes}:${String(rest).padStart(2, '0')}`;
}

export function hardDropEngine(engine) {
  if (!engine || engine.state?.gameStatus !== 1) return;

  const initialCount = engine.state?.statistic?.countShapesFalled ?? 0;
  const initialShape = engine.state?.shapeName;
  let guard = 0;

  while (guard < BOARD_HEIGHT * 3) {
    engine.moveDown();
    const nextState = engine.state;
    const nextCount = nextState?.statistic?.countShapesFalled ?? 0;

    if (
      nextState?.gameStatus === 3
      || nextCount > initialCount
      || nextState?.shapeName !== initialShape
    ) {
      break;
    }

    guard += 1;
  }
}
