import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup, act } from "@testing-library/react";
import App from "../src/App";
import {
  CONNECTION_MODES,
  getDefaultMode,
  getOnlineServerUrl,
} from "../src/config";

let mockSocket;

function createMockSocket() {
  const listeners = {};
  return {
    id: "mock-socket-1",
    connected: false,
    on: vi.fn((event, handler) => {
      listeners[event] = handler;
    }),
    emit: vi.fn(),
    disconnect: vi.fn(() => {
      mockSocket.connected = false;
    }),
    triggerServerEvent(event, payload) {
      if (event === "connect") {
        this.connected = true;
      } else if (event === "disconnect") {
        this.connected = false;
      }
      if (listeners[event]) {
        listeners[event](payload);
      }
    },
  };
}

vi.mock("socket.io-client", () => ({
  io: vi.fn(() => {
    mockSocket = createMockSocket();
    return mockSocket;
  }),
}));

beforeEach(() => {
  vi.spyOn(window, "alert").mockImplementation(() => {});
  vi.spyOn(window, "confirm").mockImplementation(() => true);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

function enterPlayingRoom({ player = "X", duration = 120 } = {}) {
  render(<App />);

  act(() => {
    mockSocket.triggerServerEvent("connect");
  });

  fireEvent.change(screen.getByPlaceholderText("Room name"), {
    target: { value: "arena-1" },
  });

  fireEvent.click(
    screen.getByText(player === "X" ? "Create Room" : "Join Room")
  );

  act(() => {
    mockSocket.triggerServerEvent("room-ready", {
      room: "arena-1",
      player,
    });
    mockSocket.triggerServerEvent("game-start", { duration });
    mockSocket.triggerServerEvent("game-state", {
      board: Array(9).fill(""),
      turn: "X",
      scores: { X: 0, O: 0, draws: 0 },
      roundFinished: false,
      winner: null,
      timeUp: false,
      roundNumber: 1,
      duration,
    });
  });
}

describe("Connection Configuration & Lobby", () => {
  it("defaults to LAN on localhost and strips trailing slashes from VITE_SERVER_URL", () => {
    expect(getDefaultMode()).toBe(CONNECTION_MODES.LAN);

    vi.stubEnv("VITE_SERVER_URL", "https://example.fly.dev/ ");
    expect(getOnlineServerUrl()).toBe("https://example.fly.dev");
  });

  it("connects to server, creates a room, and enters waiting state", () => {
    render(<App />);

    expect(
      screen.getByText("Connecting to http://localhost:3000...")
    ).toBeInTheDocument();

    act(() => {
      mockSocket.triggerServerEvent("connect");
    });

    expect(
      screen.getByText("Connected to http://localhost:3000")
    ).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText("Room name"), {
      target: { value: "room-42" },
    });
    fireEvent.click(screen.getByText("Create Room"));

    expect(mockSocket.emit).toHaveBeenCalledWith("create-room", {
      roomName: "room-42",
      duration: 120,
    });

    act(() => {
      mockSocket.triggerServerEvent("room-ready", {
        room: "room-42",
        player: "X",
      });
    });

    expect(screen.getByText("Waiting for opponent...")).toBeInTheDocument();
    expect(screen.getByText("You are Player X")).toBeInTheDocument();
  });
});

describe("Tic-Tac-Toe Timer & Reset Tests", () => {
  it("counts down once game-start fires and emits time-up at zero", () => {
    vi.useFakeTimers();
    enterPlayingRoom({ player: "X", duration: 120 });

    expect(screen.getByText("02:00")).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.getByText("01:59")).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(119000);
    });
    expect(screen.getByText("00:00")).toBeInTheDocument();
    expect(mockSocket.emit).toHaveBeenCalledWith("time-up");

    act(() => {
      mockSocket.triggerServerEvent("game-state", {
        board: Array(9).fill(""),
        turn: "X",
        scores: { X: 0, O: 0, draws: 0 },
        roundFinished: true,
        winner: null,
        timeUp: true,
        roundNumber: 1,
        duration: 120,
      });
    });

    expect(screen.getByText("Time's up!")).toBeInTheDocument();

    // Resetting scores after time-up should restore the full round timer
    fireEvent.click(screen.getByText("Reset Scores"));
    expect(mockSocket.emit).toHaveBeenCalledWith("reset-scores");

    act(() => {
      mockSocket.triggerServerEvent("game-state", {
        board: Array(9).fill(""),
        turn: "X",
        scores: { X: 0, O: 0, draws: 0 },
        roundFinished: false,
        winner: null,
        timeUp: false,
        roundNumber: 1,
        duration: 120,
      });
    });

    expect(screen.getByText("02:00")).toBeInTheDocument();
  });
});

describe("Tic-Tac-Toe Multiplayer Turn & Winning Tests", () => {
  const winningCombinations = [
    { name: "top row", line: [0, 1, 2] },
    { name: "middle row", line: [3, 4, 5] },
    { name: "bottom row", line: [6, 7, 8] },
    { name: "left column", line: [0, 3, 6] },
    { name: "middle column", line: [1, 4, 7] },
    { name: "right column", line: [2, 5, 8] },
    { name: "main diagonal", line: [0, 4, 8] },
    { name: "other diagonal", line: [2, 4, 6] },
  ];

  it("allows moves only on the player's turn and blocks occupied squares", () => {
    enterPlayingRoom({ player: "X" });

    const squares = document.querySelectorAll(".square");
    expect(screen.getByText("Your turn!")).toBeInTheDocument();

    fireEvent.click(squares[0]);
    expect(mockSocket.emit).toHaveBeenCalledWith("make-move", { index: 0 });

    const nextBoard = Array(9).fill("");
    nextBoard[0] = "X";

    act(() => {
      mockSocket.triggerServerEvent("game-state", {
        board: nextBoard,
        turn: "O",
        scores: { X: 0, O: 0, draws: 0 },
        roundFinished: false,
        winner: null,
        timeUp: false,
        roundNumber: 1,
        duration: 120,
      });
    });

    expect(squares[0]).toHaveTextContent("X");
    expect(screen.getByText("Opponent's turn...")).toBeInTheDocument();

    // Out-of-turn click should not emit make-move
    mockSocket.emit.mockClear();
    fireEvent.click(squares[1]);
    expect(mockSocket.emit).not.toHaveBeenCalled();
  });

  winningCombinations.forEach(({ name, line }) => {
    it(`highlights winning squares and declares victory for ${name}`, () => {
      enterPlayingRoom({ player: "X" });

      const board = Array(9).fill("");
      line.forEach((idx) => {
        board[idx] = "X";
      });

      act(() => {
        mockSocket.triggerServerEvent("game-state", {
          board,
          turn: "X",
          scores: { X: 1, O: 0, draws: 0 },
          roundFinished: true,
          winner: "X",
          timeUp: false,
          roundNumber: 1,
          duration: 120,
        });
      });

      expect(screen.getByText("You win this round! 🎉")).toBeInTheDocument();

      const squares = document.querySelectorAll(".square");
      line.forEach((idx) => {
        expect(squares[idx]).toHaveClass("winning-square");
      });
    });
  });

  it("returns cleanly to lobby when opponent leaves or socket disconnects", () => {
    enterPlayingRoom({ player: "O" });

    act(() => {
      mockSocket.triggerServerEvent("opponent-left");
    });

    expect(screen.getByText("Create or Join a Room")).toBeInTheDocument();
  });
});
