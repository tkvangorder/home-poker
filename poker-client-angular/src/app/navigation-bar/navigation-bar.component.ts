import {
  Component,
  ElementRef,
  HostListener,
  OnInit,
  ViewChild,
  inject,
} from '@angular/core';
import { UserService } from '../user/user-service';
import { Observable, map, of, switchMap } from 'rxjs';
import { AsyncPipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { ToastDisplayComponent } from '../toaster/toast-display.component';
import { ModalService } from '../modal/modal.service';
import { AboutComponent } from './about/about/about.component';
import { ProfilePictureComponent } from './profile-picture/profile-picture.component';
import { UserPictureService } from '../user/user-picture.service';

@Component({
  selector: 'app-navigation-bar',
  templateUrl: './navigation-bar.component.html',
  imports: [AsyncPipe, RouterLink, ToastDisplayComponent],
})
export class NavigationBarComponent implements OnInit {
  private static readonly THEME_KEY = 'selected-theme';

  @ViewChild('profileDropDown')
  profileDropDown!: ElementRef;

  @ViewChild('themeDropDown')
  themeDropDown!: ElementRef;

  private readonly pictureService = inject(UserPictureService);

  constructor(
    public userService: UserService,
    private modalService: ModalService,
  ) {}

  ngOnInit() {
    const theme = localStorage.getItem(NavigationBarComponent.THEME_KEY);
    if (theme) {
      document.documentElement.setAttribute('data-theme', theme);
    }
  }

  userGreetings(): Observable<string> {
    return this.userService.observeCurrentUser().pipe(
      map((user) => {
        if (user) {
          return user.alias || user.name || user.id || '';
        } else {
          return '';
        }
      }),
    );
  }

  isAdmin$: Observable<boolean> = this.userService
    .observeCurrentUser()
    .pipe(map((user) => user?.roles?.includes('ADMIN') ?? false));

  /** The signed-in user's own picture, or null to fall back to the stock avatar. */
  myPicture$: Observable<string | null> = this.userService
    .observeCurrentUser()
    .pipe(switchMap((user) => (user?.id ? this.pictureService.observe(user.id) : of(null))));

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent) {
    if (
      this.profileDropDown &&
      !this.profileDropDown.nativeElement.contains(event.target)
    ) {
      this.profileDropDown.nativeElement.open = false;
    }
    if (
      this.themeDropDown &&
      !this.themeDropDown.nativeElement.contains(event.target)
    ) {
      this.themeDropDown.nativeElement.open = false;
    }
  }

  closeProfileDropdown() {
    this.profileDropDown.nativeElement.open = false;
  }

  selectTheme(theme: string) {
    this.themeDropDown.nativeElement.open = false;
    localStorage.setItem(NavigationBarComponent.THEME_KEY, theme);
  }

  openProfilePicture() {
    this.closeProfileDropdown();
    this.modalService.openDialog(ProfilePictureComponent);
  }

  openAbout() {
    this.closeProfileDropdown();
    this.modalService.openDialog(AboutComponent);
  }

  logout() {
    this.closeProfileDropdown();
    this.userService.logout();
  }
}
