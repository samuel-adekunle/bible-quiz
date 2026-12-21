import { useState, type FormEvent } from 'react';
import { ref, get, child, runTransaction } from 'firebase/database';
import { database } from '@/lib/firebase';
import {
  DEFAULT_QUESTION_COUNT,
  generateRoomCode,
  isValidRoomCode,
  ROOM_CODE_LENGTH,
  selectRandomQuestionIndices,
} from '@/lib/game';
import { navigate } from '@/router';
import { Users, Play, HelpCircle, X, BookOpen, Clock, Award } from 'lucide-react';
import questionsData from '@/data/questions.json';
import styles from './page.module.css';

const MAX_CREATE_ATTEMPTS = 5;

export interface HomeProps {
  uid: string;
}

export default function Home({ uid }: HomeProps) {
  const [joinCode, setJoinCode] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [showRules, setShowRules] = useState(false);

  const createGame = async (): Promise<void> => {
    if (!database) {
      setError('Firebase database is not configured.');
      return;
    }
    setIsLoading(true);
    setError('');

    try {
      for (let attempt = 0; attempt < MAX_CREATE_ATTEMPTS; attempt++) {
        const code = generateRoomCode();
        const result = await runTransaction(ref(database, `games/${code}`), (curr) => {
          if (curr !== null) {
            return;
          }
          return {
            status: 'lobby',
            hostUid: uid,
            currentQuestionIndex: 0,
            questions: selectRandomQuestionIndices(questionsData.length, DEFAULT_QUESTION_COUNT),
            createdAt: Date.now(),
          };
        });
        if (result.committed) {
          navigate(`/game/${code}`);
          return;
        }
      }
      setError('Could not allocate a unique room code. Try again.');
      setIsLoading(false);
    } catch (err) {
      console.error(err);
      setError('Failed to create game. Check connection.');
      setIsLoading(false);
    }
  };

  const joinGame = async (e: FormEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault();
    if (!database) {
      setError('Firebase database is not configured.');
      return;
    }
    const code = joinCode.trim().toUpperCase();
    if (!isValidRoomCode(code)) {
      setError('Enter a valid 4-character room code (A-Z, 0-9).');
      return;
    }

    setIsLoading(true);
    setError('');

    try {
      const dbRef = ref(database);
      const snapshot = await get(child(dbRef, `games/${code}`));

      if (snapshot.exists()) {
        navigate(`/game/${code}`);
      } else {
        setError('Game not found. Check the code and try again.');
        setIsLoading(false);
      }
    } catch (err) {
      console.error(err);
      setError('Failed to join game. Check connection.');
      setIsLoading(false);
    }
  };

  return (
    <main className={styles.main}>
      <div className={`${styles.hero} animate-fade-in`}>
        <div>
          <h1 className={styles.title}>
            Bible <span className="text-gradient">Trivia</span>
          </h1>
          <p className={styles.subtitle}>A real-time multiplayer party game</p>
        </div>

        <div className={`glass-panel ${styles.card}`}>
          <button
            className="btn btn-primary"
            onClick={createGame}
            disabled={isLoading}
            style={{ animation: 'pulse-glow 3s infinite' }}
          >
            <Play size={24} />
            {isLoading ? 'Creating...' : 'Create New Game'}
          </button>

          <div className={styles.divider}>Or join existing</div>

          <form onSubmit={joinGame} className={styles.joinForm}>
            <input
              type="text"
              placeholder="ENTER GAME CODE"
              className="input-field"
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value)}
              maxLength={ROOM_CODE_LENGTH}
              disabled={isLoading}
            />
            {error && <p style={{ color: 'var(--error)', fontSize: '0.9rem' }}>{error}</p>}
            <button
              type="submit"
              className="btn btn-secondary"
              disabled={isLoading || !joinCode}
            >
              <Users size={24} />
              Join Game
            </button>
          </form>
        </div>

        <button
          className={styles.rulesButton}
          onClick={() => setShowRules(true)}
        >
          <HelpCircle size={18} />
          How to Play
        </button>
      </div>

      {showRules && (
        <div className={styles.modalOverlay} onClick={() => setShowRules(false)}>
          <div className={`glass-panel ${styles.modalCard}`} onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className={styles.closeButton}
              aria-label="Close rules"
              onClick={() => setShowRules(false)}
            >
              <X size={20} />
            </button>

            <h2 className={styles.modalTitle}>How to Play</h2>

            <div className={styles.rulesContent}>
              <div className={styles.ruleSection}>
                <div className={styles.iconWrapper}>
                  <BookOpen size={24} />
                </div>
                <div className={styles.ruleText}>
                  <h3>Join the Game</h3>
                  <p>Create a game session to host, or join an active game with a 4-letter room code shared by the host.</p>
                </div>
              </div>

              <div className={styles.ruleSection}>
                <div className={styles.iconWrapper}>
                  <Clock size={24} />
                </div>
                <div className={styles.ruleText}>
                  <h3>Answer Speed Matters</h3>
                  <p>Each question has a limit of <strong>12 seconds</strong>. Answer as fast as possible to maximize your score!</p>
                </div>
              </div>

              <div className={styles.ruleSection}>
                <div className={styles.iconWrapper}>
                  <Award size={24} />
                </div>
                <div className={styles.ruleText}>
                  <h3>Points Scaling</h3>
                  <p>Points scale down linearly based on how long you take to answer correctly:</p>
                  <table className={styles.pointsTable}>
                    <thead>
                      <tr>
                        <th>Time Elapsed</th>
                        <th>Points Awarded</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td>0 – 2 seconds</td>
                        <td className={styles.pointsHighlight}>1,000 pts (Max)</td>
                      </tr>
                      <tr>
                        <td>2 – 3 seconds</td>
                        <td>900 pts</td>
                      </tr>
                      <tr>
                        <td>3 – 5 seconds</td>
                        <td>800 – 700 pts</td>
                      </tr>
                      <tr>
                        <td>5 – 8 seconds</td>
                        <td>600 – 400 pts</td>
                      </tr>
                      <tr>
                        <td>8 – 11 seconds</td>
                        <td>300 – 100 pts</td>
                      </tr>
                      <tr>
                        <td>11 – 12 seconds</td>
                        <td>50 pts</td>
                      </tr>
                      <tr>
                        <td>Incorrect / Time&apos;s up</td>
                        <td>0 pts</td>
                      </tr>
                    </tbody>
                  </table>
                  <p style={{ marginTop: '0.75rem', fontSize: '0.85rem' }}>
                    <em>Note: Answering times are measured locally on your device to ensure network lag does not affect your score.</em>
                  </p>
                </div>
              </div>
            </div>

            <div className={styles.modalFooter}>
              <button className="btn btn-primary" onClick={() => setShowRules(false)}>
                Got it!
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
