# Agent work instructions

Before changing this Windows endpoint agent, read and follow `docs/AGENT_DESIGN_CONTRACT.md` from the repository root in full. Windows update discovery and reporting remain read-only in M2-02. INSTALL-01 permits only an exact Windows update from a Manager-approved plan to be installed after local user confirmation; reboot, rollback, and server-supplied arbitrary commands remain excluded. Keep scan and install behind testable platform adapters and state which Windows checks and Linux-fixture checks were run in the PR.

Also read root `AGENTS.md`, `docs/TASK_EXECUTION_CONTRACT.md` and the exact assigned task in `docs/TEAM_TASK_PLAN.md`. Member 2 owns M2-02; the project owner assigned all of INSTALL-01 to member 1. Use the existing device-bound credential and coordinate schema/transport changes through the INSTALL-01 reservation. Record Windows execution evidence separately from Linux fixtures; never tick Windows acceptance based on Linux-only tests.
