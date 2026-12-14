# st.zsh — Stylist local CLI. Sourced from ~/.zshrc (do not execute):
#
#   source ~/Documents/repos/stylist/scripts/st/st.zsh
#
#   st run <deps|api|worker|web|apps|all|obs> [--bg]   all = everything (grafana, console admin too)
#   st stop <api|worker|web|apps|deps|obs|all>
#   st status | st doctor
#   st logs [-f] <api|worker|web>
#   st seed | st migrate                             pnpm db:seed / db:migrate
#   st open <web|api|minio>
#   st vault <up|status>                             local secrets store (ADR 0016)
#   st secret <set|list|rm|show> [NAME]              e.g. st secret set APINEX_API_KEY

if [[ -z "${_st_scripts:-}" ]]; then
  typeset -g _st_scripts="${${(%):-%x}:A:h}"
  export _st_scripts
fi

_st_scripts_dir() {
  local dir="$_st_scripts"
  if [[ -z "$dir" || ! -f "$dir/st-run.sh" ]]; then
    dir="${STYLIST_SCRIPTS:-$HOME/Documents/repos/stylist/scripts/st}"
  fi
  if [[ ! -f "$dir/st-run.sh" ]]; then
    echo "st: scripts not found (tried: $_st_scripts and $dir)" >&2
    return 1
  fi
  print -r -- "$dir"
}

st() {
  local action="$1" scripts repo
  scripts="$(_st_scripts_dir)" || return 1
  repo="${${scripts:h}:h}"

  case "$action" in
    "" | -h | --help | help)
      cat <<'EOF'
st — local Stylist CLI

  st run <deps|api|worker|web|apps|all|obs> [--bg]   single app targets run in the foreground
  st stop <api|worker|web|apps|deps|obs|all>
  st status                                       what is running
  st doctor                                       status + tools, engine, .env
  st logs [-f] <api|worker|web>
  st migrate | st seed
  st open <web|api|minio>
  st vault <up|status>                            local Vault (keys in the Keychain)
  st secret set <NAME> | list | rm <NAME>         value asked on the terminal, never echoed
  st secret show <NAME>                           one value, to the terminal only
  st secret push <NAME> <ssh-host>                one value to the server's .env.prod
EOF
      ;;
    run) bash "$scripts/st-run.sh" "${@:2}" ;;
    stop) bash "$scripts/st-stop.sh" "${@:2}" ;;
    status) bash "$scripts/st-status.sh" ;;
    vault | secret) bash "$scripts/st-secret.sh" "$@" ;;
    doctor) bash "$scripts/st-status.sh" doctor ;;
    logs)
      local follow=0
      [[ "${2:-}" == -f ]] && { follow=1; shift; }
      local svc="${2:-}" file="${ST_LOG_DIR:-$HOME/.stylist-run/logs}/${2:-}.log"
      if [[ -z "$svc" || ! -f "$file" ]]; then
        echo "usage: st logs [-f] <api|worker|web>  (only for services started with --bg/apps/all)" >&2
        return 1
      fi
      if (( follow )); then tail -n 100 -f "$file"; else tail -n 200 "$file"; fi
      ;;
    migrate) (cd "$repo" && pnpm db:migrate) ;;
    seed) (cd "$repo" && pnpm db:seed) ;;
    open)
      case "${2:-}" in
        web | "") open "http://localhost:3000" ;;
        api) open "http://localhost:4000/v1/health" ;;
        minio) open "http://localhost:9001" ;;
        *) echo "usage: st open <web|api|minio>" >&2; return 1 ;;
      esac
      ;;
    *)
      echo "st: unknown action '$action' (try: st help)" >&2
      return 1
      ;;
  esac
}

_st() {
  local -a items
  case $CURRENT in
    2)
      items=(
        'run:start local services'
        'stop:stop local services'
        'status:what is running'
        'doctor:status + tools, engine, .env'
        'logs:show service logs'
        'migrate:prisma migrate deploy'
        'seed:seed the database'
        'open:open a local URL'
        'vault:local secrets store'
        'secret:set, list, show or remove a secret'
        'help:show help'
      )
      _describe 'action' items
      ;;
    3)
      case ${words[2]} in
        run | stop)
          items=(
            'all:everything: deps + grafana + console admin + api + worker + web'
            'apps:api + worker + web (background)'
            'deps:postgres + redis + minio'
            'api:NestJS API :4000'
            'worker:Python ai-worker'
            'web:Next.js :3000'
            'obs:prometheus + grafana :3001'
          )
          _describe 'target' items
          ;;
        logs) items=('-f:follow' 'api' 'worker' 'web'); _describe 'service' items ;;
        vault) items=('up:start and unseal' 'status:state'); _describe 'vault' items ;;
        secret) items=('set:store a value (asked on the terminal)' 'list:names only' 'rm:remove one' 'show:print one value on the terminal'); _describe 'secret' items ;;
        open) items=('web:http://localhost:3000' 'api:http://localhost:4000' 'minio:console :9001'); _describe 'url' items ;;
      esac
      ;;
    4)
      case ${words[2]} in
        run) items=('--bg:run in the background'); _describe 'flag' items ;;
        logs) items=('api' 'worker' 'web'); _describe 'service' items ;;
      esac
      ;;
  esac
}

if (( $+functions[compdef] )); then
  compdef _st st
fi
