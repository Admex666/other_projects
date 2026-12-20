import { useEffect, useState } from 'react';
import type { GameMode } from '../game/types';

interface LobbyProps {
  initialJoinCode: string | null;
  lanError: string | null;
  waitingRoom: {
    gameId: string;
    playerName: string;
  } | null;
  onStartLocal: (mode: Exclude<GameMode, 'lan'>, names: [string, string]) => void;
  onCreateLan: (playerName: string) => void;
  onJoinLan: (gameId: string, playerName: string) => void;
  onCancelLan: () => void;
}

export default function Lobby({
  initialJoinCode,
  lanError,
  waitingRoom,
  onStartLocal,
  onCreateLan,
  onJoinLan,
  onCancelLan,
}: LobbyProps) {
  const [selectedTab, setSelectedTab] = useState<'ai' | 'hotseat' | 'lan'>(
    initialJoinCode ? 'lan' : 'ai',
  );
  const [aiPlayerName, setAiPlayerName] = useState('Player 1');
  const [p1Name, setP1Name] = useState('Player 1');
  const [p2Name, setP2Name] = useState('Player 2');
  const [lanName, setLanName] = useState('Player 1');
  const [joinCode, setJoinCode] = useState(initialJoinCode ?? '');
  const [lanIps, setLanIps] = useState<string[]>([]);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    fetch('/api/lan-ip')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data && Array.isArray(data.ips)) {
          setLanIps(data.ips);
        }
      })
      .catch(() => {
        // Server may not be running in static-only preview
      });
  }, []);

  if (waitingRoom) {
    const port = window.location.port ? `:${window.location.port}` : '';
    const shareHost = lanIps[0] ? `${lanIps[0]}${port}` : window.location.host;
    const shareUrl = `${window.location.protocol}//${shareHost}/?game_id=${waitingRoom.gameId}`;

    return (
      <div className="lobby-shell">
        <div className="lobby-card">
          <h1 className="lobby-title">JAIPUR</h1>
          <p className="lobby-subtitle">Waiting for opponent to join on Local Wi-Fi...</p>

          <div className="room-code-box">
            <span className="room-code-label">Room Code</span>
            <strong className="room-code-value">{waitingRoom.gameId}</strong>
          </div>

          <div className="share-box">
            <span className="room-code-label">Share this link on the same Wi-Fi:</span>
            <div className="share-row">
              <input className="text-input" readOnly value={shareUrl} />
              <button
                type="button"
                className="btn btn-gold"
                onClick={() => {
                  navigator.clipboard?.writeText(shareUrl);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1800);
                }}
              >
                {copied ? 'Copied!' : 'Copy'}
              </button>
            </div>
          </div>

          <p className="lobby-note">
            Host: <strong>{waitingRoom.playerName}</strong>
          </p>

          <button type="button" className="btn btn-ghost" onClick={onCancelLan}>
            Cancel &amp; Back
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="lobby-shell">
      <div className="lobby-card">
        <h1 className="lobby-title">JAIPUR</h1>
        <p className="lobby-subtitle">Choose a game mode to begin</p>

        <div className="lobby-tabs">
          <button
            type="button"
            className={`btn btn-ghost ${selectedTab === 'ai' ? 'active' : ''}`}
            onClick={() => setSelectedTab('ai')}
          >
            vs AI
          </button>
          <button
            type="button"
            className={`btn btn-ghost ${selectedTab === 'hotseat' ? 'active' : ''}`}
            onClick={() => setSelectedTab('hotseat')}
          >
            2P Hotseat
          </button>
          <button
            type="button"
            className={`btn btn-ghost ${selectedTab === 'lan' ? 'active' : ''}`}
            onClick={() => setSelectedTab('lan')}
          >
            Local Wi-Fi (LAN)
          </button>
        </div>

        {selectedTab === 'ai' && (
          <form
            className="lobby-form"
            onSubmit={(e) => {
              e.preventDefault();
              onStartLocal('ai', [aiPlayerName.trim() || 'Player 1', 'Maharaja AI']);
            }}
          >
            <label className="field-label">
              Your Name
              <input
                className="text-input"
                value={aiPlayerName}
                maxLength={20}
                onChange={(e) => setAiPlayerName(e.target.value)}
              />
            </label>
            <button type="submit" className="btn btn-primary btn-lg">
              Start Match vs AI
            </button>
          </form>
        )}

        {selectedTab === 'hotseat' && (
          <form
            className="lobby-form"
            onSubmit={(e) => {
              e.preventDefault();
              onStartLocal('hotseat', [
                p1Name.trim() || 'Player 1',
                p2Name.trim() || 'Player 2',
              ]);
            }}
          >
            <label className="field-label">
              Player 1 Name
              <input
                className="text-input"
                value={p1Name}
                maxLength={20}
                onChange={(e) => setP1Name(e.target.value)}
              />
            </label>
            <label className="field-label">
              Player 2 Name
              <input
                className="text-input"
                value={p2Name}
                maxLength={20}
                onChange={(e) => setP2Name(e.target.value)}
              />
            </label>
            <button type="submit" className="btn btn-primary btn-lg">
              Start 2P Hotseat Match
            </button>
          </form>
        )}

        {selectedTab === 'lan' && (
          <div className="lobby-form">
            <label className="field-label">
              Your Name
              <input
                className="text-input"
                value={lanName}
                maxLength={20}
                onChange={(e) => setLanName(e.target.value)}
              />
            </label>

            <button
              type="button"
              className="btn btn-gold btn-lg"
              onClick={() => onCreateLan(lanName.trim() || 'Player 1')}
            >
              Create New Wi-Fi Room
            </button>

            <div className="divider-text">or join an existing room</div>

            <form
              className="join-row"
              onSubmit={(e) => {
                e.preventDefault();
                if (joinCode.trim()) {
                  onJoinLan(joinCode.trim().toUpperCase(), lanName.trim() || 'Player 2');
                }
              }}
            >
              <input
                className="text-input"
                placeholder="Room Code (e.g. A7K9)"
                value={joinCode}
                maxLength={8}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
              />
              <button type="submit" className="btn btn-teal" disabled={!joinCode.trim()}>
                Join Room
              </button>
            </form>

            {lanError && <div className="lobby-error">{lanError}</div>}
          </div>
        )}
      </div>
    </div>
  );
}
