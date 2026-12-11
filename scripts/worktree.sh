#!/usr/bin/env bash
# Parallel dev stacks, one per git worktree (see README "Parallel worktrees").
#
#   scripts/worktree.sh up   <branch> [base]   create worktree + own compose stack
#   scripts/worktree.sh down <branch>          stop stack, drop its volumes, remove worktree
#
# <branch> is the git branch (e.g. 123abc/my-feature). It is created from
# [base] (default: origin/main) when it doesn't exist yet. The worktree lives
# next to the main checkout as ../botlya-<branch with / replaced by ->.
# The new stack starts with an EMPTY database (own volume); it never touches
# the main checkout's data.
set -euo pipefail

die() { echo "error: $*" >&2; exit 1; }

[[ $# -ge 2 ]] || die "usage: $0 up <branch> [base] | down <branch>"
cmd=$1
branch=$2
base=${3:-origin/main}

# Main checkout = parent of the shared .git dir (works from any worktree).
main_root=$(cd "$(git rev-parse --git-common-dir)/.." && pwd)
slug=$(echo "$branch" | tr '/' '-' | tr '[:upper:]' '[:lower:]' | tr -cd 'a-z0-9-')
[[ -n $slug ]] || die "invalid branch name: $branch"
wt="$(dirname "$main_root")/$(basename "$main_root")-$slug"
project="botlya-$slug"

port_in_use() {
  lsof -nP -iTCP:"$1" -sTCP:LISTEN >/dev/null 2>&1 && return 0
  # Ports reserved by other worktrees whose stack is currently down.
  grep -hsE "^(POSTGRES|BACKEND|FRONTEND)_PORT=$1\$" \
    "$(dirname "$main_root")"/"$(basename "$main_root")"-*/.env >/dev/null 2>&1
}

free_port() {
  local p=$1
  while port_in_use "$p"; do p=$((p + 1)); done
  echo "$p"
}

# Replace (or append) KEY=VALUE in an env file.
set_env() {
  local file=$1 key=$2 value=$3
  grep -v "^${key}=" "$file" >"$file.tmp" || true
  echo "${key}=${value}" >>"$file.tmp"
  mv "$file.tmp" "$file"
}

case $cmd in
up)
  [[ -e $wt ]] && die "$wt already exists (use 'down' first, or just cd there)"
  [[ -f $main_root/.env ]] || die "$main_root/.env not found"

  git -C "$main_root" fetch -q origin
  if git -C "$main_root" show-ref -q --verify "refs/heads/$branch"; then
    git -C "$main_root" worktree add "$wt" "$branch"
  else
    git -C "$main_root" worktree add -b "$branch" "$wt" "$base"
  fi

  cp "$main_root/.env" "$wt/.env"
  [[ -f $main_root/frontend/.env ]] && cp "$main_root/frontend/.env" "$wt/frontend/.env"

  db_port=$(free_port 5433)
  be_port=$(free_port 8001)
  fe_port=$(free_port 5174)

  set_env "$wt/.env" COMPOSE_PROJECT_NAME "$project"
  set_env "$wt/.env" POSTGRES_PORT "$db_port"
  set_env "$wt/.env" BACKEND_PORT "$be_port"
  set_env "$wt/.env" FRONTEND_PORT "$fe_port"
  # 127.0.0.1, not localhost: browsers share cookies across localhost ports.
  set_env "$wt/.env" FRONTEND_URL "http://127.0.0.1:$fe_port"
  touch "$wt/frontend/.env"
  set_env "$wt/frontend/.env" VITE_BACKEND_URL "http://127.0.0.1:$be_port"

  (cd "$wt" && docker compose up -d --build --wait db backend frontend)
  (cd "$wt" && docker compose exec -T backend python manage.py migrate --noinput)

  cat <<EOF

Worktree ready: $wt  (branch $branch, compose project $project)
  Frontend  http://127.0.0.1:$fe_port
  Backend   http://127.0.0.1:$be_port
  Postgres  127.0.0.1:$db_port   (empty DB — create a user:
            docker compose exec backend python manage.py createsuperuser)

Next:  cd $wt && claude
Done:  scripts/worktree.sh down $branch
EOF
  ;;
down)
  [[ $wt != "$main_root" ]] || die "refusing to remove the main checkout"
  if [[ -d $wt ]]; then
    # Check BEFORE tearing anything down, so a dirty worktree is left intact.
    [[ -z $(git -C "$wt" status --porcelain) ]] ||
      die "$wt has uncommitted changes — commit/stash them first (nothing was stopped)"
  fi
  # By project name: also cleans up a stack whose folder was already deleted.
  docker compose -p "$project" down -v --remove-orphans
  if [[ -d $wt ]]; then
    git -C "$main_root" worktree remove "$wt"
  else
    git -C "$main_root" worktree prune
  fi
  echo "Removed stack $project and worktree $wt (branch $branch kept)."
  ;;
*)
  die "unknown command: $cmd (expected up|down)"
  ;;
esac
