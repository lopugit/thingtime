# Thingtime Node local AI proxy

The Codex CLI completion, model discovery, routing, and queue modules were
ported from `lopugit/llm-proxy` at `93011be`. Thingtime Node owns the listener
and configuration through its signed local bridge. It does not reuse the
standalone proxy's port, keys, configuration files, or process manager.
