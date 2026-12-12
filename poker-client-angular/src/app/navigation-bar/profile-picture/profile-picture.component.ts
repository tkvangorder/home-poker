import { Component, inject } from '@angular/core';
import { AsyncPipe } from '@angular/common';
import { Observable, of } from 'rxjs';
import { Modal, ModalComponent, ModalOptions } from '../../modal/modal.component';
import { UserService } from '../../user/user-service';
import { UserPictureService } from '../../user/user-picture.service';
import { squarePicture } from '../../user/square-picture';

/** Lets the signed-in user set or remove the picture shown on their seat at the table. */
@Component({
  selector: 'app-profile-picture',
  templateUrl: './profile-picture.component.html',
  imports: [ModalComponent, AsyncPipe],
})
export class ProfilePictureComponent implements Modal {
  private readonly userService = inject(UserService);
  private readonly pictureService = inject(UserPictureService);

  modalOptions: ModalOptions = {
    id: 'profile-picture',
    title: 'Profile picture',
    buttons: [{ label: 'Done', type: 'cancel' }],
  };

  private readonly user = this.userService.getCurrentUser();
  readonly initial = (this.user?.alias || this.user?.name || this.user?.id || '?').charAt(0).toUpperCase();
  readonly picture$: Observable<string | null> = this.user?.id ? this.pictureService.observe(this.user.id) : of(null);

  busy = false;
  error = '';

  /** Overridable in tests, where there is no canvas to resize with. */
  prepare: (file: Blob) => Promise<Blob> = squarePicture;

  async onFileChosen(input: HTMLInputElement): Promise<void> {
    const file = input.files?.[0];
    input.value = '';
    const userId = this.user?.id;
    if (!file || !userId) return;

    this.busy = true;
    this.error = '';
    try {
      const picture = await this.prepare(file);
      this.pictureService.upload(userId, picture).subscribe({
        next: () => (this.busy = false),
        error: (err: { message?: string }) => this.fail(err?.message || 'The picture could not be saved.'),
      });
    } catch (err) {
      this.fail((err as Error).message);
    }
  }

  remove(): void {
    const userId = this.user?.id;
    if (!userId) return;
    this.busy = true;
    this.error = '';
    this.pictureService.remove(userId).subscribe({
      next: () => (this.busy = false),
      error: (err: { message?: string }) => this.fail(err?.message || 'The picture could not be removed.'),
    });
  }

  private fail(message: string): void {
    this.busy = false;
    this.error = message;
  }
}
