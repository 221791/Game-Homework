const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:4000/api';

export async function request(path, options = {}) {
  const token = localStorage.getItem('game_library_token');
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(data.message || '请求失败，请稍后再试。');
  }

  return data;
}

export const api = {
  login: (payload) => request('/auth/login', {
    method: 'POST',
    body: JSON.stringify(payload),
  }),
  register: (payload) => request('/auth/register', {
    method: 'POST',
    body: JSON.stringify(payload),
  }),
  me: () => request('/me'),
  games: () => request('/games'),
  tetris: () => request('/games/tetris'),
  tetrisLeaderboard: () => request('/games/tetris/leaderboard'),
  saveTetrisSettings: (payload) => request('/games/tetris/settings', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  }),
  saveTetrisScore: (payload) => request('/games/tetris/scores', {
    method: 'POST',
    body: JSON.stringify(payload),
  }),
  settleTetrisRank: (payload) => request('/games/tetris/rank-result', {
    method: 'POST',
    body: JSON.stringify(payload),
  }),
  joinTetrisMatchmaking: () => request('/games/tetris/matchmaking/join', {
    method: 'POST',
    body: JSON.stringify({}),
  }),
  stopTetrisMatchmaking: () => request('/games/tetris/matchmaking', {
    method: 'DELETE',
  }),
  tetrisMatchmakingStatus: () => request('/games/tetris/matchmaking/status'),
  tetrisOnlineMatch: (matchId) => request(`/games/tetris/online-matches/${matchId}`),
  syncTetrisOnlineState: (matchId, payload) => request(`/games/tetris/online-matches/${matchId}/state`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  }),
  finishTetrisOnlineMatch: (matchId) => request(`/games/tetris/online-matches/${matchId}/finish`, {
    method: 'POST',
    body: JSON.stringify({}),
  }),
};
