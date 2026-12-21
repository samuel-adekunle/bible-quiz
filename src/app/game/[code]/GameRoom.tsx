import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { ref, onValue, set, update, get } from 'firebase/database';
import { database } from '@/lib/firebase';
import {
  buildTimeUpUpdates,
  calculatePoints,
  DEFAULT_QUESTION_COUNT,
  generatePlayerId,
  QUESTION_COUNT_PRESETS,
  rankPlayers,
  resolveQuestionIndex,
  selectRandomQuestionIndices,
  TIMER_DURATION,
  type GameState,
  type Question,
} from '@/lib/game';
import { navigate } from '@/router';
import { Users, Play, ArrowRight, Trophy, Eye } from 'lucide-react';
import styles from './page.module.css';
import questionsData from '@/data/questions.json';

const questions: readonly Question[] = questionsData;

export interface GameRoomProps {
  code: string;
  isHost: boolean;
}

export default function GameRoom({ code, isHost }: GameRoomProps) {
  const [gameState, setGameState] = useState<GameState | null>(null);
  const [isGameNotFound, setIsGameNotFound] = useState(false);
  const [playerId, setPlayerId] = useState('');
  const [playerName, setPlayerName] = useState('');
  const [hasJoined, setHasJoined] = useState(false);
  const [timeLeft, setTimeLeft] = useState(TIMER_DURATION);
  const [lockedAnswer, setLockedAnswer] = useState<number | null>(null);
  const [earnedPoints, setEarnedPoints] = useState(0);
  const [localQuestionStart, setLocalQuestionStart] = useState<number | null>(null);
  const [isEditingName, setIsEditingName] = useState(false);
  const [editNameVal, setEditNameVal] = useState('');
  const [actionError, setActionError] = useState('');

  const timeUpInFlightRef = useRef(false);
  const timeUpCompletedIndexRef = useRef<number | null>(null);
  const leavingRef = useRef(false);
  const joiningRef = useRef(false);
  const hasJoinedRef = useRef(false);
  const playerIdRef = useRef('');

  useEffect(() => {
    hasJoinedRef.current = hasJoined;
  }, [hasJoined]);

  useEffect(() => {
    playerIdRef.current = playerId;
  }, [playerId]);

  useEffect(() => {
    const storedId = localStorage.getItem(`player_id_${code}`);
    if (storedId) {
      setPlayerId(storedId);
      setHasJoined(true);
    } else {
      setPlayerId(generatePlayerId());
    }
  }, [code]);

  useEffect(() => {
    const gameRef = ref(database, `games/${code}`);
    const unsubscribe = onValue(
      gameRef,
      (snapshot) => {
        const data = snapshot.val() as GameState | null;
        if (data) {
          const currentPlayerId = playerIdRef.current;
          if (
            joiningRef.current &&
            currentPlayerId &&
            (data.players?.[currentPlayerId] !== undefined ||
              data.spectators?.[currentPlayerId] !== undefined)
          ) {
            joiningRef.current = false;
          }
          setGameState(data);
          setIsGameNotFound(false);
        } else {
          setIsGameNotFound(true);
          if (hasJoinedRef.current && !leavingRef.current) {
            alert('This game session has been closed.');
            localStorage.removeItem(`player_id_${code}`);
            setHasJoined(false);
            navigate('/');
          }
        }
      },
      (err) => {
        console.error(err);
        setActionError('Connection lost. Check your network and refresh.');
      },
    );

    return () => unsubscribe();
  }, [code]);

  useEffect(() => {
    if (gameState && hasJoined && playerId && !joiningRef.current && !leavingRef.current) {
      const isPlayer = gameState.players?.[playerId] !== undefined;
      const isSpec = gameState.spectators?.[playerId] !== undefined;
      if (!isPlayer && !isSpec) {
        setHasJoined(false);
      }
    }
  }, [gameState, hasJoined, playerId]);

  useEffect(() => {
    timeUpCompletedIndexRef.current = null;
    if (gameState?.status === 'question') {
      setLockedAnswer(null);
      setEarnedPoints(0);
      setTimeLeft(TIMER_DURATION);
      setLocalQuestionStart((prev) => prev ?? Date.now());
    } else {
      setLocalQuestionStart(null);
    }
  }, [gameState?.currentQuestionIndex, gameState?.status]);

  const getActiveQuestion = (): Question | undefined => {
    const idx = resolveQuestionIndex(gameState?.questions, gameState?.currentQuestionIndex ?? 0);
    return questions[idx];
  };

  const setQuestionCount = async (count: number): Promise<void> => {
    setActionError('');
    try {
      const selected = selectRandomQuestionIndices(questions.length, count);
      await update(ref(database, `games/${code}`), {
        questions: selected,
      });
    } catch (err) {
      console.error(err);
      setActionError('Failed to update question count. Check connection.');
    }
  };

  const handleTimeUp = useCallback(async (questionIndex: number): Promise<void> => {
    if (!isHost || timeUpInFlightRef.current || timeUpCompletedIndexRef.current === questionIndex) {
      return;
    }

    timeUpInFlightRef.current = true;
    try {
      const gameSnapshot = await get(ref(database, `games/${code}`));
      const latestState = gameSnapshot.val() as GameState | null;
      if (!latestState || latestState.status !== 'question') {
        timeUpCompletedIndexRef.current = questionIndex;
        return;
      }

      const updates = buildTimeUpUpdates(code, latestState, questions);
      await update(ref(database), updates);
      timeUpCompletedIndexRef.current = questionIndex;
    } catch (err) {
      console.error(err);
      setActionError('Failed to advance question timer. Check connection.');
    } finally {
      timeUpInFlightRef.current = false;
    }
  }, [code, isHost]);

  useEffect(() => {
    if (gameState?.status === 'question' && localQuestionStart !== null) {
      const activeIndex = gameState.currentQuestionIndex;
      const interval = window.setInterval(() => {
        const elapsed = Math.floor((Date.now() - localQuestionStart) / 1000);
        const remaining = Math.max(0, TIMER_DURATION - elapsed);
        setTimeLeft(remaining);

        if (isHost && remaining === 0) {
          void handleTimeUp(activeIndex);
        }
      }, 250);
      return () => window.clearInterval(interval);
    }
  }, [gameState?.status, gameState?.currentQuestionIndex, localQuestionStart, isHost, handleTimeUp]);

  const joinGameAsPlayer = async (e: FormEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault();
    if (!gameState || !playerName.trim()) return;

    setActionError('');
    joiningRef.current = true;
    try {
      const isLobby = gameState.status === 'lobby';
      if (isLobby) {
        await set(ref(database, `games/${code}/players/${playerId}`), {
          name: playerName.trim(),
          score: 0,
        });
      } else {
        await set(ref(database, `games/${code}/spectators/${playerId}`), {
          name: playerName.trim(),
        });
      }

      localStorage.setItem(`player_id_${code}`, playerId);
      setHasJoined(true);
    } catch (err) {
      joiningRef.current = false;
      console.error(err);
      setActionError('Failed to join game. Check connection.');
    }
  };

  const joinAsHost = async (e: FormEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault();
    if (!playerName.trim()) return;

    setActionError('');
    joiningRef.current = true;
    try {
      await set(ref(database, `games/${code}/players/${playerId}`), {
        name: playerName.trim(),
        score: 0,
      });

      localStorage.setItem(`player_id_${code}`, playerId);
      setHasJoined(true);
    } catch (err) {
      joiningRef.current = false;
      console.error(err);
      setActionError('Failed to join room as host. Check connection.');
    }
  };

  const leaveGame = async (): Promise<void> => {
    setActionError('');
    const prevJoined = hasJoined;
    leavingRef.current = true;
    setHasJoined(false);
    try {
      if (isHost) {
        await set(ref(database, `games/${code}`), null);
      } else if (playerId) {
        await update(ref(database), {
          [`games/${code}/players/${playerId}`]: null,
          [`games/${code}/spectators/${playerId}`]: null,
          [`games/${code}/answers/${playerId}`]: null,
        });
      }
      localStorage.removeItem(`player_id_${code}`);
      navigate('/');
    } catch (err) {
      leavingRef.current = false;
      setHasJoined(prevJoined);
      console.error(err);
      setActionError('Failed to leave game. Check connection.');
    }
  };

  const restartGame = async (): Promise<void> => {
    if (!gameState) return;
    setActionError('');

    const updates: Record<string, unknown> = {
      [`games/${code}/status`]: 'lobby',
      [`games/${code}/currentQuestionIndex`]: 0,
      [`games/${code}/answers`]: null,
      [`games/${code}/questions`]: selectRandomQuestionIndices(
        questions.length,
        gameState.questions?.length || DEFAULT_QUESTION_COUNT,
      ),
    };

    if (gameState.players) {
      for (const pId of Object.keys(gameState.players)) {
        updates[`games/${code}/players/${pId}/score`] = 0;
        updates[`games/${code}/players/${pId}/previousScore`] = 0;
      }
    }

    if (gameState.spectators) {
      for (const [sId, sData] of Object.entries(gameState.spectators)) {
        updates[`games/${code}/players/${sId}`] = {
          name: sData.name,
          score: 0,
          previousScore: 0,
        };
      }
      updates[`games/${code}/spectators`] = null;
    }

    try {
      await update(ref(database), updates);
    } catch (err) {
      console.error(err);
      setActionError('Failed to restart game. Check connection.');
    }
  };

  const handleRename = async (e: FormEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault();
    if (!gameState || !editNameVal.trim()) return;
    setActionError('');

    const isSpectator = gameState.spectators?.[playerId] !== undefined;
    try {
      if (isSpectator) {
        await update(ref(database, `games/${code}/spectators/${playerId}`), {
          name: editNameVal.trim(),
        });
      } else {
        await update(ref(database, `games/${code}/players/${playerId}`), {
          name: editNameVal.trim(),
        });
      }

      setIsEditingName(false);
    } catch (err) {
      console.error(err);
      setActionError('Failed to rename player. Check connection.');
    }
  };

  const startGame = async (): Promise<void> => {
    setActionError('');
    try {
      await update(ref(database, `games/${code}`), {
        status: 'question',
        currentQuestionIndex: 0,
        timerStartedAt: Date.now(),
        answers: null,
      });
    } catch (err) {
      console.error(err);
      setActionError('Failed to start game. Check connection.');
    }
  };

  const nextQuestion = async (): Promise<void> => {
    if (!gameState) return;
    setActionError('');

    try {
      if (gameState.status === 'answer') {
        await update(ref(database, `games/${code}`), {
          status: 'round_leaderboard',
        });
        return;
      }

      const nextIndex = gameState.currentQuestionIndex + 1;
      const qList = gameState.questions ?? [];
      const totalQs = qList.length || questions.length;
      if (nextIndex >= totalQs) {
        await update(ref(database, `games/${code}`), {
          status: 'leaderboard',
        });
      } else {
        await update(ref(database, `games/${code}`), {
          status: 'question',
          currentQuestionIndex: nextIndex,
          timerStartedAt: Date.now(),
          answers: null,
        });
      }
    } catch (err) {
      console.error(err);
      setActionError('Failed to advance game. Check connection.');
    }
  };

  const submitAnswer = async (index: number): Promise<void> => {
    if (!gameState || gameState.status !== 'question' || timeLeft === 0 || localQuestionStart === null) {
      return;
    }
    if (index === lockedAnswer) return;

    setActionError('');
    const prevLocked = lockedAnswer;
    const prevPoints = earnedPoints;
    const lockTime = Date.now();
    setLockedAnswer(index);

    const elapsed = (lockTime - localQuestionStart) / 1000;
    const currentQ = getActiveQuestion();
    if (currentQ && index === currentQ.answer) {
      setEarnedPoints(calculatePoints(elapsed));
    } else {
      setEarnedPoints(0);
    }

    try {
      await set(ref(database, `games/${code}/answers/${playerId}`), {
        answer: index,
        lockedInAt: lockTime,
        elapsed,
      });
    } catch (err) {
      setLockedAnswer(prevLocked);
      setEarnedPoints(prevPoints);
      console.error(err);
      setActionError('Failed to submit answer. Check connection.');
    }
  };

  if (isGameNotFound) {
    return (
      <main className={styles.container}>
        <div className="glass-panel" style={{ padding: '2rem', textAlign: 'center', margin: '4rem auto', width: '100%', maxWidth: '400px' }}>
          <h2 style={{ color: 'var(--error)', marginBottom: '1rem' }}>Game Not Found</h2>
          <p style={{ color: 'var(--text-secondary)', marginBottom: '1.5rem' }}>
            The room PIN <strong>{code}</strong> does not exist or has been closed by the host.
          </p>
          <button className="btn btn-primary" onClick={() => navigate('/')} style={{ width: '100%' }}>
            Back to Home
          </button>
        </div>
      </main>
    );
  }

  if (!gameState) {
    return <main className={styles.container}>Loading...</main>;
  }

  const players = Object.entries(gameState.players ?? {}).map(([id, p]) => ({ id, ...p }));
  const rankedPlayers = rankPlayers(gameState.players);
  const spectators = Object.values(gameState.spectators ?? {});
  const isSpectator = !isHost && gameState.spectators?.[playerId] !== undefined;

  const questionsList = gameState.questions ?? [];
  const totalQuestions = questionsList.length || DEFAULT_QUESTION_COUNT;
  const currentQuestionIdx =
    questionsList.length > 0
      ? resolveQuestionIndex(questionsList, gameState.currentQuestionIndex)
      : gameState.currentQuestionIndex;
  const currentQuestion = questions[currentQuestionIdx];

  if (!hasJoined) {
    const isLobby = gameState.status === 'lobby';
    return (
      <div className={styles.joinOverlay}>
        <div className="glass-panel" style={{ padding: '2rem', textAlign: 'center', width: '100%', maxWidth: '400px' }}>
          <h2 style={{ marginBottom: '0.5rem', fontSize: '2rem' }}>
            {isHost ? 'Create Game' : 'Join Game'}
          </h2>
          {!isHost && !isLobby && (
            <p style={{ color: 'var(--secondary-color)', fontSize: '0.9rem', marginBottom: '1.5rem' }}>
              A game is currently in progress. You will join as a spectator and watch until the next round!
            </p>
          )}
          <form onSubmit={isHost ? joinAsHost : joinGameAsPlayer} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <input
              type="text"
              placeholder="Enter your name"
              className="input-field"
              value={playerName}
              onChange={(e) => setPlayerName(e.target.value)}
              maxLength={15}
              autoFocus
            />
            {actionError && (
              <p role="alert" style={{ color: 'var(--error)', fontSize: '0.9rem' }}>
                {actionError}
              </p>
            )}
            <button type="submit" className="btn btn-primary" disabled={!playerName.trim()}>
              {isHost ? 'Create & Join' : isLobby ? 'Join' : 'Join as Spectator'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <main className={styles.container}>
      <header className={styles.header}>
        <div className={styles.codeBadge}>PIN: {code}</div>
        <div style={{ fontWeight: 'bold' }}>
          {isHost && <span style={{ color: 'var(--secondary-color)', marginRight: '0.75rem' }}>HOST</span>}
          {isSpectator ? (
            <span style={{ color: 'var(--text-secondary)', display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
              <Eye size={16} /> Spectator
            </span>
          ) : (
            `Score: ${gameState.players?.[playerId]?.score || 0}`
          )}
        </div>
      </header>

      {actionError && (
        <div
          role="alert"
          style={{
            color: 'var(--error)',
            textAlign: 'center',
            marginBottom: '1rem',
            fontSize: '0.95rem',
          }}
        >
          {actionError}
        </div>
      )}

      {gameState.status === 'lobby' && (
        <div className={`${styles.lobby} animate-fade-in`}>
          <h1 style={{ fontSize: '3rem', marginBottom: '1rem' }}>Waiting for players...</h1>

          {isHost ? (
            <div className={styles.settingsPanel}>
              <h3 style={{ marginBottom: '1rem', color: 'var(--text-secondary)', fontSize: '1.25rem' }}>
                Game Length: <strong style={{ color: 'var(--secondary-color)' }}>{totalQuestions} Questions</strong>
              </h3>
              <div className={styles.presetsGroup}>
                {QUESTION_COUNT_PRESETS.map((count) => {
                  const isActive = totalQuestions === count;
                  return (
                    <button
                      key={count}
                      className={`${styles.presetBtn} ${isActive ? styles.activePreset : ''}`}
                      onClick={() => void setQuestionCount(count)}
                    >
                      {count} Qs
                    </button>
                  );
                })}
              </div>
              <button
                className="btn btn-primary"
                onClick={() => void startGame()}
                disabled={players.length === 0}
                style={{ marginTop: '1.5rem', width: '100%', maxWidth: '300px', animation: players.length > 0 ? 'pulse-glow 2s infinite' : 'none' }}
              >
                <Play size={24} />
                Start Game
              </button>
              <button
                className="btn btn-secondary"
                onClick={() => void leaveGame()}
                style={{ marginTop: '0.75rem', width: '100%', maxWidth: '300px' }}
              >
                Close Room
              </button>
            </div>
          ) : (
            <div className={styles.playerInfo}>
              <p style={{ fontSize: '1.25rem', color: 'var(--text-secondary)', marginBottom: '1rem' }}>
                Game length: <strong style={{ color: 'var(--secondary-color)' }}>{totalQuestions} questions</strong>
              </p>
              <p style={{ color: 'var(--text-secondary)', marginBottom: '1.5rem' }}>Waiting for host to start...</p>
              <button
                className="btn btn-secondary"
                onClick={() => void leaveGame()}
                style={{ width: '100%' }}
              >
                Leave Room
              </button>
            </div>
          )}

          <div className="glass-panel" style={{ width: '100%', padding: '2rem', marginTop: '2rem' }}>
            <h3 style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem', marginBottom: '1rem' }}>
              <Users size={24} /> Players Joined ({players.length})
            </h3>
            <div className={styles.playersGrid}>
              {players.map((p) => {
                const isMe = p.id === playerId;
                return (
                  <div key={p.id} className={`${styles.playerCard} ${isMe ? styles.currentPlayerCard : ''}`}>
                    {isMe && isEditingName ? (
                      <form onSubmit={handleRename} style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', width: '100%' }}>
                        <input
                          type="text"
                          className="input-field"
                          style={{ padding: '0.25rem 0.5rem', fontSize: '0.9rem', textAlign: 'center' }}
                          value={editNameVal}
                          onChange={(e) => setEditNameVal(e.target.value)}
                          maxLength={15}
                          autoFocus
                          required
                        />
                        <div style={{ display: 'flex', gap: '0.25rem', justifyContent: 'center' }}>
                          <button type="submit" className="btn btn-primary" style={{ padding: '0.25rem 0.5rem', fontSize: '0.8rem', minHeight: 'auto' }}>
                            Save
                          </button>
                          <button type="button" className="btn btn-secondary" style={{ padding: '0.25rem 0.5rem', fontSize: '0.8rem', minHeight: 'auto' }} onClick={() => setIsEditingName(false)}>
                            Cancel
                          </button>
                        </div>
                      </form>
                    ) : (
                      <>
                        <span style={{ fontWeight: 'bold' }}>{p.name} {isMe && ' (You)'}</span>
                        {isMe && (
                          <button
                            onClick={() => {
                              setEditNameVal(p.name);
                              setIsEditingName(true);
                            }}
                            className={styles.renameBtn}
                            style={{ marginTop: '0.5rem' }}
                          >
                            Rename
                          </button>
                        )}
                      </>
                    )}
                  </div>
                );
              })}
              {players.length === 0 && <p style={{ color: 'var(--text-secondary)' }}>No one has joined yet. Share the PIN!</p>}
            </div>
          </div>
        </div>
      )}

      {gameState.status === 'question' && currentQuestion && (
        <div className="animate-fade-in">
          <div style={{ textAlign: 'center', marginBottom: '1rem' }}>
            <div className={styles.progressText} style={{ display: 'inline-block', marginBottom: '0.5rem' }}>
              Question {gameState.currentQuestionIndex + 1} of {totalQuestions}
            </div>
            <div className={styles.timer}>{timeLeft}</div>
          </div>

          <div className={styles.questionCard}>
            {isSpectator && (
              <div className={styles.spectatorBadge}>
                <Eye size={16} /> Spectating
              </div>
            )}
            <h2 className={styles.questionText}>{currentQuestion.question}</h2>
          </div>

          <div className={styles.optionsGrid}>
            {currentQuestion.options.map((opt, i) => {
              const isSelected = lockedAnswer === i;

              return (
                <button
                  key={i}
                  className={`${styles.optionBtn} ${isSelected ? styles.selected : ''}`}
                  onClick={() => void submitAnswer(i)}
                  disabled={timeLeft === 0 || isSpectator}
                >
                  {opt}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {gameState.status === 'answer' && currentQuestion && (
        <div className="animate-fade-in">
          <div style={{ textAlign: 'center', marginBottom: '1rem' }}>
            <div className={styles.progressText} style={{ display: 'inline-block', marginBottom: '0.5rem' }}>
              Question {gameState.currentQuestionIndex + 1} of {totalQuestions}
            </div>
            <div className={styles.timer} style={{ visibility: 'hidden' }}>0</div>
          </div>

          <div className={styles.questionCard}>
            {isSpectator && (
              <div className={styles.spectatorBadge}>
                <Eye size={16} /> Spectating
              </div>
            )}
            <h2 className={styles.questionText}>{currentQuestion.question}</h2>
            <div className={styles.questionSource}>Source: {currentQuestion.source}</div>
          </div>

          <div className={styles.optionsGrid}>
            {currentQuestion.options.map((opt, i) => {
              const isCorrect = i === currentQuestion.answer;
              const wasMyPick = lockedAnswer === i;

              let btnClass = styles.optionBtn;
              if (isCorrect) btnClass += ` ${styles.correct}`;
              else if (wasMyPick) btnClass += ` ${styles.incorrect}`;
              else btnClass += ` ${styles.dimmed}`;

              return (
                <div key={i} className={btnClass} style={{ cursor: 'default' }}>
                  {opt}
                </div>
              );
            })}
          </div>

          {isHost && (
            <div style={{ textAlign: 'center', marginTop: '2rem' }}>
              <button className="btn btn-primary" onClick={() => void nextQuestion()}>
                Show Leaderboard
                <ArrowRight size={24} />
              </button>
            </div>
          )}

          <div style={{ textAlign: 'center', marginTop: '2rem', fontSize: '1.5rem', fontWeight: 'bold' }}>
            {isSpectator ? (
              <span style={{ color: 'var(--secondary-color)' }}>Spectating Round</span>
            ) : lockedAnswer === null ? (
              <span style={{ color: 'var(--text-secondary)' }}>No answer selected</span>
            ) : lockedAnswer === currentQuestion.answer ? (
              <span style={{ color: 'var(--success)' }}>Correct! +{earnedPoints}</span>
            ) : (
              <span style={{ color: 'var(--error)' }}>Incorrect</span>
            )}
          </div>
        </div>
      )}

      {gameState.status === 'round_leaderboard' && (
        <div className={`${styles.lobby} animate-fade-in`}>
          <h1 style={{ fontSize: '3rem', marginBottom: '2rem' }}>Leaderboard</h1>

          <div className={styles.leaderboard}>
            {rankedPlayers.map((p, i) => (
              <div key={p.id} className={styles.leaderboardRow}>
                <div style={{ display: 'flex', gap: '1rem', alignItems: 'center' }}>
                  <span style={{ opacity: 0.7, width: '2rem' }}>#{i + 1}</span>
                  <span>{p.name}</span>
                  {p.movement > 0 ? (
                    <span className={styles.movementUp}>↑ {p.movement}</span>
                  ) : p.movement < 0 ? (
                    <span className={styles.movementDown}>↓ {Math.abs(p.movement)}</span>
                  ) : (
                    <span className={styles.movementSame}>-</span>
                  )}
                </div>
                <div style={{ display: 'flex', gap: '1rem', alignItems: 'center' }}>
                  {p.pointsEarned > 0 ? (
                    <span style={{ color: 'var(--success)', fontSize: '1.2rem', fontWeight: 'bold' }}>+{p.pointsEarned}</span>
                  ) : (
                    <span style={{ color: 'var(--text-secondary)', fontSize: '1.2rem', fontWeight: 'bold' }}>+0</span>
                  )}
                  <span>{p.score}</span>
                </div>
              </div>
            ))}
          </div>

          {isHost && (
            <div style={{ textAlign: 'center', marginTop: '2rem' }}>
              <button className="btn btn-primary" onClick={() => void nextQuestion()}>
                {gameState.currentQuestionIndex + 1 >= totalQuestions ? 'Final Results' : 'Next Question'}
                <ArrowRight size={24} />
              </button>
            </div>
          )}
        </div>
      )}

      {gameState.status === 'leaderboard' && (
        <div className={`${styles.lobby} animate-fade-in`}>
          <Trophy size={64} color="var(--secondary-color)" style={{ marginBottom: '-1rem' }} />
          <h1 style={{ fontSize: '3rem', marginBottom: '2rem' }}>Final Scores</h1>

          <div className={styles.leaderboard}>
            {rankedPlayers.map((p, i) => (
              <div key={p.id} className={styles.leaderboardRow}>
                <div style={{ display: 'flex', gap: '1rem' }}>
                  <span style={{ opacity: 0.7 }}>#{i + 1}</span>
                  <span>{p.name}</span>
                </div>
                <span>{p.score}</span>
              </div>
            ))}
          </div>

          {isHost ? (
            <div style={{ display: 'flex', gap: '1rem', marginTop: '2rem' }}>
              <button className="btn btn-primary" onClick={() => void restartGame()}>
                Play Again
              </button>
              <button className="btn btn-secondary" onClick={() => void leaveGame()}>
                Exit Game
              </button>
            </div>
          ) : (
            <button className="btn btn-secondary" style={{ marginTop: '2rem' }} onClick={() => void leaveGame()}>
              Exit to Home
            </button>
          )}
        </div>
      )}

      {spectators.length > 0 && (
        <div className={styles.spectatorsContainer}>
          <span className={styles.spectatorsTitle}>
            <Eye size={16} /> Spectating ({spectators.length}):
          </span>
          <div className={styles.spectatorsTags}>
            {spectators.map((s, idx) => (
              <span key={idx} className={styles.spectatorTag}>{s.name}</span>
            ))}
          </div>
        </div>
      )}
    </main>
  );
}
