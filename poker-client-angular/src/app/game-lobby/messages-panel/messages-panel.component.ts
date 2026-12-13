import {
  AfterViewChecked, Component, ElementRef, EventEmitter, Input, OnChanges, Output, ViewChild,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MAX_CHAT_MESSAGE_LENGTH } from '../../game/game-commands';
import { ClientGameMessage, UserMessageEvent } from '../../game/game-events';

type DisplayMessage = ClientGameMessage | UserMessageEvent;

/** How close to the end of the log (px) still counts as "reading the latest messages". */
const FOLLOW_THRESHOLD_PX = 24;

@Component({
  selector: 'app-messages-panel',
  imports: [CommonModule, FormsModule],
  templateUrl: './messages-panel.component.html',
})
export class MessagesPanelComponent implements OnChanges, AfterViewChecked {
  @Input() messages: DisplayMessage[] = [];
  /** The local player, so their own chat messages can be told apart. */
  @Input() currentUserId = '';
  /** What the local player typed to say to the game, trimmed and not empty. */
  @Output() sendChat = new EventEmitter<string>();

  @ViewChild('log') private log?: ElementRef<HTMLElement>;

  readonly maxLength = MAX_CHAT_MESSAGE_LENGTH;
  draft = '';

  /** True while the log is scrolled to the end; new messages then keep it there. */
  private following = true;
  private scrollPending = true;

  ngOnChanges(): void {
    this.scrollPending = this.following;
  }

  ngAfterViewChecked(): void {
    if (!this.scrollPending) return;
    this.scrollPending = false;
    const el = this.log?.nativeElement;
    if (el) el.scrollTop = el.scrollHeight;
  }

  /** Scrolling up to read older messages stops the log from following new ones. */
  onScroll(): void {
    const el = this.log?.nativeElement;
    if (!el) return;
    this.following = el.scrollHeight - el.scrollTop - el.clientHeight <= FOLLOW_THRESHOLD_PX;
  }

  send(): void {
    const message = this.draft.trim();
    if (!message) return;
    this.sendChat.emit(message);
    this.draft = '';
    // Sending is a reason to see the answer: go back to following the log.
    this.following = true;
  }

  isShowdown(msg: DisplayMessage): boolean {
    return msg.eventType === 'game-message' && (msg as ClientGameMessage).kind === 'showdown';
  }

  isAction(msg: DisplayMessage): boolean {
    return msg.eventType === 'game-message' && (msg as ClientGameMessage).kind === 'action';
  }

  isChat(msg: DisplayMessage): boolean {
    return msg.eventType === 'game-message' && (msg as ClientGameMessage).kind === 'chat';
  }

  isMine(msg: DisplayMessage): boolean {
    return this.currentUserId !== '' && (msg as ClientGameMessage).senderId === this.currentUserId;
  }

  chatSender(msg: DisplayMessage): string {
    const chat = msg as ClientGameMessage;
    return this.isMine(msg) ? 'You' : (chat.senderName ?? chat.senderId ?? '');
  }

  getMessageClass(msg: DisplayMessage): string {
    if (msg.eventType === 'user-message') {
      switch (msg.severity) {
        case 'ERROR': return 'text-error';
        case 'WARNING': return 'text-warning';
      }
    }
    return '';
  }
}
