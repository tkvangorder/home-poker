# Deployment Plan

How we plan to host the server for a small beta test: one DigitalOcean machine, reachable only through Cloudflare.

**Status: The infrastructure exists (Phase 3), created on 2026-12-24. The app is not live yet, and the backup job is not written.** Prices, plan limits and dashboard steps were checked against the providers' documentation on 2026-12-13.

> This repository is public. Passcodes, tokens, keys, Terraform state, and testers' email addresses never go in it. This document uses `example.com` for our domain.

## Overview

```mermaid
flowchart LR
  T[Tester's browser] -->|HTTPS and WebSocket| CF[Cloudflare: rate limit, then Access sign-in]
  subgraph DO[DigitalOcean Droplet, no open web ports]
    CFD[cloudflared] --> APP[app: Spring Boot + React]
    APP --> DB[(mongo)]
    DB --- VOL[[Volume]]
  end
  CFD -->|outbound tunnel| CF
  DB -.->|nightly backup| R2[(Cloudflare R2)]
```

- **DigitalOcean** rents us the machine (a "Droplet"). It runs three containers with Docker Compose: the app, MongoDB and `cloudflared`.
- **Cloudflare** owns the public address. `cloudflared` dials *out* to Cloudflare and requests come back down that tunnel, so the machine has no web port for anyone to find or flood.
- **Cloudflare Access** lets in only the email addresses we list. It emails a one-time PIN, so testers need no Cloudflare account.

### Decisions

| Decision | Why |
|---|---|
| One machine with Compose | A game lives in one server's memory, so a second app server would not help. |
| MongoDB in a container, no published port | Free and private. Only the app shares a network with it, so it has no password. |
| Mongo data on a separate volume | The machine can be deleted and rebuilt without touching the data. |
| Access in front of everything | Robots are turned away by Cloudflare and never reach the server or its bandwidth. |
| Terraform for everything after the accounts exist | The setup is written down, reviewable and repeatable. |
| Image built by GitHub Actions, stored in GitHub's registry (GHCR) | Free for a public repository. It also builds for the Droplet's Intel/AMD processor, where a Mac would build for ARM. |
| Deploys started by hand | A deploy interrupts live games for a few seconds, so a person picks the moment. |

### Cost

| Item | Per month |
|---|---|
| Droplet, 2 GB / 1 vCPU / 50 GB disk (`s-1vcpu-2gb-intel`) | $14.00 |
| Volume, 10 GiB | $1.00 |
| Cloudflare DNS, Tunnel, one rate-limit rule, and Access for up to 50 people | $0 |
| Backups and Terraform state in R2 (first 10 GB free) | $0 |
| **Total** | **$15**, plus the domain, paid yearly (Cloudflare charges cost price and shows it at checkout) |

**Can a flood run up the bill?** Not realistically. The Droplet's price is fixed and inbound traffic is free. Outbound traffic includes 2,000 GiB a month, then costs $0.01 per GiB, and strangers are stopped before they can cause any. We also set a spend alert.

---

## Phase 1: Accounts and domain (by hand, about an hour)

Turn on two-factor sign-in for both accounts, and keep every token below in a password manager.

### 1.1 Cloudflare

- [ ] Create the account and verify its email address. A domain cannot be registered without that.
- [ ] Register the domain: **Register domains**, search, **Purchase**. This also sets up its DNS zone, and the domain has to stay on Cloudflare's nameservers, which is what we want.
- [ ] Answer the registrant verification email. Ignoring it gets the domain put on hold.
- [ ] Open **Zero Trust**, pick a team name and choose the **Free** plan. It asks for a payment method but does not charge it.
- [ ] Enable **R2**. It may also ask for a payment method.
- [ ] Create a private R2 bucket for Terraform state, for example `home-poker-tfstate`, with its own R2 token limited to that bucket (**Object Read & Write**). Terraform cannot create the bucket its own state lives in.
- [ ] Create an API token for Terraform, limited to this account and zone, with an expiry date:

  | Scope | Permission (Edit) | For |
  |---|---|---|
  | Account | Cloudflare Tunnel | The tunnel and its route |
  | Account | Access: Apps and Policies | Who may sign in |
  | Account | Access: Organizations, Identity Providers, and Groups | The one-time PIN login |
  | Account | Workers R2 Storage | The backup bucket |
  | Zone | DNS | The `poker` address |
  | Zone | Zone WAF | The rate-limit rule |
  | Zone | Zone Settings | Always use HTTPS |

- [ ] Note the account ID and zone ID.

### 1.2 DigitalOcean

- [ ] Create the account and add a payment method.
- [ ] Create a **spend alert** (Billing) with a monthly budget of $20.
- [ ] Create a personal access token for Terraform with an expiry date and custom scopes: Droplets, block storage, firewalls and SSH keys.
- [ ] Choose the region closest to most players. The volume must be in the same region.
- [ ] Create an SSH key for this machine only: `ssh-keygen -t ed25519 -f ~/.ssh/home-poker`.

### 1.3 Decisions needed

- [ ] Domain name
- [ ] Region
- [ ] Admin login IDs
- [ ] Testers' email addresses

---

## Phase 2: Package the app (code in this repository)

| File | What it does |
|---|---|
| `Dockerfile` | Runs the Spring Boot jar on a Java 25 runtime, as a non-root user |
| `deploy/compose.yml` | The three services below |
| `deploy/deploy.sh` | Puts a version of the app on the server, or rolls one back |
| `deploy/compose.local.yml`, `deploy/local.env` | Run the same stack on a Mac without the tunnel, with public throwaway settings |
| `.github/workflows/ci.yml` | Run the tests on pull requests; on `main`, build the image and push it to GHCR tagged with the commit |

Compose requirements:

- **Two networks.** `edge` holds `cloudflared` and `app`; `data` is internal and holds `app` and `mongo`. No service publishes a port.
- **Clean stops.** The app gets SIGTERM directly and has a 30-second grace period, because it saves every game as it stops (see "Restarts and quiet connections" in [design-decisions.md](design-decisions.md)).
- **Pinned versions.** Never `mongo:latest`: MongoDB must be upgraded one major version at a time, so an unplanned jump can leave it unable to start. Development (`docker-compose.yml`) and the integration tests (`BaseIntegrationTest`) use the same version; change all three together.
- **Memory limits.** 2 GB has to hold Java, MongoDB and the system. Start at about 900 MB for the app and 600 MB for Mongo (with a 0.25 GB cache), then adjust to what we measure.
- **Log rotation**, so logs cannot fill the disk.
- **Restart automatically** after a crash or reboot.

To run the stack on a Mac, at `http://localhost:8081`:

```bash
./gradlew :poker-server:bootJar
docker compose --env-file deploy/local.env -f deploy/compose.yml -f deploy/compose.local.yml up --build
```

**After the first image is pushed,** check the package's visibility on GitHub (**Packages**, `home-poker`, **Package settings**). It must be public, or the Droplet cannot pull it without signing in.

**Check:** the whole stack, except the tunnel, runs on a Mac; a game survives `docker compose restart app`; and Mongo cannot be reached from outside its network.

---

## Phase 3: Infrastructure (Terraform, in `infra/`)

Terraform runs on our own computer, never on the Droplet or in GitHub Actions.

### Cloudflare

| Resource | Setting |
|---|---|
| Access identity provider | One-time PIN. New accounts no longer have it by default. |
| Access policy | Allow only the listed emails. **At first, only yours.** |
| Access application | `poker.example.com`, with sign-in lasting one month, so a session does not expire during a game |
| Tunnel | Managed by Cloudflare. Terraform reads its token for the server. |
| Tunnel route | `poker.example.com` to `http://app:8080`, with **Protect with Access** on, and a 404 for anything else |
| DNS record | `poker`, a proxied CNAME to the tunnel |
| Rate-limit rule | Paths starting with `/auth/`: more than 10 requests in 10 seconds from one address blocks it for 10 seconds |
| Zone setting | Always use HTTPS |
| R2 bucket | `home-poker-backups`: private, objects deleted after 30 days, and locked for the first 14 so that someone who broke into the server could not erase recent ones |

- **Order matters:** the Access application must exist before the tunnel route. Until it does, the route is open to everyone. Terraform takes care of this, and adds the DNS record last.
- **Protect with Access** makes `cloudflared` check the sign-in again, so a mistake in the Access settings does not expose the app.
- The free plan allows one rate-limit rule, which can match only on the path and uses a fixed 10-second window. The app has its own, stricter login limits behind it.

### DigitalOcean

| Resource | Setting |
|---|---|
| Droplet | Ubuntu LTS, `s-1vcpu-2gb-intel`, our SSH key, first-boot script |
| Volume | 10 GiB, XFS (recommended for MongoDB), protected with `prevent_destroy` |
| Firewall | Inbound: SSH from your own IP address only. Outbound: everything. |

If your home IP address changes, update the Terraform variable and apply again.

### State and variables

- State is stored in the private R2 bucket, named in `infra/backend.hcl` (also ignored by git). It contains the tunnel token and the testers' emails, so treat it as a secret.
- Values come from `infra/terraform.tfvars`, which is ignored by git. We commit a `terraform.tfvars.example` with placeholders. Keep a copy of the real one in the password manager.
- Tokens are never written to a file. Terraform reads them from the environment.
- `.terraform.lock.hcl` **is** committed. It pins the providers' versions and checksums.

### Running Terraform

Install Terraform (`brew install hashicorp/tap/terraform`). The first time, fill in the two settings files:

```bash
cd infra
cp backend.hcl.example backend.hcl
cp terraform.tfvars.example terraform.tfvars
```

Then, for the first run and every later change:

```bash
source apply.sh
```

It asks for the tokens from Phase 1, then runs `terraform init` and `terraform apply`. **Nothing changes until you read the plan and type `yes`**; anything else cancels. The tokens stay hidden, out of the shell's history, and only in that terminal, where you can then run other Terraform commands.

`terraform output ssh` prints the server's address, and `terraform output -raw tunnel_token` prints the value for `TUNNEL_TOKEN`.

---

## Phase 4: The machine

### First boot (`infra/first-boot.sh`, run once by cloud-init)

1. Turn off SSH password login.
2. Install Docker and the Compose plugin from Ubuntu's own packages, so that security updates cover them too.
3. Turn on automatic security updates. They never reboot the machine, as that would interrupt a game.
4. Add a 2 GB swap file as a cushion.
5. Mount the volume at `/mnt/poker-data` and add it to `/etc/fstab`, so it returns after a reboot.
6. Create `/opt/poker`. (The nightly backup timer comes with the backup job.)

The first-boot script contains **no secrets**, because any program on the Droplet can read it back.

Changing the script does not affect a running Droplet. It takes effect when the machine is rebuilt (see "Running it").

### Logging in

Add the server to `~/.ssh/config`, with the address from `terraform output ssh`. After that, `ssh home-poker` and `deploy/deploy.sh` need only the SSH key, not the Terraform tokens:

```
Host home-poker
  HostName <server address>
  User root
  IdentityFile ~/.ssh/home-poker
  IdentitiesOnly yes
```

A rebuilt machine has a new address and a new identity, so update this and accept its new fingerprint.

### Storage

| Path | On | Holds | If the Droplet is rebuilt |
|---|---|---|---|
| `/mnt/poker-data/mongo` | Volume | All data: users, games, recorded hands, pictures | Kept |
| `/opt/poker/compose.yml` | Droplet | Copied by `deploy/deploy.sh` | Deploy again |
| `/opt/poker/.env` | Droplet | Secrets | Restore from the password manager |

**If the volume is not mounted, Mongo must not start.** Docker would otherwise create an empty folder in its place and the app would come up with no users or games. Compose prevents this with `create_host_path: false` on the `mongo` subfolder, which exists only on the volume. Docker itself also waits for the volume, and does not start without it.

### Environment variables

In `/opt/poker/.env`, owned by root and readable only by root (`chmod 600`). Compose hands each container only the variables it needs.

| Variable | Container | Value |
|---|---|---|
| `POKER_SECURITY_ADMINUSERS` | app | Admin login IDs, separated by commas. **Required** |
| `POKER_SECURITY_PASSCODE` | app | The registration passcode: `openssl rand -hex 12`. **Required** |
| `POKER_SECURITY_JWTVERIFICATIONKEY` | app | `openssl rand -base64 32`. Without it, every deploy signs everyone out mid-game |
| `SPRING_MONGODB_URI` | app | `mongodb://mongo:27017/homepoker` |
| `TUNNEL_TOKEN` | cloudflared | From Terraform. Whoever has it can run our tunnel |
| `IMAGE_TAG` | (Compose) | The commit to run, as the full 40-character hash |

- `SPRING_PROFILES_ACTIVE` must **not** be set. The `local` profile uses public passwords.
- `POKER_RECORDING_RETENTION` is optional (default `90d`).
- The R2 token for backups is limited to the backup bucket and kept in its own root-only file, as only the backup job uses it.

---

## Phase 5: Go live

1. [ ] `terraform apply`, then review Access in the dashboard: one application, one policy, only your email.
2. [ ] Write `.env` on the server, then run `deploy/deploy.sh`.
3. [ ] From a phone on mobile data, open the site. You should get the Access sign-in, not the app.
4. [ ] **Register every admin login ID yourself.** Whoever registers one first becomes that admin.
5. [ ] Play a hand with two browsers. Leave the table quiet for five minutes, and check it is still connected.
6. [ ] Run `docker compose restart app` during a hand. Both browsers should reconnect to the same cards, chips and turn.
7. [ ] Reboot the Droplet. Everything should come back by itself.
8. [ ] Run a backup and **restore it** into a scratch Mongo container. An untested backup is not a backup.
9. [ ] Check that the log contains no cards or email addresses.
10. [ ] Add the testers' emails and apply. Send them the address and the passcode.

A tester signs in twice the first time: an emailed PIN for Cloudflare, then an account in the app with the passcode. After that the PIN is needed about once a month.

---

## Running it

Commands that start with `docker` run on the server, in `/opt/poker`.

| Task | How |
|---|---|
| **Deploy** | When CI has finished on `main`: `deploy/deploy.sh`. It shows what will change, then asks. Games pause for a few seconds and resume. |
| **Roll back** | `deploy/deploy.sh <commit>`. If the new version changed how data is stored, check first that the old one can read it. |
| **Logs** | `docker compose logs -f app` |
| **Add a tester** | Add the email to the Terraform variables and apply. |
| **Remove a tester** | Remove the email, apply, and revoke their session in Zero Trust. Restart the app to drop a game they still have open. |
| **Change the JWT key or passcode** | Edit `.env`, then `docker compose up -d`. A new JWT key signs everyone out. |
| **Rebuild the machine** | `docker compose down`, then `terraform apply -replace=digitalocean_droplet.poker`. Update `~/.ssh/config`, restore `.env`, then `deploy/deploy.sh`. The volume keeps the data. |
| **Finish security updates** | If `/var/run/reboot-required` exists, `reboot` when nobody is playing. |
| **Emergency stop** | `docker compose stop cloudflared`. The site is unreachable at once. |

### Backups

- A nightly `mongodump` is compressed and uploaded to R2. This also covers losing the DigitalOcean account.
- DigitalOcean's own Droplet backups **do not include volumes**, so we do not buy them.
- At worst we lose one day of data.
- The dumps hold emails and password hashes, so the bucket stays private.

### Known limits

- **One machine:** if it or its region goes down, so do we, until it is rebuilt.
- **A crash loses up to about five seconds of play.** A normal stop loses none.
- **Nobody is alerted when the site is down.** Access also hides it from simple uptime checkers.
- **The server's owner can see every card** in the database. The testers are trusting whoever runs it.

---

## Order of work

| Step | Who | Depends on |
|---|---|---|
| 1. Accounts, domain, tokens (Phase 1) | You | |
| 2. `Dockerfile`, Compose, GitHub Actions (Phase 2) | Pull request | |
| 3. Terraform and cloud-init (Phases 3 and 4) | Pull request | 2 |
| 4. Backup job and restore instructions | Pull request | 2 |
| 5. Go live (Phase 5) | Together | 1 to 4 |

Steps 1 and 2 can happen at the same time.

## Sources

- DigitalOcean: [Droplet prices](https://www.digitalocean.com/pricing/droplets), [volume prices](https://docs.digitalocean.com/products/volumes/details/pricing/), [bandwidth](https://docs.digitalocean.com/platform/billing/bandwidth/), [backups](https://docs.digitalocean.com/products/backups/), [mounting volumes](https://docs.digitalocean.com/products/volumes/how-to/mount-unmount/), [spend alerts](https://docs.digitalocean.com/platform/billing/spend-alerts/)
- Cloudflare: [registering a domain](https://developers.cloudflare.com/registrar/get-started/register-domain/), [Zero Trust plans](https://www.cloudflare.com/plans/sase-zero-trust.md), [tunnels with Terraform](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/deployment-guides/terraform/), [Access applications](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/self-hosted-public-app/), [one-time PIN](https://developers.cloudflare.com/cloudflare-one/integrations/identity-providers/one-time-pin/), [rate-limit rules](https://developers.cloudflare.com/waf/rate-limiting-rules/), [R2 prices](https://developers.cloudflare.com/r2/pricing/), [Terraform state in R2](https://developers.cloudflare.com/terraform/advanced-topics/remote-backend/), [bucket locks](https://developers.cloudflare.com/r2/buckets/bucket-locks/)
