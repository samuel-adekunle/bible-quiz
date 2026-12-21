# Changelog

All notable changes to this project will be documented in this file.

## [1.1.2] - 2026-06-07

### Added
- **Spectator Mode**: Allowed players joining mid-game to spectate the questions and leaderboards, and be automatically promoted to active players when the next round starts.
- **Inline Renaming**: Enabled players to easily change their names directly from their player cards in the lobby.
- **Leave Room Flow**: Added options for players to leave rooms at any time, returning them safely to the home page.
- **Host Room Control**: Added ability for hosts to close and delete room resources on demand, which alerts other players and returns them to the home screen.

### Changed
- **Lobby Redesign**: Hosts can now click "Play Again" on the final leaderboard to restart the quiz in the same room with a fresh set of random questions.
- **Room Validation**: Added detection for invalid or deleted room PIN codes to prevent loading hangs, redirecting players to home.

## [1.1.1] - 2026-06-07

### Changed
- **Balanced Option Lengths**: Balanced option lengths across all 12 partitioned files (1,200 questions total) in `questions.json` and `raw_questions.json`, expanding distractors and standardizing option complexity to eliminate visual giveaways.
- **Question Alignment & Fixes**: Corrected factuality, spelling, formatting, duplicate correct options, and index mapping alignment errors discovered during the review of the partitioned question files.

## [1.1.0] - 2026-06-07

### Added
- **How to Play Screen**: Added an interactive "How to Play" rules modal on the home page with a sleek blurred background and icons detailing the game's mechanics.
- **Change Answer Ability**: Added the feature for players to change their selected answer as many times as they want while the timer is active.
- **Expanded Question Bank**: Significantly expanded the Bible trivia questions database with a rich set of categories and difficulty levels.

### Changed
- **Timer & Points Scaling**:
  - Increased the question timer limit from 10 seconds to **12 seconds**.
  - Redesigned the scoring system to reward speed. Point distribution is now:
    - Answer within 0-2 seconds: **1,000 points**
    - 2-3 seconds: **900 points**
    - 3-4 seconds: **800 points**
    - 4-5 seconds: **700 points**
    - 5-6 seconds: **600 points**
    - 6-7 seconds: **500 points**
    - 7-8 seconds: **400 points**
    - 8-9 seconds: **300 points**
    - 9-10 seconds: **200 points**
    - 10-11 seconds: **100 points**
    - 11-12 seconds: **50 points**
    - Over 12 seconds or Incorrect: **0 points**
  - Adjusted host-client speed/latency calculation to account for host performance advantages and match-start timing alignment.
- **Timer Execution**: Questions now run for the full 12 seconds instead of ending early when all players have answered, giving players the entire window to change their selection.
- **Terminology Clean-up**: Replaced the "locked in" concept and text with "selected". Selected options are styled in purple, and round results show "No answer selected" instead of "No answer locked in".

---

## [1.0.0] - 2026-06-07

### Added
- **Real-time Multiplayer Lobby**: Join/create game lobbies using unique 4-character codes via Firebase Realtime Database.
- **Interactive Quiz Interface**: Host dashboard and player panels showing real-time question states, answers, and scores.
- **Theme**: Premium modern dark mode interface using glassmorphism, HSL custom colors, and fluid CSS animations.
