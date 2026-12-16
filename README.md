# Hidden Word Duel

Real-time multiplayer word guessing game built with **Next.js (Tailwind CSS)**, **NestJS (Socket.IO)**, and **PostgreSQL (Prisma)**.

## Features

- **Real-Time 1v1 Word Duels**: First player to win 3 rounds wins the match.
- **10-Second Tick Reveals**: Each 10-second tick allows 1 guess per player before revealing a random hidden letter.
- **Multiple Game Modes**:
  - **Quick Match**: Public matchmaking lobby.
  - **Private Rooms**: Create or join a room with a 6-character invite code.
  - **Practice vs WordBot**: Instant solo duel against an AI opponent.
- **Session Reconnection & Rematch**: 10-second disconnect grace period with automatic session recovery, plus post-match rematch voting.
- **PostgreSQL Persistence & API**: Persists players, matches, rounds, and guesses via Prisma (with an in-memory retry queue for transient DB outages), powering live **Top Players** and **Recent Matches** endpoints (`/api/leaderboard`, `/api/matches`, `/api/health`).

## Quick Start

1. **Configure Database**:
   - Either use your PostgreSQL connection string in `backend/.env` (`DATABASE_URL`), or start local PostgreSQL with Docker:
     ```bash
     docker-compose up -d
     ```
2. **Setup & Run Backend** (`http://localhost:3001`):
   ```bash
   cd backend
   npm install
   npx prisma generate
   npx prisma db push
   npm test
   npm run start:dev
   ```
3. **Setup & Run Frontend** (`http://localhost:3000`):
   ```bash
   cd frontend
   npm install
   npm run dev
   ```
4. Open `http://localhost:3000` in your browser to play **Practice vs WordBot**, or open two tabs to test live **Quick Match** / **Private Room** multiplayer.
