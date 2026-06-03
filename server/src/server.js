require('dotenv').config();

const express = require('express');
const cors = require('cors');
const morgan = require('morgan');
const bcrypt = require('bcryptjs');
const db = require('./db');
const { requireAuth, signToken } = require('./auth');

const app = express();
const port = Number(process.env.PORT || 4000);

app.use(cors({
  origin: process.env.CLIENT_ORIGIN || 'http://localhost:5173',
}));
app.use(express.json());
app.use(morgan('dev'));

const getUserByUsername = db.prepare('SELECT * FROM users WHERE username = ?');
const getUserById = db.prepare('SELECT id, username, created_at FROM users WHERE id = ?');
const createUser = db.prepare('INSERT INTO users (username, password_hash) VALUES (?, ?)');
const getTetrisGame = db.prepare('SELECT * FROM games WHERE game_key = ?');
const ONLINE_MATCH_DURATION_SECONDS = 180;

function toUtcIsoString(value) {
  if (!value) return null;

  const normalized = String(value).trim().replace(' ', 'T');
  const withTimezone = /(?:Z|[+-]\d{2}:\d{2})$/.test(normalized)
    ? normalized
    : `${normalized}Z`;
  const parsed = new Date(withTimezone);

  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

function publicUser(user) {
  return {
    id: user.id,
    username: user.username,
    createdAt: user.created_at,
  };
}

function ensureUserGame(userId, gameKey = 'tetris') {
  const game = getTetrisGame.get(gameKey);
  if (!game) {
    throw new Error('游戏不存在。');
  }

  db.prepare(`
    INSERT OR IGNORE INTO user_games (user_id, game_id, account_name)
    VALUES (?, ?, ?)
  `).run(userId, game.id, `player-${userId}`);

  db.prepare(`
    INSERT OR IGNORE INTO tetris_settings (user_id)
    VALUES (?)
  `).run(userId);

  db.prepare(`
    INSERT OR IGNORE INTO tetris_ranks (user_id)
    VALUES (?)
  `).run(userId);

  return game;
}

function parseJsonField(value, fallback = null) {
  if (!value) return fallback;

  try {
    return JSON.parse(value);
  } catch (error) {
    return fallback;
  }
}

function getRawOnlineMatch(matchId) {
  return db.prepare(`
    SELECT
      m.*,
      u1.username AS player_one_username,
      u2.username AS player_two_username
    FROM tetris_online_matches m
    JOIN users u1 ON u1.id = m.player_one_id
    JOIN users u2 ON u2.id = m.player_two_id
    WHERE m.id = ?
  `).get(matchId);
}

function getActiveOnlineMatchForUser(userId) {
  return db.prepare(`
    SELECT
      m.*,
      u1.username AS player_one_username,
      u2.username AS player_two_username
    FROM tetris_online_matches m
    JOIN users u1 ON u1.id = m.player_one_id
    JOIN users u2 ON u2.id = m.player_two_id
    WHERE m.status = 'active'
      AND (m.player_one_id = ? OR m.player_two_id = ?)
    ORDER BY m.started_at DESC
    LIMIT 1
  `).get(userId, userId);
}

function getSecondsLeft(match) {
  if (!match || match.status !== 'active') return 0;
  const startedAt = new Date(`${match.started_at}Z`).getTime();
  const elapsed = Math.floor((Date.now() - startedAt) / 1000);
  return Math.max(0, match.duration_seconds - elapsed);
}

function ensureOnlineMatchFinished(matchId) {
  const match = getRawOnlineMatch(matchId);
  if (!match) return null;
  if (match.status === 'finished') return match;

  const playerOneScore = match.player_one_score || 0;
  const playerTwoScore = match.player_two_score || 0;
  const winnerId = playerOneScore > playerTwoScore
    ? match.player_one_id
    : playerTwoScore > playerOneScore
      ? match.player_two_id
      : null;
  const playerOneDelta = winnerId === match.player_one_id ? 25 : winnerId === match.player_two_id ? -20 : 0;
  const playerTwoDelta = winnerId === match.player_two_id ? 25 : winnerId === match.player_one_id ? -20 : 0;

  const settle = db.transaction(() => {
    db.prepare('INSERT OR IGNORE INTO tetris_ranks (user_id) VALUES (?)').run(match.player_one_id);
    db.prepare('INSERT OR IGNORE INTO tetris_ranks (user_id) VALUES (?)').run(match.player_two_id);

    db.prepare(`
      UPDATE tetris_ranks
      SET
        rank_points = MAX(0, rank_points + ?),
        wins = wins + ?,
        losses = losses + ?,
        draws = draws + ?,
        updated_at = CURRENT_TIMESTAMP
      WHERE user_id = ?
    `).run(
      playerOneDelta,
      winnerId === match.player_one_id ? 1 : 0,
      winnerId === match.player_two_id ? 1 : 0,
      winnerId ? 0 : 1,
      match.player_one_id,
    );

    db.prepare(`
      UPDATE tetris_ranks
      SET
        rank_points = MAX(0, rank_points + ?),
        wins = wins + ?,
        losses = losses + ?,
        draws = draws + ?,
        updated_at = CURRENT_TIMESTAMP
      WHERE user_id = ?
    `).run(
      playerTwoDelta,
      winnerId === match.player_two_id ? 1 : 0,
      winnerId === match.player_one_id ? 1 : 0,
      winnerId ? 0 : 1,
      match.player_two_id,
    );

    db.prepare(`
      INSERT INTO tetris_rank_matches (user_id, player_score, opponent_score, outcome, points_delta)
      VALUES (?, ?, ?, ?, ?)
    `).run(
      match.player_one_id,
      playerOneScore,
      playerTwoScore,
      winnerId === match.player_one_id ? 'win' : winnerId === match.player_two_id ? 'loss' : 'draw',
      playerOneDelta,
    );

    db.prepare(`
      INSERT INTO tetris_rank_matches (user_id, player_score, opponent_score, outcome, points_delta)
      VALUES (?, ?, ?, ?, ?)
    `).run(
      match.player_two_id,
      playerTwoScore,
      playerOneScore,
      winnerId === match.player_two_id ? 'win' : winnerId === match.player_one_id ? 'loss' : 'draw',
      playerTwoDelta,
    );

    db.prepare(`
      UPDATE tetris_online_matches
      SET
        status = 'finished',
        ended_at = CURRENT_TIMESTAMP,
        winner_id = ?,
        player_one_delta = ?,
        player_two_delta = ?
      WHERE id = ?
    `).run(winnerId, playerOneDelta, playerTwoDelta, match.id);
  });

  settle();
  return getRawOnlineMatch(matchId);
}

function maybeFinishTimedOutMatch(match) {
  if (match?.status === 'active' && getSecondsLeft(match) <= 0) {
    return ensureOnlineMatchFinished(match.id);
  }
  return match;
}

function serializeOnlineMatch(match, userId) {
  const currentIsPlayerOne = match.player_one_id === userId;
  const currentPrefix = currentIsPlayerOne ? 'player_one' : 'player_two';
  const opponentPrefix = currentIsPlayerOne ? 'player_two' : 'player_one';
  const currentDelta = currentIsPlayerOne ? match.player_one_delta : match.player_two_delta;
  const opponentDelta = currentIsPlayerOne ? match.player_two_delta : match.player_one_delta;
  const currentScore = match[`${currentPrefix}_score`];
  const opponentScore = match[`${opponentPrefix}_score`];

  return {
    id: match.id,
    status: match.status,
    durationSeconds: match.duration_seconds,
    secondsLeft: getSecondsLeft(match),
    startedAt: match.started_at,
    endedAt: match.ended_at,
    winnerId: match.winner_id,
    outcome: match.status === 'finished'
      ? currentScore > opponentScore
        ? 'win'
        : currentScore < opponentScore
          ? 'loss'
          : 'draw'
      : null,
    pointsDelta: currentDelta,
    current: {
      id: userId,
      username: currentIsPlayerOne ? match.player_one_username : match.player_two_username,
      score: currentScore,
      lines: match[`${currentPrefix}_lines`],
      level: match[`${currentPrefix}_level`],
      board: parseJsonField(match[`${currentPrefix}_board`]),
      nextShape: parseJsonField(match[`${currentPrefix}_next_shape`]),
      gameStatus: match[`${currentPrefix}_game_status`],
      syncedAt: match[`${currentPrefix}_synced_at`],
      pointsDelta: currentDelta,
    },
    opponent: {
      id: currentIsPlayerOne ? match.player_two_id : match.player_one_id,
      username: currentIsPlayerOne ? match.player_two_username : match.player_one_username,
      score: opponentScore,
      lines: match[`${opponentPrefix}_lines`],
      level: match[`${opponentPrefix}_level`],
      board: parseJsonField(match[`${opponentPrefix}_board`]),
      nextShape: parseJsonField(match[`${opponentPrefix}_next_shape`]),
      gameStatus: match[`${opponentPrefix}_game_status`],
      syncedAt: match[`${opponentPrefix}_synced_at`],
      pointsDelta: opponentDelta,
    },
  };
}

app.get('/api/health', (req, res) => {
  res.json({ ok: true, service: 'game-library-api' });
});

app.post('/api/auth/register', (req, res) => {
  const username = String(req.body.username || '').trim();
  const password = String(req.body.password || '');

  if (username.length < 3 || username.length > 20) {
    return res.status(400).json({ message: '用户名长度应为 3-20 位。' });
  }

  if (password.length < 6) {
    return res.status(400).json({ message: '密码至少需要 6 位。' });
  }

  if (getUserByUsername.get(username)) {
    return res.status(409).json({ message: '该用户名已存在。' });
  }

  const passwordHash = bcrypt.hashSync(password, 10);
  const result = createUser.run(username, passwordHash);
  const user = getUserById.get(result.lastInsertRowid);
  ensureUserGame(user.id);

  res.status(201).json({
    token: signToken(user),
    user: publicUser(user),
  });
});

app.post('/api/auth/login', (req, res) => {
  const username = String(req.body.username || '').trim();
  const password = String(req.body.password || '');
  const user = getUserByUsername.get(username);

  if (!user || !bcrypt.compareSync(password, user.password_hash)) {
    return res.status(401).json({ message: '用户名或密码错误。' });
  }

  ensureUserGame(user.id);

  res.json({
    token: signToken(user),
    user: publicUser(user),
  });
});

app.get('/api/me', requireAuth, (req, res) => {
  const user = getUserById.get(req.user.id);
  if (!user) {
    return res.status(404).json({ message: '用户不存在。' });
  }
  res.json({ user: publicUser(user) });
});

app.get('/api/games', requireAuth, (req, res) => {
  ensureUserGame(req.user.id);

  const games = db.prepare(`
    SELECT
      g.id,
      g.game_key AS gameKey,
      g.title,
      g.genre,
      g.cover_color AS coverColor,
      g.description,
      ug.account_name AS accountName,
      ug.status,
      ug.created_at AS boundAt,
      ug.last_played_at AS lastPlayedAt,
      COALESCE(MAX(ts.score), 0) AS bestScore,
      COUNT(ts.id) AS playCount,
      COALESCE(tr.rank_points, 1000) AS rankPoints
    FROM games g
    LEFT JOIN user_games ug ON ug.game_id = g.id AND ug.user_id = ?
    LEFT JOIN tetris_scores ts ON ts.user_id = ? AND g.game_key = 'tetris'
    LEFT JOIN tetris_ranks tr ON tr.user_id = ? AND g.game_key = 'tetris'
    WHERE g.is_enabled = 1
    GROUP BY g.id
    ORDER BY g.id ASC
  `).all(req.user.id, req.user.id, req.user.id);

  res.json({ games });
});

app.get('/api/games/tetris', requireAuth, (req, res) => {
  const game = ensureUserGame(req.user.id);
  const account = db.prepare(`
    SELECT account_name AS accountName, status, created_at AS boundAt, last_played_at AS lastPlayedAt
    FROM user_games
    WHERE user_id = ? AND game_id = ?
  `).get(req.user.id, game.id);

  const settings = db.prepare(`
    SELECT start_level AS startLevel, board_theme AS boardTheme, updated_at AS updatedAt
    FROM tetris_settings
    WHERE user_id = ?
  `).get(req.user.id);

  const summary = db.prepare(`
    SELECT
      COALESCE(MAX(score), 0) AS bestScore,
      COALESCE(MAX(lines), 0) AS bestLines,
      COALESCE(SUM(lines), 0) AS totalLines,
      COUNT(id) AS playCount
    FROM tetris_scores
    WHERE user_id = ?
  `).get(req.user.id);

  const recentScores = db.prepare(`
    SELECT id, score, lines, level, duration_seconds AS durationSeconds, created_at AS createdAt
    FROM tetris_scores
    WHERE user_id = ?
    ORDER BY created_at DESC
    LIMIT 10
  `).all(req.user.id);

  const rank = db.prepare(`
    SELECT rank_points AS rankPoints, wins, losses, draws, updated_at AS updatedAt
    FROM tetris_ranks
    WHERE user_id = ?
  `).get(req.user.id);

  const rankMatches = db.prepare(`
    SELECT
      id,
      player_score AS playerScore,
      opponent_score AS opponentScore,
      outcome,
      points_delta AS pointsDelta,
      created_at AS createdAt
    FROM tetris_rank_matches
    WHERE user_id = ?
    ORDER BY created_at DESC
    LIMIT 8
  `).all(req.user.id);

  res.json({
    game: {
      gameKey: game.game_key,
      title: game.title,
      genre: game.genre,
      description: game.description,
    },
    account,
    settings,
    summary,
    recentScores,
    rank,
    rankMatches,
  });
});

app.get('/api/games/tetris/leaderboard', requireAuth, (req, res) => {
  ensureUserGame(req.user.id);

  const leaderboard = db.prepare(`
    SELECT
      u.id AS userId,
      u.username,
      tr.rank_points AS rankPoints,
      tr.wins,
      tr.losses,
      tr.draws,
      tr.updated_at AS updatedAt
    FROM tetris_ranks tr
    JOIN users u ON u.id = tr.user_id
    ORDER BY tr.rank_points DESC, tr.wins DESC, datetime(tr.updated_at) ASC, u.id ASC
    LIMIT 10
  `).all().map((player, index) => ({
    position: index + 1,
    ...player,
  }));

  res.json({ leaderboard });
});

app.patch('/api/games/tetris/settings', requireAuth, (req, res) => {
  ensureUserGame(req.user.id);

  const startLevel = Math.max(1, Math.min(10, Number(req.body.startLevel || 1)));
  const boardTheme = ['neon', 'classic', 'mono'].includes(req.body.boardTheme)
    ? req.body.boardTheme
    : 'neon';

  db.prepare(`
    UPDATE tetris_settings
    SET start_level = ?, board_theme = ?, updated_at = CURRENT_TIMESTAMP
    WHERE user_id = ?
  `).run(startLevel, boardTheme, req.user.id);

  const settings = db.prepare(`
    SELECT start_level AS startLevel, board_theme AS boardTheme, updated_at AS updatedAt
    FROM tetris_settings
    WHERE user_id = ?
  `).get(req.user.id);

  res.json({ settings });
});

app.post('/api/games/tetris/scores', requireAuth, (req, res) => {
  const score = Math.max(0, Math.floor(Number(req.body.score || 0)));
  const lines = Math.max(0, Math.floor(Number(req.body.lines || 0)));
  const level = Math.max(1, Math.min(20, Math.floor(Number(req.body.level || 1))));
  const durationSeconds = Math.max(0, Math.floor(Number(req.body.durationSeconds || 0)));

  const game = ensureUserGame(req.user.id);

  const result = db.prepare(`
    INSERT INTO tetris_scores (user_id, score, lines, level, duration_seconds)
    VALUES (?, ?, ?, ?, ?)
  `).run(req.user.id, score, lines, level, durationSeconds);

  db.prepare(`
    UPDATE user_games
    SET last_played_at = CURRENT_TIMESTAMP
    WHERE user_id = ? AND game_id = ?
  `).run(req.user.id, game.id);

  const saved = db.prepare(`
    SELECT id, score, lines, level, duration_seconds AS durationSeconds, created_at AS createdAt
    FROM tetris_scores
    WHERE id = ?
  `).get(result.lastInsertRowid);

  res.status(201).json({ score: saved });
});

app.post('/api/games/tetris/matchmaking/join', requireAuth, (req, res) => {
  ensureUserGame(req.user.id);

  const existingMatch = maybeFinishTimedOutMatch(getActiveOnlineMatchForUser(req.user.id));
  if (existingMatch?.status === 'active') {
    return res.json({
      status: 'matched',
      match: serializeOnlineMatch(existingMatch, req.user.id),
    });
  }

  const matched = db.transaction(() => {
    db.prepare(`
      DELETE FROM tetris_matchmaking_queue
      WHERE datetime(updated_at) < datetime('now', '-2 minutes')
    `).run();

    const opponent = db.prepare(`
      SELECT q.user_id, u.username
      FROM tetris_matchmaking_queue q
      JOIN users u ON u.id = q.user_id
      WHERE q.user_id != ?
      ORDER BY q.requested_at ASC
      LIMIT 1
    `).get(req.user.id);

    if (!opponent) {
      db.prepare(`
        INSERT INTO tetris_matchmaking_queue (user_id, requested_at, updated_at)
        VALUES (?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
        ON CONFLICT(user_id) DO UPDATE SET
          requested_at = CURRENT_TIMESTAMP,
          updated_at = CURRENT_TIMESTAMP
      `).run(req.user.id);
      return db.prepare(`
        SELECT requested_at AS requestedAt
        FROM tetris_matchmaking_queue
        WHERE user_id = ?
      `).get(req.user.id);
    }

    db.prepare('DELETE FROM tetris_matchmaking_queue WHERE user_id IN (?, ?)').run(req.user.id, opponent.user_id);
    const durationSeconds = Math.max(30, Math.min(ONLINE_MATCH_DURATION_SECONDS, Number(req.body.durationSeconds || ONLINE_MATCH_DURATION_SECONDS)));
    const result = db.prepare(`
      INSERT INTO tetris_online_matches (player_one_id, player_two_id, duration_seconds)
      VALUES (?, ?, ?)
    `).run(opponent.user_id, req.user.id, durationSeconds);

    return getRawOnlineMatch(result.lastInsertRowid);
  })();

  if (!matched?.player_one_id) {
    return res.json({
      status: 'waiting',
      message: '正在匹配另一名玩家。',
      requestedAt: toUtcIsoString(matched?.requestedAt) || new Date().toISOString(),
    });
  }

  return res.status(201).json({
    status: 'matched',
    match: serializeOnlineMatch(matched, req.user.id),
  });
});

app.delete('/api/games/tetris/matchmaking', requireAuth, (req, res) => {
  db.prepare('DELETE FROM tetris_matchmaking_queue WHERE user_id = ?').run(req.user.id);
  res.json({ status: 'idle', message: '已停止匹配。' });
});

app.get('/api/games/tetris/matchmaking/status', requireAuth, (req, res) => {
  ensureUserGame(req.user.id);

  const activeMatch = maybeFinishTimedOutMatch(getActiveOnlineMatchForUser(req.user.id));
  if (activeMatch?.status === 'active') {
    return res.json({
      status: 'matched',
      match: serializeOnlineMatch(activeMatch, req.user.id),
    });
  }

  const queue = db.prepare(`
    SELECT requested_at AS requestedAt, updated_at AS updatedAt
    FROM tetris_matchmaking_queue
    WHERE user_id = ?
  `).get(req.user.id);

  if (!queue) {
    return res.json({ status: 'idle' });
  }

  db.prepare(`
    UPDATE tetris_matchmaking_queue
    SET updated_at = CURRENT_TIMESTAMP
    WHERE user_id = ?
  `).run(req.user.id);

  return res.json({
    status: 'waiting',
    requestedAt: toUtcIsoString(queue.requestedAt) || new Date().toISOString(),
  });
});

app.get('/api/games/tetris/online-matches/:matchId', requireAuth, (req, res) => {
  let match = getRawOnlineMatch(req.params.matchId);
  if (!match || (match.player_one_id !== req.user.id && match.player_two_id !== req.user.id)) {
    return res.status(404).json({ message: '对局不存在。' });
  }

  match = maybeFinishTimedOutMatch(match);
  res.json({ match: serializeOnlineMatch(match, req.user.id) });
});

app.patch('/api/games/tetris/online-matches/:matchId/state', requireAuth, (req, res) => {
  let match = getRawOnlineMatch(req.params.matchId);
  if (!match || (match.player_one_id !== req.user.id && match.player_two_id !== req.user.id)) {
    return res.status(404).json({ message: '对局不存在。' });
  }

  match = maybeFinishTimedOutMatch(match);
  if (match.status === 'finished') {
    return res.json({ match: serializeOnlineMatch(match, req.user.id) });
  }

  const prefix = match.player_one_id === req.user.id ? 'player_one' : 'player_two';
  const score = Math.max(0, Math.floor(Number(req.body.score || 0)));
  const lines = Math.max(0, Math.floor(Number(req.body.lines || 0)));
  const level = Math.max(1, Math.min(20, Math.floor(Number(req.body.level || 1))));
  const gameStatus = Math.max(0, Math.min(3, Math.floor(Number(req.body.gameStatus || 0))));
  const board = JSON.stringify(req.body.board || null);
  const nextShape = JSON.stringify(req.body.nextShape || null);

  db.prepare(`
    UPDATE tetris_online_matches
    SET
      ${prefix}_score = ?,
      ${prefix}_lines = ?,
      ${prefix}_level = ?,
      ${prefix}_board = ?,
      ${prefix}_next_shape = ?,
      ${prefix}_game_status = ?,
      ${prefix}_synced_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(score, lines, level, board, nextShape, gameStatus, match.id);

  const updatedMatch = maybeFinishTimedOutMatch(getRawOnlineMatch(match.id));
  res.json({ match: serializeOnlineMatch(updatedMatch, req.user.id) });
});

app.post('/api/games/tetris/online-matches/:matchId/finish', requireAuth, (req, res) => {
  const match = getRawOnlineMatch(req.params.matchId);
  if (!match || (match.player_one_id !== req.user.id && match.player_two_id !== req.user.id)) {
    return res.status(404).json({ message: '对局不存在。' });
  }

  const finishedMatch = ensureOnlineMatchFinished(match.id);
  res.json({ match: serializeOnlineMatch(finishedMatch, req.user.id) });
});

app.post('/api/games/tetris/rank-result', requireAuth, (req, res) => {
  ensureUserGame(req.user.id);

  const playerScore = Math.max(0, Math.floor(Number(req.body.playerScore || 0)));
  const opponentScore = Math.max(0, Math.floor(Number(req.body.opponentScore || 0)));
  const outcome = playerScore > opponentScore
    ? 'win'
    : playerScore < opponentScore
      ? 'loss'
      : 'draw';
  const pointsDelta = outcome === 'win' ? 25 : outcome === 'loss' ? -20 : 0;
  const currentRank = db.prepare(`
    SELECT rank_points AS rankPoints
    FROM tetris_ranks
    WHERE user_id = ?
  `).get(req.user.id) || { rankPoints: 1000 };
  const nextRank = Math.max(0, currentRank.rankPoints + pointsDelta);

  db.prepare(`
    UPDATE tetris_ranks
    SET
      rank_points = ?,
      wins = wins + ?,
      losses = losses + ?,
      draws = draws + ?,
      updated_at = CURRENT_TIMESTAMP
    WHERE user_id = ?
  `).run(
    nextRank,
    outcome === 'win' ? 1 : 0,
    outcome === 'loss' ? 1 : 0,
    outcome === 'draw' ? 1 : 0,
    req.user.id,
  );

  db.prepare(`
    INSERT INTO tetris_rank_matches (user_id, player_score, opponent_score, outcome, points_delta)
    VALUES (?, ?, ?, ?, ?)
  `).run(req.user.id, playerScore, opponentScore, outcome, pointsDelta);

  const rank = db.prepare(`
    SELECT rank_points AS rankPoints, wins, losses, draws, updated_at AS updatedAt
    FROM tetris_ranks
    WHERE user_id = ?
  `).get(req.user.id);

  res.json({
    outcome,
    pointsDelta,
    rank,
  });
});

app.use((req, res) => {
  res.status(404).json({ message: '接口不存在。' });
});

app.use((error, req, res, next) => {
  console.error(error);
  res.status(500).json({ message: '服务器内部错误。' });
});

app.listen(port, () => {
  console.log(`Game library API listening on http://localhost:${port}`);
});
