/**
 * Game commands sent from the client to the server via WebSocket.
 * The `user` field is never sent — it is injected server-side from the authenticated session.
 */

// --- Player Actions ---

export interface FoldAction {
  type: 'fold';
}

export interface CheckAction {
  type: 'check';
}

export interface CallAction {
  type: 'call';
  amount: number;
}

export interface BetAction {
  type: 'bet';
  amount: number;
}

export interface RaiseAction {
  type: 'raise';
  amount: number;
}

export type PlayerAction = FoldAction | CheckAction | CallAction | BetAction | RaiseAction;

// --- Game-Level Commands ---

export interface JoinGameCommand {
  commandId: 'join-game';
  gameId: string;
}

export interface StartGameCommand {
  commandId: 'start-game';
  gameId: string;
}

export interface PauseGameCommand {
  commandId: 'pause-game';
  gameId: string;
}

export interface ResumeGameCommand {
  commandId: 'resume-game';
  gameId: string;
}

export interface EndGameCommand {
  commandId: 'end-game';
  gameId: string;
}

export interface BuyInCommand {
  commandId: 'buy-in';
  gameId: string;
  amount: number;
}

export interface LeaveGameCommand {
  commandId: 'leave-game';
  gameId: string;
}

/** A seated player who is out of chips gives up their seat instead of rebuying; they stay in the game. */
export interface GiveUpSeatCommand {
  commandId: 'give-up-seat';
  gameId: string;
}

export interface GetGameStateCommand {
  commandId: 'get-game-state';
  gameId: string;
}

/** Asks which uploaded file is each user's profile picture; answered with a `profile-pictures` event. */
export interface GetProfilePicturesCommand {
  commandId: 'get-profile-pictures';
  gameId: string;
}

/** Says something to everyone in the game; answered with a `chat-message` event to all. */
export interface SendChatMessageCommand {
  commandId: 'send-chat-message';
  gameId: string;
  /** Trimmed by the server; at most `MAX_CHAT_MESSAGE_LENGTH` characters. */
  message: string;
}

/** The longest chat message the server accepts, in characters. */
export const MAX_CHAT_MESSAGE_LENGTH = 500;

// --- Table-Level Commands ---

export interface PlayerActionCommand {
  commandId: 'player-action-command';
  gameId: string;
  tableId: string;
  action: PlayerAction;
}

export interface PlayerIntentCommand {
  commandId: 'player-intent';
  gameId: string;
  tableId: string;
  action: PlayerAction;
}

export interface ShowCardsCommand {
  commandId: 'show-cards';
  gameId: string;
  tableId: string;
  /** Which hole cards to show, in deal order (0 and/or 1). Omitted or empty shows both. */
  cardIndexes?: number[];
}

/** Plays an emote over the sender's own seat; answered with `player-emoted` to the table. */
export interface SendEmoteCommand {
  commandId: 'send-emote';
  gameId: string;
  tableId: string;
  /** The server's `Emote` name, e.g. `NICE_HAND`. */
  emote: string;
}

/** Throws something at another player at the table; answered with `item-thrown` to the table. */
export interface ThrowItemCommand {
  commandId: 'throw-item';
  gameId: string;
  tableId: string;
  /** The server's `ThrowableItem` name, e.g. `TOMATO`. */
  item: string;
  targetUserId: string;
}

export interface PostBlindCommand {
  commandId: 'post-blind';
  gameId: string;
  tableId: string;
}

export interface GetTableStateCommand {
  commandId: 'get-table-state';
  gameId: string;
  tableId: string;
}

/** A seated player who was marked away for letting their timer run out says they are back. */
export interface ImBackCommand {
  commandId: 'im-back';
  gameId: string;
}

export type GameCommand =
  | JoinGameCommand
  | StartGameCommand
  | PauseGameCommand
  | ResumeGameCommand
  | EndGameCommand
  | BuyInCommand
  | LeaveGameCommand
  | GiveUpSeatCommand
  | ImBackCommand
  | PlayerActionCommand
  | PlayerIntentCommand
  | ShowCardsCommand
  | SendEmoteCommand
  | ThrowItemCommand
  | PostBlindCommand
  | GetGameStateCommand
  | GetProfilePicturesCommand
  | SendChatMessageCommand
  | GetTableStateCommand;
