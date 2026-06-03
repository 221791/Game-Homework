import { useCallback, useEffect, useRef, useState } from 'react';
import tetrisEngine from 'tetris-engine';
import {
  BOARD_HEIGHT,
  BOARD_WIDTH,
  calculateLevel,
  calculateScore,
  emptyBoard,
  hardDropEngine,
} from './tetrisCore';

const Engine = tetrisEngine.Engine || tetrisEngine.default?.Engine;

export function useSoloTetrisSession({ startLevel = 1, onGameOver }) {
  const [board, setBoard] = useState(emptyBoard);
  const [gameState, setGameState] = useState({ gameStatus: 0, statistic: {}, nextShape: {} });
  const [hasEngine, setHasEngine] = useState(false);
  const engineRef = useRef(null);
  const savedRef = useRef(false);
  const startedAtRef = useRef(0);
  const onGameOverRef = useRef(onGameOver);

  useEffect(() => {
    onGameOverRef.current = onGameOver;
  }, [onGameOver]);

  const statistic = gameState.statistic || {};
  const lines = statistic.countLinesReduced || 0;
  const level = calculateLevel(startLevel, lines);
  const score = calculateScore(statistic, level);
  const isRunning = gameState.gameStatus === 1;

  const createGame = useCallback(() => {
    savedRef.current = false;
    startedAtRef.current = Date.now();

    const nextEngine = new Engine(BOARD_WIDTH, BOARD_HEIGHT, (state) => {
      setBoard(state.body);
      setGameState(state);

      if (state.gameStatus === 3 && !savedRef.current) {
        savedRef.current = true;
        const finalLines = state.statistic?.countLinesReduced || 0;
        const finalLevel = calculateLevel(startLevel, finalLines);
        const finalScore = calculateScore(state.statistic, finalLevel);
        const durationSeconds = Math.floor((Date.now() - startedAtRef.current) / 1000);

        onGameOverRef.current?.({
          state,
          score: finalScore,
          lines: finalLines,
          level: finalLevel,
          durationSeconds,
        });
      }
    });

    engineRef.current = nextEngine;
    setHasEngine(true);
    nextEngine.start();

    let snapshot = nextEngine.state;
    let guard = 0;
    while (
      guard < 3
      && !snapshot.body.some((row) => row.some((cell) => cell.val === 1))
    ) {
      nextEngine.moveDown();
      snapshot = nextEngine.state;
      guard += 1;
    }

    // tetris-engine does not emit a render tick on start(), so we sync once manually.
    setBoard(snapshot.body);
    setGameState(snapshot);
  }, [startLevel]);

  const togglePause = useCallback(() => {
    if (!engineRef.current) return;

    if (gameState.gameStatus === 1) {
      engineRef.current.pause();
      setGameState(engineRef.current.state);
    } else if (gameState.gameStatus === 2) {
      engineRef.current.start();
      setGameState(engineRef.current.state);
    }
  }, [gameState.gameStatus]);

  const rotate = useCallback(() => {
    engineRef.current?.rotate();
  }, []);

  const moveDown = useCallback(() => {
    engineRef.current?.moveDown();
  }, []);

  const hardDrop = useCallback(() => {
    hardDropEngine(engineRef.current);
    if (engineRef.current) {
      setBoard(engineRef.current.state.body);
      setGameState(engineRef.current.state);
    }
  }, []);

  useEffect(() => {
    if (!isRunning) return undefined;
    const speed = Math.max(120, 760 - ((level - 1) * 55));
    const timer = window.setInterval(() => engineRef.current?.moveDown(), speed);
    return () => window.clearInterval(timer);
  }, [isRunning, level]);

  useEffect(() => {
    function onKeyDown(event) {
      if (!engineRef.current || ![1, 2].includes(gameState.gameStatus)) return;

      const actions = {
        ArrowLeft: () => engineRef.current.moveLeft(),
        ArrowRight: () => engineRef.current.moveRight(),
        ArrowDown: () => engineRef.current.moveDown(),
        ArrowUp: () => engineRef.current.rotate(),
        Space: hardDrop,
      };

      if (actions[event.code]) {
        event.preventDefault();
        actions[event.code]();
      }
    }

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [gameState.gameStatus, hardDrop, togglePause]);

  return {
    board,
    gameState,
    hasEngine,
    isRunning,
    level,
    lines,
    score,
    statistic,
    createGame,
    moveDown,
    hardDrop,
    rotate,
    togglePause,
  };
}
