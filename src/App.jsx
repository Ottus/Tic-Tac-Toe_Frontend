import { useState, useEffect, useRef } from "react";
import { io } from "socket.io-client";
import {
  CONNECTION_MODES,
  getDefaultMode,
  getServerUrl,
} from "./config";
import "./App.css";

const winningLines = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
];

const emptyBoard = Array(9).fill("");

function App() {
  // Multiplayer states
  const [myPlayer, setMyPlayer] = useState(null);
  const [roomName, setRoomName] = useState("");
  const [gameMode, setGameMode] = useState("lobby");

  // LAN vs online connection mode (see src/config.js)
  const [connectionMode, setConnectionMode] = useState(getDefaultMode);
  const [isConnected, setIsConnected] = useState(false);

  const socketRef = useRef(null);
  const gameModeRef = useRef("lobby");
  const roundNumberRef = useRef(null);
  const wasRoundFinishedRef = useRef(false);
  const hadProgressRef = useRef(false);
  const timeUpSentRef = useRef(false);

  // Game states
  const [board, setBoard] = useState(emptyBoard);
  const [isXTurn, setIsXTurn] = useState(true);

  const [scores, setScores] = useState({
    X: 0,
    O: 0,
    draws: 0,
  });

  // Timer states
  const [selectedTime, setSelectedTime] = useState(2);
  const selectedTimeRef = useRef(selectedTime);
  const [timeLeft, setTimeLeft] = useState(120);
  const [gameStarted, setGameStarted] = useState(false);

  // Round states
  const [roundFinished, setRoundFinished] = useState(false);
  const [roundWinner, setRoundWinner] = useState(null);
  const [timeUp, setTimeUp] = useState(false);
  const [waitingNextRound, setWaitingNextRound] = useState(false);

  // Derived values
  const grandWinner =
    scores.X >= 3 ? "X" : scores.O >= 3 ? "O" : null;

  const opponent =
    myPlayer === "X" ? "O" : "X";

  const isMyTurn =
    myPlayer === "X" ? isXTurn : !isXTurn;

  const minutes = Math.floor(timeLeft / 60);
  const seconds = timeLeft % 60;

  const formattedTime =
    `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;

  // Server URL for the selected connection mode
  const serverUrl = getServerUrl(connectionMode);
  const socketConnected = Boolean(serverUrl) && isConnected;

  function switchConnectionMode(nextMode) {
    if (nextMode === connectionMode) return;
    setIsConnected(false);
    setConnectionMode(nextMode);
  }

  // Socket connection — re-created whenever the target server URL changes
  useEffect(() => {
    function updateGameMode(nextMode) {
      gameModeRef.current = nextMode;
      setGameMode(nextMode);
    }

    function resetToLobby() {
      updateGameMode("lobby");
      setMyPlayer(null);

      setBoard(emptyBoard);
      setIsXTurn(true);
      setScores({ X: 0, O: 0, draws: 0 });

      setGameStarted(false);
      setRoundFinished(false);
      setRoundWinner(null);
      setTimeUp(false);
      setWaitingNextRound(false);
      setTimeLeft(selectedTimeRef.current * 60);

      roundNumberRef.current = null;
      wasRoundFinishedRef.current = false;
      hadProgressRef.current = false;
      timeUpSentRef.current = false;
    }

    const socket = serverUrl ? io(serverUrl) : null;
    socketRef.current = socket;

    if (!socket) return undefined;

    socket.on("connect", () => {
      console.log("Connected to server:", socket.id);
      setIsConnected(true);
    });

    socket.on("disconnect", () => {
      setIsConnected(false);
      // Server removes disconnected sockets from rooms; return to lobby if in a room
      if (gameModeRef.current !== "lobby") {
        resetToLobby();
      }
    });

    socket.on("connect_error", (error) => {
      console.error("Connection error:", error.message);
      setIsConnected(false);
    });

    // Room created or joined
    socket.on("room-ready", ({ room, player }) => {
      setMyPlayer(player);
      setRoomName(room);
      updateGameMode("waiting");
    });

    // Both players are connected
    socket.on("game-start", ({ duration }) => {
      updateGameMode("playing");

      setTimeLeft(duration);
      setGameStarted(true);
      setWaitingNextRound(false);

      timeUpSentRef.current = false;
      wasRoundFinishedRef.current = false;
      hadProgressRef.current = false;
      roundNumberRef.current = 1;
    });

    // Receive updated game state from server
    socket.on("game-state", (data) => {
      const isBoardEmpty = data.board.every((cell) => cell === "");
      const areScoresZero =
        data.scores.X === 0 && data.scores.O === 0 && data.scores.draws === 0;
      const isNewRound = roundNumberRef.current !== data.roundNumber;
      const isScoreReset =
        !data.roundFinished &&
        isBoardEmpty &&
        areScoresZero &&
        (wasRoundFinishedRef.current || hadProgressRef.current);

      setBoard(data.board);
      setIsXTurn(data.turn === "X");
      setScores(data.scores);

      setRoundFinished(data.roundFinished);
      setRoundWinner(data.winner);
      setTimeUp(data.timeUp);

      if (!data.roundFinished) {
        setWaitingNextRound(false);
      }

      // Reset timer when a new round begins or scores are reset
      if (isNewRound || isScoreReset) {
        roundNumberRef.current = data.roundNumber;
        setTimeLeft(data.duration);
        setGameStarted(true);
        timeUpSentRef.current = false;
      }

      wasRoundFinishedRef.current = data.roundFinished;
      hadProgressRef.current = !isBoardEmpty || !areScoresZero;
    });

    // Opponent disconnects
    socket.on("opponent-left", () => {
      alert("Your opponent has left the game.");
      resetToLobby();
    });

    // Room errors
    socket.on("room-error", (message) => {
      alert(message);
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [serverUrl]);

  // Create room
  function createRoom() {
    if (!roomName.trim()) {
      alert("Please enter a room name.");
      return;
    }

    if (!socketRef.current?.connected) {
      alert("Not connected to the server. Please try again.");
      return;
    }

    socketRef.current.emit("create-room", {
      roomName: roomName.trim(),
      duration: selectedTime * 60,
    });
  }

  // Join room
  function joinRoom() {
    if (!roomName.trim()) {
      alert("Please enter a room name.");
      return;
    }

    if (!socketRef.current?.connected) {
      alert("Not connected to the server. Please try again.");
      return;
    }

    socketRef.current.emit("join-room", {
      roomName: roomName.trim(),
    });
  }

  // Timer countdown
  useEffect(() => {
    if (
      !gameStarted ||
      roundFinished ||
      timeLeft <= 0 ||
      gameMode !== "playing"
    ) {
      return undefined;
    }

    const timer = setInterval(() => {
      setTimeLeft((previous) => Math.max(previous - 1, 0));
    }, 1000);

    return () => clearInterval(timer);
  }, [gameStarted, roundFinished, gameMode, timeLeft]);

  // Tell the server when time is up
  useEffect(() => {
    if (
      timeLeft === 0 &&
      gameStarted &&
      !roundFinished &&
      !timeUpSentRef.current
    ) {
      timeUpSentRef.current = true;
      socketRef.current?.emit("time-up");
    }
  }, [timeLeft, gameStarted, roundFinished]);

  // Handle player moves
  function handleClick(index) {
    if (!gameStarted) return;
    if (roundFinished || grandWinner) return;
    if (!isMyTurn) return;
    if (board[index] !== "") return;
    if (timeLeft === 0) return;

    socketRef.current?.emit("make-move", { index });
  }

  // Start next round
  function nextRound() {
    if (!roundFinished || grandWinner || waitingNextRound) return;

    setWaitingNextRound(true);
    socketRef.current?.emit("next-round");
  }

  // Reset scores
  function resetScores() {
    if (!window.confirm("Are you sure you want to reset the scores?")) {
      return;
    }

    socketRef.current?.emit("reset-scores");
  }

  // Change game time
  function changeTime(minute) {
    if (gameMode !== "lobby") return;

    setSelectedTime(minute);
    selectedTimeRef.current = minute;
    setTimeLeft(minute * 60);
  }

  return (
    <div className="game">
      <h1>Tic-Tac-Toe</h1>

      {/* LOBBY */}
      {gameMode === "lobby" && (
        <div className="player-settings">
          <h3>Create or Join a Room</h3>

          <input
            type="text"
            placeholder="Room name"
            value={roomName}
            onChange={(e) => setRoomName(e.target.value)}
          />

          {/* CONNECTION MODE */}
          <div className="time-settings">
            <h3>Connection Mode</h3>

            <div className="time-options">
              <button
                className={
                  connectionMode === CONNECTION_MODES.LAN
                    ? "active-time"
                    : ""
                }
                onClick={() => switchConnectionMode(CONNECTION_MODES.LAN)}
              >
                Local Network
              </button>

              <button
                className={
                  connectionMode === CONNECTION_MODES.ONLINE
                    ? "active-time"
                    : ""
                }
                onClick={() => switchConnectionMode(CONNECTION_MODES.ONLINE)}
              >
                Online
              </button>
            </div>

            <p className="connection-status">
              {serverUrl
                ? socketConnected
                  ? `Connected to ${serverUrl}`
                  : `Connecting to ${serverUrl}...`
                : "Online server is not configured. Set VITE_SERVER_URL."}
            </p>
          </div>

          <div className="time-settings">
            <h3>Choose Game Time</h3>

            <div className="time-options">
              {[1, 2, 3, 5].map((minute) => (
                <button
                  key={minute}
                  className={
                    selectedTime === minute ? "active-time" : ""
                  }
                  onClick={() => changeTime(minute)}
                >
                  {minute} Min
                </button>
              ))}
            </div>
          </div>

          <div className="room-buttons">
            <button className="restart" onClick={createRoom}>
              Create Room
            </button>

            <button className="restart" onClick={joinRoom}>
              Join Room
            </button>
          </div>
        </div>
      )}

      {/* WAITING */}
      {gameMode === "waiting" && (
        <div className="player-settings">
          <h3>Waiting for opponent...</h3>

          <p>
            Room: <strong>{roomName}</strong>
          </p>

          <p>You are Player {myPlayer}</p>

          <p>Share your room name with your opponent.</p>
        </div>
      )}

      {/* GAME */}
      {gameMode === "playing" && (
        <>
          {/* SCOREBOARD */}
          <div className="scoreboard">
            <p>
              You ({myPlayer}): {scores[myPlayer]}
            </p>

            <p>
              Opponent ({opponent}): {scores[opponent]}
            </p>

            <p>Draws: {scores.draws}</p>

            <h3>First to 3 wins!</h3>
          </div>

          {/* TIMER */}
          <div className="timer">
            <h3>Time Left</h3>
            <h2>{formattedTime}</h2>
          </div>

          {/* GAME STATUS */}
          <h2 className="game-status">
            {grandWinner
              ? grandWinner === myPlayer
                ? "You WIN THE CHAMPIONSHIP! 🏆"
                : "You lose the championship."
              : roundWinner
              ? roundWinner === myPlayer
                ? "You win this round! 🎉"
                : "Opponent wins this round!"
              : roundFinished && timeUp
              ? "Time's up!"
              : roundFinished
              ? "It's a draw!"
              : isMyTurn
              ? "Your turn!"
              : "Opponent's turn..."}
          </h2>

          {/* BOARD */}
          <div className="board">
            {board.map((square, index) => {
              const isWinningSquare =
                roundWinner &&
                winningLines.some(
                  (line) =>
                    line.includes(index) &&
                    line.every(
                      (i) => board[i] === roundWinner
                    )
                );

              return (
                <button
                  className={`square ${
                    isWinningSquare ? "winning-square" : ""
                  }`}
                  key={index}
                  onClick={() => handleClick(index)}
                  disabled={
                    !gameStarted ||
                    !!grandWinner ||
                    roundFinished ||
                    !isMyTurn ||
                    square !== "" ||
                    timeLeft === 0
                  }
                >
                  {square}
                </button>
              );
            })}
          </div>

          {/* BUTTONS */}
          {roundFinished && !grandWinner && (
            <button
              className="restart"
              onClick={nextRound}
              disabled={waitingNextRound}
            >
              {waitingNextRound ? "Waiting for opponent..." : "Next Round"}
            </button>
          )}

          <button className="restart" onClick={resetScores}>
            Reset Scores
          </button>
        </>
      )}
    </div>
  );
}

export default App;
