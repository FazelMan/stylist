# ADR 0075: the egress service only reads proxy members. No AI keys.
path "secret/data/stylist/egress/*" { capabilities = ["read"] }
path "auth/token/renew-self" { capabilities = ["update"] }
path "auth/token/lookup-self" { capabilities = ["read"] }
