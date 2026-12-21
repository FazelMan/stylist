# ADR 0075: the API writes AI account keys and proxy members, and removes them for good.
path "secret/data/stylist/ai-accounts/*" { capabilities = ["create", "read", "update"] }
path "secret/metadata/stylist/ai-accounts/*" { capabilities = ["delete"] }
path "secret/data/stylist/egress/*" { capabilities = ["create", "read", "update"] }
path "secret/metadata/stylist/egress/*" { capabilities = ["delete"] }
path "auth/token/renew-self" { capabilities = ["update"] }
path "auth/token/lookup-self" { capabilities = ["read"] }
