const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');

const dataDir = path.join(__dirname, '..', 'data');
fs.mkdirSync(dataDir, { recursive: true });

const db = new Database(path.join(dataDir, 'game-library.sqlite'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS games (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    game_key TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    genre TEXT NOT NULL,
    cover_color TEXT NOT NULL,
    description TEXT NOT NULL,
    is_enabled INTEGER NOT NULL DEFAULT 1
  );

  CREATE TABLE IF NOT EXISTS user_games (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    game_id INTEGER NOT NULL,
    account_name TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    last_played_at TEXT,
    UNIQUE(user_id, game_id),
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY(game_id) REFERENCES games(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS tetris_settings (
    user_id INTEGER PRIMARY KEY,
    start_level INTEGER NOT NULL DEFAULT 1,
    board_theme TEXT NOT NULL DEFAULT 'neon',
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS tetris_scores (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    score INTEGER NOT NULL,
    lines INTEGER NOT NULL,
    level INTEGER NOT NULL,
    duration_seconds INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS tetris_ranks (
    user_id INTEGER PRIMARY KEY,
    rank_points INTEGER NOT NULL DEFAULT 1000,
    wins INTEGER NOT NULL DEFAULT 0,
    losses INTEGER NOT NULL DEFAULT 0,
    draws INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS tetris_rank_matches (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    player_score INTEGER NOT NULL,
    opponent_score INTEGER NOT NULL,
    outcome TEXT NOT NULL,
    points_delta INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS tetris_matchmaking_queue (
    user_id INTEGER PRIMARY KEY,
    requested_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS tetris_online_matches (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    player_one_id INTEGER NOT NULL,
    player_two_id INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'active',
    duration_seconds INTEGER NOT NULL DEFAULT 180,
    started_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ended_at TEXT,
    winner_id INTEGER,
    player_one_score INTEGER NOT NULL DEFAULT 0,
    player_two_score INTEGER NOT NULL DEFAULT 0,
    player_one_lines INTEGER NOT NULL DEFAULT 0,
    player_two_lines INTEGER NOT NULL DEFAULT 0,
    player_one_level INTEGER NOT NULL DEFAULT 1,
    player_two_level INTEGER NOT NULL DEFAULT 1,
    player_one_board TEXT,
    player_two_board TEXT,
    player_one_next_shape TEXT,
    player_two_next_shape TEXT,
    player_one_game_status INTEGER NOT NULL DEFAULT 0,
    player_two_game_status INTEGER NOT NULL DEFAULT 0,
    player_one_synced_at TEXT,
    player_two_synced_at TEXT,
    player_one_delta INTEGER NOT NULL DEFAULT 0,
    player_two_delta INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY(player_one_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY(player_two_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY(winner_id) REFERENCES users(id) ON DELETE SET NULL
  );
`);

const seedGame = db.prepare(`
  INSERT OR IGNORE INTO games (game_key, title, genre, cover_color, description)
  VALUES (@game_key, @title, @genre, @cover_color, @description)
`);

seedGame.run({
  game_key: 'tetris',
  title: '俄罗斯方块',
  genre: '益智 / 消除',
  cover_color: '#18a999',
  description: '登录后进入游戏库，选择本游戏即可管理账号数据、查看历史成绩并开始一局俄罗斯方块。',
});

module.exports = db;
