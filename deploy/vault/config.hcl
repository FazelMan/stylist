# Production Vault for operational secrets (ADR 0075): AI account keys and egress proxy members.
# Reachable only on the compose network (no published port), so plain HTTP stays inside the host.
storage "file" {
  path = "/vault/file"
}

listener "tcp" {
  address     = "0.0.0.0:8200"
  tls_disable = true
}

# cap_drop ALL in the container: no IPC_LOCK, so no mlock (swap is off on the host).
disable_mlock = true
ui            = false
api_addr      = "http://vault:8200"
