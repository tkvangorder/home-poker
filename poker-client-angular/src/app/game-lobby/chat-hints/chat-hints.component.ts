import { Component, Input, OnChanges, OnDestroy, signal } from '@angular/core';
import { ClientGameMessage, UserMessageEvent } from '../../game/game-events';

/** How long a hint stays on the table, fading as it goes. Matches the CSS animation. */
export const CHAT_HINT_MS = 5000;
/** The most hints on the table at once; an older one makes way for a newer one. */
export const MAX_CHAT_HINTS = 3;

interface ChatHint {
  id: number;
  sender: string;
  /** "says", or "said" for the local player's own message. */
  verb: string;
  message: string;
}

/**
 * Shows what players say, briefly, over the table: `Fred says "nice hand"`. Each hint
 * fades away over {@link CHAT_HINT_MS}. Only messages that arrive while the table is on
 * screen are shown; the full conversation is in the messages panel.
 */
@Component({
  selector: 'app-chat-hints',
  templateUrl: './chat-hints.component.html',
  styleUrl: './chat-hints.component.css',
})
export class ChatHintsComponent implements OnChanges, OnDestroy {
  /** The game's message log; chat messages added to it become hints. */
  @Input() messages: Array<ClientGameMessage | UserMessageEvent> = [];
  /** The local player: their own messages read `You said "…"`. */
  @Input() currentUserId = '';

  readonly hints = signal<ChatHint[]>([]);

  /** How many log entries have been looked at; null until the first log arrives. */
  private seen: number | null = null;
  private nextId = 1;
  private timers = new Map<number, ReturnType<typeof setTimeout>>();

  ngOnChanges(): void {
    // What was said before the table came on screen is not news.
    const from = this.seen ?? this.messages.length;
    this.seen = this.messages.length;
    for (const msg of this.messages.slice(from)) {
      if (msg.eventType !== 'game-message' || msg.kind !== 'chat') continue;
      // The player's own message is hinted too: typed from the action panel, it is the
      // only sign at the table that it was sent.
      const mine = this.currentUserId !== '' && msg.senderId === this.currentUserId;
      this.show(mine ? 'You' : (msg.senderName ?? msg.senderId ?? 'Someone'), mine, msg.message);
    }
  }

  ngOnDestroy(): void {
    this.timers.forEach((timer) => clearTimeout(timer));
    this.timers.clear();
  }

  private show(sender: string, mine: boolean, message: string): void {
    const id = this.nextId++;
    const hints = [...this.hints(), { id, sender, verb: mine ? 'said' : 'says', message }];
    for (const dropped of hints.splice(0, Math.max(0, hints.length - MAX_CHAT_HINTS))) {
      this.clearTimer(dropped.id);
    }
    this.hints.set(hints);
    this.timers.set(id, setTimeout(() => {
      this.timers.delete(id);
      this.hints.update((current) => current.filter((hint) => hint.id !== id));
    }, CHAT_HINT_MS));
  }

  private clearTimer(id: number): void {
    const timer = this.timers.get(id);
    if (timer != null) clearTimeout(timer);
    this.timers.delete(id);
  }
}
