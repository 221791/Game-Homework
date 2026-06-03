import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowDownToLine,
  BarChart3,
  BookOpen,
  Boxes,
  ChevronRight,
  CirclePlay,
  Crown,
  Gamepad2,
  Joystick,
  Library,
  Lock,
  LogOut,
  Medal,
  Pause,
  RotateCw,
  Save,
  Settings,
  Square,
  Swords,
  Timer,
  Trophy,
  UserRound,
  Wifi,
  X,
} from 'lucide-react';
import tetrisEngine from 'tetris-engine';
import { api } from './api';
import { TetrisBoard, NextShape } from './tetris/TetrisBoard';
import { useSoloTetrisSession } from './tetris/useSoloTetrisSession';
import {
  BOARD_HEIGHT,
  BOARD_WIDTH,
  STATUS_LABEL,
  calculateScore,
  emptyBoard,
  formatClock,
  hardDropEngine,
} from './tetris/tetrisCore';
import './App.css';

const Engine = tetrisEngine.Engine || tetrisEngine.default?.Engine;
const TOKEN_KEY = 'game_library_token';

function parseServerTimestamp(value) {
  if (!value) return Date.now();
  if (typeof value === 'number') return value;

  const normalized = String(value).trim().replace(' ', 'T');
  const withTimezone = /(?:Z|[+-]\d{2}:\d{2})$/.test(normalized)
    ? normalized
    : `${normalized}Z`;
  const parsed = new Date(withTimezone).getTime();

  return Number.isNaN(parsed) ? Date.now() : parsed;
}

function AuthScreen({ onAuth }) {
  const [mode, setMode] = useState('login');
  const [form, setForm] = useState({ username: '', password: '' });
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setMessage('');

    try {
      const action = mode === 'login' ? api.login : api.register;
      const result = await action(form);
      onAuth(result);
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-screen">
      <section className="auth-panel">
        <div className="brand-lockup">
          <span className="brand-mark"><Gamepad2 size={28} /></span>
          <div>
            <p className="eyebrow">课程考核项目</p>
            <h1>游戏库管理系统</h1>
          </div>
        </div>

        <form className="auth-form" onSubmit={submit}>
          <div className="mode-switch" role="tablist" aria-label="账户操作">
            <button type="button" className={mode === 'login' ? 'active' : ''} onClick={() => setMode('login')}>
              登录
            </button>
            <button type="button" className={mode === 'register' ? 'active' : ''} onClick={() => setMode('register')}>
              注册
            </button>
          </div>

          <label>
            <span><UserRound size={16} /> 用户名</span>
            <input
              minLength={3}
              maxLength={20}
              value={form.username}
              onChange={(event) => setForm({ ...form, username: event.target.value })}
              placeholder="例如 player01"
              required
            />
          </label>

          <label>
            <span><Lock size={16} /> 密码</span>
            <input
              type="password"
              minLength={6}
              value={form.password}
              onChange={(event) => setForm({ ...form, password: event.target.value })}
              placeholder="至少 6 位"
              required
            />
          </label>

          {message && <p className="form-message">{message}</p>}

          <button className="primary-action" type="submit" disabled={busy}>
            <CirclePlay size={18} />
            {busy ? '处理中...' : mode === 'login' ? '进入游戏库' : '创建账户并进入'}
          </button>
        </form>
      </section>

      <aside className="auth-side">
        <div className="pixel-stack" aria-hidden="true">
          {Array.from({ length: 35 }).map((_, index) => (
            <span key={index} />
          ))}
        </div>
        <div className="requirement-board">
          <p>Stack</p>
          <strong>React · Express · SQLite</strong>
        </div>
      </aside>
    </main>
  );
}

function AppShell({ user, onLogout, children }) {
  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-brand">
          <span className="brand-mark small"><Boxes size={21} /></span>
          <div>
            <strong>GameHub Admin</strong>
            <span>游戏库</span>
          </div>
        </div>
        <div className="topbar-user">
          <span>{user?.username}</span>
          <button className="icon-button" type="button" onClick={onLogout} title="退出登录">
            <LogOut size={18} />
          </button>
        </div>
      </header>
      {children}
    </div>
  );
}

function GameLibrary({ games, onSelect }) {
  return (
    <main className="library-page">
      <section className="library-hero">
        <div>
          <p className="eyebrow"><Library size={16} /> 我的游戏库</p>
          <h2>选择游戏</h2>
        </div>
        <div className="library-stats">
          <span>游戏数</span>
          <strong>{games.length}</strong>
        </div>
      </section>

      <section className="game-grid">
        {games.map((game) => (
          <button className="game-card" type="button" key={game.gameKey} onClick={() => onSelect(game.gameKey)}>
            <span className="game-cover" style={{ '--cover': game.coverColor }}>
              <Joystick size={42} />
            </span>
            <span className="game-card-body">
              <span className="game-meta">{game.genre}</span>
              <strong>{game.title}</strong>
              <span className="game-card-footer">
                <span>{game.accountName}</span>
                <span>Best {game.bestScore}</span>
                <span>Rank {game.rankPoints}</span>
              </span>
            </span>
            <ChevronRight className="card-arrow" size={22} />
          </button>
        ))}
      </section>
    </main>
  );
}

function ModeSelectModal({ game, onClose, onSolo, onMultiplayer }) {
  if (!game) return null;

  return (
    <div className="modal-layer" role="dialog" aria-modal="true" aria-label="选择游戏模式">
      <section className="mode-modal">
        <button className="icon-button modal-close" type="button" onClick={onClose} title="关闭">
          <X size={18} />
        </button>
        <div className="mode-modal-title">
          <p className="eyebrow"><Joystick size={16} /> {game.title}</p>
          <h2>选择游戏模式</h2>
        </div>

        <div className="mode-card-grid">
          <button className="mode-card solo" type="button" onClick={onSolo}>
            <span className="mode-icon"><CirclePlay size={30} /></span>
            <strong>个人模式</strong>
            <span>单人</span>
          </button>

          <button className="mode-card online" type="button" onClick={onMultiplayer}>
            <span className="mode-icon"><Wifi size={30} /></span>
            <strong>联机模式</strong>
            <span>3 分钟排位</span>
            <em><Crown size={17} /> Rank 积分 {game.rankPoints ?? 1000}</em>
          </button>
        </div>
      </section>
    </div>
  );
}

function TetrisManager({ onBack }) {
  const [detail, setDetail] = useState(null);
  const [settingsDraft, setSettingsDraft] = useState({ startLevel: 1 });
  const [notice, setNotice] = useState('');

  const loadDetail = useCallback(async () => {
    const data = await api.tetris();
    setDetail(data);
    setSettingsDraft({ startLevel: data.settings?.startLevel || 1 });
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadDetail().catch((error) => setNotice(error.message));
  }, [loadDetail]);

  const handleGameOver = useCallback(async ({ score, lines, level, durationSeconds }) => {
    try {
      await api.saveTetrisScore({
        score,
        lines,
        level,
        durationSeconds,
      });
      setNotice('本局成绩已保存到账户。');
      await loadDetail();
    } catch (error) {
      setNotice(error.message);
    }
  }, [loadDetail]);

  const {
    board,
    gameState,
    hasEngine,
    isRunning,
    level,
    lines,
    score,
    createGame,
    hardDrop,
    moveDown,
    rotate,
    togglePause,
  } = useSoloTetrisSession({
    startLevel: settingsDraft.startLevel,
    onGameOver: handleGameOver,
  });

  async function saveSettings() {
    try {
      const data = await api.saveTetrisSettings({
        startLevel: settingsDraft.startLevel,
        boardTheme: detail?.settings?.boardTheme || 'neon',
      });
      setSettingsDraft({ startLevel: data.settings.startLevel });
      setNotice('设置已保存。');
    } catch (error) {
      setNotice(error.message);
    }
  }

  const history = detail?.recentScores || [];
  const summary = detail?.summary || {};
  return (
    <main className="tetris-page solo-page">
      <section className="solo-header">
        <button className="ghost-button" type="button" onClick={onBack}>
          <ArrowLeft size={17} /> 返回游戏库
        </button>
        <div>
          <p className="eyebrow"><BookOpen size={16} /> 个人模式</p>
          <h2>{detail?.game?.title || '俄罗斯方块'}</h2>
        </div>
        <div className="solo-status-chip">
          <CirclePlay size={18} />
          <span>{STATUS_LABEL[gameState.gameStatus]}</span>
        </div>
      </section>

      <section className="solo-console">
        <div className="solo-playfield">
          <div className="solo-scorebar">
            <Metric label="分数" value={score} icon={<Trophy size={18} />} />
            <Metric label="消除行数" value={lines} icon={<BarChart3 size={18} />} />
            <Metric label="等级" value={level} icon={<Settings size={18} />} />
            <Metric label="状态" value={STATUS_LABEL[gameState.gameStatus]} icon={<CirclePlay size={18} />} />
          </div>

          <div className="solo-stage">
            <div className="solo-board-frame">
              <TetrisBoard board={board} theme="neon" />
            </div>

            <aside className="solo-control-panel">
              <div className="solo-next-card">
                <span className="panel-label">下一个</span>
                <NextShape shape={gameState.nextShape} />
              </div>

              <div className="solo-actions">
                <button className="primary-action compact" type="button" onClick={createGame}>
                  <CirclePlay size={17} /> 新开一局
                </button>
                <button className="secondary-action" type="button" onClick={togglePause} disabled={!hasEngine || gameState.gameStatus === 3}>
                  <Pause size={17} /> 暂停/继续
                </button>
                <button className="secondary-action" type="button" onClick={rotate} disabled={!isRunning}>
                  <RotateCw size={17} /> 旋转
                </button>
                <button className="secondary-action" type="button" onClick={moveDown} disabled={!isRunning}>
                  <BarChart3 size={17} /> 下落
                </button>
                <button className="secondary-action" type="button" onClick={hardDrop} disabled={!isRunning}>
                  <ArrowDownToLine size={17} /> 直落
                </button>
              </div>
            </aside>
          </div>
        </div>

        <aside className="solo-side-panel">
          <section className="solo-side-card settings-block">
            <span className="panel-label">游戏设置</span>
            <label>
              初始等级
              <input
                type="number"
                min="1"
                max="10"
                value={settingsDraft.startLevel}
                onChange={(event) => setSettingsDraft({ ...settingsDraft, startLevel: Number(event.target.value) })}
              />
            </label>
            <button className="secondary-action" type="button" onClick={saveSettings}>
              <Save size={17} /> 保存设置
            </button>
          </section>

          <section className="solo-side-card">
            <span className="panel-label">统计概览</span>
            <div className="solo-summary-grid">
              <Metric label="最高分" value={summary.bestScore || 0} />
              <Metric label="总局数" value={summary.playCount || 0} />
              <Metric label="总行数" value={summary.totalLines || 0} />
              <Metric label="最佳行数" value={summary.bestLines || 0} />
            </div>
          </section>

          <section className="solo-side-card history-block">
            <span className="panel-label">最近成绩</span>
            {history.length === 0 ? (
              <p>暂无记录</p>
            ) : (
              <ol>
                {history.slice(0, 5).map((item) => (
                  <li key={item.id}>
                    <strong>{item.score}</strong>
                    <span>{item.lines} 行 · Lv.{item.level}</span>
                  </li>
                ))}
              </ol>
            )}
          </section>

          {notice && <p className="notice">{notice}</p>}
        </aside>
      </section>
    </main>
  );
}

function TetrisMultiplayer({ user, onBack }) {
  const [detail, setDetail] = useState(null);
  const [playerBoard, setPlayerBoard] = useState(emptyBoard);
  const [playerState, setPlayerState] = useState({ gameStatus: 0, statistic: {}, nextShape: {} });
  const [matchStatus, setMatchStatus] = useState('idle');
  const [currentMatch, setCurrentMatch] = useState(null);
  const [queueRequestedAt, setQueueRequestedAt] = useState(null);
  const [result, setResult] = useState(null);
  const [notice, setNotice] = useState('');
  const [queuedSeconds, setQueuedSeconds] = useState(0);
  const [leaderboardOpen, setLeaderboardOpen] = useState(false);
  const [leaderboardLoading, setLeaderboardLoading] = useState(false);
  const [leaderboardRows, setLeaderboardRows] = useState([]);
  const playerEngineRef = useRef(null);
  const playerStateRef = useRef(playerState);
  const playerSnapshotRef = useRef({
    score: 0,
    lines: 0,
    level: 1,
    board: emptyBoard(),
    nextShape: {},
    gameStatus: 0,
  });
  const startedMatchIdRef = useRef(null);
  const syncBusyRef = useRef(false);
  const finishBusyRef = useRef(false);

  const startLevel = detail?.settings?.startLevel || 1;
  const theme = detail?.settings?.boardTheme || 'neon';
  const playerLines = playerState.statistic?.countLinesReduced || 0;
  const playerLevel = Math.min(20, startLevel + Math.floor(playerLines / 5));
  const playerScore = calculateScore(playerState.statistic, playerLevel);
  const opponentBoard = currentMatch?.opponent?.board || emptyBoard();
  const opponentScore = currentMatch?.opponent?.score || 0;
  const rank = detail?.rank || { rankPoints: 1000, wins: 0, losses: 0, draws: 0 };
  const secondsLeft = currentMatch?.secondsLeft ?? 180;
  const matchActive = matchStatus === 'matched';

  const loadDetail = useCallback(async () => {
    const data = await api.tetris();
    setDetail(data);
  }, []);

  const loadLeaderboard = useCallback(async () => {
    setLeaderboardLoading(true);

    try {
      const data = await api.tetrisLeaderboard();
      setLeaderboardRows(data.leaderboard || []);
    } catch (error) {
      setNotice(error.message);
    } finally {
      setLeaderboardLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadDetail().catch((error) => setNotice(error.message));
  }, [loadDetail]);

  useEffect(() => {
    playerSnapshotRef.current = {
      score: playerScore,
      lines: playerLines,
      level: playerLevel,
      board: playerBoard,
      nextShape: playerState.nextShape,
      gameStatus: playerState.gameStatus,
    };
  }, [playerBoard, playerLevel, playerLines, playerScore, playerState.gameStatus, playerState.nextShape]);

  const resetLocalBoard = useCallback(() => {
    playerEngineRef.current?.pause?.();
    playerEngineRef.current = null;
    finishBusyRef.current = false;
    playerStateRef.current = { gameStatus: 0, statistic: {}, nextShape: {} };
    playerSnapshotRef.current = {
      score: 0,
      lines: 0,
      level: 1,
      board: emptyBoard(),
      nextShape: {},
      gameStatus: 0,
    };
    startedMatchIdRef.current = null;
    setPlayerBoard(emptyBoard());
    setPlayerState({ gameStatus: 0, statistic: {}, nextShape: {} });
  }, []);

  const bootLocalMatch = useCallback((match) => {
    if (!match || startedMatchIdRef.current === match.id) return;

    finishBusyRef.current = false;
    resetLocalBoard();
    const nextPlayer = new Engine(BOARD_WIDTH, BOARD_HEIGHT, (state) => {
      playerStateRef.current = state;
      setPlayerBoard(state.body);
      setPlayerState(state);
    });

    nextPlayer.start();
    playerEngineRef.current = nextPlayer;
    startedMatchIdRef.current = match.id;
    playerStateRef.current = nextPlayer.state;
    setPlayerBoard(nextPlayer.state.body);
    setPlayerState(nextPlayer.state);
  }, [resetLocalBoard]);

  const applyFinishedMatch = useCallback(async (match) => {
    setCurrentMatch(match);
    setMatchStatus('finished');
    setQueueRequestedAt(null);
    setResult({
      outcome: match.outcome,
      pointsDelta: match.pointsDelta,
      playerScore: match.current.score,
      opponentScore: match.opponent.score,
    });
    resetLocalBoard();
    await loadDetail();
    if (leaderboardOpen) {
      await loadLeaderboard();
    }
  }, [leaderboardOpen, loadDetail, loadLeaderboard, resetLocalBoard]);

  const openLeaderboard = useCallback(async () => {
    setLeaderboardOpen(true);
    await loadLeaderboard();
  }, [loadLeaderboard]);

  const closeLeaderboard = useCallback(() => {
    setLeaderboardOpen(false);
  }, []);

  const applyMatchPayload = useCallback(async (payload) => {
    if (!payload) return;

    if (payload.status === 'waiting') {
      setMatchStatus('waiting');
      setQueueRequestedAt(payload.requestedAt || new Date().toISOString());
      setCurrentMatch(null);
      setResult(null);
      setNotice('正在等待另一名玩家加入匹配。');
      resetLocalBoard();
      return;
    }

    if (payload.status === 'idle') {
      setMatchStatus('idle');
      setCurrentMatch(null);
      setQueueRequestedAt(null);
      setResult(null);
      resetLocalBoard();
      return;
    }

    if (payload.match?.status === 'finished') {
      await applyFinishedMatch(payload.match);
      return;
    }

    if (payload.match) {
      setCurrentMatch(payload.match);
      setMatchStatus('matched');
      setQueueRequestedAt(null);
      setNotice(`匹配成功，对手：${payload.match.opponent.username}`);
      bootLocalMatch(payload.match);
    }
  }, [applyFinishedMatch, bootLocalMatch, resetLocalBoard]);

  const joinMatchmaking = useCallback(async () => {
    setNotice('');
    setResult(null);
    finishBusyRef.current = false;
      const payload = await api.joinTetrisMatchmaking();
      await applyMatchPayload(payload);
  }, [applyMatchPayload]);

  const stopMatchmaking = useCallback(async () => {
    const payload = await api.stopTetrisMatchmaking();
    setNotice(payload.message || '已停止匹配。');
    setMatchStatus('idle');
    setQueueRequestedAt(null);
    setCurrentMatch(null);
    resetLocalBoard();
  }, [resetLocalBoard]);

  const finishCurrentMatch = useCallback(async () => {
    if (!currentMatch?.id || finishBusyRef.current) return;
    finishBusyRef.current = true;
    const response = await api.finishTetrisOnlineMatch(currentMatch.id);
    await applyFinishedMatch(response.match);
  }, [applyFinishedMatch, currentMatch]);

  useEffect(() => {
    let cancelled = false;

    async function restoreMatchStatus() {
      try {
        const payload = await api.tetrisMatchmakingStatus();
        if (!cancelled) {
          await applyMatchPayload(payload);
        }
      } catch (error) {
        if (!cancelled) setNotice(error.message);
      }
    }

    restoreMatchStatus();

    return () => {
      cancelled = true;
    };
  }, [applyMatchPayload]);

  useEffect(() => {
    if (matchStatus !== 'waiting') return undefined;

    const timer = window.setInterval(() => {
      api.tetrisMatchmakingStatus()
        .then((payload) => applyMatchPayload(payload))
        .catch((error) => setNotice(error.message));
    }, 1200);

    return () => window.clearInterval(timer);
  }, [applyMatchPayload, matchStatus]);

  useEffect(() => {
    if (!queueRequestedAt || matchStatus !== 'waiting') return undefined;

    const updateQueueTime = () => {
      const requestedAtMs = parseServerTimestamp(queueRequestedAt);
      const seconds = Math.max(0, Math.floor((Date.now() - requestedAtMs) / 1000));
      setQueuedSeconds(seconds);
    };

    updateQueueTime();
    const timer = window.setInterval(updateQueueTime, 1000);
    return () => window.clearInterval(timer);
  }, [matchStatus, queueRequestedAt]);

  useEffect(() => {
    if (!leaderboardOpen) return undefined;

    function onKeyDown(event) {
      if (event.key === 'Escape') {
        setLeaderboardOpen(false);
      }
    }

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [leaderboardOpen]);

  useEffect(() => {
    if (!matchActive || !currentMatch?.id) return undefined;
    const playerSpeed = Math.max(130, 720 - ((playerLevel - 1) * 48));
    const playerTimer = window.setInterval(() => playerEngineRef.current?.moveDown(), playerSpeed);

    return () => {
      window.clearInterval(playerTimer);
    };
  }, [currentMatch?.id, matchActive, playerLevel]);

  const syncMatchState = useCallback(async () => {
    if (!matchActive || !currentMatch?.id || syncBusyRef.current) return;

    syncBusyRef.current = true;
    try {
      const snapshot = playerSnapshotRef.current;
      const response = await api.syncTetrisOnlineState(currentMatch.id, {
        score: snapshot.score,
        lines: snapshot.lines,
        level: snapshot.level,
        board: snapshot.board,
        nextShape: snapshot.nextShape,
        gameStatus: snapshot.gameStatus,
      });

      setCurrentMatch(response.match);
      if (response.match.status === 'finished') {
        await applyFinishedMatch(response.match);
      }
    } catch (error) {
      setNotice(error.message);
    } finally {
      syncBusyRef.current = false;
    }
  }, [
    applyFinishedMatch,
    currentMatch,
    matchActive,
  ]);

  useEffect(() => {
    if (!matchActive) return undefined;

    syncMatchState();
    const timer = window.setInterval(() => {
      syncMatchState();
    }, 900);

    return () => window.clearInterval(timer);
  }, [matchActive, syncMatchState]);

  useEffect(() => {
    if (matchActive && secondsLeft <= 0) {
      finishCurrentMatch().catch((error) => setNotice(error.message));
    }
  }, [finishCurrentMatch, matchActive, secondsLeft]);

  useEffect(() => {
    function onKeyDown(event) {
      if (!matchActive || !playerEngineRef.current || playerState.gameStatus === 3) return;

      const actions = {
        ArrowLeft: () => playerEngineRef.current.moveLeft(),
        ArrowRight: () => playerEngineRef.current.moveRight(),
        ArrowDown: () => playerEngineRef.current.moveDown(),
        ArrowUp: () => playerEngineRef.current.rotate(),
        Space: () => {
          hardDropEngine(playerEngineRef.current);
          if (playerEngineRef.current) {
            setPlayerBoard(playerEngineRef.current.state.body);
            setPlayerState(playerEngineRef.current.state);
          }
        },
      };

      if (actions[event.code]) {
        event.preventDefault();
        actions[event.code]();
      }
    }

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [matchActive, playerState.gameStatus]);

  async function handleBack() {
    if (matchStatus === 'waiting') {
      await stopMatchmaking();
      onBack();
      return;
    }

    if (matchStatus === 'matched') {
      return;
    }

    onBack();
  }

  return (
    <>
      <main className="multiplayer-page">
        <section className="management-header">
          <button className="ghost-button" type="button" onClick={handleBack} disabled={matchStatus === 'matched'}>
            <ArrowLeft size={17} /> {matchStatus === 'waiting' ? '停止并返回' : '返回模式选择'}
          </button>
          <div>
            <p className="eyebrow"><Swords size={16} /> 联机模式</p>
            <h2>Rank 对战</h2>
          </div>
          <div className="management-header-side">
            <div className="rank-chip">
              <Crown size={18} />
              Rank {rank.rankPoints}
            </div>
            <button className="secondary-action compact leaderboard-entry" type="button" onClick={openLeaderboard}>
              <Medal size={17} />
              排行榜
            </button>
          </div>
        </section>

        <section className="arena-toolbar">
          <div className={`status-badge ${matchStatus}`}>
            <Square size={12} />
            {matchStatus === 'idle' && '未匹配'}
            {matchStatus === 'waiting' && `匹配中 ${formatClock(queuedSeconds)}`}
            {matchStatus === 'matched' && '对局进行中'}
            {matchStatus === 'finished' && '本局已结束'}
          </div>
          <div className="toolbar-actions">
            {matchStatus !== 'matched' ? (
              <button className="primary-action compact" type="button" onClick={joinMatchmaking} disabled={matchStatus === 'waiting'}>
                <Wifi size={17} />
                {matchStatus === 'waiting' ? '等待对手...' : '开始匹配'}
              </button>
            ) : null}
            {matchStatus === 'waiting' ? (
              <button className="secondary-action compact" type="button" onClick={stopMatchmaking}>
                <X size={17} />
                停止匹配
              </button>
            ) : null}
            {matchStatus === 'finished' ? (
              <button className="secondary-action compact" type="button" onClick={joinMatchmaking}>
                <CirclePlay size={17} />
                再来一局
              </button>
            ) : null}
          </div>
        </section>

        <section className="multiplayer-arena">
          <div className="duel-side current-player">
            <div className="duel-header">
              <span>当前用户</span>
              <strong>{user.username}</strong>
            </div>
            <Metric label="得分" value={playerScore} icon={<Trophy size={18} />} />
            <TetrisBoard board={playerBoard} theme={theme} />
          </div>

          <div className="duel-center">
            <div className="countdown-core">
              <Timer size={24} />
              <strong>{formatClock(secondsLeft)}</strong>
              <span>{matchStatus === 'waiting' ? '等待中' : '倒计时'}</span>
            </div>
            <div className="center-stack">
              <span>
                {matchStatus === 'waiting'
                  ? '匹配中'
                  : matchActive
                    ? '进行中'
                    : '待开始'}
              </span>
              <span>{currentMatch?.opponent?.username || '待匹配'}</span>
            </div>
            <div className="rank-record">
              <span>胜 {rank.wins || 0}</span>
              <span>负 {rank.losses || 0}</span>
              <span>平 {rank.draws || 0}</span>
            </div>
          </div>

          <div className="duel-side online-player">
            <div className="duel-header">
              <span>联机用户</span>
              <strong>{currentMatch?.opponent?.username || '等待匹配'}</strong>
            </div>
            <Metric label="得分" value={opponentScore} icon={<Trophy size={18} />} />
            <TetrisBoard board={opponentBoard} theme={theme} />
          </div>
        </section>

        {result && (
          <section className={`settlement-banner ${result.outcome}`}>
            <strong>
              {result.outcome === 'win' ? '胜利' : result.outcome === 'loss' ? '失败' : '平局'}
            </strong>
            <span>
              {result.playerScore} : {result.opponentScore}
            </span>
            <em>
              Rank {result.pointsDelta > 0 ? '+' : ''}{result.pointsDelta}
            </em>
          </section>
        )}

        {notice && <p className="notice multiplayer-notice">{notice}</p>}
      </main>

      {leaderboardOpen ? (
        <section className="modal-layer leaderboard-layer" onClick={(event) => {
          if (event.target === event.currentTarget) {
            closeLeaderboard();
          }
        }}
        >
          <div className="leaderboard-modal" role="dialog" aria-modal="true" aria-label="排行榜">
            <button className="icon-button modal-close" type="button" onClick={closeLeaderboard} aria-label="关闭排行榜">
              <X size={18} />
            </button>
            <div className="leaderboard-head">
              <p className="eyebrow"><Medal size={16} /> 排行榜</p>
              <h3>排行</h3>
            </div>
            <ol className="leaderboard-list">
              {leaderboardLoading ? (
                <li className="leaderboard-state">载入中...</li>
              ) : leaderboardRows.length ? (
                leaderboardRows.map((entry) => (
                  <li
                    key={entry.userId}
                    className={[
                      'leaderboard-row',
                      entry.userId === user.id ? 'self' : '',
                      entry.position <= 3 ? `top-${entry.position}` : '',
                    ].filter(Boolean).join(' ')}
                  >
                    <span className="leaderboard-place">#{entry.position}</span>
                    <div className="leaderboard-player">
                      <strong>{entry.username}</strong>
                    </div>
                    <div className="leaderboard-score">
                      <Crown size={16} />
                      <strong>{entry.rankPoints}</strong>
                    </div>
                  </li>
                ))
              ) : (
                <li className="leaderboard-state">暂无排名</li>
              )}
            </ol>
          </div>
        </section>
      ) : null}
    </>
  );
}

function Metric({ label, value, icon }) {
  return (
    <div className="metric">
      {icon}
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function App() {
  const [user, setUser] = useState(null);
  const [games, setGames] = useState([]);
  const [view, setView] = useState('library');
  const [selectedGame, setSelectedGame] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadGames = useCallback(async () => {
    const data = await api.games();
    setGames(data.games);
  }, []);

  useEffect(() => {
    async function restore() {
      const token = localStorage.getItem(TOKEN_KEY);
      if (!token) {
        setLoading(false);
        return;
      }

      try {
        const me = await api.me();
        setUser(me.user);
        await loadGames();
      } catch (restoreError) {
        localStorage.removeItem(TOKEN_KEY);
        setError(restoreError.message);
      } finally {
        setLoading(false);
      }
    }

    restore();
  }, [loadGames]);

  async function handleAuth(result) {
    localStorage.setItem(TOKEN_KEY, result.token);
    setUser(result.user);
    await loadGames();
    setView('library');
  }

  function logout() {
    localStorage.removeItem(TOKEN_KEY);
    setUser(null);
    setGames([]);
    setView('library');
    setSelectedGame(null);
  }

  const content = useMemo(() => {
    if (view === 'tetrisSolo') {
      return <TetrisManager onBack={() => setView('library')} />;
    }

    if (view === 'tetrisOnline') {
      return (
        <TetrisMultiplayer
          user={user}
          onBack={() => {
            setView('library');
            setSelectedGame(games.find((game) => game.gameKey === 'tetris') || null);
          }}
        />
      );
    }

    return (
      <>
        <GameLibrary
          games={games}
          onSelect={(gameKey) => {
            setSelectedGame(games.find((game) => game.gameKey === gameKey) || null);
          }}
        />
        <ModeSelectModal
          game={selectedGame}
          onClose={() => setSelectedGame(null)}
          onSolo={() => {
            setSelectedGame(null);
            setView('tetrisSolo');
          }}
          onMultiplayer={() => {
            setSelectedGame(null);
            setView('tetrisOnline');
          }}
        />
      </>
    );
  }, [games, selectedGame, user, view]);

  if (loading) {
    return <div className="loading-screen">正在加载游戏库...</div>;
  }

  if (!user) {
    return (
      <>
        {error && <div className="floating-error">{error}</div>}
        <AuthScreen onAuth={handleAuth} />
      </>
    );
  }

  return (
    <AppShell user={user} onLogout={logout}>
      {content}
    </AppShell>
  );
}

export default App;
