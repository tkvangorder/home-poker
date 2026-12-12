import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import {
  BehaviorSubject,
  Observable,
  catchError,
  distinctUntilChanged,
  map,
  of,
  shareReplay,
  switchMap,
  tap,
} from 'rxjs';

/** User ID -> ID of the uploaded file that is their profile picture. */
type PictureFileIds = Readonly<Record<string, string>>;

/**
 * Profile pictures, by user ID.
 *
 * One request (`GET /users/pictures`) says which file is each user's picture; a
 * user who is not in that map has none. The picture itself is an uploaded file,
 * fetched with the user's token and handed out as an object URL, which works
 * both in an `<img>` and as the source of a Phaser texture.
 */
@Injectable({
  providedIn: 'root',
})
export class UserPictureService {
  private readonly http = inject(HttpClient);
  private readonly fileIds$ = new BehaviorSubject<PictureFileIds>({});
  private requested = false;
  /**
   * Object URL per picture file. A file never changes (a new picture is a new
   * file), so each is fetched once and kept for the session.
   */
  private readonly fileUrls = new Map<string, Observable<string | null>>();

  /** The user's picture URL, or null. Emits again when their picture changes. */
  observe(userId: string): Observable<string | null> {
    if (!this.requested) this.refresh();
    return this.fileIds$.pipe(
      map((ids) => ids[userId] ?? null),
      distinctUntilChanged(),
      switchMap((fileId) => (fileId ? this.fileUrl(fileId) : of(null))),
      distinctUntilChanged(),
    );
  }

  /**
   * Take a fresh answer about some users that arrived another way: in a game, the
   * game's WebSocket answers for that game's players (`profile-pictures` event).
   * `userIds` are the users the answer covers: one of them missing from `ids` has
   * no picture any more. What is known about everyone else is kept.
   */
  updatePictureFileIds(ids: PictureFileIds, userIds: Iterable<string>): void {
    const next: Record<string, string> = { ...this.fileIds$.value };
    for (const userId of userIds) delete next[userId];
    this.fileIds$.next({ ...next, ...ids });
  }

  /** Ask the server (REST) again who has which picture. */
  refresh(): void {
    this.requested = true;
    this.http
      .get<PictureFileIds>('/users/pictures')
      .pipe(catchError(() => of(null)))
      .subscribe((ids) => {
        if (ids) this.fileIds$.next(ids);
      });
  }

  /** Replace the user's picture. */
  upload(userId: string, image: Blob): Observable<void> {
    const form = new FormData();
    form.append('file', image, 'picture');
    return this.http.put<{ fileId: string }>(this.pictureUrl(userId), form).pipe(
      tap(({ fileId }) => {
        // We already hold the image: no need to download what was just uploaded.
        this.fileUrls.set(fileId, of(URL.createObjectURL(image)));
        this.fileIds$.next({ ...this.fileIds$.value, [userId]: fileId });
      }),
      map(() => undefined),
    );
  }

  /** Remove the user's picture. */
  remove(userId: string): Observable<void> {
    return this.http.delete<void>(this.pictureUrl(userId)).pipe(
      tap(() => {
        const { [userId]: _removed, ...rest } = this.fileIds$.value;
        this.fileIds$.next(rest);
      }),
    );
  }

  private pictureUrl(userId: string): string {
    return `/users/${encodeURIComponent(userId)}/picture`;
  }

  private fileUrl(fileId: string): Observable<string | null> {
    let url$ = this.fileUrls.get(fileId);
    if (!url$) {
      url$ = this.http.get(`/files/${encodeURIComponent(fileId)}`, { responseType: 'blob' }).pipe(
        map((blob) => (blob.size ? URL.createObjectURL(blob) : null)),
        catchError(() => of(null)),
        shareReplay(1),
      );
      this.fileUrls.set(fileId, url$);
    }
    return url$;
  }
}
