# Workstation gateway

- The gateway owns the IPP and operator HTTP listeners. Keep the operator portal loopback-only, including when LAN IPPS is enabled. See [README.md](README.md) for the identity and listener configuration.
- When commands, ports or operator labels change, update both `README.md` and `../website/src/components/gateway/steps.ts`. The latter supplies the landing page and in-app setup dialog; `bun run test:guidance` at the root checks them against the gateway.
- From the root, `bun gateway/scripts/cups-smoke.ts` exercises the gateway with a private CUPS scheduler and no physical printing.
