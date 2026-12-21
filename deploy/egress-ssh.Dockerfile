# syntax=docker/dockerfile:1
# ROLLBACK ONLY (ADR 0075 replaced it with deploy/egress.Dockerfile, sing-box): kept so the previous
# tunnel can be rebuilt if the sing-box egress has to be rolled back.
# Outbound tunnel for the worker (ADR 0042): when the server cannot reach the AI provider directly,
# this container keeps one SSH local forward to an HTTP proxy that listens on the loopback of a
# server abroad. The worker uses it through HTTPS_PROXY=http://egress:8888; nothing else does.
FROM alpine:3.22@sha256:49340b346798875b5592e5d420241f2f9cfba5f47e62ebb1446a1b34734e898f
RUN apk add --no-cache openssh-client-default \
    && adduser -D -u 10002 egress
USER egress
# Key and known_hosts are mounted at /egress (mode 600, owned by uid 10002).
CMD ["sh", "-c", "exec ssh -N -T -o BatchMode=yes -o ExitOnForwardFailure=yes \
  -o ServerAliveInterval=20 -o ServerAliveCountMax=3 -o StrictHostKeyChecking=yes \
  -o UserKnownHostsFile=/egress/known_hosts -i /egress/id_ed25519 -p \"$EGRESS_SSH_PORT\" \
  -L 0.0.0.0:8888:127.0.0.1:8888 \"$EGRESS_SSH_TARGET\""]
EXPOSE 8888
